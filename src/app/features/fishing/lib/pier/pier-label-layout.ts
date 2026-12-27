import { clamp } from '../../../../shared/lib/util/clamp';
import { FISHING_3D } from '../../config/fishing-3d.config';

/**
 * Where the anglers' names and bubbles stand over the lake (doc 108 §4).
 * Pure: every length is a CSS px of the label layer, from its top left.
 *
 *  - A label hangs over its angler's head, inside the layer's edges.
 *  - It keeps clear of what is `blocked` (the reel, Cast, the result card,
 *    the log, the chat) and of the labels already placed: bubbles go first,
 *    so a name steps aside for one, upward.
 *  - A bubble may also slide sideways, as far as its tail can still point at
 *    the head. A name does not: beside its angler it would name another.
 *  - One with no clear place within reach is left out.
 */

const L = FISHING_3D.pier.labels;

export interface LabelBox {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

export interface LabelAsk {
    readonly kind: 'bubble' | 'name';
    /** The top of the angler's head, or of what is over it. */
    readonly head: { readonly x: number; readonly y: number };
    readonly width: number;
    readonly height: number;
}

export interface LabelSpot {
    readonly left: number;
    readonly top: number;
    /** How far right of the head the label's middle is. */
    readonly shift: number;
}

/** A spot for each ask, in the order asked; among bubbles, and among names, the earlier one is placed first. */
export function layoutPierLabels(
    asks: readonly LabelAsk[],
    view: { readonly width: number; readonly height: number },
    blocked: readonly LabelBox[],
): (LabelSpot | null)[] {
    const spots: (LabelSpot | null)[] = asks.map(() => null);
    const taken = [...blocked];
    for (const kind of ['bubble', 'name'] as const) {
        asks.forEach((ask, i) => {
            if (ask.kind !== kind) return;
            const box = clearBox(ask, view, taken);
            if (!box) return;
            taken.push(box);
            spots[i] = { left: box.left, top: box.top, shift: (box.left + box.right) / 2 - ask.head.x };
        });
    }
    return spots;
}

/** The clear box nearest the one right over the head, or null. */
function clearBox(ask: LabelAsk, view: { readonly width: number; readonly height: number }, taken: readonly LabelBox[]): LabelBox | null {
    const { width, height, head } = ask;
    const maxLeft = view.width - L.edge - width;
    const maxBottom = view.height - L.edge;
    const minBottom = L.edge + height;
    if (maxLeft < L.edge || maxBottom < minBottom) return null;

    const left = clamp(head.x - width / 2, L.edge, maxLeft);
    const bottom = clamp(head.y - L.gap, minBottom, maxBottom);
    const slide = ask.kind === 'bubble' ? Math.max(0, width / 2 - L.tailInset) : 0;
    const from = Math.min(left, Math.max(L.edge, head.x - width / 2 - slide));
    const to = Math.max(left, Math.min(maxLeft, head.x - width / 2 + slide));
    const highest = Math.max(minBottom, bottom - view.height * L.rise);

    const lefts = [left, ...taken.flatMap(box => [box.left - L.gap - width, box.right + L.gap])].filter(x => x >= from && x <= to);
    const bottoms = [bottom, ...taken.map(box => box.top - L.gap)].filter(y => y >= highest && y <= bottom);
    const candidates = bottoms
        .flatMap(y => lefts.map(x => ({ x, y, far: Math.hypot(x - left, y - bottom) })))
        .sort((a, b) => a.far - b.far);
    for (const { x, y } of candidates) {
        const box: LabelBox = { left: x, top: y - height, right: x + width, bottom: y };
        if (!taken.some(other => overlaps(box, other))) return box;
    }
    return null;
}

function overlaps(a: LabelBox, b: LabelBox): boolean {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}
