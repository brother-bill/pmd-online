import { PMD_ABILITY_EFFECTS, getPMDAbilityDesc, getPMDAbilityMechanic } from './pmd-ability-effects';
import { pmdGenerations } from './pmd-move-adapter';

describe('pmd-ability-effects', () => {
    const gen = pmdGenerations.get(9);

    it('every table key is a REAL @pkmn ability name (guards silent lookup misses)', () => {
        const bad: string[] = [];
        for (const key of Object.keys(PMD_ABILITY_EFFECTS)) {
            const ability = gen.abilities.get(key);
            if (!ability || ability.name !== key) bad.push(key);
        }
        // A mismatch here means species.abilities['0'] would never equal the
        // key, so the PMD text/mechanic silently never applies.
        expect(bad).toEqual([]);
    });

    it('each entry’s `name` field matches its key', () => {
        for (const [key, eff] of Object.entries(PMD_ABILITY_EFFECTS)) {
            expect(eff.name).toBe(key);
        }
    });

    it('resolves PMD description for a covered ability, undefined otherwise', () => {
        expect(getPMDAbilityDesc('Static')).toMatch(/12% chance to become paralyzed/);
        expect(getPMDAbilityDesc('Levitate')).toMatch(/immune to Ground/);
        expect(getPMDAbilityDesc('Some Fake Ability')).toBeUndefined();
        expect(getPMDAbilityDesc(null)).toBeUndefined();
    });

    it('exposes structured mechanics for the effects the engine will read', () => {
        expect(getPMDAbilityMechanic('Static')).toEqual({
            kind: 'contactStatus',
            status: 'paralysis',
            chance: 0.12,
        });
        expect(getPMDAbilityMechanic('Rough Skin')).toEqual({ kind: 'contactRecoil', fraction: 0.5 });
        expect(getPMDAbilityMechanic('Limber')).toEqual({
            kind: 'statusImmunity',
            statuses: ['paralysis'],
        });
        // Damage-shaped abilities are documented as handled by @smogon/calc
        expect(getPMDAbilityMechanic('Blaze')).toEqual({ kind: 'smogonDamage' });
    });

    it('has broad coverage of the classic PMD ability roster', () => {
        expect(Object.keys(PMD_ABILITY_EFFECTS).length).toBeGreaterThanOrEqual(90);
    });
});
