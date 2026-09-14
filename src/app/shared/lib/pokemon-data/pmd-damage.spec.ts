import { describe, expect, it } from 'vitest';
import { calculatePMDDamage, pmdWeatherScalar } from './pmd-damage';

/**
 * PMD pinch abilities (doc 16 / PMD rule): below 25% HP, Torrent doubles
 * Water moves, Blaze Fire, Overgrow Grass, Swarm Bug. The regression this
 * pins: @smogon/calc receives no curHP, so its own mainline pinch logic
 * never fires — the PMD multiplier in pmd-damage.ts is the only source.
 */
describe('PMD pinch abilities', () => {
    const base = {
        attackerLevel: 20,
        defenderLevel: 20,
        attackerAbility: 'Torrent',
        isCritical: false,
        isTeamMember: true,
    } as const;

    it('Torrent doubles Water damage below 25% HP', () => {
        const healthy = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', {
            ...base,
            attackerHpFraction: 1,
        });
        const pinch = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', {
            ...base,
            attackerHpFraction: 0.2,
        });
        // Compare max rolls — floor() on the min roll can hide a clean 2x
        expect(pinch.damage[1]).toBeGreaterThanOrEqual(healthy.damage[1] * 2 - 1);
        expect(pinch.damage[1]).toBeLessThanOrEqual(healthy.damage[1] * 2 + 1);
    });

    it('stays inactive at exactly 25% HP and above', () => {
        const at25 = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', {
            ...base,
            attackerHpFraction: 0.25,
        });
        const full = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', {
            ...base,
            attackerHpFraction: 1,
        });
        expect(at25.damage).toEqual(full.damage);
    });

    it('does not boost off-type moves', () => {
        const pinch = calculatePMDDamage('Piplup', 'Zubat', 'Pound', {
            ...base,
            attackerHpFraction: 0.1,
        });
        const full = calculatePMDDamage('Piplup', 'Zubat', 'Pound', {
            ...base,
            attackerHpFraction: 1,
        });
        expect(pinch.damage).toEqual(full.damage);
    });

    it('missing HP fraction is treated as full HP (no accidental boost)', () => {
        const omitted = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', { ...base });
        const full = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', {
            ...base,
            attackerHpFraction: 1,
        });
        expect(omitted.damage).toEqual(full.damage);
    });

    it('Guts doubles physical damage while statused (PMD rule)', () => {
        const ctx = { ...base, attackerAbility: 'Guts' };
        const calm = calculatePMDDamage('Machop', 'Zubat', 'Karate Chop', {
            ...ctx,
            attackerHasStatus: false,
        });
        const statused = calculatePMDDamage('Machop', 'Zubat', 'Karate Chop', {
            ...ctx,
            attackerHasStatus: true,
        });
        expect(statused.damage[1]).toBeGreaterThanOrEqual(calm.damage[1] * 2 - 1);
        // Special moves are untouched
        const specialCalm = calculatePMDDamage('Machop', 'Zubat', 'Swift', {
            ...ctx,
            attackerHasStatus: false,
        });
        const specialStatused = calculatePMDDamage('Machop', 'Zubat', 'Swift', {
            ...ctx,
            attackerHasStatus: true,
        });
        expect(specialStatused.damage).toEqual(specialCalm.damage);
    });

    it('Marvel Scale cuts physical damage while the defender is statused', () => {
        const ctx = { ...base, attackerAbility: undefined, defenderAbility: 'Marvel Scale' };
        const healthy = calculatePMDDamage('Machop', 'Milotic', 'Karate Chop', {
            ...ctx,
            defenderHasStatus: false,
        });
        const statused = calculatePMDDamage('Machop', 'Milotic', 'Karate Chop', {
            ...ctx,
            defenderHasStatus: true,
        });
        expect(statused.damage[1]).toBeLessThan(healthy.damage[1]);
    });

    it('Intimidate reduces incoming physical damage by 20% (PMD rule)', () => {
        const plain = calculatePMDDamage('Machop', 'Gyarados', 'Karate Chop', {
            ...base,
            attackerAbility: undefined,
        });
        const intimidated = calculatePMDDamage('Machop', 'Gyarados', 'Karate Chop', {
            ...base,
            attackerAbility: undefined,
            defenderAbility: 'Intimidate',
        });
        expect(intimidated.damage[1]).toBeLessThan(plain.damage[1]);
        expect(intimidated.damage[1]).toBeGreaterThanOrEqual(Math.floor(plain.damage[1] * 0.8) - 1);
    });

    it('defender HP reaches the engine: Multiscale halves only at full HP', () => {
        const ctx = { ...base, attackerAbility: undefined, defenderAbility: 'Multiscale' };
        const fullHp = calculatePMDDamage('Machop', 'Dragonite', 'Karate Chop', {
            ...ctx,
            defenderHpFraction: 1,
        });
        const hurt = calculatePMDDamage('Machop', 'Dragonite', 'Karate Chop', {
            ...ctx,
            defenderHpFraction: 0.6,
        });
        expect(hurt.damage[1]).toBeGreaterThan(fullHp.damage[1]);
    });

    it('attacker HP reaches the engine for non-pinch abilities (Defeatist)', () => {
        const ctx = { ...base, attackerAbility: 'Defeatist' };
        const healthy = calculatePMDDamage('Archeops', 'Zubat', 'Rock Slide', {
            ...ctx,
            attackerHpFraction: 1,
        });
        const wounded = calculatePMDDamage('Archeops', 'Zubat', 'Rock Slide', {
            ...ctx,
            attackerHpFraction: 0.4,
        });
        expect(wounded.damage[1]).toBeLessThan(healthy.damage[1]);
    });

    it('covers all four pinch abilities with their matching type', () => {
        const cases = [
            { species: 'Charmander', ability: 'Blaze', move: 'Ember' },
            { species: 'Bulbasaur', ability: 'Overgrow', move: 'Vine Whip' },
            { species: 'Caterpie', ability: 'Swarm', move: 'Bug Bite' },
        ];
        for (const c of cases) {
            const healthy = calculatePMDDamage(c.species, 'Zubat', c.move, {
                ...base,
                attackerAbility: c.ability,
                attackerHpFraction: 1,
            });
            const pinch = calculatePMDDamage(c.species, 'Zubat', c.move, {
                ...base,
                attackerAbility: c.ability,
                attackerHpFraction: 0.1,
            });
            expect(pinch.damage[1], `${c.ability} should double ${c.move}`).toBeGreaterThan(
                healthy.damage[1] * 1.8,
            );
        }
    });
});

/**
 * Weather → damage regression: the store's lowercase tokens must map to
 * @smogon/calc's case-sensitive Weather union. The bug this pins: `weather:
 * context.weather as any` passed 'sunny' straight through, the calc ignored
 * the unknown string, and weather NEVER changed damage.
 */
describe('weather damage modifiers', () => {
    const base = {
        attackerLevel: 20,
        defenderLevel: 20,
        isCritical: false,
        isTeamMember: true,
    } as const;

    it('sunny boosts Fire damage and weakens Water', () => {
        const clearFire = calculatePMDDamage('Charmander', 'Zubat', 'Ember', { ...base });
        const sunnyFire = calculatePMDDamage('Charmander', 'Zubat', 'Ember', {
            ...base,
            weather: 'sunny',
        });
        expect(sunnyFire.damage[1]).toBeGreaterThan(clearFire.damage[1]);

        const clearWater = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', { ...base });
        const sunnyWater = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', {
            ...base,
            weather: 'sunny',
        });
        expect(sunnyWater.damage[1]).toBeLessThan(clearWater.damage[1]);
    });

    it('rain boosts Water damage', () => {
        const clear = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', { ...base });
        const rain = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', {
            ...base,
            weather: 'rain',
        });
        expect(rain.damage[1]).toBeGreaterThan(clear.damage[1]);
    });

    /**
     * The two EoS-only skies (doc 17). `@smogon/calc` has no Field for
     * either, so `pmdWeatherScalar` is their single application — and both
     * key off the MOVE's type, not the attacker's.
     */
    it('fog halves Electric moves and leaves every other type alone', () => {
        const clearZap = calculatePMDDamage('Pikachu', 'Rattata', 'Thunder Shock', { ...base });
        const foggyZap = calculatePMDDamage('Pikachu', 'Rattata', 'Thunder Shock', {
            ...base,
            weather: 'fog',
        });
        expect(foggyZap.damage[1]).toBe(Math.max(1, Math.floor(clearZap.damage[1] * 0.5)));

        const clearWater = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', { ...base });
        const foggyWater = calculatePMDDamage('Piplup', 'Zubat', 'Bubble', {
            ...base,
            weather: 'fog',
        });
        expect(foggyWater.damage).toEqual(clearWater.damage);
    });

    it('cloudy weakens every non-Normal move by a quarter, Normal untouched', () => {
        const clearZap = calculatePMDDamage('Pikachu', 'Rattata', 'Thunder Shock', { ...base });
        const cloudyZap = calculatePMDDamage('Pikachu', 'Rattata', 'Thunder Shock', {
            ...base,
            weather: 'cloudy',
        });
        expect(cloudyZap.damage[1]).toBe(Math.max(1, Math.floor(clearZap.damage[1] * 0.75)));

        const clearTackle = calculatePMDDamage('Rattata', 'Zubat', 'Tackle', { ...base });
        const cloudyTackle = calculatePMDDamage('Rattata', 'Zubat', 'Tackle', {
            ...base,
            weather: 'cloudy',
        });
        expect(cloudyTackle.damage).toEqual(clearTackle.damage);
    });

    /**
     * EoS snow is the chip + visibility sky, not a damage one — and the
     * calc's gen-9 'Snow' (which hands Ice defenders +50% Def) is expressly
     * NOT what it maps to.
     */
    it('snow changes no damage at all', () => {
        const clear = calculatePMDDamage('Piplup', 'Snorunt', 'Bubble', { ...base });
        const snow = calculatePMDDamage('Piplup', 'Snorunt', 'Bubble', {
            ...base,
            weather: 'snow',
        });
        expect(snow.damage).toEqual(clear.damage);
    });
});

/** The pure scalar behind the two EoS-only weathers (doc 17). */
describe('pmdWeatherScalar', () => {
    it('is exactly 1 for every weather with a mainline equivalent', () => {
        for (const weather of ['sunny', 'rain', 'sandstorm', 'hail', 'snow', null, undefined]) {
            expect(pmdWeatherScalar(weather, 'Electric')).toBe(1);
            expect(pmdWeatherScalar(weather, 'Normal')).toBe(1);
        }
    });

    it('fog halves Electric only; cloudy spares Normal only', () => {
        expect(pmdWeatherScalar('fog', 'Electric')).toBe(0.5);
        expect(pmdWeatherScalar('fog', 'Normal')).toBe(1);
        expect(pmdWeatherScalar('fog', 'Water')).toBe(1);
        expect(pmdWeatherScalar('cloudy', 'Normal')).toBe(1);
        expect(pmdWeatherScalar('cloudy', 'Electric')).toBe(0.75);
        expect(pmdWeatherScalar('cloudy', 'Water')).toBe(0.75);
    });
});
