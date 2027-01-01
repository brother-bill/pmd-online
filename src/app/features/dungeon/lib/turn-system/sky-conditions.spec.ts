import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { EnemyAI } from './enemy-ai';
import { TurnEngine } from './turn-engine';
import { StatusEngine, hasStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { estimateStrike } from './ally-move-scoring';
import { castFails } from './cast-fails';
import { combatSheetOf } from './combat-sheet';
import { statsAfterRebuild, type PartyCarry } from './leader-switch';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { StatusType } from '../../../../shared/types/status';
import { pushLogKeys } from '../../../../../testing/log-text';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';
import { resolvePartyStrike } from './party-strike-resolver';
import { FLOOR_SEED, makeEnemy, partyStrikeWorld } from '../../../../../testing/party-strike.harness';

/**
 * The Explorers of Sky moves that wait on a condition (doc 83 §3.15 and
 * §3.18), through the real `CombatResolver`, `StatusEngine` and, for Snore,
 * `TurnEngine`. Growth's sun doubling is `self-team-moves.spec.ts`'s.
 */

/** Pinned roll: every accuracy check lands, no crit, `chance(p)` is 0.5 < p. */
const PINNED = 0.5;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 30,
): DungeonEntity {
    const body: DungeonEntity = {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        ...{ beginChainedAttack: () => undefined },
        destroy: () => undefined,
        ...overrides,
    };
    // Room for every hit here to leave its target standing, unless a test says otherwise.
    body.stats.maxHp = 900;
    body.stats.hp = 900;
    return body;
}

interface Board {
    context: TurnEngineContext;
    keys: string[];
    status: StatusEngine;
    /** Each body's PP by move: 1 unless a test empties one. */
    pp: Record<string, number>;
}

/** An open board with a real StatusEngine. */
function makeBoard(bodies: DungeonEntity[]): Board {
    const keys: string[] = [];
    const status = new StatusEngine(() => PINNED);
    const pp: Record<string, number> = {};
    const at = (pos: GridPosition) => bodies.find(b => b.stats.hp > 0 && b.position.x === pos.x && b.position.y === pos.y);
    const inside = (pos: GridPosition) => pos.x >= 0 && pos.y >= 0 && pos.x < 12 && pos.y < 12;
    const context: TurnEngineContext = {
        getEntityAt: at,
        canMoveTo: () => true,
        isWalkable: inside,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: pushLogKeys(keys),
        removeEntity: () => undefined,
        getEntitiesById: id => bodies.find(b => b.id === id),
        getAllEnemies: () => bodies.filter(b => !b.isPlayer && !b.isAlly && b.stats.hp > 0),
        getAllAllies: () => bodies.filter(b => b.isAlly && b.stats.hp > 0),
        getTeamLeader: () => bodies.find(b => b.isPlayer),
        getAllCombatants: () => bodies.filter(b => b.stats.hp > 0),
        getRoomIndex: () => 0,
        applyStatusToEntity: (target, type, source, data) => status.apply(target, type, pushLogKeys(keys), source, data),
        cureStatusOnEntity: (target, type) => status.cure(target, type, pushLogKeys(keys)),
        notifyEntityDamaged: () => undefined,
        placeEntity: (body, pos) => {
            if (at(pos)) return false;
            body.position = { ...pos };
            return true;
        },
        movePpFraction: (_body, move) => pp[move] ?? 1,
    };
    return { context, keys, status, pp };
}

/**
 * The leader at (1,1) facing a wild Pokémon on (2,1), with `more` bodies
 * beside them. Sandshrew: no ability of its reads a status or an accuracy roll.
 */
function duel(userSpecies = 'Sandshrew', foeSpecies = 'Chansey', ...more: DungeonEntity[]) {
    const user = makeEntity({ id: 'player', speciesName: userSpecies, isPlayer: true });
    const foe = makeEntity({ id: 'enemy-1', speciesName: foeSpecies, position: { x: 2, y: 1 }, direction: 'left' });
    return { user, foe, ...makeBoard([user, foe, ...more]) };
}

function use(user: DungeonEntity, moveName: string | undefined, context: TurnEngineContext, more: Partial<EntityAction> = {}) {
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction, ...more }, context);
}

const lay = (board: Board, body: DungeonEntity, status: StatusType) => {
    expect(board.status.apply(body, status)).toBe(true);
};

/** The damage of one use, with `ready` run on a fresh duel first. */
function damageOf(moveName: string, ready: (d: ReturnType<typeof duel>) => void = () => undefined): number {
    const d = duel();
    ready(d);
    return use(d.user, moveName, d.context).reduce((sum, r) => sum + r.damage, 0);
}

const ratio = (a: number, b: number) => Math.round((a / b) * 100) / 100;

beforeEach(() => setGameplayRng(() => PINNED));
afterEach(() => resetGameplayRng());

describe('Rage: Enraged', () => {
    it('enrages its user for 4 to 9 turns and strikes nobody', () => {
        const d = duel();
        use(d.user, 'Rage', d.context);
        const held = d.user.statuses?.find(s => s.type === 'enraged');
        expect(held?.turnsLeft).toBeGreaterThanOrEqual(4);
        expect(held?.turnsLeft).toBeLessThanOrEqual(9);
        expect(d.foe.stats.hp).toBe(900);
    });

    it('raises Attack one stage for each hit, a special one from range included', () => {
        const d = duel('Machop', 'Charmander');
        use(d.user, 'Rage', d.context);
        const [tackle] = use(d.foe, 'Tackle', d.context);
        expect(d.user.stats.statStages.atk).toBe(11);
        // The rise rides the hit, so the body's other copies raise it too.
        expect(tackle.boostDeltas).toEqual({ atk: 1 });
        d.foe.position = { x: 5, y: 1 };
        use(d.foe, 'Flamethrower', d.context);
        expect(d.user.stats.statStages.atk).toBe(12);
    });

    it('rises for damage no hit deals, and not once the rage is over', () => {
        const d = duel();
        use(d.user, 'Rage', d.context);
        CombatResolver.enrageUnreported(d.user, d.context);
        expect(d.user.stats.statStages.atk).toBe(11);
        d.status.cure(d.user, 'enraged');
        CombatResolver.enrageUnreported(d.user, d.context);
        expect(d.user.stats.statStages.atk).toBe(11);
    });
});

describe('Pursuit: the Counter status', () => {
    it('sends an adjacent foe’s physical hit back in full', () => {
        const d = duel();
        use(d.user, 'Pursuit', d.context);
        expect(hasStatus(d.user, 'counter')).toBe(true);
        const [hit] = use(d.foe, 'Tackle', d.context);
        expect(hit.damage).toBeGreaterThan(0);
        expect(d.foe.stats.hp).toBe(900 - hit.damage);
    });
});

describe('Dream Eater: a sleeping target only', () => {
    it.each(['sleep', 'napping', 'nightmare'] as const)('hits a target in %s and heals half of it', state => {
        const d = duel('Gengar');
        lay(d, d.foe, state);
        d.user.stats.hp = 100;
        const [hit] = use(d.user, 'Dream Eater', d.context);
        expect(hit.damage).toBeGreaterThan(20);
        expect(d.user.stats.hp).toBe(100 + Math.floor(hit.damage / 2));
    });

    it('has no effect on a target that is awake', () => {
        const d = duel('Gengar');
        d.user.stats.hp = 100;
        const [miss] = use(d.user, 'Dream Eater', d.context);
        expect(miss).toMatchObject({ hit: false, damage: 0 });
        expect(d.keys).toContain('dungeon.log.combat.no-effect');
        expect([d.user.stats.hp, d.foe.stats.hp]).toEqual([100, 900]);
    });
});

describe('Captivate: the opposite gender only', () => {
    /** One Captivate from `user` on `foe`: the hit and the Sp. Atk stage it leaves (10 is neutral). */
    function captivate(user: string, foe: string, ready: (d: ReturnType<typeof duel>) => void = () => undefined) {
        const d = duel(user, foe);
        ready(d);
        const [hit] = use(d.user, 'Captivate', d.context);
        return { hit, keys: d.keys, spAtk: d.foe.stats.statStages.spAtk };
    }

    it.each([
        ['Nidoran-M', 'Nidoran-F'],
        ['Nidoran-F', 'Nidoran-M'],
    ])('lowers Sp. Atk two steps: %s on %s', (user, foe) => {
        const { hit, keys, spAtk } = captivate(user, foe);
        expect(spAtk).toBe(8);
        expect(hit).toMatchObject({ hit: true, boostDeltas: { spAtk: -2 } });
        expect(keys).not.toContain('dungeon.log.combat.no-effect');
    });

    it.each([
        ['the same gender, male', 'Nidoran-M', 'Nidorino'],
        ['the same gender, female', 'Nidoran-F', 'Nidorina'],
        ['a genderless target', 'Nidoran-M', 'Magnemite'],
        ['a genderless user', 'Magnemite', 'Nidoran-F'],
        ['genderless on both sides', 'Magnemite', 'Magnemite'],
    ])('has no effect, and says so: %s', (_case, user, foe) => {
        const { hit, keys, spAtk } = captivate(user, foe);
        expect(spAtk).toBe(10);
        expect(hit).toMatchObject({ hit: false, damage: 0 });
        expect(keys).toContain('dungeon.log.combat.no-effect');
    });

    it('reads the gender a body carries, not only its species', () => {
        const genders = (user: 'M' | 'F', foe: 'M' | 'F') =>
            captivate('Sandshrew', 'Sandshrew', d => {
                d.user.stats.gender = user;
                d.foe.stats.gender = foe;
            }).spAtk;
        expect([genders('M', 'F'), genders('F', 'M')]).toEqual([8, 8]);
        expect([genders('M', 'M'), genders('F', 'F')]).toEqual([10, 10]);
    });

    it('does nothing to Oblivious, unless a Mold Breaker uses it', () => {
        const oblivious = (d: ReturnType<typeof duel>) => void (d.foe.stats.ability = 'Oblivious');
        expect(captivate('Nidoran-M', 'Nidoran-F', oblivious).spAtk).toBe(10);
        expect(captivate('Nidoran-M', 'Nidoran-F', d => {
            oblivious(d);
            d.user.stats.ability = 'Mold Breaker';
        }).spAtk).toBe(8);
    });
});

describe.each(['Rollout', 'Ice Ball'])('%s: until a miss, five at most, harder each time', name => {
    it('strikes five times in one use, the fifth at about 1.4 times the first', () => {
        const d = duel();
        const hits = use(d.user, name, d.context).map(r => r.damage);
        expect(hits).toHaveLength(5);
        for (let i = 1; i < hits.length; i++) expect(hits[i]).toBeGreaterThanOrEqual(hits[i - 1]);
        expect(hits[4] / hits[0]).toBeGreaterThan(1.25);
        expect(hits[4] / hits[0]).toBeLessThan(1.5);
    });

    it('strikes at 20 power, two thirds of the dex’s', () => {
        expect(getPMDMove(name).basePower).toBe(20);
    });

    it('ends at the first miss', () => {
        const d = duel();
        let strikes = 0;
        for (const strike of CombatResolver.strikes(d.user, { type: 'attack', moveName: name, direction: 'right' }, d.context)) {
            // The third strike's accuracy roll fails.
            setGameplayRng(() => (strikes === 2 ? 0.999 : PINNED));
            strike();
            strikes++;
        }
        expect(strikes).toBe(3);
    });
});

describe('Skull Bash: its user’s Defense while it charges', () => {
    it('takes a physical hit one Defense step better on the charge turn, and only then', () => {
        const hitOn = (ready: (d: ReturnType<typeof duel>) => void, moveName: string) => {
            const d = duel('Machop', 'Charizard');
            ready(d);
            const [hit] = use(d.foe, moveName, d.context);
            return { damage: hit.damage, d };
        };
        const plain = hitOn(() => undefined, 'Slash').damage;
        const charging = hitOn(d => void use(d.user, 'Skull Bash', d.context), 'Slash');
        const defended = hitOn(d => void (d.user.stats.statStages.def = 11), 'Slash').damage;
        expect(charging.damage).toBeLessThan(plain);
        expect(charging.damage).toBe(defended);
        // No stage is left behind, and a special hit is not softened.
        expect(charging.d.user.stats.statStages.def).toBe(10);
        expect(hitOn(d => void use(d.user, 'Skull Bash', d.context), 'Flamethrower').damage).toBe(
            hitOn(() => undefined, 'Flamethrower').damage,
        );
    });
});

describe('Vital Throw: throws whoever strikes it', () => {
    const second = () => makeEntity({ id: 'enemy-2', speciesName: 'Rattata', position: { x: 5, y: 1 } });

    it('readies its user for 15 to 19 turns and strikes nobody', () => {
        const d = duel();
        use(d.user, 'Vital Throw', d.context);
        const held = d.user.statuses?.find(s => s.type === 'vitalThrow');
        expect(held?.turnsLeft).toBeGreaterThanOrEqual(15);
        expect(held?.turnsLeft).toBeLessThanOrEqual(19);
        expect(d.foe.stats.hp).toBe(900);
    });

    it('throws an adjacent physical attacker into another foe, hurting both, and stays ready', () => {
        const other = second();
        const d = duel('Machop', 'Chansey', other);
        use(d.user, 'Vital Throw', d.context);
        const [tackle] = use(d.foe, 'Tackle', d.context);
        // The hit is drawn from the tile it was struck from.
        expect(tackle.attackerPosition).toEqual({ x: 2, y: 1 });
        expect(d.foe.stats.hp).toBe(900 - BALANCE.flingDamage);
        expect(other.stats.hp).toBe(900 - BALANCE.flingDamage);
        expect(Math.abs(d.foe.position.x - other.position.x)).toBeLessThanOrEqual(1);
        expect(d.foe.position).not.toEqual({ x: 2, y: 1 });
        expect(d.keys).toContain('dungeon.log.combat.flung');
        expect(hasStatus(d.user, 'vitalThrow')).toBe(true);
    });

    it('throws an attacker clear, unhurt, with nobody to throw it at', () => {
        const d = duel();
        use(d.user, 'Vital Throw', d.context);
        use(d.foe, undefined, d.context);
        expect(d.foe.position).not.toEqual({ x: 2, y: 1 });
        expect(d.foe.stats.hp).toBe(900);
        expect(d.keys).toContain('dungeon.log.status.vitalThrow.thrown');
    });

    it('a thrown attacker does not finish its multi-hit move', () => {
        const d = duel('Machop', 'Chansey', second());
        use(d.user, 'Vital Throw', d.context);
        expect(use(d.foe, 'Double Kick', d.context)).toHaveLength(1);
    });

    it('lets a special move, a boss, and a player’s Pokémon on a party floor stand', () => {
        const stays = (ready: (d: ReturnType<typeof duel>) => void, moveName: string, context: Partial<TurnEngineContext> = {}) => {
            const d = duel('Machop', 'Charmander', second());
            use(d.user, 'Vital Throw', d.context);
            ready(d);
            use(d.foe, moveName, { ...d.context, ...context });
            return [d.foe.position, d.foe.stats.hp];
        };
        expect(stays(() => undefined, 'Ember')).toEqual([{ x: 2, y: 1 }, 900]);
        expect(stays(d => void (d.foe.isBoss = true), 'Scratch')).toEqual([{ x: 2, y: 1 }, 900]);

        const d = duel();
        lay(d, d.foe, 'vitalThrow');
        use(d.user, 'Tackle', { ...d.context, partyFloor: () => true });
        expect(d.user.position).toEqual({ x: 1, y: 1 });
    });
});

describe('False Swipe: leaves 1 HP', () => {
    it('never knocks out, and the partner scorer counts no knockout', () => {
        const d = duel();
        d.foe.stats.hp = 3;
        const [hit] = use(d.user, 'False Swipe', d.context);
        expect(hit).toMatchObject({ damage: 2, targetDefeated: false });
        expect(d.foe.stats.hp).toBe(1);
        const [again] = use(d.user, 'False Swipe', d.context);
        expect(again.damage).toBe(0);
        expect(d.foe.stats.hp).toBe(1);
        d.foe.stats.hp = 3;
        expect(estimateStrike(d.user, d.foe, 'False Swipe', d.context)!.landed).toBe(2);
    });
});

describe('Facade: double with a status', () => {
    it.each(['poison', 'badPoison', 'paralysis'] as const)('doubles while its user has %s', state => {
        expect(ratio(damageOf('Facade', d => lay(d, d.user, state)), damageOf('Facade'))).toBeCloseTo(2, 1);
    });

    it('doubles a burned user’s hit on top of the burn’s own cut', () => {
        const burned = damageOf('Facade', d => lay(d, d.user, 'burn'));
        expect(ratio(burned, damageOf('Facade'))).toBeCloseTo(2 * BALANCE.burnDamageScalar, 1);
    });

    it('is plain for any other status', () => {
        expect(damageOf('Facade', d => lay(d, d.user, 'confusion'))).toBe(damageOf('Facade'));
    });
});

describe('Wake-Up Slap and Smelling Salts: double, then the cure', () => {
    it.each([
        ['Wake-Up Slap', 'sleep'],
        ['Wake-Up Slap', 'napping'],
        ['Wake-Up Slap', 'nightmare'],
        ['Smelling Salts', 'paralysis'],
    ] as const)('%s hits a target in %s twice as hard and takes it off', (name, state) => {
        const d = duel();
        lay(d, d.foe, state);
        const [hit] = use(d.user, name, d.context);
        expect(ratio(hit.damage, damageOf(name))).toBeCloseTo(2, 1);
        expect(hasStatus(d.foe, state)).toBe(false);
        // On the wire, so every copy of the target loses it too.
        expect(hit.cured).toEqual([state]);
    });

    it('a miss lifts nothing', () => {
        const d = duel();
        lay(d, d.foe, 'sleep');
        setGameplayRng(() => 0.9999);
        d.user.stats.statStages.accuracy = 0;
        const [miss] = use(d.user, 'Wake-Up Slap', d.context);
        expect(miss.hit).toBe(false);
        expect(hasStatus(d.foe, 'sleep')).toBe(true);
    });
});

describe('Last Resort: once each other move has been used', () => {
    const MOVES = ['Last Resort', 'Tackle', 'Growl', 'Pound'];
    /** A duel whose user has cast `used` through the resolver, then its Last Resort. */
    function after(used: (string | undefined)[], more: Partial<EntityAction> = {}) {
        const d = duel();
        d.user.moves = [...MOVES];
        for (const move of used) use(d.user, move, d.context, more);
        d.foe.stats.hp = 900;
        d.foe.stats.statStages = createEntityStats('Chansey', 30).statStages;
        const [hit] = use(d.user, 'Last Resort', d.context);
        return { ...d, hit };
    }

    it('fails while one other move is unused, and works once all are', () => {
        const early = after(['Tackle', 'Growl']);
        expect(early.hit).toMatchObject({ hit: false, damage: 0 });
        expect(early.keys).toContain('dungeon.log.combat.failed');
        expect(castFails(early.user, 'Last Resort', early.context)).toBe(true);
        expect(after(['Tackle', 'Growl', 'Pound']).hit.damage).toBeGreaterThan(0);
    });

    it('PP has no say: every other move at 0 PP but unused still fails, and nothing raises its power', () => {
        const d = duel();
        d.user.moves = [...MOVES];
        for (const move of MOVES.slice(1)) d.pp[move] = 0;
        expect(use(d.user, 'Last Resort', d.context)[0].damage).toBe(0);
        d.user.stats.movesUsed = MOVES.slice(1);
        expect(use(d.user, 'Last Resort', d.context)[0].damage).toBe(after(['Tackle', 'Growl', 'Pound']).hit.damage);
    });

    it('a miss counts as a use; the regular attack, a called move and Last Resort itself do not', () => {
        const d = duel();
        d.user.moves = [...MOVES];
        d.user.stats.statStages.accuracy = 0;
        setGameplayRng(() => 0.9999);
        expect(use(d.user, 'Tackle', d.context)[0].hit).toBe(false);
        expect(d.user.stats.movesUsed).toEqual(['Tackle']);
        use(d.user, undefined, d.context);
        use(d.user, 'Pound', d.context, { calledMove: true });
        expect(d.user.stats.movesUsed).toEqual(['Tackle']);
        d.user.moves = ['Last Resort'];
        expect(castFails(d.user, 'Last Resort', d.context)).toBe(true);
    });

    it('a move learned on the floor has to be used too', () => {
        const d = after(['Tackle', 'Growl', 'Pound']);
        d.user.moves = ['Last Resort', 'Tackle', 'Growl', 'Scratch'];
        expect(castFails(d.user, 'Last Resort', d.context)).toBe(true);
    });

    it('starts again on a new floor, and a leader switch (the same floor) keeps it', () => {
        const { user } = after(['Tackle', 'Growl', 'Pound']);
        expect(statsAfterRebuild({ stats: user.stats } as PartyCarry).movesUsed).toBeUndefined();
        const switched = statsAfterRebuild({ stats: user.stats, board: { position: { x: 1, y: 1 } } } as PartyCarry);
        expect(switched.movesUsed).toEqual(user.stats.movesUsed);
    });
});

describe('Snore: a sleeper’s answer', () => {
    /** A bare engine over the leader and a foe, the sleeper's moves in the PP tracker. */
    function makeEngine(leader: DungeonEntity, ...foes: DungeonEntity[]) {
        const keys: string[] = [];
        const logKey = pushLogKeys(keys);
        const store = {
            inventory: () => [],
            addMessage: (key: string, params?: Record<string, unknown>) => logKey(key, params as never),
            setPhase: () => undefined,
            allyTacticFor: () => 'normal' as const,
            isAllyMoveOff: () => false,
            dungeonActive: () => true,
            turnNumber: () => 1,
            currentWeather: () => null,
            floorConditions: () => [],
            belly: () => 100,
            phase: () => 'player',
        };
        const quietStore = new Proxy(store, {
            get: (target, key) => (key in target ? target[key as keyof typeof store] : () => undefined),
        });
        const grid = new EntityGrid();
        const floor = { getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x < 30 && y < 30 ? { type: 2 } : null) };
        const engine = new TurnEngine(quietStore as never, grid, floor as never, leader as never, {} as never);
        const inner = engine as unknown as {
            running: boolean;
            ppTracker: { initEntity(id: string, moves: string[]): void; canUseMove(id: string, move: string): boolean; deductPP(id: string, move: string): boolean };
            statusEngine: StatusEngine;
            playCombatStrikes(attacker: DungeonEntity, action: EntityAction, animation: Promise<void>): Promise<void>;
        };
        inner.running = true;
        for (const body of [leader, ...foes]) {
            grid.add(body);
            inner.ppTracker.initEntity(body.id, body.moves);
        }
        engine.setEnemies(foes);
        const strike = (attacker: DungeonEntity, moveName: string) =>
            inner.playCombatStrikes(attacker, { type: 'attack', moveName, direction: attacker.direction }, Promise.resolve());
        return { engine, keys, inner, strike };
    }

    function sleepers() {
        const leader = makeEntity({ id: 'player', speciesName: 'Snorlax', isPlayer: true, direction: 'up', moves: ['Snore', 'Tackle'] });
        const foe = makeEntity({ id: 'enemy-1', speciesName: 'Machop', position: { x: 2, y: 1 }, direction: 'left' });
        return { leader, foe };
    }

    it('answers the foe that strikes it, for its own PP, and sleeps on', async () => {
        const { leader, foe } = sleepers();
        const { inner, strike } = makeEngine(leader, foe);
        // A nightmare: no hit wakes it, so nothing here rests on the wake roll.
        inner.statusEngine.apply(leader, 'nightmare');
        await strike(foe, 'Tackle');
        expect(foe.stats.hp).toBeLessThan(900);
        expect(leader.direction).toBe('right');
        expect(hasStatus(leader, 'nightmare')).toBe(true);

        while (inner.ppTracker.deductPP('player', 'Snore'));
        const after = foe.stats.hp;
        await strike(foe, 'Tackle');
        expect(foe.stats.hp).toBe(after);
    });

    it('answers every foe beside it, not only the one that struck (owner 2026-12-31)', async () => {
        const { leader, foe } = sleepers();
        const behind = makeEntity({ id: 'enemy-2', speciesName: 'Machop', position: { x: 0, y: 1 }, direction: 'right' });
        const { inner, strike } = makeEngine(leader, foe, behind);
        inner.statusEngine.apply(leader, 'nightmare');
        await strike(foe, 'Tackle');
        expect(foe.stats.hp).toBeLessThan(900);
        expect(behind.stats.hp).toBeLessThan(900);
    });

    it('fails when its user is awake, and an awake sleeper answers nothing', async () => {
        const { leader, foe } = sleepers();
        leader.direction = 'right';
        const { keys, strike } = makeEngine(leader, foe);
        await strike(foe, 'Tackle');
        await strike(leader, 'Snore');
        expect(foe.stats.hp).toBe(900);
        expect(keys).toContain('dungeon.log.combat.failed');
    });

    it('is the plain strike where nobody can strike out of turn (a party floor)', async () => {
        const { leader, foe } = sleepers();
        leader.direction = 'right';
        const { engine, strike } = makeEngine(leader, foe);
        engine.puppetEnemyPhase = () => false;
        await strike(leader, 'Snore');
        expect(foe.stats.hp).toBeLessThan(900);
    });
});

describe('on a shared floor the host resolves a teammate’s conditions', () => {
    const SHEET: CombatSheet = {
        species: 'Donphan',
        level: 30,
        hp: 90,
        maxHp: 90,
        statuses: [],
        statStages: {},
        gender: 'M',
        travelSpeed: 1,
        moves: ['Last Resort', 'Tackle', 'Wake-Up Slap'],
        moveLinks: [false, false],
    };

    function hosted(sheet: Partial<CombatSheet>, moveName: string, status?: StatusType) {
        const world = partyStrikeWorld({ ...SHEET, ...sheet });
        const foe = makeEnemy('enemy-0', 'Chansey', { x: 3, y: 2 }, 30);
        foe.stats.hp = foe.stats.maxHp = 10_000;
        world.enemies.splice(0, world.enemies.length, foe);
        if (status) foe.statuses = [{ type: status, turnsLeft: 5, data: {} }];
        const outcome = resolvePartyStrike(world.ctx, world.mirror, { moveName, direction: 'right' }, { floorSeed: FLOOR_SEED, seq: 1 });
        return { foe, hits: outcome.strikes.flatMap(strike => strike.hits), damage: 10_000 - foe.stats.hp };
    }
    it('Last Resort reads the moves the strike’s sheet says were used, through the parser', () => {
        expect(hosted({ movesUsed: ['Tackle'] }, 'Last Resort').damage).toBe(0);
        expect(hosted({ movesUsed: ['Tackle', 'Wake-Up Slap'] }, 'Last Resort').damage).toBeGreaterThan(0);

        const owner = makeEntity({ id: 'p', speciesName: 'Donphan', moves: ['Last Resort', 'Tackle'] });
        expect(combatSheetOf(owner).movesUsed).toBeUndefined();
        // One it has since forgotten stays home.
        owner.stats.movesUsed = ['Pound', 'Tackle'];
        expect(parseCombatSheet(combatSheetOf(owner))?.movesUsed).toEqual(['Tackle']);
        expect(parseCombatSheet({ ...SHEET, movesUsed: 'Tackle' })).toBeNull();
    });

    it('a woken target and an Enraged one’s rise ride the hit to every copy', () => {
        expect(hosted({}, 'Wake-Up Slap', 'nightmare').hits[0]).toMatchObject({ cured: ['nightmare'] });
        const enraged = hosted({}, 'Tackle', 'enraged');
        expect(enraged.foe.stats.statStages.atk).toBe(11);
        expect(enraged.hits[0]).toMatchObject({ boosts: { atk: 1 } });
    });
});

describe('the enemy AI leaves a move that would fail alone', () => {
    const decide = (moves: string[], ready: (d: ReturnType<typeof duel>) => void = () => undefined, more: Partial<TurnEngineContext> = {}) => {
        const d = duel();
        d.foe.moves = moves;
        ready(d);
        const chosen = new Set<string | undefined>();
        for (let i = 0; i < 40; i++) {
            setGameplayRng(() => (i + 0.5) / 40);
            chosen.add(EnemyAI.decide(d.foe, { ...d.context, getDungeonLevel: () => 99, ...more }).moveName);
        }
        return chosen;
    };

    it('Dream Eater waits for a sleeper, Last Resort for its other moves, Snore for its own sleep', () => {
        expect(decide(['Dream Eater'])).not.toContain('Dream Eater');
        expect(decide(['Dream Eater'], d => lay(d, d.user, 'sleep'))).toContain('Dream Eater');
        expect(decide(['Last Resort', 'Growl'])).not.toContain('Last Resort');
        expect(decide(['Last Resort', 'Growl'], d => void (d.foe.stats.movesUsed = ['Growl']))).toContain('Last Resort');
        expect(decide(['Snore'], undefined, { trapsSpring: () => true })).not.toContain('Snore');
        expect(decide(['Snore'])).toContain('Snore');
    });

    it('Captivate waits for a foe of the opposite gender', () => {
        const facing = (user: 'M' | 'F', foe: 'M' | 'F') =>
            decide(['Captivate', 'Tackle'], d => {
                d.user.stats.gender = user;
                d.foe.stats.gender = foe;
            });
        expect(facing('F', 'M')).toContain('Captivate');
        expect(facing('M', 'M')).not.toContain('Captivate');
    });

    it('a partner does not offer it either', () => {
        const offered = (foe: 'M' | 'F') => {
            const ally = makeEntity({ id: 'ally-1', speciesName: 'Sandshrew', isAlly: true, position: { x: 1, y: 2 }, moves: ['Captivate', 'Tackle'] });
            const d = duel('Sandshrew', 'Sandshrew', ally);
            ally.stats.gender = 'M';
            d.foe.stats.gender = foe;
            const chosen = new Set<string | undefined>();
            for (let i = 0; i < 40; i++) {
                setGameplayRng(() => (i + 0.5) / 40);
                chosen.add(EnemyAI.decide(ally, { ...d.context, getDungeonLevel: () => 99 }).moveName);
            }
            return chosen;
        };
        expect(offered('F')).toContain('Captivate');
        expect(offered('M')).not.toContain('Captivate');
    });
});
