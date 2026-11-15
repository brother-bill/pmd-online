import { describe, expect, it } from 'vitest';
import { getBlueprint } from '../../../shared/config/restaurant/blueprints';
import { layoutOf } from '../../../shared/lib/kitchen/kitchen-layout';
import type { KitchenSetup, KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import { NO_ASSISTS, gridOf, initKitchen, kitchenHash, stepKitchen } from '../../../shared/lib/kitchen/kitchen-machine';
import type { TickInput } from '../../../shared/lib/kitchen/kitchen-protocol';
import type { RestaurantCheckpoint } from '../../../shared/lib/kitchen/kitchen-run';
import { runIdOf } from '../../../shared/lib/kitchen/kitchen-run';
import { draftLayout, editLayout, startDraft } from '../../scenes/restaurant/planning/layout-editor';
import type { EditorAction, EditorContext, LayoutDraft } from '../../scenes/restaurant/planning/layout-editor';
import { FakeKitchenRoom, SyncRig } from '../../../../testing/restaurant-sync.harness';
import type { PlanningAction } from './restaurant-planning';
import {
    hostInputFor,
    ledgerView,
    menuRefusal,
    menuView,
    radioRows,
    shopRows,
    tomorrowView,
} from './restaurant-planning';

/**
 * The planning phase (doc 45 §13.3, R11) — the panel's rows as pure reads of
 * the machine's state, the host inputs its actions become, and the ticket's
 * two done cases: a solo player buys a second board, moves it and a table,
 * adds a dish and opens the doors to a day that uses all three; and a guest's
 * room changes on the very tick the host commits.
 *
 * The Diner, for the coordinates below (x, y):
 *
 *      0         1         2
 *      012345678901234567890123
 *   1  #CCCCCCSSZJPPBBYCCCCC.K#
 *   3  #.....................X#
 *   4  #.....................C#
 *   9  #.sTs.sTs.sTs..........#
 */

const DINER = getBlueprint('diner')!;
const W = 24;
const at = (x: number, y: number) => y * W + x;
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const DISHES = [
    'apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice', 'gummi_salad', 'cheri_chili',
    'blaze_fritter', 'aspear_sorbet', 'leppa_smoothie', 'lum_soup', 'wonder_parfait',
];
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];
const PAIR = [...SOLO, { peer: 'bbb', species: 'Chikorita' }];

function checkpoint(overrides: Partial<RestaurantCheckpoint> = {}): RestaurantCheckpoint {
    return {
        v: 1,
        runId: runIdOf(4_5011),
        day: 2,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: { tileset: '', variant: '' },
        layout: layoutOf(DINER),
        menu: [...MENU],
        upgrades: [],
        till: 1000,
        radio: { playlist: ['a', 'b'], at: 0 },
        assists: { ...NO_ASSISTS },
        rng: 777,
        ledger: [{ day: 1, takings: 1000, served: 12, lost: 1, limit: 4, stars: 2, mods: [] }],
        cooks: [],
        ...overrides,
    };
}

function planning(chefs = SOLO, cp = checkpoint()): KitchenSetup {
    return { seed: 1, blueprintId: 'diner', menu: MENU, chefs, resume: cp, run: { dishes: DISHES } };
}

/** Step the machine once with the host input `action` becomes. */
function act(state: KitchenState, action: PlanningAction): KitchenState {
    return stepKitchen(state, [{ h: hostInputFor(action, state) }]);
}

function edit(state: KitchenState, ...actions: EditorAction[]): LayoutDraft {
    const ctx: EditorContext = { blueprint: DINER, menu: state.menu, upgrades: state.appliances };
    let draft = startDraft(DINER, state.layout!);
    for (const action of actions) draft = editLayout(draft, action, ctx).draft;
    return draft;
}

/** A dish the café may add tonight, that this room can cook. */
function addable(state: KitchenState): string {
    const id = menuView(state)!.candidates.map(row => row.id).find(dish => menuRefusal(state, dish) === null);
    if (!id) throw new Error('no dish can be added');
    return id;
}

describe('planning — the panel reads the machine (doc 45 §13.3)', () => {
    const state = initKitchen(planning());

    it('lands in planning for the checkpoint day', () => {
        expect(state.phase).toBe('planning');
        expect(state.run?.day).toBe(2);
    });

    it('Ledger: a row per day played, the till, and what comes next', () => {
        const ledger = ledgerView(state)!;
        expect(ledger.rows).toEqual([
            expect.objectContaining({ day: 1, takings: 1000, served: 12, lost: 1, limit: 4, stars: 2, lostDay: false }),
        ]);
        expect(ledger.till).toBe(1000);
        expect(ledger.next).toBe(2);
        expect(ledger.days).toBe(10);
    });

    it("Tomorrow: the day's card before it happens", () => {
        const tomorrow = tomorrowView(state)!;
        expect(tomorrow.day).toBe(2);
        expect(tomorrow.titleKey).toBe('story.restaurant.day.2.title');
        expect(tomorrow.ruleKey).toBe('story.restaurant.day.2.rule');
        expect(tomorrow.limit).toBe(4);
        expect(tomorrow.mods).toEqual(['picky']);
    });

    it('Tomorrow names the rationed ingredient a day ahead, and the mop is half price before rain', () => {
        const short = initKitchen(planning(SOLO, checkpoint({ day: 8 })));
        expect(tomorrowView(short)!.shortage).not.toBe('');
        const rain = initKitchen(planning(SOLO, checkpoint({ day: 7 })));
        expect(tomorrowView(rain)!.mopDiscount).toBe(true);
        const mop = shopRows(rain, 5).find(row => row.id === 'mop')!;
        expect(mop.price).toBe(75);
        expect(mop.suggested).toBe(true);
    });

    it('Upgrades: gated by café level, priced from the till, one of each', () => {
        const rows = shopRows(state, 0);
        const byId = new Map(rows.map(row => [row.id, row]));
        expect(byId.get('running_shoes')).toMatchObject({ status: 'buy', price: 200, level: 0, owned: 0, max: 1 });
        expect(byId.get('second_board')).toMatchObject({ status: 'buy', price: 300, owned: 0, max: 1 });
        expect(byId.get('chansey_dishwasher')!.status).toBe('locked');
        // Locked rows sort last.
        expect(rows.findIndex(row => row.status === 'locked')).toBeGreaterThan(rows.findIndex(row => row.status === 'buy'));

        const poor = initKitchen(planning(SOLO, checkpoint({ till: 100 })));
        expect(shopRows(poor, 0).find(row => row.id === 'second_board')!.status).toBe('short');

        const bought = act(state, { kind: 'buy', u: 'second_board' });
        expect(bought.run!.till).toBe(700);
        expect(shopRows(bought, 0).find(row => row.id === 'second_board')!.status).toBe('owned');
    });

    it('Menu: one change a night, never past the cap or below one, only what the room can cook', () => {
        const menu = menuView(state)!;
        expect(menu.current.map(row => row.id)).toEqual(MENU);
        expect(menu.candidates.map(row => row.id)).not.toContain('apple_slices');
        expect(menuRefusal(state, undefined, 'apple_slices')).toBeNull();
        expect(menuRefusal(state, 'not_a_dish')).toBe('locked');

        const dish = addable(state);
        const added = act(state, { kind: 'menu', add: dish });
        expect(added.menu).toContain(dish);
        expect(menuView(added)!.spent).toBe(true);
        expect(menuRefusal(added, undefined, 'oran_stew')).toBe('spent');

        const one = initKitchen(planning(SOLO, checkpoint({ menu: ['apple_slices'] })));
        expect(menuRefusal(one, undefined, 'apple_slices')).toBe('last');
    });

    it('Radio: today first, then the playlist; a pick is a radio host input', () => {
        expect(radioRows(state).map(row => row.at)).toEqual([0, 1, 2]);
        expect(radioRows(state)[0].today).toBe(true);
        expect(act(state, { kind: 'radio', at: 2 }).radio!.at).toBe(2);
    });

    it('Tomorrow’s Sign field: a name is one sign host input (R18)', () => {
        expect(hostInputFor({ kind: 'sign', name: 'Marill’s Diner' }, state)).toEqual({ kind: 'sign', name: 'Marill’s Diner' });
        expect(act(state, { kind: 'sign', name: 'Marill’s Diner' }).run!.sign).toBe('Marill’s Diner');
    });

    it('Open the doors carries the roster that sits; Close the café ends the run', () => {
        const input = hostInputFor({ kind: 'open' }, state);
        expect(input).toEqual({ kind: 'open', roster: [{ peer: 'aaa', species: 'Pikachu' }] });
        expect(act(state, { kind: 'open' }).phase).toBe('countdown');
        const retired = act(state, { kind: 'retire' });
        expect(retired.phase).toBe('over');
        expect(retired.run!.status).toBe('retired');
    });
});

describe("planning — R11's done cases", () => {
    it('solo: buy a second board, move it and a table, add a dish, open the doors to a day that uses all three', () => {
        // Day 5: the first day that cooks the café's own menu (days 1–4 cook their timed dishes).
        const ledger = [1, 2, 3, 4].map(day => ({ day, takings: 250, served: 12, lost: 1, limit: 4, stars: 2, mods: [] }));
        let state = initKitchen(planning(SOLO, checkpoint({ day: 5, ledger })));
        state = act(state, { kind: 'buy', u: 'second_board' });
        expect(gridOf(state).kinds[at(15, 1)]).toBe('board');

        const draft = edit(
            state,
            { kind: 'point', cell: at(15, 1), act: true },
            { kind: 'point', cell: at(6, 4), act: true },
            { kind: 'point', cell: at(3, 9), act: true },
            { kind: 'point', cell: at(16, 9), act: true },
        );
        state = act(state, { kind: 'layout', layout: draftLayout(draft) });
        expect(state.layout!.rows).toEqual(draft.rows);

        const dish = addable(state);
        state = act(state, { kind: 'menu', add: dish });
        state = act(state, { kind: 'open' });
        expect(state.phase).toBe('countdown');

        const grid = gridOf(state);
        // The second board, where it was moved to — and a working station there.
        expect(grid.kinds[at(6, 4)]).toBe('board');
        expect(grid.stationAt[at(6, 4)]).toBeGreaterThanOrEqual(0);
        expect(grid.kinds[at(15, 1)]).toBe('floor');
        // The table, with its seats, where it was moved to.
        const table = grid.stations[grid.stationAt[at(16, 9)]];
        expect(table.kind).toBe('table');
        expect(table.seats).toEqual([at(15, 9), at(17, 9)]);
        expect(grid.kinds[at(3, 9)]).toBe('floor');
        // The new dish is cooked today, and today's schedule orders from the new menu.
        expect(state.menu).toContain(dish);
        const ordered = new Set(state.schedule.flatMap(arrival => [...arrival.order, ...(arrival.courses ?? [])]));
        expect([...ordered].every(id => state.menu.includes(id))).toBe(true);
    });

    it("two clients: the guest's room changes on the tick the host commits the layout", () => {
        const room = new FakeKitchenRoom({ seed: 11 });
        const rig = new SyncRig(room);
        const start = planning(PAIR);
        const host = rig.add('aaa', { setup: start, hostId: 'aaa' });
        const guest = rig.add('bbb', { setup: start, hostId: 'aaa' });
        const same = () => kitchenHash(host.current()!) === kitchenHash(guest.current()!);

        // Let the room settle for a moment, both clients walking the same planning state.
        rig.runUntil(() => (host.current()?.tick ?? 0) >= 10 && guest.current()!.tick === host.current()!.tick, 5_000);
        expect(guest.current()!.phase).toBe('planning');

        const before = host.current()!;
        const draft = edit(before, { kind: 'point', cell: at(3, 9), act: true }, { kind: 'point', cell: at(16, 9), act: true });
        const layout: TickInput = { h: hostInputFor({ kind: 'layout', layout: draftLayout(draft) }, before) };
        expect(guest.host(layout.h)).toBe(false);
        expect(host.host(layout.h)).toBe(true);

        // The first tick the host closes after the commit carries it…
        const committed = before.tick + 1;
        expect(rig.runUntil(() => (host.current()?.tick ?? 0) >= committed, 5_000)).toBe(true);
        expect(host.current()!.layout!.rows).toEqual(draft.rows);
        // …and the guest, applying that same frame, changes on that same tick.
        expect(rig.runUntil(() => guest.current()!.tick >= committed, 5_000)).toBe(true);
        const seen = guest.current()!;
        expect(seen.layout!.rows).toEqual(draft.rows);
        const frames = room.framesBy.get('aaa') ?? [];
        const carrying = frames.find(frame => frame.in.some(input => 'h' in input && input.h.kind === 'layout'));
        expect(carrying?.t).toBe(committed);
        rig.runUntil(same, 5_000);
        expect(same()).toBe(true);
    });

    it("two clients: the host hangs a new sign and the guest's changes on the same tick (R18)", () => {
        const room = new FakeKitchenRoom({ seed: 12 });
        const rig = new SyncRig(room);
        const start = { ...planning(PAIR), run: { dishes: DISHES, sign: 'Marill’s Diner' } };
        const host = rig.add('aaa', { setup: start, hostId: 'aaa' });
        const guest = rig.add('bbb', { setup: start, hostId: 'aaa' });
        rig.runUntil(() => (host.current()?.tick ?? 0) >= 10 && guest.current()!.tick === host.current()!.tick, 5_000);
        // The dealer's name is up on both from the start.
        expect(guest.current()!.run!.sign).toBe('Marill’s Diner');

        const before = host.current()!;
        const sign = hostInputFor({ kind: 'sign', name: 'Azurill’s Kitchen' }, before);
        // Only the host hangs signs: a guest's panel is read-only.
        expect(guest.host(sign)).toBe(false);
        expect(host.host(sign)).toBe(true);

        const committed = before.tick + 1;
        expect(rig.runUntil(() => (host.current()?.tick ?? 0) >= committed, 5_000)).toBe(true);
        expect(host.current()!.run!.sign).toBe('Azurill’s Kitchen');
        expect(rig.runUntil(() => guest.current()!.tick >= committed, 5_000)).toBe(true);
        expect(guest.current()!.run!.sign).toBe('Azurill’s Kitchen');
        rig.runUntil(() => kitchenHash(host.current()!) === kitchenHash(guest.current()!), 5_000);
        expect(kitchenHash(guest.current()!)).toBe(kitchenHash(host.current()!));
    });
});
