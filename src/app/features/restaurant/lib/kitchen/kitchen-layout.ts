import type { BlueprintDef } from '../../config/restaurant/blueprints';
import { hashSerializable } from '../../../../shared/lib/minigames/minigame-def';

/**
 * A re-organised café (doc 45 §15.2): the blueprint's own rows, in its own
 * legend, with the stations and tables moved about — and the validator that
 * says whether a layout can run a service.
 *
 * `validateLayout` is THE rule. The planning editor (R11) greys out *Done*
 * with its reasons, every client re-checks the host's `layout` input with it
 * in the reducer, a checkpoint is re-validated with it on load, and
 * `blueprint.spec.ts` calls it for the three launch layouts — so the editor,
 * the machine and the spec can never disagree about what "playable" means.
 *
 * What may move: every station (crate, stove WITH its pot or pan, board,
 * counter, rack, sink, bin, press, radio, the stove and board slots, and the
 * placeable upgrades), every table with its seats, and the inside wall
 * segments (`partition`, R21) — which may also be put away, never added.
 * What may not: the outer walls, the door, the customer path and queue, the
 * Split Kitchen's passes, the chef spawns, and the potted plants (the
 * blueprint's `plants`, which no layout row carries). Customers only walk the
 * authored `,` cells, so fixing them is what keeps every customer route
 * valid by construction; a partition moved into the kitchen is checked by
 * the same floor and reach rules as any other piece.
 */

export interface KitchenLayout {
    /** The room, one character per cell, in the blueprint's legend. */
    rows: string[];
    /** `"x,y"` → the pot or pan standing on that stove (or stove slot). */
    vessels: Record<string, 'pot' | 'pan'>;
}

/** The blueprint as authored, as a layout. */
export function layoutOf(blueprint: BlueprintDef): KitchenLayout {
    const vessels: Record<string, 'pot' | 'pan'> = {};
    for (const [at, vessel] of Object.entries(blueprint.vessels)) {
        if (vessel === 'pot' || vessel === 'pan') vessels[at] = vessel;
    }
    return { rows: [...blueprint.rows], vessels };
}

/** FNV-1a of the canonical layout — the grid cache's key (§15.2). */
export function layoutHash(layout: KitchenLayout): number {
    let hash = layoutHashes.get(layout);
    if (hash === undefined) {
        hash = hashSerializable({ rows: layout.rows, vessels: layout.vessels });
        layoutHashes.set(layout, hash);
    }
    return hash;
}

/**
 * By object: a state's layout is replaced whole, never edited (the machine
 * shares it from tick to tick), and the grid cache asks for its hash
 * several times a tick.
 */
const layoutHashes = new WeakMap<KitchenLayout, number>();

/** How many of `id` the run owns (the two capped rows may repeat). */
export function owned(upgrades: readonly string[], id: string): number {
    return upgrades.filter(u => u === id).length;
}
