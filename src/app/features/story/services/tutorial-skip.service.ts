import { Injectable, inject } from '@angular/core';
import { DatabaseService, TutorialSkipSettlementSchema, sameTutorialSkip, tutorialSkipCompletedFlag, tutorialSkipInstanceFlag, type TutorialSkipSettlement } from '../../../core/services/database/database.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import { StoryStateService } from './story-state.service';
import { HomeDeedsService } from '../../home/services/home-deeds.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';

/** Local-only recovery core. Scene eligibility, cancellation, input retirement
 * and pre-gameplay admission belong to the separately wired UI phase. */
@Injectable({ providedIn: 'root' })
export class TutorialSkipService {
    private readonly db = inject(DatabaseService);
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly rosterIdentity = inject(RosterIdentityService);
    private readonly story = inject(StoryStateService);
    private readonly deeds = inject(HomeDeedsService);
    private readonly crashReports = inject(CrashReportService);
    private readonly recovering = new Map<string, Promise<boolean | 'stale'>>();
    /** Blocked passes per settlement id this page session; the next one salvages. */
    private readonly blocked = new Map<string, number>();

    /** Caller captures a fresh UUID once per actual skip, never from a seed.
     * Admission is durable BEFORE the first goods or story mutation. */
    async begin(input: TutorialSkipSettlement, callerActive: () => boolean = () => true, onAdmitted: () => void = () => {}): Promise<boolean> {
        const value = TutorialSkipSettlementSchema.parse(input);
        if (value.goods.some(row => row.destination !== undefined)) throw new Error('Recovery chooses item destinations');
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const active = () => this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn;
        // The register may name a member anew between the capture and the record.
        const idOf = (id: string) => this.rosterIdentity.currentId(id);
        let admitted: boolean | null;
        try {
            admitted = await this.db.withSaveMutation(generation, () => active() && callerActive(), async owned => {
                const profile = await this.save.getProfile();
                if (!owned() || profile.storyFlags['tutorial-child-found'] || profile.storyFlags['tutorial-reward-paid']) return false;
                if (profile.storyFlags[tutorialSkipCompletedFlag(value.id)] ||
                    (value.runInstanceId && profile.storyFlags[tutorialSkipInstanceFlag(value.runInstanceId)])) return false;
                return this.db.beginTutorialSkipSettlement(value, owned, idOf);
            });
        } catch {
            // A rejected insert acknowledgement is not proof that nothing
            // committed. Confirm the actual local manifest before releasing
            // the scene. A failed read remains uncertain and propagates.
            const pending = await this.db.getTutorialSkipSettlement();
            admitted = !!pending && sameTutorialSkip(pending, value, idOf);
        }
        if (admitted) onAdmitted();
        if (!admitted || !active() || this.db.saveGeneration !== generation) return false;
        return this.recoverPending();
    }

    /**
     * Replay a pending local settlement, if there is one. True once nothing is
     * pending. Every Play and the skip overlay's retry come through here, so a
     * settlement that cannot finish must never fail the same way for ever
     * (owner prod 2026-10-20: every Play refused, the save untouched):
     *
     * - a save replaced mid-recovery (a boot sync restoring the cloud save)
     *   re-reads the new save rather than failing, a bounded number of times;
     *   a changed account or session still stops, because that is someone
     *   else's save;
     * - a settlement the profile already records as complete is retired;
     * - a recovery that stops on a step while the save is still ours is
     *   reported (`tutorial-skip/recovery`, with the step), and the next pass
     *   for the same settlement salvages: it finishes with whatever could be
     *   credited, so the retry the failure notice asks for cannot fail again.
     */
    async recoverPending(): Promise<boolean> {
        const account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        for (let pass = 0; pass < BALANCE.tutorialSkipStaleRereads; pass++) {
            const outcome = await this.recoverCurrentSave();
            if (outcome !== 'stale') return outcome;
            if (this.auth.accountVersion !== account || this.auth.isSignedIn() !== signedIn) return false;
        }
        return false;
    }

    private async recoverCurrentSave(): Promise<boolean | 'stale'> {
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const active = () => this.db.saveGeneration === generation && this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn;
        let pending: TutorialSkipSettlement | null;
        try {
            pending = await this.db.getTutorialSkipSettlement();
        } catch (error) {
            if (!active()) return 'stale';
            return this.discardUnreadable(error, generation, active);
        }
        if (!active()) return 'stale';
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

    private async recover(pending: TutorialSkipSettlement, generation: number, active: () => boolean): Promise<boolean | 'stale'> {
        const pass = (this.blocked.get(pending.id) ?? 0) + 1;
        const salvage = pass >= BALANCE.tutorialSkipSalvageAfter;
        const unpaid: string[] = [];
        let stop: RecoveryStop;
        try {
            stop = await this.replay(pending, generation, active, salvage, unpaid);
        } catch (error) {
            if (!active()) return 'stale';
            this.crashReports.captureException(error, { tags: { where: 'tutorial-skip/recovery', 'tutorial_skip.pass': String(pass) },
                fingerprint: ['tutorial-skip/recovery', 'error'] });
            stop = 'error';
        }
        if (stop === 'done') {
            this.blocked.delete(pending.id);
            if (salvage || unpaid.length) this.report('salvaged', { pass, unpaid: unpaid.join(',') || 'none' });
            return true;
        }
        if (!active()) return 'stale';
        // A pass queued behind a save replacement finds its row gone (or
        // replaced): that is a new save to read, not a blocked step.
        const current = await this.db.getTutorialSkipSettlement().catch(() => pending);
        if (!active() || current?.id !== pending.id) return 'stale';
        this.blocked.set(pending.id, pass);
        this.report(stop, { pass: String(pass), salvage: String(salvage) });
        return false;
    }

    private async replay(pending: TutorialSkipSettlement, generation: number, active: () => boolean,
        salvage: boolean, unpaid: string[]): Promise<RecoveryStop> {
        const flags = (await this.save.getProfile()).storyFlags;
        if (!active()) return 'goods';
        if (flags[tutorialSkipCompletedFlag(pending.id)] || (pending.runInstanceId && flags[tutorialSkipInstanceFlag(pending.runInstanceId)])) {
            // Already complete (another tab finished it, or it came back with
            // a restored save): nothing is left to credit, only the row.
            return await this.save.finishTutorialSkip(pending, generation, active, { stamp: false }) ? 'done' : 'finish';
        }
        if (!(await this.save.settleTutorialSkipGoods(pending, generation, active, { salvage, unpaid })) || !active()) return 'goods';
        // A skip leaves the dungeon, which frees every stuck item (doc 30
        // §1.4). Clearing flags is idempotent, so a replayed pass is safe.
        await this.save.unstickAll(active);
        if (!active()) return 'goods';
        // HomeDeeds owns its own save barrier. Never call it inside another.
        try {
            await this.deeds.grantTutorialPlot(active);
        } catch (error) {
            if (!salvage) throw error;
            unpaid.push('plot');
        }
        if (!active()) return 'plot';
        if ((await this.save.getHomeIfOwned(active))?.tier === undefined) {
            if (!salvage) return 'plot';
            // The square heals a granted beat without a tier on entry
            // (`HomeDeedsService.healGrantedPlot`).
            if (!unpaid.includes('plot')) unpaid.push('plot');
        }
        for (const beat of ['act1.awakening', 'act1.tutorial']) {
            const marked = await this.db.withSaveMutation(generation, active, async owned => {
                await this.story.markBeat(beat, owned);
                return owned();
            });
            if (!marked) return 'beats';
        }
        // No completion reward (owner 2026-12-04): a skip keeps what it carried
        // off the floor and nothing else. The thanks reward's Poké, RP and
        // materials, the floor items it did not pick up and any experience
        // top-up are the tutorial's to pay, not the skip's (the 2026-12-02
        // skip grant is withdrawn). No found-child or home.arrival stamps.
        // Real welcome presentation consumes pending-home only in phase two.
        return await this.save.finishTutorialSkip(pending, generation, active, { verify: !salvage }) ? 'done' : 'finish';
    }

    /** A row this build cannot parse can never be replayed: retire it, and say what it held. */
    private async discardUnreadable(error: unknown, generation: number, active: () => boolean): Promise<boolean | 'stale'> {
        const raw = await this.db.withSaveMutation(generation, active, owned => this.db.discardUnreadableTutorialSkipSettlement(owned));
        if (!active()) return 'stale';
        if (raw === null) return false;
        this.crashReports.captureException(error, { tags: { where: 'tutorial-skip/recovery', 'tutorial_skip.stop': 'unreadable' },
            extra: { settlement: raw }, fingerprint: ['tutorial-skip/recovery', 'unreadable'] });
        return true;
    }

    private report(stop: RecoveryStop | 'salvaged', tags: Record<string, string | number>): void {
        this.crashReports.captureDegradation('tutorial-skip/recovery', `Tutorial skip recovery ${stop === 'salvaged' ? 'salvaged' : 'blocked'}`,
            { 'tutorial_skip.stop': stop, ...Object.fromEntries(Object.entries(tags).map(([key, value]) => [`tutorial_skip.${key}`, String(value)])) });
    }
}

/** Where a recovery pass stopped. Anything but 'done' leaves the row pending. */
type RecoveryStop = 'done' | 'goods' | 'plot' | 'beats' | 'finish' | 'error';
