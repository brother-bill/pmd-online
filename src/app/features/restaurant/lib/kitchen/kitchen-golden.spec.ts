import { KitchenBot } from './kitchen-bot';
import type { KitchenState } from './kitchen-machine';
import { gridOf, initKitchen, kitchenHash, stepKitchen } from './kitchen-machine';
import type { TickInput } from './kitchen-protocol';

/**
 * The café's golden (doc 45 §8.1) — the sibling of `combat-replay.golden.spec.ts`.
 *
 * A scripted four-chef Diner service, start to finish: the seed, the menu
 * (with today's special), the palette dungeon's species and `KitchenBot`
 * playing every chef through the same `mv`/`ia`/`wk` a player presses. The
 * final hash and score are PINNED. Any refactor of the machine, the grid,
 * the recipes or the bot must keep them identical; a deliberate rules or
 * tuning change updates them here, in the same commit, with the reason.
 *
 * The hashes every 1 000 ticks are there so a divergence says WHEN it
 * started, not just that it did.
 */

const SETUP = {
    seed: 45_2026_0923,
    blueprintId: 'diner',
    menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
    chefs: [
        { peer: 'aaa', species: 'Pikachu' },
        { peer: 'bbb', species: 'Chikorita' },
        { peer: 'ccc', species: 'Totodile' },
        { peer: 'ddd', species: 'Cyndaquil' },
    ],
    special: 'oran_stew',
    species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
};

/**
 * Re-pinned by R10 (doc 45 §16.1, §16.4): every blueprint gained its `radio`
 * cell (a station, so `cells` grew and a floor cell went), and `ScoreState`
 * gained the quests' `tally`. The service PLAYED identically — the same
 * takings, tips, combo, served, lost and dishes as R1's pin — so only the
 * hashes and the score's new field moved.
 *
 * Re-pinned by R13 (doc 45 §16.2): a board's chop progress is kept in
 * quarter-ticks (a hold adds 4 a tick, so strokes and holding share one
 * integer bar) and the done windows widened to 10 s / 7 s with the warning
 * at 60%. The bot still chops by holding, at R1's rate, and nothing it
 * cooks reaches the old or new burn — so the service PLAYED identically
 * again: the same score to the last tally field, the same hashes at 1 000,
 * 2 000 and 3 000. Only states that caught an ingredient mid-chop (tick
 * 4 000 and the final one) hash differently.
 *
 * Re-pinned by R19: chefs walk 70/49 units a tick (≈ 5.5 cells/s) instead of
 * 51/36, so every position diverges from the first step and every hash with
 * it. The bot's arrival slack is derived from the speed (the same 25/26 at
 * 51, so this is the speed alone), and faster legs mean more dishes out: 9
 * served (7), 4 lost (6), 690 takings (465). The day's lost-day rule (R19's
 * other change) cannot touch this pin — a one-day service has none — and the
 * clock still closes the doors at the same tick.
 *
 * Checked, not moved, by #708's star re-fit (the Diner's ladder 400/800/1300
 * → 300/700/1200, doc 45 §13.1): four chefs scale nothing, and 690 takings
 * is still 1★ — ten short of the new 2★ — so the score and every hash stand.
 *
 * Re-pinned by R24: the base walk is 90/63 units a tick (≈ 7 cells/s), up
 * from R19's 70/49. Positions diverge immediately. The bot still serves 9
 * and loses 4, but the faster routes change which orders land and when:
 * takings are 614 (from 690), tips 90 (from 138), with two fewer buses before close.
 * The service remains 1★, so the #708 ladder still judges it as intended.
 *
 * Re-pinned by the 2026-09-27 playtest ("working as chef should be the same
 * speed, and it should be faster to walk around while cooking"): the base
 * walk is DERIVED from the lobby walker's 160 px/s — 128/90 units a tick
 * (≈ 10 cells/s) — and chefs may cross the customers' aisle and doorway,
 * which the bot's routes now take (a row-9 table is no longer the long way
 * round by (1,8)). Positions diverge from the first step. Four chefs serve
 * 11 (from 9) and lose 2 (from 4): takings 877 (614), tips 179 (90), nine
 * buses (six), and the service makes 2★. One dish burns where none did:
 * the bot's timing over the new routes, not a cooking rule, moved. The doors
 * close on the same tick.
 *
 * Re-pinned by the timed dishes (owner 2026-11-06: "you should have more time
 * to cook for them"): patience is 40 / 30 / 90 s (queue, order, food) from
 * 30 / 20 / 60. This menu has no timed dish, so nothing cooks differently;
 * the patience in every group's state moves the hashes from the first
 * arrival, and the longer waits feed one more customer: 12 served (11), 1
 * lost (2), takings 1119 (877), tips 263 (179), ten buses (nine). Still 2★,
 * still one burn, the same closing tick.
 *
 * Re-pinned by the café's pacing and closing (owner playtest 2026-11-15,
 * #4264 items 1 and 2). The arrival curve is nearly flat (3 → 3.5 → 3.5 →
 * 2.75 groups a minute, from 1.5 → 2.5 → 5 → 4) with every gap held to
 * 5–45 s, so the schedule differs from the first group and every hash with
 * it. And the doors no longer close on a full room: at the clock's end the
 * service runs on until the last group has left. This service closes 1 134
 * ticks (57 s) after its clock, on tick 5994, not 4860. The groups R1 cut off
 * mid-wait are now served or storm off, so 15 are served (12) and 4 lost (1):
 * takings 1381 (1119), tips 250 (263), fifteen buses (ten), and the service
 * makes 3★ (2★). Still one burn. The tick-5000 hash is new because the
 * service now reaches it.
 *
 * Checked, NOT re-pinned, for steak and hotcakes cooking straight on the
 * stove (#4264 item 3): this menu has no timed dish, so its pot and pan are
 * where they always were and nothing cooks differently.
 *
 * Re-pinned by the straight-on stations (#4264 item 5): the Diner's sink at
 * (22,1) was boxed in by a crate and its rack, reachable only on the
 * diagonal, so the crate at (21,1) became floor and that crate moved to
 * (22,4) under the bin. It is the twelfth crate in scan order before and
 * after (empty on this menu), but it now scans after the sink, rack and bin,
 * so `cells` (parallel to the station list) hash differently from the first
 * tick. The service PLAYED the same: the same score to the last tally field
 * and the same closing tick. Only the hashes moved.
 *
 * Re-pinned by the shorter day (owner 2026-11-26: "at least 30 seconds
 * less"): every blueprint's service is 3:30, not 4:00, and its star ladder
 * came down 6/7 with it (the Diner's 300 / 700 / 1200 → 255 / 600 / 1030).
 * Last orders fall 30 s sooner, so the schedule differs from the first group
 * and every hash with it. The doors close on tick 5090 (5994): 13 served
 * (15), 1 lost (4), takings 1055 (1381), tips 211 (250), thirteen buses
 * (fifteen) and no burn (one). Still 3★: 1055 clears the new 1030.
 */
const GOLDEN = {
    tick: 5090,
    hash: 1161043071,
    score: {
        takings: 1055,
        tips: 211,
        combo: 15,
        bestCombo: 15,
        served: 13,
        lost: 1,
        burnt: 0,
        perDish: { oran_stew: 8, apple_slices: 3, sitrus_sizzle: 2 },
        stars: 3,
        tally: {
            species: { Sunflora: 3, Wooloo: 3, Fomantis: 3, Wurmple: 3, Cutiefly: 1 },
            strokes: 0,
            bussed: 13,
            courses: 0,
            critic: 0,
        },
    },
    hashes: { 1000: 898135443, 2000: 3416534794, 3000: 2987622067, 4000: 4044842106, 5000: 388035042 },
};

interface Played {
    final: KitchenState;
    frames: TickInput[][];
    hashes: Record<number, number>;
    washed: number;
    bussed: number;
}

function play(): Played {
    let s = initKitchen(SETUP);
    const grid = gridOf(s);
    const sinks = grid.stations.map((st, i) => (st.kind === 'sink' ? i : -1)).filter(i => i >= 0);
    const bot = new KitchenBot();
    const frames: TickInput[][] = [];
    const hashes: Record<number, number> = {};
    let washed = 0;
    let bussed = 0;
    while (s.phase !== 'ended') {
        const frame = bot.plan(s);
        frames.push(frame);
        const next = stepKitchen(s, frame);
        for (const i of sinks) washed += Math.max(0, s.cells[i].count - next.cells[i].count);
        for (const t of grid.tables) bussed += Math.max(0, s.cells[t].count - next.cells[t].count);
        s = next;
        if (s.tick % 1000 === 0) hashes[s.tick] = kitchenHash(s);
    }
    return { final: s, frames, hashes, washed, bussed };
}

describe('kitchen golden — a scripted four-chef Diner service (doc 45 §8.1)', () => {
    const played = play();

    it('plays the whole service to the doors closing', () => {
        expect(played.final.phase).toBe('ended');
        expect(played.final.tick).toBe(GOLDEN.tick);
    });

    it('exercises the loop the design is about: serve, lose, bus and wash', () => {
        expect(played.final.score.served).toBeGreaterThan(0);
        expect(played.final.score.lost).toBeGreaterThan(0);
        expect(played.bussed).toBeGreaterThan(0);
        expect(played.washed).toBeGreaterThan(0);
        expect(played.final.score.perDish['oran_stew']).toBeGreaterThan(0);
    });

    it('lands on the pinned score', () => {
        expect(played.final.score).toEqual(GOLDEN.score);
    });

    it('lands on the pinned hash, and passes through the pinned checkpoints', () => {
        expect(played.hashes).toEqual(GOLDEN.hashes);
        expect(kitchenHash(played.final)).toBe(GOLDEN.hash);
    });

    it('replays from its recorded frames alone — the frames ARE the game', () => {
        const replayed = played.frames.reduce((s, frame) => stepKitchen(s, frame), initKitchen(SETUP));
        expect(kitchenHash(replayed)).toBe(GOLDEN.hash);
    });
});
