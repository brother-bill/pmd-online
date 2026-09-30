import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../shared/config/restaurant/blueprints';
import { HUB_NPC_ANIMATIONS } from '../../shared/config/sprite-animation-sets';
import type { SpriteVariant } from '../../shared/lib/dungeon/dungeon-player/sprite-variant';
import { initKitchen, type KitchenChefSeat, type KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import type { PmdSpriteSheet } from '../../shared/lib/three/pmd-sprite-sheets';
import type { Cafe3dFrame } from './cafe-3d-interpolation';
import { Cafe3dScene, resolveCafe3dSpriteId, type Cafe3dSceneOptions } from './cafe-3d-scene';

type SheetLoad = (dexId: string, animations: readonly string[], opts: { shiny: boolean }) => Promise<PmdSpriteSheet>;

interface SceneHarness {
    sheetLoads: Map<string, Promise<PmdSpriteSheet>>;
    failedSheets: Map<string, Error>;
    sprites: { load: SheetLoad };
    loadSheet(dexId: string, animations: readonly string[], shiny: boolean): Promise<PmdSpriteSheet>;
    loadActorSheet(dexId: string, animations: readonly string[], shiny: boolean): Promise<PmdSpriteSheet>;
}

function harness(load: SheetLoad): SceneHarness {
    const scene = Object.create(Cafe3dScene.prototype) as SceneHarness;
    scene.sheetLoads = new Map();
    scene.failedSheets = new Map();
    scene.sprites = { load };
    return scene;
}

describe('Café 3D sprite loading', () => {
    it('resolves customer names and preserves already-resolved dex ids', () => {
        expect(resolveCafe3dSpriteId('Chespin')).toBe('0650');
        expect(resolveCafe3dSpriteId('0025')).toBe('0025');
    });

    it('fetches a failed sheet once and caches the placeholder fallback', async () => {
        const failure = new Error('404');
        const load = vi.fn<SheetLoad>(() => Promise.reject(failure));
        const scene = harness(load);
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const first = scene.loadSheet('Chespin', ['Idle'], false);
        const second = scene.loadSheet('0650', ['Idle'], false);

        await expect(first).rejects.toBe(failure);
        await expect(second).rejects.toBe(failure);
        expect(load).toHaveBeenCalledTimes(1);
        expect(errorLog).toHaveBeenCalledTimes(1);

        errorLog.mockRestore();
    });

    it('uses the shared 0000 Substitute sheet when an actor sheet fails', async () => {
        const placeholder = { dexId: '0000', variantId: 'normal', animations: new Map() } as PmdSpriteSheet;
        const loadSheet = vi
            .fn<SceneHarness['loadSheet']>(id => (id === '0650' ? Promise.reject(new Error('404')) : Promise.resolve(placeholder)));
        const scene = harness(() => Promise.resolve(placeholder));
        scene.loadSheet = loadSheet;

        await expect(scene.loadActorSheet('Chespin', ['Idle'], false)).resolves.toBe(placeholder);
        expect(loadSheet).toHaveBeenNthCalledWith(1, '0650', ['Idle'], false);
        expect(loadSheet).toHaveBeenNthCalledWith(2, '0000', ['Idle'], false);
    });
});

interface ChefHarness {
    state: KitchenState;
    options: Pick<Cafe3dSceneOptions, 'coatFor'>;
    chefs: Map<number, unknown>;
    chefMounts: Map<string, Promise<boolean>>;
    customers: Map<string, unknown>;
    customerMounts: Map<string, Promise<boolean>>;
    activeCustomerKeys: Set<string>;
    loadActorSheet(dexId: string, animations: readonly string[], shiny: boolean): Promise<PmdSpriteSheet>;
    renderActors(frame: Cafe3dFrame, nowMs: number): void;
    showChef(dexId: string): Promise<boolean>;
}

/**
 * A café with `seats` and coats by peer: the chefs' sheet requests are
 * what `renderActors` asks the loader for, so they are the coats drawn.
 */
function chefHarness(seats: readonly KitchenChefSeat[], coats: Readonly<Record<string, SpriteVariant>>) {
    const blueprint = getBlueprint(DEFAULT_BLUEPRINT_ID)!;
    const state = initKitchen({ seed: 7, blueprintId: blueprint.id, menu: blueprint.defaultMenu, chefs: seats, countdownSeconds: 0 });
    const scene = Object.create(Cafe3dScene.prototype) as ChefHarness;
    scene.state = state;
    scene.options = { coatFor: peer => coats[peer] ?? {} };
    scene.chefs = new Map();
    scene.chefMounts = new Map();
    scene.customers = new Map();
    scene.customerMounts = new Map();
    scene.activeCustomerKeys = new Set();
    const load = vi.fn<ChefHarness['loadActorSheet']>(() => new Promise<PmdSpriteSheet>(() => undefined));
    scene.loadActorSheet = load;
    const chefLoads = () => load.mock.calls
        .filter(([, animations]) => animations === HUB_NPC_ANIMATIONS)
        .map(([dexId, , shiny]) => ({ dexId, shiny }));
    return { scene, state, chefLoads };
}

describe('Café 3D chef coats', () => {
    it("draws each chef in its OWNER's coat — a shiny teammate's chef, and only that one", () => {
        const { scene, state, chefLoads } = chefHarness(
            [{ peer: 'me', species: '0252' }, { peer: 'mate', species: '0255' }],
            { me: {}, mate: { shiny: true } },
        );

        scene.renderActors({ state, prev: state, alpha: 0 }, 0);

        expect(chefLoads()).toEqual([
            { dexId: '0252', shiny: false },
            { dexId: '0255', shiny: true },
        ]);
    });

    it('reads the coat off the seat, not the slot — showChef included', () => {
        const { scene, state, chefLoads } = chefHarness(
            [{ peer: 'mate', species: '0255' }, { peer: 'me', species: '0252' }],
            { mate: { shiny: true } },
        );

        // showChef's mount is the one renderActors reuses; a slot-0 coat
        // that disagreed with the seat's would be a second, normal load.
        void scene.showChef('0255');
        scene.renderActors({ state, prev: state, alpha: 0 }, 0);

        expect(chefLoads()).toEqual([
            { dexId: '0255', shiny: true },
            { dexId: '0252', shiny: false },
        ]);
    });
});
