import type { KitchenSetup, KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenHostInput, KitchenIntent } from '../../../shared/lib/kitchen/kitchen-protocol';
import type { RestaurantSessionService } from '../../services/restaurant/restaurant-session.service';
import type { KitchenSessionStats } from '../../services/restaurant/restaurant-session';

/**
 * One service as the café scene sees it (doc 45 §3, §4.1): a handle on
 * `RestaurantSessionService` for as long as that service runs.
 *
 * Solo and a party are the same object — the session picks the loopback or
 * the party room (§3.6, §12) and this does not care which. What the scene
 * reads is what every client holds: the last applied authoritative state and
 * the tick before it (§3.5), the local chef's roster index, and whether this
 * client hosts right now (a migration can change that mid-service). What it
 * writes goes through the session: a chef's intents into the outbox, a host
 * input into the next frame (§16.6).
 *
 * The service is a root singleton that outlives one service, so the scene
 * never holds it directly: a handle is identity (`this.kitchen !== kitchen`
 * after an await means "a different service now"), and once `stop()`ped it
 * keeps the final state and stats readable (the results, the test API)
 * while the singleton moves on.
 */
export class KitchenLink {
    /** The local chef's roster index — fixed at tick 0 (the roster is). */
    readonly self: number;
    private live = true;
    private finalState: KitchenState | null = null;
    private finalStats: KitchenSessionStats | null = null;

    constructor(
        private readonly service: RestaurantSessionService,
        setup: KitchenSetup,
        /** A room of one: the loopback transport (Solo, the tutorial shift, offline). */
        readonly solo: boolean,
    ) {
        service.start(setup, { solo });
        this.self = Math.max(0, service.me);
    }

    /** The last applied authoritative state. */
    get state(): KitchenState {
        if (!this.live) return this.finalState!;
        return this.service.state()!;
    }

    /** The tick before `state`, and how far into the next one the clock is — the view's interpolation. */
    frame(): { prev: KitchenState; cur: KitchenState; alpha: number } {
        const interpolation = this.live ? this.service.interpolation() : null;
        if (interpolation) return interpolation;
        const state = this.state;
        return { prev: state, cur: state, alpha: 1 };
    }

    /** This client frames the service right now (solo: always). */
    get isHost(): boolean {
        return this.live ? this.service.isHost : (this.finalStats?.isHost ?? false);
    }

    /** The host's chef index, or -1 when the host is not seated (the HUD's tag). */
    get hostIndex(): number {
        const host = this.live ? this.service.hostId : (this.finalStats?.hostId ?? '');
        return this.state.chefs.findIndex(chef => chef.peer === host);
    }

    /**
     * The doors are closed: a one-day service's `ended`, a run day's `ended`
     * (frozen for the results until the host's `next`), or a run that is
     * `over`. No chef intent lands.
     */
    get ended(): boolean {
        const phase = this.state.phase;
        return phase === 'ended' || phase === 'over';
    }

    /** The last frame applied — live, where `stats()` is refreshed at 4 Hz. */
    get frameSeq(): number {
        return this.live ? this.service.frameSeq : (this.finalStats?.frameSeq ?? 0);
    }

    /** Phase, hash, host, desyncs, RTT, the sync chip's trouble flag. */
    stats(): KitchenSessionStats | null {
        return this.live ? this.service.stats() : this.finalStats;
    }

    /** The held direction when it changes (`mv` is superseded, §3.3). */
    move(d: KitchenDir): void {
        if (this.live) this.service.move(d);
    }

    /** One of the local chef's intents, as a press would. */
    submit(intent: KitchenIntent): void {
        if (this.live) this.service.submit(intent);
    }

    /** One host input into the next frame. False on a guest (only the host frames). */
    host(input: KitchenHostInput): boolean {
        return this.live && this.service.host(input);
    }

    /** Solo pause (§12) — the day card, the pause menu. A party cannot pause: a no-op there. */
    pause(): void {
        if (this.live && this.solo) this.service.setPaused(true);
    }

    resume(): void {
        if (this.live && this.solo) this.service.setPaused(false);
    }

    /** Leave the service (`ckBye` in a party), keeping the final state readable. */
    stop(): void {
        if (!this.live) return;
        this.finalState = this.service.state();
        this.finalStats = this.service.stats();
        this.live = false;
        this.service.stop();
    }
}
