import { Injectable, inject, makeEnvironmentProviders, provideAppInitializer, type EnvironmentProviders } from '@angular/core';
import {
    MyLanternResponseSchema,
    isLanternPending,
    isWritableLanternWord,
    parseLanternWall,
    pmdLanterns,
    type LanternWall,
    type LanternWord,
    type PutMyLanternRequest,
    type StoryLantern,
} from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { activeSaveSlot } from '../../../core/services/save-slots/save-slot-pointer';
import { SavePushedEvents } from '../../../core/services/sync/save-pushed';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';
import { timeoutSignal } from '../../../shared/lib/util/timeout-signal';
import {
    LANTERN_ACT4_BEAT,
    LANTERN_KECLEON_DINNER_BEAT,
    LANTERN_WALL_BEAT,
    townsfolkLanterns,
    type LanternTownsfolkRow,
} from '../config/lantern-townsfolk.config';
import { canWriteLantern } from '../lib/lantern-wall';
import { StoryStateService } from './story-state.service';

const WALL_PATH = pmdLanterns.pmdGetLanternWall.path;
const MINE_PATH = pmdLanterns.pmdPutMyLantern.path;

/** How a write at the wall or the festival ended. */
export type LanternWriteOutcome =
    /** Kept in this save slot, pending until a landed save push sends it. */
    | 'written'
    /** This save already wrote one this game day (doc 92 §2.4). */
    | 'once-a-day'
    /** Not a word the picker offers (unknown or retired): nothing written. */
    | 'refused';

/**
 * The lantern wall's client half (doc 92 §7): the save's own lantern, the
 * server's daily sample, the town's own set, and the queue that sends the
 * player's lantern.
 *
 * - **Writing is local first.** `write` keeps the lantern in this slot's
 *   story save (its `lantern` field), pending, offline and for a guest too. It never waits on
 *   the network.
 * - **The queue rides a landed save push**, beside the unlock ledger's flush
 *   (`SavePushedEvents`): that PUT has already proved a live session, a
 *   reachable server and a save this account may push for (`mayPushAs`), so a
 *   guest save is never sent as anyone's. `flush` sends only a pending
 *   lantern, one request at most, never throws, and is never awaited by
 *   anything a player waits on.
 * - **Reading is public** (`GET /pmd/lanterns`): a guest reads the wall too.
 *   A signed-in caller's request carries the session, so the server leaves
 *   their own lantern out of the sample (their client draws it).
 *
 * Not behind the online-play consent gate (doc 92 §5.5, decided): the wall is
 * anonymous keyed words, which nobody can say anything to anyone through.
 * Nothing here crosses the P2P link or the Zosma relay (doc 92 §8).
 */
@Injectable({ providedIn: 'root' })
export class LanternWallService {
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly online = inject(ONLINE_FEATURES);
    private readonly pushed = inject(SavePushedEvents);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly storyState = inject(StoryStateService);

    /** Collapses concurrent flushes into one (`flush`). */
    private inFlight: Promise<void> | null = null;
    /**
     * The day's sample, kept until its roll (`wall`), for the account that
     * read it: a sign-in or a switch changes whose lantern the server leaves out.
     */
    private sample: { readonly wall: LanternWall; readonly expiresAt: number; readonly account: number } | null = null;
    private stopListening: (() => void) | null = null;

    /** Listen for landed save pushes. Called once at boot (`provideLanternWall`). */
    start(): void {
        if (this.stopListening) return;
        this.stopListening = this.pushed.listen(() => void this.flush());
    }

    /** Today's game day key (`gameDayKey`, on the game clock). */
    today(): string {
        return this.clock.gameDay();
    }

    /** This save slot's lantern, or null. */
    own(): Promise<StoryLantern | null> {
        return this.storyState.lantern();
    }

    /** May this save write a lantern today? */
    async canWriteToday(): Promise<boolean> {
        return canWriteLantern(await this.own(), this.today());
    }

    /** Has the wall gone up in this save (A2-4b played)? */
    wallStands(): Promise<boolean> {
        return this.storyState.hasBeat(LANTERN_WALL_BEAT);
    }

    /** The town's own lanterns this save's wall carries (doc 92 §4). */
    async townsfolk(): Promise<LanternTownsfolkRow[]> {
        const [act2, act4, kecleonDinner, savings] = await Promise.all([
            this.storyState.hasBeat(LANTERN_WALL_BEAT),
            this.storyState.hasBeat(LANTERN_ACT4_BEAT),
            this.storyState.hasBeat(LANTERN_KECLEON_DINNER_BEAT),
            this.storyState.getChoice('bidoof-savings'),
        ]);
        return townsfolkLanterns({
            act2,
            act4,
            kecleonDinner,
            savings: savings === 'take' || savings === 'refuse' ? savings : null,
        });
    }

    /**
     * Write the player's lantern into this save slot, replacing any earlier
     * one, pending until a landed save push sends it. Once a game day; the
     * check is made again inside the save's lock, so two quick presses write
     * one lantern.
     */
    async write(word: LanternWord): Promise<LanternWriteOutcome> {
        if (!isWritableLanternWord(word)) return 'refused';
        const dayKey = this.today();
        const writtenAt = this.clock.now().toISOString();
        const written = await this.storyState.updateLantern(current =>
            canWriteLantern(current, dayKey) ? { word, writtenAt, dayKey } : undefined,
        );
        return written ? 'written' : 'once-a-day';
    }

    /**
     * Today's sample of other players' lanterns, or null with no answer (no
     * server in this build, offline, a refusal, a body that is not the
     * wall's). Read once a game day and kept until the server's roll; a
     * failure is not kept, so the next opening of the panel asks again.
     * Never throws.
     */
    async wall(): Promise<LanternWall | null> {
        const account = this.auth.accountVersion;
        if (this.sample && this.sample.account === account && Date.now() < this.sample.expiresAt) return this.sample.wall;
        this.sample = null;
        if (!this.online) return null;
        try {
            const response = await pmdApiFetch(
                WALL_PATH,
                { headers: { Accept: 'application/json' }, signal: timeoutSignal(BALANCE.lanternWall.readTimeoutMs) },
                this.auth.isSignedIn() ? this.auth : undefined,
            );
            if (!response.ok) return null;
            const wall = parseLanternWall(await response.json());
            if (!wall) return null;
            const rollsAt = Date.parse(wall.nextRollAt);
            this.sample = { wall, expiresAt: Number.isNaN(rollsAt) ? 0 : rollsAt, account };
            return wall;
        } catch {
            return null;
        }
    }

    /**
     * The day's sample if `wall` has already read it for this account and it
     * has not rolled, else null. Never asks the server: the square draws the
     * wall with it on entry, and only the panel reads (doc 92 §5.4).
     */
    cachedWall(): LanternWall | null {
        const sample = this.sample;
        if (!sample || sample.account !== this.auth.accountVersion || Date.now() >= sample.expiresAt) return null;
        return sample.wall;
    }

    /**
     * Send this slot's lantern if it is pending (doc 92 §7). Safe to call at
     * any time: signed out, offline, in a build with no server, in the story
     * browser's dev slot or mid-flush it resolves to a no-op and the lantern
     * stays pending. Never rejects.
     */
    flush(): Promise<void> {
        this.inFlight ??= this.drain()
            .catch(() => undefined)
            .finally(() => {
                this.inFlight = null;
            });
        return this.inFlight;
    }

    private async drain(): Promise<void> {
        // The story browser's dev slot holds a save nobody played.
        if (this.storyDev.active()) return;
        if (!this.online || !this.auth.isSignedIn()) return;
        const lantern = await this.own();
        if (!lantern || !isLanternPending(lantern)) return;
        const body: PutMyLanternRequest = { word: lantern.word, writtenAt: lantern.writtenAt, saveSlot: activeSaveSlot() };
        let response: Response;
        try {
            response = await pmdApiFetch(
                MINE_PATH,
                {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify(body),
                    signal: timeoutSignal(BALANCE.lanternWall.writeTimeoutMs),
                },
                this.auth,
            );
        } catch {
            return; // no answer: still pending, for the next landed push
        }
        // A 200 answers the row as stored, a newer one written elsewhere
        // included; this save's own record is left as it is (doc 92 §7). A
        // 400 is a word this server refuses (retired since it was written):
        // sending it again would only be refused again, so the pending mark
        // goes and the lantern stays on this player's own wall.
        const settled =
            (response.ok && MyLanternResponseSchema.safeParse(await response.json().catch(() => null)).success) ||
            response.status === 400;
        if (!settled) return; // 401, 429, 5xx: still pending
        await this.markSent(lantern);
    }

    /** Stamp `sentAt` on the lantern that was sent, unless it was rewritten meanwhile. */
    private async markSent(sent: StoryLantern): Promise<void> {
        // The same clock as `writtenAt`, and never before it: a stamp
        // older than the write would leave the lantern pending for good.
        const now = Math.max(this.clock.now().getTime(), Date.parse(sent.writtenAt) || 0);
        await this.storyState.updateLantern(current =>
            current && current.word === sent.word && current.writtenAt === sent.writtenAt
                ? { ...current, sentAt: new Date(now).toISOString() }
                : undefined,
        );
    }
}

/** The queue listens from boot (`LanternWallService.start`). Provided once, in `app.config.ts`. */
export function provideLanternWall(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(LanternWallService).start())]);
}
