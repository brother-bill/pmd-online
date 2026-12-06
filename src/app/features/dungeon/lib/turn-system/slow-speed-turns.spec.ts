import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';
import type { EntityAction } from './entity-types';

/**
 * Half speed costs you TURNS (doc 30 §1.2, owner report 2026-09-22).
 *
 * `travelSpeed` 0.5 — the Slow Trap's whole effect, and String Shot's — is
 * read by the enemy filter and the ally loop, and until this spec existed by
 * nothing on the LEADER's path: the player who sprang a Slow Trap kept
 * acting every single turn, which is what "the Slow Trap does nothing" was.
 *
 * The real run loop drives this; only input, animation and rendering are
 * fake, so what it asserts is the loop's own prompting, not a helper's.
 */
function fixture(rounds: number) {
    let turns = 0;
    let belly = 100;
    const messages: string[] = [];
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
        setPhase: vi.fn(),
        addMessage: pushLog(messages),
    };
    /** Which turn numbers the loop actually asked the player for an action. */
    const prompted: number[] = [];
    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            prompted.push(turns);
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
    // Scheduling is controlled by promises, independent of wall-clock speed:
    // the skipped turn's pause is pacing, not behaviour.
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame')
        .mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs')
        .mockResolvedValue();
    return { engine, player, prompted, messages, turns: () => turns };
}

describe('half speed sits the leader out every other turn', () => {
    it('prompts on alternating turns instead of every one', async () => {
        const { engine, player, prompted } = fixture(6);
        player.stats.travelSpeed = 0.5;

        await engine.run();

        // Six rounds passed, three of them the leader's: the world moves
        // twice per step you take, which is what being slowed costs.
        expect(prompted).toEqual([0, 2, 4]);
    });

    it('says so on the turn it takes away', async () => {
        const { engine, player, messages } = fixture(4);
        player.stats.travelSpeed = 0.5;

        await engine.run();

        const slowLines = messages.filter(line => /too slowly/i.test(line));
        expect(slowLines).toHaveLength(2); // turns 1 and 3
        expect(slowLines[0]).toContain('Pikachu');
    });

    it('leaves an unslowed leader acting every turn', async () => {
        const { engine, prompted, messages } = fixture(6);

        await engine.run();

        expect(prompted).toEqual([0, 1, 2, 3, 4, 5]);
        expect(messages.filter(line => /too slowly/i.test(line))).toEqual([]);
    });

    it('gives the turn back the moment the slow is lifted', async () => {
        // A Wonder Tile / Agility / speed item puts travelSpeed back to 1,
        // and the very next turn is the leader's again — the skip is read
        // live off the stat, never latched.
        const { engine, player, prompted } = fixture(4);
        player.stats.travelSpeed = 0.5;
        const prompt = player.waitForAction;
        player.waitForAction = () => {
            const action = prompt();
            // Cured on the leader's SECOND turn (turn 2), after one skip
            if (prompted.length === 2) player.stats.travelSpeed = 1;
            return action;
        };

        await engine.run();

        expect(prompted).toEqual([0, 2, 3]);
    });
});
