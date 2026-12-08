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

    it('keeps the slot order rule where both abilities act on the same side', () => {
        // Levitate and Heatproof both act on the hits Bronzong takes; the
        // first wins, as before. No side preference, no change.
        expect(calcAbilityOf(['Levitate', 'Heatproof'], 'defender')).toBe('Levitate');
        expect(calcAbilityOf(['Levitate', 'Heatproof'])).toBe('Levitate');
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
        expect(losing).toMatchInlineSnapshot(`
          [
            "Bronzor defender: Levitate + Heatproof",
            "Bronzong defender: Levitate + Heatproof",
            "Porygon-Z attacker: Adaptability + Download",
          ]
        `);
    });
});
