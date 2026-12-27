import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { KitchenChefSeat, KitchenSetup, KitchenState } from '../lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenHostInput, KitchenIntent } from '../lib/kitchen/kitchen-protocol';
import { mplog } from '../../multiplayer/lib/mp-debug';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import type { KitchenTransport } from './kitchen-transport';
import { LoopbackKitchenTransport, PartyKitchenTransport } from './kitchen-transport';
import type { KitchenInterpolation, KitchenSessionStats } from './restaurant-session';
import { KitchenSession } from './restaurant-session';

const STATS_EVERY_MS = 250;
/**
 * The session is also stepped on a short timer, not only per animation frame:
 * a host whose renderer is slow (a busy phone, a software-GL headless page)
 * would otherwise close ticks — and so stamp every guest's intent — only as
 * often as it paints, and the room's round trip would be the host's frame
 * time. `tick()` does nothing that is not due, so the two never double up.
 */
const TICK_EVERY_MS = 10;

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
    /** The session runs over the party room, not the loopback. */
    private overParty = false;
    private openCount = 0;
    /** This session was driven by something other than a player (`devTouched`). */
    private touched = false;
    /**
     * ONE party transport for the service's life: the party holds one
     * handler slot per channel and each transport claims it, so a second
     * instance (the walk-in question beside a session) would unhook the first.
     */
    private partyTransport: PartyKitchenTransport | null = null;
    private frame: number | null = null;
    private timer: ReturnType<typeof setInterval> | null = null;
    private statsAt = -Infinity;
    private statsPhase: KitchenState['phase'] | null = null;
    private readonly onVisibility = () => this.session?.setHidden(document.visibilityState === 'hidden');
    /** Called with EVERY applied state, in order (the autopilot); cleared when the service stops. */
    private readonly appliedHooks = new Set<(state: KitchenState) => void>();

    private readonly _state = signal<KitchenState | null>(null);
    private readonly _stats = signal<KitchenSessionStats | null>(null);

    /** The last applied authoritative state (a signal the HUD can read; never mutate it). */
    readonly state = this._state.asReadonly();
    /** Phase, tick, hash, host, desyncs, the sync chip — refreshed at 4 Hz and on every host change. */
    readonly stats = this._stats.asReadonly();

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stop());
    }

    /** Sessions opened so far — a handle's identity (`KitchenLink` stops only its own). */
    get opened(): number {
        return this.openCount;
    }

    get active(): boolean {
        return this.session !== null;
    }

    /**
     * The running service is the PARTY's (Cook together, or spectating one),
     * not a Solo shift on the loopback. Only a party's kitchen takes the
     * Zosma café's guests (doc 75 §3.5).
     */
    get partyKitchen(): boolean {
        return this.session !== null && this.overParty;
    }

    /**
     * Dev tools spawned a group or closed this service, or the crew bot
     * cooked in it: a Weekly Shift so touched is not kept (doc 45 §20.2).
     * False again with the next session, a restart's included.
     */
    get devTouched(): boolean {
        return this.touched;
    }

    /** The crew bot was attached to this session. It presses intents, so `host` never sees it. */
    noteAutopilot(): void {
        this.touched = true;
    }

    /** The running session, for the café's kitchen driver (`CafeKitchenSeat`). */
    seat(): KitchenSession | null {
        return this.session;
    }

    /** The last applied state (`state()` without the signal read). */
    current(): KitchenState | null {
        return this.session?.current() ?? null;
    }

    /** This client's chef index in the running service, -1 while spectating (or none). */
    get me(): number {
        return this.session?.me ?? -1;
    }

    /** This client is the kitchen host right now (it changes on a migration). */
    get isHost(): boolean {
        return this.session?.isHost ?? false;
    }

    /** Own presses (not movement) the host has not yet acked. */
    get pendingPresses(): number {
        return this.session?.pendingPresses ?? 0;
    }

    /** The heading of our newest unacked `mv`, or null. */
    get pendingMove(): KitchenDir | null {
        return this.session?.pendingMove ?? null;
    }

    /** The seq of the last frame applied (live, unlike `stats`). */
    get frameSeq(): number {
        return this.session?.appliedSeq ?? 0;
    }

    /** The host's peer id right now. */
    get hostId(): string {
        return this.session?.hostPeer ?? '';
    }

    /**
     * Start a service from the lobby's `start` (§3.8). `hostId` is the table
     * host, who becomes the kitchen host at tick 0. `solo` forces the
     * loopback even inside a party (§12's Solo button).
     */
    start(setup: KitchenSetup, options: { hostId?: string; solo?: boolean } = {}): void {
        const solo = options.solo || !this.party.isActive();
        this.overParty = !solo;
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
        this.overParty = true;
        this.open(
            new KitchenSession({
                transport: this.transport(false),
                clock: () => performance.now(),
                runId,
                log: mplog,
            }),
        );
    }

    /**
     * Walking into the café in a party (doc 45 §1.2): ask the room whether a
     * service is running. Any chef's session answers with its run (a
     * run-less `ckHello` is the question), and the café spectates it. Null
     * after `waitMs` with no answer, at once solo or while a service runs
     * here. A service STARTING in that window answers too — its first hello
     * says the same thing.
     */
    findRunning(waitMs: number): Promise<string | null> {
        if (!this.party.isActive() || this.session) return Promise.resolve(null);
        const transport = this.transport(false);
        return new Promise(resolve => {
            let off: () => void = () => undefined;
            const done = (run: string | null) => {
                clearTimeout(timer);
                off();
                resolve(run);
            };
            const timer = setTimeout(() => done(null), waitMs);
            off = transport.onMessage(message => {
                if (message.a === 'ckHello' && message.p.run) done(message.p.run);
            });
            transport.send({ a: 'ckHello', p: {} });
        });
    }

    /**
     * The roster *Open the doors* carries (§13.3): the chefs still here, then
     * the spectators waiting for a seat. `seatOf` names a spectator's leader.
     * Empty with no service.
     */
    openRoster(seatOf: (peer: string) => KitchenChefSeat): KitchenChefSeat[] {
        return this.session?.openRoster(seatOf) ?? [];
    }

    /**
     * Hear every state the session applies, in order — frames, snapshots and
     * migrations — rather than the latest one a render frame happens to read.
     * For what must not skip a tick (`KitchenAutopilot`). Returns the detach.
     */
    onEveryApplied(hook: (state: KitchenState) => void): () => void {
        this.appliedHooks.add(hook);
        return () => this.appliedHooks.delete(hook);
    }

    /** Leave the room: `ckBye`, stop the loop, forget the service. */
    stop(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
        if (this.timer !== null) clearInterval(this.timer);
        this.timer = null;
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
        this.session?.dispose();
        this.session = null;
        this.overParty = false;
        this.touched = false;
        this.appliedHooks.clear();
        this._state.set(null);
        this._stats.set(null);
    }

    /** The held walk and its facing; `sprint` while Sprint is held (`mv.r`, when the room allows one). */
    move(d: KitchenDir, face: KitchenDir = d, sprint = false): void {
        this.session?.move(d, face, sprint);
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

    /**
     * One HOST input (doc 45 §16.6) — the planning panel, the results'
     * Continue, a solo restart's `open`. It rides the next frame the host
     * closes, so every chef applies it on the same tick; false anywhere but
     * on the host (the panel and the results say "waiting for the host").
     */
    host(input: KitchenHostInput): boolean {
        const sent = this.session?.host(input) ?? false;
        if (sent && (input.kind === 'devSpawn' || input.kind === 'devClose')) this.touched = true;
        return sent;
    }

    /** Nobody else is in the running service, whichever transport carries it (`KitchenSession.isSolo`). */
    get roomOfOne(): boolean {
        return this.session?.isSolo() ?? false;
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

    /** Where our chef will stand once its sent moves land, unsmoothed (`KitchenSession.predictedOwnChef`). */
    predictedOwnChef(): { x: number; y: number } | null {
        return this.session?.predictedOwnChef() ?? null;
    }

    private transport(solo: boolean): KitchenTransport {
        if (solo) return new LoopbackKitchenTransport(this.party.selfId);
        this.partyTransport ??= new PartyKitchenTransport(this.party);
        return this.partyTransport;
    }

    private open(session: KitchenSession): void {
        const overParty = this.overParty;
        this.stop();
        this.overParty = overParty;
        this.openCount += 1;
        this.session = session;
        session.onApplied = state => {
            this._state.set(state);
            for (const hook of [...this.appliedHooks]) hook(state);
            // `stats` hashes the whole state: 4 Hz is plenty for a chip and a
            // probe — and at once on a phase change, so `ended` reads true.
            if (performance.now() - this.statsAt >= STATS_EVERY_MS || state.phase !== this.statsPhase) {
                this.refreshStats();
            }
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
        this.timer = setInterval(() => this.session?.tick(), TICK_EVERY_MS);
    }

    private refreshStats(): void {
        this.statsAt = performance.now();
        const stats = this.session?.stats() ?? null;
        this.statsPhase = stats?.phase ?? null;
        this._stats.set(stats);
    }
}
