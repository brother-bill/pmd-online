import PERSPECTIVE_BATCH from '../../docs/art/perspective-redraw-2026-10-batch.json';
import PERSPECTIVE_PICKS from '../../docs/art/perspective-redraw-2026-10/shortlist.json';
import FRONT_REDRAW from '../../docs/art/front-redraw-2026-10-06.json';

/**
 * The front-on redraws of doc 56's new-art list (ticket #1583), as
 * `docs/art/front-redraw-2026-10-06.json` records them.
 *
 * Each one replaced a sheet that an earlier batch JSON (the 2026-10-04
 * collection and its second batch) still names, because those files are
 * the record of what arrived that day and are not rewritten. A spec that
 * holds a registry row to one of them asks `landedArt` instead of reading
 * the batch's `asset` and `art` directly.
 */
export type FrontRedraw = (typeof FRONT_REDRAW.pieces)[number];

export const FRONT_REDRAWS: readonly FrontRedraw[] = FRONT_REDRAW.pieces;

const BY_REPLACED = new Map<string, { asset: string; art: { w: number; h: number } }>(
    FRONT_REDRAWS.map(piece => [piece.replaces, piece]),
);
const selected = new Set(PERSPECTIVE_PICKS.filter(pick => pick.file !== null).map(pick => pick.id));
for (const call of PERSPECTIVE_BATCH.calls) {
    for (const piece of call.pieces) {
        if (selected.has(piece.id) && 'art' in piece && piece.art && 'replaces' in piece) {
            BY_REPLACED.set(piece.replaces, { asset: piece.asset, art: piece.art });
        }
    }
}

/**
 * The sheet and draw size a batch piece ships with today: the redraw's, when
 * the 2026-10-06 upload replaced `asset`, else the batch's own.
 */
export function landedArt(asset: string, art: { w: number; h: number }): { asset: string; art: { w: number; h: number } } {
    // Follow the chain: a 2026-10-06 redraw may itself be replaced by a perspective pick.
    let landed = { asset, art };
    for (let hop = BY_REPLACED.get(asset); hop && hop.asset !== landed.asset; hop = BY_REPLACED.get(hop.asset)) {
        landed = { asset: hop.asset, art: hop.art };
    }
    return landed;
}

const REDRAWN_ASSETS = new Set(FRONT_REDRAWS.map(piece => piece.asset));

/** The selected perspective pick (2026-10 batch) for a row, by id: its sheet and draw size. */
const PICKED = new Map<string, { asset: string; art: { w: number; h: number } }>();
for (const call of PERSPECTIVE_BATCH.calls) {
    for (const piece of call.pieces) {
        if (selected.has(piece.id) && 'art' in piece && piece.art) PICKED.set(piece.id, { asset: piece.asset, art: piece.art });
    }
}

/** Whether `asset` is one of the 2026-10-06 redraws' sheets. */
export function isFrontRedraw(asset: string): boolean {
    return REDRAWN_ASSETS.has(asset);
}

/**
 * Whether `asset` is a sheet drawn at 2/3 to the nearest px rather than padded to a multiple of 3: the
 * 2026-10-06 redraws and the selected 2026-10 perspective picks.
 */
export function isUnpaddedRedraw(asset: string): boolean {
    return REDRAWN_ASSETS.has(asset) || [...PICKED.values()].some(pick => pick.asset === asset);
}

/**
 * The sheet a 2026-10-06 redraw's row ships today: its own, unless a selected 2026-10 perspective pick
 * superseded it (the dining table, 2026-10-16).
 */
export function shippedFrontRedraw(piece: FrontRedraw): { asset: string; art: { w: number; h: number } } {
    return PICKED.get(piece.id) ?? { asset: piece.asset, art: piece.art };
}
