import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { MOVE_INFLICTED_STATUSES, isMoveImplemented } from './move-support';
import { StatusEngine, hasStatus } from './status-engine';
import type { StatusTickEnv } from './status-engine';
import type { DamageSource } from './defeat-report';
import { createEntityStats } from './entity-stats-factory';
import { pushLog, pushLogKeys } from '../../../../../testing/log-text';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { bossHearsPerishSong } from '../../../../shared/config/dungeon-registry';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import type { GridPosition } from '../../../../shared/types/grid';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * Perish Song by Explorers of Sky's rules (player report 2 of #5461: it
 * "never fails and covers the entire floor").
 *
 * EoS's own move data, which this pins:
 *  - range "Entire floor", target "Enemy": every foe of the singer on the
 *    floor, never the singer or its side (the range table, read through
 *    RangeResolver like any other move);
 *  - accuracy 15: ONE roll per foe, so the floor is not wiped in a turn;
 *  - `PERISH_SONG_TURN_RANGE` [3, 3): the faint lands on the third tick.
 *
 * And the ordinary status path's guards, which the old by-name branch
 * skipped: Protect and Soundproof (the song is a sound move). A body inside
 * a wall (a Ghost phasing) DOES hear it: EoS's floor range takes every
 * Pokémon on the floor with no terrain test (`BuildMoveTargetList`, dec7
 * pass), so the song is one way a grounded team gets at a Ghost in the rock.
 *
 * Bosses resist it (owner 2026-12-07), by every route: the move, and a
 * peer's or the host's hit replayed on this copy. A boss whose data says it
 * hears the song (`BossDef.hearsPerishSong`) counts the full three, never
 * the boss-halved two, which would faint it sooner.
 *
 * Everything runs through the real CombatResolver over a real StatusEngine,
 * with the gameplay RNG pinned, so each assertion is about the rule and
 * never about the draw.
 */

/** Under 0.15: every accuracy roll lands. */
const HIT = 0.01;
/** At or over 0.15: every accuracy roll misses. */
const MISS = 0.15;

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

/** A board with a REAL StatusEngine behind `applyStatusToEntity`. */
function makeContext(entities: DungeonEntity[], walls: GridPosition[] = []) {
    const messages: string[] = [];
    const keys: string[] = [];
    const log = pushLog(messages);
    const logKey = pushLogKeys(keys);
    const say: TurnEngineContext['addMessage'] = (key, params) => {
        log(key, params);
        logKey(key, params);
    };
    const wallKeys = new Set(walls.map(w => `${w.x},${w.y}`));
    const statusEngine = new StatusEngine(() => 0.5);
    const context: TurnEngineContext = {
        // The rows these specs pin weigh moves in the tuned picker (a boss's);
        // a wild Pokémon only asks them whether a drawn move is worth it
        // (`EnemyAI.eosMoveDraw`, wild-move-draw.spec.ts).
        enemyMovePicker: 'tuned',
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: pos => !wallKeys.has(`${pos.x},${pos.y}`),
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: say,
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, say, source, data),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
    };
    const env: StatusTickEnv = { getEntitiesById: id => entities.find(e => e.id === id) };
    return { context, env, messages, keys, statusEngine };
}

/** The leader sings; one teammate; foes near, far, and one inside a wall. */
function floor() {
    const user = makeEntity({
        id: 'player',
        speciesName: 'Lapras',
        position: { x: 1, y: 1 },
        isPlayer: true,
        moves: ['Perish Song'],
    });
    const ally = makeEntity({ id: 'ally-1', speciesName: 'Pikachu', position: { x: 2, y: 1 }, isAlly: true });
    const near = makeEntity({ id: 'enemy-near', speciesName: 'Rattata', position: { x: 3, y: 1 } });
    // Nowhere near the singer: the range is the whole floor.
    const far = makeEntity({ id: 'enemy-far', speciesName: 'Zubat', position: { x: 40, y: 40 } });
    // A Gastly phasing through the wall at (1,5).
    const phased = makeEntity({ id: 'enemy-wall', speciesName: 'Gastly', position: { x: 1, y: 5 } });
    const entities = [user, ally, near, far, phased];
    return { user, ally, near, far, phased, ...makeContext(entities, [{ x: 1, y: 5 }]) };
}

function sing(user: DungeonEntity, context: TurnEngineContext) {
    return CombatResolver.resolve(user, { type: 'attack', moveName: 'Perish Song' }, context);
}

/** Run `count` status ticks and total the HP the entity lost. */
function tickTimes(
    statusEngine: StatusEngine,
    entity: DungeonEntity,
    count: number,
    env: StatusTickEnv,
    messages?: string[],
): number {
    let total = 0;
    for (let i = 0; i < count; i++) {
        const { damage } = statusEngine.tick(entity, messages && pushLog(messages), env);
        entity.stats.hp -= damage;
        total += damage;
    }
    return total;
}

afterEach(() => resetGameplayRng());

describe('Perish Song: the EoS data', () => {
    it('is filed as the whole floor, aimed at foes, with accuracy 15', () => {
        const move = getPMDMove('Perish Song');
        expect(move.range).toBe('floor');
        expect(move.target).toBe('enemy');
        expect(move.accuracy).toBe(15);
    });

    it('counts down from 3, and is an ordinary inflicted status', () => {
        expect(BALANCE.perishSongTurns).toBe(3);
        expect(MOVE_INFLICTED_STATUSES['Perish Song']).toBe('perishSong');
        expect(isMoveImplemented('Perish Song')).toBe(true);
    });
});

describe('Perish Song: who hears it', () => {
    beforeEach(() => setGameplayRng(() => HIT));

    it('reaches every foe on open floor, however far away', () => {
        const { user, near, far, context } = floor();
        sing(user, context);
        expect(hasStatus(near, 'perishSong')).toBe(true);
        expect(hasStatus(far, 'perishSong')).toBe(true);
    });

    it('leaves out the singer and its own side, which are outside its range', () => {
        const { user, ally, context } = floor();
        sing(user, context);
        expect(hasStatus(user, 'perishSong')).toBe(false);
        expect(hasStatus(ally, 'perishSong')).toBe(false);
    });

    it('reaches the whole team when a wild Pokémon sings it', () => {
        const { user, ally, near, far, context } = floor();
        sing(near, context);
        expect(hasStatus(user, 'perishSong')).toBe(true);
        expect(hasStatus(ally, 'perishSong')).toBe(true);
        expect(hasStatus(near, 'perishSong')).toBe(false);
        expect(hasStatus(far, 'perishSong')).toBe(false);
    });

    it('reaches a Ghost inside a wall too: the floor range has no terrain test (EoS)', () => {
        const { user, phased, context } = floor();
        const results = sing(user, context);
        expect(hasStatus(phased, 'perishSong')).toBe(true);
        expect(results.map(r => r.targetId)).toContain(phased.id);
    });

    it('returns one result per hearer, so the host replicates each count', () => {
        const { user, near, far, phased, context } = floor();
        const results = sing(user, context);
        // Nearest first, like every area answer.
        expect(results.map(r => r.targetId)).toEqual([near.id, phased.id, far.id]);
        for (const result of results) {
            expect(result.hit).toBe(true);
            expect(result.statusApplied).toEqual(['perishSong']);
        }
    });

    it('says so when no foe is left to hear it', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Lapras', isPlayer: true, moves: ['Perish Song'] });
        const { context, keys } = makeContext([user]);
        sing(user, context);
        expect(keys).toContain('dungeon.log.combat.used-move-nothing');
    });
});

describe('Perish Song: what stops it', () => {
    it('misses a foe when the accuracy roll is 15 or more', () => {
        setGameplayRng(() => MISS);
        const { user, near, far, phased, context, keys } = floor();
        const results = sing(user, context);
        expect(hasStatus(near, 'perishSong')).toBe(false);
        expect(hasStatus(far, 'perishSong')).toBe(false);
        expect(hasStatus(phased, 'perishSong')).toBe(false);
        expect(results.every(r => !r.hit)).toBe(true);
        expect(keys.filter(k => k === 'dungeon.log.combat.missed')).toHaveLength(3);
    });

    it('lands under 15, one roll per foe', () => {
        // Rolled nearest first: the near foe's roll misses, the one in the
        // wall lands, the far foe's misses.
        const rolls = [MISS, HIT, MISS];
        setGameplayRng(() => rolls.shift() ?? MISS);
        const { user, near, far, phased, context } = floor();
        sing(user, context);
        expect(hasStatus(near, 'perishSong')).toBe(false);
        expect(hasStatus(phased, 'perishSong')).toBe(true);
        expect(hasStatus(far, 'perishSong')).toBe(false);
    });

    it('does not reach a Soundproof foe', () => {
        setGameplayRng(() => HIT);
        const { user, near, far, context, keys } = floor();
        near.stats.ability = 'Soundproof';
        sing(user, context);
        expect(hasStatus(near, 'perishSong')).toBe(false);
        expect(hasStatus(far, 'perishSong')).toBe(true);
        expect(keys).toContain('dungeon.log.ability.blocked-move');
    });

    it('does not reach a foe behind Protect', () => {
        setGameplayRng(() => HIT);
        const { user, near, far, context, statusEngine } = floor();
        statusEngine.apply(near, 'protect');
        sing(user, context);
        expect(hasStatus(near, 'perishSong')).toBe(false);
        expect(hasStatus(far, 'perishSong')).toBe(true);
    });
});

describe('Perish Song: the count', () => {
    it('counts 2, 1, 0 out loud and faints the hearer at zero', () => {
        setGameplayRng(() => HIT);
        const { user, near, context, statusEngine, env } = floor();
        sing(user, context);
        expect(hasStatus(near, 'perishSong')).toBe(true);
        near.stats.hp = near.stats.maxHp;
        const messages: string[] = [];

        // Every tick but the last is a countdown line and no damage.
        expect(tickTimes(statusEngine, near, BALANCE.perishSongTurns - 1, env, messages)).toBe(0);
        expect(messages).toContain("Rattata's Perish Song count fell to 2!");
        expect(messages).toContain("Rattata's Perish Song count fell to 1!");
        expect(near.stats.hp).toBe(near.stats.maxHp);

        // The third is lethal whatever the HP bar says.
        const hpBefore = near.stats.hp;
        expect(tickTimes(statusEngine, near, 1, env, messages)).toBeGreaterThanOrEqual(hpBefore);
        expect(near.stats.hp).toBeLessThanOrEqual(0);
        expect(messages).toContain("Rattata's Perish Song count fell to 0!");
        expect(hasStatus(near, 'perishSong')).toBe(false);
    });

    /**
     * Discord, 2026-12-24: the count "instantly goes down to count 1".
     * Self-Curer took a second turn off it every tick, as it does off a
     * poison. In EoS neither it nor Natural Cure touches the count.
     */
    it.each([
        ['Self-Curer', (e: DungeonEntity) => void (e.stats.iqSkills = ['Self-Curer'])],
        ['Natural Cure', (e: DungeonEntity) => void (e.stats.ability = 'Natural Cure')],
    ])('counts the full three on a holder with %s', (_name, give) => {
        const { user, statusEngine } = floor();
        give(user);
        const counts: (number | undefined)[] = [];
        const count = () => user.statuses?.find(s => s.type === 'perishSong')?.turnsLeft;

        expect(statusEngine.apply(user, 'perishSong')).toBe(true);
        counts.push(count());
        for (let turn = 1; turn < BALANCE.perishSongTurns; turn++) {
            expect(statusEngine.tick(user).damage, `turn ${turn}`).toBe(0);
            counts.push(count());
        }
        expect(counts).toEqual([3, 2, 1]);
        expect(statusEngine.tick(user).damage).toBeGreaterThanOrEqual(user.stats.hp);
        expect(hasStatus(user, 'perishSong')).toBe(false);
    });

    it('credits the faint to the song in the defeat report', () => {
        const { near, statusEngine } = floor();
        const fatal: DamageSource[] = [];
        const env: StatusTickEnv = {
            getEntitiesById: () => undefined,
            recordFatalDamage: (_t, hit) => void fatal.push(hit),
        };
        statusEngine.apply(near, 'perishSong');
        tickTimes(statusEngine, near, BALANCE.perishSongTurns, env);
        expect(fatal.map(f => f.source)).toContainEqual({ key: 'dungeon.status.name.perishSong' });
    });

    it('ends with the floor, like every other status', () => {
        const { near, statusEngine } = floor();
        statusEngine.apply(near, 'perishSong');
        statusEngine.clearAll(near);
        expect(hasStatus(near, 'perishSong')).toBe(false);
    });
});

describe('Perish Song: the AI scores the bodies the resolver would roll against', () => {
    /** A wild Gastly next to a leader who is already counting down. */
    function pack(teammateAt: GridPosition, walls: GridPosition[] = []) {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Gastly',
            position: { x: 1, y: 1 },
            moves: ['Tackle', 'Perish Song'],
        });
        const player = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 2, y: 1 },
            isPlayer: true,
            moves: ['Karate Chop'],
        });
        const teammate = makeEntity({
            id: 'ally-1',
            speciesName: 'Haunter',
            position: teammateAt,
            isAlly: true,
        });
        const board = makeContext([enemy, player, teammate], walls);
        board.statusEngine.apply(player, 'perishSong');
        return { enemy, ...board };
    }

    it('sings for a teammate across the floor that has not heard it yet', () => {
        setGameplayRng(() => 0.99);
        const { enemy, context } = pack({ x: 30, y: 30 });
        expect(EnemyAI.decide(enemy, context)).toMatchObject({ moveName: 'Perish Song' });
    });

    it('sings for one hiding inside a wall too, which the floor range reaches (EoS)', () => {
        setGameplayRng(() => 0.99);
        const { enemy, context } = pack({ x: 30, y: 30 }, [{ x: 30, y: 30 }]);
        expect(EnemyAI.decide(enemy, context)).toMatchObject({ moveName: 'Perish Song' });
    });
});

describe('Perish Song: bosses resist it', () => {
    /** The leader sings at a boss across the room, with one ordinary foe beside it. */
    function bossFloor(hears = false) {
        const board = floor();
        board.near.isBoss = true;
        if (hears) board.near.hearsPerishSong = true;
        return { ...board, boss: board.near };
    }

    it('refuses a boss by default, says it is unaffected, and still reaches the other foes', () => {
        setGameplayRng(() => HIT);
        const { user, boss, far, context, keys } = bossFloor();
        const results = sing(user, context);
        expect(hasStatus(boss, 'perishSong')).toBe(false);
        expect(hasStatus(far, 'perishSong')).toBe(true);
        expect(keys).toContain('story.dungeon.status.unaffected');
        // Nothing for the host to replicate onto the boss's other copies.
        expect(results.find(r => r.targetId === boss.id)?.statusApplied).toEqual([]);
        expect(results.find(r => r.targetId === far.id)?.statusApplied).toEqual(['perishSong']);
    });

    it('rolls accuracy once per foe, the refusing boss included, so every peer draws alike', () => {
        const draws: number[] = [];
        setGameplayRng(() => (draws.push(HIT), HIT));
        const { user, boss, far, phased, context } = bossFloor();
        const results = sing(user, context);
        // One accuracy roll per foe the floor range reaches: the refusing
        // boss, the far foe and the Gastly in the wall (#2458: a floor move
        // reaches a body inside a wall, as in EoS). The refusal adds none and
        // skips none, and the spec's StatusEngine has its own rng, so the
        // count's own roll is not in this stream either.
        expect(results.map(r => r.targetId).sort()).toEqual([boss.id, far.id, phased.id].sort());
        expect(draws).toHaveLength(results.length);
    });

    it('lets a boss that hears it count down from the full three, and faints it on the third tick', () => {
        setGameplayRng(() => HIT);
        const { user, boss, context, statusEngine, env } = bossFloor(true);
        sing(user, context);
        expect(boss.statuses?.find(s => s.type === 'perishSong')?.turnsLeft).toBe(BALANCE.perishSongTurns);
        boss.stats.hp = boss.stats.maxHp;
        expect(tickTimes(statusEngine, boss, BALANCE.perishSongTurns - 1, env)).toBe(0);
        expect(boss.stats.hp).toBe(boss.stats.maxHp);
        tickTimes(statusEngine, boss, 1, env);
        expect(boss.stats.hp).toBeLessThanOrEqual(0);
    });

    it('keeps the boss halving for every other timed state of a boss that hears the song', () => {
        const { boss, statusEngine } = bossFloor(true);
        // Paralysis: the 0.5 roll is 5 turns, ceil(5 / 2) = 3 on a boss.
        statusEngine.apply(boss, 'paralysis');
        expect(boss.statuses?.find(s => s.type === 'paralysis')?.turnsLeft).toBe(3);
    });

    describe("a hit replayed on this client's copy (multiplayer)", () => {
        function replica(hears = false) {
            const player = makeEntity({ id: 'player', speciesName: 'Lapras', position: { x: 5, y: 5 }, isPlayer: true });
            const boss = makeEntity({ id: 'boss-0', speciesName: 'Articuno', position: { x: 7, y: 5 }, isBoss: true });
            if (hears) boss.hearsPerishSong = true;
            const grid = new EntityGrid();
            grid.add(player);
            grid.add(boss);
            const keys: string[] = [];
            const store = {
                inventory: () => [], currentWeather: () => null, turnNumber: () => 1,
                phase: () => 'player', addDamageTrace: () => undefined,
                addMessage: (key: string | { key: string }) => void keys.push(typeof key === 'string' ? key : key.key),
                syncEntities: () => undefined,
            };
            const tiles = { getTileAt: () => ({ type: 1, roomIndex: 0 }) };
            const engine = new TurnEngine(store as never, grid, tiles as never, player as never, {} as never);
            engine.setEnemies([boss]);
            return { engine, boss, keys };
        }

        it('refuses the song on a boss, out loud, and draws nothing from the gameplay stream', () => {
            const draws = vi.fn(() => 0.5);
            setGameplayRng(draws);
            const { engine, boss, keys } = replica();
            engine.applyReplicatedEnemyEffect(boss.id, ['perishSong'], {});
            expect(hasStatus(boss, 'perishSong')).toBe(false);
            expect(keys).toContain('story.dungeon.status.unaffected');
            expect(draws).not.toHaveBeenCalled();
        });

        it("refuses it on a host strike's quiet replay too", () => {
            setGameplayRng(() => 0.5);
            const { engine, boss } = replica();
            engine.applyReplicatedEnemyEffect(boss.id, ['perishSong'], {}, { quiet: true });
            expect(hasStatus(boss, 'perishSong')).toBe(false);
        });

        it('gives a boss that hears it the full count on the replica as well', () => {
            setGameplayRng(() => 0.5);
            const { engine, boss } = replica(true);
            engine.applyReplicatedEnemyEffect(boss.id, ['perishSong'], {}, { quiet: true });
            expect(boss.statuses?.find(s => s.type === 'perishSong')?.turnsLeft).toBe(BALANCE.perishSongTurns);
        });
    });

    describe('the per-boss flag (BossDef.hearsPerishSong)', () => {
        it('admits the guardian only when its data says so', () => {
            expect(bossHearsPerishSong({ hearsPerishSong: true }, { crew: false })).toBe(true);
            expect(bossHearsPerishSong({}, { crew: false })).toBe(false);
            expect(bossHearsPerishSong(undefined, { crew: false })).toBe(false);
        });

        it('never admits a story crew standing in the guardian\'s arena', () => {
            expect(bossHearsPerishSong({ hearsPerishSong: true }, { crew: true })).toBe(false);
        });
    });
});
