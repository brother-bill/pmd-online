import { Injectable, computed, inject, signal } from '@angular/core';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import type { KitchenChefSeat, KitchenRunSetup } from '../../../shared/lib/kitchen/kitchen-machine';
import { vetoThreshold } from '../../../shared/lib/multiplayer/seq-table';
import type { TableSeat } from '../../../shared/lib/multiplayer/seq-table';
import { DEFAULT_BLUEPRINT_ID } from '../../../shared/config/restaurant/blueprints';
import { PartySessionService } from '../party/party-session.service';
import { TableSessionService } from '../party/table-session.service';
import { ProgressService } from '../progress/progress.service';
import { ServerClock } from '../clock/server-clock.service';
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

    /** Café progress the lobby offers from — the host's, since it is their café (§1.2). */
    readonly unlocks = this._unlocks.asReadonly();
    /** This save's checkpoints, newest first — the *Continue* tab (§13.4). */
    readonly checkpoints = this._checkpoints.asReadonly();
    /** This client's picks — local, never on the wire until proposed. */
    readonly draft = this._draft.asReadonly();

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
    readonly draftProblem = computed(() => configProblem(this._draft()));
    /** The host's draft differs from the live card — Propose has something to send. */
    readonly draftUnproposed = computed(() => !sameConfig(this._draft(), this.proposal()));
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
    /** Palettes this save may paint the café in. */
    readonly palettes = computed(() => paletteChoices(this.progress.clearedIds()));

    // ─── the save's café (the scene feeds these) ───

    setUnlocks(unlocks: RestaurantUnlocks): void {
        this._unlocks.set(unlocks);
    }

    setCheckpoints(entries: readonly RestaurantCheckpointEntry[]): void {
        this._checkpoints.set(entries);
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
            this.table.openCustom(
                RESTAURANT_TABLE_DEF,
                RESTAURANT_GAME_ID,
                RESTAURANT_TABLE_ID,
                RESTAURANT_TABLE_OPTIONS,
            );
        }
        if (this.canPropose()) this.propose();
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
        this.table.propose(structuredClone(this._draft()));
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
        // so every peer cooks the same one whatever its own clock says.
        const start = buildRestaurantStart(card, seed, chefs, this.serverClock.gameDay(), run);
        this.table.start(seed, start);
    }

    /**
     * Solo (§12): one seat, no ready-up, no veto — the draft dealt straight
     * to this client. Leaves the shared table first, so a player who sat and
     * then chose Solo is not holding a seat in somebody else's lobby.
     */
    solo(selfSpecies: string, run?: KitchenRunSetup): RestaurantStart | null {
        const draft = this._draft();
        if (configProblem(draft) !== null) return null;
        this.leaveTable();
        return buildRestaurantStart(
            structuredClone(draft),
            TableSessionService.drawSeed(),
            [{ peer: this.session.selfId, species: selfSpecies }],
            this.serverClock.gameDay(),
            run,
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
