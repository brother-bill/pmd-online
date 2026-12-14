import { Injectable, computed, signal } from '@angular/core';

/**
 * Hub Tab-menu state bridge (doc 08): the Angular overlay owns the menu;
 * the town scene reads `open` to gate walking/interaction input and
 * registers the hooks so menu picks act inside the scene.
 */
/** A town map's peer cards, as `HubMenuService.setPeerCardOpener` takes them. */
export interface PeerCardOpener {
    has(peerId: string): boolean;
    open(peerId: string): boolean;
}

/** A town map's fast travel, as `HubMenuService.setTraveler` takes it. */
export interface TownTraveler {
    /** Could a stop be picked now (nothing scripted, leaving, open or vetoed)? */
    ready(): boolean;
    /** Set off for the stop with this id; false, and nothing done, when refused. */
    travel(stopId: string): boolean;
}

@Injectable({ providedIn: 'root' })
export class HubMenuService {
    private readonly _open = signal(false);
    readonly open = this._open.asReadonly();

    setOpen(open: boolean): void {
        this._open.set(open);
    }

    /**
     * The scene's own veto (a cutscene is staging, a dialog is mid-flight, a
     * rhythm run is up). The SCENE half of the gate only — which scenes have
     * the menu at all is `sceneHasHubMenu` in the scene registry, and open
     * dialogs are the component's own check.
     */
    private gate?: () => boolean;

    /**
     * Register this scene's veto and get back the disposer.
     *
     * The disposer is identity-checked on purpose: a Phaser handoff CREATES
     * the next scene before it SHUTS DOWN the last one, so a plain
     * `gate = undefined` in shutdown would throw away the gate the INCOMING
     * scene has already registered and leave the menu openable over its
     * arrival cutscene. (Same ordering the sprite-eviction sweep is written
     * around — see CLAUDE.md, "Sprite loads".)
     */
    setSceneGate(gate: () => boolean): () => void {
        this.gate = gate;
        return () => {
            if (this.gate === gate) this.gate = undefined;
        };
    }

    /**
     * Does the scene we are standing in allow the menu to open right now? A
     * scene that registered no gate is a scene with nothing to say — the menu
     * is gated by the registry and by open dialogs regardless.
     */
    sceneAllows(): boolean {
        return this.gate?.() ?? true;
    }

    /**
     * The town scene running a scripted scene right now, published for the
     * overlays that must step aside for it (the hub clock and the online
     * badge, owner review 2026-11-04). Keyed by the scene that raised it,
     * like the gate above and for the same handoff reason: the outgoing
     * scene's shutdown must not clear a cutscene the incoming one started.
     */
    private readonly cutsceneOwner = signal<object | null>(null);
    readonly cutscene = computed(() => this.cutsceneOwner() !== null);

    setCutscene(owner: object, active: boolean): void {
        if (active) this.cutsceneOwner.set(owner);
        else if (this.cutsceneOwner() === owner) this.cutsceneOwner.set(null);
    }

    /**
     * Scene hook: flourish the leader's move animation (replicated to the
     * party). Only the square registers one — the move VFX ride the hub's own
     * particle manifest, and the square is the only map that preloads it —
     * so the menu's Moves page is disabled where this is missing rather than
     * offering a pick that would do nothing.
     */
    onUseMove?: (moveName: string) => void;

    /**
     * The town map's way to put up the player's own card (#4561: Friends →
     * Your card). Registered by a map whose walker can be clicked for it
     * (`DistrictScene.ownCardEnabled`), and identity-checked on release for
     * the handoff reason `setSceneGate` gives. Where none is registered the
     * menu offers no card row, and its Friends row opens the list itself.
     */
    private readonly ownCardOpener = signal<(() => boolean) | null>(null);
    readonly canOpenOwnCard = computed(() => this.ownCardOpener() !== null);

    setOwnCardOpener(open: () => boolean): () => void {
        this.ownCardOpener.set(open);
        return () => {
            if (this.ownCardOpener() === open) this.ownCardOpener.set(null);
        };
    }

    /**
     * Friend requests waiting on the player, as the menu's Friends row
     * counts them, published by the menu for the controls that OPEN it
     * (the touch deck's START), so a waiting request shows before the menu
     * is up. 0 wherever this menu does not exist (a dungeon, the title).
     */
    private readonly _friendRequests = signal(0);
    readonly friendRequests = this._friendRequests.asReadonly();

    setFriendRequests(count: number): void {
        this._friendRequests.set(Math.max(0, Math.floor(count)));
    }

    /** Put up the player's own card; false where no map can (none registered, or no walker yet). */
    openOwnCard(): boolean {
        return this.ownCardOpener()?.() ?? false;
    }

    /**
     * The town map's way to fast travel (the menu's Travel page): take the
     * player to a stop by its id (`features/town/config/town-travel.ts`).
     * Registered by a town map that can be left that way
     * (`DistrictScene.townTravelEnabled`), identity-checked on release for
     * the handoff reason `setSceneGate` gives. Where none is registered (a
     * region, the café, the Stadium) the menu has no Travel row, and where
     * the map says it cannot travel right now (`ready`: a visit, an open
     * interior) the row is left out as the menu opens.
     */
    private traveler: TownTraveler | null = null;

    setTraveler(traveler: TownTraveler): () => void {
        this.traveler = traveler;
        return () => {
            if (this.traveler === traveler) this.traveler = null;
        };
    }

    /** Can the map we stand on fast travel right now? False where none is registered. */
    canTravel(): boolean {
        return this.traveler?.ready() ?? false;
    }

    /** Set off for a stop; false where no map can, or this one refused (a cutscene, a dialog, a visit). */
    travel(stopId: string): boolean {
        return this.traveler?.travel(stopId) ?? false;
    }

    /**
     * The town map's way to put up another player's card from outside the
     * map: the chat line menu's View profile (owner 2026-12-10, epic #84).
     * Registered by a map whose ghosts open cards
     * (`DistrictScene.peerCardsEnabled`), identity-checked on release like
     * the own card's. `has` says whether that peer is standing on this map
     * now, by the id the chat log keys them on (a party-mate's party id, a
     * stranger's world id), which is the id their ghost is keyed on.
     */
    private peerCardOpener: PeerCardOpener | null = null;

    setPeerCardOpener(opener: PeerCardOpener): () => void {
        this.peerCardOpener = opener;
        return () => {
            if (this.peerCardOpener === opener) this.peerCardOpener = null;
        };
    }

    /** Is `peerId` standing on a map that can put up their card right now? */
    canOpenPeerCard(peerId: string): boolean {
        return this.peerCardOpener?.has(peerId) ?? false;
    }

    /** Put up `peerId`'s card; false where no map can, or they are not standing on it. */
    openPeerCard(peerId: string): boolean {
        return this.peerCardOpener?.open(peerId) ?? false;
    }
}
