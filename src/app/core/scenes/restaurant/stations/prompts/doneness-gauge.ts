import type { KitchenItem, KitchenState } from '../../../../../shared/lib/kitchen/kitchen-machine';
import { vesselBand, vesselStage, vesselTimer } from '../../../../../shared/lib/kitchen/kitchen-machine';
import { donenessWordKey } from '../../../../../shared/config/restaurant/doneness-look';
import { stoveBands } from './prompt-model';
import type { StoveBands } from './prompt-model';

/**
 * A timed dish's doneness gauge (owner playtest 2026-11-13: "The UI circle
 * for the steak cooking rare/medium/well done looked ugly and hard to tell
 * what was going on"), Phaser-free: `index.ts` draws it, `doneness-gauge.spec.ts`
 * pins it.
 *
 * Over every stove holding a timed dish (a steak, hotcakes — every dish with
 * `DishDef.doneness`, and only those) the view draws a cream ticket CHIP,
 * over the dial (centred on it unless a neighbour's chip moves it along, with
 * a tail down to it: `layoutGauges`): the food at its doneness now (`food-art.ts`, the
 * same picture as the one in the pan) and the stage's word in bold —
 * Raw, Rare, Medium, Well done, Burnt (`donenessWordKey`). Under it, the
 * dial's bands, with a brass bracket on every band an open order for this dish
 * asks for, and a ✓ in the chip while the dish is IN one of them; a ! and a
 * red frame once it is about to burn. The word, the bracket's shape, the ✓
 * and the ! each say it without colour (doc 45 §6.3). The stove's own ✓ / !
 * stand down for a timed dish: the chip says both, over the same spot.
 */
export interface DonenessGauge {
    dish: string;
    /** -1 raw, 0–2 the dish's bands, 3 burnt (`vesselBand`). */
    band: -1 | 0 | 1 | 2 | 3;
    /** The stage's word, `story.restaurant.doneness.*`. */
    word: string;
    /** The bands (0–2) an open order for this dish asks for, ascending, no repeats. */
    wanted: readonly number[];
    /** The dish is in a band someone ordered: take it off now. */
    onWanted: boolean;
    /** The last of its last band: it burns soon (the stove's `!`, said by the chip instead). */
    warning: boolean;
    /** The dial; null once it has burnt (the stove's smoke says that, and the chip's word). */
    ring: StoveBands | null;
}

/** A pot or pan's gauge, or null for anything that is not holding a timed dish. */
export function donenessGauge(state: KitchenState, vessel: KitchenItem): DonenessGauge | null {
    const timer = vesselTimer(state, vessel);
    const band = timer ? vesselBand(state, vessel) : null;
    if (!timer || band === null) return null;
    const word = donenessWordKey(timer.dish, band);
    if (!word) return null;
    const wanted = wantedBands(state, timer.dish);
    return {
        dish: timer.dish,
        band,
        word,
        wanted,
        onWanted: band >= 0 && band <= 2 && wanted.includes(band),
        warning: band >= 0 && band <= 2 && vesselStage(state, vessel) === 'warning',
        ring: stoveBands(state, vessel),
    };
}

/** The bands the open (unserved) orders for `dish` ask for. */
export function wantedBands(state: Pick<KitchenState, 'orders'>, dish: string): number[] {
    const bands = new Set<number>();
    for (const order of state.orders) {
        if (!order.served && order.dish === dish && order.done !== undefined) bands.add(order.done);
    }
    return [...bands].sort((a, b) => a - b);
}

/**
 * The dial's geometry, world px, about the middle of the stove block's top
 * (`index.ts` draws it). Everything the dial draws stays within `extent` of
 * that centre, and `extent` is under half a cell, so the dials of two stoves
 * side by side keep clear of each other (the café's item 11: at r = 7 with
 * brackets at r = 10 the old dial was ~21 px wide on a 16 px cell).
 */
export const DIAL = {
    /** The track's centre line. */
    radius: 5,
    /** The ink track, and a band behind the dish (the fill). */
    track: 3,
    /** A band ahead of the dish. */
    ahead: 1.5,
    /** An ordered band's brass bracket: one ring outside the track, one inside. */
    bracketOut: 7.25,
    bracketIn: 2.75,
    bracketWidth: 1,
    /** A divider or the burn cap reaches this far either side of the track. */
    tickReach: 2,
    /** The tip's pip: an ink disc and the cream one on it. */
    pipRim: 2,
    pip: 1.25,
    /** The furthest any of it reaches: the outer bracket's outer edge. */
    extent: 7.75,
} as const;

/** A box, world px. */
export interface GaugeRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** One gauge to lay out: its dial's centre and its chip's size, world px. */
export interface GaugeAnchor {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * A chip's tail: a wedge from its bottom edge (`left`…`right` at `y`) to the
 * top of its own dial (`tipX`, `tipY`), so a chip pushed sideways off its
 * stove still says which stove it is reading.
 */
export interface GaugeTail {
    left: number;
    right: number;
    y: number;
    tipX: number;
    tipY: number;
}

/** Where one gauge goes: the dial's box, the chip's and the tail between them. */
export interface GaugeSpot {
    dial: GaugeRect;
    chip: GaugeRect;
    tail: GaugeTail;
}

export interface GaugeLayoutOptions {
    /** Clear space between two chips side by side. */
    gap?: number;
    /** How far a chip's bottom stands over the dials' tops: the tails' drop. */
    drop?: number;
    /** Half the tail's base. */
    tailHalf?: number;
    /** How far in from a chip's side its tail may start (the frame). */
    tailInset?: number;
    /** The room's sides: a run of chips is kept between them while it fits. */
    bounds?: { left: number; right: number };
}

/** The dial's box around its centre. */
export function dialRect(x: number, y: number): GaugeRect {
    return { left: x - DIAL.extent, top: y - DIAL.extent, right: x + DIAL.extent, bottom: y + DIAL.extent };
}

/**
 * Where every gauge this frame goes (the café's item 11). Each dial stays on
 * its own stove, inside its cell. The chips of one row of dials stand side by
 * side in ONE line over them, `drop` above the dials' tops, so no chip can
 * touch a dial or another chip: a chip that would print across its
 * neighbour (two pans side by side carry two words wider than a cell, "Well
 * done", ウェルダン, and longer when the text size is up) slides along the
 * line instead, its run of neighbours sharing the shift so each stays as near
 * its own stove as it can (each run centred on the mean of where its chips
 * want to be). A run is kept inside `bounds` while it fits. Every chip then
 * has a tail from its bottom edge, as close over its stove as its own width
 * allows, down to the top of its own dial; the tails sit in the gap between
 * the line and the dials and keep the stoves' order, so they never cross.
 *
 * Rows are laid out each on its own, keyed by the dials' `y`.
 */
export function layoutGauges(anchors: readonly GaugeAnchor[], options: GaugeLayoutOptions = {}): GaugeSpot[] {
    const gap = options.gap ?? 1;
    const drop = options.drop ?? 4;
    const tailHalf = options.tailHalf ?? 2.5;
    const tailInset = options.tailInset ?? 2;
    const bounds = options.bounds;
    const lefts = new Array<number>(anchors.length).fill(0);
    const rows = new Map<number, number[]>();
    anchors.forEach((anchor, i) => {
        const row = rows.get(anchor.y);
        if (row) row.push(i);
        else rows.set(anchor.y, [i]);
    });
    for (const row of rows.values()) {
        row.sort((a, b) => anchors[a].x - anchors[b].x || a - b);
        const runs: Run[] = [];
        for (const i of row) {
            runs.push(placeRun([i], anchors, gap, bounds));
            // Merge back while the newest run touches the one before it.
            while (runs.length > 1) {
                const last = runs[runs.length - 1];
                const prev = runs[runs.length - 2];
                if (last.left >= prev.left + prev.width + gap) break;
                runs.splice(-2, 2, placeRun([...prev.members, ...last.members], anchors, gap, bounds));
            }
        }
        for (const run of runs) {
            let left = run.left;
            for (const i of run.members) {
                lefts[i] = left;
                left += anchors[i].width + gap;
            }
        }
    }
    return anchors.map((anchor, i) => {
        const dial = dialRect(anchor.x, anchor.y);
        const bottom = dial.top - drop;
        const chip = { left: lefts[i], top: bottom - anchor.height, right: lefts[i] + anchor.width, bottom };
        const lo = chip.left + tailInset + tailHalf;
        const hi = chip.right - tailInset - tailHalf;
        const baseX = lo <= hi ? Math.min(hi, Math.max(lo, anchor.x)) : (chip.left + chip.right) / 2;
        return {
            dial,
            chip,
            tail: { left: baseX - tailHalf, right: baseX + tailHalf, y: bottom, tipX: anchor.x, tipY: dial.top },
        };
    });
}

/** A run of chips side by side, left to right: its members, left edge and width. */
interface Run {
    members: number[];
    left: number;
    width: number;
}

/**
 * A run's best left edge: each chip centred over its stove on average, then
 * moved inside `bounds` if the whole run fits there.
 */
function placeRun(members: number[], anchors: readonly GaugeAnchor[], gap: number, bounds?: { left: number; right: number }): Run {
    let offset = 0;
    let sum = 0;
    for (const i of members) {
        sum += anchors[i].x - offset - anchors[i].width / 2;
        offset += anchors[i].width + gap;
    }
    const width = offset - gap;
    let left = sum / members.length;
    if (bounds && width <= bounds.right - bounds.left) left = Math.min(bounds.right - width, Math.max(bounds.left, left));
    return { members, left, width };
}
