import { inject } from '@angular/core';
import { BaseScene } from '../../../../core/scenes/base/base.scene';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { SaveService } from '../../../../core/services/save/save.service';
import type { MenuOption } from '../../../../shared/components/menu/menu-option.model';
import { MusicService } from '../../../../core/services/music/music.service';
import { QUIZ_BGM } from '../../../../shared/config/music-registry';
import { StoryTextDialogComponent } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { PartnerSelectDialogComponent } from '../../ui/dialog/partner-select-dialog/partner-select-dialog.component';
import type { PartnerSelectData } from '../../ui/dialog/partner-select-dialog/partner-select-dialog.component';

import { quizExit } from './quiz-return';
import { quizRevealLines } from './quiz-reveal';
import { beachOwed } from '../beach-intro/intro-owed';
import { StoryStateService } from '../../services/story-state.service';
import type { PersonalityQuizSceneData, QuizReturn } from './quiz-return';
import {
    QUIZ_LENGTHS,
    QUIZ_NATURES,
    QUIZ_SCORING,
    QUIZ_STARTERS,
    addAnswerPoints,
    leadingNature,
    emptyNatureScores,
    forgetQuizLength,
    pickQuizQuestions,
    quizResumeStorage,
    rememberQuizLength,
    resumedQuizLength,
} from './quiz-sitting';
import type { QuizLength } from './quiz-sitting';
import type { OnboardingOwed } from '../../../../shared/lib/save-repair/onboarding-owed';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';

export class PersonalityQuizScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly trans = inject(TranslationService);
    private readonly databaseService = inject(DatabaseService);
    private readonly saveService = inject(SaveService);
    private readonly music = inject(MusicService);
    private readonly dialogService = inject(DialogService);
    private readonly guildRegistry = inject(RegistryService);
    private readonly storyState = inject(StoryStateService);
    private readonly uiSfx = inject(UiSfxService);

    private currentQuestionIndex = 0;
    private selectedQuestionIds: string[] = [];
    private natureScores: Record<string, number> = {};
    /** The pool's question ids, read once per sitting from the i18n pack. */
    private questionIds: string[] = [];
    /** Who opened the quiz, and where they want the player put back. */
    private returnTo: QuizReturn | null = null;

    constructor() {
        super(Scenes.PersonalityQuiz);
    }

    override async onInit(data?: object) {
        this.returnTo = (data as PersonalityQuizSceneData | undefined)?.returnTo ?? null;

        // todo-bt can't do this in prod: Uncaught (in promise) Error: Cannot clear database in production
        // await this.databaseService.clearDatabase();

        // Get nature translations and initialize scores
        const natures = this.trans.instant('natures');
        if (!natures) {
            this.logger.error('Natures translations not found');
            return;
        }

        // Initialize scores for all possible natures
        this.natureScores = emptyNatureScores();
        this.selectedQuestionIds = [];
        this.currentQuestionIndex = 0;

        // Get all available questions
        const questions = this.trans.instant('personality_quiz.questions');
        if (!questions) {
            this.logger.error('Questions translations not found');
            return;
        }
        this.questionIds = Object.keys(questions);

        // The first run past its result: a reload on the reveal or the
        // partner pick, or a save the old order left with no Partner, picks
        // up there rather than asking the quiz again (`onboarding-owed.ts`).
        if (!this.returnTo) {
            let owed: OnboardingOwed | null = null;
            try {
                owed = await this.saveService.onboardingOwed();
            } catch (error) {
                this.logger.error('Could not read what the first run still owes', error);
            }
            if (owed) {
                await this.resumeOnboarding(owed);
                return;
            }
        }

        // A reload in the middle of the first-run quiz comes back at the
        // length the player picked; anything else asks (`quiz-sitting.ts`).
        const resumed = this.returnTo ? null : resumedQuizLength(quizResumeStorage());
        if (resumed) {
            this.startSitting(resumed);
            return;
        }
        this.askLength();
    }

    /**
     * Standard or Long, before the first question (owner 2026-12-02), in the
     * same answer menu the questions use: keyboard, pad and touch reach it,
     * and its first row, Standard, holds the cursor when it opens.
     */
    private askLength(): void {
        const prompt = this.trans.instant('personality_quiz.modes.prompt');
        const options: MenuOption[] = QUIZ_LENGTHS.map(length => ({
            label: this.trans.instant(`personality_quiz.modes.${length}`),
            description: `${prompt} ${this.trans.instant(`personality_quiz.modes.${length}_line`)}`,
            action: () => {
                this.uiSfx.play('menuClick', { volume: UI_SFX_VOLUME.menuNav }, this);
                this.startSitting(length);
            },
        }));
        // `openMenu` puts the cursor on row 0, which is the default length.
        this.menuController.openMenu(options);
    }

    private startSitting(length: QuizLength): void {
        if (!this.returnTo) rememberQuizLength(quizResumeStorage(), length);
        this.selectedQuestionIds = pickQuizQuestions(this.questionIds, length);
        this.currentQuestionIndex = 0;
        this.updateMenuOptions();
    }

    private updateMenuOptions() {
        if (this.currentQuestionIndex >= this.selectedQuestionIds.length) {
            this.processQuizResults();
            return;
        }

        const currentQuestionId = this.selectedQuestionIds[this.currentQuestionIndex];
        const question = this.trans.instant(`personality_quiz.questions.${currentQuestionId}`);
        const questionScores = QUIZ_SCORING[currentQuestionId];

        if (!question || !questionScores) {
            this.logger.error(`Question or scores not found for ${currentQuestionId}`);
            return;
        }

        const options: MenuOption[] = Object.entries(question.options).map(
            ([optionId, option]) => ({
                // @ts-expect-error - option structure is dynamic
                label: option.text,
                description: question.title,
                action: () =>
                    this.handleAnswer(currentQuestionId, optionId, questionScores[optionId]),
            }),
        );

        this.menuController.openMenu(options);
    }

    private async handleAnswer(
        questionId: string,
        optionId: string,
        scores: Readonly<Record<string, number>>,
    ) {
        // Update nature scores
        addAnswerPoints(this.natureScores, scores);

        await this.databaseService.saveQuizAnswer(questionId, parseInt(optionId));

        this.currentQuestionIndex++;
        // Through the guard: a raw play threw here when the blip had not
        // loaded (PMD-ONLINE-11), and the throw stopped the quiz before the
        // next question, so a player on a slow link could not finish it.
        this.uiSfx.play('menuClick', { volume: UI_SFX_VOLUME.menuNav }, this);

        if (this.currentQuestionIndex < this.selectedQuestionIds.length) {
            this.updateMenuOptions();
        } else {
            await this.processQuizResults();
        }
    }

    private async processQuizResults() {
        // The sitting is answered: a reload from here on is past the quiz.
        forgetQuizLength(quizResumeStorage());
        const { nature: dominantNature, score: highestScore } = leadingNature(this.natureScores);

        this.logger.debug(`Dominant nature: ${dominantNature} with score ${highestScore}`);

        // Get matched Pokémon for the nature
        const matchedPokemon = QUIZ_STARTERS[dominantNature];
        this.logger.debug(`Matched Pokémon: ${matchedPokemon.join(', ')}`);

        await this.databaseService.saveQuizAnswer('result', QUIZ_NATURES.indexOf(dominantNature));

        // The quiz's first pick becomes the player's starter/leader (doc 09 §4);
        // retakes add a starter without resetting quizCompletedAt. A save
        // that finished a quiz but never got its Partner is still on its
        // first run: asked BEFORE this quiz's starter joins, which `cast()`
        // would otherwise adopt as the Partner.
        const firstQuiz =
            !(await this.saveService.isQuizCompleted()) ||
            (await this.saveService.onboardingOwed()) !== null;
        const starter = await this.saveService.completeQuiz(dominantNature, matchedPokemon[0]);
        // File the starter with the Guild Register (doc 28 §1). Never awaited
        // into the reveal: the register is a networked door, and the quiz must
        // finish at exactly the same pace offline as online. Offline the call
        // queues and the seal lands on a later hub entry.
        void this.guildRegistry.register(starter, 'quiz', { nature: dominantNature });

        // The reveal: who the quiz made you — BEFORE the partner pick, so
        // the player knows who they're choosing a partner FOR.
        await this.revealStarter(dominantNature, matchedPokemon[0]);

        // First quiz only (doc 13 §2): pick the Partner — the second half of
        // the starter pair. Tent retakes skip this; the bond is already made.
        if (firstQuiz) {
            await this.choosePartner(matchedPokemon[0]);
        }

        await this.changeScene();
    }

    /**
     * Back to the step a reload interrupted: the starter the stamped result
     * never stocked, then the reveal and the partner pick, then on as the
     * first run goes. Nothing else in the save is touched.
     */
    private async resumeOnboarding(owed: OnboardingOwed): Promise<void> {
        forgetQuizLength(quizResumeStorage());
        const saved = (await this.saveService.getProfile()).quizNature;
        const nature = saved && QUIZ_STARTERS[saved] ? saved : null;
        let starter = (await this.saveService.getRoster())[0];
        if (owed === 'starter') {
            // No verdict to stock it from: the quiz is asked again, and its
            // result picks the Partner too (`firstQuiz`).
            if (!nature) {
                this.askLength();
                return;
            }
            starter = await this.saveService.completeQuiz(nature, QUIZ_STARTERS[nature][0]);
            void this.guildRegistry.register(starter, 'quiz', { nature });
        }
        if (nature) await this.revealStarter(nature, starter.species);
        await this.choosePartner(starter.species);
        await this.changeScene();
    }

    /**
     * The quiz verdict, with the starter's own portrait doing the talking,
     * and the line that says the tent can be revisited (`quiz-reveal.ts`).
     */
    private async revealStarter(nature: string, species: string): Promise<void> {
        const dexNo = parseInt(getPMDSpriteInfo(species).spriteId, 10) || 0;
        const natureLabel = this.trans.instant(`natures.${nature}`) || nature;
        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: {
                    lines: quizRevealLines((key, params) => this.trans.instant(key, params), {
                        natureLabel,
                        species,
                        dexNo,
                    }),
                },
                disableClose: true,
            },
        );
        await firstValueFrom(ref.closed);
    }

    /** One-time partner pick; the choice joins the party at level 5. */
    private async choosePartner(starterSpecies: string): Promise<void> {
        const ref = this.dialogService.open<
            PartnerSelectDialogComponent,
            PartnerSelectData,
            string
        >(PartnerSelectDialogComponent, {
            data: { excludeSpecies: starterSpecies },
            disableClose: true,
        });
        const partner = await firstValueFrom(ref.closed);
        if (partner) {
            // Stamps partnerRosterId — the story cast anchor (doc 13 §13)
            const entry = await this.saveService.recruitPartner(partner);
            void this.guildRegistry.register(entry, 'partner');
        }
    }

    override onPreload() {}

    override onCreate() {
        // MusicService, not Phaser sound: the quiz theme follows the master
        // sliders and crossfades from the menu theme
        this.music.play(QUIZ_BGM, { fadeInMs: 400, crossfadeMs: 300 });
    }

    override onShutdown(): void {
        this.sound.stopAll();
    }

    public async changeScene(): Promise<void> {
        this.sound.stopAll();
        this.menuController.clear();
        const exit = quizExit(this.returnTo);
        if (!exit.coldStart) {
            // Back to whoever opened the tent, at the spawn point they named:
            // `transitionToKey` like `ClubScene.leave()`, because a scene we
            // were opened FROM is already registered and re-adding its class
            // here would drag a second district into this bundle.
            this.transitionToKey(exit.scene, { from: exit.from });
            return;
        }
        // The first run, out of the main menu: nothing has been started to go
        // back to. The story begins on the beach (doc 15 A1-1) when there is a
        // Partner to find the hero there; without one (the pick failed to
        // save) the square is the only place to arrive.
        if ((await beachOwed(this.storyState, this.saveService)) !== null) {
            await this.transitionTo(Scenes.BeachIntro);
            return;
        }
        await this.transitionTo(Scenes.HubWorld);
    }
}
