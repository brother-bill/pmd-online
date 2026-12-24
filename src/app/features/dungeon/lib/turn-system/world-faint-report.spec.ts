import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine, UNCREDITED_DEFEAT } from './turn-engine';
import type { WorldPhaseScope } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityStatus } from './entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { AppEvents, EventBus } from '../../../../shared/events';

/**
 * An enemy no blow felled, on ONE engine (solo, or the floor host's own):
 * a status's bleed, Perish Song's zero, the weather's chip, an Aftermath
 * blast's splash. Each now raises `ENTITY_DEFEATED`, which is what a party
 * turns into the ordered `enemyDefeated` (`coop-world-faint.spec.ts` drives
 * that on two clients). These pin the rest of what such a faint does, which
 * the report did NOT change:
 *  - nobody is paid: no EXP, no recruit roll, no Collector drop, because no
 *    `defeatEntity` runs and `defeatedBy` names no body of the team's;
 *  - the annihilation check still runs, so a boss floor emptied this way
 *    still clears.
 */

interface Harness {
    engine: TurnEngine;
    player: DungeonEntity;
    store: { addMessage: ReturnType<typeof vi.fn>; setEndReason: ReturnType<typeof vi.fn> };
    world(scope?: WorldPhaseScope): Promise<void>;
}

function makeEngine(opts: { weather?: string | null; turnNumber?: number } = {}): Harness {
    const weather = opts.weather ?? null;
    const store = {
        belly: () => 100,
        depleteBelly: vi.fn(),
        tickWeather: vi.fn(() => weather),
        floorNumber: () => 1,
        turnNumber: () => opts.turnNumber ?? 1,
        currentWeather: () => weather,
        inventory: () => [],
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        dungeonActive: () => true,
    };
    const player = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: 1, y: 1 }, direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10), moves: ['Tackle'],
        isPlayer: true, isAlly: false, statuses: [] as EntityStatus[],
        lockInput: vi.fn(),
    } as unknown as DungeonEntity;
    const engine = new TurnEngine(
        store as never, new EntityGrid(), { getTileAt: () => null } as never, player as never, {} as never,
    );
    // The loop is not running here; the annihilation check asks for a live one.
    (engine as unknown as { running: boolean }).running = true;
    const internals = engine as unknown as { processWorldPhase(scope?: WorldPhaseScope): Promise<void> };
    return { engine, player, store, world: scope => internals.processWorldPhase(scope ?? 'all') };
}

function body(id: string, at: { x: number; y: number }, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id, speciesName: 'Rattata', pokemonId: '0019',
        position: { ...at }, direction: 'down',
        stats: createEntityStats('Rattata', 5), moves: ['Tackle'],
        isPlayer: false, isAlly: false, statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        updateStatusIndicator: vi.fn(),
        destroy: vi.fn(),
        ...flags,
    } as unknown as DungeonEntity;
}

function place(h: Harness, ...bodies: DungeonEntity[]): void {
    const grid = (h.engine as unknown as { entityGrid: EntityGrid }).entityGrid;
    for (const b of bodies) grid.add(b);
    h.engine.setEnemies(bodies.filter(b => !b.isAlly));
}

function listen(): { entityId: string; defeatedBy: string }[] {
    const seen: { entityId: string; defeatedBy: string }[] = [];
    const on = (data: { entityId: string; defeatedBy: string }) => seen.push({ ...data });
    EventBus.on(AppEvents.ENTITY_DEFEATED, on);
    cleanups.push(() => EventBus.off(AppEvents.ENTITY_DEFEATED, on));
    return seen;
}

const cleanups: (() => void)[] = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
});

const logKeys = (h: Harness) =>
    h.store.addMessage.mock.calls.map(([line]) => (typeof line === 'string' ? line : (line as { key: string }).key));

describe("an enemy felled by the floor's clock", () => {
    it.each([
        ["Perish Song's zero", { type: 'perishSong', turnsLeft: 1 } as EntityStatus, undefined],
        ['poison', { type: 'poison', turnsLeft: 0 } as EntityStatus, 1],
        ['bad poison', { type: 'badPoison', turnsLeft: 0 } as EntityStatus, 1],
    ])('%s: one defeat report, nobody paid, off the board', async (_name, status, hp) => {
        const h = makeEngine();
        const enemy = body('enemy-0', { x: 5, y: 5 }, { statuses: [status] });
        if (hp !== undefined) enemy.stats.hp = hp;
        place(h, enemy);
        const seen = listen();
        const xpBefore = h.player.stats.xp;

        await h.world();

        expect(seen).toEqual([{ entityId: 'enemy-0', defeatedBy: UNCREDITED_DEFEAT.status }]);
        expect(h.engine.findEnemyBody('enemy-0')).toBeUndefined();
        expect(enemy.destroy).toHaveBeenCalledOnce();
        expect(h.player.stats.xp).toBe(xpBefore);
        expect(logKeys(h)).toContain('dungeon.log.combat.fainted');
        expect(logKeys(h).some(key => key.startsWith('dungeon.log.exp.'))).toBe(false);
    });

    it("the weather's chip: reported as the weather's, nobody paid", async () => {
        const h = makeEngine({ weather: 'sandstorm', turnNumber: BALANCE.damagingWeatherTickEvery });
        const enemy = body('enemy-0', { x: 5, y: 5 });
        enemy.stats.hp = BALANCE.damagingWeatherDamage;
        place(h, enemy);
        const seen = listen();
        const xpBefore = h.player.stats.xp;

        await h.world();

        expect(seen).toEqual([{ entityId: 'enemy-0', defeatedBy: UNCREDITED_DEFEAT.weather }]);
        expect(h.engine.findEnemyBody('enemy-0')).toBeUndefined();
        expect(h.player.stats.xp).toBe(xpBefore);
        expect(logKeys(h)).toContain('dungeon.log.weather.fainted');
    });

    it('the last enemy so felled still clears an annihilation floor', async () => {
        const h = makeEngine();
        h.engine.setAnnihilationVictory(true);
        place(h, body('enemy-0', { x: 5, y: 5 }, { statuses: [{ type: 'perishSong', turnsLeft: 1 }] }));

        await h.world();

        expect(h.store.setEndReason).toHaveBeenCalledWith('clear');
    });

    it('a survivor is not reported', async () => {
        const h = makeEngine();
        place(h, body('enemy-0', { x: 5, y: 5 }, { statuses: [{ type: 'perishSong', turnsLeft: 3 }] }));
        const seen = listen();
        await h.world();
        expect(seen).toEqual([]);
        expect(h.engine.findEnemyBody('enemy-0')).toBeDefined();
    });
});

describe("an Aftermath blast's splash", () => {
    it('reports the enemy it fells (nobody credited), not the ally or the survivor', async () => {
        const h = makeEngine();
        const holder = body('enemy-0', { x: 5, y: 5 });
        holder.stats.ability = 'Aftermath';
        const felled = body('enemy-1', { x: 6, y: 5 });
        felled.stats.hp = 1;
        const survivor = body('enemy-2', { x: 4, y: 5 });
        survivor.stats.hp = survivor.stats.maxHp;
        const ally = body('ally-1', { x: 5, y: 6 }, { isAlly: true });
        ally.stats.hp = 1;
        place(h, holder, felled, survivor, ally);
        const seen = listen();

        expect(h.engine.applyAftermath(holder)).toBeGreaterThan(0);

        expect(felled.stats.hp).toBe(0);
        expect(ally.stats.hp).toBe(0);
        expect(survivor.stats.hp).toBeGreaterThan(0);
        expect(seen).toEqual([{ entityId: 'enemy-1', defeatedBy: UNCREDITED_DEFEAT.aftermath }]);
    });
});
