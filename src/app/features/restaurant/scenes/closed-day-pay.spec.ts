import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { hearVisits } from '../../../../testing/heard-visits';
import { initKitchen, type KitchenState } from '../lib/kitchen/kitchen-machine';
import type { RunStatus } from '../lib/kitchen/kitchen-run';
import type { MinigameVisit } from '../../../core/services/play-numbers/minigame-visits';
import type { KitchenLink } from './kitchen-link';
import { RestaurantScene } from './restaurant.scene';

/**
 * A day is paid when it closes, drawn or not. The scene used to settle it
 * from its frame loop, so a party guest whose tab was hidden while the host
 * closed the day and pressed Continue was never paid for it: by the next
 * frame the run was past `ended`.
 */
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const RUN = initKitchen({ seed: 7, blueprintId: 'diner', menu: MENU, chefs: [{ peer: 'me', species: 'Pikachu' }], run: { dishes: MENU } });
const at = (phase: KitchenState['phase'], day: number, status: RunStatus = 'on'): KitchenState => ({ ...RUN, phase, run: { ...RUN.run!, id: 'rn1', day, status } });

/** What the scene knows of the service besides its state; the default is a run cooked with others. */
interface Service {
    solo?: boolean;
    tutorialShift?: boolean;
    weeklyShift?: { week: string };
}

function cafe(self = 0, { solo = false, ...shift }: Service = {}) {
    let applied: (state: KitchenState) => void = () => undefined;
    // The ledger's pay-once key, as `settleDay` keeps it.
    const paid = new Set<unknown>();
    const settle = vi.fn(async (state: KitchenState, _key: string, _weekly?: unknown) => {
        const fresh = !paid.has(state.run?.day);
        paid.add(state.run?.day);
        return { paid: 100, fresh };
    });
    const did = vi.fn();
    const hears = hearVisits();
    const kitchen = { self, solo } as KitchenLink;
    const scene = Object.assign(Object.create(RestaurantScene.prototype), {
        kitchen,
        serviceKey: 'ck1',
        kitchenSession: { onEveryApplied: (hook: typeof applied) => ((applied = hook), () => undefined), devTouched: false },
        records: { settle, completeTutorial: async () => undefined },
        cafeWeekly: { sendBest: async () => undefined },
        guildNight: { did },
        visits: hears.visits,
        tutorialShift: false,
        ...shift,
        crashReports: { reportRejection: () => () => undefined },
    }) as { dayPay?: unknown; payEveryClosedDay(kitchen: KitchenLink): void; settleClosedDay(state: KitchenState): Promise<unknown>; playVisit?: MinigameVisit };
    scene.payEveryClosedDay(kitchen);
    return { scene, settle, did, heard: hears.heard, walkOut: () => scene.playVisit?.close(), apply: (...states: KitchenState[]) => states.forEach(state => applied(state)) };
}

describe('a closed day is paid off the applied state', () => {
    it('pays a day the host moved past before a frame was drawn, and the next one too', () => {
        const { settle, apply } = cafe();
        apply(at('service', 1), at('ended', 1), at('ended', 1), at('planning', 2), at('countdown', 2));
        expect(settle.mock.calls.map(([state]) => state.run?.day)).toEqual([1]);
        apply(at('ended', 2));
        expect(settle.mock.calls.map(([state]) => state.run?.day)).toEqual([1, 2]);
    });

    it('the results read that same payment, never a second one', async () => {
        const { scene, settle, apply } = cafe();
        apply(at('ended', 1));
        await expect(scene.settleClosedDay(at('ended', 1))).resolves.toEqual({ paid: 100, fresh: true });
        expect(settle).toHaveBeenCalledTimes(1);
    });

    it('pays a spectator nothing', () => {
        const { settle, apply } = cafe(-1);
        apply(at('ended', 1));
        expect(settle).not.toHaveBeenCalled();
    });
});

describe('a closed day is a café shift worked together (doc 107 §2)', () => {
    const settled = () => new Promise(resolve => setTimeout(resolve));

    it('is told once for each day, however often its state is applied or its results read', async () => {
        const { scene, did, apply } = cafe();
        apply(at('service', 1), at('ended', 1), at('ended', 1));
        await scene.settleClosedDay(at('ended', 1));
        expect(did.mock.calls).toEqual([['cafe']]);
        apply(at('planning', 2), at('ended', 2));
        await settled();
        expect(did.mock.calls).toEqual([['cafe'], ['cafe']]);
    });

    it('is not told again by a chef who left the room and came back to its results', async () => {
        const { scene, did } = cafe();
        await scene.settleClosedDay(at('ended', 1));
        scene.dayPay = undefined;
        await scene.settleClosedDay(at('ended', 1));
        expect(did).toHaveBeenCalledTimes(1);
    });

    it.each<[string, Service, number?]>([
        ['a solo kitchen', { solo: true }],
        ['Spinda\'s tutorial shift', { tutorialShift: true }],
        ['the Weekly Shift', { weeklyShift: { week: '2026-W52' } }],
        ['a spectator', {}, -1],
    ])('is not told for %s', async (_, service, self = 0) => {
        const { did, apply } = cafe(self, service);
        apply(at('ended', 1));
        await settled();
        expect(did).not.toHaveBeenCalled();
    });
});

describe('the visit, for the player numbers', () => {
    it('is one for the stay, a round for each day closed', () => {
        const { heard, walkOut, apply, settle } = cafe();
        apply(at('countdown', 1), at('service', 1), at('service', 1), at('lastOrders', 1), at('ended', 1), at('ended', 1));
        apply(at('planning', 2), at('service', 2), at('ended', 2), at('planning', 3));
        expect(heard).toEqual([]);
        walkOut();
        expect(heard).toEqual([{ game: 'cafe-shift', end: 'done', rounds: 2, players: 1 }]);
        expect(settle).toHaveBeenCalledTimes(2);
    });

    it.each([['lost', 'lost'], ['complete', 'won']] as const)('a run %s on its last day is a visit %s', (status, end) => {
        const { heard, walkOut, apply } = cafe();
        apply(at('service', 1), at('ended', 1), at('service', 2), at('ended', 2, status));
        walkOut();
        expect(heard).toMatchObject([{ end, rounds: 2 }]);
    });

    it('walking out in the middle of a shift leaves it', () => {
        const { heard, walkOut, apply } = cafe();
        apply(at('service', 1), at('ended', 1), at('service', 2));
        walkOut();
        expect(heard).toEqual([{ game: 'cafe-shift', end: 'left', rounds: 1, players: 1 }]);
    });

    it('is none for a spectator, or for results that were read again', () => {
        const watching = cafe(-1);
        watching.apply(at('service', 1), at('ended', 1));
        watching.walkOut();
        const back = cafe();
        back.apply(at('ended', 1));
        back.walkOut();
        expect([...watching.heard, ...back.heard]).toEqual([]);
    });
});
