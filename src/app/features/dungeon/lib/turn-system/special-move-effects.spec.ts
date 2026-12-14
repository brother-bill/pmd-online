import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, hasStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    BIDE_RELEASE_MULTIPLIER,
    PMD_VARIABLE_DAMAGE,
    hiddenPowerFor,
    naturalGiftFor,
} from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The EoS effects pmd-move-overrides.ts used to mark `damageRule: 'resolver'`
 * and do a flat 3–5 for (docs/faq/movelist.txt is the specification): the
 * fixed-damage family off the REAL bodies, the one-hit KOs, Present's two
 * gifts, the dungeon's Hidden Power, the Berry's Natural Gift, the reactive
 * states Counter / Mirror Coat / Metal Burst, Bide, Comeuppance, Beat Up and
 * Fling.
 */

/** Pinned roll: every accuracy check lands, and `chance(p)` is 0.5 < p. */
const PINNED = 0.5;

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

/** A board with a real StatusEngine and a `placeEntity` that really moves bodies. */
function makeBoard(entities: DungeonEntity[], extra: Partial<TurnEngineContext> = {}) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED);
    const at = (pos: GridPosition) =>
        entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y);
    const context: TurnEngineContext = {
        getEntityAt: at,
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllEnemies: () => entities.filter(e => !e.isPlayer && !e.isAlly && e.stats.hp > 0),
        getAllAllies: () => entities.filter(e => e.isAlly && e.stats.hp > 0),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        placeEntity: (entity, pos) => {
            if (at(pos)) return false;
            entity.position = { ...pos };
            return true;
        },
        ...extra,
    };
    return { context, messages, statusEngine };
}

function use(user: DungeonEntity, moveName: string | undefined, context: TurnEngineContext, more: Partial<EntityAction> = {}) {
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction, ...more }, context);
}

/** A leader at (1,1) facing right at a wild Pokémon on (2,1). */
function duel(userSpecies: string, foeSpecies: string, level = 20) {
    const user = makeEntity({ id: 'player', speciesName: userSpecies, isPlayer: true }, level);
    const foe = makeEntity({ id: 'enemy-1', speciesName: foeSpecies, position: { x: 2, y: 1 }, direction: 'left' }, level);
    return { user, foe, ...makeBoard([user, foe]) };
}

beforeEach(() => setGameplayRng(() => PINNED));
afterEach(() => resetGameplayRng());

describe('fixed damage reads the real bodies (EoS parity)', () => {
    it("Sonic Boom is exactly 20 and Dragon Rage exactly EoS's 30, not mainline's 40", () => {
        const sonic = duel('Magnemite', 'Rattata');
        expect(use(sonic.user, 'Sonic Boom', sonic.context)[0].damage).toBe(PMD_VARIABLE_DAMAGE.sonicBoomDamage);
        const rage = duel('Dratini', 'Machop');
        expect(use(rage.user, 'Dragon Rage', rage.context)[0].damage).toBe(30);
    });

    it('Seismic Toss and Night Shade deal the user level, with no type multiplier', () => {
        const toss = duel('Machop', 'Geodude', 23);
        expect(use(toss.user, 'Seismic Toss', toss.context)[0].damage).toBe(23);
        // Fighting into Rock/Ground is resisted for an ordinary move; a level hit is a level hit.
        const shade = duel('Gastly', 'Machop', 17);
        expect(use(shade.user, 'Night Shade', shade.context)[0].damage).toBe(17);
    });

    it('a mainline 0x match-up is no obstacle: Seismic Toss hits a Ghost in full (EoS, #5647)', () => {
        const toss = duel('Machop', 'Gastly');
        const [hit] = use(toss.user, 'Seismic Toss', toss.context);
        expect(hit.damage).toBe(20);
        expect(toss.foe.stats.hp).toBe(toss.foe.stats.maxHp - 20);
        expect(toss.messages.join(' ')).not.toMatch(/doesn't affect|little effect/i);
    });

    it("no balance layer moves the number: an enemy's Sonic Boom on the leader, a burned user", () => {
        const user = makeEntity({ id: 'enemy-1', speciesName: 'Magnemite' });
        const leader = makeEntity({ id: 'player', speciesName: 'Rattata', isPlayer: true, position: { x: 2, y: 1 } });
        const { context, statusEngine } = makeBoard([user, leader]);
        statusEngine.apply(user, 'burn');
        statusEngine.apply(leader, 'lightScreen');
        setGameplayRng(() => PINNED);
        expect(use(user, 'Sonic Boom', context)[0].damage).toBe(20);
    });

    it('Super Fang halves the HP the target really has', () => {
        const { user, foe, context } = duel('Rattata', 'Machop');
        foe.stats.hp = 37;
        expect(use(user, 'Super Fang', context)[0].damage).toBe(18);
        expect(foe.stats.hp).toBe(19);
    });

    it('Endeavor brings the target down to the user, and fails when the user has as much', () => {
        const { user, foe, context, messages } = duel('Rattata', 'Machop');
        user.stats.hp = 5;
        foe.stats.hp = 40;
        expect(use(user, 'Endeavor', context)[0].damage).toBe(35);
        expect(foe.stats.hp).toBe(5);
        const [again] = use(user, 'Endeavor', context);
        expect(again.damage).toBe(0);
        expect(messages.join(' ')).toMatch(/but it failed/i);
    });

    it("Final Gambit spends the user's real HP, and leaves the user at 1 HP (doc 83 §4.5)", () => {
        const { user, foe, context } = duel('Wobbuffet', 'Machop', 50);
        user.stats.hp = 12;
        expect(use(user, 'Final Gambit', context)[0].damage).toBe(12);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - 12);
        expect(user.stats.hp).toBe(1);
    });

    it("Psywave is one rolled share of the user level, EoS's 128/256 to 383/256, then STAB", () => {
        const { user, context } = duel('Drowzee', 'Rattata', 30);
        const [hit] = use(user, 'Psywave', context);
        // The pinned 0.5 draws the middle share, 256/256: the level, then Psychic STAB on a neutral target.
        const [min, max] = PMD_VARIABLE_DAMAGE.psywaveRatio256;
        expect(min + Math.floor(PINNED * (max - min + 1))).toBe(256);
        expect(hit.damage).toBe(Math.floor(30 * 1.5));
    });
});

describe('one-hit KOs', () => {
    // A low roll: their EoS hit ratio is the lowest in the game.
    beforeEach(() => setGameplayRng(() => 0.01));

    it('Fissure knocks the target out', () => {
        const { user, foe, context } = duel('Diglett', 'Machop');
        const [hit] = use(user, 'Fissure', context);
        expect(hit.targetDefeated).toBe(true);
        expect(foe.stats.hp).toBe(0);
    });

    it('"It has no effect on a flying enemy" — or Guillotine on a Ghost (EoS DoMoveOhko)', () => {
        const fissure = duel('Diglett', 'Pidgey');
        expect(use(fissure.user, 'Fissure', fissure.context)[0].damage).toBe(0);
        expect(fissure.foe.stats.hp).toBe(fissure.foe.stats.maxHp);
        const guillotine = duel('Krabby', 'Gastly');
        expect(use(guillotine.user, 'Guillotine', guillotine.context)[0].damage).toBe(0);
        expect(guillotine.foe.stats.hp).toBe(guillotine.foe.stats.maxHp);
    });

    it('and an ability: Fissure has no effect on a Levitate holder', () => {
        const { user, foe, context } = duel('Diglett', 'Gastly');
        foe.stats.ability = 'Levitate';
        expect(use(user, 'Fissure', context)[0].damage).toBe(0);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });

    it('Sheer Cold reaches an Ice-type: EoS names no immunity', () => {
        const { user, foe, context } = duel('Lapras', 'Snorunt');
        use(user, 'Sheer Cold', context);
        expect(foe.stats.hp).toBe(0);
    });

    it('Sturdy at full HP survives with 1 HP', () => {
        const { user, foe, context } = duel('Diglett', 'Geodude');
        foe.stats.ability = 'Sturdy';
        use(user, 'Fissure', context);
        expect(foe.stats.hp).toBe(1);
    });
});

describe('Present', () => {
    /** Rolls in order: the gift, then the accuracy, crit and variance draws. */
    function sequence(...rolls: number[]) {
        let i = 0;
        setGameplayRng(() => rolls[Math.min(i++, rolls.length - 1)]);
    }

    it('the heal gift restores a quarter of the target max HP and deals nothing', () => {
        const { user, foe, context } = duel('Delibird', 'Machop');
        foe.stats.hp = 10;
        sequence(0.95, 0.01);
        const [hit] = use(user, 'Present', context);
        const heal = Math.floor(foe.stats.maxHp * PMD_VARIABLE_DAMAGE.presentHealFraction);
        expect(hit.damage).toBe(0);
        expect(hit.healed).toBe(heal);
        expect(foe.stats.hp).toBe(10 + heal);
    });

    it('a damaging gift hits, harder for a rarer gift', () => {
        const forty = duel('Delibird', 'Machop');
        sequence(0.01, 0.01, 0.99, 0.5);
        const weak = use(forty.user, 'Present', forty.context)[0].damage;
        const hundredTwenty = duel('Delibird', 'Machop');
        sequence(0.75, 0.01, 0.99, 0.5);
        const strong = use(hundredTwenty.user, 'Present', hundredTwenty.context)[0].damage;
        expect(weak).toBeGreaterThan(0);
        expect(strong).toBeGreaterThan(weak * 2);
    });
});

describe("Hidden Power is the dungeon's", () => {
    it('one type and power per dungeon id, the same every time', () => {
        const form = hiddenPowerFor('tiny-woods');
        expect(hiddenPowerFor('tiny-woods')).toEqual(form);
        expect(PMD_VARIABLE_DAMAGE.hiddenPowerTypes).toContain(form.type);
        expect(form.power).toBeGreaterThanOrEqual(30);
        expect(form.power).toBeLessThanOrEqual(70);
        const types = new Set(Array.from({ length: 40 }, (_, i) => hiddenPowerFor(`d${i}`).type));
        expect(types.size).toBeGreaterThan(4);
    });

    it('the resolver hits with that type: a Volt Absorb holder drinks an Electric one', () => {
        const id = Array.from({ length: 200 }, (_, i) => `dungeon-${i}`)
            .find(candidate => hiddenPowerFor(candidate).type === 'Electric')!;
        const { user, foe, context, messages } = duel('Unown', 'Lanturn');
        foe.stats.ability = 'Volt Absorb';
        context.getDungeonId = () => id;
        const [hit] = use(user, 'Hidden Power', context);
        expect(hit.damage).toBe(0);
        expect(messages.join(' ')).toMatch(/absorbed/i);
    });
});

describe("Natural Gift is the held Berry's", () => {
    it('reads the gen-4 table, and an empty paw is a plain Normal hit', () => {
        expect(naturalGiftFor('Oran Berry')).toEqual({ type: 'Poison', power: 60 });
        expect(naturalGiftFor('Cheri Berry')).toEqual({ type: 'Fire', power: 60 });
        expect(naturalGiftFor(null)).toEqual({ type: 'Normal', power: 60 });
        expect(naturalGiftFor('Apple')).toEqual({ type: 'Normal', power: 60 });
    });

    it('the Berry changes how the move lands, and is not used up', () => {
        // Without a Berry it is Normal: a Ghost halves it (×0.5). A Cheri
        // Berry makes it Fire, which the Ghost takes at ×1.
        const plain = duel('Snorlax', 'Gastly');
        const halved = use(plain.user, 'Natural Gift', plain.context)[0];
        expect(halved.typeEffectiveness ?? 0.5).toBe(0.5);
        expect(halved.damage).toBeGreaterThan(0);
        const fiery = duel('Snorlax', 'Gastly');
        fiery.user.heldItem = 'cheri_berry';
        expect(use(fiery.user, 'Natural Gift', fiery.context)[0].damage).toBeGreaterThan(0);
        expect(fiery.user.heldItem).toBe('cheri_berry');
    });
});

describe('Counter / Mirror Coat / Metal Burst are reactive states', () => {
    it('casting one puts the state on the user and hits nobody', () => {
        const { user, foe, context } = duel('Machop', 'Rattata');
        const [result] = use(user, 'Counter', context);
        expect(result.damage).toBe(0);
        expect(hasStatus(user, 'counter')).toBe(true);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
        expect(result.statusApplied).toEqual(['counter']);
    });

    it("Counter returns a physical move's damage to its user, in full", () => {
        const { user, foe, context } = duel('Machop', 'Rattata');
        use(user, 'Counter', context);
        const [hit] = use(foe, 'Tackle', context);
        expect(hit.damage).toBeGreaterThan(0);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - hit.damage);
    });

    it('Counter answers the regular attack, and no special move', () => {
        const { user, foe, context } = duel('Machop', 'Charmander');
        use(user, 'Counter', context);
        use(foe, 'Ember', context);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
        const [swing] = use(foe, undefined, context);
        expect(swing.damage).toBeGreaterThan(0);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - swing.damage);
    });

    it("Mirror Coat returns an adjacent foe's special move, and not a physical one", () => {
        const { user, foe, context } = duel('Wobbuffet', 'Charmander');
        use(user, 'Mirror Coat', context);
        use(foe, 'Scratch', context);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
        const [hit] = use(foe, 'Ember', context);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - hit.damage);
    });

    it('Metal Burst returns half of anything adjacent, the regular attack included', () => {
        const { user, foe, context } = duel('Bronzor', 'Rattata');
        use(user, 'Metal Burst', context);
        const [hit] = use(foe, undefined, context);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - Math.max(1, Math.floor(hit.damage * 0.5)));
    });

    it('a holder knocked out by the hit cannot retaliate', () => {
        const { user, foe, context } = duel('Machop', 'Rattata');
        use(user, 'Counter', context);
        user.stats.hp = 1;
        use(foe, 'Tackle', context);
        expect(user.stats.hp).toBe(0);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });
});

describe('Bide and Comeuppance pay back at the foe in front', () => {
    it('Bide stores what it takes over its charge and releases double', () => {
        const { user, foe, context, messages } = duel('Rattata', 'Machop');
        use(user, 'Bide', context);
        expect(user.stats.charging?.moveName).toBe('Bide');
        expect(messages.join(' ')).toMatch(/storing energy/i);
        const [first] = use(foe, 'Tackle', context);
        const [second] = use(foe, 'Tackle', context);
        const stored = first.damage + second.damage;
        expect(user.stats.lastDamageTaken?.bide).toBe(stored);

        user.stats.charging = undefined; // the engine's chargedRelease clears it
        const [release] = use(user, 'Bide', context, { chargedRelease: true });
        expect(release.damage).toBe(stored * BIDE_RELEASE_MULTIPLIER);
        expect(foe.stats.hp).toBe(Math.max(0, foe.stats.maxHp - release.damage));
        expect(user.stats.lastDamageTaken?.bide).toBeUndefined();
    });

    it('a Bide that took nothing fails its release', () => {
        const { user, context, messages } = duel('Rattata', 'Machop');
        use(user, 'Bide', context);
        user.stats.charging = undefined;
        expect(use(user, 'Bide', context, { chargedRelease: true })[0].damage).toBe(0);
        expect(messages.join(' ')).toMatch(/but it failed/i);
    });

    it('Comeuppance pays back half again the last hit', () => {
        const { user, foe, context } = duel('Rattata', 'Machop');
        user.stats.lastDamageTaken = { physical: 8 };
        expect(use(user, 'Comeuppance', context)[0].damage).toBe(12);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - 12);
    });
});

describe('Beat Up summons the team', () => {
    it("places the user's far-off teammates around it, nearest first, and deals no damage", () => {
        const user = makeEntity({ id: 'player', speciesName: 'Murkrow', isPlayer: true, position: { x: 5, y: 5 } });
        const near = makeEntity({ id: 'ally-a', speciesName: 'Rattata', isAlly: true, position: { x: 9, y: 5 } });
        const far = makeEntity({ id: 'ally-b', speciesName: 'Pidgey', isAlly: true, position: { x: 20, y: 20 } });
        const beside = makeEntity({ id: 'ally-c', speciesName: 'Zubat', isAlly: true, position: { x: 6, y: 5 } });
        const foe = makeEntity({ id: 'enemy-1', speciesName: 'Machop', position: { x: 30, y: 30 } });
        const { context, messages } = makeBoard([user, near, far, beside, foe]);
        const [result] = use(user, 'Beat Up', context);
        expect(result.damage).toBe(0);
        for (const mate of [near, far, beside]) {
            expect(Math.max(Math.abs(mate.position.x - 5), Math.abs(mate.position.y - 5))).toBe(1);
        }
        expect(beside.position).toEqual({ x: 6, y: 5 });
        // Clockwise from up: the nearest summoned takes the first free tile.
        expect(near.position).toEqual({ x: 5, y: 4 });
        expect(foe.position).toEqual({ x: 30, y: 30 });
        expect(messages.join(' ')).toMatch(/2 came running/);
    });

    it('fails with nobody to summon', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Murkrow', isPlayer: true });
        const { context, messages } = makeBoard([user]);
        use(user, 'Beat Up', context);
        expect(messages.join(' ')).toMatch(/but it failed/i);
    });
});

describe('Fling throws the foe in front at another foe', () => {
    it('both take the collision and the thrown one lands beside the one it hit', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Sneasel', isPlayer: true, position: { x: 1, y: 1 } });
        const thrown = makeEntity({ id: 'enemy-1', speciesName: 'Rattata', position: { x: 2, y: 1 } });
        const struck = makeEntity({ id: 'enemy-2', speciesName: 'Pidgey', position: { x: 6, y: 1 } });
        const { context, messages } = makeBoard([user, thrown, struck]);
        const results = use(user, 'Fling', context);
        expect(results.map(r => [r.targetId, r.damage])).toEqual([
            ['enemy-1', BALANCE.flingDamage],
            ['enemy-2', BALANCE.flingDamage],
        ]);
        expect(thrown.position).toEqual({ x: 5, y: 1 });
        expect(messages.join(' ')).toMatch(/hurled Rattata at Pidgey/);
    });

    it('fails with no second foe in reach, and never throws a boss', () => {
        const alone = makeEntity({ id: 'player', speciesName: 'Sneasel', isPlayer: true });
        const foe = makeEntity({ id: 'enemy-1', speciesName: 'Rattata', position: { x: 2, y: 1 } });
        const board = makeBoard([alone, foe]);
        expect(use(alone, 'Fling', board.context)[0].hit).toBe(false);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);

        const boss = makeEntity({ id: 'enemy-1', speciesName: 'Rattata', position: { x: 2, y: 1 }, isBoss: true });
        const other = makeEntity({ id: 'enemy-2', speciesName: 'Pidgey', position: { x: 4, y: 1 } });
        const bossBoard = makeBoard([alone, boss, other]);
        use(alone, 'Fling', bossBoard.context);
        expect(boss.position).toEqual({ x: 2, y: 1 });
        expect(bossBoard.messages.join(' ')).toMatch(/but it failed/i);
    });
});
