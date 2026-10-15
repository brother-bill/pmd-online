import { Injectable, inject } from '@angular/core';
import { DatabaseService, TutorialSkipSettlementSchema, tutorialSkipCompletedFlag, tutorialSkipInstanceFlag, type TutorialSkipSettlement } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';
import { HomeDeedsService } from '../home/home-deeds.service';

/** Local-only recovery core. Scene eligibility, cancellation, input retirement
 * and pre-gameplay admission belong to the separately wired UI phase. */
@Injectable({ providedIn: 'root' })
export class TutorialSkipService {
    private readonly db = inject(DatabaseService);
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly story = inject(StoryStateService);
    private readonly deeds = inject(HomeDeedsService);
    private readonly recovering = new Map<string, Promise<boolean>>();

    /** Caller captures a fresh UUID once per actual skip, never from a seed.
     * Admission is durable BEFORE the first goods or story mutation. */
    async begin(input: TutorialSkipSettlement, callerActive: () => boolean = () => true, onAdmitted: () => void = () => {}): Promise<boolean> {
        const value = TutorialSkipSettlementSchema.parse(input);
        if (value.goods.some(row => row.destination !== undefined)) throw new Error('Recovery chooses item destinations');
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const active = () => this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn;
        let admitted: boolean | null;
        try {
            admitted = await this.db.withSaveMutation(generation, () => active() && callerActive(), async owned => {
                const profile = await this.save.getProfile();
                if (!owned() || profile.storyFlags['tutorial-child-found'] || profile.storyFlags['tutorial-reward-paid']) return false;
                if (profile.storyFlags[tutorialSkipCompletedFlag(value.id)] ||
                    (value.runInstanceId && profile.storyFlags[tutorialSkipInstanceFlag(value.runInstanceId)])) return false;
                return this.db.beginTutorialSkipSettlement(value, owned);
            });
        } catch {
            // A rejected insert acknowledgement is not proof that nothing
            // committed. Confirm the actual local manifest before releasing
            // the scene. A failed read remains uncertain and propagates.
            const pending = await this.db.getTutorialSkipSettlement();
            admitted = !!pending && JSON.stringify({ ...pending, goods: pending.goods.map(({ destination: _destination, ...row }) => row) }) === JSON.stringify(value);
        }
        if (admitted) onAdmitted();
        if (!admitted || !active() || this.db.saveGeneration !== generation) return false;
        return this.recoverPending();
    }

    async recoverPending(): Promise<boolean> {
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const active = () => this.db.saveGeneration === generation && this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn;
        const pending = await this.db.getTutorialSkipSettlement();
        if (!active()) return false;
        if (!pending) return true;
        const key = `${generation}:${account}:${signedIn}:${pending.id}`;
        const previous = this.recovering.get(key);
        if (previous) return previous;
        const work = this.recover(pending, generation, active).finally(() => {
            if (this.recovering.get(key) === work) this.recovering.delete(key);
        });
        this.recovering.set(key, work);
        return work;
    }

    private async recover(pending: TutorialSkipSettlement, generation: number, active: () => boolean): Promise<boolean> {
        if (!(await this.save.settleTutorialSkipGoods(pending, generation, active)) || !active()) return false;
        // HomeDeeds owns its own save barrier. Never call it inside another.
        await this.deeds.grantTutorialPlot(active);
        if (!active() || (await this.save.getHomeIfOwned(active))?.tier === undefined) return false;
        for (const beat of ['act1.awakening', 'act1.tutorial']) {
            const marked = await this.db.withSaveMutation(generation, active, async owned => {
                await this.story.markBeat(beat, owned);
                return owned();
            });
            if (!marked) return false;
        }
        // No found-child, quest payment/materials/RP or home.arrival stamps.
        // Real welcome presentation consumes pending-home only in phase two.
        return this.save.finishTutorialSkip(pending, generation, active);
    }
}
