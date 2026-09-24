import { KitchenRunner } from '../../../shared/lib/kitchen/kitchen-runner';
import type { KitchenRunnerOptions } from '../../../shared/lib/kitchen/kitchen-runner';
import { initKitchen, kitchenHash, stepKitchen } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenSetup, KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import { isHostInput } from '../../../shared/lib/kitchen/kitchen-protocol';
import type { KitchenHostInput, KitchenIntent, TickInput } from '../../../shared/lib/kitchen/kitchen-protocol';
import type { KitchenDriver } from './kitchen-driver';

/**
 * The solo kitchen (doc 45 §3.2, §3.6): this client is the host, and the
 * "transport" is a queue in memory.
 *
 * It is the whole of the sync model with the network taken out — intents
 * are sequenced exactly as `ckIntent` sequences them, collected between
 * ticks, stamped onto the next tick the runner says is due, and applied by
 * the same `stepKitchen` every client will run. So nothing about a solo
 * service is a special case of the machine, and a party's service
 * (`PartyKitchen`, over R6's session) stands behind the same `KitchenDriver`.
 *
 * Also what the view interpolates from: `prev` and `state` are the last two
 * applied ticks, and `alpha()` is how far into the next one the wall clock is.
 */
export class KitchenLoopback implements KitchenDriver {
    readonly solo = true;
    /** Solo, this client frames every tick. */
    readonly isHost = true;
    readonly desyncs = 0;

    private readonly runner: KitchenRunner;
    private pending: TickInput[] = [];
    private seq = 0;
    private current: KitchenState;
    private previous: KitchenState;

    constructor(
        setup: KitchenSetup,
        clock: () => number,
        /** The local chef's index in the roster. Solo: always 0. */
        readonly self = 0,
        options: KitchenRunnerOptions = {},
    ) {
        this.current = initKitchen(setup);
        this.previous = this.current;
        this.runner = new KitchenRunner(clock, options);
        this.runner.start();
    }

    get hostIndex(): number {
        return this.self;
    }

    get state(): KitchenState {
        return this.current;
    }

    /** The tick before `state` — the view's interpolation origin. */
    get prev(): KitchenState {
        return this.previous;
    }

    /**
     * The doors are closed: a one-day service's `ended`, a run day's
     * `ended` (frozen for the results until the host's `next`), or a run
     * that is `over`. No time passes and no chef intent lands.
     */
    get ended(): boolean {
        return this.current.phase === 'ended' || this.current.phase === 'over';
    }

    get paused(): boolean {
        return this.runner.isPaused;
    }

    /**
     * Queue one of the local chef's intents for the next tick, as a press
     * would. Sequenced like the wire's, so the reducer's watermark dedupe
     * (`seen`) is exercised solo exactly as it is in a party.
     */
    submit(intent: KitchenIntent): void {
        if (this.ended) return;
        this.seq += 1;
        this.pending.push({ c: this.self, q: this.seq, i: intent });
    }

    /**
     * Queue one of the HOST's inputs (doc 45 §16.6) — solo, this client is
     * the host. Unsequenced, like the wire's. The run's `next` is the one
     * that matters here: it is the only thing that moves a run day's
     * `ended` on, so it is applied at once rather than waiting for a tick.
     */
    host(input: KitchenHostInput): void {
        if (this.current.phase === 'over') return;
        this.pending.push({ h: input });
    }

    /**
     * Step every tick the wall clock says is due (0…the runner's catch-up
     * cap), queued intents on the FIRST of them — they arrived before it
     * closed. Returns the number of ticks stepped. Call once a frame.
     *
     * A run day's `ended` is frozen, but for host inputs (the machine's own
     * rule): those are applied in one step as soon as they are queued.
     */
    advance(): number {
        if (this.current.phase === 'ended' && this.current.run && this.pending.some(isHostInput)) {
            const inputs = this.pending.filter(isHostInput);
            this.pending = [];
            this.previous = this.current;
            this.current = stepKitchen(this.current, inputs);
            return 1;
        }
        if (this.ended) return 0;
        const due = this.runner.due();
        for (let i = 0; i < due && !this.ended; i++) {
            const inputs = this.pending;
            this.pending = [];
            this.previous = this.current;
            this.current = stepKitchen(this.current, inputs);
        }
        return due;
    }

    /** Fraction of the next tick already elapsed — for interpolating the view. */
    alpha(): number {
        return this.runner.alpha();
    }

    /** Solo pauses when the tab is hidden (§3.2) — time while paused never counts. */
    pause(): void {
        this.runner.pause();
    }

    resume(): void {
        this.runner.resume();
    }

    hash(): number {
        return kitchenHash(this.current);
    }

    /** Nothing is ahead of the state here: the view interpolates the own chef like the rest. */
    drawnSelf(): null {
        return null;
    }

    dispose(): void {
        this.runner.pause();
    }
}
