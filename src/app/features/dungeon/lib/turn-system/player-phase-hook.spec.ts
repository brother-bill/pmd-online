import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';
import type { EntityAction } from './entity-types';

/**
 * `onPlayerPhase` (e2e tutorial-skip.spec.ts:376). Whatever takes input
 * away for a player phase claims it in this hook, so it has to run after
 * `phase` reads 'player' and before the prompt opens, for every prompt the
 * loop opens. The real run loop drives this; only input, animation and
 * rendering are fake.
 */
function fixture(rounds: number) {
    let turns = 0;
    let phase = 'idle';
    let belly = 100;
    const events: string[] = [];
    const store = {
        dungeonActive: () => turns < rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        belly: () => belly,
        depleteBelly: (n: number) => {
            belly -= n;
        },
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: (next: string) => {
            phase = next;
        },
        addMessage: pushLog([]),
    };
    const player = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Charmander', 5),
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        waitForAction: (_engine: unknown, movementOnly = false) => {
            events.push(`prompt:${turns}${movementOnly ? ':speed' : ''}`);
            return Promise.resolve<EntityAction>({ type: 'wait' });
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
        } as never,
    );
    engine.onPlayerPhase = () => events.push(`phase:${turns}:${phase}`);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame')
        .mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs')
        .mockResolvedValue();
    return { engine, player, events };
}

describe('TurnEngine.onPlayerPhase', () => {
    it('fires once a turn, in the player phase, before that turn prompts', async () => {
        const { engine, events } = fixture(3);

        await engine.run();

        expect(events).toEqual([
            'phase:0:player', 'prompt:0',
            'phase:1:player', 'prompt:1',
            'phase:2:player', 'prompt:2',
        ]);
    });

    it('fires before a speed sub-round prompt as well', async () => {
        const { engine, player, events } = fixture(1);
        player.stats.travelSpeed = 2;

        await engine.run();

        // Two full prompts in turn 0 (#5790): the sub-round's, then the
        // normal round's, each behind its own player phase.
        expect(events).toEqual([
            'phase:0:player', 'prompt:0',
            'phase:0:player', 'prompt:0',
        ]);
    });
});
