import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { CollectGuildNightRewardResponseSchema, GUILD_ERROR_CODES, pmdGuilds } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { clearCollect, readCollects, recordCollect } from '../../../../core/services/grant/guild-night-rules';
import { activeSaveSlot } from '../../../../core/services/save-slots/save-slot-pointer';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pmdRoute } from '../../../../shared/lib/http/pmd-route';
import { guildOutcomeOf } from './guild-roll.model';
import { GuildRollService } from './guild-roll.service';

/** The session and the save a reward was asked for under, read before it is sent. */
interface Owner {
    readonly userId: number;
    readonly account: number;
    readonly generation: number;
}

/**
 * Hands guild night's reward to this save (doc 107 §7), as a money gift is
 * (`GiftService`): the key is stored for this save slot, then sent, and only
 * when the server says this key took the reward are the Poké and the receipt
 * written, together. So:
 *
 *  - a lost answer, a reload or a second tab asks again under the same key,
 *    and the receipt keeps a second answer from adding anything;
 *  - another slot or device has another key, is told so and adds nothing;
 *  - an account or a save that changed while the answer was out adds nothing,
 *    and the key stays for the one it belongs to.
 *
 * What is ready is `GuildRollService.mine()`'s, which needs no guild: a
 * reward stays earned after leaving. A reward whose answer was lost is no
 * longer in it, so the stored keys are asked about first.
 */
@Injectable({ providedIn: 'root' })
export class GuildNightCollectService {
    private readonly guilds = inject(GuildRollService);
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly db = inject(DatabaseService);
    private readonly http = inject(HttpClient);
    private readonly crashReports = inject(CrashReportService);

    /** The slot this page plays, whatever another tab switches to. */
    private readonly slot = activeSaveSlot();
    private running = false;

    /** Collect what is ready, the guild having just been read. The Poké added now; 0 while another pass runs. Never rejects. */
    async collect(): Promise<number> {
        if (this.running) return 0;
        this.running = true;
        try {
            return await this.collectAll();
        } catch (error) {
            this.crashReports.reportRejection('guild-night/collect')(error);
            return 0;
        } finally {
            this.running = false;
        }
    }

    private async collectAll(): Promise<number> {
        const userId = this.auth.isSignedIn() ? this.auth.user()?.id ?? null : null;
        if (userId === null) return 0;
        const asked = new Set<number>();
        if (this.nextFor(userId, asked) === null) return 0;
        const account = this.auth.accountVersion;
        // The save first: Poké put into one a restore then swaps out would be lost.
        if (!(await this.sync.settled())) return 0;
        const owner: Owner = { userId, account, generation: this.db.saveGeneration };
        let poke = 0;
        while (this.owns(owner)) {
            const rewardId = this.nextFor(userId, asked);
            if (rewardId === null) break;
            asked.add(rewardId);
            const added = await this.take(rewardId, owner);
            if (added === null) continue;
            poke += added;
            // It may have another one ready, and the card reads it too.
            await this.guilds.loadMine();
        }
        return poke;
    }

    /** What to ask for next: one whose answer never came, else the one that is ready. */
    private nextFor(userId: number, asked: ReadonlySet<number>): number | null {
        const pending = readCollects(this.slot).find(entry => entry.userId === userId && !asked.has(entry.rewardId));
        if (pending) return pending.rewardId;
        const ready = this.guilds.mine()?.nightReward?.ready?.id;
        return ready === undefined || asked.has(ready) ? null : ready;
    }

    /** One reward: the Poké it added, or null when it is still open and its key is kept. */
    private async take(rewardId: number, owner: Owner): Promise<number | null> {
        const collectKey = recordCollect(rewardId, owner.userId, this.slot);
        if (collectKey === null) return null;
        const answer = await pmdRoute(
            pmdGuilds.pmdCollectGuildNightReward,
            { params: { id: String(rewardId) }, body: { collectKey } },
            {
                http: this.http,
                schema: CollectGuildNightRewardResponseSchema,
                timeoutMs: BALANCE.guildRoll.requestTimeoutMs,
                session: this.auth,
            },
        );
        // Another account's session may have answered this one, so its no counts for nothing.
        if (!this.owns(owner)) return null;
        // Only "no such reward" ends it: under any other refusal an earlier, lost answer may have been a yes.
        if (!answer.ok && guildOutcomeOf(answer) !== GUILD_ERROR_CODES.rewardGone) return null;
        if (!answer.ok || !answer.data.collectedHere) {
            clearCollect(rewardId, this.slot);
            return 0;
        }
        const credit = await this.save.creditGuildNightReward(rewardId, answer.data.poke, () => this.owns(owner));
        if (credit === null) return null;
        clearCollect(rewardId, this.slot);
        if (credit === 'already') return 0;
        this.sync.markDirty();
        return answer.data.poke;
    }

    private owns(owner: Owner): boolean {
        return this.auth.accountVersion === owner.account && this.db.saveGeneration === owner.generation;
    }
}
