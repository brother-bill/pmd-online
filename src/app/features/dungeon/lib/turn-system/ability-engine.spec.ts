import {
    abilityBlocksStatus,
    abilityBellyDrainSteps,
    abilityDropsSecondaries,
    resolveDefenderOnHit,
    abilityAbsorbs,
    abilityBlocksCrit,
    abilitySurvivesOHKO,
    abilityAccuracyStageBonus,
    resolveFloorWeatherSetter,
    resolveWeatherVerdicts,
    weatherSetterVerdicts,
    abilityAnchorsItem,
    abilityBlocksMoveFlag,
    abilityBlocksSecondaries,
    abilityCritBonus,
    abilityCuresInWeather,
    abilityDoubleStrikes,
    abilityEvasionStageBonus,
    abilityExtraPpCost,
    abilityIgnoresRecoil,
    abilityMaxesOffenseOnCrit,
    abilityPairSpecialScalar,
    abilityPausesAfterMove,
    abilityPicksUpOnFloorEntry,
    abilityRegenIntervalScalar,
    abilityResistsWarp,
    abilityReversesDrain,
    abilitySecondaryChanceScalar,
    abilitySleepAura,
    abilityStatChangeScalar,
    abilityStatusDuration,
    abilitySuppressesExplosions,
    abilityWondersGuard,
    applyUnburdenOnItemLoss,
    type AbilityHitHooks,
} from './ability-engine';
import { StatusEngine, hasStatus } from './status-engine';
import type { DungeonEntity } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import type { PMDMove } from '../../../../shared/lib/pokemon-data';
import { pushLog } from '../../../../../testing/log-text';
import { BALANCE } from '../../../../shared/config/balance.config';

function ent(id: string, ability: string, hp = 30): DungeonEntity {
    return {
        id,
        speciesName: id,
        stats: { ability, hp, maxHp: 30 },
    } as unknown as DungeonEntity;
}

function physicalMove(): PMDMove {
    return { category: 'Physical' } as PMDMove;
}
function specialMove(): PMDMove {
    return { category: 'Special' } as PMDMove;
}

/** Hooks harness with a scripted RNG queue and recorded effects. */
function harness(rolls: number[]) {
    const statuses: { id: string; status: StatusType }[] = [];
    const recoils: { id: string; amount: number }[] = [];
    const messages: string[] = [];
    let i = 0;
    const hooks: AbilityHitHooks = {
        rng: () => rolls[i++] ?? 0.99,
        applyStatus: (e, s) => {
            statuses.push({ id: e.id, status: s });
            return true; // simulate a successful (non-immune) application
        },
        dealRecoil: (e, amount) => recoils.push({ id: e.id, amount }),
        addMessage: pushLog(messages),
    };
    return { hooks, statuses, recoils, messages };
}

describe('ability-engine: status immunity (StatusEngine chokepoint)', () => {
    it('blocks the exact statuses each immunity ability names', () => {
        expect(abilityBlocksStatus(ent('a', 'Limber'), 'paralysis')).toBe(true);
        expect(abilityBlocksStatus(ent('a', 'Limber'), 'burn')).toBe(false);
        expect(abilityBlocksStatus(ent('a', 'Immunity'), 'poison')).toBe(true);
        expect(abilityBlocksStatus(ent('a', 'Immunity'), 'badPoison')).toBe(true);
        expect(abilityBlocksStatus(ent('a', 'Insomnia'), 'sleep')).toBe(true);
        expect(abilityBlocksStatus(ent('a', 'Insomnia'), 'yawn')).toBe(true);
        expect(abilityBlocksStatus(ent('a', 'Own Tempo'), 'confusion')).toBe(true);
        expect(abilityBlocksStatus(ent('a', 'Water Veil'), 'burn')).toBe(true);
        expect(abilityBlocksStatus(ent('a', 'Magma Armor'), 'freeze')).toBe(true);
        expect(abilityBlocksStatus(ent('a', 'Inner Focus'), 'cringe')).toBe(true);
    });

    it('does not block for a damage-only or unlisted ability', () => {
        expect(abilityBlocksStatus(ent('a', 'Static'), 'paralysis')).toBe(false);
        expect(abilityBlocksStatus(ent('a', 'Blaze'), 'burn')).toBe(false);
        expect(abilityBlocksStatus(ent('a', 'Technician'), 'sleep')).toBe(false);
    });
});

describe('ability-engine: defender on-hit reactions', () => {
    it('Static paralyses the attacker when the roll lands (a physical hit)', () => {
        const h = harness([0.05]); // < 0.12
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Static'), physicalMove(), 6, h.hooks);
        expect(h.statuses).toEqual([{ id: 'atk', status: 'paralysis' }]);
        expect(h.messages[0]).toMatch(/Static/);
    });

    it('a landed Static proc announces the attacker’s type immunity', () => {
        const attacker = ent('Pikachu', 'Static');
        attacker.stats.types = ['Electric'];
        const engine = new StatusEngine(() => { throw new Error('Blocked status drew RNG'); });
        const h = harness([0.05]);
        h.hooks.applyStatus = (entity, status) =>
            engine.apply(entity, status, h.hooks.addMessage);
        resolveDefenderOnHit(attacker, ent('def', 'Static'), physicalMove(), 6, h.hooks);
        expect(hasStatus(attacker, 'paralysis')).toBe(false);
        expect(h.messages).toEqual(['Pikachu is unaffected!']);
    });

    it('Static does nothing when the roll misses', () => {
        const h = harness([0.5]); // >= 0.12
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Static'), physicalMove(), 6, h.hooks);
        expect(h.statuses).toEqual([]);
    });

    it('Poison Point poisons the attacker on a landed roll', () => {
        const h = harness([0.01]);
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Poison Point'), physicalMove(), 4, h.hooks);
        expect(h.statuses).toEqual([{ id: 'atk', status: 'poison' }]);
    });

    it('Effect Spore only fires on a PHYSICAL hit and picks one of its statuses', () => {
        // special hit → no roll consumed, nothing happens
        const noHit = harness([0.01, 0]);
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Effect Spore'), specialMove(), 5, noHit.hooks);
        expect(noHit.statuses).toEqual([]);
        // physical hit, roll lands, second roll selects index 1 (poison)
        const hit = harness([0.01, 0.5]);
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Effect Spore'), physicalMove(), 5, hit.hooks);
        expect(hit.statuses).toEqual([{ id: 'atk', status: 'poison' }]);
    });

    it('immobilise abilities: Shadow Tag (any), Magnet Pull (Steel only), Arena Trap (grounded)', () => {
        const typed = (id: string, ability: string, types: string[]) =>
            ({ id, speciesName: id, stats: { ability, hp: 30, maxHp: 30, types } }) as unknown as DungeonEntity;

        // Shadow Tag: any attacker, roll lands → immobilized
        const st = harness([0.05]);
        resolveDefenderOnHit(typed('atk', 'Blaze', ['Fire']), ent('def', 'Shadow Tag'), physicalMove(), 6, st.hooks);
        expect(st.statuses).toEqual([{ id: 'atk', status: 'immobilized' }]);

        // Magnet Pull: only Steel attackers
        const nonSteel = harness([0.01]);
        resolveDefenderOnHit(typed('atk', 'Fire', ['Fire']), ent('def', 'Magnet Pull'), physicalMove(), 6, nonSteel.hooks);
        expect(nonSteel.statuses).toEqual([]);
        const steel = harness([0.01]);
        resolveDefenderOnHit(typed('atk', 'x', ['Steel']), ent('def', 'Magnet Pull'), physicalMove(), 6, steel.hooks);
        expect(steel.statuses).toEqual([{ id: 'atk', status: 'immobilized' }]);

        // Arena Trap: grounded only — a Flying attacker is exempt
        const flying = harness([0.01]);
        resolveDefenderOnHit(typed('atk', 'x', ['Flying']), ent('def', 'Arena Trap'), physicalMove(), 6, flying.hooks);
        expect(flying.statuses).toEqual([]);
    });

    it('Rough Skin deals half the damage dealt back as recoil', () => {
        const h = harness([]); // no roll needed
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Rough Skin'), physicalMove(), 10, h.hooks);
        expect(h.recoils).toEqual([{ id: 'atk', amount: 5 }]);
        expect(h.messages[0]).toMatch(/Rough Skin/);
    });

    it('no reaction for a damage-only ability, a dead attacker, self-hits, or zero damage', () => {
        const dmgOnly = harness([0.01]);
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Blaze'), physicalMove(), 6, dmgOnly.hooks);
        expect(dmgOnly.statuses).toEqual([]);

        const dead = harness([0.01]);
        resolveDefenderOnHit(ent('atk', 'Blaze', 0), ent('def', 'Static'), physicalMove(), 6, dead.hooks);
        expect(dead.statuses).toEqual([]);

        const zero = harness([0.01]);
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Static'), physicalMove(), 0, zero.hooks);
        expect(zero.statuses).toEqual([]);
    });
});

describe('ability-engine: damage-path predicates (Batch B)', () => {
    it('abilityAbsorbs matches type + reports heal vs Sp. Atk boost', () => {
        expect(abilityAbsorbs(ent('a', 'Volt Absorb'), 'Electric')).toEqual({
            heal: true,
            ability: 'Volt Absorb',
        });
        expect(abilityAbsorbs(ent('a', 'Water Absorb'), 'Water')).toEqual({
            heal: true,
            ability: 'Water Absorb',
        });
        expect(abilityAbsorbs(ent('a', 'Flash Fire'), 'Fire')).toEqual({
            heal: false,
            boost: { stat: 'spa', stages: 1 },
            ability: 'Flash Fire',
        });
        expect(abilityAbsorbs(ent('a', 'Lightning Rod'), 'Electric')).toEqual({
            heal: false,
            boost: { stat: 'spa', stages: 1 },
            ability: 'Lightning Rod',
        });
        // Wrong type / no ability → no absorb
        expect(abilityAbsorbs(ent('a', 'Volt Absorb'), 'Water')).toBeUndefined();
        expect(abilityAbsorbs(ent('a', 'Blaze'), 'Fire')).toBeUndefined();
        expect(abilityAbsorbs(ent('a', 'Flash Fire'), undefined)).toBeUndefined();
    });

    it('abilityBlocksCrit only for Battle/Shell Armor', () => {
        expect(abilityBlocksCrit(ent('a', 'Battle Armor'))).toBe(true);
        expect(abilityBlocksCrit(ent('a', 'Shell Armor'))).toBe(true);
        expect(abilityBlocksCrit(ent('a', 'Static'))).toBe(false);
    });

    it('abilitySurvivesOHKO only for Sturdy', () => {
        expect(abilitySurvivesOHKO(ent('a', 'Sturdy'))).toBe(true);
        expect(abilitySurvivesOHKO(ent('a', 'Blaze'))).toBe(false);
    });

    it('abilityAccuracyStageBonus is +2 for Compound Eyes, 0 otherwise', () => {
        expect(abilityAccuracyStageBonus(ent('a', 'Compound Eyes'))).toBe(2);
        expect(abilityAccuracyStageBonus(ent('a', 'Static'))).toBe(0);
    });
});

describe('ability-engine: the batch that was described and inert (doc 16)', () => {
    it('Super Luck adds a crit-rate bonus and nothing else does', () => {
        expect(abilityCritBonus(ent('a', 'Super Luck'))).toBeGreaterThan(0);
        expect(abilityCritBonus(ent('a', 'Compound Eyes'))).toBe(0);
        expect(abilityMaxesOffenseOnCrit(ent('a', 'Anger Point'))).toBe(true);
        expect(abilityMaxesOffenseOnCrit(ent('a', 'Super Luck'))).toBe(false);
    });

    it('Rock Head skips recoil, Liquid Ooze turns a drain around', () => {
        expect(abilityIgnoresRecoil(ent('a', 'Rock Head'))).toBe(true);
        expect(abilityIgnoresRecoil(ent('a', 'Sturdy'))).toBe(false);
        expect(abilityReversesDrain(ent('a', 'Liquid Ooze'))).toBe(true);
        expect(abilityReversesDrain(ent('a', 'Rock Head'))).toBe(false);
    });

    it('Serene Grace scales secondary chances; Shield Dust refuses them', () => {
        expect(abilitySecondaryChanceScalar(ent('a', 'Serene Grace'))).toBe(2);
        // 1 — not 0 — is what keeps a non-holder's arithmetic identical.
        expect(abilitySecondaryChanceScalar(ent('a', 'Shield Dust'))).toBe(1);
        expect(abilityBlocksSecondaries(ent('a', 'Shield Dust'))).toBe(true);
        expect(abilityBlocksSecondaries(ent('a', 'Serene Grace'))).toBe(false);
    });

    it('Simple doubles stat changes and leaves everyone else at ×1', () => {
        expect(abilityStatChangeScalar(ent('a', 'Simple'))).toBe(2);
        expect(abilityStatChangeScalar(ent('a', 'Clear Body'))).toBe(1);
    });

    it('Wonder Guard lets only super-effective and typeless damage through', () => {
        const shedinja = ent('a', 'Wonder Guard');
        // PMD's scale: 1.4 is super-effective, 1.0 neutral, 0.7 resisted.
        expect(abilityWondersGuard(shedinja, 1.4, false)).toBe(false);
        expect(abilityWondersGuard(shedinja, 1.0, false)).toBe(true);
        expect(abilityWondersGuard(shedinja, 0.7, false)).toBe(true);
        // Its own PMD text: "Typeless moves (and thrown items) also deal damage."
        expect(abilityWondersGuard(shedinja, 1.0, true)).toBe(false);
        expect(abilityWondersGuard(ent('a', 'Sturdy'), 1.0, false)).toBe(false);
    });

    it('Soundproof reads the dex sound flag, not a move name', () => {
        const voltorb = ent('a', 'Soundproof');
        expect(abilityBlocksMoveFlag(voltorb, { sound: 1 })).toBe(true);
        expect(abilityBlocksMoveFlag(voltorb, {})).toBe(false);
        expect(abilityBlocksMoveFlag(voltorb, undefined)).toBe(false);
        expect(abilityBlocksMoveFlag(ent('a', 'Sturdy'), { sound: 1 })).toBe(false);
    });

    it('Early Bird halves sleep only; Natural Cure caps everything at five', () => {
        const noctowl = ent('a', 'Early Bird');
        expect(abilityStatusDuration(noctowl, 'sleep', 6)).toBe(3);
        expect(abilityStatusDuration(noctowl, 'yawn', 3)).toBe(2);
        // A paralysis is not a sleeping status and is left alone.
        expect(abilityStatusDuration(noctowl, 'paralysis', 7)).toBe(7);
        // Never rounds a real sleep down to zero turns.
        expect(abilityStatusDuration(noctowl, 'sleep', 1)).toBe(1);

        const chansey = ent('a', 'Natural Cure');
        expect(abilityStatusDuration(chansey, 'paralysis', 7)).toBe(5);
        expect(abilityStatusDuration(chansey, 'paralysis', 3)).toBe(3);
        // -1 is "until cured or the floor ends" — the cap is the whole point
        // of "recover naturally, lasting at maximum five turns".
        expect(abilityStatusDuration(chansey, 'poison', -1)).toBe(5);

        expect(abilityStatusDuration(ent('a', 'Sturdy'), 'sleep', 6)).toBe(6);
    });

    it('the weather-gated abilities only fire under their own sky', () => {
        expect(abilityCuresInWeather(ent('a', 'Hydration'), 'rain')).toBe(true);
        expect(abilityCuresInWeather(ent('a', 'Hydration'), 'sunny')).toBe(false);
        expect(abilityCuresInWeather(ent('a', 'Hydration'), null)).toBe(false);

        expect(abilityRegenIntervalScalar(ent('a', 'Rain Dish'), 'rain')).toBe(0.5);
        expect(abilityRegenIntervalScalar(ent('a', 'Rain Dish'), 'sunny')).toBe(1);
        expect(abilityRegenIntervalScalar(ent('a', 'Sturdy'), 'rain')).toBe(1);

        expect(abilityDoubleStrikes(ent('a', 'Chlorophyll'), 'sunny')).toBe(true);
        expect(abilityDoubleStrikes(ent('a', 'Chlorophyll'), 'rain')).toBe(false);
        expect(abilityDoubleStrikes(ent('a', 'Swift Swim'), 'rain')).toBe(true);
        expect(abilityDoubleStrikes(ent('a', 'Swift Swim'), 'sunny')).toBe(false);

        // The weather tokens here are the STORE's, which says 'sunny' where
        // the weather-setter mechanic says 'sun'. A mismatch would make these
        // silently never fire, which is what this line is guarding.
        expect(abilityDoubleStrikes(ent('a', 'Chlorophyll'), 'sun')).toBe(false);
    });

    it('the conditional evasion abilities each answer to their own condition', () => {
        const cacnea = ent('a', 'Sand Veil');
        expect(abilityEvasionStageBonus(cacnea, 'sandstorm', false)).toBe(2);
        expect(abilityEvasionStageBonus(cacnea, 'rain', false)).toBe(0);
        // Sand Veil does not care about confusion, Tangled Feet not about sky.
        expect(abilityEvasionStageBonus(cacnea, 'rain', true)).toBe(0);

        const spinda = ent('a', 'Tangled Feet');
        expect(abilityEvasionStageBonus(spinda, null, true)).toBe(2);
        expect(abilityEvasionStageBonus(spinda, 'sandstorm', false)).toBe(0);

        expect(abilityEvasionStageBonus(ent('a', 'Sturdy'), 'sandstorm', true)).toBe(0);
    });

    it('Pressure charges extra PP and the item/warp abilities answer plainly', () => {
        expect(abilityExtraPpCost(ent('a', 'Pressure'))).toBe(1);
        expect(abilityExtraPpCost(ent('a', 'Sturdy'))).toBe(0);
        expect(abilityResistsWarp(ent('a', 'Suction Cups'))).toBe(true);
        expect(abilityResistsWarp(ent('a', 'Sturdy'))).toBe(false);
        expect(abilityAnchorsItem(ent('a', 'Sticky Hold'))).toBe(true);
        expect(abilityAnchorsItem(ent('a', 'Sturdy'))).toBe(false);
        expect(abilityPausesAfterMove(ent('a', 'Truant'))).toBe(true);
        expect(abilityPausesAfterMove(ent('a', 'Sturdy'))).toBe(false);
        expect(abilityPicksUpOnFloorEntry(ent('a', 'Pickup'))).toBe(true);
        expect(abilityPicksUpOnFloorEntry(ent('a', 'Sturdy'))).toBe(false);
    });

    it('Suction Cups survives an entity that has no stats at all', () => {
        // The universal trap entry asks this of whatever stepped on the tile,
        // and the bag-only trap specs stand up a bare body with no stats.
        const bare = { id: 'x', speciesName: 'Pikachu' } as unknown as DungeonEntity;
        expect(() => abilityResistsWarp(bare)).not.toThrow();
        expect(abilityResistsWarp(bare)).toBe(false);
    });

    it('Unburden raises movement speed once per loss and stops at the cap', () => {
        const drifloon = ent('a', 'Unburden');
        drifloon.stats.travelSpeed = 1;
        expect(applyUnburdenOnItemLoss(drifloon)).toBe(true);
        expect(drifloon.stats.travelSpeed).toBe(2);
        drifloon.stats.travelSpeed = 4;
        expect(applyUnburdenOnItemLoss(drifloon)).toBe(false);
        expect(drifloon.stats.travelSpeed).toBe(4);

        const other = ent('a', 'Sturdy');
        other.stats.travelSpeed = 1;
        expect(applyUnburdenOnItemLoss(other)).toBe(false);
        expect(other.stats.travelSpeed).toBe(1);
    });

    it('Bad Dreams reports its bite and its reach; nothing else has one', () => {
        expect(abilitySleepAura(ent('a', 'Bad Dreams'))).toEqual({
            damage: expect.any(Number),
            radius: expect.any(Number),
        });
        expect(abilitySleepAura(ent('a', 'Bad Dreams'))!.damage).toBeGreaterThan(0);
        expect(abilitySleepAura(ent('a', 'Sturdy'))).toBeUndefined();
    });

    it('Plus and Minus boost each other and nobody else', () => {
        const plusmon = ent('plus', 'Plus');
        const minusmon = ent('minus', 'Minus');
        const bystander = ent('other', 'Sturdy');

        expect(abilityPairSpecialScalar(plusmon, [minusmon])).toBe(1.5);
        expect(abilityPairSpecialScalar(minusmon, [plusmon])).toBe(1.5);
        // Two Pluses are not a pair — EoS names the OTHER ability, both ways.
        expect(abilityPairSpecialScalar(plusmon, [ent('p2', 'Plus')])).toBe(1);
        expect(abilityPairSpecialScalar(plusmon, [bystander])).toBe(1);
        expect(abilityPairSpecialScalar(plusmon, [])).toBe(1);
        // A fainted partner is not on the floor with you.
        expect(abilityPairSpecialScalar(plusmon, [ent('minus', 'Minus', 0)])).toBe(1);
        // The holder cannot be its own partner even if the list includes it.
        expect(abilityPairSpecialScalar(plusmon, [plusmon])).toBe(1);
        expect(abilityPairSpecialScalar(bystander, [plusmon, minusmon])).toBe(1);
    });

    it('Damp names the holder that stops the explosion, whichever side it is on', () => {
        const damp = ent('golduck', 'Damp');
        expect(abilitySuppressesExplosions([ent('a', 'Sturdy'), damp])?.id).toBe('golduck');
        expect(abilitySuppressesExplosions([ent('a', 'Sturdy')])).toBeUndefined();
        expect(abilitySuppressesExplosions([undefined, ent('a', 'Sturdy')])).toBeUndefined();
        // A fainted Damp holder is no longer "on the floor".
        expect(abilitySuppressesExplosions([ent('golduck', 'Damp', 0)])).toBeUndefined();
    });

    it('Cute Charm is a physical-only contact status that names its source', () => {
        // Special hit: the category gate comes BEFORE the roll, so no RNG is
        // drawn at all — that is what keeps the seeded stream where the
        // combat golden left it.
        const special = harness([0.01]);
        let drew = 0;
        special.hooks.rng = () => (drew++, 0.01);
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Cute Charm'), specialMove(), 6, special.hooks);
        expect(drew).toBe(0);
        expect(special.statuses).toEqual([]);

        // Physical hit, roll lands: infatuation, with the HOLDER as source.
        const sources: (string | undefined)[] = [];
        const physical = harness([0.01]);
        physical.hooks.applyStatus = (e, s, from) => {
            physical.statuses.push({ id: e.id, status: s });
            sources.push(from?.id);
            return true;
        };
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Cute Charm'), physicalMove(), 6, physical.hooks);
        expect(physical.statuses).toEqual([{ id: 'atk', status: 'infatuation' }]);
        expect(sources).toEqual(['def']);
    });

    /**
     * Owner 2026-12-21 (#7240, option B): Static, Poison Point and Flame Body
     * answer a PHYSICAL hit only, on every body. A special move never sets
     * them off, at any range, and draws nothing from the stream; a physical
     * ranged move and the regular attack (Tackle, Physical, `regular`) do.
     */
    describe('Static, Poison Point, Flame Body, Rough Skin and Iron Barbs answer a physical hit only (#7240)', () => {
        const ROWS = [
            ['Static', 'paralysis'],
            ['Poison Point', 'poison'],
            ['Flame Body', 'burn'],
        ] as const;

        /** A harness whose stream counts every draw, each one a landed roll. */
        function counted() {
            const h = harness([]);
            let drew = 0;
            h.hooks.rng = () => (drew++, 0.01);
            return { ...h, draws: () => drew };
        }

        function side(id: string, ability: string, isPlayer: boolean): DungeonEntity {
            const body = ent(id, ability);
            (body as { isPlayer: boolean }).isPlayer = isPlayer;
            return body;
        }

        for (const [ability, status] of ROWS) {
            it(`${ability}: a physical hit lands ${status} on a landed roll`, () => {
                const h = counted();
                resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', ability), physicalMove(), 6, h.hooks);
                expect(h.statuses).toEqual([{ id: 'atk', status }]);
                expect(h.draws()).toBe(1);
                expect(h.messages[0]).toContain(ability);
            });

            it(`${ability}: a special hit lands nothing and draws no RNG`, () => {
                const h = counted();
                resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', ability), specialMove(), 6, h.hooks);
                expect(h.statuses).toEqual([]);
                expect(h.messages).toEqual([]);
                expect(h.draws()).toBe(0);
            });

            it(`${ability}: the regular attack (Tackle, Physical, regular) lands it`, () => {
                const h = counted();
                const tackle = { name: 'Tackle', category: 'Physical' } as PMDMove;
                resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', ability), tackle, 6, h.hooks, { regular: true });
                expect(h.statuses).toEqual([{ id: 'atk', status }]);
                expect(h.draws()).toBe(1);
            });

            it(`${ability}: a physical ranged move (Rock Throw) lands it`, () => {
                const h = counted();
                const rockThrow = { name: 'Rock Throw', category: 'Physical' } as PMDMove;
                resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', ability), rockThrow, 6, h.hooks);
                expect(h.statuses).toEqual([{ id: 'atk', status }]);
            });

            it(`${ability}: an enemy holder hit by the player and a player holder hit by an enemy behave the same`, () => {
                for (const [attackerIsPlayer, holderIsPlayer] of [[true, false], [false, true]] as const) {
                    const physical = counted();
                    resolveDefenderOnHit(
                        side('atk', 'Blaze', attackerIsPlayer), side('def', ability, holderIsPlayer),
                        physicalMove(), 6, physical.hooks);
                    expect(physical.statuses, `holder isPlayer=${holderIsPlayer}`).toEqual([{ id: 'atk', status }]);

                    const special = counted();
                    resolveDefenderOnHit(
                        side('atk', 'Blaze', attackerIsPlayer), side('def', ability, holderIsPlayer),
                        specialMove(), 6, special.hooks);
                    expect(special.statuses, `holder isPlayer=${holderIsPlayer}`).toEqual([]);
                    expect(special.draws(), `holder isPlayer=${holderIsPlayer}`).toBe(0);
                }
            });
        }

        // Rough Skin and Iron Barbs take the same rule: they roll nothing, so
        // what a special move must not do is cost HP or write a line.
        for (const ability of ['Rough Skin', 'Iron Barbs']) {
            it(`${ability}: a physical hit, contact or ranged, and the regular attack cost the attacker half the damage`, () => {
                const tackle = { name: 'Tackle', category: 'Physical' } as PMDMove;
                const rockThrow = { name: 'Rock Throw', category: 'Physical' } as PMDMove;
                for (const [move, facts] of [[tackle, undefined], [rockThrow, undefined], [tackle, { regular: true }]] as const) {
                    const h = counted();
                    resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', ability), move, 10, h.hooks, facts);
                    expect(h.recoils, move.name).toEqual([{ id: 'atk', amount: 5 }]);
                    expect(h.messages[0], move.name).toContain(ability);
                    expect(h.draws(), move.name).toBe(0);
                }
            });

            it(`${ability}: a special hit costs nothing and writes no line, whichever side holds it`, () => {
                for (const holderIsPlayer of [false, true]) {
                    const h = counted();
                    resolveDefenderOnHit(
                        side('atk', 'Blaze', !holderIsPlayer), side('def', ability, holderIsPlayer),
                        specialMove(), 10, h.hooks);
                    expect(h.recoils, `holder isPlayer=${holderIsPlayer}`).toEqual([]);
                    expect(h.messages, `holder isPlayer=${holderIsPlayer}`).toEqual([]);
                    expect(h.draws(), `holder isPlayer=${holderIsPlayer}`).toBe(0);
                }
            });
        }

        it('Stench still answers ANY damaging hit: the physical-only call did not leak onto it', () => {
            const h = counted();
            resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Stench'), specialMove(), 6, h.hooks);
            expect(h.statuses).toEqual([{ id: 'atk', status: 'terrified' }]);
            expect(h.draws()).toBe(1);
        });
    });
});

describe('ability-engine: floor weather-setters (Batch C)', () => {
    it('resolves the sky the floor\'s weather abilities bring', () => {
        expect(resolveFloorWeatherSetter([ent('lead', 'Drizzle'), ent('e', 'Blaze')])).toBe('rain');
        expect(resolveFloorWeatherSetter([ent('lead', 'Blaze'), ent('e', 'Drought')])).toBe('sun');
        expect(resolveFloorWeatherSetter([ent('lead', 'Sand Stream')])).toBe('sandstorm');
        // Air Lock / Cloud Nine suppress
        expect(resolveFloorWeatherSetter([ent('lead', 'Air Lock')])).toBe('clear');
        // None present
        expect(resolveFloorWeatherSetter([ent('a', 'Blaze'), undefined])).toBeUndefined();
    });

    it('breaks a tie between two skies in Explorers of Sky\'s weather order, whoever is listed first', () => {
        // weather_id: Sunny 1 < Sandstorm 2 < Rain 4 < Hail 5 (pmdsky-debug)
        expect(resolveFloorWeatherSetter([ent('lead', 'Drought'), ent('a', 'Drizzle')])).toBe('sun');
        expect(resolveFloorWeatherSetter([ent('lead', 'Drizzle'), ent('e', 'Drought')])).toBe('sun');
        expect(resolveFloorWeatherSetter([ent('lead', 'Snow Warning'), ent('e', 'Sand Stream')])).toBe('sandstorm');
        expect(resolveFloorWeatherSetter([ent('lead', 'Snow Warning'), ent('e', 'Drizzle')])).toBe('rain');
        // The answer is a function of the set: the same floor seen from any peer
        const floor = [ent('lead', 'Drizzle'), ent('a', 'Snow Warning'), ent('e', 'Sand Stream')];
        expect(resolveFloorWeatherSetter([...floor].reverse())).toBe(resolveFloorWeatherSetter(floor));
    });

    it('lets Cloud Nine or Air Lock anywhere on the floor cancel every sky', () => {
        expect(resolveFloorWeatherSetter([ent('lead', 'Drought'), ent('e', 'Cloud Nine')])).toBe('clear');
        expect(resolveWeatherVerdicts(['rain', 'clear', 'sun'])).toBe('clear');
        expect(resolveWeatherVerdicts([])).toBeUndefined();
    });

    it('takes no sky from a fainted body', () => {
        const fainted = ent('e', 'Drought');
        fainted.stats.hp = 0;
        expect(resolveFloorWeatherSetter([fainted, ent('lead', 'Drizzle')])).toBe('rain');
        expect(weatherSetterVerdicts([fainted])).toEqual([]);
    });
});

describe('ability-engine: the coverage audit’s first pass', () => {
    it('Gluttony is one step up the leader’s belly drain; anyone else moves it none', () => {
        expect(abilityBellyDrainSteps(ent('a', 'Gluttony'))).toBe(BALANCE.abilities.gluttonyBellyDrainSteps);
        expect(abilityBellyDrainSteps(ent('a', 'Pickup'))).toBe(0);
    });

    it('Sheer Force drops secondaries without touching Serene Grace’s scalar', () => {
        expect(abilityDropsSecondaries(ent('a', 'Sheer Force'))).toBe(true);
        expect(abilityDropsSecondaries(ent('a', 'Serene Grace'))).toBe(false);
        // A binding move's hold reads the scalar, and Sheer Force leaves it.
        expect(abilitySecondaryChanceScalar(ent('a', 'Sheer Force'))).toBe(1);
    });

    it('Contrary reverses stat changes; Sand and Slush Rush strike twice in their weather', () => {
        expect(abilityStatChangeScalar(ent('a', 'Contrary'))).toBe(-1);
        expect(abilityDoubleStrikes(ent('a', 'Sand Rush'), 'sandstorm')).toBe(true);
        expect(abilityDoubleStrikes(ent('a', 'Sand Rush'), 'rain')).toBe(false);
        expect(abilityDoubleStrikes(ent('a', 'Slush Rush'), 'hail')).toBe(true);
    });

    it('Bulletproof reads the dex bullet flag', () => {
        expect(abilityBlocksMoveFlag(ent('a', 'Bulletproof'), { bullet: 1 })).toBe(true);
        expect(abilityBlocksMoveFlag(ent('a', 'Bulletproof'), { sound: 1 })).toBe(false);
    });
});
