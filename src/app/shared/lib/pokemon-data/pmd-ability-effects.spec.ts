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

    it('resolves the description for a covered ability, undefined otherwise', () => {
        expect(getPMDAbilityDesc('Static')).toMatch(/12% chance to be paralyzed/);
        expect(getPMDAbilityDesc('Levitate')).toMatch(/It floats/);
        expect(getPMDAbilityDesc('Some Fake Ability')).toBeUndefined();
        expect(getPMDAbilityDesc(null)).toBeUndefined();
    });

    it('exposes structured mechanics for the effects the engine will read', () => {
        expect(getPMDAbilityMechanic('Static')).toEqual({
            kind: 'contactStatus',
            status: 'paralysis',
            chance: 0.12,
            physicalOnly: true,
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

    /**
     * The distinction this table now carries, fenced so it cannot rot back
     * into one undifferentiated pile of "described, does nothing".
     */
    it('reserves `none` for Levitate, which another system owns', () => {
        const inert = Object.values(PMD_ABILITY_EFFECTS).filter(e => e.mechanic.kind === 'none');
        // Levitate is a movement rule resolved by terrain-traversal and never
        // reaches this engine. Anything else that is doing nothing has to say
        // WHY, via `declined` — that is what stops a silent gap.
        expect(inert.map(e => e.name)).toEqual(['Levitate']);
    });

    it('every declined ability states a reason worth reading', () => {
        const declined = Object.values(PMD_ABILITY_EFFECTS).filter(
            e => e.mechanic.kind === 'declined',
        );
        expect(declined.length).toBeGreaterThan(0);
        for (const effect of declined) {
            const { mechanic } = effect;
            if (mechanic.kind !== 'declined') throw new Error('filtered above');
            // The reason is printed verbatim in the wiki, so it has to be a
            // sentence rather than a shrug.
            expect(mechanic.reason.length, effect.name).toBeGreaterThan(30);
            expect(mechanic.reason.trim().endsWith('.'), effect.name).toBe(true);
        }
    });

    it('the retagged batch really carries the mechanic it claims', () => {
        // Spot-checks across the shapes, so a mass retag that lost a field
        // fails here rather than in a dungeon.
        expect(getPMDAbilityMechanic('Super Luck')).toEqual({
            kind: 'critBoost',
            bonus: expect.any(Number),
        });
        expect(getPMDAbilityMechanic('Rock Head')).toEqual({ kind: 'noRecoil' });
        expect(getPMDAbilityMechanic('Wonder Guard')).toEqual({ kind: 'superEffectiveOnly' });
        expect(getPMDAbilityMechanic('Soundproof')).toEqual({
            kind: 'moveFlagImmunity',
            flag: 'sound',
        });
        expect(getPMDAbilityMechanic('Cute Charm')).toEqual({
            kind: 'contactStatus',
            status: 'infatuation',
            chance: expect.any(Number),
            physicalOnly: true,
        });
        // Physical hits only, on every body (owner 2026-12-21, #7240); Stench
        // was not in that call and still answers any damaging hit.
        for (const [name, status] of [['Static', 'paralysis'], ['Poison Point', 'poison'], ['Flame Body', 'burn']] as const) {
            expect(getPMDAbilityMechanic(name), name).toEqual({
                kind: 'contactStatus',
                status,
                chance: 0.12,
                physicalOnly: true,
            });
        }
        expect(getPMDAbilityMechanic('Stench')).not.toHaveProperty('physicalOnly');
        // Rivalry, Scrappy and Plus/Minus are the damage path's, not ours.
        for (const name of ['Rivalry', 'Scrappy', 'Plus', 'Minus']) {
            expect(getPMDAbilityMechanic(name), name).toEqual({ kind: 'smogonDamage' });
        }
    });

    it('Chlorophyll and Swift Swim name the store’s own weather tokens', () => {
        // The weather-SETTER mechanic says 'sun' and the dungeon store says
        // 'sunny'. A mechanic keyed off `getWeather()` has to use the store's
        // word, or it compiles, ships, and silently never fires.
        expect(getPMDAbilityMechanic('Chlorophyll')).toEqual({
            kind: 'weatherDoubleStrike',
            weather: 'sunny',
        });
        expect(getPMDAbilityMechanic('Swift Swim')).toEqual({
            kind: 'weatherDoubleStrike',
            weather: 'rain',
        });
        expect(getPMDAbilityMechanic('Sand Veil')).toMatchObject({ weather: 'sandstorm' });
        expect(getPMDAbilityMechanic('Hydration')).toMatchObject({ weather: 'rain' });
        expect(getPMDAbilityMechanic('Rain Dish')).toMatchObject({ weather: 'rain' });
    });
});
