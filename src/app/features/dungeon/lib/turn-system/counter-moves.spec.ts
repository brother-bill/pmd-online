import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, hasStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BIDE_RELEASE_MULTIPLIER, REACTIVE_STATE_RULES } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The counter moves through the real `CombatResolver` and `StatusEngine`
 * (doc 83 §3.15, `move-rules/counter.ts`), at Explorers of Sky's values:
 * Counter, Payback, Mirror Coat and Metal Burst reflect what their holder
 * survives, Bide, Revenge and Avalanche store it and pay it back doubled,
 * and Assurance and Lash Out are the damage-taken power moves on their
 * rules.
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

/** A fresh holder that cast `name` on a board whose status draws are `roll`. */
function castOn(name: string, roll: () => number): DungeonEntity {
    const { user, context } = duel('Machop', 'Rattata', { roll });
    use(user, name, context);
    return user;
}
