import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Well rested in the engine (doc 58 §4.2, item 5): the floor-entry belly
 * ceiling is `round(100 × IQ multiplier) + bonus`, and only a fresh run's
 * first floor fills the belly up to it. Which runs carry a bonus at all is
 * `DungeonRunService`'s (`well-rested.spec.ts`).
 *
 * The engine runs for real up to its loop; the floor is already over
 * (`dungeonActive` false), so this is exactly floor entry and nothing else.
 */
function enterFloor(belly: number, configure: (engine: TurnEngine) => void) {
    let maxBelly = 100;
    const store = {
        dungeonActive: () => false,
        turnNumber: () => 0,
        belly: () => belly,
        maxBelly: () => maxBelly,
        setMaxBelly: vi.fn((max: number) => {
            maxBelly = max;
            belly = Math.min(belly, max);
        }),
        restoreBelly: vi.fn((amount: number) => {
            belly = Math.min(maxBelly, belly + amount);
        }),
        inventory: () => [],
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        addMessage: vi.fn(),
    };
    const player = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: 1, y: 1 }, direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10), moves: ['Tackle'],
        isPlayer: true, isAlly: false, statuses: [],
        setConfusionRedirect: vi.fn(),
        lockInput: vi.fn(), // the engine halts after the loop
    };
    const engine = new TurnEngine(
        store as never, new EntityGrid(), { getTileAt: () => null } as never,
        player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    configure(engine);
    return {
        store,
        run: async () => {
            await engine.run();
            return { belly: store.belly(), maxBelly: store.maxBelly() };
        },
    };
}

describe('Well rested at floor entry (doc 58 §4.2, item 5)', () => {
    it('not rested: the ceiling is the plain 100 and the belly is untouched (the goldens)', async () => {
        const floor = enterFloor(100, () => {});
        expect(await floor.run()).toEqual({ belly: 100, maxBelly: 100 });
        expect(floor.store.setMaxBelly).toHaveBeenCalledWith(100);
        expect(floor.store.restoreBelly).not.toHaveBeenCalled();
    });

    it('a fresh rested run starts full at the raised max', async () => {
        const floor = enterFloor(100, engine => engine.setRestedBellyBonus(20, true));
        expect(await floor.run()).toEqual({ belly: 120, maxBelly: 120 });
    });

    it('a resume keeps its saved belly under the raised max', async () => {
        const floor = enterFloor(64, engine => engine.setRestedBellyBonus(20));
        expect(await floor.run()).toEqual({ belly: 64, maxBelly: 120 });
        expect(floor.store.restoreBelly).not.toHaveBeenCalled();
    });

    it('a later floor keeps the bigger ceiling without refilling', async () => {
        const floor = enterFloor(110, engine => engine.setRestedBellyBonus(20, false));
        expect(await floor.run()).toEqual({ belly: 110, maxBelly: 120 });
    });

    it('a fill with no bonus does nothing — only a rested run starts above 100', async () => {
        const floor = enterFloor(100, engine => engine.setRestedBellyBonus(0, true));
        expect(await floor.run()).toEqual({ belly: 100, maxBelly: 100 });
        expect(floor.store.restoreBelly).not.toHaveBeenCalled();
    });
});

describe('A café meal at floor entry (doc 75 §4.3)', () => {
    it('raises the ceiling by the dish’s bonus, and a fresh run starts full at it', async () => {
        const floor = enterFloor(100, engine => {
            engine.setRestedBellyBonus(0, true);
            engine.setCafeMeal({ bellyBonus: 15, buff: 'hearty' });
        });
        expect(await floor.run()).toEqual({ belly: 115, maxBelly: 115 });
    });

    it('stacks with Well rested, since sleep is not food', async () => {
        const floor = enterFloor(100, engine => {
            engine.setRestedBellyBonus(20, true);
            engine.setCafeMeal({ bellyBonus: 10, buff: 'bright' });
        });
        expect(await floor.run()).toEqual({ belly: 130, maxBelly: 130 });
    });

    it('keeps the bigger ceiling once its buff is spent, without refilling a later floor', async () => {
        const floor = enterFloor(90, engine => engine.setCafeMeal({ bellyBonus: 10, buff: null }));
        expect(await floor.run()).toEqual({ belly: 90, maxBelly: 110 });
        expect(floor.store.restoreBelly).not.toHaveBeenCalled();
    });

    it('no meal is the plain 100 (the goldens)', async () => {
        const floor = enterFloor(100, engine => engine.setCafeMeal(null));
        expect(await floor.run()).toEqual({ belly: 100, maxBelly: 100 });
    });
});

describe('A rescued run at floor entry (player reports, 2026-12-03)', () => {
    it('a run another team rescued resumes full at the plain max, from a starving snapshot', async () => {
        const floor = enterFloor(0, engine => {
            engine.setRestedBellyBonus(0);
            engine.fillBellyOnFloorEntry();
        });
        expect(await floor.run()).toEqual({ belly: 100, maxBelly: 100 });
    });

    it('…and full at a raised max, Well rested and a café meal included', async () => {
        const floor = enterFloor(0, engine => {
            engine.setRestedBellyBonus(20);
            engine.setCafeMeal({ bellyBonus: 10, buff: null });
            engine.fillBellyOnFloorEntry();
        });
        expect(await floor.run()).toEqual({ belly: 130, maxBelly: 130 });
    });
});

describe('the apples\' max-belly raise at floor entry (owner 2026-12-06)', () => {
    it('a later floor keeps the run\'s raise on top of the plain 100, without refilling', async () => {
        const floor = enterFloor(90, engine => engine.setMaxBellyRaise(15));
        expect(await floor.run()).toEqual({ belly: 90, maxBelly: 115 });
        expect(floor.store.restoreBelly).not.toHaveBeenCalled();
    });

    it('a resume keeps a saved belly above 100 under the raised max', async () => {
        const floor = enterFloor(112, engine => engine.setMaxBellyRaise(15));
        expect(await floor.run()).toEqual({ belly: 112, maxBelly: 115 });
    });

    it('stacks on Well rested and a café meal, and stops at BALANCE.maxBellyCeiling', async () => {
        const stacked = enterFloor(100, engine => {
            engine.setRestedBellyBonus(20);
            engine.setCafeMeal({ bellyBonus: 10, buff: null });
            engine.setMaxBellyRaise(15);
        });
        expect(await stacked.run()).toEqual({ belly: 100, maxBelly: 145 });

        const capped = enterFloor(100, engine => {
            engine.setRestedBellyBonus(20);
            engine.setMaxBellyRaise(150);
        });
        expect(await capped.run()).toEqual({ belly: 100, maxBelly: BALANCE.maxBellyCeiling });
    });

    it('no raise is the plain 100 (the goldens)', async () => {
        const floor = enterFloor(100, engine => engine.setMaxBellyRaise(0));
        expect(await floor.run()).toEqual({ belly: 100, maxBelly: 100 });
    });
});
