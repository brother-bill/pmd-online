import { EnemyAI } from './enemy-ai';
import {
    allyDamageOptions,
    bestAllyDamageOption,
    estimateStrike,
    expectedStrikes,
    isScoredPartner,
    isSelfKoMove,
} from './ally-move-scoring';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { seedGameplayRng, weightedIndex } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { recoilDamage } from '../../../../shared/lib/pokemon-data';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    PARTNER_SCENARIOS,
    runPartnerSeeds,
    type PartnerSimSummary,
} from '../../../../../testing/partner-sim/partner-fight-sim';

/**
 * The partner's move pick (#5608 part A, `ally-move-scoring.ts`): expected
 * damage on the real stats, argmax, no immune casts. Each case is one open
 * room; the leader stands out of the way at (0,0), and nothing but the
 * bodies named takes part.
 */

const W = 9;
const H = 5;

function body(
    id: string,
    at: GridPosition,
    species: string,
    moves: string[],
    side: 'leader' | 'partner' | 'foe',
    level = 10,
): DungeonEntity {
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { ...at },
        direction: side === 'foe' ? 'left' : 'right',
        stats: createEntityStats(species, level),
        moves: [...moves],
        isPlayer: side === 'leader',
        isAlly: side === 'partner',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function room(bodies: DungeonEntity[], extra: Partial<TurnEngineContext> = {}): TurnEngineContext {
    const walkable = (p: GridPosition) => p.x >= 0 && p.x < W && p.y >= 0 && p.y < H;
    const at = (p: GridPosition) => bodies.find(b => b.stats.hp > 0 && b.position.x === p.x && b.position.y === p.y);
    const living = () => bodies.filter(b => b.stats.hp > 0);
    return {
        captureCombatEvent: () => undefined,
        getEntityAt: at,
        canMoveTo: (_e, p) => walkable(p) && !at(p),
        isWalkable: walkable,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        getEntitiesById: id => bodies.find(b => b.id === id),
        getRoomIndex: () => 0,
        // Past every enemy power cap, so an enemy's kit is all on the table.
        getDungeonLevel: () => 60,
        getWeather: () => null,
        getAllEnemies: () => living().filter(b => !b.isPlayer && !b.isAlly),
        getAllAllies: () => living().filter(b => b.isAlly),
        getAllCombatants: living,
        getTeamLeader: () => bodies.find(b => b.isPlayer),
        ...extra,
    };
}

/** A leader out of the way, the partner, and its foes. */
function partnerRoom(partner: DungeonEntity, foes: DungeonEntity[], extra: Partial<TurnEngineContext> = {}) {
    const leader = body('player', { x: 0, y: 0 }, 'Pikachu', ['Thunder Shock'], 'leader');
    return room([leader, partner, ...foes], extra);
}

/** The partner's (or anyone's) decision under `seeds` different seeds. */
function decisions(entity: DungeonEntity, context: TurnEngineContext, seeds = 40): EntityAction[] {
    const out: EntityAction[] = [];
    for (let seed = 1; seed <= seeds; seed++) {
        seedGameplayRng(seed);
        out.push(EnemyAI.decide(entity, context));
    }
    return out;
}

const noFriendlyFire = () => false;

describe('partner move scoring', () => {
    it('speaks for the player\'s partners only', () => {
        const partner = body('ally-1', { x: 3, y: 2 }, 'Eevee', ['Tackle'], 'partner');
        const foe = body('foe-1', { x: 4, y: 2 }, 'Rattata', ['Tackle'], 'foe');
        const context = partnerRoom(partner, [foe]);
        expect(isScoredPartner(partner, context)).toBe(true);
        expect(isScoredPartner(foe, context)).toBe(false);
        expect(isScoredPartner({ ...partner, isRemotePeer: true }, context)).toBe(false);
        expect(isScoredPartner(partner, { ...context, neutralSides: true })).toBe(false);
    });

    it('swings at an adjacent Gastly rather than halve a Normal move on it, and reaches with Quick Attack at range', () => {
        const gastly = () => body('foe-1', { x: 4, y: 2 }, 'Gastly', ['Lick'], 'foe');

        // Normal moves only: the typeless regular attack is the other option.
        const eevee = body('ally-1', { x: 3, y: 2 }, 'Eevee', ['Tackle', 'Quick Attack'], 'partner');
        const plain = decisions(eevee, partnerRoom(eevee, [gastly()]));
        for (const action of plain) {
            expect(action.type).toBe('attack');
            expect(action.moveName).toBeUndefined();
            expect(action.direction).toBe('right');
        }
        // A move that does land on a Ghost is taken over the swing.
        const biter = body('ally-1', { x: 3, y: 2 }, 'Eevee', ['Tackle', 'Quick Attack', 'Bite'], 'partner');
        expect(decisions(biter, partnerRoom(biter, [gastly()])).map(a => a.moveName)).toEqual(Array(40).fill('Bite'));

        // At range, where only Quick Attack reaches, the halved hit (×0.5,
        // Explorers of Sky, #5647) is still damage: it is worth the turn.
        const far = body('ally-1', { x: 2, y: 2 }, 'Eevee', ['Tackle', 'Quick Attack'], 'partner');
        const context = partnerRoom(far, [gastly()]);
        const reach = bestAllyDamageOption(far, context, noFriendlyFire);
        expect(reach?.moveName).toBe('Quick Attack');
        expect(estimateStrike(far, gastly(), 'Quick Attack', context)?.effectiveness).toBe(0.5);
    });

    it('takes the super-effective move over a stronger resisted one', () => {
        // Flamethrower (90, resisted by Rock) is listed first; Water Gun (40)
        // is super-effective on both of Geodude's types.
        const rattata = body('ally-1', { x: 3, y: 2 }, 'Rattata', ['Flamethrower', 'Water Gun'], 'partner');
        const geodude = body('foe-1', { x: 4, y: 2 }, 'Geodude', ['Tackle'], 'foe');
        const context = partnerRoom(rattata, [geodude]);
        const fire = estimateStrike(rattata, geodude, 'Flamethrower', context)!;
        const water = estimateStrike(rattata, geodude, 'Water Gun', context)!;
        expect(fire.effectiveness).toBeLessThan(1);
        expect(water.effectiveness).toBeGreaterThan(1);
        expect(decisions(rattata, context).map(a => a.moveName)).toEqual(Array(40).fill('Water Gun'));
    });

    it("reads a screen breaker's hit as unscreened: Reflect halves Karate Chop, not Brick Break", () => {
        const machop = body('ally-1', { x: 3, y: 2 }, 'Machop', ['Karate Chop', 'Brick Break'], 'partner', 20);
        const foe = body('foe-1', { x: 4, y: 2 }, 'Rattata', ['Tackle'], 'foe', 40);
        const context = partnerRoom(machop, [foe]);
        const bare = (name: string) => estimateStrike(machop, foe, name, context)!.landed;
        const chop = bare('Karate Chop');
        const brick = bare('Brick Break');
        foe.statuses = [{ type: 'reflect', turnsLeft: 10 }];
        expect(estimateStrike(machop, foe, 'Karate Chop', context)!.landed).toBeLessThan(chop);
        expect(estimateStrike(machop, foe, 'Brick Break', context)!.landed).toBe(brick);
    });

    it('counts a multi-hit move\'s strikes once: Gear Grind is worth two Metal Claws', () => {
        const klinklang = body('ally-1', { x: 3, y: 2 }, 'Klinklang', ['Gear Grind', 'Metal Claw'], 'partner', 20);
        const foe = body('foe-1', { x: 4, y: 2 }, 'Rattata', ['Tackle'], 'foe', 20);
        const context = partnerRoom(klinklang, [foe]);
        const claw = estimateStrike(klinklang, foe, 'Metal Claw', context)!.landed;
        expect(estimateStrike(klinklang, foe, 'Gear Grind', context)!.landed).toBeCloseTo(2 * claw);
    });

    it('finishes a low-HP foe with the sure move over a stronger 70%-accuracy one when both KO', () => {
        // The foe's evasion is up three stages, so only Swift (a PMD sure
        // hit) is certain to land: Thunder is 70% before that, and the
        // regular attack falls far enough short that it is no tie.
        const pikachu = () => body('ally-1', { x: 3, y: 2 }, 'Pikachu', ['Thunder', 'Swift'], 'partner');
        const zigzagoon = (hp?: number) => {
            const foe = body('foe-1', { x: 4, y: 2 }, 'Zigzagoon', ['Tackle'], 'foe');
            foe.stats.statStages = { ...foe.stats.statStages, evasion: 13 };
            if (hp !== undefined) foe.stats.hp = hp;
            return foe;
        };

        // Fresh, the stronger move is worth the risk.
        const fresh = pikachu();
        const full = zigzagoon();
        const atFull = partnerRoom(fresh, [full]);
        expect(estimateStrike(fresh, full, 'Thunder', atFull)!.landed).toBeLessThan(full.stats.hp);
        expect(decisions(fresh, atFull).map(a => a.moveName)).toEqual(Array(40).fill('Thunder'));

        // Nearly down, both would knock it out; only Swift is sure to.
        const finisher = pikachu();
        const low = zigzagoon(2);
        const atLow = partnerRoom(finisher, [low]);
        const thunder = estimateStrike(finisher, low, 'Thunder', atLow)!;
        const swift = estimateStrike(finisher, low, 'Swift', atLow)!;
        expect(thunder.landed).toBeGreaterThan(swift.landed);
        expect(swift.landed).toBeGreaterThanOrEqual(low.stats.hp);
        expect(thunder.hitChance).toBeLessThan(0.7);
        expect(estimateStrike(finisher, low, undefined, atLow)!.hitChance).toBeLessThan(0.85);
        expect(swift.hitChance).toBe(1);
        expect(decisions(finisher, atLow).map(a => a.moveName)).toEqual(Array(40).fill('Swift'));
    });

    it('picks the ranged move by value, not slot order', () => {
        // "Go after foes": the order that fires at a foe across the room.
        // ("Let's go together" fights only its engagement set, so it leaves
        // a foe this far from it and the leader alone: checked below.)
        const kit = ['Flamethrower', 'Water Pulse'];
        const rattata = body('ally-1', { x: 1, y: 2 }, 'Rattata', kit, 'partner');
        const geodude = body('foe-1', { x: 5, y: 2 }, 'Geodude', ['Tackle'], 'foe');
        const hunting = partnerRoom(rattata, [geodude], { getAllyTactic: () => 'go-after-foes' });
        for (const action of decisions(rattata, hunting)) {
            expect(action).toEqual({ type: 'attack', direction: 'right', moveName: 'Water Pulse' });
        }
        for (const action of decisions(rattata, partnerRoom(rattata, [geodude]), 10)) {
            expect(action.type).not.toBe('attack');
        }
        // The same kit on the tuned enemy picker (a boss's) still fires the
        // first move that reaches. A wild Pokémon draws instead
        // (wild-move-draw.spec.ts).
        const foeRattata = body('foe-1', { x: 1, y: 2 }, 'Rattata', kit, 'foe');
        const leader = body('player', { x: 5, y: 2 }, 'Geodude', ['Tackle'], 'leader');
        const enemyRoom = room([leader, foeRattata], { enemyMovePicker: 'tuned' });
        for (const action of decisions(foeRattata, enemyRoom, 10)) {
            expect(action).toEqual({ type: 'attack', direction: 'right', moveName: 'Flamethrower' });
        }
    });

    it("leaves the tuned enemy picker's picks unchanged for the same seed", () => {
        // The tuned table (a boss's): base power, ×1.5 super-effective, ×0.5
        // resisted, one weighted draw. Flamethrower 90 × 0.5, Water Gun 40 × 1.5.
        const kit = ['Flamethrower', 'Water Gun'];
        const foe = body('foe-1', { x: 4, y: 2 }, 'Rattata', kit, 'foe');
        const leader = body('player', { x: 5, y: 2 }, 'Geodude', ['Tackle'], 'leader');
        const context = room([leader, foe], { enemyMovePicker: 'tuned' });
        const picked = new Set<string | undefined>();
        for (let seed = 1; seed <= 60; seed++) {
            seedGameplayRng(seed);
            const action = EnemyAI.decide(foe, context);
            seedGameplayRng(seed);
            const expected = kit[weightedIndex([45, 60])];
            expect(action, `seed ${seed}`).toEqual({ type: 'attack', direction: 'right', moveName: expected });
            picked.add(action.moveName);
        }
        expect(picked).toEqual(new Set(kit));
    });

    it('prefers the move with more PP left when two are within the tie share', () => {
        // Scratch and Tackle: the same power, type and STAB on a Rattata.
        const kit = ['Scratch', 'Tackle'];
        const rattata = body('ally-1', { x: 3, y: 2 }, 'Rattata', kit, 'partner');
        const foe = body('foe-1', { x: 4, y: 2 }, 'Zigzagoon', ['Tackle'], 'foe');
        const fresh = partnerRoom(rattata, [foe]);
        // Tackle has 30 PP to Scratch's 28.
        expect(bestAllyDamageOption(rattata, fresh, noFriendlyFire)?.moveName).toBe('Tackle');
        const spent = partnerRoom(rattata, [foe], {
            movePpFraction: (_e, move) => (move === 'Tackle' ? 0.5 : 1),
        });
        expect(bestAllyDamageOption(rattata, spent, noFriendlyFire)?.moveName).toBe('Scratch');
    });

    it('never picks a self-KO move, and weighs strikes, charge turns and recoil', () => {
        expect(isSelfKoMove('Explosion')).toBe(true);
        expect(isSelfKoMove('Memento')).toBe(true);
        expect(isSelfKoMove('Tackle')).toBe(false);
        const geodude = body('ally-1', { x: 3, y: 2 }, 'Geodude', ['Explosion'], 'partner');
        const foe = body('foe-1', { x: 4, y: 2 }, 'Rattata', ['Tackle'], 'foe');
        for (const action of decisions(geodude, partnerRoom(geodude, [foe]), 10)) {
            expect(action.moveName).toBeUndefined();
        }

        // [2, 5] strikes at 35/35/15/15.
        expect(expectedStrikes('Fury Attack')).toBeCloseTo(3.1, 10);
        expect(expectedStrikes('Double Kick')).toBe(2);
        expect(expectedStrikes(undefined)).toBe(1);

        // A charge move is worth half a turn's damage; recoil costs the user
        // an eighth of its own max HP for each hit that lands (doc 83 §3.7).
        const user = body('ally-1', { x: 3, y: 2 }, 'Bulbasaur', ['Solar Beam', 'Take Down', 'Body Slam'], 'partner', 30);
        // Sturdier than the user, so no single use knocks it out (no KO bonus).
        const target = body('foe-1', { x: 4, y: 2 }, 'Squirtle', ['Tackle'], 'foe', 40);
        const context = partnerRoom(user, [target]);
        const value = (name: string) => allyDamageOptions(user, context, noFriendlyFire).find(o => o.moveName === name)!.value;
        const share = (name: string) => {
            const e = estimateStrike(user, target, name, context)!;
            expect(e.landed).toBeLessThan(target.stats.hp);
            return e.expected / target.stats.maxHp;
        };
        expect(value('Solar Beam')).toBeCloseTo(share('Solar Beam') * 0.5, 10);
        const recoil = estimateStrike(user, target, 'Take Down', context)!.hitChance * recoilDamage([1, 8], user.stats.maxHp);
        expect(value('Take Down')).toBeCloseTo(share('Take Down') - recoil / user.stats.maxHp, 10);
        expect(value('Take Down')).toBeLessThan(share('Take Down'));
        expect(value('Body Slam')).toBeCloseTo(share('Body Slam'), 10);
    });

    it('charges a rampage its self-confusion, unless the partner cannot be confused or already is', () => {
        expect(expectedStrikes('Outrage')).toBeCloseTo(3.1, 10);
        const user = body('ally-1', { x: 3, y: 2 }, 'Dragonite', ['Outrage'], 'partner', 30);
        const option = (context: TurnEngineContext) =>
            allyDamageOptions(user, context, noFriendlyFire).find(o => o.moveName === 'Outrage');
        // A foe soft enough that one use is worth more than the price, sturdy
        // enough that no use knocks it out (no KO bonus).
        const soft = body('foe-1', { x: 4, y: 2 }, 'Snorlax', ['Tackle'], 'foe', 30);
        const softRoom = partnerRoom(user, [soft]);
        const estimate = estimateStrike(user, soft, 'Outrage', softRoom)!;
        expect(estimate.landed).toBeLessThan(soft.stats.hp);
        const share = estimate.expected / soft.stats.maxHp;
        expect(share).toBeGreaterThan(BALANCE.allySelfConfusionCost);
        expect(option(softRoom)!.value).toBeCloseTo(share - BALANCE.allySelfConfusionCost * estimate.hitChance, 10);
        user.stats.abilityOverride = 'Own Tempo';
        expect(option(softRoom)!.value).toBeCloseTo(share, 10);
        user.stats.abilityOverride = undefined;
        user.statuses = [{ type: 'confusion', turnsLeft: 5 }];
        expect(option(softRoom)!.value).toBeCloseTo(share, 10);
        user.statuses = [];

        // Since the split (doc 83 §3.1) a use is worth about one strong hit,
        // so on a sturdy foe the price outweighs it and a partner that can be
        // confused drops the move; one that cannot keeps it.
        const sturdy = body('foe-2', { x: 4, y: 2 }, 'Snorlax', ['Tackle'], 'foe', 50);
        const sturdyRoom = partnerRoom(user, [sturdy]);
        expect(option(sturdyRoom)).toBeUndefined();
        user.stats.abilityOverride = 'Own Tempo';
        expect(option(sturdyRoom)!.value).toBeGreaterThan(0);
    });
});

describe('partner move scoring in the partner fight sim', () => {
    /**
     * The fight scenarios (leader policy `fight`) under the picker partners
     * used before this one, measured 2026-12-04 over seeds 1-200 in this
     * sim, on main with "Let's go together" keeping to its engagement set
     * (#2277) and the self-boost turn (#2270): the partner's damage dealt and turns taken summed over the 200
     * runs, the mean rounds a run lasted (to the clear or the leader's
     * fall) and the runs that cleared. `buff-kit` was re-measured the same
     * way on 2026-12-05 (the old picker: `isScoredPartner` false), when
     * the foe Machop's Low Kick went from 2 or 3 damage, an EoS power bar
     * fed to the calc, to the calc's own 80 power (doc 83): it was
     * { dealt: 5245, partnerTurns: 1295, rounds: 6.475, cleared: 195 }, and
     * every other row measured exactly as it stands.
     *
     * Since 2026-12-25 `buff-kit`'s Spearow has no Pursuit, which had been a
     * dud and is a Counter now. Its row keeps the bar of 2026-12-05: on
     * today's combat the old picker does { dealt: 6097, partnerTurns: 1039,
     * rounds: 5.195, cleared: 199 } there and the shipped one 5.39 rounds and
     * 200 cleared, so the Swords Dance costs a fifth of a round.
     */
    const BEFORE: Record<string, { dealt: number; partnerTurns: number; rounds: number; cleared: number }> = {
        'immune-target': { dealt: 8, partnerTurns: 1985, rounds: 9.925, cleared: 158 },
        'mixed-types': { dealt: 3117, partnerTurns: 1312, rounds: 6.56, cleared: 200 },
        'low-hp-finisher': { dealt: 2185, partnerTurns: 1344, rounds: 6.72, cleared: 181 },
        'corridor-crowd': { dealt: 0, partnerTurns: 2689, rounds: 13.445, cleared: 116 },
        'status-kit': { dealt: 2791, partnerTurns: 1422, rounds: 7.11, cleared: 176 },
        'buff-kit': { dealt: 5066, partnerTurns: 1289, rounds: 6.445, cleared: 186 },
        'low-hp-heal': { dealt: 4560, partnerTurns: 1376, rounds: 6.95, cleared: 113 },
    };
    const fights = PARTNER_SCENARIOS.filter(s => s.policy === 'fight');
    const partnerTurns = (s: PartnerSimSummary) => Object.values(s.actions).reduce((a, b) => a + b, 0);
    let summaries: Map<string, PartnerSimSummary>;

    beforeAll(async () => {
        summaries = new Map();
        for (const scenario of fights) summaries.set(scenario.id, (await runPartnerSeeds(scenario, 200)).summary);
    }, 120_000);

    it('measures the fight scenarios it was measured on', () => {
        expect(fights.map(s => s.id).sort()).toEqual(Object.keys(BEFORE).sort());
    });

    it('casts nothing at the immune target that cannot touch it', () => {
        const immune = summaries.get('immune-target')!;
        expect(immune.duds.immune).toBe(0);
        // Before, the partner's casts at Gastly all bounced off.
        expect(immune.partnerDamageDealt).toBeGreaterThan(0);
    });

    it('deals more damage per partner turn, and takes no more rounds to clear', () => {
        let dealtBefore = 0;
        let turnsBefore = 0;
        let dealtAfter = 0;
        let turnsAfter = 0;
        for (const [id, before] of Object.entries(BEFORE)) {
            const after = summaries.get(id)!;
            dealtBefore += before.dealt;
            turnsBefore += before.partnerTurns;
            dealtAfter += after.partnerDamageDealt * after.runs;
            turnsAfter += partnerTurns(after);
            expect(after.turns, `${id}: rounds per run`).toBeLessThanOrEqual(before.rounds);
            expect(after.outcomes.cleared, `${id}: runs cleared`).toBeGreaterThanOrEqual(before.cleared);
        }
        expect(dealtAfter / turnsAfter).toBeGreaterThan(dealtBefore / turnsBefore);
    });
});
