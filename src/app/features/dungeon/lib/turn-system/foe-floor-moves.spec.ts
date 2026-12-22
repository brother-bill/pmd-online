import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, STATUS_ACTIONS, hasStatus, mapDexStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    isMoveImplemented,
    isCallableMove,
    isHealBlockedMove,
    metronomeMoves,
    MOVE_INFLICTED_STATUSES,
    type FloorConditionType,
} from './move-support';
import { floorConditionDamageScale, floorMoveType, isGrounded, terrainBlocksStatus } from './floor-conditions';
import { activeAbility, abilityBlocksCrit } from './ability-engine';
import { moveCastRefusal } from '../../ui/hud/move-cast';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import { KEEPER_AWAY, shopkeeperBoard, type ShopkeeperBoardOptions } from '../../../../../testing/shopkeeper-board';

/**
 * Dungeon moves 2/2: the foe-facing, link and floor-wide status moves, one
 * block per shared mechanic (move-support.ts's tables). Every roll that
 * matters is pinned, so each assertion is about the rule.
 */

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 20,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function makeBoard(entities: DungeonEntity[], conditions: FloorConditionType[] = []) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => 0.5);
    const spent: { id: string; move: string; amount: number }[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: pos => pos.x >= 0 && pos.x < 12 && pos.y >= 0 && pos.y < 12,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getWeather: () => null,
        getFloorConditions: () => conditions,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getAllAllies: () => entities.filter(e => e.isAlly && e.stats.hp > 0),
        getAllEnemies: () => entities.filter(e => !e.isPlayer && !e.isAlly && e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        cureAfflictions: (target, addMessage) => statusEngine.cureAfflictions(target, addMessage ?? pushLog(messages)),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, pushLog(messages)),
        spendExtraPp: (entity, move, amount) => spent.push({ id: entity.id, move, amount }),
        placeEntity: (entity, pos) => {
            entity.position = { ...pos };
            return true;
        },
    };
    return { context, messages, statusEngine, spent };
}

function cast(user: DungeonEntity, moveName: string, context: TurnEngineContext) {
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction }, context);
}

/** A leader facing a foe on the next tile, both in one room. */
function duel() {
    const leader = makeEntity({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 } });
    const foe = makeEntity({ id: 'foe', speciesName: 'Rattata', position: { x: 3, y: 2 }, direction: 'left' });
    return { leader, foe, ...makeBoard([leader, foe]) };
}

beforeEach(() => setGameplayRng(() => 0.01));
afterEach(() => resetGameplayRng());

describe('the foe states (dungeon moves 2/2)', () => {
    it('offers every move it performs and lays the EoS status each one names', () => {
        for (const move of ['Block', 'Mean Look', 'Spider Web', 'Fairy Lock', 'Quash', 'Imprison', 'Destiny Bond', 'Heal Block', 'Gastro Acid']) {
            expect(isMoveImplemented(move), move).toBe(true);
        }
        expect(MOVE_INFLICTED_STATUSES['Imprison']).toBe('paused');
        expect(mapDexStatus('healblock')).toBe('healBlock');
        expect(mapDexStatus('gastroacid')).toBe('gastroAcid');
    });

    it('Mean Look holds the foe with no author, so nobody squeezes it', () => {
        const { leader, foe, context } = duel();
        cast(leader, 'Mean Look', context);
        const hold = foe.statuses?.find(s => s.type === 'immobilized');
        expect(hold).toBeDefined();
        expect(hold?.data?.sourceId).toBeUndefined();
    });

    it('Imprison pauses the foe in front: the whole turn, every turn', () => {
        const { leader, foe, context } = duel();
        cast(leader, 'Imprison', context);
        expect(hasStatus(foe, 'paused')).toBe(true);
        expect(STATUS_ACTIONS.paused.turn).toBe('lost');
        expect(new StatusEngine(() => 0.5).canAct(foe)).toBe(false);
    });

    it('Destiny Bond shares the damage its caster takes from a move with the linked foe', () => {
        const { leader, foe, context, messages } = duel();
        cast(leader, 'Destiny Bond', context);
        const link = foe.statuses?.find(s => s.type === 'destinyBond');
        expect(link?.data?.sourceId).toBe('leader');
        expect(link?.turnsLeft).toBe(BALANCE.destinyBondTurns);
        const foeHp = foe.stats.hp;
        const leaderHp = leader.stats.hp;
        // The foe swings at the linked caster: the caster's loss is the foe's too.
        CombatResolver.resolve(foe, { type: 'attack', moveName: 'Tackle', direction: 'left' }, context);
        const taken = leaderHp - leader.stats.hp;
        expect(taken).toBeGreaterThan(0);
        expect(foeHp - foe.stats.hp).toBe(taken);
        expect(messages.some(m => m.includes('Destiny Bond'))).toBe(true);
    });

    it('Heal Block stops natural, move and item heals, and grays the heal moves', () => {
        const { leader, foe, context } = duel();
        context.applyStatusToEntity?.(foe, 'healBlock', leader);
        foe.stats.hp = 5;
        foe.moves = ['Recover'];
        CombatResolver.resolve(foe, { type: 'attack', moveName: 'Recover', direction: 'left' }, context);
        expect(foe.stats.hp).toBe(5);
        expect(isHealBlockedMove('Recover')).toBe(true);
        expect(isHealBlockedMove('Drain Punch')).toBe(false);
    });

    it('Gastro Acid switches the ability off for every rule that reads it', () => {
        const { leader, context } = duel();
        const armored = makeEntity({ id: 'shell', speciesName: 'Shellder', position: { x: 3, y: 2 } });
        armored.stats.ability = 'Shell Armor';
        expect(abilityBlocksCrit(armored)).toBe(true);
        context.applyStatusToEntity?.(armored, 'gastroAcid', leader);
        expect(abilityBlocksCrit(armored)).toBe(false);
        expect(activeAbility(armored)).toBeUndefined();
    });
});

describe('the stage moves (dungeon moves 2/2)', () => {
    it('Psych Up copies the six stages of the Pokémon in front', () => {
        const { leader, foe, context } = duel();
        foe.stats.statStages.atk = 14;
        foe.stats.statStages.evasion = 8;
        cast(leader, 'Psych Up', context);
        expect(leader.stats.statStages.atk).toBe(14);
        expect(leader.stats.statStages.evasion).toBe(8);
        expect(foe.stats.statStages.atk).toBe(14);
    });

    it('Power Swap trades the two attacks and reports the target side on the result', () => {
        const { leader, foe, context } = duel();
        leader.stats.statStages.atk = 6;
        foe.stats.statStages.spAtk = 16;
        const [result] = cast(leader, 'Power Swap', context);
        expect(leader.stats.statStages.spAtk).toBe(16);
        expect(foe.stats.statStages.atk).toBe(6);
        expect(foe.stats.statStages.spAtk).toBe(10);
        expect(result.boostDeltas).toEqual({ atk: -4, spAtk: -6 });
    });

    it('Haze resets the room and its user', () => {
        const { leader, foe, context } = duel();
        leader.stats.statStages.def = 4;
        foe.stats.statStages.atk = 18;
        cast(leader, 'Haze', context);
        expect(leader.stats.statStages.def).toBe(10);
        expect(foe.stats.statStages.atk).toBe(10);
    });

    it('Topsy-Turvy turns the stages over, and fails on neutral ones', () => {
        const { leader, foe, context, messages } = duel();
        cast(leader, 'Topsy-Turvy', context);
        expect(messages.at(-1)).toMatch(/failed/i);
        foe.stats.statStages.atk = 16;
        cast(leader, 'Topsy-Turvy', context);
        expect(foe.stats.statStages.atk).toBe(4);
    });

    it('Defog strips the guards and one level of evasion', () => {
        const { leader, foe, context } = duel();
        context.applyStatusToEntity?.(foe, 'reflect');
        const [result] = cast(leader, 'Defog', context);
        expect(hasStatus(foe, 'reflect')).toBe(false);
        expect(result.cured).toContain('reflect');
        expect(foe.stats.statStages.evasion).toBeLessThan(10);
    });

    it('Venom Drench reaches only a poisoned foe', () => {
        const { leader, foe, context } = duel();
        cast(leader, 'Venom Drench', context);
        expect(foe.stats.statStages.atk).toBe(10);
        context.applyStatusToEntity?.(foe, 'poison');
        cast(leader, 'Venom Drench', context);
        expect(foe.stats.statStages.atk).toBeLessThan(10);
    });
});

describe('the HP, PP and status trades (dungeon moves 2/2)', () => {
    it('Pain Split evens out the two HP totals, the foe side on the result', () => {
        const { leader, foe, context } = duel();
        leader.stats.hp = 10;
        const foeBefore = foe.stats.hp;
        const [result] = cast(leader, 'Pain Split', context);
        const even = Math.floor((10 + foeBefore) / 2);
        expect(leader.stats.hp).toBe(Math.min(leader.stats.maxHp, even));
        expect(foe.stats.hp).toBe(even);
        expect(result.damage).toBe(foeBefore - even);
    });

    it('Psycho Shift moves the user’s affliction onto the foe', () => {
        const { leader, foe, context } = duel();
        context.applyStatusToEntity?.(leader, 'burn');
        cast(leader, 'Psycho Shift', context);
        expect(hasStatus(leader, 'burn')).toBe(false);
        expect(hasStatus(foe, 'burn')).toBe(true);
    });

    it('Spite empties the PP of the move the foe used last', () => {
        const { leader, foe, context, spent } = duel();
        foe.stats.lastMoveUsed = 'Quick Attack';
        cast(leader, 'Spite', context);
        expect(spent).toEqual([{ id: 'foe', move: 'Quick Attack', amount: 99 }]);
    });
});

describe('the moves that move bodies (dungeon moves 2/2)', () => {
    it('Roar blows the foe down the line into the wall, and the wall costs it', () => {
        const { leader, foe, context } = duel();
        const before = foe.stats.hp;
        cast(leader, 'Roar', context);
        expect(foe.position).toEqual({ x: 11, y: 2 });
        expect(before - foe.stats.hp).toBe(BALANCE.blowAwayDamage);
    });

    it('Circle Throw lands its hit, then blows the foe into the wall like Roar', () => {
        const { leader, foe, context, messages } = duel();
        const before = foe.stats.hp;
        const [hit, wall] = cast(leader, 'Circle Throw', context);
        expect(hit.hit).toBe(true);
        expect(hit.damage).toBeGreaterThan(0);
        expect(hit.targetId).toBe(foe.id);
        expect(foe.position).toEqual({ x: 11, y: 2 });
        expect(wall).toMatchObject({ hit: true, damage: BALANCE.blowAwayDamage, targetId: foe.id });
        expect(before - foe.stats.hp).toBe(hit.damage + BALANCE.blowAwayDamage);
        expect(messages.some(line => line.includes('was blown away!'))).toBe(true);
    });

    it('Circle Throw that hits a Pokémon down the line costs both of them', () => {
        const { leader, foe } = duel();
        const behind = makeEntity({ id: 'behind', speciesName: 'Rattata', position: { x: 7, y: 2 } });
        const { context } = makeBoard([leader, foe, behind]);
        const behindBefore = behind.stats.hp;
        const results = cast(leader, 'Circle Throw', context);
        expect(foe.position).toEqual({ x: 6, y: 2 });
        expect(results.map(result => result.targetId)).toEqual(['foe', 'foe', 'behind']);
        expect(behindBefore - behind.stats.hp).toBe(BALANCE.blowAwayDamage);
    });

    it('Circle Throw on a boss is only its hit: the boss stays put and nothing fails', () => {
        const { leader, foe, context, messages } = duel();
        foe.isBoss = true;
        const results = cast(leader, 'Circle Throw', context);
        expect(results).toHaveLength(1);
        expect(results[0].damage).toBeGreaterThan(0);
        expect(foe.position).toEqual({ x: 3, y: 2 });
        expect(messages.some(line => line.includes('failed') || line.includes('blown away'))).toBe(false);
    });

    it('a missed Circle Throw blows nobody', () => {
        const { leader, foe, context } = duel();
        setGameplayRng(() => 0.999);
        const results = cast(leader, 'Circle Throw', context);
        expect(results.every(result => result.damage === 0)).toBe(true);
        expect(foe.position).toEqual({ x: 3, y: 2 });
    });

    it('a landed Dragon Tail hits, then blows the foe down the line into the wall', () => {
        const { leader, foe, context, messages } = duel();
        foe.stats.maxHp = 999;
        foe.stats.hp = 999;
        const [hit, wall] = cast(leader, 'Dragon Tail', context);
        expect(hit.hit).toBe(true);
        expect(hit.damage).toBeGreaterThan(0);
        expect(foe.position).toEqual({ x: 11, y: 2 });
        expect(wall).toMatchObject({ hit: true, damage: BALANCE.blowAwayDamage, targetId: foe.id });
        expect(999 - foe.stats.hp).toBe(hit.damage + BALANCE.blowAwayDamage);
        expect(messages.some(line => line.includes('was blown away!'))).toBe(true);
    });

    it('a Dragon Tail that misses blows nobody', () => {
        const { leader, foe, context } = duel();
        setGameplayRng(() => 0.999);
        const before = foe.stats.hp;
        const results = cast(leader, 'Dragon Tail', context);
        expect(results.map(result => result.hit)).toEqual([false]);
        expect(foe.position).toEqual({ x: 3, y: 2 });
        expect(foe.stats.hp).toBe(before);
    });

    it('Trick Room moves every other Pokémon one travel level', () => {
        const { leader, foe, context } = duel();
        const [result] = cast(leader, 'Trick Room', context);
        expect(result.targetId).toBe(foe.id);
        expect(Object.keys(result.boostDeltas ?? {})).toEqual(['speed']);
    });
});

describe('the floor conditions (dungeon moves 2/2)', () => {
    it('the sports halve their type, a terrain powers up the grounded', () => {
        const a = makeEntity({ id: 'a', speciesName: 'Pikachu' });
        const b = makeEntity({ id: 'b', speciesName: 'Rattata' });
        expect(floorConditionDamageScale([], 'Electric', 'Thunderbolt', a, b)).toBe(1);
        expect(floorConditionDamageScale(['mudSport'], 'Electric', 'Thunderbolt', a, b)).toBe(0.5);
        expect(floorConditionDamageScale(['waterSport'], 'Fire', 'Ember', a, b)).toBe(0.5);
        expect(floorConditionDamageScale(['electricTerrain'], 'Electric', 'Thunderbolt', a, b)).toBe(1.5);
        expect(floorConditionDamageScale(['grassyTerrain'], 'Ground', 'Earthquake', a, b)).toBe(0.5);
    });

    it('Gravity grounds a Flying type; Ion Deluge turns Normal to Electric', () => {
        const bird = makeEntity({ id: 'bird', speciesName: 'Pidgey' });
        expect(isGrounded(bird, [])).toBe(false);
        expect(isGrounded(bird, ['gravity'])).toBe(true);
        expect(floorMoveType('Normal', ['ionDeluge'])).toBe('Electric');
        expect(floorMoveType('Fire', ['ionDeluge'])).toBeUndefined();
    });

    it('Gravity lets a Ground move land on a Flying type', () => {
        const digger = makeEntity({ id: 'digger', speciesName: 'Diglett', isPlayer: true, position: { x: 2, y: 2 } });
        const bird = makeEntity({ id: 'bird', speciesName: 'Pidgey', position: { x: 3, y: 2 } });
        const strike = (conditions: FloorConditionType[]) => {
            bird.stats.hp = bird.stats.maxHp;
            const { context } = makeBoard([digger, bird], conditions);
            return CombatResolver.resolve(digger, { type: 'attack', moveName: 'Mud-Slap', direction: 'right' }, context)[0];
        };
        // Off Gravity the immunity halves the hit (×0.5, Explorers of Sky);
        // grounded, it is the chart's plain ×1.
        const grounded = strike(['gravity']);
        const airborne = strike([]);
        expect(airborne.typeEffectiveness).toBe(0.5);
        expect(grounded.typeEffectiveness).toBe(1);
        expect(grounded.damage).toBeGreaterThan(airborne.damage);
    });

    it('Terrain Pulse takes the terrain\'s type and doubles under a grounded user (main series)', () => {
        const walker = makeEntity({ id: 'a', speciesName: 'Smoliv' });
        const bird = makeEntity({ id: 'bird', speciesName: 'Pidgey' });
        const b = makeEntity({ id: 'b', speciesName: 'Rattata' });
        expect(floorMoveType('Normal', [], 'Terrain Pulse', walker)).toBeUndefined();
        expect(floorMoveType('Normal', ['electricTerrain'], 'Terrain Pulse', walker)).toBe('Electric');
        expect(floorMoveType('Normal', ['grassyTerrain'], 'Terrain Pulse', walker)).toBe('Grass');
        expect(floorMoveType('Normal', ['mistyTerrain'], 'Terrain Pulse', walker)).toBe('Fairy');
        expect(floorMoveType('Normal', ['psychicTerrain'], 'Terrain Pulse', walker)).toBe('Psychic');
        // Off the ground it stays Normal, and Ion Deluge then makes it Electric.
        expect(floorMoveType('Normal', ['grassyTerrain'], 'Terrain Pulse', bird)).toBeUndefined();
        expect(floorMoveType('Normal', ['grassyTerrain', 'ionDeluge'], 'Terrain Pulse', bird)).toBe('Electric');
        // ×2, and the terrain's own ×1.5 for its type on top; Misty powers up no type.
        expect(floorConditionDamageScale(['grassyTerrain'], 'Grass', 'Terrain Pulse', walker, b)).toBe(3);
        expect(floorConditionDamageScale(['mistyTerrain'], 'Fairy', 'Terrain Pulse', walker, b)).toBe(2);
        expect(floorConditionDamageScale(['grassyTerrain'], 'Normal', 'Terrain Pulse', bird, b)).toBe(1);
        expect(floorConditionDamageScale([], 'Normal', 'Terrain Pulse', walker, b)).toBe(1);
    });

    it('Expanding Force is half again as strong on Psychic Terrain under a grounded user (main series)', () => {
        const walker = makeEntity({ id: 'a', speciesName: 'Armarouge' });
        const bird = makeEntity({ id: 'bird', speciesName: 'Natu' });
        const b = makeEntity({ id: 'b', speciesName: 'Rattata' });
        // ×1.5 for the move, ×1.5 for Psychic on Psychic Terrain.
        expect(floorConditionDamageScale(['psychicTerrain'], 'Psychic', 'Expanding Force', walker, b)).toBe(2.25);
        expect(floorConditionDamageScale(['electricTerrain'], 'Psychic', 'Expanding Force', walker, b)).toBe(1);
        expect(floorConditionDamageScale(['psychicTerrain'], 'Psychic', 'Expanding Force', bird, b)).toBe(1);
    });

    it('Electric and Misty Terrain keep the grounded clear of their statuses', () => {
        const a = makeEntity({ id: 'a', speciesName: 'Rattata' });
        expect(terrainBlocksStatus(a, 'sleep', true, ['electricTerrain'])).toBe(true);
        expect(terrainBlocksStatus(a, 'burn', true, ['mistyTerrain'])).toBe(true);
        expect(terrainBlocksStatus(a, 'confusion', false, ['mistyTerrain'])).toBe(false);
    });

    it('a floor condition move hits nobody; the turn engine lays it', () => {
        const { leader, context } = duel();
        const results = cast(leader, 'Gravity', context);
        expect(results).toHaveLength(1);
        expect(results[0].targetId).toBeUndefined();
    });
});

describe('the move callers (dungeon moves 2/2)', () => {
    it('never calls another caller, a charge move or a weather setter', () => {
        for (const move of ['Metronome', 'Assist', 'Solar Beam', 'Sunny Day', 'Gravity']) {
            expect(isCallableMove(move), move).toBe(false);
        }
        expect(metronomeMoves()).toContain('Tackle');
        // Evasion only since 2026-12-14: nothing of it is left for the
        // engine to finish by the caster's name, so a caller may call it.
        expect(isCallableMove('Double Team')).toBe(true);
        expect(metronomeMoves()).toContain('Double Team');
        expect(metronomeMoves()).toEqual([...metronomeMoves()].sort());
    });

    it('Copycat casts the foe’s last move and leaves its own name as the last used', () => {
        const { leader, foe, context, messages } = duel();
        foe.stats.lastMoveUsed = 'Growl';
        cast(leader, 'Copycat', context);
        expect(foe.stats.statStages.atk).toBeLessThan(10);
        expect(leader.stats.lastMoveUsed).toBe('Copycat');
        expect(messages.some(m => m.includes('Growl'))).toBe(true);
    });

    it('Copycat with nothing to copy fails', () => {
        const { leader, context, messages } = duel();
        cast(leader, 'Copycat', context);
        expect(messages.at(-1)).toMatch(/failed/i);
    });
});

describe('a slot a status shuts says so before the cast', () => {
    it('the quick casters refuse a locked slot', () => {
        expect(moveCastRefusal({ name: 'Growl', currentPp: 5, maxPp: 5, lockedBy: 'taunt' })).toBe('locked');
        expect(moveCastRefusal({ name: 'Growl', currentPp: 5, maxPp: 5, sealed: true, lockedBy: 'taunt' })).toBe('sealed');
        expect(moveCastRefusal({ name: 'Growl', currentPp: 5, maxPp: 5 })).toBeNull();
    });
});

describe('an ally’s called move spares a calm shopkeeper', () => {
    /** The ally copies the Blizzard the foe in front used last. */
    async function copiesBlizzard(opts: Partial<ShopkeeperBoardOptions> = {}, as: Partial<DungeonEntity> = {}) {
        const board = shopkeeperBoard({ moves: ['Copycat'], ally: as, ...opts });
        board.foe.stats.lastMoveUsed = 'Blizzard';
        await board.strike(board.ally, 'Copycat');
        return board;
    }

    it('fails as a caller with nothing to call does', async () => {
        const board = await copiesBlizzard();
        expect(board.keys).toContain('dungeon.log.combat.failed');
        expect(board.keys).not.toContain('dungeon.log.combat.called-move');
        expect(board.foe.stats.hp).toBe(900);
        expect(board.keeperHurt()).toBe(false);
        expect(board.ally.stats.lastMoveUsed).toBe('Copycat');
    });

    it('goes off when he is hostile, out of reach, or the caller is the leader', async () => {
        expect((await copiesBlizzard({ keeperCalm: false })).keeperHurt()).toBe(true);
        expect((await copiesBlizzard({ keeperAt: KEEPER_AWAY })).foe.stats.hp).toBeLessThan(900);
        expect((await copiesBlizzard({}, { isPlayer: true, isAlly: false })).keeperHurt()).toBe(true);
    });

    it('draws the same pick whether it is held or not', async () => {
        const draws: number[] = [];
        for (const keeperAt of [undefined, KEEPER_AWAY]) {
            let drawn = 0;
            // The pool's one move is Blizzard, so the pick is the first draw.
            setGameplayRng(() => { drawn++; return 0.01; });
            const board = shopkeeperBoard({ moves: ['Me First'], keeperAt });
            board.foe.moves = ['Blizzard'];
            const strikes = vi.spyOn(CombatResolver as never as { resolveStrike(): unknown }, 'resolveStrike');
            CombatResolver.resolve(
                board.ally, { type: 'attack', moveName: 'Me First', direction: 'right' }, board.engine,
            );
            draws.push(drawn);
            // One strike for the caller, and one more only for a move it called.
            expect(strikes).toHaveBeenCalledTimes(keeperAt ? 2 : 1);
            strikes.mockRestore();
        }
        expect(draws[0]).toBe(1);
        expect(draws[1]).toBeGreaterThan(1);
    });
});
