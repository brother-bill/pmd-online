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
 * centred atop the dial: the food at its doneness now (`food-art.ts`, the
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

/** One chip to place: its centre x, its width and the row of the block it stands over. */
export interface ChipSpan {
    x: number;
    width: number;
    row: number;
}

/**
 * Which LANE each chip goes in, 0 sitting right on its dial and each next
 * one a chip higher: two pans side by side carry two words wider than a
 * cell ("Well done", ウェルダン, and longer when the text size is up), so a
 * chip that would touch one already placed lower on the same row steps up
 * over it rather than printing across it. Greedy, left to right: the
 * leftmost keeps lane 0. `gap` is the clear space kept between two chips.
 */
export function chipLanes(chips: readonly ChipSpan[], gap = 1): number[] {
    const order = chips.map((chip, i) => i).sort((a, b) => chips[a].row - chips[b].row || chips[a].x - chips[b].x);
    const lanes = new Array<number>(chips.length).fill(0);
    const placed: { row: number; left: number; right: number; lane: number }[] = [];
    for (const i of order) {
        const { x, width, row } = chips[i];
        const left = x - width / 2;
        const right = x + width / 2;
        let lane = 0;
        while (placed.some(p => p.row === row && p.lane === lane && left < p.right + gap && right > p.left - gap)) lane += 1;
        lanes[i] = lane;
        placed.push({ row, left, right, lane });
    }
    return lanes;
}
