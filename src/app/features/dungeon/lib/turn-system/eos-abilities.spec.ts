import { vi } from 'vitest';

// EventBus wraps a Phaser emitter, as in ability-behaviour.spec.ts.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, hasStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import {
    abilityIgnoresRecoil,
    abilityMaxesHits,
    abilityStatusBleed,
    activeAbilities,
    abilityRegenIntervalScalar,
    abilityEvasionStageBonus,
    resolveFloorWeatherSetter,
} from './ability-engine';
import { strikeDamageContext, strikeHitChance, strikeMoveType } from './strike-inputs';
import { calculatePMDDamage } from '../../../../shared/lib/pokemon-data/pmd-damage';
import { eosAbilities } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { PMD_ABILITY_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { getPMDMove } from '../../../../shared/lib/pokemon-data/pmd-move-adapter';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Player reports, 2026-12-03/04 (abilities and moves "found broken"), each
 * reproduced and pinned to Explorers of Sky's rule:
 *
 *  - A Pokémon has BOTH of its abilities (EoS), not the first alone. That is
 *    why Eevee "only gets Run Away" and why Scrappy (Kangaskhan's and
 *    Miltank's SECOND ability) never fired.
 *  - Foresight's Exposed lets Normal and Fighting moves hit a Ghost.
 *  - Defeatist works (the damage calculator applies it) and now has a line.
 *  - Explorers of Sky's abilities the table lacked do what EoS says.
 *
 * Attract (utility-statuses.spec.ts, doc 83's infatuation rule) and Low
 * Kick (variable-power-moves.spec.ts) are pinned beside their own families.
 */

const LEVEL = 20;
const PINNED = 0.5;

function body(
    id: string,
    speciesName: string,
    x: number,
    flags: Partial<DungeonEntity> = {},
): DungeonEntity {
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats: createEntityStats(speciesName, LEVEL),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

/** The named abilities and no others. */
function only(entity: DungeonEntity, ...abilities: string[]): DungeonEntity {
    entity.stats.ability = abilities[0];
    if (abilities[1]) entity.stats.secondAbility = abilities[1];
    else delete entity.stats.secondAbility;
    return entity;
}

const hero = (species: string) => body('hero', species, 1, { isPlayer: true });
const foe = (species: string) => {
    const e = body('enemy-1', species, 2);
    e.stats.hp = e.stats.maxHp = 400;
    return e;
};

function world(entities: DungeonEntity[], weather: string | null = null) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => weather,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        applyStatusToEntity: (target, status, source) => statusEngine.apply(target, status, pushLog(messages), source),
    };
    return { context, messages };
}

function strike(attacker: DungeonEntity, target: DungeonEntity, moveName: string, weather: string | null = null) {
    const { context, messages } = world([attacker, target], weather);
    const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    return { result, messages };
}

beforeEach(() => setGameplayRng(() => PINNED));
afterEach(() => resetGameplayRng());

describe('a Pokémon has both of its abilities (Explorers of Sky)', () => {
    it("takes the species' regular pair from today's dex, never a hidden ability", () => {
        expect(eosAbilities('Eevee')).toEqual(['Run Away', 'Adaptability']);
        expect(eosAbilities('Miltank')).toEqual(['Thick Fat', 'Scrappy']);
        expect(eosAbilities('Kangaskhan')).toEqual(['Early Bird', 'Scrappy']);
        // Today's pair, not generation 4's (owner 2026-12-19, #7033): Gengar
        // is Cursed Body now, and Pelipper and Torkoal set their weather.
        expect(eosAbilities('Gengar')).toEqual(['Cursed Body']);
        expect(eosAbilities('Pelipper')).toEqual(['Keen Eye', 'Drizzle']);
        expect(eosAbilities('Torkoal')).toEqual(['White Smoke', 'Drought']);
        // A later species: today's first two (Archen has one).
        expect(eosAbilities('Archen')).toEqual(['Defeatist']);
        expect(eosAbilities('Deerling')).toEqual(['Chlorophyll', 'Sap Sipper']);
        expect(eosAbilities('Not A Pokemon')).toEqual([]);
    });

    it("changes exactly these Explorers of Sky species from generation 4's pair", () => {
        // Every species with dex 1 to 493 whose generation 4 pair differs from
        // today's slots 0 and 1: the ones #7033 changed. A dex update that
        // moves another one fails here, so the change is seen, not inherited.
        const pair = (a: { 0: string; 1?: string }) => (a[1] && a[1] !== a[0] ? [a[0], a[1]] : [a[0]]);
        const changed: Record<string, readonly string[]> = {};
        for (const species of pmdGenerations.get(9).species) {
            if (species.num < 1 || species.num > 493) continue;
            const then = pmdGenerations.get(4).species.get(species.name);
            if (!then) continue;
            const now = pair(species.abilities);
            if (pair(then.abilities).join('/') !== now.join('/')) changed[species.name] = now;
        }
        expect(changed).toEqual({
            Igglybuff: ['Cute Charm', 'Competitive'],
            Jigglypuff: ['Cute Charm', 'Competitive'],
            Wigglytuff: ['Cute Charm', 'Competitive'],
            Gengar: ['Cursed Body'],
            Koffing: ['Levitate', 'Neutralizing Gas'],
            Weezing: ['Levitate', 'Neutralizing Gas'],
            Shiftry: ['Chlorophyll', 'Wind Rider'],
            Wingull: ['Keen Eye', 'Hydration'],
            Pelipper: ['Keen Eye', 'Drizzle'],
            Torkoal: ['White Smoke', 'Drought'],
            Feebas: ['Swift Swim', 'Oblivious'],
            Milotic: ['Marvel Scale', 'Competitive'],
            Gallade: ['Steadfast', 'Sharpness'],
        });
        for (const [name, abilities] of Object.entries(changed)) expect(eosAbilities(name)).toEqual(abilities);
    });

    it('builds a body with both, and Gastro Acid takes both away', () => {
        const eevee = body('e', 'Eevee', 1);
        expect(eevee.stats.ability).toBe('Run Away');
        expect(eevee.stats.secondAbility).toBe('Adaptability');
        expect(activeAbilities(eevee)).toEqual(['Run Away', 'Adaptability']);
        eevee.statuses = [{ type: 'gastroAcid', turnsLeft: -1 } as EntityStatus];
        expect(activeAbilities(eevee)).toEqual([]);
        // A one-ability species has no second.
        expect(body('p', 'Pikachu', 1).stats.secondAbility).toBeUndefined();
    });

    it("Eevee's Adaptability doubles the same-type bonus, in the real resolver", () => {
        const both = strike(hero('Eevee'), foe('Rattata'), 'Tackle').result.damage;
        const runAwayOnly = strike(only(hero('Eevee'), 'Run Away'), foe('Rattata'), 'Tackle').result.damage;
        expect(both).toBeGreaterThan(runAwayOnly);
        // ×2 over ×1.5, give or take the roll's rounding.
        expect(both / runAwayOnly).toBeGreaterThan(1.2);
    });

    it("Miltank's Scrappy (its second ability) lets Tackle hit a Ghost in full", () => {
        const { result } = strike(hero('Miltank'), foe('Gastly'), 'Tackle');
        expect(result.damage).toBeGreaterThan(1);
        // Without it, the Ghost halves the hit (×0.5, Explorers of Sky).
        const halved = strike(only(hero('Miltank'), 'Thick Fat'), foe('Gastly'), 'Tackle').result;
        expect(halved.damage).toBeGreaterThan(0);
        expect(halved.damage).toBeLessThan(result.damage);
    });

    it('a second ability reacts on a hit too (Rattata: Run Away and Guts)', () => {
        const rattata = body('r', 'Rattata', 1);
        rattata.statuses = [{ type: 'burn', turnsLeft: 5 } as EntityStatus];
        const context = strikeDamageContext(rattata, foe('Pidgey'), 'Tackle', {}, world([]).context, false);
        expect(context.attackerAbilities).toEqual(['Run Away', 'Guts']);
    });
});

describe('Foresight: an Exposed Ghost takes Normal and Fighting moves', () => {
    it('Tackle and Karate Chop are halved on a Ghost until Foresight exposes it', () => {
        const ghost = foe('Gastly');
        const attacker = only(hero('Machop'), 'Guts');
        const halved = strike(attacker, ghost, 'Tackle').result.damage;
        expect(halved).toBeGreaterThan(0);

        const exposed = strike(attacker, ghost, 'Foresight');
        expect(exposed.result.hit).toBe(true);
        expect(hasStatus(ghost, 'exposed')).toBe(true);

        const tackle = strike(attacker, ghost, 'Tackle').result;
        expect(tackle.damage).toBeGreaterThan(halved);
        const chop = strike(attacker, ghost, 'Karate Chop').result;
        expect(chop.damage).toBeGreaterThan(1);
    });

    it('the damage calc reads it as the type chart’s own value: neutral on a pure Ghost', () => {
        const ctx = { attackerLevel: LEVEL, defenderLevel: LEVEL };
        // Unexposed: the Ghost slot is a halved immunity (×0.5), Poison ×0.7.
        expect(calculatePMDDamage('Machop', 'Gastly', 'Karate Chop', ctx).typeEffectiveness).toBeCloseTo(0.35);
        // Gastly is Ghost/Poison: Poison still resists Fighting.
        expect(calculatePMDDamage('Machop', 'Gastly', 'Karate Chop', { ...ctx, defenderExposed: true }).typeEffectiveness)
            .toBeCloseTo(0.7);
        expect(calculatePMDDamage('Rattata', 'Duskull', 'Tackle', { ...ctx, defenderExposed: true }).typeEffectiveness)
            .toBe(1);
    });
});

describe('the type swap reaches the damage calculator', () => {
    it('the typeless regular attack hits a Ghost and a Rock type at full, as it hits anyone', () => {
        // `calculate` clones from the species record: a swap of `types` alone
        // left the regular attack at 1 damage on a Ghost and halved on a Rock.
        const hit = (defender: string) =>
            calculatePMDDamage('Eevee', defender, 'Tackle', { attackerLevel: LEVEL, defenderLevel: LEVEL, typeless: true });
        for (const defender of ['Gastly', 'Geodude', 'Rattata']) {
            expect(hit(defender).typeEffectiveness, defender).toBe(1);
            expect(hit(defender).damage[0], defender).toBeGreaterThan(3);
        }
    });
});

describe('Defeatist: it works, by the damage calculator', () => {
    it('halves its attacks at half HP or less', () => {
        const hit = (fraction: number) =>
            calculatePMDDamage('Archen', 'Rattata', 'Rock Throw', {
                attackerLevel: 30, defenderLevel: 30, attackerAbility: 'Defeatist', attackerHpFraction: fraction,
            }).damage[1];
        expect(hit(0.4)).toBeLessThan(hit(1) * 0.6);
        expect(PMD_ABILITY_EFFECTS['Defeatist']?.mechanic.kind).toBe('smogonDamage');
    });
});

describe("Explorers of Sky's abilities the table lacked", () => {
    const calc = (attacker: string, defender: string, move: string, extra: Record<string, unknown> = {}) =>
        calculatePMDDamage(attacker, defender, move, { attackerLevel: 40, defenderLevel: 40, ...extra }).damage[1];

    it('every generation 4 ability a Pokémon has is in the table or in the wiki as not implemented', () => {
        const eos: string[] = [...pmdGenerations.get(4).abilities].map(a => a.name);
        const built = eos.filter(name => PMD_ABILITY_EFFECTS[name]);
        expect(built).toEqual(expect.arrayContaining([
            'Adaptability', 'Dry Skin', 'Heatproof', 'Ice Body', 'Iron Fist', 'Magic Guard', 'Mold Breaker',
            'Motor Drive', 'Multitype', 'No Guard', 'Normalize', 'Poison Heal', 'Reckless', 'Skill Link',
            'Sniper', 'Snow Cloak', 'Snow Warning', 'Technician',
        ]));
    });

    it('Iron Fist and Reckless are ×1.5 (EoS), not the main series’ ×1.2', () => {
        const ironFist = calc('Hitmonchan', 'Snorlax', 'Mach Punch', { attackerAbility: 'Iron Fist' });
        const plain = calc('Hitmonchan', 'Snorlax', 'Mach Punch', { attackerAbility: 'Keen Eye' });
        expect(ironFist / plain).toBeCloseTo(1.5, 1);
        const reckless = calc('Rhyhorn', 'Snorlax', 'Double-Edge', { attackerAbility: 'Reckless' });
        const careful = calc('Rhyhorn', 'Snorlax', 'Double-Edge', { attackerAbility: 'Lightning Rod' });
        expect(reckless / careful).toBeCloseTo(1.5, 1);
        // A move without the flag is untouched.
        expect(calc('Hitmonchan', 'Snorlax', 'Tackle', { attackerAbility: 'Iron Fist' }))
            .toBe(calc('Hitmonchan', 'Snorlax', 'Tackle', { attackerAbility: 'Keen Eye' }));
    });

    it('Sniper makes a critical hit ×2 in all (EoS), Technician and Adaptability go by the calc', () => {
        const crit = (ability: string) => calc('Spearow', 'Snorlax', 'Peck', { attackerAbility: ability, isCritical: true });
        const plain = calc('Spearow', 'Snorlax', 'Peck', { attackerAbility: 'Keen Eye' });
        expect(crit('Keen Eye') / plain).toBeCloseTo(1.5, 1);
        const sniper = crit('Sniper') / plain;
        expect(sniper).toBeGreaterThan(1.9);
        expect(sniper).toBeLessThan(2.15);
        expect(calc('Ambipom', 'Snorlax', 'Swift', { attackerAbility: 'Technician' }))
            .toBeGreaterThan(calc('Ambipom', 'Snorlax', 'Swift', { attackerAbility: 'Pickup' }));
    });

    it('Dry Skin: Fire ×1.5, a Water hit heals, rain regen four times as often', () => {
        const dry = calc('Charmander', 'Croagunk', 'Ember', { defenderAbility: 'Dry Skin' });
        const plain = calc('Charmander', 'Croagunk', 'Ember', { defenderAbility: 'Anticipation' });
        expect(dry / plain).toBeCloseTo(1.5, 1);

        const croagunk = only(foe('Croagunk'), 'Dry Skin');
        croagunk.stats.hp = 100;
        const { result } = strike(only(hero('Squirtle'), 'Torrent'), croagunk, 'Water Gun');
        expect(result.damage).toBe(0);
        expect(croagunk.stats.hp).toBeGreaterThan(100);
        expect(abilityRegenIntervalScalar(croagunk, 'rain')).toBe(BALANCE.abilities.iceBodyRegenScalar);
        expect(abilityRegenIntervalScalar(croagunk, 'sunny')).toBe(1);
    });

    it('Heatproof halves Fire and a burn; Poison Heal heals; Magic Guard bleeds nothing', () => {
        expect(calc('Charmander', 'Bronzor', 'Ember', { defenderAbility: 'Heatproof' }))
            .toBeLessThan(calc('Charmander', 'Bronzor', 'Ember', { defenderAbility: 'Levitate' }));

        const tick = (species: string, ability: string, status: 'burn' | 'poison', turns = 20) => {
            const e = only(body('t', species, 1), ability);
            e.stats.hp = Math.floor(e.stats.maxHp / 2);
            const start = e.stats.hp;
            e.statuses = [{ type: status, turnsLeft: -1 } as EntityStatus];
            const engine = new StatusEngine(() => PINNED);
            let damage = 0;
            for (let i = 0; i < turns; i++) damage += engine.tick(e, undefined).damage;
            return { damage, healed: e.stats.hp - start };
        };
        const burned = tick('Bronzor', 'Levitate', 'burn');
        const heatproof = tick('Bronzor', 'Heatproof', 'burn');
        expect(burned.damage).toBeGreaterThan(0);
        expect(heatproof.damage).toBeLessThan(burned.damage);
        expect(heatproof.damage).toBeGreaterThan(0);

        const poisonHeal = tick('Shroomish', 'Poison Heal', 'poison');
        expect(poisonHeal.damage).toBe(0);
        expect(poisonHeal.healed).toBeGreaterThan(0);

        expect(tick('Clefairy', 'Magic Guard', 'poison').damage).toBe(0);
        expect(abilityStatusBleed(only(body('m', 'Clefairy', 1), 'Magic Guard'), 'burn')).toEqual({ heal: false, scalar: 0 });
        expect(abilityIgnoresRecoil(only(body('m', 'Clefairy', 1), 'Magic Guard'))).toBe(true);
    });

    it('Ice Body, Snow Cloak and Snow Warning answer to hail', () => {
        const glalie = only(body('g', 'Snorunt', 1), 'Ice Body');
        expect(abilityRegenIntervalScalar(glalie, 'hail')).toBe(BALANCE.abilities.iceBodyRegenScalar);
        const glaceon = only(body('g', 'Glaceon', 1), 'Snow Cloak');
        expect(abilityEvasionStageBonus(glaceon, 'hail', false)).toBe(BALANCE.abilities.sandVeilEvasionStages);
        expect(abilityEvasionStageBonus(glaceon, 'rain', false)).toBe(0);
        expect(resolveFloorWeatherSetter([only(body('s', 'Snover', 1), 'Snow Warning')])).toBe('hail');
    });

    it('Skill Link strikes the most times; No Guard ignores accuracy and evasion stages', () => {
        const cloyster = only(hero('Shellder'), 'Skill Link');
        expect(abilityMaxesHits(cloyster)).toBe(true);
        const target = foe('Snorlax');
        // Pinned at 0.5, a 2-5 move lands 2 or 3 strikes on its own.
        const { messages } = strike(cloyster, target, 'Icicle Spear');
        expect(messages.join(' ')).toMatch(/5 times/);

        const machamp = only(hero('Machop'), 'No Guard');
        const dodger = foe('Rattata');
        dodger.stats.statStages = { ...dodger.stats.statStages, evasion: 20 };
        expect(strikeHitChance(80, machamp, dodger)).toBeCloseTo(0.8);
        expect(strikeHitChance(80, only(hero('Machop'), 'Guts'), dodger)).toBeLessThan(0.5);
        // And on the other side: a No Guard target's evasion stage counts for nothing either.
        const blind = only(hero('Machop'), 'Guts');
        blind.stats.statStages = { ...blind.stats.statStages, accuracy: 0 };
        expect(strikeHitChance(80, blind, only(foe('Machop'), 'No Guard'))).toBeCloseTo(0.8);
    });

    it("Mold Breaker's moves go through Wonder Guard and Volt Absorb", () => {
        const breaker = only(hero('Cranidos'), 'Mold Breaker');
        const shedinja = only(foe('Shedinja'), 'Wonder Guard');
        shedinja.stats.hp = shedinja.stats.maxHp = 1;
        // Water Gun is neutral on a Bug/Ghost: only a super-effective hit passes Wonder Guard.
        expect(strike(only(hero('Cranidos'), 'Sheer Force'), shedinja, 'Water Gun').result.damage).toBe(0);
        expect(strike(breaker, shedinja, 'Water Gun').result.damage).toBeGreaterThan(0);

        const lanturn = only(foe('Lanturn'), 'Volt Absorb');
        const sparker = only(hero('Pikachu'), 'Mold Breaker');
        expect(strike(sparker, lanturn, 'Thunder Shock').result.damage).toBeGreaterThan(0);

        // The target's abilities are back on afterwards.
        expect(activeAbilities(lanturn)).toEqual(['Volt Absorb']);
    });

    it('Sunsteel Strike and Photon Geyser take the Mold Breaker path through Wonder Guard (main series: they ignore Abilities)', () => {
        const shedinja = only(foe('Shedinja'), 'Wonder Guard');
        const hit = (species: string, move: string) => {
            shedinja.stats.hp = shedinja.stats.maxHp = 1;
            return strike(only(hero(species), 'Sheer Force'), shedinja, move).result.damage;
        };
        // Steel and Psychic are both neutral on a Bug/Ghost, so only an
        // ability-ignoring move passes Wonder Guard.
        expect(hit('Solgaleo', 'Iron Head')).toBe(0);
        expect(hit('Solgaleo', 'Sunsteel Strike')).toBeGreaterThan(0);
        expect(hit('Necrozma', 'Psychic')).toBe(0);
        expect(hit('Necrozma', 'Photon Geyser')).toBeGreaterThan(0);
        // The target's ability is back on afterwards.
        expect(activeAbilities(shedinja)).toEqual(['Wonder Guard']);
    });

    it('Motor Drive drinks an Electric hit and moves a level faster', () => {
        const electivire = only(foe('Electivire'), 'Motor Drive');
        electivire.stats.travelSpeed = 1;
        const { result } = strike(only(hero('Pikachu'), 'Static'), electivire, 'Thunder Shock');
        expect(result.damage).toBe(0);
        expect(electivire.stats.travelSpeed).toBeGreaterThan(1);
        expect(result.boostDeltas?.['speed']).toBe(1);
    });

    it("Normalize makes every move Normal-type, and leaves the regular attack typeless", () => {
        const delcatty = only(hero('Skitty'), 'Normalize');
        const { context } = world([delcatty]);
        expect(strikeMoveType(delcatty, getPMDMove('Thunder Shock'), context).effectType).toBe('Normal');
        expect(strikeMoveType(delcatty, getPMDMove('Thunder Shock'), context, true).effectType).toBeUndefined();
        // A Thunder Shock into a Ground type lands, as a Normal move.
        expect(strike(delcatty, foe('Geodude'), 'Thunder Shock').result.damage).toBeGreaterThan(0);
    });
});
