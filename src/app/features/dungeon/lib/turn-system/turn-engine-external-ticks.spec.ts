import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { EntityAction } from './entity-types';

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

/** Real run loop + real world upkeep; only input/animation and rendering are fake. */
function fixture(rounds: number, first: EntityAction = { type: 'wait' }) {
    const animation = deferred<void>();
    const busy = deferred<void>();
    let prompt: ReturnType<typeof deferred<EntityAction>> | undefined;
    let turns = 0;
    let belly = 100;
    const store = {
        dungeonActive: () => turns < rounds,
        turnNumber: () => turns,
        advanceTurn: () => { turns++; },
        belly: () => belly,
        depleteBelly: (n: number) => { belly -= n; },
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        addMessage: vi.fn(),
    };
    let firstAction = true;
    const player = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: 1, y: 1 }, direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10), moves: ['Tackle'],
        isPlayer: true, isAlly: false, statuses: [],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            if (firstAction) {
                firstAction = false;
                return Promise.resolve<EntityAction>(first);
            }
            prompt = deferred<EntityAction>();
            return prompt.promise;
        },
        executeAction: (action: EntityAction) => {
            if (action.synthetic) return Promise.resolve();
            busy.resolve();
            return animation.promise;
        },
        tickIdleWait: () => {
            if (!prompt) return false;
            prompt.resolve({ type: 'wait', synthetic: true });
            prompt = undefined;
            return true;
        },
        lockInput: () => {
            prompt?.resolve({ type: 'wait', synthetic: true });
            prompt = undefined;
        },
    };
    const engine = new TurnEngine(
        store as never, new EntityGrid(), { getTileAt: () => null } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            // The minimap POI sync reads all three every step (doc 30 §1.2).
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
        } as never,
    );
    engine.mpRoundMode = () => true;
    engine.mpSelfEngaged = () => true;
    engine.puppetEnemyPhase = () => true;
    // Scheduling is controlled by promises, independent of wall-clock speed.
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame')
        .mockResolvedValue();
    // Personal upkeep counted at its door: belly drains a tenth of a point a
    // turn (BALANCE.bellyDrainPerTurnThousandths), too little to count passes by.
    const personalUpkeep = vi.spyOn(
        engine as unknown as { processPersonalWorldPhase(): Promise<boolean> },
        'processPersonalWorldPhase',
    );
    return { engine, store, player, personalUpkeep, busy: busy.promise, release: () => animation.resolve() };
}

describe('completed multiplayer rounds', () => {
    it('keeps replaying party rounds after stepping onto stairs instead of halting the engine', async () => {
        const { engine, store, personalUpkeep, release } = fixture(2, {
            type: 'move', direction: 'right', targetPosition: { x: 2, y: 1 },
        });
        release(); // the step's animation is not the subject here
        const reached = deferred<void>();
        let waiting = false;
        engine.mpFloorDone = () => waiting;
        const internals = engine as unknown as {
            tileHandler: {
                checkTile(): { type: string; stairs?: { kind: string; at: { x: number; y: number } } };
                leaveByStairs(): void;
            };
        };
        vi.spyOn(internals.tileHandler, 'checkTile').mockImplementation(() => {
            reached.resolve();
            return { type: 'none', stairs: { kind: 'plain', at: { x: 2, y: 1 } } };
        });
        // No `onConfirmStairs` wired: the step leaves at once (#5511).
        vi.spyOn(internals.tileHandler, 'leaveByStairs').mockImplementation(() => {
            waiting = true; // the synchronous FLOOR_ADVANCED listener parks us
        });
        const run = engine.run();
        await reached.promise;
        await Promise.all([engine.requestExternalTick(1, false), engine.requestExternalTick(2, false)]);
        await run;
        expect(store.turnNumber()).toBe(2);
        expect(store.tickWeather).toHaveBeenCalledTimes(2);
        expect(personalUpkeep).not.toHaveBeenCalled(); // stairs spectators spend no personal upkeep
        expect(store.belly()).toBe(100);
        expect(engine.getPacingReport().stalls).toBe(0);
    });

    it('processes all five notifications received while an action animation is busy', async () => {
        const { engine, store, personalUpkeep, busy, release } = fixture(5);
        const run = engine.run();
        await busy;
        const ticks = [1, 2, 3, 4, 5].map(round => engine.requestExternalTick(round, true));
        expect(store.turnNumber()).toBe(0);
        release();
        await Promise.all(ticks);
        await run;
        expect(store.turnNumber()).toBe(5);
        expect(store.tickWeather).toHaveBeenCalledTimes(5);
        expect(personalUpkeep).toHaveBeenCalledTimes(5); // five real personal upkeep passes
    });

    it('keeps each queued round’s engagement instead of reading the latest state', async () => {
        const { engine, store, personalUpkeep, busy, release } = fixture(6);
        const run = engine.run();
        await busy;
        const ticks = [true, false, true, false, true, false]
            .map((engaged, i) => engine.requestExternalTick(i + 1, engaged));
        release();
        await Promise.all(ticks);
        await run;
        expect(store.tickWeather).toHaveBeenCalledTimes(6);
        expect(personalUpkeep).toHaveBeenCalledTimes(3); // three engaged rounds, not six
    });

    it('deduplicates a round while queued and after processing', async () => {
        const { engine, store, busy, release } = fixture(2);
        const run = engine.run();
        await busy;
        const one = engine.requestExternalTick(1);
        expect(engine.requestExternalTick(1)).toBe(one);
        const two = engine.requestExternalTick(2);
        release();
        await one;
        await engine.requestExternalTick(1);
        await two;
        await run;
        expect(store.turnNumber()).toBe(2);
    });

    it('retains notifications that arrive before the floor engine starts', async () => {
        const { engine, store, player } = fixture(5);
        player.stats.travelSpeed = 2; // no extra input prompt may block catch-up
        const ticks = [1, 2, 3, 4, 5].map(round => engine.requestExternalTick(round));
        await engine.run();
        await Promise.all(ticks);
        expect(store.turnNumber()).toBe(5);
    });

    it('takes the next round after an adopted floor’s, ahead of its own (owner report 2026-09-30)', async () => {
        const { engine, store, player, release } = fixture(3);
        release(); // an animation left pending would sit out the 2s stall bound
        player.stats.travelSpeed = 2; // no extra input prompt may block catch-up
        const run = engine.run();
        await engine.requestExternalTick(1);
        // The floor was adopted whole at round 6: rounds 2..6 had no tick here
        engine.rebaseExternalRound(6);
        await engine.requestExternalTick(7);
        await engine.requestExternalTick(8);
        await run;
        expect(store.turnNumber()).toBe(3);
        expect(engine.getPacingReport().stalls).toBe(0);
    });

    it('runs every round again after adopting a floor BEHIND its own', async () => {
        const { engine, store, player, release } = fixture(3);
        release(); // an animation left pending would sit out the 2s stall bound
        player.stats.travelSpeed = 2;
        const run = engine.run();
        await engine.requestExternalTick(1);
        await engine.requestExternalTick(2);
        // Handed over to a host at round 0: its round 1 is a new round here
        engine.rebaseExternalRound(0);
        await engine.requestExternalTick(1);
        await run;
        expect(store.turnNumber()).toBe(3);
        expect(engine.getPacingReport().stalls).toBe(0);
    });

    it('suspends rounds loudly on a missing round, without inventing historical state', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const { engine, store, player } = fixture(2);
            player.stats.travelSpeed = 2; // no extra input prompt may block catch-up
            await expect(engine.requestExternalTick(2)).rejects.toThrow('expected 1, received 2');
            expect(error).toHaveBeenCalledWith('[TurnEngine] Multiplayer desync:', expect.any(String));
            const run = engine.run();
            // Out of step, not dead (owner playtest 2026-10-06): a halted
            // engine locked input for good. Nothing more is taken, and no
            // world tick runs for the round that never came.
            expect(engine.isHalted()).toBe(false);
            expect(engine.roundDiagnostics().roundGap).toContain('expected 1, received 2');
            await expect(engine.requestExternalTick(1)).rejects.toThrow('out of round step');
            expect(store.turnNumber()).toBe(0);
            // The floor resyncs and puts the engine back in step.
            engine.rebaseExternalRound(4);
            expect(engine.roundDiagnostics()).toMatchObject({ roundGap: null, lastProcessedRound: 4 });
            await engine.requestExternalTick(5);
            await engine.requestExternalTick(6);
            await run;
            expect(store.turnNumber()).toBe(2);
        } finally {
            error.mockRestore();
        }
    });
});
