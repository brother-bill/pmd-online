import { calculatePMDDamage } from './pmd-damage';
import { PMD_ABILITY_EFFECTS } from './pmd-ability-effects';
import type { PMDDamageContext } from './pmd-types';

/**
 * The damage halves of the abilities the coverage audit gave rows to
 * (docs/audit/ability-coverage.md, 2026-12-07). The calculator already
 * applied each one before it had a row; these hold the multipliers the rows'
 * lines promise, read off the shipped `calculatePMDDamage`, so a calc bump
 * that changes one fails here until the line says the new number.
 *
 * Every hit is Mew into Mew at level 50: a neutral body that holds
 * Synchronize, which no hit reads, so the ability under test is the only
 * thing that moves.
 */

type Side = 'attacker' | 'defender';

function total(move: string, side: Side, ability: string | null, extra: Partial<PMDDamageContext> = {}): number {
    const held = ability ? [ability] : [];
    const result = calculatePMDDamage('Mew', 'Mew', move, {
        attackerLevel: 50,
        defenderLevel: 50,
        attackerAbilities: side === 'attacker' ? held : [],
        defenderAbilities: side === 'defender' ? held : [],
        ...extra,
    });
    return result.damageRolls.reduce((sum, roll) => sum + roll, 0);
}

function ratio(ability: string, move: string, side: Side, extra: Partial<PMDDamageContext> = {}): number {
    return total(move, side, ability, extra) / total(move, side, null, extra);
}

/** A Mew whose Defense is under its Sp. Def (Download reads the two). */
const LOW_DEFENSE = { atk: 100, def: 80, spAtk: 100, spDef: 120 };

/** [ability, move, side, the ratio its line promises, context]. */
const PROMISED: [string, string, Side, number, Partial<PMDDamageContext>?][] = [
    ['Strong Jaw', 'Crunch', 'attacker', 1.5],
    ['Strong Jaw', 'Tackle', 'attacker', 1],
    ['Tough Claws', 'Tackle', 'attacker', 1.3],
    ['Tough Claws', 'Flamethrower', 'attacker', 1],
    ['Mega Launcher', 'Dark Pulse', 'attacker', 1.5],
    ['Mega Launcher', 'Crunch', 'attacker', 1],
    ['Sharpness', 'Leaf Blade', 'attacker', 1.5],
    ['Sharpness', 'Night Slash', 'attacker', 1.5],
    ['Sharpness', 'Tackle', 'attacker', 1],
    ['Sheer Force', 'Flamethrower', 'attacker', 1.3],
    ['Sheer Force', 'Earthquake', 'attacker', 1],
    ['Water Bubble', 'Surf', 'attacker', 2],
    ['Water Bubble', 'Flamethrower', 'defender', 0.5],
    ['Fluffy', 'Tackle', 'defender', 0.5],
    ['Fluffy', 'Flamethrower', 'defender', 2],
    ['Fluffy', 'Fire Punch', 'defender', 1],
    ['Fur Coat', 'Tackle', 'defender', 0.5],
    ['Fur Coat', 'Surf', 'defender', 1],
    ['Punk Rock', 'Hyper Voice', 'attacker', 1.3],
    ['Punk Rock', 'Hyper Voice', 'defender', 0.5],
    ['Steelworker', 'Flash Cannon', 'attacker', 1.5],
    ['Transistor', 'Thunderbolt', 'attacker', 1.3],
    ["Dragon's Maw", 'Dragon Claw', 'attacker', 1.5],
    ['Sand Force', 'Rock Slide', 'attacker', 1.3, { weather: 'sandstorm' }],
    ['Sand Force', 'Rock Slide', 'attacker', 1],
    ['Sand Force', 'Surf', 'attacker', 1, { weather: 'sandstorm' }],
    ['Purifying Salt', 'Shadow Ball', 'defender', 0.5],
    // Applied by pmd-damage, not the calc (#6486). Mew's two defenses are
    // equal, so Download raises the special side.
    ['Heatproof', 'Flamethrower', 'defender', 0.5],
    ['Heatproof', 'Surf', 'defender', 1],
    ['Download', 'Flamethrower', 'attacker', 1.5],
    ['Download', 'Tackle', 'attacker', 1],
    // A target whose Defense is the lower: the physical side, and under
    // Wonder Room (the two traded, as the calc reads them) the special one.
    ['Download', 'Tackle', 'attacker', 1.5, { defenderStats: LOW_DEFENSE }],
    ['Download', 'Flamethrower', 'attacker', 1, { defenderStats: LOW_DEFENSE }],
    ['Download', 'Flamethrower', 'attacker', 1.5, { defenderStats: LOW_DEFENSE, wonderRoom: true }],
];

describe('pmd-ability coverage: the damage halves the rows promise', () => {
    it.each(PROMISED)('%s: %s (%s) ×%s', (ability, move, side, promised, extra) => {
        expect(PMD_ABILITY_EFFECTS[ability]?.mechanic.kind).toBe('smogonDamage');
        // The calc rounds through 4096ths and the PMD rolls, so "1.5" lands
        // within a few hundredths of it, never on the next number's side.
        expect(ratio(ability, move, side, extra)).toBeCloseTo(promised, 1);
    });

    it('gives a body whose abilities are all off no ability in the calc, not its species’ first', () => {
        // Walrein's first ability is Thick Fat. Under Gastro Acid (or a Mold
        // Breaker's hit) the engine hands the calc an empty list, and the calc
        // used to fill that with the species' own Thick Fat.
        const fire = (context: Partial<PMDDamageContext>) =>
            calculatePMDDamage('Charmander', 'Walrein', 'Flamethrower', {
                attackerLevel: 50,
                defenderLevel: 50,
                ...context,
            }).damage[1];
        const suppressed = fire({ defenderAbilities: [] });
        const thickFat = fire({ defenderAbilities: ['Thick Fat'] });
        expect(suppressed).toBeGreaterThan(thickFat * 1.8);
        expect(suppressed).toBe(fire({ defenderAbilities: ['Ice Body'] }));
        // A caller naming no ability at all still gets the species default,
        // which the calc applies to the Attack stat and this file to the
        // damage: the same half, a point apart at most.
        expect(Math.abs(fire({}) - thickFat)).toBeLessThanOrEqual(1);
    });

    it('applies both of Marill’s abilities, neither in the calc', () => {
        const hit = (move: string, attackerAbilities: string[], defenderAbilities: string[]) =>
            calculatePMDDamage('Azumarill', 'Azumarill', move, {
                attackerLevel: 50,
                defenderLevel: 50,
                attackerAbilities,
                defenderAbilities,
                powerAbilityFired: true,
            }).damage[1];
        const both = ['Thick Fat', 'Huge Power'];
        // Huge Power's landed roll (×1.5) reaches a physical hit even with
        // Thick Fat in the first slot.
        expect(hit('Aqua Tail', both, ['Telepathy']) / hit('Aqua Tail', ['Thick Fat'], ['Telepathy'])).toBeCloseTo(1.5, 1);
        // Thick Fat still halves Ice taken with Huge Power beside it.
        expect(hit('Ice Beam', ['Telepathy'], both) / hit('Ice Beam', ['Telepathy'], ['Huge Power'])).toBeCloseTo(0.5, 1);
    });

    it.each([
        ['Weak Armor', 'Bullet Seed'],
        ['Stamina', 'Bullet Seed'],
        ['Water Compaction', 'Water Shuriken'],
        ['Wind Rider', 'Hurricane'],
    ])('never hands the calc %s, which the resolver applies when a hit lands (#6486, part 8)', (ability, move) => {
        // The calc changed the stat between the strikes of one multi-strike
        // roll (Bullet Seed ×1.41 into Weak Armor), and zeroed a wind hit
        // into Wind Rider. The dungeon rolls each strike alone and turns the
        // wind move away first, so neither was ever its rule there; now the
        // calc holds none of them, whatever the strike count.
        expect(PMD_ABILITY_EFFECTS[ability]?.mechanic.kind).not.toBe('smogonDamage');
        expect(ratio(ability, move, 'defender')).toBe(1);
    });

    it.each([
        ['Intrepid Sword', 'Tackle', 'attacker'],
        ['Dauntless Shield', 'Tackle', 'defender'],
    ] as const)('never hands the calc %s, whose stage the floor entry raises for real (#6486, part 10)', (ability, move, side) => {
        // The calc added its +1 stage to every hit (Tackle ×1.47 from Zacian,
        // ×0.68 into Zamazenta), before the floor began and after a Wonder
        // Tile took the stage away. The stage is raised on the stage path as
        // the holder arrives now, and the damage step reads it from there.
        expect(PMD_ABILITY_EFFECTS[ability]?.mechanic.kind).toBe('floorEntryStatRise');
        expect(ratio(ability, move, side)).toBe(1);
    });

    it('gives the calc Bruxish’s Strong Jaw, never its Dazzling, which the resolver applies', () => {
        const bite = (abilities: string[]) =>
            calculatePMDDamage('Bruxish', 'Mew', 'Crunch', {
                attackerLevel: 50,
                defenderLevel: 50,
                attackerAbilities: abilities,
            }).damage[1];
        expect(bite(['Dazzling', 'Strong Jaw']) / bite(['Dazzling'])).toBeCloseTo(1.5, 1);
    });
});
