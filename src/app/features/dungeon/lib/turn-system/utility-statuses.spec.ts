import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import {
    StatusEngine,
    encoredMove,
    getStatuses,
    hasStatus,
    statusData,
    tauntBlocksMove,
} from './status-engine';
import type { StatusTickEnv } from './status-engine';
import { genderOf, isOppositeGender } from './gender';
import { createEntityStats } from './entity-stats-factory';
import { DecoyEntity } from './decoy-entity';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';
import { encoreOn, REGULAR_SWING, shopkeeperBoard } from '../../../../../testing/shopkeeper-board';

/**
 * G4b — the utility half of the PMD status set (design doc 30 §1.1): Leech
 * Seed, Curse, Taunt, Encore, Infatuation and the Decoy, plus the Bind/Wrap
 * constriction that finishes the half-built `immobilized`.
 *
 * Same discipline as `defensive-statuses.spec.ts`: every number is pinned to
 * a BALANCE knob rather than a literal, so retuning a knob can't silently
 * make a rule stop being tested, and every roll is pinned so the assertions
 * are about the RULE and never about the draw.
 */

/** Pinned roll: every `chance(p)` below resolves as 0.5 < p. */
const PINNED_RANDOM = 0.5;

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

/**
 * A context with a REAL StatusEngine behind `applyStatusToEntity` — the
 * gender gate, the sourced-state bookkeeping and the boss caps all live in
 * the engine, so a stub that always returned true would test nothing.
 *
 * `rooms` maps "x,y" to a room index for the Leech Seed range rule; anything
 * unlisted is the 0xFF hallway.
 */
function makeContext(
    entities: DungeonEntity[],
    opts: { turn?: { value: number }; rooms?: Record<string, number> } = {},
) {
    const turn = opts.turn ?? { value: 1 };
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    const spawned: DungeonEntity[] = [];
    const context: TurnEngineContext = {
        // The rows these specs pin weigh moves in the tuned picker (a boss's);
        // a wild Pokémon only asks them whether a drawn move is worth it
        // (`EnemyAI.eosMoveDraw`, wild-move-draw.spec.ts).
        enemyMovePicker: 'tuned',
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => turn.value,
        getPhase: () => 'player',
        getRoomIndex: pos => opts.rooms?.[`${pos.x},${pos.y}`] ?? 0xff,
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        spawnDecoy: owner => {
            // The engine's own spawnDecoy needs a grid and a sprite loader;
            // this is the same contract with a tape measure — a body on the
            // tile the owner faces, on the owner's side.
            const decoy = new DecoyEntity(
                `decoy-${owner.id}`,
                owner.isPlayer || owner.isAlly,
                { x: owner.position.x + 1, y: owner.position.y },
                owner.stats.level,
            );
            entities.push(decoy);
            spawned.push(decoy);
            return decoy;
        },
    };
    const env: StatusTickEnv = {
        getEntitiesById: id => entities.find(e => e.id === id),
        getRoomIndex: pos => opts.rooms?.[`${pos.x},${pos.y}`] ?? 0xff,
    };
    return { context, env, messages, statusEngine, turn, entities, spawned };
}

function cast(user: DungeonEntity, moveName: string, context: TurnEngineContext) {
    return CombatResolver.resolve(user, { type: 'attack', moveName }, context);
}

/** Run `count` world ticks and total the HP the ticking entity lost. */
function tickTimes(
    statusEngine: StatusEngine,
    entity: DungeonEntity,
    count: number,
    env?: StatusTickEnv,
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

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('Leech Seed', () => {
    /** Seeder at (1,1), seeded at (2,1) — adjacent, so the drain is live. */
    function seededPair(seededSpecies = 'Rattata') {
        const seeder = makeEntity({
            id: 'player',
            speciesName: 'Bulbasaur',
            position: { x: 1, y: 1 },
            isPlayer: true,
            moves: ['Leech Seed'],
        });
        const seeded = makeEntity({
            id: 'enemy-1',
            speciesName: seededSpecies,
            position: { x: 2, y: 1 },
        });
        return { seeder, seeded, ...makeContext([seeder, seeded]) };
    }

    it('the move lands the state and remembers who seeded', () => {
        const { seeder, seeded, context } = seededPair();
        cast(seeder, 'Leech Seed', context);
        expect(hasStatus(seeded, 'leechSeed')).toBe(true);
        expect(statusData(seeded, 'leechSeed')?.sourceId).toBe(seeder.id);
    });

    it('drains leechSeedDamage every leechSeedEveryTurns ticks, into the seeder', () => {
        const { seeder, seeded, statusEngine, env } = seededPair();
        statusEngine.apply(seeded, 'leechSeed', undefined, seeder);
        seeder.stats.hp -= 10;
        const seederBefore = seeder.stats.hp;

        // One short of the cadence: nothing has moved yet.
        expect(tickTimes(statusEngine, seeded, BALANCE.leechSeedEveryTurns - 1, env)).toBe(0);
        expect(seeder.stats.hp).toBe(seederBefore);

        // The beat itself.
        expect(tickTimes(statusEngine, seeded, 1, env)).toBe(BALANCE.leechSeedDamage);
        expect(seeder.stats.hp).toBe(seederBefore + BALANCE.leechSeedDamage);
    });

    it('never overheals the seeder past its max', () => {
        const { seeder, seeded, statusEngine, env } = seededPair();
        statusEngine.apply(seeded, 'leechSeed', undefined, seeder);
        expect(seeder.stats.hp).toBe(seeder.stats.maxHp);
        tickTimes(statusEngine, seeded, BALANCE.leechSeedEveryTurns, env);
        expect(seeder.stats.hp).toBe(seeder.stats.maxHp);
    });

    it('Grass types are immune', () => {
        const { seeder, seeded, context, messages } = seededPair('Oddish');
        cast(seeder, 'Leech Seed', context);
        expect(hasStatus(seeded, 'leechSeed')).toBe(false);
        expect(messages.join(' ')).toMatch(/is unaffected!/);
    });

    it('holds — but does not drain — while the seeder is a room away', () => {
        const seeder = makeEntity({
            id: 'player',
            speciesName: 'Bulbasaur',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const seeded = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 20, y: 20 },
        });
        const { statusEngine, env } = makeContext([seeder, seeded], {
            rooms: { '1,1': 0, '20,20': 3 },
        });
        statusEngine.apply(seeded, 'leechSeed', undefined, seeder);
        expect(tickTimes(statusEngine, seeded, BALANCE.leechSeedEveryTurns * 2, env)).toBe(0);
        expect(hasStatus(seeded, 'leechSeed')).toBe(true);
    });

    it('drains across a room when both share it, without being adjacent', () => {
        const seeder = makeEntity({
            id: 'player',
            speciesName: 'Bulbasaur',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const seeded = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 5, y: 5 },
        });
        const { statusEngine, env } = makeContext([seeder, seeded], {
            rooms: { '1,1': 2, '5,5': 2 },
        });
        statusEngine.apply(seeded, 'leechSeed', undefined, seeder);
        expect(tickTimes(statusEngine, seeded, BALANCE.leechSeedEveryTurns, env)).toBe(
            BALANCE.leechSeedDamage,
        );
    });

    it('two entities in the SAME hallway do not count as sharing a room', () => {
        const seeder = makeEntity({
            id: 'player',
            speciesName: 'Bulbasaur',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const seeded = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 6, y: 1 },
        });
        // No `rooms`: every tile answers 0xFF, which must NOT read as one
        // shared room, or a seed would drain across the whole corridor net.
        const { statusEngine, env } = makeContext([seeder, seeded]);
        statusEngine.apply(seeded, 'leechSeed', undefined, seeder);
        expect(tickTimes(statusEngine, seeded, BALANCE.leechSeedEveryTurns, env)).toBe(0);
    });

    it('ends when the seeder is gone', () => {
        const { seeder, seeded, statusEngine, env, messages } = seededPair();
        statusEngine.apply(seeded, 'leechSeed', undefined, seeder);
        seeder.stats.hp = 0;
        tickTimes(statusEngine, seeded, 1, env, messages);
        expect(hasStatus(seeded, 'leechSeed')).toBe(false);
        expect(messages).toContain('Rattata was freed from Leech Seed!');
    });

    it('is refused outright with no seeder to drain into', () => {
        const { seeded, statusEngine } = seededPair();
        expect(statusEngine.apply(seeded, 'leechSeed')).toBe(false);
    });

    it('ends with the floor, like every other status', () => {
        const { seeder, seeded, statusEngine } = seededPair();
        statusEngine.apply(seeded, 'leechSeed', undefined, seeder);
        statusEngine.clearAll(seeded);
        expect(hasStatus(seeded, 'leechSeed')).toBe(false);
    });
});

describe('Curse', () => {
    function cursingPair(userSpecies: string) {
        const user = makeEntity({
            id: 'player',
            speciesName: userSpecies,
            position: { x: 1, y: 1 },
            isPlayer: true,
            moves: ['Curse'],
        });
        const foe = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        return { user, foe, ...makeContext([user, foe]) };
    }

    it('a GHOST user pays half its current HP (EoS) and curses the foe in front', () => {
        const { user, foe, context } = cursingPair('Gengar');
        user.stats.hp = 41;
        cast(user, 'Curse', context);
        expect(user.stats.hp).toBe(41 - 20);
        expect(hasStatus(foe, 'curse')).toBe(true);
    });

    it('a GHOST user with nobody in front pays nothing', () => {
        const { user, foe, context } = cursingPair('Gengar');
        foe.position = { x: 5, y: 5 };
        const before = user.stats.hp;
        cast(user, 'Curse', context);
        expect(user.stats.hp).toBe(before);
    });

    it('the price can never kill the user', () => {
        const { user, context } = cursingPair('Gengar');
        user.stats.hp = 1;
        cast(user, 'Curse', context);
        expect(user.stats.hp).toBe(1);
    });

    /** Sets a body's max HP (and fills it) so a beat's size is known. */
    function withMaxHp(entity: DungeonEntity, maxHp: number): DungeonEntity {
        entity.stats.maxHp = entity.stats.hp = maxHp;
        return entity;
    }

    it("rolls EoS's 3 to 8 turns, one draw either way", () => {
        for (const [r, turns] of [
            [0, BALANCE.curseTurns.min],
            [PINNED_RANDOM, 6],
            [0.999, BALANCE.curseTurns.max],
        ] as const) {
            const { user, foe } = cursingPair('Gengar');
            const draws: number[] = [];
            const engine = new StatusEngine(() => {
                draws.push(r);
                return r;
            });
            engine.apply(foe, 'curse', undefined, user);
            expect(getStatuses(foe)[0].turnsLeft, `r=${r}`).toBe(turns);
            expect(draws).toHaveLength(1);
        }
        expect(BALANCE.curseTurns).toEqual({ min: 3, max: 8 });
    });

    it('bleeds a quarter of max HP every curseEveryTurns, and stops when the clock runs out', () => {
        const { user, foe, statusEngine, env } = cursingPair('Gengar');
        withMaxHp(foe, 400);
        statusEngine.apply(foe, 'curse', undefined, user);
        // The pinned roll: 6 turns, so two beats.
        expect(getStatuses(foe)[0].turnsLeft).toBe(6);
        const beat = Math.floor(400 * BALANCE.curseMaxHpFraction);
        expect(beat).toBe(100);

        expect(tickTimes(statusEngine, foe, BALANCE.curseEveryTurns - 1, env)).toBe(0);
        expect(tickTimes(statusEngine, foe, 1, env)).toBe(beat);
        expect(tickTimes(statusEngine, foe, BALANCE.curseEveryTurns, env)).toBe(beat);
        expect(hasStatus(foe, 'curse')).toBe(false);
        expect(foe.stats.hp).toBe(400 - 2 * beat);
    });

    it('a body too small for the share still loses curseMinDamage a beat', () => {
        const { user, foe, statusEngine, env } = cursingPair('Gengar');
        withMaxHp(foe, 3);
        statusEngine.apply(foe, 'curse', undefined, user);
        expect(tickTimes(statusEngine, foe, BALANCE.curseEveryTurns, env)).toBe(BALANCE.curseMinDamage);
        expect(BALANCE.curseMinDamage).toBe(1);
    });

    it('scales the beat by the tick scale inside the beat', () => {
        const { user, foe, statusEngine, env } = cursingPair('Gengar');
        withMaxHp(foe, 400);
        statusEngine.apply(foe, 'curse', undefined, user);
        const halved: StatusTickEnv = { ...env, tickDamageScale: () => 0.5 };
        expect(tickTimes(statusEngine, foe, BALANCE.curseEveryTurns, halved)).toBe(50);
    });

    it('a boss takes one beat at most, capped at curseBossMaxHpFraction of its max HP', () => {
        const curseBoss = (r: number) => {
            const { user, foe, env } = cursingPair('Gengar');
            foe.isBoss = true;
            withMaxHp(foe, 4000);
            const engine = new StatusEngine(() => r);
            engine.apply(foe, 'curse', undefined, user);
            return { foe, engine, env };
        };
        // A long roll (6, halved to 3): one beat, a sixteenth not a quarter.
        const long = curseBoss(PINNED_RANDOM);
        expect(getStatuses(long.foe)[0].turnsLeft).toBe(BALANCE.curseEveryTurns);
        expect(tickTimes(long.engine, long.foe, 10, long.env)).toBe(4000 * BALANCE.curseBossMaxHpFraction);
        expect(hasStatus(long.foe, 'curse')).toBe(false);
        // The longest roll (8, halved to 4) is held to the same one beat.
        const longest = curseBoss(0.999);
        expect(getStatuses(longest.foe)[0].turnsLeft).toBe(BALANCE.curseEveryTurns);
        // A short roll (3, halved to 2) ends before the cadence comes round.
        const short = curseBoss(0);
        expect(tickTimes(short.engine, short.foe, 10, short.env)).toBe(0);
    });

    it('a NON-Ghost user casts the stat trade on itself and pays nothing', () => {
        const { user, foe, context } = cursingPair('Snorlax');
        const hpBefore = user.stats.hp;
        const atkBefore = user.stats.statStages.atk;
        const defBefore = user.stats.statStages.def;
        cast(user, 'Curse', context);
        expect(user.stats.hp).toBe(hpBefore);
        expect(user.stats.statStages.atk).toBeGreaterThan(atkBefore);
        expect(user.stats.statStages.def).toBeGreaterThan(defBefore);
        expect(user.stats.travelSpeed).toBeLessThan(1);
        expect(hasStatus(foe, 'curse')).toBe(false);
    });

    it("a Ghost's Curse with nobody in front fails out loud", () => {
        const user = makeEntity({
            id: 'player',
            speciesName: 'Gengar',
            position: { x: 1, y: 1 },
            isPlayer: true,
            moves: ['Curse'],
        });
        const { context, messages } = makeContext([user]);
        cast(user, 'Curse', context);
        expect(messages).toContain('...but it failed!');
    });
});

describe('Taunt', () => {
    function tauntedPair() {
        const user = makeEntity({
            id: 'enemy-1',
            speciesName: 'Houndour',
            position: { x: 1, y: 1 },
            moves: ['Taunt'],
        });
        const victim = makeEntity({
            id: 'player',
            speciesName: 'Chansey',
            position: { x: 2, y: 1 },
            isPlayer: true,
            moves: ['Tackle', 'Light Screen'],
        });
        return { user, victim, ...makeContext([user, victim]) };
    }

    it('the move lands the state', () => {
        const { user, victim, context } = tauntedPair();
        cast(user, 'Taunt', context);
        expect(hasStatus(victim, 'taunt')).toBe(true);
    });

    it('refuses status moves and permits damaging ones', () => {
        const { victim, statusEngine } = tauntedPair();
        statusEngine.apply(victim, 'taunt');
        expect(tauntBlocksMove(victim, 'Status')).toBe(true);
        expect(tauntBlocksMove(victim, 'Physical')).toBe(false);
        expect(tauntBlocksMove(victim, 'Special')).toBe(false);
        // The regular attack has no move and so no category — never shut.
        expect(tauntBlocksMove(victim, undefined)).toBe(false);
    });

    it('an un-taunted Pokémon is refused nothing', () => {
        const { victim } = tauntedPair();
        expect(tauntBlocksMove(victim, 'Status')).toBe(false);
    });

    it("the AI's move scoring skips what canEntityUseMove refuses", () => {
        // This is the whole Taunt integration: the ONE gate, asked by the
        // picker that was already asking it. Light Screen is the only
        // status move in the kit, and a taunted Chansey must never pick it.
        const { victim, context, statusEngine } = tauntedPair();
        statusEngine.apply(victim, 'taunt');
        const foe = makeEntity({ id: 'enemy-2', speciesName: 'Machop', position: { x: 3, y: 1 } });
        const taunted: TurnEngineContext = {
            ...context,
            getEntityAt: pos =>
                [victim, foe].find(e => e.position.x === pos.x && e.position.y === pos.y),
            canEntityUseMove: (_id, moveName) => moveName !== 'Light Screen',
        };
        setGameplayRng(() => 0.99);
        for (let i = 0; i < 20; i++) {
            expect(EnemyAI.decide(victim, taunted).moveName).not.toBe('Light Screen');
        }
    });

    it('expires after tauntTurns', () => {
        const { victim, statusEngine, env } = tauntedPair();
        statusEngine.apply(victim, 'taunt');
        tickTimes(statusEngine, victim, BALANCE.tauntTurns, env);
        expect(hasStatus(victim, 'taunt')).toBe(false);
    });
});

describe('Encore', () => {
    function encorePair() {
        const user = makeEntity({
            id: 'enemy-1',
            speciesName: 'Igglybuff',
            position: { x: 1, y: 1 },
            moves: ['Encore'],
        });
        const victim = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 2, y: 1 },
            isPlayer: true,
            moves: ['Tackle', 'Karate Chop'],
        });
        return { user, victim, ...makeContext([user, victim]) };
    }

    it('locks the target into the move it last cast', () => {
        const { user, victim, context } = encorePair();
        victim.stats.lastMoveUsed = 'Karate Chop';
        cast(user, 'Encore', context);
        expect(hasStatus(victim, 'encore')).toBe(true);
        expect(encoredMove(victim)).toBe('Karate Chop');
    });

    it('fails against a target that has not cast anything yet', () => {
        const { user, victim, context, messages } = encorePair();
        expect(victim.stats.lastMoveUsed).toBeUndefined();
        cast(user, 'Encore', context);
        expect(hasStatus(victim, 'encore')).toBe(false);
        expect(messages.join(' ')).toMatch(/is unaffected!/);
    });

    it('remembers a cast that MISSED — it repeats what you reached for', () => {
        const { victim, context } = encorePair();
        const dummy = makeEntity({ id: 'enemy-9', speciesName: 'Rattata', position: { x: 9, y: 9 } });
        void dummy;
        // Nothing in range: the move still counts as cast.
        cast(victim, 'Karate Chop', context);
        expect(victim.stats.lastMoveUsed).toBe('Karate Chop');
    });

    it('the regular attack is never remembered as a move', () => {
        const { victim, context } = encorePair();
        victim.stats.lastMoveUsed = 'Karate Chop';
        CombatResolver.resolve(victim, { type: 'attack' }, context);
        expect(victim.stats.lastMoveUsed).toBe('Karate Chop');
    });

    it('expires after encoreTurns', () => {
        const { victim, statusEngine, env } = encorePair();
        statusEngine.apply(victim, 'encore', undefined, undefined, { moveName: 'Tackle' });
        tickTimes(statusEngine, victim, BALANCE.encoreTurns, env);
        expect(hasStatus(victim, 'encore')).toBe(false);
        expect(encoredMove(victim)).toBeNull();
    });
});

describe('Infatuation', () => {
    /** Deterministic gender: a Nidoran♂ is always male, a Nidoran♀ female. */
    function charmPair(userSpecies: string, targetSpecies: string) {
        const user = makeEntity({
            id: 'enemy-1',
            speciesName: userSpecies,
            position: { x: 1, y: 1 },
            moves: ['Attract'],
        });
        const target = makeEntity({
            id: 'player',
            speciesName: targetSpecies,
            position: { x: 2, y: 1 },
            isPlayer: true,
        });
        return { user, target, ...makeContext([user, target]) };
    }

    it('lands on the opposite gender', () => {
        const { user, target, context } = charmPair('Nidoran-M', 'Nidoran-F');
        cast(user, 'Attract', context);
        expect(hasStatus(target, 'infatuation')).toBe(true);
    });

    it('refuses the same gender', () => {
        const { user, target, context, messages } = charmPair('Nidoran-M', 'Nidorino');
        cast(user, 'Attract', context);
        expect(hasStatus(target, 'infatuation')).toBe(false);
        expect(messages.join(' ')).toMatch(/is unaffected!/);
    });

    it('refuses a genderless target — and a genderless charmer', () => {
        const genderless = charmPair('Nidoran-M', 'Magnemite');
        cast(genderless.user, 'Attract', genderless.context);
        expect(hasStatus(genderless.target, 'infatuation')).toBe(false);

        const charmer = charmPair('Magnemite', 'Nidoran-F');
        cast(charmer.user, 'Attract', charmer.context);
        expect(hasStatus(charmer.target, 'infatuation')).toBe(false);
    });

    it('Oblivious refuses it outright', () => {
        const { user, target, context, messages } = charmPair('Nidoran-M', 'Nidoran-F');
        target.stats.ability = 'Oblivious';
        cast(user, 'Attract', context);
        expect(hasStatus(target, 'infatuation')).toBe(false);
        expect(messages.join(' ')).toMatch(/is unaffected!/);
    });

    it('skips infatuationSkipChance of the holder\'s turns', () => {
        const { target } = charmPair('Nidoran-M', 'Nidoran-F');
        const skipping = new StatusEngine(() => BALANCE.infatuationSkipChance - 0.01);
        const acting = new StatusEngine(() => BALANCE.infatuationSkipChance + 0.01);
        target.statuses = [{ type: 'infatuation', turnsLeft: 5 } as EntityStatus];
        expect(skipping.canAct(target)).toBe(false);
        expect(acting.canAct(target)).toBe(true);
    });

    it('a wild spawn gets a gender without drawing from the seeded stream', () => {
        // Same id → same answer, every time, on every client, and the
        // gameplay RNG is never touched (the spec's pinned rng is never
        // consumed by this call).
        const a = makeEntity({ id: 'enemy-rattata-7', speciesName: 'Rattata' });
        const b = makeEntity({ id: 'enemy-rattata-7', speciesName: 'Rattata' });
        expect(genderOf(a)).toBe(genderOf(b));
        expect(genderOf(a)).not.toBeNull();
    });

    it('derived genders are not all the same — the hash actually spreads', () => {
        const genders = new Set(
            Array.from({ length: 40 }, (_, i) =>
                genderOf(makeEntity({ id: `enemy-${i}`, speciesName: 'Rattata' })),
            ),
        );
        expect(genders).toEqual(new Set(['M', 'F']));
    });

    it('a roster gender wins over the derived one', () => {
        const mon = makeEntity({ id: 'player', speciesName: 'Rattata', isPlayer: true });
        mon.stats.gender = 'F';
        expect(genderOf(mon)).toBe('F');
        const other = makeEntity({ id: 'enemy-1', speciesName: 'Rattata' });
        other.stats.gender = 'M';
        expect(isOppositeGender(mon, other)).toBe(true);
    });
});

describe('Decoy', () => {
    function decoyBoard() {
        const caster = makeEntity({
            id: 'player',
            speciesName: 'Ditto',
            position: { x: 1, y: 1 },
            isPlayer: true,
            moves: ['Substitute'],
        });
        return { caster, ...makeContext([caster]) };
    }

    it('stands a body up on the caster\'s side with fixed HP', () => {
        const { caster, context, spawned, messages } = decoyBoard();
        cast(caster, 'Substitute', context);
        expect(spawned).toHaveLength(1);
        const [decoy] = spawned;
        expect(decoy.isDecoy).toBe(true);
        expect(decoy.isAlly).toBe(true);
        expect(decoy.stats.maxHp).toBe(BALANCE.decoyHp);
        expect(messages).toContain('Ditto put up a decoy!');
    });

    it('wears the Substitute 0000 sprite the game already falls back to', () => {
        const decoy = new DecoyEntity('decoy-1', true, { x: 1, y: 1 }, 20);
        expect(decoy.pokemonId).toBe('0000');
        expect(decoy.speciesName).toBe('Substitute');
    });

    it('fails out loud when there is nowhere to stand', () => {
        const caster = makeEntity({
            id: 'player',
            speciesName: 'Ditto',
            isPlayer: true,
            moves: ['Substitute'],
        });
        const { context: base, messages } = makeContext([caster]);
        const noRoom: TurnEngineContext = { ...base, spawnDecoy: () => null };
        cast(caster, 'Substitute', noRoom);
        expect(messages).toContain('...but it failed!');
    });

    it('foes aggro onto the decoy over the real target', () => {
        const foe = makeEntity({
            id: 'enemy-1',
            speciesName: 'Machop',
            position: { x: 5, y: 1 },
            moves: ['Tackle'],
        });
        const leader = makeEntity({
            id: 'player',
            speciesName: 'Ditto',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        // The decoy is FARTHER from the foe than the leader is, so a plain
        // nearest-target AI would walk past it. Aggro means it doesn't.
        const decoy = new DecoyEntity('decoy-player', true, { x: 1, y: 2 }, 20);
        const { context } = makeContext([foe, leader, decoy]);
        const action = EnemyAI.decide(foe, context);
        expect(action.type).toBe('move');
        // Pursuing the decoy means stepping down-and-left, toward (1,2),
        // not straight left toward the leader at (1,1).
        expect(action.targetPosition).toEqual({ x: 4, y: 2 });
    });

    it('is on neither roster — never a party member, never an enemy', () => {
        const grid = new EntityGrid();
        const ally = makeEntity({
            id: 'ally-1',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isAlly: true,
        });
        const enemy = makeEntity({ id: 'enemy-1', speciesName: 'Machop', position: { x: 2, y: 1 } });
        const teamDecoy = new DecoyEntity('decoy-player', true, { x: 3, y: 1 }, 20);
        const foeDecoy = new DecoyEntity('decoy-enemy-1', false, { x: 4, y: 1 }, 20);
        for (const e of [ally, enemy, teamDecoy, foeDecoy]) grid.add(e);

        expect(grid.getAllAllies().map(e => e.id)).toEqual(['ally-1']);
        expect(grid.getAllEnemies().map(e => e.id)).toEqual(['enemy-1']);
        expect(grid.getAllDecoys()).toHaveLength(2);
        // …but both are still standing on the board, which is the point.
        expect(grid.getAt({ x: 3, y: 1 })?.id).toBe('decoy-player');
    });
});

describe('Bind / Wrap constriction', () => {
    function boundPair() {
        const binder = makeEntity({
            id: 'enemy-1',
            speciesName: 'Ekans',
            position: { x: 1, y: 1 },
            moves: ['Wrap'],
        });
        const victim = makeEntity({
            id: 'player',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
            isPlayer: true,
        });
        return { binder, victim, ...makeContext([binder, victim]) };
    }

    it("each half of Wrap remembers the other", () => {
        const { binder, victim, context } = boundPair();
        // Pinned low so the accuracy roll can only hit.
        setGameplayRng(() => 0.01);
        cast(binder, 'Wrap', context);
        expect(statusData(victim, 'wrapped')?.sourceId).toBe(binder.id);
        expect(statusData(binder, 'wrapping')?.sourceId).toBe(victim.id);
    });

    it('squeezes for a share of max HP every bindEveryTurns while the binder stays close', () => {
        const { binder, victim, statusEngine, env } = boundPair();
        victim.stats.maxHp = victim.stats.hp = 320;
        statusEngine.apply(victim, 'immobilized', undefined, binder);
        const beat = Math.floor(320 * BALANCE.bindMaxHpFraction);
        expect(beat).toBe(20);
        expect(tickTimes(statusEngine, victim, BALANCE.bindEveryTurns, env)).toBe(beat);
        expect(tickTimes(statusEngine, victim, BALANCE.bindEveryTurns, env)).toBe(beat);
    });

    it('a body too small for the share is still squeezed for bindMinDamage', () => {
        const { binder, victim, statusEngine, env } = boundPair();
        victim.stats.maxHp = victim.stats.hp = 20;
        statusEngine.apply(victim, 'immobilized', undefined, binder);
        expect(tickTimes(statusEngine, victim, BALANCE.bindEveryTurns, env)).toBe(BALANCE.bindMinDamage);
        // The floor is the old flat squeeze.
        expect(BALANCE.bindMinDamage).toBe(2);
    });

    it('frees the victim the moment the binder walks away', () => {
        const { binder, victim, statusEngine, env, messages } = boundPair();
        statusEngine.apply(victim, 'immobilized', undefined, binder);
        binder.position = { x: 8, y: 8 };
        expect(tickTimes(statusEngine, victim, 1, env, messages)).toBe(0);
        expect(hasStatus(victim, 'immobilized')).toBe(false);
        expect(messages).toContain('Rattata broke free!');
    });

    it('the ABILITY version (Arena Trap, no binder) still just times out', () => {
        const { victim, statusEngine, env } = boundPair();
        // No source: this is what ability-engine applies.
        statusEngine.apply(victim, 'immobilized');
        expect(statusData(victim, 'immobilized')?.sourceId).toBeUndefined();
        expect(tickTimes(statusEngine, victim, 1, env)).toBe(0);
        expect(hasStatus(victim, 'immobilized')).toBe(true);
    });
});

describe('boss caps', () => {
    it('caps every G4b state on a boss', () => {
        const states: StatusType[] = ['curse', 'taunt', 'encore', 'infatuation'];
        for (const state of states) {
            const boss = makeEntity({ id: 'boss-1', speciesName: 'Groudon', isBoss: true });
            const charmer = makeEntity({ id: 'player', speciesName: 'Nidoran-F', isPlayer: true });
            boss.stats.gender = 'M';
            const { statusEngine } = makeContext([boss, charmer]);
            statusEngine.apply(boss, state, undefined, charmer, { moveName: 'Tackle' });
            // Curse is held to its cadence instead: one beat at most.
            const cap = state === 'curse' ? BALANCE.curseEveryTurns : BALANCE.defensiveStatusBossMaxTurns;
            expect(getStatuses(boss)[0]?.turnsLeft, state).toBeLessThanOrEqual(cap);
        }
    });
});

/**
 * The three rules that only exist once a real TurnEngine is holding the
 * pieces: the Taunt gate folded into `canEntityUseMove`, the Encore rewrite,
 * and the Struggle a PP-less lock forces. Same minimal harness as
 * `turn-engine-collapse.spec.ts` — a store stub and a grid, no scene.
 */
describe('the engine-level locks', () => {
    function makeEngine(playerMoves: string[]) {
        const messages: string[] = [];
        const store = {
            inventory: () => [],
            addMessage: pushLog(messages),
            setEndReason: vi.fn(),
            endDungeon: vi.fn(),
            syncEntities: vi.fn(),
            turnNumber: () => 1,
        };
        const grid = new EntityGrid();
        const playerAdapter = makeEntity({
            id: 'player',
            speciesName: 'Chansey',
            isPlayer: true,
            moves: playerMoves,
        });
        grid.add(playerAdapter);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => null } as never,
            playerAdapter as never,
            {} as never,
        );
        const internals = engine as never as {
            ppTracker: { initEntity(id: string, moves: string[]): void; drainPP(id: string, m: string): void };
            applyEncore(e: DungeonEntity, a: { type: string; moveName?: string }): { moveName?: string };
            mustStruggle(e: DungeonEntity, a: { type: string; moveName?: string }): boolean;
        };
        internals.ppTracker.initEntity(playerAdapter.id, playerMoves);
        return { engine, playerAdapter, messages, internals };
    }

    it('Taunt refuses status moves through canEntityUseMove, and only those', () => {
        const { engine, playerAdapter } = makeEngine(['Tackle', 'Light Screen']);
        expect(engine.canEntityUseMove('player', 'Light Screen')).toBe(true);

        playerAdapter.statuses = [{ type: 'taunt', turnsLeft: 5 } as EntityStatus];
        expect(engine.canEntityUseMove('player', 'Light Screen')).toBe(false);
        expect(engine.canEntityUseMove('player', 'Tackle')).toBe(true);
    });

    it('Encore rewrites the chosen move into the lock', () => {
        const { playerAdapter, messages, internals } = makeEngine(['Tackle', 'Karate Chop']);
        playerAdapter.statuses = [
            { type: 'encore', turnsLeft: 3, data: { moveName: 'Karate Chop' } } as EntityStatus,
        ];
        const rewritten = internals.applyEncore(playerAdapter, {
            type: 'attack',
            moveName: 'Tackle',
        });
        expect(rewritten.moveName).toBe('Karate Chop');
        expect(messages).toContain('Chansey must use Karate Chop again!');
    });

    it('Encore never takes the REGULAR attack away', () => {
        const { playerAdapter, internals } = makeEngine(['Tackle', 'Karate Chop']);
        playerAdapter.statuses = [
            { type: 'encore', turnsLeft: 3, data: { moveName: 'Karate Chop' } } as EntityStatus,
        ];
        // No moveName = spacebar. It stays a spacebar swing.
        expect(internals.applyEncore(playerAdapter, { type: 'attack' }).moveName).toBeUndefined();
    });

    it('a PP-less lock is Struggle, even with a full bag of other moves', () => {
        const { playerAdapter, internals } = makeEngine(['Tackle', 'Karate Chop']);
        // Plenty of PP everywhere: no Encore, no Struggle.
        expect(internals.mustStruggle(playerAdapter, { type: 'attack', moveName: 'Tackle' })).toBe(
            false,
        );

        playerAdapter.statuses = [
            { type: 'encore', turnsLeft: 3, data: { moveName: 'Karate Chop' } } as EntityStatus,
        ];
        internals.ppTracker.drainPP('player', 'Karate Chop');
        // Tackle is still fully loaded — and it does not matter.
        expect(internals.mustStruggle(playerAdapter, { type: 'attack', moveName: 'Tackle' })).toBe(
            true,
        );
    });
});

describe('enemy AI scores the utility states', () => {
    /** A hostile `distance` tiles from a foe, with the given kits. */
    function board(distance: number, enemyMoves: string[], foeMoves: string[]) {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Gastly',
            position: { x: 1, y: 1 },
            moves: enemyMoves,
        });
        const player = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 1 + distance, y: 1 },
            isPlayer: true,
            moves: foeMoves,
        });
        return { enemy, player, ...makeContext([enemy, player]) };
    }

    it('reaches for Leech Seed against an unseeded foe', () => {
        const { enemy, context } = board(1, ['Tackle', 'Leech Seed'], ['Karate Chop']);
        setGameplayRng(() => 0.99);
        expect(EnemyAI.decide(enemy, context)).toMatchObject({ moveName: 'Leech Seed' });
    });

    it('never re-seeds a foe that is already seeded', () => {
        const { enemy, player, context, statusEngine } = board(
            1,
            ['Tackle', 'Leech Seed'],
            ['Karate Chop'],
        );
        statusEngine.apply(player, 'leechSeed', undefined, enemy);
        setGameplayRng(() => 0.99);
        expect(EnemyAI.decide(enemy, context).moveName).toBe('Tackle');
    });

    it('Taunt only scores against a foe that HAS a status move to shut', () => {
        setGameplayRng(() => 0.99);
        const withStatus = board(1, ['Tackle', 'Taunt'], ['Karate Chop', 'Growl']);
        expect(EnemyAI.decide(withStatus.enemy, withStatus.context)).toMatchObject({
            moveName: 'Taunt',
        });
        const withoutStatus = board(1, ['Tackle', 'Taunt'], ['Karate Chop']);
        expect(EnemyAI.decide(withoutStatus.enemy, withoutStatus.context).moveName).toBe('Tackle');
    });

    it('Encore only scores against a foe that has cast something', () => {
        setGameplayRng(() => 0.99);
        const fresh = board(1, ['Tackle', 'Encore'], ['Karate Chop']);
        expect(EnemyAI.decide(fresh.enemy, fresh.context).moveName).toBe('Tackle');

        const seen = board(1, ['Tackle', 'Encore'], ['Karate Chop']);
        seen.player.stats.lastMoveUsed = 'Karate Chop';
        expect(EnemyAI.decide(seen.enemy, seen.context)).toMatchObject({ moveName: 'Encore' });
    });

    it('Attract only scores against a foe it could actually charm', () => {
        setGameplayRng(() => 0.99);
        const charmable = board(1, ['Tackle', 'Attract'], ['Karate Chop']);
        charmable.enemy.stats.gender = 'M';
        charmable.player.stats.gender = 'F';
        expect(EnemyAI.decide(charmable.enemy, charmable.context)).toMatchObject({
            moveName: 'Attract',
        });

        const sameGender = board(1, ['Tackle', 'Attract'], ['Karate Chop']);
        sameGender.enemy.stats.gender = 'M';
        sameGender.player.stats.gender = 'M';
        expect(EnemyAI.decide(sameGender.enemy, sameGender.context).moveName).toBe('Tackle');
    });

    it('spends a distant turn putting a decoy up, and never a second one', () => {
        const { enemy, context } = board(4, ['Tackle', 'Substitute'], ['Karate Chop']);
        setGameplayRng(() => 0.01);
        expect(EnemyAI.decide(enemy, context)).toMatchObject({ moveName: 'Substitute' });

        // With one already standing next to it, the turn goes back to closing.
        const standing = board(4, ['Tackle', 'Substitute'], ['Karate Chop']);
        standing.entities.push(
            new DecoyEntity('decoy-enemy-1', false, { x: 1, y: 2 }, 20) as DungeonEntity,
        );
        setGameplayRng(() => 0.01);
        expect(EnemyAI.decide(standing.enemy, standing.context).type).toBe('move');
    });

    it('an enemy carrying none of these draws no extra RNG', () => {
        // The seeded-stream guarantee the combat golden depends on: two
        // identical decisions from the same pinned stream, one with a G4b
        // move in the kit and one without, must not disagree about how much
        // of the stream the OTHER one consumed.
        const draws: number[] = [];
        let n = 0;
        setGameplayRng(() => {
            n += 1;
            draws.push(n);
            return 0.99;
        });
        const plain = board(4, ['Tackle'], ['Karate Chop']);
        EnemyAI.decide(plain.enemy, plain.context);
        expect(draws).toHaveLength(0);
    });
});

describe('an Encore that would have an ally hit a calm shopkeeper', () => {
    const locked = (opts: Partial<Parameters<typeof shopkeeperBoard>[0]> = {}) =>
        shopkeeperBoard({ moves: ['Tackle', 'Blizzard'], ally: { statuses: [encoreOn('Blizzard')] }, ...opts });

    it('is the regular attack on the foe in front, for no PP', async () => {
        const board = locked();
        const pp = board.ppLeft('Blizzard');
        await board.turn({ type: 'attack', moveName: 'Tackle', direction: 'right' });
        expect(board.swings).toEqual([REGULAR_SWING]);
        expect(board.foe.stats.hp).toBeLessThan(900);
        expect(board.keeperHurt()).toBe(false);
        expect(board.ppLeft('Blizzard')).toBe(pp);
    });

    it('is a wait with no foe on the faced tile, the keeper himself included', async () => {
        for (const keeperAt of [{ x: 5, y: 7 }, { x: 6, y: 5 }]) {
            const board = locked({ foeAt: { x: 8, y: 8 }, keeperAt });
            const pp = board.ppLeft('Blizzard');
            await board.turn({ type: 'attack', moveName: 'Tackle', direction: 'right' });
            expect(board.swings).toEqual([]);
            expect(board.keeperHurt()).toBe(false);
            expect(board.ppLeft('Blizzard')).toBe(pp);
        }
    });

    it('fires as before once he is hostile', async () => {
        const board = locked({ keeperCalm: false });
        await board.turn({ type: 'attack', moveName: 'Tackle', direction: 'right' });
        expect(board.swings).toEqual(['Blizzard']);
        expect(board.keeperHurt()).toBe(true);
    });
});
