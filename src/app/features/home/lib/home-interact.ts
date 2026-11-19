import { hashString } from '@singularity/pmd-contracts';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef, InteractVerb } from '../../../shared/config/furniture-registry';
import { CRAFT_STATIONS } from '../../../shared/config/craft-recipes.config';
import type { CraftStationId } from '../../../shared/config/craft-recipes.config';
import { MAX_ID_CHARS } from '../../multiplayer/lib/parse';
import { asCrop, CROP_RIPE_STAGE } from '../../../shared/lib/garden/garden';
import { cellKey, footprintBox, footprintCells } from '../../../shared/lib/home-layout/placement';
import type { Cell, PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * The walk-up verbs (design doc 31 §2.3, ticket D2) — a PURE module.
 *
 * `interact` has been declared on furniture rows since doc 22 and handled
 * nowhere (doc 31 §1's third rendering gap). This is the half of the fix that
 * can be spec'd without a scene: WHICH piece a press is aimed at, WHAT verb
 * that piece offers, and WHETHER the person pressing is allowed to take it.
 * The scene owns only the doing — sitting down, fading to sleep, opening a
 * dialog — and `plot.scene.ts` has exactly one dispatcher, keyed on this.
 *
 * MP-1 (doc 22 §6): a visitor renders somebody else's house and never writes
 * to it. Five of the ten furniture verbs write nothing of the owner's
 * (`sit`, `read`, `ring`, `play`, whose table pays whoever sat at it out of
 * their OWN save, and `craft`, which spends and delivers into the crafter's
 * own save the same way, doc 53 §6) and are offered to a visitor; the five
 * that touch the owner's save (`sleep` advances their day, `chest` and
 * `storage` are their storage, `water` and `pull` are their garden), and
 * `pickup`, which no piece declares, are
 * REFUSED OUT LOUD rather than hidden, because a chair you cannot sit in
 * with no explanation reads as a broken chair (doc 22 §10 / doc 19 §7).
 */

/** One verb's name and its multiplayer rule. */
export interface HomeInteractVerb {
    verb: InteractVerb;
    /**
     * i18n key for the verb NAME — what the prompt shows when you are next to
     * the piece (doc 31 D2's "the ground menu shows the verb name when
     * adjacent", WCAG 2.4.6). Spelled out in full rather than built from the
     * verb id: `scripts/validate-story-keys.ts` scans for literals, and a key
     * assembled at runtime is a key nothing can check.
     *
     * Null means "say the PIECE's name" (`def.nameKey`). Only `play` does:
     * the Play Yard's own prompt over the same table is the table's name
     * ("Chess Table"), and a home table saying the same thing is the
     * consistency, where a bare "Play" would not say which game.
     */
    nameKey: string | null;
    /**
     * A visitor may take this verb. True only for verbs that write NOTHING —
     * see the MP-1 note above.
     */
    visitor: boolean;
}

/**
 * Every verb, exactly once. The union in `furniture-registry.ts` types the
 * key, so a new verb cannot be declared on a row without landing here (and
 * without an i18n line, which the story-key validator then demands).
 */
export const HOME_INTERACT: Record<InteractVerb, HomeInteractVerb> = {
    sit: { verb: 'sit', nameKey: 'story.home.interact.verb.sit', visitor: true },
    read: { verb: 'read', nameKey: 'story.home.interact.verb.read', visitor: true },
    sleep: { verb: 'sleep', nameKey: 'story.home.interact.verb.sleep', visitor: false },
    chest: { verb: 'chest', nameKey: 'story.home.interact.verb.chest', visitor: false },
    // The Kangaskhan Rock (crafting v2 follow-ups): the same home storage the
    // chest opens, from a piece that is not a chest. Its own verb so a row
    // says what it is; the scene sends both down one path.
    storage: { verb: 'storage', nameKey: 'story.home.interact.verb.chest', visitor: false },
    water: { verb: 'water', nameKey: 'story.home.interact.verb.water', visitor: false },
    play: { verb: 'play', nameKey: null, visitor: true },
    // The Chimecho Bell Stand: a sound and a sway on the presser's own
    // screen, nothing written anywhere, so a visitor may ring it.
    ring: { verb: 'ring', nameKey: 'story.home.interact.verb.ring', visitor: true },
    // A visitor at the host's station crafts from their OWN bag into their
    // OWN save (doc 53 §6), so the host's is never touched: `play`'s shape.
    craft: { verb: 'craft', nameKey: 'story.home.interact.verb.craft', visitor: true },
    // A camp's ground pickup (ticket #3303, step 6): never a row, so
    // `resolveHomeInteract` never finds it; the scene's walk-up anchor does.
    // It pays into the presser's save and stamps the OWNER's camp, which is
    // the owner's to write, so a visitor is refused out loud.
    pickup: { verb: 'pickup', nameKey: 'story.home.interact.verb.pickup', visitor: false },
    // Pulling a weed patch (v2): it clears a cell of the owner's garden, so
    // a visitor is refused out loud like `water`.
    pull: { verb: 'pull', nameKey: 'story.home.garden.verb.pull', visitor: false },
};

/**
 * The line a press of `verb` is refused with, or undefined when it may go
 * ahead: a visitor (`readOnly`) on a verb that writes the owner's save.
 * `resolveHomeInteract` refuses a piece by it, and a verb with no piece
 * behind it (a pickup anchor) is refused by it directly.
 */
export function visitorRefusal(verb: InteractVerb, readOnly: boolean): string | undefined {
    return readOnly && !HOME_INTERACT[verb].visitor ? VISITOR_REFUSAL_KEY : undefined;
}

/**
 * The verb a row offers: its declared `interact`, `play` for a game table, or
 * `craft` for a crafting station.
 *
 * A `table` row declares no `interact` of its own — the game id IS the
 * declaration (doc 26 §5's prize tables). Deriving it here rather than asking
 * each row to spell both means a table can never again be sold as decor that
 * does nothing, which is exactly what shipped with #474. A `station` is the
 * same arrangement (doc 53 §4.1).
 */
export function interactVerbOf(def: FurnitureDef): InteractVerb | undefined {
    return def.interact ?? (def.table ? 'play' : def.station ? 'craft' : undefined);
}

/** What a station hands the crafting dialog (`CraftingDialogData`). */
export interface HomeCraftingOpening {
    /** The station pressed: its tab is the one selected. */
    station: CraftStationId;
    /** Every station kind standing on this plot, in `CRAFT_STATIONS` order. */
    stations: CraftStationId[];
}

/**
 * Every station kind placed in these rooms, in `CRAFT_STATIONS` order.
 *
 * The rooms are the WHOLE plot, house rooms and yard alike (doc 53 §4.3): an
 * anvil in the yard beside a table in the cabin is one workshop, so the dialog
 * opened at either can do the ingot → fittings chain in one trip. On a visit
 * these are the host's rooms, which is the social reason to visit: a friend
 * with a loom.
 */
export function stationsOnPlot(rooms: readonly RoomLayout[]): CraftStationId[] {
    const placed = new Set<CraftStationId>();
    for (const room of rooms) {
        for (const item of room.placed) {
            const station = getFurnitureDef(item.furnitureId)?.station;
            if (station) placed.add(station);
        }
    }
    return CRAFT_STATIONS.filter(station => placed.has(station));
}

/**
 * The crafting dialog a placed station opens: its own tab, among one tab per
 * station kind on the plot. Undefined for a row that is not a station.
 */
export function homeCraftingOpening(
    def: FurnitureDef,
    rooms: readonly RoomLayout[],
): HomeCraftingOpening | undefined {
    if (!def.station) return undefined;
    const onPlot = stationsOnPlot(rooms);
    return {
        station: def.station,
        // The pressed station is always a tab, even when the rooms handed in
        // do not hold it (a layout read mid-edit): the dialog opens on it.
        stations: onPlot.includes(def.station)
            ? onPlot
            : CRAFT_STATIONS.filter(station => station === def.station || onPlot.includes(station)),
    };
}

/** What a home game table hands the Play Yard's `TableDialogComponent`. */
export interface HomeTableOpening {
    gameId: string;
    tableId: string;
}

/**
 * The lobby a placed game table opens: the yard's own game, at a table id
 * that names THIS piece in THIS house.
 *
 * `plotKey` is `HomeVisitStore.plotKey` — our own peer id at home and the
 * owner's on a live visit — so the owner and every visitor standing at the
 * same piece compute the same id and `TableSessionService` seats them at one
 * board, with no discovery handshake (the yard's `yard:<game>` trick, scoped
 * to a house). The instance id keeps two chess tables in one house apart.
 *
 * Every wire parser caps an id at `MAX_ID_CHARS`, and a `tblHello` whose id
 * is longer is dropped on the floor. A live peer id never gets near it, but
 * an async visit's plot key carries a whole user id, so an over-long key is
 * folded to its hash rather than trusted to fit.
 */
export function homeTableOpening(
    def: FurnitureDef,
    item: PlacedItem,
    plotKey: string,
): HomeTableOpening | undefined {
    if (!def.table) return undefined;
    const tableId = `home:${plotKey}:${item.instanceId}`;
    return {
        gameId: def.table,
        tableId:
            tableId.length <= MAX_ID_CHARS
                ? tableId
                : `home:#${hashString(plotKey).toString(36)}:${item.instanceId}`,
    };
}

/** What the line "you cannot do that in someone else's house" is keyed as. */
export const VISITOR_REFUSAL_KEY = 'story.home.visit.read-only';

/** The piece a press is aimed at, and what it offers. */
export interface InteractTarget {
    item: PlacedItem;
    def: FurnitureDef;
    verb: HomeInteractVerb;
    /** Found on a neighbouring tile rather than under the cursor itself. */
    adjacent: boolean;
    /** Which cell of the room the search actually hit. */
    cell: Cell;
}

export type HomeInteraction =
    | { kind: 'verb'; target: InteractTarget }
    /** Real target, refused with a line to say out loud (never a dead key). */
    | { kind: 'refused'; target: InteractTarget; lineKey: string };

/**
 * The cells a press reaches, nearest first: the one you are pointing at, then
 * its four neighbours.
 *
 * Four and not eight on purpose — the door path, the resident wander and the
 * placement flood fill are all 4-directional (`reachableFrom`), so "next to"
 * means the same thing everywhere in the house. Order is up/down/left/right
 * so two pieces flanking the cursor resolve the same way every time; nothing
 * about the result may depend on which one was placed first.
 */
export function interactCells(cell: Cell): Cell[] {
    return [
        cell,
        { x: cell.x, y: cell.y - 1 },
        { x: cell.x, y: cell.y + 1 },
        { x: cell.x - 1, y: cell.y },
        { x: cell.x + 1, y: cell.y },
    ];
}

/**
 * The interactive piece under a cell, if any.
 *
 * Deliberately NOT `itemAt`: that answers "what is drawn here", topmost layer
 * first, and would hand back the rug a chair is standing on. This one asks
 * for the piece that has a VERB, which is unambiguous — nothing in the
 * catalogue stacks two interactive rows on one cell, and if something ever
 * does, the topmost layer still wins because `placed` is searched in layer
 * order below.
 */
function verbItemAt(room: RoomLayout, cell: Cell): InteractTarget | undefined {
    const key = cellKey(cell.x, cell.y);
    let best: InteractTarget | undefined;
    for (const item of room.placed) {
        const def = getFurnitureDef(item.furnitureId);
        const verbId = def ? interactVerbOf(def) : undefined;
        if (!def || !verbId) continue;
        const verb = verbId === 'water' && asCrop(item)?.state.stage === CROP_RIPE_STAGE
            ? { ...HOME_INTERACT.water, nameKey: 'story.home.interact.verb.harvest' }
            : HOME_INTERACT[verbId];
        if (!verb) continue;
        if (!footprintCells(def, item).some(c => cellKey(c.x, c.y) === key)) continue;
        // Later layers win: a vase on a table is not what you sit on, but if
        // it ever carried a verb it would be the thing you are touching.
        if (best && LAYER_ORDER.indexOf(def.layer) < LAYER_ORDER.indexOf(best.def.layer)) continue;
        best = { item, def, verb, adjacent: false, cell };
    }
    return best;
}

/**
 * The seat covering `cell`, the piece a sitter put there sits on: the verb
 * piece on the cell (`verbItemAt`, later layers first) when its verb is
 * sit, else none. A 3D view draws the seated leader over it (doc 77 §6).
 */
export function seatItemAt(room: RoomLayout, cell: Cell): PlacedItem | undefined {
    const hit = verbItemAt(room, cell);
    return hit?.verb.verb === 'sit' ? hit.item : undefined;
}

/** Draw/stack order, lowest first — the tie-break for two verbs on one cell. */
const LAYER_ORDER = ['floor', 'rug', 'object', 'wall', 'surface'] as const;

/**
 * Resolve one press of `INPUT_ACTIONS.HOME_INTERACT` against the room.
 *
 * Returns undefined when there is nothing to do here — which is the signal
 * the scene uses to fall through to its OWN meaning for the key (inside the
 * house: leave; in the yard: whatever anchor you are standing on).
 */
export function resolveHomeInteract(
    room: RoomLayout,
    cell: Cell,
    options: { readOnly: boolean },
): HomeInteraction | undefined {
    for (const [index, probe] of interactCells(cell).entries()) {
        const hit = verbItemAt(room, probe);
        if (!hit) continue;
        const target: InteractTarget = { ...hit, adjacent: index > 0 };
        const refusal = visitorRefusal(target.verb.verb, options.readOnly);
        if (refusal) return { kind: 'refused', target, lineKey: refusal };
        return { kind: 'verb', target };
    }
    return undefined;
}

/**
 * Where a sitter lands, and which way they face.
 *
 * The seat's own cell, facing OUT of the room (down the screen) — doc 31
 * §2.3's "the leader sits on the seat facing out". Down is the one direction
 * that is always toward the door in an interior (the door is on the bottom
 * edge, `roomDoor`) and is the camera-facing pose everywhere else in the
 * game, so a seat needs no facing data of its own for this to read right.
 */
export function seatCell(target: InteractTarget): Cell {
    // The cell under the middle of the footprint's front edge, read off its
    // box (doc 73 §5, H1): on whole tiles that is the middle column's front
    // row, and off them it is still a cell the footprint covers.
    const box = footprintBox(target.def, target.item);
    return {
        x: Math.floor(box.x + box.w / 2),
        y: Math.ceil(box.y + box.h) - 1,
    };
}
