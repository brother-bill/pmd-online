import {
    abilityBlocksStatus,
    resolveDefenderOnHit,
    abilityAbsorbs,
    abilityBlocksCrit,
    abilitySurvivesOHKO,
    abilityAccuracyStageBonus,
    resolveFloorWeatherSetter,
    type AbilityHitHooks,
} from './ability-engine';
import { StatusEngine, hasStatus } from './status-engine';
import type { DungeonEntity, StatusType } from './entity-types';
import type { PMDMove } from '../../pokemon-data';
import { pushLog } from '../../../../../testing/log-text';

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
    it('Static paralyses the attacker when the roll lands (any damaging move)', () => {
        const h = harness([0.05]); // < 0.12
        resolveDefenderOnHit(ent('atk', 'Blaze'), ent('def', 'Static'), specialMove(), 6, h.hooks);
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
        expect(h.messages).toEqual(['story.dungeon.status.unaffected']);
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
            boostSpaStages: 0,
        });
        expect(abilityAbsorbs(ent('a', 'Water Absorb'), 'Water')).toEqual({
            heal: true,
            boostSpaStages: 0,
        });
        expect(abilityAbsorbs(ent('a', 'Flash Fire'), 'Fire')).toEqual({
            heal: false,
            boostSpaStages: 1,
        });
        expect(abilityAbsorbs(ent('a', 'Lightning Rod'), 'Electric')).toEqual({
            heal: false,
            boostSpaStages: 1,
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

describe('ability-engine: floor weather-setters (Batch C)', () => {
    it('returns the first weather-setter in priority order', () => {
        expect(resolveFloorWeatherSetter([ent('lead', 'Drizzle'), ent('e', 'Blaze')])).toBe('rain');
        expect(resolveFloorWeatherSetter([ent('lead', 'Blaze'), ent('e', 'Drought')])).toBe('sun');
        expect(resolveFloorWeatherSetter([ent('lead', 'Sand Stream')])).toBe('sandstorm');
        // Air Lock / Cloud Nine suppress
        expect(resolveFloorWeatherSetter([ent('lead', 'Air Lock')])).toBe('clear');
        // Leader wins over a later ally setter
        expect(resolveFloorWeatherSetter([ent('lead', 'Drought'), ent('a', 'Drizzle')])).toBe('sun');
        // None present
        expect(resolveFloorWeatherSetter([ent('a', 'Blaze'), undefined])).toBeUndefined();
    });
});
