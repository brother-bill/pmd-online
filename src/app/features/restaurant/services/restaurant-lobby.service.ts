import { Injectable, computed, inject, signal } from '@angular/core';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import type { KitchenChefSeat, KitchenRunSetup } from '../lib/kitchen/kitchen-machine';
import { vetoThreshold } from '../../multiplayer/lib/seq-table';
import type { TableSeat } from '../../multiplayer/lib/seq-table';
import { DEFAULT_BLUEPRINT_ID } from '../config/restaurant/blueprints';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { TableSessionService } from '../../multiplayer/services/table-session.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type {
    RestaurantCheckpointEntry,
    RestaurantConfig,
    RestaurantStart,
    RestaurantUnlocks,
} from './restaurant-lobby';
import {
    NEW_PLAYER_UNLOCKS,
    RESTAURANT_DEFAULT_PALETTE,
    RESTAURANT_GAME_ID,
    RESTAURANT_TABLE_DEF,
    RESTAURANT_TABLE_ID,
    RESTAURANT_TABLE_OPTIONS,
    buildRestaurantStart,
    configProblem,
    paletteChoices,
    parseRestaurantConfig,
    quickStartConfig,
    restaurantStartOf,
    sameConfig,
} from './restaurant-lobby';

/** The Zosma café's card (doc 75 §3.6): the café's menu, on its own room, one service. */
export interface ZosmaCafeCard {
    menu: readonly string[];
}

/**
 * Spinda's chef's table (doc 45 §1.2, §3.8, §12) — the lobby as a service,
 * over `TableSessionService` with `gameId: 'restaurant'`.
 *
 * Two ways in, and they are deliberately different paths:
 *
 * - **Solo** (§12) never touches the table. There is nobody to ready or to
 *   veto, so `solo()` deals the local draft straight into a start payload —
 *   the same payload a party's `started` carries, so the scene cannot tell
 *   the difference and neither can the machine.
 * - **Cook together** sits at the shared table (`RESTAURANT_TABLE_ID`, one
 *   per café, so a party that walks in lands at the same one with no
 *   discovery handshake). The table host proposes the DRAFT as the card;
 *   chefs ready on it or veto it; the host starts.
 *
 * **The draft and the card are two things.** The draft is this client's
 * picks, local and unshared, edited freely in the dialog. The card is the
 * table's `config` — what everyone readies on — and it changes only when the
 * host presses Propose. Editing the draft never un-readies anybody; proposing
 * it does, because it is a different card.
 *
 * Unlocks (café level, prize dishes and layouts, the run playlist) and the
 * *Continue* tab's checkpoints are this save's café record — the scene hands
 * them over through `setUnlocks` / `setCheckpoints` each time the chef's
 * table opens. A save with no record plays at café level 0 with no
 * checkpoints: the tier-0 menu and the Diner, which is exactly what a first
 * visit should see.
 */
@Injectable({ providedIn: 'root' })
export class RestaurantLobbyService {
    private readonly table = inject(TableSessionService);
    private readonly session = inject(PartySessionService);
    private readonly progress = inject(ProgressService);
    private readonly serverClock = inject(ServerClock);

    private readonly _unlocks = signal<RestaurantUnlocks>(NEW_PLAYER_UNLOCKS);
    private readonly _checkpoints = signal<readonly RestaurantCheckpointEntry[]>([]);
    private readonly _draft = signal<RestaurantConfig>(quickStartConfig(DEFAULT_BLUEPRINT_ID));
    private readonly _cafeCard = signal<ZosmaCafeCard | null>(null);
    /** Who may take a seat while the café's card is on (doc 75 §3.2); `null` = anyone. */
    private seatRule: ((peer: string) => boolean) | null = null;

    /** Café progress the lobby offers from — the host's, since it is their café (§1.2). */
    readonly unlocks = this._unlocks.asReadonly();
    /** This save's checkpoints, newest first — the *Continue* tab (§13.4). */
    readonly checkpoints = this._checkpoints.asReadonly();
    /**
     * The Zosma café's card (doc 75 §3.6, S1), while this party is the café's
     * crew: the café's own room and menu, one service, no run. `null`
     * otherwise. `ZosmaCafeKitchenService` sets it.
     */
    readonly cafeCard = this._cafeCard.asReadonly();
    /**
     * This client's picks — local, never on the wire until proposed. Under
     * the café's card its layout, menu and run are the café's, whatever was
     * picked; the palette and assists stay the dealer's.
     */
    readonly draft = computed<RestaurantConfig>(() => {
        const draft = this._draft();
        const card = this._cafeCard();
        if (!card) return draft;
        const locked: RestaurantConfig = { ...draft, blueprintId: DEFAULT_BLUEPRINT_ID, menu: [...card.menu] };
        delete locked.run;
        return locked;
    });

    /** The chef's table, when this client is at it (null otherwise). */
    readonly state = computed(() =>
        this.table.gameId() === RESTAURANT_GAME_ID ? this.table.state() : null,
    );
    readonly atTable = computed(() => this.state() !== null);
    readonly selfId = () => this.session.selfId;
    readonly isHost = computed(() => this.state()?.hostId === this.session.selfId);
    readonly seats = computed<readonly TableSeat[]>(() => this.state()?.seats ?? []);
    readonly spectators = computed<readonly string[]>(() => this.state()?.spectators ?? []);
    readonly seated = computed(() => this.seats().some(seat => seat.id === this.session.selfId));
    readonly amReady = computed(
        () => this.seats().find(seat => seat.id === this.session.selfId)?.ready === true,
    );
    /** The live card, parsed — null when the host has not proposed (or it was vetoed). */
    readonly proposal = computed(() => parseRestaurantConfig(this.state()?.config));
    readonly vetoes = computed<readonly string[]>(() => this.state()?.vetoes ?? []);
    readonly vetoesNeeded = computed(() => vetoThreshold(this.seats().length));
    readonly vetoSpent = computed(
        () => this.state()?.vetoSpent?.includes(this.session.selfId) === true,
    );
    readonly canVeto = computed(
        () =>
            this.state()?.phase === 'lobby' &&
            this.proposal() !== null &&
            this.seated() &&
            !this.isHost() &&
            !this.vetoSpent(),
    );
    /** Why the draft cannot be proposed or dealt (an i18n key), or null. */
    readonly draftProblem = computed(() => configProblem(this.draft()));
    /** The host's draft differs from the live card — Propose has something to send. */
    readonly draftUnproposed = computed(() => !sameConfig(this.draft(), this.proposal()));
    readonly canPropose = computed(
        () =>
            this.isHost() &&
            this.state()?.phase === 'lobby' &&
            this.draftProblem() === null &&
            this.draftUnproposed(),
    );
    /** Everyone seated is ready on a live card — the host's Start is live. */
    readonly canStart = computed(() => this.isHost() && this.proposal() !== null && this.table.canStart());
    /** The start payload, once the table has started — identical on every peer. */
    readonly start = computed<RestaurantStart | null>(() => restaurantStartOf(this.state()));
    /** Nobody else is in the party: under the café's card, cooking alone is the whole crew cooking. */
    readonly partyOfOne = computed(() => this.session.peers().length === 0);
    /** Palettes this save may paint the café in. */
    readonly palettes = computed(() => paletteChoices(this.progress.clearedIds()));

    // ─── the save's café (the scene feeds these) ───

    setUnlocks(unlocks: RestaurantUnlocks): void {
        this._unlocks.set(unlocks);
    }

    setCheckpoints(entries: readonly RestaurantCheckpointEntry[]): void {
        this._checkpoints.set(entries);
    }

    // ─── the Zosma café (doc 75 §3.2, §3.6) ───

    /**
     * Lock the card to the café (`card`), and let only peers `maySit` passes
     * take a seat, or lift both (`null`). The seat rule is read live on every
     * `sit` the table host validates, so it follows the café's crew as it
     * changes; a peer it refuses can still watch.
     */
    setCafeCard(card: ZosmaCafeCard | null, maySit: ((peer: string) => boolean) | null = null): void {
        this._cafeCard.set(card === null ? null : { menu: [...card.menu] });
        this.seatRule = card === null ? null : maySit;
    }

    // ─── the draft ───

    /** Start the draft from the room on screen, keeping the menu if it still fits. */
    resetDraft(blueprintId: string, palette: string = RESTAURANT_DEFAULT_PALETTE): void {
        this._draft.set(quickStartConfig(blueprintId, this.palettes().includes(palette) ? palette : RESTAURANT_DEFAULT_PALETTE));
    }

    editDraft(change: (draft: RestaurantConfig) => RestaurantConfig): void {
        this._draft.update(draft => change(structuredClone(draft)));
    }

    /** The layout's own three dishes (§1.2), keeping everything else. */
    quickStartMenu(): void {
        this.editDraft(draft => ({
            ...draft,
            menu: quickStartConfig(draft.blueprintId).menu,
        }));
    }

    // ─── the table ───

    /** Sit at the chef's table (Cook together). The draft becomes the card if we host. */
    joinTable(): void {
        if (!this.atTable()) {
            this.table.openCustom(RESTAURANT_TABLE_DEF, RESTAURANT_GAME_ID, RESTAURANT_TABLE_ID, {
                ...RESTAURANT_TABLE_OPTIONS,
                maySit: peer => this.seatRule?.(peer) ?? true,
            });
        }
        if (this.canPropose()) this.propose();
    }

    /** May `peer` sit at the chef's table now? Always, but under the café's crew rule. */
    maySit(peer: string): boolean {
        return this.seatRule?.(peer) ?? true;
    }

    leaveTable(): void {
        if (this.atTable()) this.table.close();
    }

    sit(): void {
        this.table.sit();
    }
    stand(): void {
        this.table.stand();
    }
    spectate(): void {
        this.table.spectate();
    }
    setReady(ready: boolean): void {
        this.table.setReady(ready);
    }
    veto(): void {
        if (this.canVeto()) this.table.veto();
    }

    /** Host: put the draft on the table as the card. */
    propose(): void {
        if (!this.canPropose()) return;
        this.table.propose(structuredClone(this.draft()));
    }

    /**
     * Host: deal the live card to the seated chefs. `selfSpecies` is our own
     * leader's sprite id; `run` is our café's run facts (§13) — a lobby start
     * is a run.
     */
    startTogether(selfSpecies: string, run?: KitchenRunSetup): void {
        const state = this.state();
        const card = this.proposal();
        if (!state || !card || !this.canStart()) return;
        const chefs = state.seats
            .filter(seat => seat.kind === 'peer')
            .map(seat => this.seatFor(seat.id, selfSpecies));
        const seed = TableSessionService.drawSeed();
        // The host's game day picks the special and rides the start payload,
        // so every peer cooks the same one whatever its own clock says. The
        // café's card deals one service, never a run (doc 75 §3.6).
        const facts = this._cafeCard() ? undefined : run;
        const start = buildRestaurantStart(card, seed, chefs, this.serverClock.gameDay(), facts);
        this.table.start(seed, start);
    }

    /**
     * Solo (§12): one seat, no ready-up, no veto — the draft dealt straight
     * to this client. Leaves the shared table first, so a player who sat and
     * then chose Solo is not holding a seat in somebody else's lobby. Under
     * the Zosma café's card it is that card dealt to one chef: one service,
     * never a run, so it takes the visitors' orders (doc 75 §3.6).
     */
    solo(selfSpecies: string, run?: KitchenRunSetup): RestaurantStart | null {
        const draft = this.draft();
        if (configProblem(draft) !== null) return null;
        this.leaveTable();
        return buildRestaurantStart(
            structuredClone(draft),
            TableSessionService.drawSeed(),
            [{ peer: this.session.selfId, species: selfSpecies }],
            this.serverClock.gameDay(),
            this._cafeCard() ? undefined : run,
        );
    }

    /**
     * A chef's leader, as the kitchen view loads it. Ours is the scene's own
     * resolved leader; a teammate's comes off their presence (the name they
     * broadcast) through the same adapter their ghost uses. Also how a
     * spectator is seated at *Open the doors* (§13.3).
     */
    seatFor(peer: string, selfSpecies: string): KitchenChefSeat {
        if (peer === this.session.selfId) return { peer, species: selfSpecies };
        const presence = this.session.peers().find(entry => entry.peerId === peer);
        const species = presence ? getPMDSpriteInfo(presence.species).spriteId : selfSpecies;
        return { peer, species };
    }

    /** A seat's display name — the peer's team name off presence, or "you". */
    nameOf(peer: string): string | null {
        if (peer === this.session.selfId) return null;
        return this.session.peers().find(entry => entry.peerId === peer)?.name ?? peer.slice(0, 6);
    }
}
