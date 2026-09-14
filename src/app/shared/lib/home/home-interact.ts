import { getFurnitureDef, rotatedFootprint } from '../../config/furniture-registry';
import type { FurnitureDef, InteractVerb } from '../../config/furniture-registry';
import { cellKey, footprintCells } from './placement';
import type { Cell, PlacedItem, RoomLayout } from './placement';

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
 * to it. Two of the five verbs are pure looking (`sit`, `read`) and are
 * offered to a visitor; the three that touch the owner's save (`sleep`
 * advances their day, `chest` is their storage, `water` is their garden) are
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
     */
    nameKey: string;
    /**
     * A visitor may take this verb. True only for verbs that write NOTHING —
     * see the MP-1 note above.
     */
    visitor: boolean;
}

/**
 * Every verb, exactly once. The union in `furniture-registry.ts` types the
 * key, so a sixth verb cannot be declared on a row without landing here (and
 * without an i18n line, which the story-key validator then demands).
 */
export const HOME_INTERACT: Record<InteractVerb, HomeInteractVerb> = {
    sit: { verb: 'sit', nameKey: 'story.home.interact.verb.sit', visitor: true },
    read: { verb: 'read', nameKey: 'story.home.interact.verb.read', visitor: true },
    sleep: { verb: 'sleep', nameKey: 'story.home.interact.verb.sleep', visitor: false },
    chest: { verb: 'chest', nameKey: 'story.home.interact.verb.chest', visitor: false },
    water: { verb: 'water', nameKey: 'story.home.interact.verb.water', visitor: false },
};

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
        if (!def?.interact) continue;
        const verb = HOME_INTERACT[def.interact];
        if (!verb) continue;
        if (!footprintCells(def, item).some(c => cellKey(c.x, c.y) === key)) continue;
        // Later layers win: a vase on a table is not what you sit on, but if
        // it ever carried a verb it would be the thing you are touching.
        if (best && LAYER_ORDER.indexOf(def.layer) < LAYER_ORDER.indexOf(best.def.layer)) continue;
        best = { item, def, verb, adjacent: false, cell };
    }
    return best;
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
        if (options.readOnly && !target.verb.visitor) {
            return { kind: 'refused', target, lineKey: VISITOR_REFUSAL_KEY };
        }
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
    const footprint = rotatedFootprint(target.def, target.item.rot);
    return {
        x: target.item.x + Math.floor(footprint.w / 2),
        y: target.item.y + footprint.h - 1,
    };
}
