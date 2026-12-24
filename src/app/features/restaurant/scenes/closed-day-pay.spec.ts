import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { initKitchen, type KitchenState } from '../lib/kitchen/kitchen-machine';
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
const at = (phase: KitchenState['phase'], day: number): KitchenState => ({ ...RUN, phase, run: { ...RUN.run!, id: 'rn1', day } });

function cafe(self = 0) {
    let applied: (state: KitchenState) => void = () => undefined;
    const settle = vi.fn(async (_state: KitchenState, _key: string, _weekly?: unknown) => ({ paid: 100 }));
    const kitchen = { self } as KitchenLink;
    const scene = Object.assign(Object.create(RestaurantScene.prototype), {
        kitchen,
        serviceKey: 'ck1',
        kitchenSession: { onEveryApplied: (hook: typeof applied) => ((applied = hook), () => undefined), devTouched: false },
        records: { settle },
        crashReports: { reportRejection: () => () => undefined },
    }) as { payEveryClosedDay(kitchen: KitchenLink): void; settleClosedDay(state: KitchenState): Promise<unknown> };
    scene.payEveryClosedDay(kitchen);
    return { scene, settle, apply: (...states: KitchenState[]) => states.forEach(state => applied(state)) };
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
        await expect(scene.settleClosedDay(at('ended', 1))).resolves.toEqual({ paid: 100 });
        expect(settle).toHaveBeenCalledTimes(1);
    });

    it('pays a spectator nothing', () => {
        const { settle, apply } = cafe(-1);
        apply(at('ended', 1));
        expect(settle).not.toHaveBeenCalled();
    });
});
