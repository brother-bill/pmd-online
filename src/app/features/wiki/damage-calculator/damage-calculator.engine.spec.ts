import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from '../../dungeon/lib/turn-system/combat-resolver';
import { addCombatBonus, createEntityStats } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { STAT_TRADE_DOWN, STAT_TRADE_UP } from '../../dungeon/lib/turn-system/iq-skills';
import { DAMAGE_ABILITY_UNREAD } from '../wiki.content';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from '../../dungeon/lib/turn-system/entity-types';
import { BALANCE } from '../../../shared/config/balance.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { getPMDMove, moveBaseCritRate } from '../../../shared/lib/pokemon-data';
import { setGameplayRng } from '../../../shared/lib/util/rng';
import { pushLog } from '../../../../testing/log-text';
import { calculateMatchup, defaultInputs, type CalcInputs } from './damage-calculator';

/**
 * The calculator against the game: for each matchup, the same two Pokémon
 * are put on a board as real dungeon bodies and `CombatResolver.resolve`
 * strikes with the gameplay RNG pinned, so its one damage draw lands on a
 * known roll. The damage it deals must be the calculator's number for that
 * roll — whatever the formula, the layers or the checks become.
 *
 * Pinned at `r`, every draw is `r`: the strike hits when `r` is under the
 * move's accuracy, is critical when `r` is under the move's critical rate
 * (`moveBaseCritRate`: 0.12, or 0.3 for a high ratio like Karate Chop's),
 * and takes roll `⌊r × 16⌋`. So the non-critical cases use r = 0.13, 0.3,
 * 0.5 and 0.9 (rolls 2, 4, 8 and 14; the last only for a move accurate
 * enough to land it, the first only for a move at the flat rate) and the
 * critical ones r = 0.01 and 0.07 (rolls 0 and 1).
 */

const NORMAL_DRAWS = [0.13, 0.3, 0.5, 0.9];
const CRITICAL_DRAWS = [0.01, 0.07];

function body(
    id: string,
    who: CalcInputs['attacker'],
    flags: Partial<DungeonEntity>,
    stages: Partial<Record<'atk' | 'spAtk' | 'def' | 'spDef', number>>,
    statuses: EntityStatus[],
): DungeonEntity {
    const stats = createEntityStats(who.species, who.level);
    stats.ability = who.ability;
    stats.statStages = { ...stats.statStages, ...stages };
    // The turn engine's give-held-item path: the stat and its tracked bonus.
    const held = who.item ? getItemDef(who.item)?.held : undefined;
    for (const key of ['atk', 'def', 'spAtk', 'spDef'] as const) {
        stats[key] += held?.[key] ?? 0;
        addCombatBonus(stats, key, held?.[key] ?? 0);
    }
    return {
        id,
        speciesName: who.species,
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats,
        statuses,
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

/**
 * One real strike with every draw pinned at `r`: the damage the target took.
 * `tweak` changes the attacker's body after it is built, the way the game
 * does outside the calculator's inputs (a second ability, an IQ stat skill).
 */
function strike(inputs: CalcInputs, r: number, defenderHp: number, tweak?: (attacker: DungeonEntity) => void): number {
    const foeAttacks = inputs.side === 'foe';
    const attackStage = 10 + inputs.attacker.stage;
    const defenseStage = 10 + inputs.defender.stage;
    const attacker = body('attacker', inputs.attacker, {
        position: { x: 1, y: 1 },
        isPlayer: !foeAttacks,
        isBoss: foeAttacks && inputs.foe === 'boss',
        isRaidBoss: foeAttacks && inputs.foe === 'raid',
    }, { atk: attackStage, spAtk: attackStage }, inputs.burned ? [{ type: 'burn', turnsLeft: -1 }] : []);
    const defender = body('defender', inputs.defender, {
        position: { x: 2, y: 1 },
        isPlayer: foeAttacks,
        isBoss: !foeAttacks && inputs.foe === 'boss',
        isRaidBoss: !foeAttacks && inputs.foe === 'raid',
    }, { def: defenseStage, spDef: defenseStage },
    [
        ...(inputs.screen ? [{ type: 'reflect', turnsLeft: -1 }, { type: 'lightScreen', turnsLeft: -1 }] as EntityStatus[] : []),
        ...(inputs.wideOpen ? [{ type: 'wideOpen', turnsLeft: -1 }] as EntityStatus[] : []),
        ...(inputs.grounded ? [{ type: 'grounded', turnsLeft: -1 }] as EntityStatus[] : []),
    ]);
    defender.stats.maxHp = defender.stats.hp = defenderHp;
    tweak?.(attacker);
    const entities = [attacker, defender];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: pushLog([]),
        removeEntity: () => undefined,
        applyStatusToEntity: () => true,
        getWeather: () => inputs.weather || null,
    };
    setGameplayRng(() => r);
    const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName: inputs.move }, context);
    expect(result?.hit).toBe(true);
    return result.damage;
}

function matchup(change: (inputs: CalcInputs) => void): CalcInputs {
    const inputs = defaultInputs();
    change(inputs);
    return inputs;
}

const CASES: readonly [string, CalcInputs][] = [
    ['the default: the starter’s Thunder Shock on a Tiny Woods Wingull', defaultInputs()],
    ['the Wingull’s Water Gun on the starter (an enemy, ranged)', matchup(c => {
        c.attacker = { species: 'Wingull', level: 3, ability: 'Keen Eye', item: '', stage: 0 };
        c.defender = { species: 'Pikachu', level: 5, ability: 'Static', item: '', stage: 0 };
        c.move = 'Water Gun';
        c.side = 'foe';
    })],
    ['a burned story boss’s physical move into Reflect', matchup(c => {
        c.attacker = { species: 'Bidoof', level: 6, ability: 'Simple', item: '', stage: 0 };
        c.defender = { species: 'Charmander', level: 5, ability: 'Blaze', item: '', stage: 0 };
        c.move = 'Tackle';
        c.side = 'foe';
        c.foe = 'boss';
        c.burned = true;
        c.screen = true;
    })],
    ['a Wide Open defender (Glaive Rush) behind Reflect', matchup(c => {
        c.attacker = { species: 'Bidoof', level: 6, ability: 'Simple', item: '', stage: 0 };
        c.defender = { species: 'Garchomp', level: 5, ability: 'Sand Veil', item: '', stage: 0 };
        c.move = 'Tackle';
        c.side = 'foe';
        c.screen = true;
        c.wideOpen = true;
    })],
    ['Earthquake on a Grounded Levitate holder (Smack Down)', matchup(c => {
        c.attacker = { species: 'Golem', level: 30, ability: 'Rock Head', item: '', stage: 0 };
        c.defender = { species: 'Bronzong', level: 30, ability: 'Levitate', item: '', stage: 0 };
        c.move = 'Earthquake';
        c.grounded = true;
    })],
    ['Earthquake on a Grounded Flying type (Smack Down)', matchup(c => {
        c.attacker = { species: 'Golem', level: 30, ability: 'Rock Head', item: '', stage: 0 };
        c.defender = { species: 'Pidgeot', level: 30, ability: 'Keen Eye', item: '', stage: 0 };
        c.move = 'Earthquake';
        c.grounded = true;
    })],
    ['a raid boss with a melee move, the defender’s Defense up two', matchup(c => {
        c.attacker = { species: 'Machop', level: 20, ability: 'Guts', item: '', stage: 0 };
        c.defender = { species: 'Geodude', level: 18, ability: 'Rock Head', item: 'defense_scarf', stage: 2 };
        c.move = 'Karate Chop';
        c.side = 'foe';
        c.foe = 'raid';
    })],
    ['Ember in the sun with Sp. Atk up four and a Special Band', matchup(c => {
        c.attacker = { species: 'Charmander', level: 10, ability: 'Blaze', item: 'special_band', stage: 4 };
        c.defender = { species: 'Bulbasaur', level: 8, ability: 'Overgrow', item: '', stage: 0 };
        c.move = 'Ember';
        c.weather = 'sunny';
    })],
    ['Thunder Shock with Sp. Atk up ten into Sp. Def down four: the EoS table, ×2.25 and ÷0.5', matchup(c => {
        c.attacker.stage = 10;
        c.defender.stage = -4;
    })],
    ['Thunder Shock in fog', matchup(c => { c.weather = 'fog'; })],
    ['a critical Thunder Shock', matchup(c => { c.critical = true; })],
    ['Seismic Toss: fixed damage, no layers', matchup(c => {
        c.attacker = { species: 'Machop', level: 12, ability: 'Guts', item: '', stage: 0 };
        c.defender = { species: 'Rattata', level: 9, ability: 'Run Away', item: '', stage: 0 };
        c.move = 'Seismic Toss';
        c.side = 'foe';
    })],
    ['Super Fang on a story boss whose HP grew with a team of three', matchup(c => {
        c.attacker = { species: 'Rattata', level: 9, ability: 'Run Away', item: '', stage: 0 };
        c.defender = { species: 'Bidoof', level: 6, ability: 'Simple', item: '', stage: 0 };
        c.move = 'Super Fang';
        c.foe = 'boss';
        c.teamSize = 3;
    })],
    ['a Ghost-type taking a Normal move', matchup(c => {
        c.attacker = { species: 'Rattata', level: 9, ability: 'Run Away', item: '', stage: 0 };
        c.defender = { species: 'Gastly', level: 9, ability: 'Levitate', item: '', stage: 0 };
        c.move = 'Quick Attack';
    })],
    ['Volt Absorb drinking an Electric move', matchup(c => {
        c.defender = { species: 'Lanturn', level: 5, ability: 'Volt Absorb', item: '', stage: 0 };
    })],
    ['one strike of a multi-hit move', matchup(c => {
        c.attacker = { species: 'Spearow', level: 7, ability: 'Keen Eye', item: '', stage: -3 };
        c.move = 'Fury Attack';
    })],
    ['one strike of a move that always strikes twice', matchup(c => {
        c.attacker = { species: 'Klinklang', level: 20, ability: 'Plus', item: '', stage: 0 };
        c.move = 'Gear Grind';
    })],
    ['one strike of a move that always strikes three times', matchup(c => {
        c.attacker = { species: 'Wugtrio', level: 20, ability: 'Gooey', item: '', stage: 0 };
        c.move = 'Triple Dive';
    })],
];

describe('the damage calculator agrees with the combat resolver', () => {
    for (const [name, inputs] of CASES) {
        it(name, () => {
            const result = calculateMatchup(inputs);
            const accuracy = getPMDMove(inputs.move).accuracy / 100;
            const critRate = moveBaseCritRate(inputs.move);
            const draws = (inputs.critical ? CRITICAL_DRAWS : NORMAL_DRAWS.filter(r => r >= critRate)).filter(r => r < accuracy);
            expect(draws.length).toBeGreaterThanOrEqual(2);
            for (const r of draws) {
                const roll = Math.floor(r * 16);
                const expected = result.noDamage ? 0 : result.rolls[roll].landed;
                expect(strike(inputs, r, result.defenderHp), `${name}, roll ${roll}`).toBe(expected);
            }
        });
    }

    it('covers each layer and each way a hit comes to nothing', () => {
        const results = CASES.map(([, inputs]) => calculateMatchup(inputs));
        expect(results.some(r => r.layers.enemyTuning?.isBoss)).toBe(true);
        expect(results.some(r => r.layers.enemyTuning?.isRaidBoss)).toBe(true);
        expect(results.some(r => r.layers.burnWeakened)).toBe(true);
        expect(results.some(r => r.layers.screenScalar !== 1)).toBe(true);
        expect(results.some(r => r.layers.flat)).toBe(true);
        expect(results.some(r => r.hpMultiplier > 1)).toBe(true);
        expect(results.some(r => r.trace.modifiers.some(m => m.id === 'attack-stage'))).toBe(true);
        expect(results.some(r => r.trace.modifiers.some(m => m.id === 'defense-stage'))).toBe(true);
        expect(results.some(r => r.inputs.attacker.item !== '')).toBe(true);
        expect(results.some(r => r.inputs.defender.item !== '')).toBe(true);
        expect(results.some(r => r.trace.modifiers.some(m => m.id === 'not-team'))).toBe(true);
        expect(results.some(r => r.trace.modifiers.some(m => m.id === 'weather'))).toBe(true);
        expect(results.map(r => r.noDamage)).toEqual(expect.arrayContaining(['absorbed']));
        expect(results.some(r => r.strikes)).toBe(true);
    });
});

/**
 * The Abilities page's "When boosts stack" (Discord #chat, 2026-12-05:
 * "Huge Power + Aggressor"), held to real strikes rather than to the
 * calculator, since two of its claims are about what the calculator's
 * inputs leave out.
 */
describe('the wiki’s ability stacking, struck for real', () => {
    const r = 0.5;
    const hp = 999;
    const azumarill = (ability: string, item = '', stage = 0): CalcInputs => matchup(c => {
        c.attacker = { species: 'Azumarill', level: 40, ability, item, stage };
        c.defender = { species: 'Geodude', level: 40, ability: 'Rock Head', item: '', stage: 0 };
        c.move = 'Aqua Tail';
    });

    // Huge Power is Explorers of Sky's roll (`hugePowerChance`, 33 in 100):
    // every draw at `landed` is under it, so the roll lands (and no crit,
    // whose 12% it is above); every draw at `r` misses it. An Azumarill's
    // species pair puts Huge Power in its second slot, so a strike meant to
    // carry one ability clears that slot (`alone`).
    const landed = 0.2;
    const alone = (body: DungeonEntity) => { delete body.stats.secondAbility; };

    it('multiplies Huge Power, an Attack stage and a Power Band together', () => {
        expect(landed).toBeLessThan(BALANCE.abilities.hugePowerChance);
        const plain = strike(azumarill('Sap Sipper'), landed, hp, alone);
        const huge = strike(azumarill('Huge Power'), landed, hp, alone);
        expect(huge / plain).toBeGreaterThan(1.4);
        expect(huge / plain).toBeLessThan(1.6);
        // A roll that misses is the plain hit: no main-series ×2 underneath.
        expect(strike(azumarill('Huge Power'), r, hp, alone)).toBe(strike(azumarill('Sap Sipper'), r, hp, alone));
        const staged = strike(azumarill('Huge Power', '', 2), landed, hp, alone);
        expect(staged).toBeGreaterThan(huge);
        expect(strike(azumarill('Huge Power', 'power_band', 2), landed, hp, alone)).toBeGreaterThan(staged);
    });

    it('counts Aggressor and Defender in damage: the body’s stats change, and so does the hit', () => {
        const inputs = azumarill('Huge Power');
        const plain = strike(inputs, r, hp);
        const trade = (up: 'atk' | 'def') => (body: DungeonEntity) => {
            const down = up === 'atk' ? 'def' : 'atk';
            body.stats[up] = Math.round(body.stats[up] * STAT_TRADE_UP);
            body.stats[down] = Math.round(body.stats[down] * STAT_TRADE_DOWN);
        };
        expect(strike(inputs, r, hp, trade('atk'))).toBeGreaterThan(plain);
        expect(strike(inputs, r, hp, trade('def'))).toBeLessThan(plain);
    });

    it("reads Azumarill's Huge Power behind Thick Fat, so the page does not list it", () => {
        // Both abilities count (player report 2026-12-05, "Azumarill lacks
        // Huge Power"): Thick Fat guards, and Huge Power's roll is read off
        // either slot.
        expect(DAMAGE_ABILITY_UNREAD.some(row => row.species.includes('Azumarill'))).toBe(false);
        const both = strike(azumarill('Thick Fat'), landed, hp, body => { body.stats.secondAbility = 'Huge Power'; });
        expect(both).toBe(strike(azumarill('Huge Power'), landed, hp, alone));
        // Sap Sipper alone is an Azumarill without Huge Power: the roll's ×1.5.
        const ratio = both / strike(azumarill('Sap Sipper'), landed, hp, alone);
        expect(ratio).toBeGreaterThan(1.4);
        expect(ratio).toBeLessThan(1.6);
    });

    it("reads both of Porygon-Z's damage abilities, so the page does not list it (#6486)", () => {
        expect(DAMAGE_ABILITY_UNREAD.some(row => row.species.includes('Porygon-Z'))).toBe(false);
        // Ice Beam is not Porygon-Z's type, so Adaptability adds nothing to it,
        // and Download raises Special Attack against a Geodude.
        const porygon = (ability: string, second?: string) => strike(matchup(c => {
            c.attacker = { species: 'Porygon-Z', level: 40, ability, item: '', stage: 0 };
            c.defender = { species: 'Geodude', level: 40, ability: 'Rock Head', item: '', stage: 0 };
            c.move = 'Ice Beam';
        }), r, hp, body => {
            if (second) body.stats.secondAbility = second;
            else delete body.stats.secondAbility;
        });
        const both = porygon('Adaptability', 'Download');
        expect(both).toBe(porygon('Download'));
        expect(both).toBeGreaterThan(porygon('Adaptability'));
    });
});
