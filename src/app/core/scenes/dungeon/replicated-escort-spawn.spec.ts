import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../../../shared/lib/dungeon/turn-system/entity-grid';

describe('replicated escort spawn lifecycle', () => {
    it('does not materialize a stale escort after the floor grid changes during asset loading', async () => {
        let resolveSpriteLoad!: (manager: unknown) => void;
        const spriteLoad = new Promise<unknown>(resolve => {
            resolveSpriteLoad = resolve;
        });
        const loadPokemon = vi.fn(() => spriteLoad);
        const sprite = () => ({
            scene: {},
            anims: { isPlaying: false },
            setDepth() { return this; },
        });
        const firstGrid = new EntityGrid();
        const firstEngine = {};
        const live = {
            escortId: 'escort-daily-escort',
            missionId: 'daily-escort',
            species: 'Bidoof',
            level: 5,
            pos: { x: 3, y: 4 },
            dir: 'down',
            hp: 10,
            maxHp: 10,
            defeated: false,
        };
        let floor = 1;
        let sharedEscorts: Record<string, typeof live> = { [live.escortId]: live };
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: firstGrid,
            turnEngine: firstEngine,
            dungeonTurnStore: { floorNumber: () => floor },
            floorSync: { escortStates: () => sharedEscorts },
            pokemonLoader: { loadPokemon },
            add: { sprite },
            anims: { get: () => undefined, exists: () => false },
            textures: { exists: () => false },
            escortsLoading: new WeakMap(),
        }) as DungeonScene;
        const spawn = (DungeonScene.prototype as unknown as Record<
            string,
            (state: typeof live) => Promise<void>
        >)['spawnReplicatedEscort'];

        const pending = spawn.call(scene, live);
        await vi.waitFor(() => expect(loadPokemon).toHaveBeenCalledOnce());

        // The old floor's async load finishes after the new floor is built,
        // where the defeated/non-carried escort no longer has shared state.
        const nextGrid = new EntityGrid();
        floor = 2;
        sharedEscorts = {};
        Object.assign(scene, { entityGrid: nextGrid, turnEngine: {} });
        resolveSpriteLoad({
            getAnimationNames: () => [],
            hasAnimationInManifest: () => false,
            getSpeciesLabel: () => 'Bidoof',
            getRequestedAnimationNames: () => [],
            getAnimationKey: () => 'idle',
            getShadowAnimationKey: () => 'idle-shadow',
            _getAnimAtlasKey: () => 'atlas',
            loadAnimations: vi.fn(),
        });
        await pending;

        expect(firstGrid.getAllAllies()).toHaveLength(0);
        expect(nextGrid.getAllAllies()).toHaveLength(0);
    });
});
