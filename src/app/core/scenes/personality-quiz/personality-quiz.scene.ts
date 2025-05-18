import { inject } from '@angular/core';
import { BaseScene } from '../index';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { HubWorldScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../services/database/database.service';
import { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { QUIZ_CONFIG } from './game-config';
import { AssetService } from '../../services/asset.service';

export class PersonalityQuizScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly trans = inject(TranslationService);
    private readonly databaseService = inject(DatabaseService);
    private readonly assetService = inject(AssetService);

    private currentQuestionIndex = 0;
    private selectedQuestionIds: string[] = [];
    private natureScores: { [nature: string]: number } = {};

    constructor() {
        super(Scenes.PersonalityQuiz);
    }

    override async onInit() {
        // todo-bt can't do this in prod: Uncaught (in promise) Error: Cannot clear database in production
        // await this.databaseService.clearDatabase();

        // Get nature translations and initialize scores
        const natures = this.trans.instant('natures');
        if (!natures) {
            this.logger.error('Natures translations not found');
            return;
        }

        // Initialize scores for all possible natures
        this.natureScores = Object.fromEntries(
            Object.keys(QUIZ_CONFIG.nature_to_pokemon).map(nature => [
                nature,
                0,
            ]),
        );

        // Get all available questions
        const questions = this.trans.instant('personality_quiz.questions');
        if (!questions) {
            this.logger.error('Questions translations not found');
            return;
        }

        // Select random questions based on mode
        const questionIds = Object.keys(questions);
        const questionCount = QUIZ_CONFIG.modes.normal.questionCount;
        this.selectedQuestionIds = this.getRandomQuestions(
            questionIds,
            questionCount,
        );
        this.currentQuestionIndex = 0;

        this.updateMenuOptions();
    }

    private getRandomQuestions(questions: string[], count: number): string[] {
        const shuffled = [...questions];
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled.slice(0, Math.min(count, shuffled.length));
    }

    private updateMenuOptions() {
        if (this.currentQuestionIndex >= this.selectedQuestionIds.length) {
            this.processQuizResults();
            return;
        }

        const currentQuestionId =
            this.selectedQuestionIds[this.currentQuestionIndex];
        const question = this.trans.instant(
            `personality_quiz.questions.${currentQuestionId}`,
        );
        // @ts-ignore
        const questionScores = QUIZ_CONFIG.scoring[currentQuestionId];

        if (!question || !questionScores) {
            this.logger.error(
                `Question or scores not found for ${currentQuestionId}`,
            );
            return;
        }

        const options: MenuOption[] = Object.entries(question.options).map(
            ([optionId, option]) => ({
                // @ts-ignore
                label: option.text,
                description: question.title,
                action: () =>
                    this.handleAnswer(
                        currentQuestionId,
                        optionId,
                        questionScores[optionId],
                    ),
            }),
        );

        this.menuController.initialize(this, options.length, 0.2);
        this.menuController.openMenu(options);
    }

    private async handleAnswer(
        questionId: string,
        optionId: string,
        scores: { [nature: string]: number },
    ) {
        // Update nature scores
        Object.entries(scores).forEach(([nature, points]) => {
            this.natureScores[nature] =
                (this.natureScores[nature] || 0) + points;
        });

        await this.databaseService.saveQuizAnswer(
            questionId,
            parseInt(optionId),
        );

        this.currentQuestionIndex++;
        this.sound.play('menuClick', { volume: 0.1 });

        if (this.currentQuestionIndex < this.selectedQuestionIds.length) {
            this.updateMenuOptions();
        } else {
            await this.processQuizResults();
        }
    }

    private async processQuizResults() {
        const [dominantNature, highestScore] = Object.entries(
            this.natureScores,
        ).reduce(
            ([prevNature, prevScore], [nature, score]) =>
                score > prevScore ? [nature, score] : [prevNature, prevScore],
            ['', 0],
        );

        console.log(
            `Dominant nature: ${dominantNature} with score ${highestScore}`,
        );

        // Get matched Pokémon for the nature
        // @ts-ignore
        const matchedPokemon = QUIZ_CONFIG.nature_to_pokemon[dominantNature];
        console.log(`Matched Pokémon: ${matchedPokemon.join(', ')}`);

        await this.databaseService.saveQuizAnswer(
            'result',
            Object.keys(QUIZ_CONFIG.nature_to_pokemon).indexOf(dominantNature),
        );

        await this.changeScene();
    }

    override onPreload() {
        this.load.audio(
            'quizTheme',
            this.assetService.getAssetUrl(
                'feature/personality-quiz/quiz-music.ogg',
            ),
        );
    }

    override onCreate() {
        this.sound.play('quizTheme', { loop: true, volume: 0.05 });
    }

    override onShutdown(): void {
        this.sound.stopAll();
    }

    public async changeScene(): Promise<void> {
        this.sound.stopAll();
        this.menuController.clear();
        const nextSceneKey = await this.addInjectableSceneIfNotExists(
            Scenes.HubWorld,
            HubWorldScene,
        );

        this.scene.transition({
            target: nextSceneKey,
            duration: 0,
            moveAbove: true,
            remove: false,
        });
    }
}
