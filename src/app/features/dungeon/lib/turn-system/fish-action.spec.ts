import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { mulberry32 } from '@singularity/pmd-contracts';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { DmaType } from '../dungeon-renderer/dungeon-tile-selector';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { EntityAction } from './entity-types';
import type { SecondaryTerrainKind } from './terrain-traversal';
import { TurnEngine } from './turn-engine';

/**
 * Fish (doc 27 §2.3): one turn at the water's edge, driven through the REAL
 * run loop and the REAL run store, as the Place spec is. The cast itself is
 * the scene's `onFish`; what is pinned here is what it costs.
 */

const NO_WATER = 'dungeon.log.fish.no-water';

interface FixtureOptions {
    actions: EntityAction[];
    /** Is there a secondary tile right of the leader? */
    secondaryBeside?: boolean;
    terrain?: SecondaryTerrainKind;
    onFish?: () => Promise<'spent' | 'refused'>;
}

function fixture({ actions, secondaryBeside = true, terrain = 'water', onFish }: FixtureOptions) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();

    let draws = 0;
    const stream = mulberry32(7);
    setGameplayRng(() => {
        draws++;
        return stream();
    });

    /** The world as each of the leader's prompts opened, the closing one included. */
    const prompts: { draws: number; turn: number; enemyTurns: number }[] = [];
    const enemyTurn = vi.fn((): Promise<EntityAction> => Promise.resolve({ type: 'wait' }));
    const body = {
        direction: 'down' as const,
        moves: ['Scratch'],
        isAlly: false,
        heldItem: null as string | null,
        setConfusionRedirect: vi.fn(),
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const player = {
        ...body,
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 3, y: 4 },
        stats: createEntityStats('Charmander', 10),
        isPlayer: true,
        statuses: [] as { type: string; turnsLeft: number }[],
        waitForAction: (): Promise<EntityAction> => {
            prompts.push({ draws, turn: store.turnNumber(), enemyTurns: enemyTurn.mock.calls.length });
            const next = actions.shift();
            if (next) return Promise.resolve(next);
            engine.stop();
            return Promise.resolve({ type: 'wait' });
        },
    };
    const enemy = {
        ...body,
        id: 'enemy-1',
        speciesName: 'Pidgey',
        pokemonId: '0016',
        position: { x: 9, y: 9 },
        stats: createEntityStats('Pidgey', 5),
        isPlayer: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        waitForAction: enemyTurn,
    };
    const engine: TurnEngine = new TurnEngine(
        store,
        new EntityGrid(),
        {
            getTileAt: (x: number, y: number) => ({
                type: secondaryBeside && x === 4 && y === 4 ? DmaType.SECONDARY : DmaType.FLOOR,
                roomIndex: 0,
            }),
        } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            getTileStateAt: () => undefined,
        } as never,
    );
    engine.setSecondaryTerrain(terrain);
    engine.setEnemies([enemy as never]);
    engine.onFish = onFish;
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    const committed: string[] = [];
    engine.onPlayerActionCommitted = action => void committed.push(action.type);
    const logged = (key: string) => store.messages().filter(m => m.key === key).length;
    return { engine, prompts, committed, logged };
}

const FISH: EntityAction = { type: 'fish' };

describe('fishing in a dungeon: what a cast costs (doc 27 §2.3)', () => {
    it.each([
        ['with no water beside the leader', { secondaryBeside: false }],
        ['beside lava', { terrain: 'lava' }],
        ['beside a chasm', { terrain: 'chasm' }],
    ] as const)('is refused for free %s, and never reaches the hook', async (_where, floor) => {
        const onFish = vi.fn(() => Promise.resolve('spent' as const));
        const { engine, prompts, committed, logged } = fixture({ actions: [FISH], ...floor, onFish });

        expect(engine.fishWaterBeside()).toBe(false);
        await engine.run();

        expect(onFish).not.toHaveBeenCalled();
        expect(logged(NO_WATER)).toBe(1);
        expect(committed).toEqual([]);
        // Asked again with the world as it was: no turn, no foe, no draw.
        expect(prompts).toHaveLength(2);
        expect(prompts[1]).toEqual(prompts[0]);
    });

    it('spends one turn on a cast the hook took: it commits, and the enemies act once', async () => {
        const onFish = vi.fn(() => Promise.resolve('spent' as const));
        const { engine, prompts, committed, logged } = fixture({ actions: [FISH], onFish });

        expect(engine.fishWaterBeside()).toBe(true);
        await engine.run();

        expect(onFish).toHaveBeenCalledTimes(1);
        expect(logged(NO_WATER)).toBe(0);
        expect(committed).toEqual(['fish']);
        expect(prompts).toHaveLength(2);
        expect(prompts[1].turn).toBe(prompts[0].turn + 1);
        expect(prompts[1].enemyTurns).toBe(prompts[0].enemyTurns + 1);
    });

    it('draws exactly what a wait draws: the engine adds nothing for the cast', async () => {
        const cast = fixture({ actions: [FISH, FISH], onFish: () => Promise.resolve('spent') });
        await cast.engine.run();
        const waited = fixture({ actions: [{ type: 'wait' }, { type: 'wait' }] });
        await waited.engine.run();

        expect(cast.prompts).toEqual(waited.prompts);
    });

    it('prompts again for free when the hook refuses, and the hook alone says why', async () => {
        const { engine, prompts, committed, logged } = fixture({
            actions: [FISH, { type: 'wait' }],
            onFish: () => Promise.resolve('refused'),
        });

        await engine.run();

        expect(logged(NO_WATER)).toBe(0);
        // The refused cast was never committed; the wait after it was.
        expect(committed).toEqual(['wait']);
        expect(prompts).toHaveLength(3);
        expect(prompts[1]).toEqual(prompts[0]);
        expect(prompts[2].enemyTurns).toBe(prompts[1].enemyTurns + 1);
    });

    it('is refused for free with no hook installed', async () => {
        const { engine, prompts, committed } = fixture({ actions: [FISH] });

        await engine.run();

        expect(committed).toEqual([]);
        expect(prompts).toHaveLength(2);
        expect(prompts[1]).toEqual(prompts[0]);
    });
});
