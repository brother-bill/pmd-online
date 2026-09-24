import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { KitchenSetup, KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenHostInput, KitchenIntent } from '../../../shared/lib/kitchen/kitchen-protocol';
import { mplog } from '../../../shared/lib/multiplayer/mp-debug';
import { PartySessionService } from '../party/party-session.service';
import type { KitchenTransport } from './kitchen-transport';
import { LoopbackKitchenTransport, PartyKitchenTransport } from './kitchen-transport';
import type { KitchenInterpolation, KitchenSessionStats } from './restaurant-session';
import { KitchenSession } from './restaurant-session';

const STATS_EVERY_MS = 250;

/**
 * The café's live service (doc 45 §3) — the Angular face of `KitchenSession`.
 *
 * It picks the transport (the party room's `ck*` actions when a party is
 * active, the loopback otherwise — solo is the same code path, §3.6), drives
 * the session from one animation-frame loop, and turns the tab's
 * visibility into the hidden-host handoff (§3.2). Everything that decides
 * anything lives in `KitchenSession`, which is where the specs are.
 *
 * The scene (R2's `KitchenView`) reads `interpolation()` and `ownChef()` every
 * frame and feeds input through `move` / `interact` / `work`; the HUD reads
 * `stats` and `state`; `__pmdTestApi.restaurantState/restaurantIntent` read
 * and write through the same methods.
 */
@Injectable({ providedIn: 'root' })
export class RestaurantSessionService {
    private readonly party = inject(PartySessionService);

    private session: KitchenSession | null = null;
    private frame: number | null = null;
    private statsAt = -Infinity;
    private readonly onVisibility = () => this.session?.setHidden(document.visibilityState === 'hidden');

    private readonly _state = signal<KitchenState | null>(null);
    private readonly _stats = signal<KitchenSessionStats | null>(null);

    /** The last applied authoritative state (a signal the HUD can read; never mutate it). */
    readonly state = this._state.asReadonly();
    /** Phase, tick, hash, host, desyncs, the sync chip — refreshed at 4 Hz and on every host change. */
    readonly stats = this._stats.asReadonly();

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stop());
    }

    get active(): boolean {
        return this.session !== null;
    }

    /** The last applied state, read directly (the scene reads it every frame; `state` is the signal). */
    current(): KitchenState | null {
        return this.session?.current() ?? null;
    }

    /** This client's chef index, -1 while spectating (or with no service). */
    get me(): number {
        return this.session?.me ?? -1;
    }

    get isHost(): boolean {
        return this.session?.isHost ?? false;
    }

    /** The peer framing the service now. */
    get hostId(): string {
        return this.session?.hostPeer ?? '';
    }

    get desyncs(): number {
        return this.session?.desyncCount ?? 0;
    }

    /**
     * Start a service from the lobby's `start` (§3.8). `hostId` is the table
     * host, who becomes the kitchen host at tick 0. `solo` forces the
     * loopback even inside a party (§12's Solo button).
     */
    start(setup: KitchenSetup, options: { hostId?: string; solo?: boolean } = {}): void {
        const solo = options.solo || !this.party.isActive();
        this.open(
            new KitchenSession({
                transport: this.transport(solo),
                clock: () => performance.now(),
                setup,
                hostId: solo ? this.party.selfId : options.hostId,
                log: mplog,
            }),
        );
    }

    /** A late joiner or a reload (§3.6): spectate `runId` from the host's snapshot. */
    spectate(runId: string): void {
        if (!this.party.isActive()) return;
        this.open(
            new KitchenSession({
                transport: this.transport(false),
                clock: () => performance.now(),
                runId,
                log: mplog,
            }),
        );
    }

    /** Leave the room: `ckBye`, stop the loop, forget the service. */
    stop(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
        this.session?.dispose();
        this.session = null;
        this._state.set(null);
        this._stats.set(null);
    }

    move(d: KitchenDir): void {
        this.session?.move(d);
    }

    interact(c: number): void {
        this.session?.interact(c);
    }

    work(on: 0 | 1, c: number): void {
        this.session?.work(on, c);
    }

    /** As if pressed — the test API and the probe's bots. */
    submit(intent: KitchenIntent): void {
        this.session?.submit(intent);
    }

    /** A host input (the planning panel's, the results' `next`, §16.6). False unless this client hosts. */
    host(input: KitchenHostInput): boolean {
        return this.session?.host(input) ?? false;
    }

    /** Solo pause (§12). A party cannot pause; this is a no-op there. */
    setPaused(paused: boolean): void {
        this.session?.setPaused(paused);
        this.refreshStats();
    }

    interpolation(): KitchenInterpolation | null {
        return this.session?.interpolation() ?? null;
    }

    /** Own chef's drawn position, predicted and reconciled (§3.5). */
    ownChef(): { x: number; y: number } | null {
        return this.session?.ownChef() ?? null;
    }

    private transport(solo: boolean): KitchenTransport {
        return solo ? new LoopbackKitchenTransport(this.party.selfId) : new PartyKitchenTransport(this.party);
    }

    private open(session: KitchenSession): void {
        this.stop();
        this.session = session;
        session.onApplied = state => {
            this._state.set(state);
            // `stats` hashes the whole state: 4 Hz is plenty for a chip and a probe.
            if (performance.now() - this.statsAt >= STATS_EVERY_MS || state.phase === 'ended') this.refreshStats();
        };
        session.onHostChanged = () => this.refreshStats();
        session.onDesync = () => this.refreshStats();
        session.start();
        this._state.set(session.current());
        this.refreshStats();
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', this.onVisibility);
            if (document.visibilityState === 'hidden') session.setHidden(true);
        }
        const loop = () => {
            this.session?.tick();
            this.frame = requestAnimationFrame(loop);
        };
        this.frame = requestAnimationFrame(loop);
    }

    private refreshStats(): void {
        this.statsAt = performance.now();
        this._stats.set(this.session?.stats() ?? null);
    }
}
