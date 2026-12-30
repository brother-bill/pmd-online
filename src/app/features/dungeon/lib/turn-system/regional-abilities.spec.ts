import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { StatusEngine, firstMoveLock, hasStatus } from './status-engine';
import { abilityDoubleStrikes, abilityQuickDraw, abilityTurnsQuickMove, isQuickMove } from './ability-engine';
import { eosAbilities } from '../../../../shared/lib/pokemon-data';
import { BALANCE } from '../../../../shared/config/balance.config';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { MOVE_LOCK_REASON_KEYS, MOVE_LOCK_WORD_KEYS } from '../../ui/hud/move-cast';
import { pushLog } from '../../../../../testing/log-text';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, DungeonEntitySnapshot, EntityAction } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';

/**
 * The abilities of the regional forms in the wild (doc 109 §3.2): Gorilla
 * Tactics' limit, Pastel Veil, Quick Draw and Surge Surfer. Tangling Hair is
 * Gooey's row under another name (`hit-stat-abilities.spec.ts`).
 */

const FOE_HP = 5000;

function body(id: string, species: string, x: number, moves: string[], over: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id, isPlayer: id === 'player', isAlly: id === 'ally', speciesName: species, pokemonId: '0001',
        position: { x, y: 1 },
        direction: id.startsWith('enemy') ? 'left' : 'right',
        stats: createEntityStats(species, 50),
        moves,
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        beginChainedAttack: vi.fn(),
        getAttackHitDelayMs: () => 0,
        destroy: vi.fn(),
        ...over,
    } as unknown as DungeonEntity;
}

function harness(player: DungeonEntity, conditions: readonly FloorConditionType[] = []) {
    const lines: string[] = [];
    const enemy = body('enemy-0', 'Snorlax', 2, ['Tackle']);
    enemy.stats.maxHp = enemy.stats.hp = FOE_HP;
    const grid = new EntityGrid();
    grid.add(player);
    grid.add(enemy);
    const store = {
        inventory: () => [], currentWeather: () => null, floorConditions: () => conditions.map(type => ({ type })), turnNumber: () => 1, belly: () => 100,
        phase: () => 'player', addMessage: pushLog(lines), addDamageTrace: vi.fn(),
        syncEntities: vi.fn(), setEndReason: vi.fn(), endDungeon: vi.fn(),
        allyTacticFor: () => 'normal' as const, isAllyMoveOff: () => false,
    };
    const engine = new TurnEngine(store as never, grid, {} as never, player as never, { getTileStateAt: () => undefined } as never);
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([enemy]);
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        running: boolean;
        quickEarned: Set<string>;
        executeAttackStrike(action: EntityAction, deductPp: boolean): Promise<void>;
        executeExtraSwing(action: EntityAction, cast: boolean): Promise<void>;
        linkedChainFor(action: EntityAction): string[];
        noteQuickMove(entity: DungeonEntity, moveName: string | undefined): void;
        snapshotEntities(): DungeonEntitySnapshot[];
        clearFloorScopedPartyState(): void;
    };
    internal.ppTracker.initEntity(player.id, player.moves);
    internal.ppTracker.initEntity(enemy.id, enemy.moves);
    const strike = async (moveName?: string) => {
        const pending = internal.executeAttackStrike({ type: 'attack', direction: 'right', ...(moveName ? { moveName } : {}) }, true);
        await vi.runAllTimersAsync();
        await pending;
    };
    const lockOf = (name: string) =>
        internal.snapshotEntities().find(s => s.id === 'player')?.moveSlots?.find(s => s.name === name)?.lockedBy;
    return { engine, enemy, internal, lines, strike, lockOf };
}

beforeEach(() => {
    vi.useFakeTimers();
    setGameplayRng(() => 0.5);
});
afterEach(() => {
    resetGameplayRng();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('Gorilla Tactics: only the first move used on a floor', () => {
    const darmanitan = (over: Partial<DungeonEntity> = {}) =>
        body('player', 'Darmanitan-Galar', 1, ['Ice Punch', 'Headbutt', 'Taunt'], over);

    it('is the one ability a Galarian Darmanitan has', () => {
        expect(eosAbilities('Darmanitan-Galar')).toEqual(['Gorilla Tactics']);
    });

    it('leaves every move open until one is used, then shuts the others, by gate, slot and cast', async () => {
        const player = darmanitan();
        const h = harness(player);
        for (const move of player.moves) expect(h.lockOf(move), move).toBeUndefined();

        await h.strike('Ice Punch');
        expect(h.enemy.stats.hp).toBeLessThan(FOE_HP);
        expect(firstMoveLock(player)).toBe('Ice Punch');
        expect(h.lockOf('Ice Punch')).toBeUndefined();
        expect(h.lockOf('Headbutt')).toBe('firstMoveOnly');
        expect(h.lockOf('Taunt')).toBe('firstMoveOnly');
        expect(h.engine.canEntityUseMove('player', 'Headbutt')).toBe(false);
        expect(h.engine.canEntityUseMove('player', 'Ice Punch')).toBe(true);

        const hp = h.enemy.stats.hp;
        await h.strike('Headbutt');
        expect(h.enemy.stats.hp).toBe(hp);
        expect(h.lines.at(-1)).toContain("can't use Headbutt! Gorilla Tactics holds it to the first move it used on this floor!");
        expect(MOVE_LOCK_WORD_KEYS.firstMoveOnly).not.toBe(MOVE_LOCK_REASON_KEYS.firstMoveOnly);
    });

    it('never takes the regular attack, and the regular attack picks no move', async () => {
        const player = darmanitan();
        const h = harness(player);
        await h.strike();
        expect(firstMoveLock(player)).toBeNull();
        await h.strike('Ice Punch');
        const hp = h.enemy.stats.hp;
        await h.strike();
        expect(h.enemy.stats.hp).toBeLessThan(hp);
        expect(firstMoveLock(player)).toBe('Ice Punch');
    });

    it('goes with the ability, and with a first move the body no longer knows', async () => {
        const player = darmanitan();
        const h = harness(player);
        await h.strike('Ice Punch');
        player.stats.abilityOverride = 'Mummy';
        expect(h.lockOf('Headbutt')).toBeUndefined();
        delete player.stats.abilityOverride;
        expect(h.lockOf('Headbutt')).toBe('firstMoveOnly');
        player.moves = ['Headbutt', 'Taunt'];
        expect(firstMoveLock(player)).toBeNull();
    });

    it('binds a wild one as it binds the leader, and nobody without it', () => {
        const wild = body('enemy-1', 'Darmanitan-Galar', 3, ['Ice Punch', 'Headbutt']);
        wild.stats.movesUsed = ['Headbutt'];
        const plain = body('enemy-2', 'Darmanitan', 3, ['Ice Punch', 'Headbutt']);
        plain.stats.movesUsed = ['Headbutt'];
        const h = harness(darmanitan());
        expect(h.engine.moveLockReason(wild, 'Ice Punch')).toBe('firstMoveOnly');
        expect(h.engine.moveLockReason(wild, 'Headbutt')).toBeNull();
        expect(h.engine.moveLockReason(plain, 'Ice Punch')).toBeNull();
    });

    it('sets off no linked move behind the first', () => {
        const player = darmanitan();
        const h = harness(player);
        vi.spyOn(h.engine, 'getMoveLinks').mockReturnValue([true, false, false]);
        expect(h.internal.linkedChainFor({ type: 'attack', direction: 'right', moveName: 'Ice Punch' })).toEqual(['Ice Punch']);
        player.stats.ability = 'Sheer Force';
        expect(h.internal.linkedChainFor({ type: 'attack', direction: 'right', moveName: 'Ice Punch' })).toEqual(['Ice Punch', 'Headbutt']);
    });
});

describe('Pastel Veil: no poison for the holder and the team around it', () => {
    const R = BALANCE.abilities.teamAbilityRadius;

    it(`keeps both poisons off a teammate within ${R} tiles, not one further off, nor a burn`, () => {
        const ponyta = body('ally', 'Ponyta-Galar', 2, ['Tackle']);
        ponyta.stats.ability = 'Pastel Veil';
        delete ponyta.stats.secondAbility;
        const leader = body('player', 'Pikachu', 2 + R, ['Tackle']);
        const foe = body('enemy-0', 'Ekans', 3 + R, ['Tackle']);
        const engine = new StatusEngine(() => 0.5);
        engine.getFloorBodies = () => [ponyta, leader, foe];
        for (const poison of ['poison', 'badPoison'] as const) {
            engine.apply(leader, poison, pushLog([]), foe);
            engine.apply(ponyta, poison, pushLog([]), foe);
            expect(hasStatus(leader, poison), poison).toBe(false);
            expect(hasStatus(ponyta, poison), poison).toBe(false);
        }
        engine.apply(leader, 'burn', pushLog([]), foe);
        expect(hasStatus(leader, 'burn')).toBe(true);

        const far = body('player', 'Pikachu', 3 + R, ['Tackle']);
        engine.getFloorBodies = () => [ponyta, far, foe];
        engine.apply(far, 'poison', pushLog([]), foe);
        expect(hasStatus(far, 'poison')).toBe(true);
    });
});

describe('Quick Draw: a damaging move may leave its user its action', () => {
    const slowbro = (over: Partial<DungeonEntity> = {}) => {
        const it = body('ally', 'Slowbro-Galar', 1, ['Tackle', 'Slack Off'], over);
        it.stats.ability = 'Quick Draw';
        delete it.stats.secondAbility;
        return it;
    };
    const chance = BALANCE.abilities.quickDrawChance;

    it('answers for a damaging move alone, and is no quick move to a guard', () => {
        const holder = slowbro();
        expect(abilityQuickDraw(holder, 'Tackle')).toEqual({ ability: 'Quick Draw', chance });
        expect(abilityQuickDraw(holder, 'Slack Off')).toBeUndefined();
        expect(abilityQuickDraw(holder, undefined)).toBeUndefined();
        expect(isQuickMove(holder, 'Tackle')).toBe(false);
        const guard = body('enemy-0', 'Bruxish', 2, ['Tackle']);
        guard.stats.ability = 'Dazzling';
        expect(abilityTurnsQuickMove(holder, guard, 'Tackle', [holder, guard])).toBeUndefined();
    });

    it.each([[chance - 0.01, true], [chance, false]])('a roll of %s earns the action: %s, once a turn', (roll, earned) => {
        const h = harness(body('player', 'Pikachu', 0, ['Tackle']));
        const holder = slowbro();
        const rng = vi.fn(() => roll);
        setGameplayRng(rng);
        h.internal.noteQuickMove(holder, 'Tackle');
        expect(h.internal.quickEarned.has('ally')).toBe(earned);
        expect(rng).toHaveBeenCalledTimes(1);
        h.internal.noteQuickMove(holder, 'Tackle');
        expect(rng).toHaveBeenCalledTimes(earned ? 1 : 2);
    });

    it('draws nothing for anyone else, so no other fight moves', () => {
        const h = harness(body('player', 'Pikachu', 0, ['Tackle']));
        const rng = vi.fn(() => 0);
        setGameplayRng(rng);
        h.internal.noteQuickMove(body('ally', 'Slowbro', 1, ['Tackle']), 'Tackle');
        h.internal.noteQuickMove(slowbro(), 'Slack Off');
        expect(rng).not.toHaveBeenCalled();
    });
});

describe('Surge Surfer: strikes twice on Electric Terrain', () => {
    it('reads the terrain and no weather', () => {
        const raichu = body('player', 'Raichu-Alola', 1, ['Tackle']);
        expect(eosAbilities('Raichu-Alola')).toEqual(['Surge Surfer']);
        expect(abilityDoubleStrikes(raichu, null, ['electricTerrain'])).toBe(true);
        expect(abilityDoubleStrikes(raichu, null, ['grassyTerrain'])).toBe(false);
        expect(abilityDoubleStrikes(raichu, 'rain')).toBe(false);
    });

    it.each([['electricTerrain' as const, 2], ['mistyTerrain' as const, 1]])('the leader on %s swings %i time(s)', async (terrain, swings) => {
        const player = body('player', 'Raichu-Alola', 1, ['Tackle']);
        const h = harness(player, [terrain]);
        h.internal.running = true;
        await h.strike('Tackle');
        const extra = h.internal.executeExtraSwing({ type: 'attack', direction: 'right', moveName: 'Tackle' }, true);
        await vi.runAllTimersAsync();
        await extra;
        expect(vi.mocked(player.executeAction)).toHaveBeenCalledTimes(swings);
    });
});
