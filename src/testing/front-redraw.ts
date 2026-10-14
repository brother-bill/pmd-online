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
    const redraw = BY_REPLACED.get(asset);
    return redraw ? { asset: redraw.asset, art: redraw.art } : { asset, art };
}

const REDRAWN_ASSETS = new Set(FRONT_REDRAWS.map(piece => piece.asset));

/** Whether `asset` is one of the 2026-10-06 redraws' sheets. */
export function isFrontRedraw(asset: string): boolean {
    return REDRAWN_ASSETS.has(asset);
}
