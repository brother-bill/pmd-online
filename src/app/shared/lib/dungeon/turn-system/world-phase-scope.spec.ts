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
import type { WorldPhaseScope } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';

/**
 * The world phase is two clocks (doc 10 §3, 2026-07-27).
 *
 * `personal` — this body's upkeep (belly, its DoT, its regen), driven by what
 * THIS player does. `shared` — the floor's clock (enemy ticks, weather,
 * reinforcements), which must stay round-locked so every client agrees.
 *
 * The bug this guards: in a party EVERY client ran full upkeep on every
 * completed round, and rounds are gated only on the ENGAGED peers. A player
 * standing still in an empty corridor therefore starved at the cadence of a
 * teammate's fight across the floor, with no action of their own involved.
 */

function makeEngine(opts: { belly?: number; hp?: number } = {}) {
    const depleteBelly = vi.fn();
    const tickWeather = vi.fn(() => null);
    let belly = opts.belly ?? 100;
    const store = {
        belly: () => belly,
        depleteBelly: (n: number) => {
            belly -= n;
            depleteBelly(n);
        },
        tickWeather,
        turnNumber: () => 1,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerStats = createEntityStats('Pikachu', 10);
    playerStats.hp = opts.hp ?? 30;
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: playerStats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    const internals = engine as never as {
        processWorldPhase(scope?: WorldPhaseScope): Promise<void>;
        worldScopeForRoundTick(): WorldPhaseScope;
    };
    return { engine, playerAdapter, store, depleteBelly, tickWeather, internals };
}

describe('world-phase scope — the two clocks', () => {
    it('personal upkeep ages the body: belly drains on its own cadence', async () => {
        const { depleteBelly, internals } = makeEngine();
        // Belly ticks once every few turns (Energy Saver widens it) — run
        // enough personal ticks that at least one interval must have elapsed
        for (let i = 0; i < 8; i++) await internals.processWorldPhase('personal');
        expect(depleteBelly).toHaveBeenCalled();
    });

    it('the SHARED clock never touches belly — this is the reported bug', async () => {
        const { depleteBelly, internals } = makeEngine();
        // A teammate fighting across the floor advances rounds; a free-roaming
        // player gets the shared half only, and must not starve for it
        for (let i = 0; i < 30; i++) await internals.processWorldPhase('shared');
        expect(depleteBelly).not.toHaveBeenCalled();
    });

    it('the SHARED clock never applies starvation damage', async () => {
        const { playerAdapter, internals } = makeEngine({ belly: 0, hp: 20 });
        for (let i = 0; i < 15; i++) await internals.processWorldPhase('shared');
        // Standing still at 0 belly while a teammate fights used to bleed
        // 1 HP per round with no way to intervene
        expect(playerAdapter.stats.hp).toBe(20);
    });

    it('personal upkeep DOES apply starvation damage, once per own action', async () => {
        const { playerAdapter, internals } = makeEngine({ belly: 0, hp: 20 });
        await internals.processWorldPhase('personal');
        await internals.processWorldPhase('personal');
        expect(playerAdapter.stats.hp).toBe(18);
    });

    it("personal upkeep never runs the floor's clock", async () => {
        const { tickWeather, internals } = makeEngine();
        for (let i = 0; i < 5; i++) await internals.processWorldPhase('personal');
        expect(tickWeather).not.toHaveBeenCalled();
    });

    it("the shared half DOES run the floor's clock", async () => {
        const { tickWeather, internals } = makeEngine();
        await internals.processWorldPhase('shared');
        expect(tickWeather).toHaveBeenCalledTimes(1);
    });

    it("'all' runs both — solo behaviour is unchanged", async () => {
        const { depleteBelly, tickWeather, internals } = makeEngine({ belly: 0, hp: 20 });
        for (let i = 0; i < 8; i++) await internals.processWorldPhase('all');
        expect(depleteBelly).toHaveBeenCalled();
        expect(tickWeather).toHaveBeenCalledTimes(8);
    });
});

describe('which clock the round tick brings us', () => {
    it('solo gets the whole world phase', () => {
        const { internals } = makeEngine();
        expect(internals.worldScopeForRoundTick()).toBe('all');
    });

    it('an ENGAGED player rides the shared round for everything', () => {
        const { engine, internals } = makeEngine();
        engine.mpRoundMode = () => true;
        engine.mpSelfEngaged = () => true;
        expect(internals.worldScopeForRoundTick()).toBe('all');
    });

    it('a FREE-ROAMING player takes only the floor clock from the round', () => {
        const { engine, internals } = makeEngine();
        engine.mpRoundMode = () => true;
        engine.mpSelfEngaged = () => false;
        // Their own upkeep already ran on their own steps — taking it here
        // too would age them twice
        expect(internals.worldScopeForRoundTick()).toBe('shared');
    });

    it('a party peer with no engagement hook is treated as engaged (safe default)', () => {
        const { engine, internals } = makeEngine();
        engine.mpRoundMode = () => true;
        expect(internals.worldScopeForRoundTick()).toBe('all');
    });
});
