import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import {
    abilityBlocksStatDrop,
    abilityDropAnswers,
    abilityHoldsAgainstMoves,
    abilityRaiseCopiers,
    abilityResistsWarp,
} from './ability-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { calculatePMDDamage } from '../../../../shared/lib/pokemon-data/pmd-damage';
import { logLine } from '../../../../shared/lib/log-line/log-line';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Answers to a stat change (#6486, part 12): Defiant and Competitive
 * (`dropAnswer`) and Opportunist (`copyFoeRaise`), read at the end of the
 * stage path every move takes; Full Metal Body, Clear Body's row; and Guard
 * Dog, which Intimidate's flat cut and another Pokémon's moving moves pass
 * by.
 */

/** Math.random pinned to 0.5: the moves hit, no crit at the base rate. */
const PINNED_RANDOM = 0.5;

/** One main-series stage on the engine's 0–20 scale. */
const STAGE = BALANCE.pmdStagesPerMainlineStage;

/** Defiant's and Competitive's rise for one stat lowered, in steps. */
const ANSWER = BALANCE.abilities.dropAnswerStages * STAGE;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side, ability?: string, second?: string): DungeonEntity {
    const stats = createEntityStats(speciesName, 20);
    // A body with no ability that answers anything: the subject is the holder's.
    stats.ability = ability ?? 'Synchronize';
    if (second) stats.secondAbility = second;
    else delete stats.secondAbility;
    stats.maxHp = 500;
    stats.hp = 500;
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y: 5 },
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

function makeContext(entities: DungeonEntity[], extra: Partial<TurnEngineContext> = {}) {
    const messages: string[] = [];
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
        placeEntity: (entity, pos) => {
            entity.position = { ...pos };
            return true;
        },
        ...extra,
    };
    return { context, messages };
}

const cast = (moveName: string, direction: 'left' | 'right' = 'right'): EntityAction => ({
    type: 'attack',
    moveName,
    direction,
});

/** `stages` (main-series) land on `target` from `source`, through the stage path a move takes. */
function change(context: TurnEngineContext, target: DungeonEntity, stages: Partial<Record<string, number>>, source: DungeonEntity) {
    return CombatResolver.applyAbilityStages(context, target, stages, logLine('dungeon.log.ability.hit-stats', { name: 'x', ability: 'y' }), source);
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('Defiant and Competitive: a rise for each stat a foe lowers', () => {
    /** The leader's `move` at a foe at (2,5) holding `ability` (and `second`). */
    function struck(move: string, ability?: string, second?: string) {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Bisharp', 2, 'foe', ability, second);
        const { context, messages } = makeContext([leader, holder]);
        const [result] = CombatResolver.resolve(leader, cast(move), context);
        return { holder, result, messages };
    }

    it("Defiant: a foe's Growl costs it Attack and gives back two stages, carried on the result", () => {
        const plain = struck('Growl');
        const defiant = struck('Growl', 'Defiant');
        const drop = plain.holder.stats.statStages.atk - 10;
        expect(drop).toBeLessThan(0);
        expect(defiant.holder.stats.statStages.atk).toBe(10 + drop + ANSWER);
        expect(defiant.result?.boostDeltas).toEqual({ atk: drop + ANSWER });
        expect(defiant.messages.join('\n')).toContain('Defiant');
    });

    it('Defiant: two stats lowered at once give two rises', () => {
        const plain = struck('Tickle');
        const defiant = struck('Tickle', 'Defiant');
        expect(plain.holder.stats.statStages.def).toBeLessThan(10);
        expect(defiant.holder.stats.statStages.atk).toBe(plain.holder.stats.statStages.atk + 2 * ANSWER);
    });

    it("Competitive: the rise is Special Attack's", () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Gothitelle', 2, 'foe', 'Competitive');
        const { context } = makeContext([leader, holder]);
        change(context, holder, { def: -1 }, leader);
        expect(holder.stats.statStages.def).toBe(10 - STAGE);
        expect(holder.stats.statStages.spAtk).toBe(10 + ANSWER);
        expect(holder.stats.statStages.atk).toBe(10);
    });

    it('a movement-speed drop counts, and the rise rides the deltas the caller gets', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Bisharp', 2, 'foe', 'Defiant');
        const { context } = makeContext([leader, holder]);
        const landed = change(context, holder, { spe: -1 }, leader);
        expect(holder.stats.travelSpeed).toBe(0.5);
        expect(landed).toEqual({ speed: -1, atk: ANSWER });
    });

    it('a drop of its own making, a teammate\'s, or one that is kept off sets nothing off', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Bisharp', 2, 'foe', 'Defiant');
        const mate = body('enemy-1', 'Pawniard', 3, 'foe');
        const { context } = makeContext([leader, holder, mate]);
        change(context, holder, { def: -1 }, holder);
        change(context, holder, { def: -1 }, mate);
        expect(holder.stats.statStages.atk).toBe(10);

        const guarded = body('enemy-2', 'Bisharp', 2, 'foe', 'Defiant', 'Clear Body');
        const { context: other, messages } = makeContext([leader, guarded]);
        change(other, guarded, { def: -1 }, leader);
        expect(guarded.stats.statStages).toMatchObject({ atk: 10, def: 10 });
        expect(messages.join('\n')).toContain('Clear Body');
    });

    it('a drop at the floor already moves nothing, so it answers nothing', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Bisharp', 2, 'foe', 'Defiant');
        holder.stats.statStages.def = 0;
        const { context } = makeContext([leader, holder]);
        change(context, holder, { def: -1 }, leader);
        expect(holder.stats.statStages.atk).toBe(10);
    });

    it('Simple doubles both the drop and the rise', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Bisharp', 2, 'foe', 'Defiant', 'Simple');
        const { context } = makeContext([leader, holder]);
        change(context, holder, { def: -1 }, leader);
        expect(holder.stats.statStages.def).toBe(10 - 2 * STAGE);
        expect(holder.stats.statStages.atk).toBe(10 + 2 * ANSWER);
    });

    it("Contrary: a foe's drop is a raise and answers nothing; a raise it turns into a drop is answered, and the rise turned round too", () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Bisharp', 2, 'foe', 'Defiant', 'Contrary');
        const { context } = makeContext([leader, holder]);
        change(context, holder, { def: -1 }, leader);
        expect(holder.stats.statStages).toMatchObject({ def: 10 + STAGE, atk: 10 });

        change(context, holder, { atk: 1 }, leader);
        // The raise lands as a drop (one stage), and the answer's two stages
        // go the other way as well: no loop, since that drop is its own.
        expect(holder.stats.statStages.atk).toBe(10 - STAGE - ANSWER);
    });

    it('the helper reads the side, not the body: a teammate or the holder is never a foe', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const ally = body('ally-0', 'Pawniard', 3, 'ally');
        const holder = body('ally-1', 'Bisharp', 2, 'ally', 'Defiant');
        const foe = body('enemy-0', 'Rattata', 4, 'foe');
        expect(abilityDropAnswers(holder, leader, 1)).toEqual([]);
        expect(abilityDropAnswers(holder, ally, 1)).toEqual([]);
        expect(abilityDropAnswers(holder, holder, 1)).toEqual([]);
        expect(abilityDropAnswers(holder, foe, 0)).toEqual([]);
        expect(abilityDropAnswers(holder, foe, 2)).toEqual([
            { ability: 'Defiant', stages: { atk: 2 * BALANCE.abilities.dropAnswerStages } },
        ]);
    });
});

describe('Opportunist: a foe in reach gets a raise, and so does it', () => {
    function scene(extra: Partial<TurnEngineContext> = {}, holderX = 3) {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Espathra', holderX, 'foe', 'Opportunist');
        const { context, messages } = makeContext([leader, holder], extra);
        return { leader, holder, context, messages };
    }

    it("copies the leader's Swords Dance, as it landed, once", () => {
        const { leader, holder, context, messages } = scene();
        CombatResolver.resolve(leader, cast('Swords Dance'), context);
        const raised = leader.stats.statStages.atk - 10;
        expect(raised).toBeGreaterThan(0);
        expect(holder.stats.statStages.atk).toBe(10 + raised);
        expect(messages.join('\n')).toContain('Opportunist');
    });

    it('a faster foe makes it a level faster', () => {
        const { leader, holder, context } = scene();
        change(context, leader, { spe: 2 }, leader);
        expect(leader.stats.travelSpeed).toBe(2);
        expect(holder.stats.travelSpeed).toBe(2);
    });

    it("a drop, a teammate's raise and a raise out of reach copy nothing", () => {
        const { leader, holder, context } = scene();
        change(context, leader, { atk: -1 }, holder);
        expect(holder.stats.statStages.atk).toBe(10);
        const mate = body('enemy-1', 'Rattata', 4, 'foe');
        const withMate = makeContext([leader, holder, mate]);
        change(withMate.context, mate, { atk: 1 }, mate);
        expect(holder.stats.statStages.atk).toBe(10);

        const far = scene({}, 1 + BALANCE.abilities.opportunistRadius + 1);
        change(far.context, far.leader, { atk: 1 }, far.leader);
        expect(far.holder.stats.statStages.atk).toBe(10);
    });

    it('on a party floor it does nothing', () => {
        const { leader, holder, context } = scene({ partyFloor: () => true });
        change(context, leader, { atk: 1 }, leader);
        expect(holder.stats.statStages.atk).toBe(10);
    });

    it('a copy is never copied: two holders on either side do not feed each other', () => {
        const leader = body('player', 'Espathra', 1, 'player', 'Opportunist');
        const holder = body('enemy-0', 'Espathra', 2, 'foe', 'Opportunist');
        const { context } = makeContext([leader, holder]);
        change(context, leader, { atk: 1 }, leader);
        expect(leader.stats.statStages.atk).toBe(10 + STAGE);
        expect(holder.stats.statStages.atk).toBe(10 + STAGE);
    });

    it("its own Simple and Contrary read the copy, and a foe's Defiant rise is a raise it copies", () => {
        const leader = body('player', 'Bisharp', 1, 'player', 'Defiant');
        const simple = body('enemy-0', 'Espathra', 2, 'foe', 'Opportunist', 'Simple');
        const contrary = body('enemy-1', 'Espathra', 3, 'foe', 'Opportunist', 'Contrary');
        const { context } = makeContext([leader, simple, contrary]);
        change(context, leader, { def: -1 }, simple);
        expect(leader.stats.statStages.atk).toBe(10 + ANSWER);
        expect(simple.stats.statStages.atk).toBe(10 + 2 * ANSWER);
        expect(contrary.stats.statStages.atk).toBe(10 - ANSWER);
    });

    it('the helper finds the foes in reach, never the raised body or its side', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const ally = body('ally-0', 'Espathra', 2, 'ally', 'Opportunist');
        const foe = body('enemy-0', 'Espathra', 3, 'foe', 'Opportunist');
        expect(abilityRaiseCopiers(leader, [leader, ally, foe])).toEqual([{ holder: foe, ability: 'Opportunist' }]);
    });
});

describe('Full Metal Body: Clear Body\'s row', () => {
    it('refuses every drop another Pokémon makes', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Solgaleo', 2, 'foe', 'Full Metal Body');
        expect(abilityBlocksStatDrop(holder, 'atk')).toBe(true);
        expect(abilityBlocksStatDrop(holder, 'evasion')).toBe(true);
        const { context, messages } = makeContext([leader, holder]);
        change(context, holder, { atk: -1, def: -1 }, leader);
        expect(holder.stats.statStages).toMatchObject({ atk: 10, def: 10 });
        expect(messages.join('\n')).toContain('Full Metal Body');
    });
});

describe('Guard Dog', () => {
    it("Intimidate's flat cut does not apply to its physical hits", () => {
        const hit = (attackerAbilities: string[], defenderAbilities: string[]) =>
            calculatePMDDamage('Mabosstiff', 'Gyarados', 'Crunch', {
                attackerLevel: 30,
                defenderLevel: 30,
                attackerAbilities,
                defenderAbilities,
            }).damage;
        const cut = hit(['Stakeout'], ['Intimidate']);
        const plain = hit(['Stakeout'], ['Moxie']);
        expect(cut[1]).toBeLessThan(plain[1]);
        expect(hit(['Guard Dog'], ['Intimidate'])).toEqual(plain);
    });

    it.each(['Whirlwind', 'Roar', 'Dragon Tail'])("another Pokémon's %s cannot move it", move => {
        const moved = (ability?: string) => {
            const leader = body('player', 'Mew', 1, 'player');
            const holder = body('enemy-0', 'Mabosstiff', 2, 'foe', ability);
            const { context, messages } = makeContext([leader, holder]);
            CombatResolver.resolve(leader, cast(move), context);
            return { at: holder.position.x, log: messages.join('\n') };
        };
        expect(moved().at).toBeGreaterThan(2);
        const held = moved('Guard Dog');
        expect(held.at).toBe(2);
        expect(held.log).toContain('Guard Dog');
    });

    it('a Fling of it is refused as well', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Mabosstiff', 2, 'foe', 'Guard Dog');
        const { context, messages } = makeContext([leader, holder]);
        CombatResolver.resolve(leader, cast('Fling'), context);
        expect(holder.position).toEqual({ x: 2, y: 5 });
        expect(messages.join('\n')).toContain('Guard Dog');
    });

    it('is no Suction Cups: a warp trap, an item or its own move still moves it', () => {
        const holder = body('enemy-0', 'Mabosstiff', 2, 'foe', 'Guard Dog');
        expect(abilityHoldsAgainstMoves(holder)).toBe('Guard Dog');
        expect(abilityResistsWarp(holder)).toBe(false);
    });
});

describe('no ability here draws from the seeded stream', () => {
    it.each([
        ['Defiant', 'Growl'],
        ['Competitive', 'Tickle'],
        ['Opportunist', 'Swords Dance'],
        ['Guard Dog', 'Whirlwind'],
    ])('%s draws what a holder of nothing draws', (ability, move) => {
        const draws = (held: string | undefined) => {
            let count = 0;
            setGameplayRng(() => {
                count++;
                return PINNED_RANDOM;
            });
            const leader = body('player', 'Mew', 1, 'player');
            const holder = body('enemy-0', 'Mew', 2, 'foe', held);
            const { context } = makeContext([leader, holder]);
            CombatResolver.resolve(leader, cast(move), context);
            return count;
        };
        expect(draws(ability)).toBe(draws(undefined));
    });
});
