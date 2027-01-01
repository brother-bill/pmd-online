import { inject } from '@angular/core';
import { BaseScene } from '../../../../core/scenes/base/base.scene';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../../core/scenes/base/scene-load-visit';
import { LanguagePackService } from '../../../../core/services/i18n/language-pack.service';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { RosterFullError, SaveService } from '../../../../core/services/save/save.service';
import type { MenuOption } from '../../../../shared/components/menu/menu-option.model';
import { MusicService } from '../../../../core/services/music/music.service';
import { QUIZ_BGM } from '../../../../shared/config/music-registry';
import { StoryTextDialogComponent } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PartnerSelectDialogComponent } from '../../ui/dialog/partner-select-dialog/partner-select-dialog.component';
import type { PartnerSelectData } from '../../ui/dialog/partner-select-dialog/partner-select-dialog.component';
import { StarterChoiceDialogComponent } from '../../ui/dialog/starter-choice-dialog/starter-choice-dialog.component';
import type { StarterChoiceData, StarterChoiceResult } from '../../ui/dialog/starter-choice-dialog/starter-choice-dialog.component';

import { quizExit } from './quiz-return';
import { quizNatureLines, quizStarterLines } from './quiz-reveal';
import { beachOwed } from '../beach-intro/intro-owed';
import { StoryStateService } from '../../services/story-state.service';
import type { PersonalityQuizSceneData, QuizReturn } from './quiz-return';
import {
    QUIZ_LENGTHS,
    QUIZ_NATURES,
    QUIZ_SCORING,
    addAnswerPoints,
    askableQuestion,
    askableQuestionIds,
    leadingNature,
    emptyNatureScores,
    forgetQuizLength,
    isQuizStarter,
    pickQuizQuestions,
    quizNewcomer,
    quizStarterPair,
    quizResumeStorage,
    rememberQuizLength,
    resumedQuizLength,
} from './quiz-sitting';
import type { QuizLength } from './quiz-sitting';
import { keptStarterGender, starterGender } from './starter-gender';
import type { OnboardingOwed } from '../../../../shared/lib/save-repair/onboarding-owed';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';

export class PersonalityQuizScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly trans = inject(TranslationService);
    private readonly languagePack = inject(LanguagePackService);
    private readonly databaseService = inject(DatabaseService);
    private readonly saveService = inject(SaveService);
    private readonly music = inject(MusicService);
    private readonly dialogService = inject(DialogService);
    private readonly guildRegistry = inject(RegistryService);
    private readonly session = inject(PartySessionService);
    private readonly storyState = inject(StoryStateService);
    private readonly uiSfx = inject(UiSfxService);

    private currentQuestionIndex = 0;
    private selectedQuestionIds: string[] = [];
    private natureScores: Record<string, number> = {};
    /** The pool's question ids, read once per sitting from the i18n pack. */
    private questionIds: string[] = [];
    /** Who opened the quiz, and where they want the player put back. */
    private returnTo: QuizReturn | null = null;
    /** What this visit reads before its first screen. The curtain stays down for it. */
    private opening?: Promise<OnboardingOwed | null>;

    constructor() {
        super(Scenes.PersonalityQuiz);
    }

    override async onInit(data?: object) {
        this.returnTo = (data as PersonalityQuizSceneData | undefined)?.returnTo ?? null;

        // todo-bt can't do this in prod: Uncaught (in promise) Error: Cannot clear database in production
        // await this.databaseService.clearDatabase();

        // Initialize scores for all possible natures
        this.natureScores = emptyNatureScores();
        this.selectedQuestionIds = [];
        this.currentQuestionIndex = 0;

        this.opening = this.readOpening();
        let owed: OnboardingOwed | null;
        try {
            owed = await this.opening;
        } catch (error) {
            if (error instanceof SceneLoadCancelled) return;
            throw error;
        }
        if (owed) {
            await this.resumeOnboarding(owed);
            return;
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
     * The questions, once there is a pack to read them (and everything else
     * the quiz says) from, and what the first run still owes past its
     * result: a reload on the reveal or the partner pick, or a save the old
     * order left with no Partner, picks up there rather than asking the quiz
     * again (`onboarding-owed.ts`). A save that cannot be read is not one that
     * owes nothing: the quiz asked again there could bring a second starter.
     */
    private async readOpening(): Promise<OnboardingOwed | null> {
        if (!this.readQuestions()) await this.waitForText();
        if (this.returnTo) return null;
        const owed = () => this.saveService.onboardingOwed();
        try {
            return await owed();
        } catch (error) {
            this.logger.error('Could not read what the first run still owes', error);
            return this.behindCurtain(owed);
        }
    }

    /** Read the pool's ids from the pack; false when there is no question to ask in it. */
    private readQuestions(): boolean {
        this.questionIds = askableQuestionIds(this.trans.instant('personality_quiz.questions'));
        return this.questionIds.length > 0;
    }

    /**
     * No language pack came at boot (PMD-ONLINE-HZ): ask again.
     */
    private waitForText(): Promise<void> {
        return this.behindCurtain(async () => {
            await this.languagePack.ready();
            if (!this.readQuestions()) throw new Error('Questions translations not found');
        });
    }

    /**
     * `read` again behind the loading curtain, and when it still fails let
     * the card offer Try again, for as long as the player stays.
     */
    private async behindCurtain<T>(read: () => Promise<T>): Promise<T> {
        // The main menu's rows are still up until the quiz opens its own menu.
        this.menuController.clear();
        // At its time limit the card offers Try again rather than lifting:
        // there is no menu under it yet.
        this.sceneLoading?.begin(this.scene.key, { onExpire: 'stall' });
        // Past `init`: a scene started again (that Try again) has its loader
        // still marked shut down there, which reads as a visit already over.
        await Promise.resolve();
        const visit = new SceneLoadVisit(this);
        try {
            for (;;) {
                try {
                    return await visit.wait(read());
                } catch (error) {
                    if (error instanceof SceneLoadCancelled) throw error;
                    this.logger.error('The quiz could not open', error);
                }
                await visit.wait(new Promise<void>(retry => this.sceneLoading?.askRetry(this.scene.key, { retry })));
            }
        } finally {
            visit.close();
        }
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
        const question = askableQuestion(this.trans.instant(`personality_quiz.questions.${currentQuestionId}`));
        const questionScores = QUIZ_SCORING[currentQuestionId];

        if (!question || !questionScores) {
            this.logger.error(`Question or scores not found for ${currentQuestionId}`);
            // On to the next one: stopping here left a menu that did nothing.
            this.currentQuestionIndex++;
            this.updateMenuOptions();
            return;
        }

        const options: MenuOption[] = Object.entries(question.options).map(
            ([optionId, option]) => ({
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
        // A tie (an all-zero sitting is one, of all sixteen) goes to one of
        // the leaders at random, never to the nature listed first
        // (`quiz-sitting.ts`). Only an empty score sheet leaves no leader.
        const leading = leadingNature(this.natureScores);
        const dominantNature = leading.nature || QUIZ_NATURES[0];
        const pair = quizStarterPair(dominantNature);
        if (!pair) {
            this.logger.error(`No starters for nature ${dominantNature}`);
            return;
        }

        this.logger.debug(`Dominant nature: ${dominantNature} with score ${leading.score}`);
        this.logger.debug(`Matched Pokémon: ${pair.join(', ')}`);

        await this.databaseService.saveQuizAnswer('result', QUIZ_NATURES.indexOf(dominantNature));

        // The starter the player chooses becomes the starter/leader (doc 09
        // §4); retakes add a starter without resetting quizCompletedAt. A save
        // that finished a quiz but never got its Partner is still on its
        // first run: asked BEFORE this quiz's starter joins, which `cast()`
        // would otherwise adopt as the Partner.
        const quizDone = await this.saveService.isQuizCompleted();
        const owed = await this.saveService.onboardingOwed();
        const firstQuiz = !quizDone || owed !== null;
        // A save with no starter yet records the verdict BEFORE the choice, so
        // a reload on the choice is a save owing its starter and Play brings
        // it back here (`resumeOnboarding`). A tent retake writes nothing
        // until the choice is made: a reload there is back in town.
        if (!quizDone || owed === 'starter') await this.saveService.recordQuizVerdict(dominantNature);

        // A retake brings a starter, which a full roster has no place for
        // (doc 93 §5.3). The tent asks before the sitting; this is the same
        // answer for a roster that filled while the questions were answered.
        if (!firstQuiz && !(await this.saveService.canAddToRoster())) {
            await this.refuseFullRoster();
            return;
        }

        // The nature first, then who the player is: one of its three, or any starter.
        await this.revealNature(dominantNature);
        const { species: chosen, gender } = await this.chooseStarter(dominantNature);
        let starter: PmdRosterEntry;
        try {
            starter = await this.saveService.completeQuiz(dominantNature, chosen, gender);
        } catch (error) {
            if (!(error instanceof RosterFullError)) throw error;
            await this.refuseFullRoster();
            return;
        }
        this.registerStarter(starter);
        // A retake's starter leads now (`completeQuiz`), so a party or Zosma
        // has to draw the player as it, as after a leader swap at Chansey.
        if (!firstQuiz) void this.session.reannounceIdentity();

        // Who the player now is — BEFORE the partner pick, so they know who
        // they're choosing a partner FOR.
        await this.revealStarter(chosen);

        // First quiz only (doc 13 §2): pick the Partner, never the species
        // just chosen. Tent retakes skip this; the bond is already made.
        if (firstQuiz && !(await this.choosePartner(chosen))) return;

        await this.changeScene();
    }

    /** A retake with no roster place: the remedy line, then back to the tent. Nothing was written. */
    private async refuseFullRoster(): Promise<void> {
        await this.say([this.trans.instant('story.register.cap.full_hint')]);
        await this.changeScene();
    }

    /**
     * Back to the step a reload interrupted: the starter choice the stamped
     * verdict never got an answer to, then the reveal and the partner pick,
     * then on as the first run goes. Nothing else in the save is touched.
     */
    private async resumeOnboarding(owed: OnboardingOwed): Promise<void> {
        forgetQuizLength(quizResumeStorage());
        const saved = (await this.saveService.getProfile()).quizNature;
        const nature = saved && quizStarterPair(saved) ? saved : null;
        let starter = (await this.saveService.getRoster())[0];
        if (owed === 'starter') {
            // No verdict to choose from: the quiz is asked again, and its
            // result picks the Partner too (`firstQuiz`).
            if (!nature) {
                this.askLength();
                return;
            }
            await this.revealNature(nature);
            const { species: chosen, gender } = await this.chooseStarter(nature);
            starter = await this.saveService.completeQuiz(nature, chosen, gender);
            this.registerStarter(starter);
            await this.revealStarter(chosen);
        } else {
            // The starter is in: the nature shown beside it is ITS own, never
            // the profile's pending verdict, which a free pick outside the
            // pair (#2171) leaves naming two other Pokémon.
            const own = await this.saveService.natureOf(starter);
            if (own) await this.revealNature(own);
            await this.revealStarter(starter.species);
        }
        if (!(await this.choosePartner(starter.species))) return;
        await this.changeScene();
    }

    /**
     * File the starter with the Guild Register (doc 28 §1). Never awaited
     * into the reveal: the register is a networked door, and the quiz must
     * finish at exactly the same pace offline as online. Offline the call
     * queues and the seal lands on a later hub entry.
     *
     * The mint names the starter's OWN nature (`completeQuiz` records it).
     * A starter chosen outside the nature's three has none, and is filed all
     * the same: the register picks a nature that suits the species
     * (`starterMintNatures`), so a free pick is sealed like its Partner
     * (#5850). Only Klefki, which no nature offers, cannot be filed.
     */
    private registerStarter(starter: PmdRosterEntry): void {
        void this.guildRegistry.register(starter, 'quiz', starter.quizNature ? { nature: starter.quizNature } : {});
    }

    /** The quiz's verdict: the nature, before the player chooses who they are. */
    private async revealNature(nature: string): Promise<void> {
        await this.say(quizNatureLines((key, params) => this.trans.instant(key, params), {
            natureLabel: this.natureLabel(nature),
        }));
    }

    /**
     * Who the player is (owner 2026-12-02): the nature's two and its newcomer
     * (owner 2026-12-22) side by side, or after "None of these, let me choose"
     * any of the full list, then "Start as …?".
     * The gender the player confirmed is kept wherever the species can have
     * it (`keptStarterGender`): both ways to a result ask. A result with no
     * answer of the player's takes the nature's rule (`starterGender`), so
     * one that disagrees with the rule where the rule is fixed (a pair's
     * column, the newcomer's row, a table leaning, a single-gender species)
     * is put right here, and only a tie takes the dialog's roll. Always a starter; anything else (a dialog closed by
     * something other than its own Yes) is the pair's first, male.
     */
    private async chooseStarter(nature: string): Promise<StarterChoiceResult> {
        const pair = quizStarterPair(nature);
        const newcomer = quizNewcomer(nature);
        if (!pair || !newcomer) throw new Error(`No starters for nature ${nature}`);
        const ref = this.dialogService.open<StarterChoiceDialogComponent, StarterChoiceData, StarterChoiceResult>(
            StarterChoiceDialogComponent,
            { data: { natureLabel: this.natureLabel(nature), pair, newcomer }, disableClose: true },
        );
        const chosen = await firstValueFrom(ref.closed);
        const answer = chosen && isQuizStarter(chosen.species) ? chosen : { species: pair[0] };
        const { species } = answer;
        const gender = keptStarterGender(species, answer)
            ?? starterGender(species, pair, () => answer.gender, newcomer);
        return gender ? { species, gender } : { species };
    }

    /**
     * Who the player now is, with the starter's own portrait doing the
     * talking, and the line that says the tent can be revisited
     * (`quiz-reveal.ts`).
     */
    private async revealStarter(species: string): Promise<void> {
        const dexNo = getPMDSpecies(species)?.num ?? 0;
        await this.say(quizStarterLines((key, params) => this.trans.instant(key, params), { species, dexNo }));
    }

    private natureLabel(nature: string): string {
        return this.trans.instant(`natures.${nature}`) || nature;
    }

    private async say(lines: StoryTextData['lines']): Promise<void> {
        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
            data: { lines },
            disableClose: true,
        });
        await firstValueFrom(ref.closed);
    }

    /**
     * One-time partner pick; the choice joins the party at level 5. True once
     * the save has its Partner and the first run may go on to the beach.
     *
     * The pick has no cancel, but something else can still close it (a
     * scene handoff, a replaced save, `closeAll()`), and a write can fail.
     * Neither may walk on to the square without a Partner, which used to
     * skip the beach and the tutorial (player report 2026-12-03). So while
     * this scene stands and the save still owes its Partner, the pick is
     * asked again; once the scene has gone, this goes nowhere and writes
     * nothing, and the next Play resumes at the pick (`onboarding-owed.ts`).
     */
    private async choosePartner(starterSpecies: string): Promise<boolean> {
        for (;;) {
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
                try {
                    // Stamps partnerRosterId — the story cast anchor (doc 13 §13)
                    const entry = await this.saveService.recruitPartner(partner);
                    void this.guildRegistry.register(entry, 'partner');
                    return true;
                } catch (error) {
                    this.logger.error('Could not save the Partner', error);
                }
            }
            if (!this.scene.isActive()) return false;
            const owed = await this.saveService.onboardingOwed();
            if (owed === 'partner') continue;
            if (owed === 'starter') {
                // The save under this scene was replaced by one with no starter.
                await this.resumeOnboarding(owed);
                return false;
            }
            return true;
        }
    }

    override onPreload() {}

    override onCreate() {
        // MusicService, not Phaser sound: the quiz theme follows the master
        // sliders and crossfades from the menu theme
        this.music.play(QUIZ_BGM, { fadeInMs: 400, crossfadeMs: 300 });
        return this.opening?.then(() => undefined);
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
        // Partner to find the hero there. The first run never gets here
        // without one (`choosePartner` asks until it is saved); a save whose
        // beach is already behind it (a tutorial skipped) goes to the square.
        if ((await beachOwed(this.storyState, this.saveService)) !== null) {
            await this.transitionTo(Scenes.BeachIntro);
            return;
        }
        await this.transitionTo(Scenes.HubWorld);
    }
}
