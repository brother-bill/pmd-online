import { describe, expect, it } from 'vitest';

import { calcAbilityActsOn, calcAbilityOf, calculatePMDDamage, isCalcAbility } from './pmd-damage';
import { pmdGenerations } from './pmd-generations';
import { eosAbilities } from './pmd-species-adapter';

/**
 * Both of a body's abilities work at once (Explorers of Sky), but
 * @smogon/calc's Pokemon holds ONE, so `calcAbilityOf` picks it per side of
 * the hit. Player report 2026-12-05: Azumarill "lacks Huge Power". It had
 * it (`eosAbilities` gives Thick Fat and Huge Power), but the calc was
 * handed the first in slot order on both sides, so its own attacks carried
 * Thick Fat and Huge Power never doubled a thing. Since 2026-12-07 Huge
 * Power is Explorers of Sky's 33% roll at ×1.5, applied by pmd-damage off
 * the whole list, so it counts from either slot and the calc never holds it.
 */

const LEVEL = 30;

function hit(
    attacker: string,
    defender: string,
    move: string,
    side: { attacker?: readonly string[]; defender?: readonly string[]; powerAbilityFired?: boolean },
) {
    return calculatePMDDamage(attacker, defender, move, {
        attackerLevel: LEVEL,
        defenderLevel: LEVEL,
        attackerAbilities: side.attacker ?? [],
        defenderAbilities: side.defender ?? [],
        powerAbilityFired: side.powerAbilityFired,
    }).damage[1];
}

describe('two abilities, one calc slot', () => {
    it('gives Azumarill both of its Explorers of Sky abilities', () => {
        expect(eosAbilities('Azumarill')).toEqual(['Thick Fat', 'Huge Power']);
        expect(eosAbilities('Marill')).toEqual(['Thick Fat', 'Huge Power']);
    });

    it("hands the calc neither of Azumarill's abilities: both are applied by hand", () => {
        // Huge Power is Explorers of Sky's roll, applied by pmd-damage off
        // the whole ability list (2026-12-07), so the calc never holds it;
        // Thick Fat is the calc's own rule, applied there too (ability
        // audit, 2026-12-07), and `pmd-ability-coverage.spec.ts` holds both.
        const both = eosAbilities('Azumarill');
        expect(isCalcAbility('Huge Power')).toBe(false);
        expect(isCalcAbility('Thick Fat')).toBe(false);
        expect(calcAbilityOf(both, 'attacker')).toBeUndefined();
        expect(calcAbilityOf(both, 'defender')).toBeUndefined();
    });

    it("reads Azumarill's Huge Power from its second slot: ×1.5 when the roll lands", () => {
        const both = hit('Azumarill', 'Snorlax', 'Waterfall', { attacker: eosAbilities('Azumarill'), powerAbilityFired: true });
        const hugePower = hit('Azumarill', 'Snorlax', 'Waterfall', { attacker: ['Huge Power'], powerAbilityFired: true });
        const thickFatOnly = hit('Azumarill', 'Snorlax', 'Waterfall', { attacker: ['Thick Fat'], powerAbilityFired: true });
        expect(both).toBe(hugePower);
        expect(both / thickFatOnly).toBeGreaterThan(1.4);
        expect(both / thickFatOnly).toBeLessThan(1.6);
        // A roll that missed is the plain hit.
        expect(hit('Azumarill', 'Snorlax', 'Waterfall', { attacker: eosAbilities('Azumarill') })).toBe(
            hit('Azumarill', 'Snorlax', 'Waterfall', { attacker: ['Thick Fat'] }),
        );
    });

    it('still halves the Fire hits Azumarill takes', () => {
        const both = hit('Charizard', 'Azumarill', 'Flamethrower', { defender: eosAbilities('Azumarill') });
        const thickFat = hit('Charizard', 'Azumarill', 'Flamethrower', { defender: ['Thick Fat'] });
        // A list with no calc ability hands the calc "No Ability" rather
        // than the species' own first (Thick Fat again): Huge Power does
        // nothing to a hit taken.
        const none = hit('Charizard', 'Azumarill', 'Flamethrower', { defender: ['Huge Power'] });
        expect(both).toBe(thickFat);
        expect(both).toBeLessThan(none * 0.6);
    });

    it("hands the calc Bronzong's Levitate, and halves its Fire hits by hand (#6486)", () => {
        // Levitate and Heatproof both act on the hits Bronzong takes. The
        // calc holds Levitate; Heatproof is pmd-damage's own modifier, so
        // the slot no longer costs it its Fire half.
        expect(isCalcAbility('Heatproof')).toBe(false);
        expect(calcAbilityOf(['Levitate', 'Heatproof'], 'defender')).toBe('Levitate');
        expect(calcAbilityOf(['Levitate', 'Heatproof'])).toBe('Levitate');
        const both = hit('Charizard', 'Bronzong', 'Flamethrower', { defender: eosAbilities('Bronzong') });
        const levitate = hit('Charizard', 'Bronzong', 'Flamethrower', { defender: ['Levitate'] });
        expect(eosAbilities('Bronzong')).toEqual(['Levitate', 'Heatproof']);
        expect(both / levitate).toBeCloseTo(0.5, 1);
        expect(both).toBe(hit('Charizard', 'Bronzong', 'Flamethrower', { defender: ['Heatproof'] }));
    });

    it("hands the calc Porygon-Z's Adaptability, and applies its Download by hand (#6486)", () => {
        expect(isCalcAbility('Download')).toBe(false);
        expect(calcAbilityOf(eosAbilities('Porygon-Z'), 'attacker')).toBe('Adaptability');
        // Geodude's Sp. Def is under its Defense, so Download raises the
        // special side: Ice Beam (not Porygon-Z's type, so Adaptability adds
        // nothing) lands half again as hard, and Tackle does not.
        const ice = (abilities: readonly string[]) => hit('Porygon-Z', 'Geodude', 'Ice Beam', { attacker: abilities });
        expect(ice(eosAbilities('Porygon-Z')) / ice(['Adaptability'])).toBeCloseTo(1.5, 1);
        expect(ice(eosAbilities('Porygon-Z'))).toBe(ice(['Download']));
        const tackle = (abilities: readonly string[]) => hit('Porygon-Z', 'Geodude', 'Tackle', { attacker: abilities });
        expect(tackle(['Download'])).toBe(tackle([]));
        // Against a body whose Defense is the lower, the physical side.
        const scratch = (abilities: readonly string[]) => hit('Porygon-Z', 'Chansey', 'Tackle', { attacker: abilities });
        expect(scratch(['Download']) / scratch([])).toBeCloseTo(1.5, 1);
        // Adaptability still doubles its own type beside Download.
        const own = (abilities: readonly string[]) => hit('Porygon-Z', 'Chansey', 'Tri Attack', { attacker: abilities });
        expect(own(eosAbilities('Porygon-Z')) / own(['Download'])).toBeCloseTo(4 / 3, 1);
    });

    it("gives Alolan Persian's attacks its Technician, and the hits it takes its Fur Coat", () => {
        const both = eosAbilities('Persian-Alola');
        expect(both).toEqual(['Fur Coat', 'Technician']);
        expect(calcAbilityOf(both, 'attacker')).toBe('Technician');
        expect(calcAbilityOf(both, 'defender')).toBe('Fur Coat');
        const bite = (abilities: readonly string[]) => hit('Persian-Alola', 'Geodude', 'Bite', { attacker: abilities });
        expect(bite(both) / bite([])).toBeCloseTo(1.5, 1);
    });

    it('lists every Explorers of Sky species that still loses a calc ability to the one slot', () => {
        // Two abilities the calc applies, acting on the same side: the
        // second does nothing there. A new pair here is a decision to make
        // (an explicit modifier in pmd-damage.ts), not a list to grow.
        const losing: string[] = [];
        for (const species of pmdGenerations.get(9).species) {
            if (species.forme || species.num > 493) continue;
            const abilities = eosAbilities(species.name);
            if (abilities.length < 2 || !abilities.every(isCalcAbility)) continue;
            for (const side of ['attacker', 'defender'] as const) {
                if (abilities.every(name => calcAbilityActsOn(name, side))) {
                    losing.push(`${species.name} ${side}: ${abilities.join(' + ')}`);
                }
            }
        }
        // None is left since #6486 (Bronzor's and Bronzong's Heatproof,
        // Porygon-Z's Download).
        expect(losing).toEqual([]);
    });
});
