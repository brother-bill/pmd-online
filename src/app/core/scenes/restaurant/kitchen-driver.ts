import type { KitchenSetup, KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import { kitchenHash } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenHostInput, KitchenIntent } from '../../../shared/lib/kitchen/kitchen-protocol';
import type { RestaurantSessionService } from '../../services/restaurant/restaurant-session.service';

/**
 * What the café scene drives a service through (doc 45 §3.6): the same
 * surface solo and in a party, so the scene, its layers and the HUD never
 * ask which one they are looking at — only `solo` (pause, restart) and
 * `isHost` (the planning panel, the results' Continue) differ in what they
 * allow.
 *
 * - **Solo** is `KitchenLoopback`: this client is the host and the wire is
 *   a queue in memory.
 * - **A party** is `PartyKitchen`, over R6's `RestaurantSessionService`: the
 *   `ck*` channels, the host's frames, own-chef prediction and host
 *   migration. The session steps itself from its own animation frame.
 */
export interface KitchenDriver {
    /** Solo (the loopback) or a party (the synced session). */
    readonly solo: boolean;
    /** This client's chef index; -1 while spectating. */
    readonly self: number;
    /** The last applied state. */
    readonly state: KitchenState;
    /** The tick before `state` — the view's interpolation origin. */
    readonly prev: KitchenState;
    /** The doors are shut: `ended` or `over`. */
    readonly ended: boolean;
    /** This client frames the service (solo: always). */
    readonly isHost: boolean;
    /** The hosting chef's index, for the HUD; -1 when a spectator hosts. */
    readonly hostIndex: number;
    /** Frames that disagreed with this client's own replay (solo: never). */
    readonly desyncs: number;
    /** One of the local chef's intents, as if pressed. */
    submit(intent: KitchenIntent): void;
    /** A host input (§16.6). Ignored unless this client hosts. */
    host(input: KitchenHostInput): void;
    /** Step what is due; call once a frame. Returns the ticks stepped (a party steps itself: 0). */
    advance(): number;
    /** How far into the next tick the clock is — the view's interpolation factor. */
    alpha(): number;
    /** Hold the clock (solo only: a party cannot pause, §12). */
    pause(): void;
    resume(): void;
    hash(): number;
    /** Where to DRAW the local chef when it is predicted ahead of the frames (§3.5); null to interpolate. */
    drawnSelf(): { x: number; y: number } | null;
    /** Leave the service (a party says `ckBye`). */
    dispose(): void;
}

/** A party's service: R6's synced session behind the scene's driver surface. */
export class PartyKitchen implements KitchenDriver {
    readonly solo = false;
    private readonly setupState: KitchenState | null;

    constructor(
        private readonly session: RestaurantSessionService,
        setup: KitchenSetup,
        /** The table host, who frames from tick 0 (§3.8). */
        hostId: string,
    ) {
        session.start(setup, { hostId });
        this.setupState = session.current();
    }

    get state(): KitchenState {
        return this.session.current() ?? this.setupState!;
    }

    get prev(): KitchenState {
        return this.session.interpolation()?.prev ?? this.state;
    }

    get self(): number {
        return this.session.me;
    }

    get ended(): boolean {
        const phase = this.state.phase;
        return phase === 'ended' || phase === 'over';
    }

    get isHost(): boolean {
        return this.session.isHost;
    }

    get hostIndex(): number {
        const host = this.session.hostId;
        return this.state.chefs.findIndex(chef => chef.peer === host);
    }

    get desyncs(): number {
        return this.session.desyncs;
    }

    submit(intent: KitchenIntent): void {
        if (this.ended) return;
        // Movement goes through `move`, which is what remembers the held
        // direction for prediction; the session stamps the predicted cell.
        if (intent.kind === 'mv') this.session.move(intent.d);
        else this.session.submit(intent);
    }

    host(input: KitchenHostInput): void {
        this.session.host(input);
    }

    advance(): number {
        return 0;
    }

    alpha(): number {
        return this.session.interpolation()?.alpha ?? 1;
    }

    pause(): void {
        // A party's clock is the host's; a hidden tab is the session's handoff (§3.2).
    }

    resume(): void {
        // As `pause`.
    }

    hash(): number {
        return kitchenHash(this.state);
    }

    drawnSelf(): { x: number; y: number } | null {
        return this.self >= 0 && !this.ended ? this.session.ownChef() : null;
    }

    dispose(): void {
        this.session.stop();
    }
}
