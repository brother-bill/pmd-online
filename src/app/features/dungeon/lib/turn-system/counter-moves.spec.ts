import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { StatusEngine, hasStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BIDE_RELEASE_MULTIPLIER, REACTIVE_STATE_RULES } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog, pushLogKeys } from '../../../../../testing/log-text';
import { KEEPER_AWAY, shopkeeperBoard } from '../../../../../testing/shopkeeper-board';

/**
 * The counter moves through the real `CombatResolver` and `StatusEngine`
 * (doc 83 §3.15, `move-rules/counter.ts`), at Explorers of Sky's values:
 * Counter, Payback, Mirror Coat and Metal Burst reflect what their holder
 * survives, Bide, Revenge and Avalanche store it and pay it back doubled,
 * Shell Trap lays a trap that a physical hit springs, and Assurance and Lash
 * Out are the damage-taken power moves on their rules.
 */

/** Pinned roll: every accuracy check lands, no crit, `chance(p)` is 0.5 < p. */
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
        ...{ beginChainedAttack: () => undefined },
        destroy: () => undefined,
        ...overrides,
    };
}

/** A board with a real StatusEngine on `roll`. */
function makeBoard(entities: DungeonEntity[], roll: () => number = () => PINNED) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(roll);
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
        placeEntity: () => false,
    };
    return { context, messages };
}

function use(user: DungeonEntity, moveName: string | undefined, context: TurnEngineContext, more: Partial<EntityAction> = {}) {
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction, ...more }, context);
}

/**
 * The leader at (1,1) facing right and a wild Pokémon facing it, on (2,1)
 * or `gap` tiles further along the row.
 */
function duel(userSpecies: string, foeSpecies: string, opts: { level?: number; foeLevel?: number; gap?: number; roll?: () => number } = {}) {
    const user = makeEntity({ id: 'player', speciesName: userSpecies, isPlayer: true }, opts.level ?? 20);
    const foe = makeEntity(
        { id: 'enemy-1', speciesName: foeSpecies, position: { x: 1 + (opts.gap ?? 1), y: 1 }, direction: 'left' },
        opts.foeLevel ?? opts.level ?? 20,
    );
    return { user, foe, ...makeBoard([user, foe], opts.roll) };
}

const turnsOf = (entity: DungeonEntity, type: StatusType) => entity.statuses?.find(s => s.type === type)?.turnsLeft;

beforeEach(() => setGameplayRng(() => PINNED));
afterEach(() => resetGameplayRng());

describe('Counter and Payback: the Counter status', () => {
    it.each(['Counter', 'Payback'])('%s lays Counter on the user and hits nobody', name => {
        const { user, foe, context } = duel('Machop', 'Rattata');
        const [cast] = use(user, name, context);
        expect(cast.damage).toBe(0);
        expect(cast.statusApplied).toEqual(['counter']);
        expect(hasStatus(user, 'counter')).toBe(true);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });

    it.each(['Counter', 'Payback'])("%s sends an adjacent foe's physical move back in full", name => {
        const { user, foe, context } = duel('Machop', 'Rattata');
        use(user, name, context);
        const [hit] = use(foe, 'Tackle', context);
        expect(hit.damage).toBeGreaterThan(0);
        expect(user.stats.hp).toBe(user.stats.maxHp - hit.damage);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - hit.damage);
    });

    it('answers the regular attack too, which is physical (EoS)', () => {
        const { user, foe, context } = duel('Machop', 'Rattata');
        use(user, 'Counter', context);
        const [swing] = use(foe, undefined, context);
        expect(swing.damage).toBeGreaterThan(0);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - swing.damage);
    });

    it('answers no special move, and no hit from a foe that is not next to the holder', () => {
        const near = duel('Machop', 'Charmander');
        use(near.user, 'Counter', near.context);
        const [ember] = use(near.foe, 'Ember', near.context);
        expect(ember.damage).toBeGreaterThan(0);
        expect(near.foe.stats.hp).toBe(near.foe.stats.maxHp);

        const far = duel('Machop', 'Bulbasaur', { gap: 3 });
        use(far.user, 'Counter', far.context);
        const [leaf] = use(far.foe, 'Razor Leaf', far.context);
        expect(leaf.damage).toBeGreaterThan(0);
        expect(far.foe.stats.hp).toBe(far.foe.stats.maxHp);
    });

    it('lasts 7 to 12 turns, one draw', () => {
        expect(turnsOf(castOn('Counter', () => 0), 'counter')).toBe(7);
        expect(turnsOf(castOn('Counter', () => 0.999), 'counter')).toBe(12);
        expect(turnsOf(castOn('Payback', () => 0.999), 'counter')).toBe(12);
    });
});

describe('Mirror Coat and Metal Burst', () => {
    it("Mirror Coat sends an adjacent foe's special move back in full, and no physical one", () => {
        const { user, foe, context } = duel('Wobbuffet', 'Charmander');
        use(user, 'Mirror Coat', context);
        use(foe, 'Scratch', context);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
        const [ember] = use(foe, 'Ember', context);
        expect(ember.damage).toBeGreaterThan(0);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - ember.damage);
    });

    it('Mirror Coat lets a special move from range through', () => {
        const { user, foe, context } = duel('Wobbuffet', 'Squirtle', { gap: 3 });
        use(user, 'Mirror Coat', context);
        const [bubble] = use(foe, 'Bubble', context);
        expect(bubble.damage).toBeGreaterThan(0);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });

    it('Metal Burst sends half of any adjacent hit back, the regular attack included', () => {
        const { user, foe, context } = duel('Bronzor', 'Charmander');
        use(user, 'Metal Burst', context);
        const [swing] = use(foe, undefined, context);
        const afterSwing = foe.stats.maxHp - Math.max(1, Math.floor(swing.damage / 2));
        expect(foe.stats.hp).toBe(afterSwing);
        const [ember] = use(foe, 'Ember', context);
        expect(foe.stats.hp).toBe(afterSwing - Math.max(1, Math.floor(ember.damage / 2)));
    });

    it('Mirror Coat lasts 7 to 12 turns and Metal Burst 8 to 11', () => {
        expect(turnsOf(castOn('Mirror Coat', () => 0), 'mirrorCoat')).toBe(REACTIVE_STATE_RULES.mirrorCoat.turns[0]);
        expect(turnsOf(castOn('Mirror Coat', () => 0.999), 'mirrorCoat')).toBe(12);
        expect(turnsOf(castOn('Metal Burst', () => 0), 'metalBurst')).toBe(8);
        expect(turnsOf(castOn('Metal Burst', () => 0.999), 'metalBurst')).toBe(11);
    });

    it('a boss holds any of them for two turns at most', () => {
        const { user, context } = duel('Machop', 'Rattata', { roll: () => 0.999 });
        user.isBoss = true;
        use(user, 'Counter', context);
        expect(turnsOf(user, 'counter')).toBe(2);
    });
});

describe('Bide, Revenge and Avalanche: the Bide wait', () => {
    it.each(['Bide', 'Revenge', 'Avalanche'])('%s stores what the user takes, then pays it back doubled', name => {
        const { user, foe, context, messages } = duel('Snorunt', 'Machop');
        const [wait] = use(user, name, context);
        expect(wait.damage).toBe(0);
        expect(user.stats.charging?.moveName).toBe(name);
        expect(messages.join(' ')).toMatch(/storing energy/i);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);

        const [first] = use(foe, 'Tackle', context);
        const [second] = use(foe, undefined, context);
        const stored = first.damage + second.damage;
        expect(stored).toBeGreaterThan(0);
        expect(user.stats.lastDamageTaken?.bide).toBe(stored);

        user.stats.charging = undefined; // the engine's chargedRelease clears it
        const [release] = use(user, name, context, { chargedRelease: true });
        expect(release.damage).toBe(stored * BIDE_RELEASE_MULTIPLIER);
        expect(foe.stats.hp).toBe(Math.max(0, foe.stats.maxHp - stored * 2));
        expect(user.stats.lastDamageTaken?.bide).toBeUndefined();
    });

    it('a Revenge that took nothing fails its release', () => {
        const { user, foe, context, messages } = duel('Machop', 'Rattata');
        use(user, 'Revenge', context);
        user.stats.charging = undefined;
        expect(use(user, 'Revenge', context, { chargedRelease: true })[0].damage).toBe(0);
        expect(messages.join(' ')).toMatch(/but it failed/i);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });
});

describe('reflected damage at enemy level (the one-shot risk)', () => {
    it("a higher-level holder can send back more than the attacker's whole HP", () => {
        // The risk is a holder with HP to spare and little Defense: a Lv 20
        // Machop's Cross Chop on a Lv 25 Chansey holding Counter is 115 on
        // a 163 HP pool, and Machop has 61 HP. Chansey survives it, and the
        // reflection is the whole hit, with no calc and no tuning layer in
        // between (a level gap the other way only shrinks the hit).
        const { user, foe, context } = duel('Machop', 'Chansey', { level: 20, foeLevel: 25 });
        use(foe, 'Counter', context);
        const [hit] = use(user, 'Cross Chop', context);
        expect(foe.stats.hp).toBeGreaterThan(0);
        expect(hit.damage).toBeGreaterThan(user.stats.maxHp);
        expect(user.stats.hp).toBe(0);
    });

    it('a reflection is bounded by what the holder survived: a knockout sends nothing back', () => {
        const { user, foe, context } = duel('Machop', 'Rattata');
        use(foe, 'Counter', context);
        foe.stats.hp = 1;
        use(user, 'Tackle', context);
        expect(foe.stats.hp).toBe(0);
        expect(user.stats.hp).toBe(user.stats.maxHp);
    });
});

describe('damage-taken power moves', () => {
    it('Assurance doubles on a target at half HP or less (EoS)', () => {
        const full = duel('Sneasel', 'Machop');
        const [fullHit] = use(full.user, 'Assurance', full.context);

        const half = duel('Sneasel', 'Machop');
        half.foe.stats.hp = Math.floor(half.foe.stats.maxHp / 2);
        const [halfHit] = use(half.user, 'Assurance', half.context);

        expect(fullHit.damage).toBeGreaterThan(0);
        expect(halfHit.damage).toBeGreaterThanOrEqual(2 * fullHit.damage - 1);
        expect(halfHit.damage).toBeLessThanOrEqual(2 * fullHit.damage + 1);
    });

    it('Assurance is plain above half HP', () => {
        const full = duel('Sneasel', 'Machop');
        const [fullHit] = use(full.user, 'Assurance', full.context);
        const most = duel('Sneasel', 'Machop');
        most.foe.stats.hp = Math.floor(most.foe.stats.maxHp / 2) + 2;
        const [mostHit] = use(most.user, 'Assurance', most.context);
        expect(mostHit.damage).toBe(fullHit.damage);
    });

    it('Lash Out doubles while any of the user\'s stages is lowered', () => {
        const plain = duel('Sneasel', 'Machop');
        const [plainHit] = use(plain.user, 'Lash Out', plain.context);

        // Defense, which Lash Out's own damage does not read.
        const lowered = duel('Sneasel', 'Machop');
        lowered.user.stats.statStages = { ...lowered.user.stats.statStages, def: 9 };
        const [loweredHit] = use(lowered.user, 'Lash Out', lowered.context);

        expect(plainHit.damage).toBeGreaterThan(0);
        expect(loweredHit.damage).toBeGreaterThanOrEqual(2 * plainHit.damage - 1);
        expect(loweredHit.damage).toBeLessThanOrEqual(2 * plainHit.damage + 1);
    });
});

describe('Shell Trap: a trap that answers a physical hit with a Fire strike (doc 83 §3.15)', () => {
    /**
     * The leader's Turtonator at (1,1), a foe at (2,1), on a board where
     * traps spring (a solo floor) and the springs are recorded.
     */
    function trapBoard(foeSpecies = 'Machop', opts: { trapsSpring?: boolean } = {}) {
        const board = duel('Turtonator', foeSpecies);
        const sprung: [DungeonEntity, StatusType][] = [];
        const context: TurnEngineContext = {
            ...board.context,
            trapsSpring: () => opts.trapsSpring ?? true,
            springTrap: (holder, state) => {
                sprung.push([holder, state]);
            },
        };
        return { ...board, context, sprung };
    }

    it('the cast lays the trap on the user, remembering its move, and hits nobody', () => {
        const { user, foe, context } = trapBoard();
        const [cast] = use(user, 'Shell Trap', context);
        expect(cast.damage).toBe(0);
        expect(cast.statusApplied).toEqual(['shellTrap']);
        expect(user.statuses?.find(s => s.type === 'shellTrap')?.data?.moveName).toBe('Shell Trap');
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });

    it('a physical hit from a foe next to it springs the trap, and sends no flat damage back', () => {
        const { user, foe, context, messages, sprung } = trapBoard();
        use(user, 'Shell Trap', context);
        const [hit] = use(foe, 'Tackle', context);
        expect(hit.damage).toBeGreaterThan(0);
        expect(sprung).toEqual([[user, 'shellTrap']]);
        expect(messages.join(' ')).toMatch(/shell trap went off/i);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });

    it('the regular attack springs it too, which is physical', () => {
        const { user, foe, context, sprung } = trapBoard();
        use(user, 'Shell Trap', context);
        use(foe, undefined, context);
        expect(sprung).toHaveLength(1);
    });

    it('a special hit does not spring it, nor a physical hit from range', () => {
        const near = trapBoard('Charmander');
        use(near.user, 'Shell Trap', near.context);
        const [ember] = use(near.foe, 'Ember', near.context);
        expect(ember.damage).toBeGreaterThan(0);
        expect(near.sprung).toEqual([]);
        expect(hasStatus(near.user, 'shellTrap')).toBe(true);

        const far = duel('Turtonator', 'Cubone', { gap: 3 });
        const sprung: DungeonEntity[] = [];
        const context = { ...far.context, trapsSpring: () => true, springTrap: (holder: DungeonEntity) => void sprung.push(holder) };
        use(far.user, 'Shell Trap', context);
        const [bone] = use(far.foe, 'Bonemerang', context);
        expect(bone.damage).toBeGreaterThan(0);
        expect(sprung).toEqual([]);
    });

    it('sprung, it is a real Fire strike through the calc at every foe around the holder', () => {
        const { user, foe } = duel('Turtonator', 'Machop');
        const second = makeEntity({ id: 'enemy-2', speciesName: 'Machop', position: { x: 1, y: 2 }, direction: 'up' });
        const { context } = makeBoard([user, foe, second]);
        const results = use(user, 'Shell Trap', { ...context, trapsSpring: () => true }, { sprungTrap: true });
        expect(results.map(r => r.targetId).sort()).toEqual(['enemy-1', 'enemy-2']);
        for (const result of results) expect(result.damage).toBeGreaterThan(0);
        expect(foe.stats.hp).toBeLessThan(foe.stats.maxHp);
        expect(second.stats.hp).toBeLessThan(second.stats.maxHp);
        expect(hasStatus(user, 'shellTrap')).toBe(false);
    });

    it('where no trap can be sprung (a party floor, the Colosseum) the cast is that strike on its own turn', () => {
        for (const trapsSpring of [false, undefined]) {
            const board = duel('Turtonator', 'Machop');
            const context = trapsSpring === undefined ? board.context : { ...board.context, trapsSpring: () => trapsSpring };
            const [cast] = use(board.user, 'Shell Trap', context);
            expect(cast.damage).toBeGreaterThan(0);
            expect(hasStatus(board.user, 'shellTrap')).toBe(false);
            expect(board.foe.stats.hp).toBe(Math.max(0, board.foe.stats.maxHp - cast.damage));
        }
    });

    it('the trap ends as its holder\'s next turn starts, saying it never went off', () => {
        const engine = new StatusEngine(() => PINNED);
        const holder = castOn('Shell Trap', () => PINNED, { trapsSpring: () => true });
        expect(turnsOf(holder, 'shellTrap')).toBe(REACTIVE_STATE_RULES.shellTrap.turns[0]);
        const keys: string[] = [];
        expect(engine.canAct(holder, pushLogKeys(keys))).toBe(true);
        expect(hasStatus(holder, 'shellTrap')).toBe(false);
        expect(keys).toEqual(['dungeon.log.status.shellTrap.expired']);
    });

    it('and the floor clock ends it after two turns for a holder that never gets one', () => {
        const engine = new StatusEngine(() => PINNED);
        const holder = castOn('Shell Trap', () => PINNED, { trapsSpring: () => true });
        engine.tick(holder);
        expect(hasStatus(holder, 'shellTrap')).toBe(true);
        engine.tick(holder);
        expect(hasStatus(holder, 'shellTrap')).toBe(false);
    });
});

describe('Shell Trap on the engine (TurnEngine.springTrap, answerTraps)', () => {
    /** A bare engine: the leader's Turtonator, and the bodies given. */
    function makeEngine(leader: DungeonEntity, ...rest: DungeonEntity[]) {
        const keys: string[] = [];
        const logKey = pushLogKeys(keys);
        const store = {
            inventory: () => [],
            addMessage: (key: string, params?: Record<string, unknown>) => logKey(key, params as never),
            setEndReason: vi.fn(),
            endDungeon: vi.fn(),
            syncEntities: vi.fn(),
            setPhase: () => undefined,
            allyTacticFor: () => 'normal' as const,
            dungeonActive: () => true,
            turnNumber: () => 1,
            currentWeather: () => null,
            floorConditions: () => [],
            belly: () => 100,
            phase: () => 'player',
        };
        const grid = new EntityGrid();
        const floor = { getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x < 30 && y < 30 ? { type: 2 } : null) };
        // Whatever else a strike asks the store for (a damage trace, a sync)
        // is a no-op here.
        const quietStore = new Proxy(store, {
            get: (target, key) => (key in target ? target[key as keyof typeof store] : () => undefined),
        });
        const engine = new TurnEngine(quietStore as never, grid, floor as never, leader as never, {} as never);
        (engine as never as { running: boolean }).running = true;
        grid.add(leader);
        for (const other of rest) grid.add(other);
        engine.setEnemies(rest.filter(other => !other.isAlly));
        const strike = (attacker: DungeonEntity, moveName: string | undefined) =>
            (engine as unknown as {
                playCombatStrikes(attacker: DungeonEntity, action: EntityAction, animation: Promise<void>): Promise<void>;
            }).playCombatStrikes(attacker, { type: 'attack', moveName, direction: attacker.direction }, Promise.resolve());
        return { engine, keys, strike };
    }

    function bodies(foeSpecies = 'Machop') {
        const leader = makeEntity({ id: 'player', speciesName: 'Turtonator', isPlayer: true, statuses: [] }, 30);
        const foe = makeEntity({ id: 'enemy-1', speciesName: foeSpecies, position: { x: 2, y: 1 }, direction: 'left', statuses: [] });
        // Room for every hit here to leave both standing.
        for (const body of [leader, foe]) {
            body.stats.maxHp = 900;
            body.stats.hp = 900;
        }
        return { leader, foe };
    }

    it('a foe\'s physical hit springs the leader\'s trap, and the leader answers with Shell Trap at once', async () => {
        const { leader, foe } = bodies();
        const { engine, keys, strike } = makeEngine(leader, foe);
        await strike(leader, 'Shell Trap');
        expect(hasStatus(leader, 'shellTrap')).toBe(true);
        expect(foe.stats.hp).toBe(900);

        await strike(foe, 'Tackle');
        expect(hasStatus(leader, 'shellTrap')).toBe(false);
        expect(keys).toContain('dungeon.log.status.shellTrap.sprung');
        expect(foe.stats.hp).toBeLessThan(900);
        // Spent by the one hit: a second hit springs nothing.
        const after = foe.stats.hp;
        await strike(foe, 'Tackle');
        expect(foe.stats.hp).toBe(after);
        expect(engine.trapsSpring()).toBe(true);
    });

    it('a special hit leaves the trap standing and draws no answer', async () => {
        const { leader, foe } = bodies('Charmander');
        const { keys, strike } = makeEngine(leader, foe);
        await strike(leader, 'Shell Trap');
        await strike(foe, 'Ember');
        expect(hasStatus(leader, 'shellTrap')).toBe(true);
        expect(keys).not.toContain('dungeon.log.status.shellTrap.sprung');
        expect(foe.stats.hp).toBe(900);
    });

    it('a party floor lays no trap: the cast is the strike', async () => {
        const { leader, foe } = bodies();
        const { engine, strike } = makeEngine(leader, foe);
        engine.puppetEnemyPhase = () => false;
        expect(engine.trapsSpring()).toBe(false);
        await strike(leader, 'Shell Trap');
        expect(hasStatus(leader, 'shellTrap')).toBe(false);
        expect(foe.stats.hp).toBeLessThan(900);
    });
});

/** A fresh holder that cast `name` on a board whose status draws are `roll`. */
function castOn(name: string, roll: () => number, more: Partial<TurnEngineContext> = {}): DungeonEntity {
    const { user, context } = duel('Machop', 'Rattata', { roll });
    use(user, name, { ...context, ...more });
    return user;
}

describe('an ally’s Shell Trap beside a calm shopkeeper', () => {
    it.each([
        ['goes off and leaves him unhurt', { x: 4, y: 4 }, true, true],
        ['goes off when he is out of its reach', KEEPER_AWAY, true, true],
        ['goes off at him once he is hostile', { x: 4, y: 4 }, false, true],
    ])('%s', async (_what, keeperAt, keeperCalm, blasts) => {
        const board = shopkeeperBoard({ moves: ['Shell Trap'], keeperAt, keeperCalm });
        await board.strike(board.ally, 'Shell Trap');
        expect(hasStatus(board.ally, 'shellTrap')).toBe(true);
        await board.strike(board.foe, 'Tackle');
        expect(hasStatus(board.ally, 'shellTrap')).toBe(false);
        expect(board.swings).toEqual(blasts ? ['Shell Trap'] : []);
        expect(board.foe.stats.hp < 900).toBe(blasts);
        expect(board.keeperHurt()).toBe(!keeperCalm);
    });
});
