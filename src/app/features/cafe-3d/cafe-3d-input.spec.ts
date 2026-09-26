import { describe, expect, it } from 'vitest';

import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../shared/config/restaurant/blueprints';
import { chefCell, gridOf, initKitchen, stepKitchen } from '../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../shared/lib/kitchen/kitchen-protocol';
import { directionFor, facedKitchenCell, isCafe3dInteractKey } from './cafe-3d-view.component';
import { Cafe3dSessionAdapter } from './cafe-3d-session';

describe('Café 3D input adapter (doc 48)', () => {
    it('maps the shared orbit controller pull onto the kitchen wire directions', () => {
        expect(directionFor(0, -1)).toBe(1);
        expect(directionFor(1, -1)).toBe(2);
        expect(directionFor(1, 0)).toBe(3);
        expect(directionFor(0, 1)).toBe(5);
        expect(directionFor(-1, 0)).toBe(7);
    });

    it('keeps stick drift stopped and allows diagonals with one weak axis', () => {
        expect(directionFor(0.2, -0.2)).toBe(0);
        expect(directionFor(0.9, -0.5)).toBe(2);
    });

    it('keeps the keyboard interaction keys separate from the camera zoom keys', () => {
        expect(isCafe3dInteractKey(' ')).toBe(true);
        expect(isCafe3dInteractKey('Enter')).toBe(true);
        expect(isCafe3dInteractKey('e')).toBe(false);
        expect(isCafe3dInteractKey('q')).toBe(false);
    });

    it('walks with the kitchen machine and targets the crate in front for interact', () => {
        const blueprint = getBlueprint(DEFAULT_BLUEPRINT_ID)!;
        let state = initKitchen({
            seed: 48,
            blueprintId: blueprint.id,
            menu: blueprint.defaultMenu,
            chefs: [{ peer: 'local-cafe3d', species: '0252' }],
            countdownSeconds: 0,
        });
        state = stepKitchen(state, [{ c: 0, q: 1, i: { kind: 'mv', d: 7, x: state.chefs[0].x, y: state.chefs[0].y } }]);
        while (chefCell(gridOf(state), state.chefs[0]) % gridOf(state).w === 4) state = stepKitchen(state, []);
        state = stepKitchen(state, [{ c: 0, q: 2, i: { kind: 'mv', d: 0, x: state.chefs[0].x, y: state.chefs[0].y } }]);
        state = stepKitchen(state, [{ c: 0, q: 3, i: { kind: 'mv', d: 1, x: state.chefs[0].x, y: state.chefs[0].y } }]);

        let stopped = false;
        for (let tick = 0; tick < 20; tick += 1) {
            const before = state.chefs[0].y;
            state = stepKitchen(state, []);
            if (state.chefs[0].y === before) {
                stopped = true;
                break;
            }
        }

        const grid = gridOf(state);
        expect(stopped).toBe(true);
        expect(chefCell(grid, state.chefs[0])).toBe(2 * grid.w + 3);
        const crate = facedKitchenCell(state);
        expect(crate).toBe(grid.w + 3);

        state = stepKitchen(state, [{ c: 0, q: 4, i: { kind: 'ia', c: crate } }]);
        expect(state.chefs[0].held).toBeGreaterThanOrEqual(0);
    });

    it('reads the session state and forwards intents without creating a second reducer', () => {
        const blueprint = getBlueprint(DEFAULT_BLUEPRINT_ID)!;
        const state = initKitchen({
            seed: 48,
            blueprintId: blueprint.id,
            menu: blueprint.defaultMenu,
            chefs: [{ peer: 'local-cafe3d', species: '0252' }],
            countdownSeconds: 0,
        });
        const moves: KitchenDir[] = [];
        const interactions: number[] = [];
        const work: { on: 0 | 1; cell: number }[] = [];
        const submitted: KitchenIntent[] = [];
        const port = {
            current: () => state,
            move: (direction: KitchenDir) => moves.push(direction),
            interact: (cell: number) => interactions.push(cell),
            work: (on: 0 | 1, cell: number) => work.push({ on, cell }),
            submit: (intent: KitchenIntent) => submitted.push(intent),
        };
        const adapter = new Cafe3dSessionAdapter(port);

        expect(adapter.state()).toBe(state);
        adapter.move(7);
        adapter.interact(12);
        adapter.work(1, 12);
        adapter.submit({ kind: 'mv', d: 7, x: 0, y: 0 });

        expect(moves).toEqual([7]);
        expect(interactions).toEqual([12]);
        expect(work).toEqual([{ on: 1, cell: 12 }]);
        expect(submitted).toEqual([{ kind: 'mv', d: 7, x: 0, y: 0 }]);
    });
});
