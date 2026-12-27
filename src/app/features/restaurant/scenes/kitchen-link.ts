import type { KitchenSetup, KitchenState } from '../lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenHostInput, KitchenIntent } from '../lib/kitchen/kitchen-protocol';
import type { RestaurantSessionService } from '../services/restaurant-session.service';
import type { KitchenSessionStats } from '../services/restaurant-session';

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
    private live = true;
    private finalState: KitchenState | null = null;
    private finalStats: KitchenSessionStats | null = null;
    private finalSelf = -1;

    /** Which of the service's sessions this handle opened — `stop()` never ends a later one. */
    private readonly opened: number;

    private constructor(
        private readonly service: RestaurantSessionService,
        /** The loopback transport (Solo, the tutorial shift, offline). A head chef alone in the Zosma crew's room is not on it. */
        readonly solo: boolean,
    ) {
        this.opened = service.opened;
    }

    /** Deal a service from its setup — this client is in the roster. */
    static start(service: RestaurantSessionService, setup: KitchenSetup, solo: boolean): KitchenLink {
        service.start(setup, { solo });
        return new KitchenLink(service, solo);
    }

    /**
     * Watch a party's service already running (§1.2, §3.6): no state until the
     * host's snapshot lands — `firstState` — and no chef until *Open the
     * doors* seats one.
     */
    static watch(service: RestaurantSessionService, runId: string): KitchenLink {
        service.spectate(runId);
        return new KitchenLink(service, false);
    }

    /**
     * The first applied state — at once for a dealt service, the snapshot for
     * a watcher. Null if none came inside `timeoutMs` (nobody is framing that
     * run any more) or the link stopped first.
     */
    firstState(timeoutMs: number): Promise<KitchenState | null> {
        const now = this.live ? this.service.state() : this.finalState;
        if (now || !this.live) return Promise.resolve(now);
        return new Promise(resolve => {
            const done = (state: KitchenState | null) => {
                clearTimeout(timer);
                detach();
                resolve(state);
            };
            const detach = this.service.onEveryApplied(state => done(state));
            const timer = setTimeout(() => done(this.live ? this.service.state() : null), timeoutMs);
        });
    }

    /**
     * The local chef's roster index, -1 while watching. A run's roster may
     * change at *Open the doors* (§13.3), which is how a watcher gets a seat.
     */
    get self(): number {
        return this.live ? this.service.me : this.finalSelf;
    }

    /**
     * This client is only watching (§3.6): not in the roster — a late joiner,
     * a reload — or its chef parked (dropped past the grace), until the next
     * day's roster seats it again.
     */
    get watching(): 'spectator' | 'parked' | null {
        const self = this.self;
        if (self < 0) return 'spectator';
        return this.state.chefs[self]?.parked ? 'parked' : null;
    }

    /** The last applied authoritative state (a watcher's: once `firstState` has resolved). */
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

    /** The host's peer id — the café's head chef while this service runs ('' while a watcher waits). */
    get hostId(): string {
        return this.live ? this.service.hostId : (this.finalStats?.hostId ?? '');
    }

    /** The host's chef index, or -1 when the host is not seated (the HUD's tag). */
    get hostIndex(): number {
        const host = this.hostId;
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

    /** The held direction, the facing beside it and whether Sprint is held, when any changes (`mv` is superseded, §3.3). */
    move(d: KitchenDir, face: KitchenDir = d, sprint = false): void {
        if (this.live) this.service.move(d, face, sprint);
    }

    /**
     * Where the local chef will stand once its sent moves land, machine units
     * (the session's own-chef prediction, §3.5, without the draw's
     * smoothing): what a click walk steers from. Null while watching.
     */
    ownChef(): { x: number; y: number } | null {
        if (!this.live) {
            const chef = this.finalState?.chefs[this.finalSelf];
            return chef ? { x: chef.x, y: chef.y } : null;
        }
        return this.service.predictedOwnChef();
    }

    /** One of the local chef's intents, as a press would. */
    submit(intent: KitchenIntent): void {
        if (this.live) this.service.submit(intent);
    }

    /** One host input into the next frame. False on a guest (only the host frames). */
    host(input: KitchenHostInput): boolean {
        return this.live && this.service.host(input);
    }

    /**
     * The pause menu may open: nobody else is in this service. Solo always;
     * the Zosma café's crew room only while its one chef is alone in it.
     */
    get pausable(): boolean {
        return this.solo || (this.live && this.service.roomOfOne);
    }

    /** Solo pause (§12) — the day card, the pause menu. A party cannot pause: the session refuses it there. */
    pause(): void {
        if (this.live && this.pausable) this.service.setPaused(true);
    }

    /** Always heard: somebody may have joined the room since `pause()`, and the shift must go on for them. */
    resume(): void {
        if (this.live) this.service.setPaused(false);
    }

    /** Leave the service (`ckBye` in a party), keeping the final state readable. */
    stop(): void {
        if (!this.live) return;
        this.finalState = this.service.state();
        this.finalStats = this.service.stats();
        this.finalSelf = this.service.me;
        this.live = false;
        if (this.service.opened === this.opened) this.service.stop();
    }
}
