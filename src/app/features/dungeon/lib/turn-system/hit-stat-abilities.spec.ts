import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import { abilityBlocksStatus } from './ability-engine';
import { estimateStrike } from './ally-move-scoring';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Stat changes when hit (#6486, part 8): Weak Armor, Stamina, Wind Rider,
 * Rattled, Thermal Exchange, Water Compaction, Cotton Down, Gooey, Tangling Hair,
 * Justified, Steam Engine, Anger Shell and Berserk, one `hitStatChange`
 * kind read in `reactToHit` on a hit the holder survives, and Wind Rider's
 * where its immunity turns the wind move away.
 */

/** Math.random pinned to 0.5: the moves hit, no crit at the base rate. */
const PINNED_RANDOM = 0.5;

/** One main-series stage on the engine's 0–20 scale. */
const STAGE = BALANCE.pmdStagesPerMainlineStage;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side, ability?: string, y = 5): DungeonEntity {
    const stats = createEntityStats(speciesName, 20);
    if (ability) {
        stats.ability = ability;
        delete stats.secondAbility;
    } else {
        // A body with no ability that reacts: the subject is the holder's.
        stats.ability = 'Synchronize';
        delete stats.secondAbility;
    }
    // Room for any hit here to leave it standing.
    stats.maxHp = 500;
    stats.hp = 500;
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const reported: { id: string; boosts: Record<string, number> }[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    statusEngine.getFloorBodies = () => entities.filter(e => e.stats.hp > 0);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        reportEnemyBoosts: (id, boosts) => reported.push({ id, boosts }),
    };
    return { context, messages, reported };
}

const cast = (moveName: string | undefined): EntityAction => ({
    type: 'attack',
    ...(moveName ? { moveName } : {}),
    direction: 'right',
});

/** The leader at (1,5) strikes the holder at (2,5) with `moveName` (the regular attack when absent). */
function strike(ability: string, moveName?: string, species = 'Mew') {
    const leader = body('player', 'Mew', 1, 'player');
    const holder = body('enemy-0', species, 2, 'foe', ability);
    const { context, messages, reported } = makeContext([leader, holder]);
    const [result] = CombatResolver.resolve(leader, cast(moveName), context);
    return { leader, holder, result, messages, reported };
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('the holder changes its own stats when hit', () => {
    it('Weak Armor: a physical hit lowers its Defense a stage and speeds it a level, and the change rides the result', () => {
        const { holder, result, messages } = strike('Weak Armor');
        expect(result?.hit).toBe(true);
        expect(holder.stats.statStages.def).toBe(10 - STAGE);
        expect(holder.stats.travelSpeed).toBe(2);
        expect(result?.boostDeltas).toEqual({ def: -STAGE, speed: 1 });
        expect(messages.join('\n')).toContain('Weak Armor');
    });

    it('Weak Armor: a special hit changes nothing', () => {
        const { holder } = strike('Weak Armor', 'Ember');
        expect(holder.stats.statStages.def).toBe(10);
        expect(holder.stats.travelSpeed ?? 1).toBe(1);
    });

    it('Stamina: any hit, special too, raises its Defense a stage', () => {
        expect(strike('Stamina', 'Ember').holder.stats.statStages.def).toBe(10 + STAGE);
        expect(strike('Stamina').holder.stats.statStages.def).toBe(10 + STAGE);
    });

    it('Justified and Thermal Exchange answer their type only, and a typeless regular attack is none', () => {
        expect(strike('Justified', 'Bite').holder.stats.statStages.atk).toBe(10 + STAGE);
        expect(strike('Justified').holder.stats.statStages.atk).toBe(10);
        expect(strike('Thermal Exchange', 'Ember').holder.stats.statStages.atk).toBe(10 + STAGE);
        expect(strike('Thermal Exchange', 'Bite').holder.stats.statStages.atk).toBe(10);
    });

    it('Water Compaction: a Water hit raises its Defense two stages', () => {
        expect(strike('Water Compaction', 'Water Gun').holder.stats.statStages.def).toBe(10 + 2 * STAGE);
    });

    it('Rattled and Steam Engine: their types speed it one level, whatever the stages', () => {
        expect(strike('Rattled', 'Bite').holder.stats.travelSpeed).toBe(2);
        expect(strike('Rattled').holder.stats.travelSpeed ?? 1).toBe(1);
        expect(strike('Steam Engine', 'Water Gun').holder.stats.travelSpeed).toBe(2);
        expect(strike('Steam Engine', 'Ember').holder.stats.travelSpeed).toBe(2);
    });

    it('Thermal Exchange: it cannot be burned', () => {
        const holder = body('enemy-0', 'Frigibax', 2, 'foe', 'Thermal Exchange');
        expect(abilityBlocksStatus(holder, 'burn')).toBe(true);
        expect(abilityBlocksStatus(holder, 'paralysis')).toBe(false);
    });

    it('Contrary turns the change round, as it does a move', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Mudsdale', 2, 'foe', 'Stamina');
        holder.stats.secondAbility = 'Contrary';
        const { context } = makeContext([leader, holder]);
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(holder.stats.statStages.def).toBe(10 - STAGE);
    });
});

describe('Anger Shell, Berserk: the hit that takes the holder across half its HP', () => {
    it.each([
        ['Anger Shell', { atk: 10 + STAGE, spAtk: 10 + STAGE, def: 10 - STAGE, spDef: 10 - STAGE }, 2],
        ['Berserk', { atk: 10, spAtk: 10 + STAGE, def: 10, spDef: 10 }, 1],
    ] as const)('%s fires once the hit crosses the line', (ability, stages, speed) => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Klawf', 2, 'foe', ability);
        holder.stats.hp = 251;
        const { context } = makeContext([leader, holder]);
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(holder.stats.hp).toBeLessThanOrEqual(250);
        expect(holder.stats.hp).toBeGreaterThan(0);
        expect(holder.stats.statStages).toMatchObject(stages);
        expect(holder.stats.travelSpeed ?? 1).toBe(speed);

        // Already under the line: the next hit crosses nothing.
        const before = { ...holder.stats.statStages };
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(holder.stats.statStages).toEqual(before);
    });

    it('a hit that stays above the line does nothing', () => {
        const { holder } = strike('Berserk');
        expect(holder.stats.hp).toBeGreaterThan(250);
        expect(holder.stats.statStages.spAtk).toBe(10);
    });
});

describe('Gooey and Tangling Hair: a contact hit slows the attacker', () => {
    it.each(['Gooey', 'Tangling Hair'])('%s: the regular attack and a contact move slow it a level; a move that does not touch it does not', ability => {
        expect(strike(ability).leader.stats.travelSpeed).toBe(0.5);
        expect(strike(ability, 'Bite').leader.stats.travelSpeed).toBe(0.5);
        expect(strike(ability, 'Ember').leader.stats.travelSpeed ?? 1).toBe(1);
    });

    it('Clear Body on the attacker keeps it off, as it keeps off a move', () => {
        const leader = body('player', 'Metagross', 1, 'player', 'Clear Body');
        const holder = body('enemy-0', 'Goodra', 2, 'foe', 'Gooey');
        const { context, messages } = makeContext([leader, holder]);
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(leader.stats.travelSpeed ?? 1).toBe(1);
        expect(messages.join('\n')).toContain('Clear Body');
    });
});

describe('Cotton Down: every other body in reach is slowed, a leader never', () => {
    it('slows the foes and teammates around it, reports the other foes, and leaves the leader and a far body be', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Eldegoss', 2, 'foe', 'Cotton Down');
        const nearFoe = body('enemy-1', 'Rattata', 3, 'foe');
        const nearAlly = body('ally-0', 'Pidgey', 1, 'ally', undefined, 6);
        const farFoe = body('enemy-2', 'Rattata', 2 + BALANCE.abilities.cottonDownRadius + 1, 'foe');
        const { context, reported } = makeContext([leader, holder, nearFoe, nearAlly, farFoe]);
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(nearFoe.stats.travelSpeed).toBe(0.5);
        expect(nearAlly.stats.travelSpeed).toBe(0.5);
        expect(leader.stats.travelSpeed ?? 1).toBe(1);
        expect(holder.stats.travelSpeed ?? 1).toBe(1);
        expect(farFoe.stats.travelSpeed ?? 1).toBe(1);
        expect(reported).toEqual([{ id: 'enemy-1', boosts: { speed: -1 } }]);
    });
});

describe('Wind Rider: a wind move turned away raises its Attack', () => {
    it('Gust does nothing to it and raises its Attack a stage, carried on the result', () => {
        const { holder, result, messages } = strike('Wind Rider', 'Gust', 'Brambleghast');
        expect(result?.damage).toBe(0);
        expect(holder.stats.hp).toBe(500);
        expect(holder.stats.statStages.atk).toBe(10 + STAGE);
        expect(result?.boostDeltas).toEqual({ atk: STAGE });
        expect(messages.join('\n')).toContain('Wind Rider');
    });

    it('Whirlwind cannot blow it away, and raises its Attack a stage', () => {
        const { holder, result } = strike('Wind Rider', 'Whirlwind', 'Brambleghast');
        expect(holder.position).toEqual({ x: 2, y: 5 });
        expect(holder.stats.statStages.atk).toBe(10 + STAGE);
        expect(result?.boostDeltas).toEqual({ atk: STAGE });
    });

    it('a wind move scores as doing nothing to it, so the AI and a partner pick another', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Brambleghast', 2, 'foe', 'Wind Rider');
        const { context } = makeContext([leader, holder]);
        expect(estimateStrike(leader, holder, 'Gust', context)?.expected).toBe(0);
        expect(estimateStrike(leader, holder, 'Ember', context)?.expected).toBeGreaterThan(0);
    });

    it('a move that is not wind lands, and raises nothing', () => {
        const { holder } = strike('Wind Rider', 'Ember', 'Brambleghast');
        expect(holder.stats.hp).toBeLessThan(500);
        expect(holder.stats.statStages.atk).toBe(10);
    });
});

describe('no ability here draws from the seeded stream', () => {
    it.each(['Weak Armor', 'Stamina', 'Gooey', 'Cotton Down', 'Berserk', 'Rattled'])('%s draws what a holder of nothing draws', ability => {
        const draws = (held: string | undefined) => {
            let count = 0;
            setGameplayRng(() => {
                count++;
                return PINNED_RANDOM;
            });
            const leader = body('player', 'Mew', 1, 'player');
            const holder = body('enemy-0', 'Mew', 2, 'foe', held);
            holder.stats.hp = 251;
            const { context } = makeContext([leader, holder]);
            CombatResolver.resolve(leader, cast('Bite'), context);
            return count;
        };
        expect(draws(ability)).toBe(draws(undefined));
    });
});
