import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Slush Rush and Ice Body read Hail, and work for every member of the team
 * (owner 2026-12-19, #6988: player 969's Slush Rush "doesn't seem to be
 * working", because its repeat was the leader's alone). Hail stays the
 * weather they read, as in Explorers of Sky, which has no Snow.
 *
 * Slush Rush shares its rule with Chlorophyll, Swift Swim and Sand Rush
 * (`weatherDoubleStrike`): a partner's damaging attack in the ability's
 * weather strikes once more, as the same use, for one PP. These drive a
 * partner's real turn (`processEntity` → `performLinkedEntityAttack`), as
 * `ally-weather-move.spec.ts` does, and count its swings. The leader's side
 * is `extra-swing.spec.ts`.
 *
 * Ice Body's four-times regen already ran over the whole party
 * (`applyNaturalRegen`); the last block pins that for a partner.
 */

function body(
    id: string,
    at: { x: number; y: number },
    overrides: Partial<DungeonEntity> = {},
): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0001',
        position: at,
        direction: 'right',
        stats: createEntityStats('Bulbasaur', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
        ...overrides,
    } as DungeonEntity;
}

/** A sturdy foe that no two swings can fell, so every swing is counted. */
function sturdy(entity: DungeonEntity): void {
    entity.stats = { ...entity.stats, hp: 9999, maxHp: 9999 };
}

interface Setup {
    weather?: string | null;
    ability?: string;
    /** The partner is a foe instead (the control: foes are not the team). */
    foe?: boolean;
}

function harness(setup: Setup = {}) {
    const store = {
        inventory: () => [],
        currentWeather: () => (setup.weather === undefined ? 'hail' : setup.weather),
        floorConditions: () => [],
        setWeather: vi.fn(),
        clearWeather: vi.fn(),
        turnNumber: () => 1,
        phase: () => 'ally',
        belly: () => 100,
        addMessage: vi.fn(),
        addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
        dungeonActive: () => true,
        isMpPuppet: () => false,
        isAllyMoveOff: () => false,
        allyTacticFor: () => 'together',
    };
    const grid = new EntityGrid();
    const leader = body('Pikachu', { x: 0, y: 3 }, { isPlayer: true });
    let next: EntityAction = { type: 'wait' };
    const stats = createEntityStats('Sandslash-Alola', 30);
    stats.ability = setup.ability ?? 'Slush Rush';
    stats.secondAbility = undefined;
    const attacker = body('Sandslash', { x: 1, y: 1 }, {
        isAlly: !setup.foe,
        moves: ['Ice Shard', 'Tackle'],
        stats,
        direction: setup.foe ? 'left' : 'right',
        waitForAction: () => Promise.resolve(next),
    });
    const target = body('Rattata', { x: setup.foe ? 0 : 2, y: 1 }, {
        isAlly: !!setup.foe,
        direction: 'left',
    });
    sturdy(target);
    grid.add(leader);
    grid.add(attacker);
    grid.add(target);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        {} as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(
        pos => pos.x >= 0 && pos.x < 5 && pos.y >= 0 && pos.y < 5,
    );
    engine.setEnemies([setup.foe ? attacker : target]);
    (engine as never as { running: boolean }).running = true;
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        processEntity(entity: DungeonEntity): Promise<void>;
    };
    internal.ppTracker.initEntity(attacker.id, attacker.moves);
    const pp = (moveName: string) =>
        internal.ppTracker.getMoveSlotsForEntity(attacker.id)!.find(s => s.name === moveName)!.currentPp;
    /** The attacker's turn, deciding `action` (its AI's pick, scripted). */
    const turn = (action: EntityAction) => {
        next = action;
        return internal.processEntity(attacker);
    };
    /** Every swing it took: the move's name, or '' for the regular attack. */
    const swings = () =>
        vi.mocked(attacker.executeAction).mock.calls
            .map(([action]) => action)
            .filter(action => action.type === 'attack')
            .map(action => action.moveName ?? '');
    const logged = (key: string) => store.addMessage.mock.calls.some(([k]) => k === key);
    const direction = setup.foe ? ('left' as const) : ('right' as const);
    return { internal, attacker, pp, turn, swings, logged, direction };
}

afterEach(() => resetGameplayRng());

describe('Slush Rush works for a partner in Hail (owner 2026-12-19, #6988)', () => {
    it('a partner\'s move strikes twice in hail, for one PP', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        const before = h.pp('Ice Shard');

        await h.turn({ type: 'attack', direction: h.direction, moveName: 'Ice Shard' });

        expect(h.swings()).toEqual(['Ice Shard', 'Ice Shard']);
        expect(h.pp('Ice Shard')).toBe(before - 1);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(true);
    });

    it('a partner\'s regular attack strikes twice in hail', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();

        await h.turn({ type: 'attack', direction: h.direction });

        expect(h.swings()).toEqual(['', '']);
    });

    it('a move that ran dry before the swing repeats as the regular attack it became', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.internal.ppTracker.drainPP(h.attacker.id, 'Ice Shard');

        await h.turn({ type: 'attack', direction: h.direction, moveName: 'Ice Shard' });

        expect(h.swings()).toEqual(['', '']);
    });

    it('a partner that must Struggle swings once', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        for (const moveName of h.attacker.moves) h.internal.ppTracker.drainPP(h.attacker.id, moveName);

        await h.turn({ type: 'attack', direction: h.direction, moveName: 'Ice Shard' });

        expect(h.logged('dungeon.log.move.struggle')).toBe(true);
        expect(h.swings()).toEqual(['']);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(false);
    });

    it('it does nothing out of hail, Snow included (Hail is the weather it reads)', async () => {
        for (const weather of [null, 'rain', 'snow']) {
            setGameplayRng(() => 0.5);
            const h = harness({ weather });

            await h.turn({ type: 'attack', direction: h.direction, moveName: 'Ice Shard' });

            expect(h.swings()).toEqual(['Ice Shard']);
        }
    });

    it('a Status move is not repeated', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.attacker.moves = ['Growl', 'Tackle'];
        h.internal.ppTracker.initEntity(h.attacker.id, h.attacker.moves);

        await h.turn({ type: 'attack', direction: h.direction, moveName: 'Growl' });

        expect(h.swings()).toEqual(['Growl']);
    });

    it.each([
        ['Swift Swim', 'rain'],
        ['Chlorophyll', 'sunny'],
        ['Sand Rush', 'sandstorm'],
    ])('%s, the same rule, repeats a partner\'s move in %s', async (ability, weather) => {
        setGameplayRng(() => 0.5);
        const h = harness({ ability, weather });

        await h.turn({ type: 'attack', direction: h.direction, moveName: 'Ice Shard' });

        expect(h.swings()).toEqual(['Ice Shard', 'Ice Shard']);
    });

    it('a foe with Slush Rush still strikes once (the owner\'s call was the team)', async () => {
        setGameplayRng(() => 0.5);
        const h = harness({ foe: true });

        await h.turn({ type: 'attack', direction: h.direction, moveName: 'Ice Shard' });

        expect(h.swings()).toEqual(['Ice Shard']);
    });
});

describe('Ice Body works for a partner in Hail', () => {
    function regenHarness(weather: string | null) {
        const store = {
            belly: () => 100,
            currentWeather: () => weather,
            inventory: () => [],
            allyTacticFor: () => 'together',
            addMessage: vi.fn(),
            syncEntities: vi.fn(),
        };
        const grid = new EntityGrid();
        const leader = body('Pikachu', { x: 1, y: 1 }, { isPlayer: true, stats: createEntityStats('Pikachu', 10) });
        const stats = createEntityStats('Glalie', 20);
        stats.ability = 'Ice Body';
        stats.secondAbility = undefined;
        const partner = body('Glalie', { x: 2, y: 1 }, { isAlly: true, stats });
        grid.add(partner);
        const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, leader as never, {} as never);
        const tick = () => (engine as never as { applyNaturalRegen(): void }).applyNaturalRegen();
        partner.stats.hp = 5;
        return { partner, tick };
    }

    const every = Math.max(1, Math.ceil(BALANCE.naturalRegenEveryTurns * BALANCE.abilities.iceBodyRegenScalar));

    it('a partner heals four times as often in hail', () => {
        const { partner, tick } = regenHarness('hail');
        for (let i = 0; i < every * 4; i++) tick();
        expect(partner.stats.hp).toBe(5 + 4);
    });

    it('at the usual rate out of hail, Snow included', () => {
        for (const weather of [null, 'snow']) {
            const { partner, tick } = regenHarness(weather);
            for (let i = 0; i < every * 4; i++) tick();
            expect(partner.stats.hp).toBe(5 + Math.floor((every * 4) / BALANCE.naturalRegenEveryTurns));
        }
    });
});
