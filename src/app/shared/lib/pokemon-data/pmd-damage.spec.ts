import { describe, expect, it } from 'vitest';
import { calculatePMDDamage, explainPMDDamage, pmdWeatherScalar } from './pmd-damage';
import { pmdGenerations } from './pmd-generations';
import type { PMDDamageContext } from './pmd-types';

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

/**
 * The three abilities that ARE damage effects but which @smogon/calc cannot
 * work out for itself, so pmd-damage applies them by hand (doc 16). Each is
 * pinned against the same roll without the ability, so the assertion is about
 * the modifier and not about the base numbers.
 */
describe('explicit ability modifiers the calculator cannot reach', () => {
    const base = {
        attackerLevel: 20,
        defenderLevel: 20,
        isCritical: false,
        isTeamMember: true,
    } as const;

    it('Rivalry hits its own gender harder and the other softer', () => {
        const plain = calculatePMDDamage('Nidoran-M', 'Rattata', 'Tackle', {
            ...base,
            attackerAbility: 'Run Away',
        });
        const same = calculatePMDDamage('Nidoran-M', 'Rattata', 'Tackle', {
            ...base,
            attackerAbility: 'Rivalry',
            attackerGender: 'M',
            defenderGender: 'M',
        });
        const opposite = calculatePMDDamage('Nidoran-M', 'Rattata', 'Tackle', {
            ...base,
            attackerAbility: 'Rivalry',
            attackerGender: 'M',
            defenderGender: 'F',
        });
        expect(same.damage[1]).toBeGreaterThan(plain.damage[1]);
        expect(opposite.damage[1]).toBeLessThan(plain.damage[1]);
    });

    it('Rivalry switches off when either side is genderless', () => {
        // `null` — a Magnemite, a legendary bird — is a real answer and not a
        // missing one, and it turns the ability off in both directions. This
        // is why the entity's gender has to reach the calculator: left to the
        // species default, a genderless Pokémon would have been handed an
        // invented 'M' and fought as though Rivalry applied.
        for (const genders of [
            { attackerGender: 'M', defenderGender: null },
            { attackerGender: null, defenderGender: 'F' },
            { attackerGender: null, defenderGender: null },
        ] as const) {
            const plain = calculatePMDDamage('Nidoran-M', 'Magnemite', 'Tackle', {
                ...base,
                attackerAbility: 'Run Away',
                ...genders,
            });
            const withAbility = calculatePMDDamage('Nidoran-M', 'Magnemite', 'Tackle', {
                ...base,
                attackerAbility: 'Rivalry',
                ...genders,
            });
            expect(withAbility.damage).toEqual(plain.damage);
        }
    });

    it('Rivalry is applied exactly once, at the calculator’s stated size', () => {
        // The trap this pins. @smogon/calc really does implement Rivalry, and
        // a Pokemon built WITHOUT a gender inherits its species' default one —
        // so before the genders were threaded in, a holder was already
        // collecting ×1.25 off two invented genders, and an explicit modifier
        // of ours on top would have squared it. Held against an ability the
        // calc has no damage rule for at all, so both runs take the identical
        // path through it, the gap is the mainline multiplier and nothing more.
        const inert = calculatePMDDamage('Nidoran-M', 'Rattata', 'Tackle', {
            ...base,
            attackerAbility: 'Run Away',
            attackerGender: 'M',
            defenderGender: 'M',
        });
        const same = calculatePMDDamage('Nidoran-M', 'Rattata', 'Tackle', {
            ...base,
            attackerAbility: 'Rivalry',
            attackerGender: 'M',
            defenderGender: 'M',
        });
        // Mainline's same-gender ×1.25, which the calc owns (no BALANCE knob).
        expect(same.damage[1]).toBe(Math.floor(inert.damage[1] * 1.25));
    });

    it('Scrappy lets Normal reach a Ghost without flattening its other type', () => {
        // Gengar is Ghost/Poison. Without Scrappy a Normal move is a halved
        // immunity (×0.5, Explorers of Sky): half of what Scrappy deals.
        const halved = calculatePMDDamage('Rattata', 'Gengar', 'Tackle', { ...base });
        const scrappy = calculatePMDDamage('Rattata', 'Gengar', 'Tackle', {
            ...base,
            attackerAbility: 'Scrappy',
        });
        expect(halved.typeEffectiveness).toBe(0.5);
        expect(scrappy.damage[1]).toBeGreaterThan(halved.damage[1]);
        // The Ghost slot is neutralised, not the whole type line: Normal on
        // the remaining Poison is a plain 1×, so this reads as neutral.
        expect(scrappy.typeEffectiveness).toBe(1);
    });

    it('Scrappy leaves everything that is not a Ghost immunity alone', () => {
        const plain = calculatePMDDamage('Rattata', 'Zubat', 'Tackle', { ...base });
        const scrappy = calculatePMDDamage('Rattata', 'Zubat', 'Tackle', {
            ...base,
            attackerAbility: 'Scrappy',
        });
        expect(scrappy.damage).toEqual(plain.damage);
        // And it is typed on the MOVE: a Scrappy Water Gun still cannot
        // touch a Ghost, because the ability only names Normal and Fighting.
        const waterOnGhost = calculatePMDDamage('Psyduck', 'Gengar', 'Water Gun', {
            ...base,
            attackerAbility: 'Scrappy',
        });
        const plainWater = calculatePMDDamage('Psyduck', 'Gengar', 'Water Gun', { ...base });
        expect(waterOnGhost.damage).toEqual(plainWater.damage);
    });

    it('the Plus/Minus scalar lifts special damage only', () => {
        const special = (scalar?: number) =>
            calculatePMDDamage('Plusle', 'Rattata', 'Thunder Shock', {
                ...base,
                attackerAbility: 'Plus',
                pairSpecialScalar: scalar,
            }).damage[1];
        expect(special(1.5)).toBeGreaterThan(special());
        // A physical swing is untouched — it is a Sp. Atk boost, not a
        // damage one, and the ability's own text says so.
        const physical = (scalar?: number) =>
            calculatePMDDamage('Plusle', 'Rattata', 'Tackle', {
                ...base,
                attackerAbility: 'Plus',
                pairSpecialScalar: scalar,
            }).damage;
        expect(physical(1.5)).toEqual(physical());
        // Absent (the partner is not on the floor) must be exactly ×1.
        expect(special(1)).toBe(special());
    });
});

describe('Hex against a statused target', () => {
    const base = {
        attackerLevel: 30,
        defenderLevel: 30,
        isCritical: false,
        isTeamMember: true,
    } as const;
    const hex = (defenderHasStatus: boolean) =>
        explainPMDDamage('Misdreavus', 'Abra', 'Hex', { ...base, defenderHasStatus });

    it('deals half again as much to a target with a bad status condition', () => {
        const healthy = hex(false);
        const statused = hex(true);
        expect(statused.trace.beforeSpread).toBeCloseTo(healthy.trace.beforeSpread! * 1.5, 9);
        expect(statused.trace.modifiers).toContainEqual(expect.objectContaining({ id: 'move-rule', factor: 1.5 }));
        expect(healthy.trace.modifiers.map(m => m.id)).not.toContain('move-rule');
        const [low, high] = healthy.result.damage;
        expect(statused.result.damage[0]).toBeGreaterThanOrEqual(Math.floor(low * 1.5) - 1);
        expect(statused.result.damage[1]).toBeGreaterThanOrEqual(Math.floor(high * 1.5) - 1);
        expect(statused.result.damage[1]).toBeLessThanOrEqual(Math.ceil(high * 1.5) + 1);
    });

    it('leaves a healthy target and every other move alone', () => {
        expect(hex(false).result.damage).toEqual(
            calculatePMDDamage('Misdreavus', 'Abra', 'Hex', base).damage,
        );
        // Shadow Ball, same type and user: the status flag changes nothing.
        expect(calculatePMDDamage('Misdreavus', 'Abra', 'Shadow Ball', { ...base, defenderHasStatus: true }).damage)
            .toEqual(calculatePMDDamage('Misdreavus', 'Abra', 'Shadow Ball', { ...base, defenderHasStatus: false }).damage);
    });
});

/**
 * Venoshock (Gates to Infinity, Super Mystery Dungeon; Bulbapedia): double
 * damage on a poisoned or badly poisoned target. The dungeon's statuses never
 * reach @smogon/calc, so before `defenderPoisoned` the move hit a poisoned
 * target exactly as hard as a healthy one.
 */
describe('Venoshock on a poisoned target', () => {
    const base = {
        attackerLevel: 20,
        defenderLevel: 20,
        attackerHp: 50,
        defenderHp: 50,
        isCritical: false,
        isTeamMember: true,
    } as const;
    const hit = (context: Partial<PMDDamageContext>) =>
        calculatePMDDamage('Ekans', 'Machop', 'Venoshock', { ...base, ...context });

    it('doubles its damage when the target is poisoned', () => {
        const healthy = hit({});
        const poisoned = hit({ defenderPoisoned: true, defenderHasStatus: true });
        expect(poisoned.damageRolls.length).toBe(healthy.damageRolls.length);
        poisoned.damageRolls.forEach((roll, i) => {
            expect(roll).toBeGreaterThanOrEqual(healthy.damageRolls[i] * 2 - 1);
            expect(roll).toBeLessThanOrEqual(healthy.damageRolls[i] * 2 + 1);
        });
    });

    it('is unchanged by any other affliction', () => {
        expect(hit({ defenderHasStatus: true }).damageRolls).toEqual(hit({}).damageRolls);
    });

    it('is the only move the flag doubles', () => {
        const sludge = (defenderPoisoned: boolean) => calculatePMDDamage('Ekans', 'Machop', 'Sludge', {
            ...base, defenderPoisoned, defenderHasStatus: defenderPoisoned,
        });
        expect(sludge(true).damageRolls).toEqual(sludge(false).damageRolls);
    });
});

describe('a main-series immunity is real half damage (Explorers of Sky, #5647)', () => {
    const base = { attackerLevel: 30, defenderLevel: 30, isTeamMember: true } as const;

    it('Normal and Fighting into a Ghost deal half of what the same hit deals to an Exposed one', () => {
        for (const [attacker, move] of [['Rattata', 'Tackle'], ['Machop', 'Low Kick'], ['Machop', 'Karate Chop']] as const) {
            const halved = explainPMDDamage(attacker, 'Haunter', move, base);
            const exposed = calculatePMDDamage(attacker, 'Haunter', move, { ...base, defenderExposed: true });
            // Haunter is Ghost/Poison: Normal on Poison is ×1, Fighting ×0.7.
            expect(halved.result.typeEffectiveness, move).toBeCloseTo(exposed.typeEffectiveness * 0.5, 10);
            expect(halved.trace.immunityHalved, move).toBe(true);
            // Same base roll, half the factor: the middle lands within a
            // point of half the Exposed middle after both round down.
            const mid = (r: readonly [number, number]) => (r[0] + r[1]) / 2;
            expect(Math.abs(mid(halved.result.damage) - mid(exposed.damage) / 2), move).toBeLessThanOrEqual(1);
            expect(halved.result.damage[0], move).toBeGreaterThan(1);
        }
    });

    it('Ground into a Flying type is half of the grounded hit Gravity allows', () => {
        const halved = calculatePMDDamage('Diglett', 'Pidgey', 'Earthquake', base);
        const grounded = calculatePMDDamage('Diglett', 'Pidgey', 'Earthquake', { ...base, gravity: true });
        expect(halved.typeEffectiveness).toBe(0.5);
        expect(grounded.typeEffectiveness).toBe(1);
        expect(Math.abs(halved.damage[1] - grounded.damage[1] / 2)).toBeLessThanOrEqual(1);
    });

    it('Erratic Player makes the halved immunity ×0.25', () => {
        const erratic = calculatePMDDamage('Rattata', 'Gastly', 'Tackle', { ...base, iqSkills: ['Erratic Player'] });
        expect(erratic.typeEffectiveness).toBe(0.25);
        expect(erratic.damage[1]).toBeGreaterThan(1);
    });

    it('types never grant an immunity: Ghost into Normal and Electric into Ground are halved too (owner 2026-12-10)', () => {
        for (const [attacker, defender, move] of [['Gastly', 'Rattata', 'Lick'], ['Pikachu', 'Diglett', 'Thunder Shock']] as const) {
            const halved = explainPMDDamage(attacker, defender, move, base);
            expect(halved.result.typeEffectiveness, move).toBe(0.5);
            expect(halved.trace.immunityHalved, move).toBe(true);
            expect(halved.result.damage[0], move).toBeGreaterThan(1);
        }
        expect(calculatePMDDamage('Pikachu', 'Diglett', 'Thunder Shock', { ...base, iqSkills: ['Erratic Player'] })
            .typeEffectiveness).toBe(0.25);
        expect(explainPMDDamage('Rattata', 'Pidgey', 'Tackle', base).trace.immunityHalved).toBeUndefined();
    });

    it('an ability still grants one: Levitate reports a Ground move as 0, on every damage path, until Gravity', () => {
        const levitate = { ...base, defenderAbility: 'Levitate' };
        const floated = calculatePMDDamage('Diglett', 'Bronzor', 'Earthquake', levitate);
        expect(floated.typeEffectiveness).toBe(0);
        expect(floated.damage).toEqual([1, 1]);
        expect(calculatePMDDamage('Diglett', 'Bronzor', 'Magnitude', { ...levitate, magnitudeLevel: 7 }).typeEffectiveness).toBe(0);
        const fissure = calculatePMDDamage('Diglett', 'Bronzor', 'Fissure', { ...levitate, defenderHp: 30 });
        expect(fissure.typeEffectiveness).toBe(0);
        expect(fissure.damage).toEqual([0, 0]);
        expect(calculatePMDDamage('Diglett', 'Bronzor', 'Earthquake', { ...levitate, gravity: true }).typeEffectiveness)
            .toBeGreaterThan(0);
        expect(calculatePMDDamage('Diglett', 'Bronzor', 'Earthquake', { ...base, defenderAbility: 'Heatproof' }).typeEffectiveness)
            .toBeGreaterThan(0);
    });
});

/**
 * The regular attack is typeless: it hits every Ghost as it hits anyone
 * (owner report, 2026-12-07). The defender is retyped to a type the move
 * hits neutrally before the calc rolls, and the calc's clone merges the
 * species' type list by index, so a one-type list left a dual type's
 * SECOND slot behind: Sableye (Dark/Ghost) rolled as Normal/Ghost, the calc
 * returned 0 and the floor turned it into 1. Every species with a Ghost
 * type, in either slot, formes included.
 */
describe('the typeless regular attack on every Ghost', () => {
    const ghosts = [...pmdGenerations.get(9).species]
        .filter(s => s.types.includes('Ghost'))
        .map(s => s.name);
    // The body's abilities, named as the combat resolver names them: a
    // Shedinja's Wonder Guard is the resolver's to apply (it lets a typeless
    // swing through), and the calc's own copy zeroed the neutral roll.
    const abilitiesOf = (name: string): string[] =>
        Object.values(pmdGenerations.get(9).species.get(name)?.abilities ?? {});

    it('finds Ghosts in both slots', () => {
        const second = ghosts.filter(name => pmdGenerations.get(9).species.get(name)?.types[1] === 'Ghost');
        expect(ghosts).toContain('Gastly');
        expect(second).toEqual(expect.arrayContaining(['Sableye', 'Froslass', 'Rotom', 'Golett', 'Honedge']));
        expect(abilitiesOf('Shedinja')).toContain('Wonder Guard');
    });

    it.each(ghosts)('%s takes the neutral roll, ×1', defender => {
        const { result, trace } = explainPMDDamage('Eevee', defender, 'Tackle', {
            attackerLevel: 50, defenderLevel: 50, typeless: true,
            attackerAbilities: ['Run Away'], defenderAbilities: abilitiesOf(defender),
        });
        expect(result.typeEffectiveness).toBe(1);
        expect(trace.mainlineTypeFactor).toBe(1);
        expect(trace.pmdTypeFactor).toBe(1);
        expect(trace.immunityHalved).toBeFalsy();
        expect(trace.mainlineRange?.[0]).toBeGreaterThan(1);
        expect(result.damage[0]).toBeGreaterThan(1);
    });
});
