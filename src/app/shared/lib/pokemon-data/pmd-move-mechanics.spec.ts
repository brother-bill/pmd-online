import type { Move } from '@pkmn/data';
import { BALANCE } from '../../config/balance.config';
import { getPMDMove } from './pmd-move-adapter';
import { getMoveMechanics, MOVE_CATEGORY_RULES, type MoveMechanics } from './pmd-move-mechanics';
import { PMD_MOVE_DATA } from './pmd-move-data.generated';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { moveDamageRule } from './pmd-move-power';
import { pmdGenerations } from './pmd-generations';
import { mapDexStatus } from './move-rules/dex-status';
import { EOS_CRINGE_PERCENT } from './move-rules/flinch';
import {
    CAPPED_STATUSES,
    EOS_RANDOM_STATUS_PERCENT,
    EOS_STATUS_PERCENT,
    RANDOM_STATUS_EFFECTS,
    STATS_ROSE_STATUS_EFFECTS,
} from './move-rules/status-chance';
import { DEX_ONHIT_BOOSTS, DEX_VOLATILE_STAGES, EOS_STAT_STAGES, nonEosStageSteps } from './move-rules/stat-stages';
import type { MoveBoosts } from './move-rules/mechanics-types';
import { MOVE_MECHANIC_CATEGORIES, type MoveMechanicCategory } from './move-rules/move-rule';

/**
 * The move mechanics profile changes no behavior (doc 83 §2, parent #5461):
 * every field is what combat read off the dex before it existed, plus the
 * category tickets' rules since (the cringe chances, #2230; the stat-move
 * steps, doc 83 §4.9; the status chances and accuracy, the status ticket),
 * each mirrored below from its own table. This spec
 * derives those values here the way combat used to, straight from the gen-9
 * dex and the adapter, and holds the profile to them: for a sample from
 * every category, and then for every move in the dex.
 */

/** The dex's mainline stages doubled, as combat applied every stat move before the stat-moves ticket. */
function doubled(boosts: MoveBoosts | undefined): MoveBoosts | null {
    if (!boosts) return null;
    return Object.fromEntries(
        Object.entries(boosts).map(([stat, change]) => [stat, change * BALANCE.pmdStagesPerMainlineStage]),
    );
}

/**
 * The stat-moves ticket's rule, in steps: EoS's own row, doc 83 §4.9's
 * one-step-a-stage rule under its cap for a move EoS never had, otherwise
 * the dex doubled.
 */
function stageSteps(
    id: string,
    field: 'boosts' | 'selfBoosts',
    boosts: MoveBoosts | undefined,
    onUser: boolean,
): MoveBoosts | null {
    // A hand override row wins over EoS (Growth's +1 Attack and Sp. Atk,
    // owner 2026-12-10).
    const pinned = PMD_MOVE_OVERRIDES[id]?.mechanics?.[field];
    if (pinned !== undefined) return pinned;
    const row = EOS_STAT_STAGES[id]?.[field];
    if (row) return row;
    // Shell Smash holds each raise to the single-stat cap (doc 83 §4.9).
    if (!(id in PMD_MOVE_DATA) && boosts) {
        return nonEosStageSteps(boosts, onUser, BALANCE.nonEosStages.perStatCapMoves.includes(id));
    }
    return doubled(boosts);
}

/** The dex drain share, held to `BALANCE.nonEosDrainShareCap` for a move EoS never had. */
function cappedDrain(dex: Move | undefined): readonly number[] | null {
    const drain = dex?.drain;
    if (!drain || !dex) return null;
    const cap = BALANCE.nonEosDrainShareCap;
    return !(dex.id in PMD_MOVE_DATA) && drain[0] / drain[1] > cap[0] / cap[1] ? [...cap] : drain;
}

/**
 * Recoil as a share of the user's max HP: EoS's own eighth (Head Smash a
 * quarter), or for a move EoS never had a quarter when the dex share of the
 * damage is `heavyFromDexShare` or more and an eighth otherwise.
 */
function maxHpRecoil(dex: Move | undefined): readonly number[] | null {
    const recoil = dex?.recoil;
    if (!recoil || !dex) return null;
    if (dex.id in PMD_MOVE_DATA) return dex.id === 'headsmash' ? [1, 4] : [1, 8];
    const rule = BALANCE.nonEosRecoilMaxHpShare;
    return recoil[0] / recoil[1] >= rule.heavyFromDexShare ? [...rule.heavy] : [...rule.normal];
}

/** What combat read for a move before the profile, field by field. */
function todaysValues(name: string) {
    const dex: Move | undefined = pmdGenerations.get(9).moves.get(name);
    const adapted = getPMDMove(name);
    const id = dex?.id ?? '';
    // Fury Cutter is one strike in the dex and twice in Explorers (EOS_HITS).
    const multihit = id === 'furycutter' ? 2 : dex?.multihit;
    const eosEffect = EOS_STAT_STAGES[id]?.effect;
    const isEos = Object.hasOwn(PMD_MOVE_DATA, dex?.id ?? '');
    // The multi-hit ticket's rule (doc 83 §3.1, §4.4): Sky's counts are the
    // dex's but Fury Cutter's, with Triple Kick rising; a non-EoS count is
    // held to the cap, and Triple Axel rises too.
    const cap = isEos ? Infinity : BALANCE.moveRules.hitCap;
    const rising = dex?.id === 'triplekick' || dex?.id === 'tripleaxel' ? { rising: true } : {};
    // The rampage ticket's EoS facts and rule (doc 83 §3.1): Outrage and
    // Petal Dance strike 2 to 5 times in Explorers and Thrash three times,
    // and Raging Fury takes Outrage's count, where the dex gives each one
    // strike and a turn lock.
    const rampage = ['outrage', 'thrash', 'petaldance', 'ragingfury'].includes(id);
    return {
        accuracy: adapted.accuracy,
        range: adapted.range,
        // Rollout and Ice Ball strike until a miss, five times at most, by
        // the ROM's own factors (doc 83 §3.1).
        hits: id === 'rollout' || id === 'iceball'
            ? { min: 5, max: 5, untilMiss: true, factors: [256, 281, 307, 332, 358].map(factor => factor / 256) }
            : id === 'thrash'
            ? { min: 3, max: 3 }
            : rampage
            ? { min: 2, max: 5 }
            : !multihit
            ? null
            : typeof multihit === 'number'
              ? { min: Math.min(multihit, cap), max: Math.min(multihit, cap), ...rising }
              : { min: Math.min(multihit[0], cap), max: Math.min(multihit[1], cap), ...rising },
        boosts: dex ? stageSteps(id, 'boosts', dex.boosts ?? DEX_ONHIT_BOOSTS[id], dex.target === 'self') : null,
        selfBoosts: dex ? stageSteps(id, 'selfBoosts', dex.self?.boosts, true) : null,
        status: dex?.status ?? null,
        volatileStatus: dex?.volatileStatus ? String(dex.volatileStatus) : null,
        // The recoil ticket's EoS fact and rule (doc 83 §3.7, §4.8, #6484):
        // a share of the user's max HP, not the dex's share of the damage.
        recoil: maxHpRecoil(dex),
        // The drain ticket's rule (doc 83 §4.8): a drain EoS never had (no
        // EoS PP row) heals at most the cap's share; EoS's own are its half.
        drain: cappedDrain(dex),
        priority: dex?.priority ?? 0,
        damageRule: dex ? (moveDamageRule(dex.id) ?? null) : null,
        // Combat fired a self-KO only on `'always'`; the ally AI refused any truthy one.
        selfKo: dex?.selfdestruct === 'always' ? 'always' : dex?.selfdestruct ? 'ifHit' : null,
        // The charge ticket's EoS fact (doc 83 §3.8): Focus Punch is a
        // two-turn move in Explorers of Sky, which the dex does not flag.
        charge: !!dex?.flags.charge || dex?.id === 'focuspunch',
        recharge: dex?.self?.volatileStatus === 'mustrecharge',
        // A volatile that is a stage change in all but name (Syrup Bomb's
        // syrup) is read as those stages (the unchecked-moves pass, #6320).
        effects: (dex?.secondaries ?? []).map(dexSecondary => {
            const volatileStages = dexSecondary.volatileStatus ? DEX_VOLATILE_STAGES[String(dexSecondary.volatileStatus)] : undefined;
            // A bare secondary that lays a status only on a target whose
            // stats rose this turn (Alluring Voice, Burning Jealousy, #7114)
            // is read as that status's secondary.
            const bareDex = !dexSecondary.volatileStatus && !dexSecondary.status && !dexSecondary.boosts && !dexSecondary.self?.boosts;
            const raisedOnly = bareDex ? STATS_ROSE_STATUS_EFFECTS[id] : undefined;
            const secondary = volatileStages
                ? ({ chance: dexSecondary.chance, boosts: volatileStages } as typeof dexSecondary)
                : raisedOnly
                  ? ({ chance: dexSecondary.chance, ...raisedOnly } as typeof dexSecondary)
                  : dexSecondary;
            const lays = secondary.volatileStatus ?? secondary.status;
            // Throat Chop's bare secondary lays one fixed state (doc 83 §3.11).
            const laid = id === 'throatchop' ? 'throatChop' : lays ? mapDexStatus(String(lays)) : null;
            const dexPercent = secondary.chance ?? 100;
            // A bare secondary (a chance and nothing to lay) picks a status
            // from the status rule file's list (Tri Attack, Dire Claw).
            const bare = !lays && !secondary.boosts && !secondary.self?.boosts;
            const laysOneOf = bare && !laid ? (RANDOM_STATUS_EFFECTS[id] ?? null) : null;
            // The cringe ticket's rule (#2230) and the status ticket's: an own
            // EoS chance for the status, otherwise the dex's, a cringe held to
            // its cap and, on a move EoS never had, a turn-costing status to
            // `nonEosStatusChanceCap`.
            const statuses = laysOneOf ?? (laid ? [laid] : []);
            const own =
                laid === 'cringe'
                    ? EOS_CRINGE_PERCENT[id]
                    : laysOneOf
                      ? EOS_RANDOM_STATUS_PERCENT[id]
                      : laid
                        ? EOS_STATUS_PERCENT[id]?.[laid]
                        : undefined;
            const handOwn = laid ? PMD_MOVE_OVERRIDES[id]?.pmdEffectChance?.[laid] : undefined;
            const statusCapped = !isEos && statuses.some(status => CAPPED_STATUSES.includes(status));
            const chance =
                handOwn !== undefined
                    ? handOwn / 100
                    : own !== undefined
                      ? own / 100
                      : laid === 'cringe'
                        ? Math.min(dexPercent / 100, BALANCE.nonEosCringeChanceCap)
                        : statusCapped
                          ? Math.min(dexPercent / 100, BALANCE.nonEosStatusChanceCap)
                        : laid === null && eosEffect
                          ? eosEffect.percent / 100
                          : dexPercent / 100;
            // A stage secondary: EoS's row replaces it outright, else the
            // rule for a non-EoS move, else the dex doubled.
            const stagesOf = (boosts: MoveBoosts | undefined, onUser: boolean, field: 'boosts' | 'selfBoosts') => {
                if (eosEffect && (secondary.boosts || secondary.self?.boosts)) return eosEffect[field] ?? null;
                if (!boosts) return null;
                return id in PMD_MOVE_DATA ? doubled(boosts) : nonEosStageSteps(boosts, onUser);
            };
            return {
                lays: laid,
                laysOneOf,
                whenStatsRose: raisedOnly !== undefined,
                status: secondary.status ?? null,
                volatileStatus: secondary.volatileStatus ? String(secondary.volatileStatus) : null,
                boosts: stagesOf(secondary.boosts, false, 'boosts'),
                selfBoosts: stagesOf(secondary.self?.boosts, true, 'selfBoosts'),
                chance,
                dexChance: dexPercent,
            };
        }),
    };
}

/** The profile's fields that `todaysValues` derives (not its id, categories or sources). */
function profileValues(mechanics: MoveMechanics) {
    return {
        accuracy: mechanics.accuracy,
        range: mechanics.range,
        hits: mechanics.hits,
        boosts: mechanics.boosts,
        selfBoosts: mechanics.selfBoosts,
        status: mechanics.status,
        volatileStatus: mechanics.volatileStatus,
        recoil: mechanics.recoil,
        drain: mechanics.drain,
        priority: mechanics.priority,
        damageRule: mechanics.damageRule,
        selfKo: mechanics.selfKo,
        charge: mechanics.charge,
        recharge: mechanics.recharge,
        effects: mechanics.effects.map(effect => ({
            lays: effect.lays,
            laysOneOf: effect.laysOneOf,
            whenStatsRose: effect.whenStatsRose,
            status: effect.status,
            volatileStatus: effect.volatileStatus,
            boosts: effect.boosts,
            selfBoosts: effect.selfBoosts,
            chance: effect.chance,
            dexChance: effect.dexChance,
        })),
    };
}

/** Two moves or more from every category, as doc 83 §3 lists their members. */
const SAMPLES: Readonly<Record<MoveMechanicCategory, readonly string[]>> = {
    'multi-hit': ['Fury Attack', 'Double Kick', 'Population Bomb', 'Triple Axel'],
    flinch: ['Fake Out', 'Upper Hand', 'Fire Fang', 'Air Slash', 'Quash'],
    'status-chance': ['Thunderbolt', 'Thunder Wave', 'Confuse Ray', 'Scald', 'Leech Seed'],
    'stat-stages': ['Swords Dance', 'Growl', 'Metal Claw', 'Close Combat', 'Ancient Power'],
    'recoil-drain': ['Brave Bird', 'Double-Edge', 'Giga Drain', 'Drain Punch', 'Mind Blown'],
    'fixed-damage': ['Seismic Toss', 'Sonic Boom', 'Fissure', 'Flail', 'Low Kick', 'Magnitude'],
    range: ['Quick Attack', 'Earthquake', 'Surf', 'Haze'],
    deferred: ['Solar Beam', 'Dig', 'Hyper Beam', 'Future Sight'],
    trapping: ['Wrap', 'Fire Spin', 'Mean Look'],
    protection: ['Protect', 'Reflect', 'Safeguard', 'Substitute'],
    counter: ['Counter', 'Mirror Coat', 'Bide', 'Metronome', 'Payback'],
    'self-ko': ['Explosion', 'Memento', 'Final Gambit', 'Belly Drum'],
};

describe('getMoveMechanics: today’s values', () => {
    for (const category of MOVE_MECHANIC_CATEGORIES) {
        it(`${category}: each sample is in the category and reads as combat read the dex`, () => {
            for (const name of SAMPLES[category]) {
                const mechanics = getMoveMechanics(name);
                expect(mechanics.known, name).toBe(true);
                expect(mechanics.categories, name).toContain(category);
                expect(profileValues(mechanics), name).toEqual(todaysValues(name));
            }
        });
    }

    it('every move in the gen-9 dex reads as combat read it', () => {
        const mismatched: string[] = [];
        for (const move of pmdGenerations.get(9).moves) {
            const ok = JSON.stringify(profileValues(getMoveMechanics(move.id))) === JSON.stringify(todaysValues(move.id));
            if (!ok) mismatched.push(move.id);
        }
        expect(mismatched).toEqual([]);
    });
});

describe('getMoveMechanics: the record', () => {
    it('is one frozen record per move, by id or display name', () => {
        const byName = getMoveMechanics('Fake Out');
        expect(getMoveMechanics('fakeout')).toBe(byName);
        expect(getMoveMechanics('FAKE OUT')).toBe(byName);
        expect(Object.isFrozen(byName)).toBe(true);
        expect(Object.isFrozen(byName.effects)).toBe(true);
        expect(Object.isFrozen(byName.effects[0])).toBe(true);
        expect(Object.isFrozen(byName.categories)).toBe(true);
        expect(Object.isFrozen(getMoveMechanics('Swords Dance').boosts)).toBe(true);
    });

    it('never freezes the dex’s own objects', () => {
        getMoveMechanics('Swords Dance');
        expect(Object.isFrozen(pmdGenerations.get(9).moves.get('Swords Dance')?.boosts)).toBe(false);
    });

    it('gives a move the dex does not know no mechanics, and the adapter’s fallback accuracy', () => {
        const unknown = getMoveMechanics('Not A Real Move');
        expect(unknown.known).toBe(false);
        expect(unknown.categories).toEqual([]);
        expect(unknown.effects).toEqual([]);
        expect(unknown.hits).toBeNull();
        expect(unknown.accuracy).toBe(getPMDMove('Not A Real Move').accuracy);
    });

    it('lists its categories in the order of MOVE_MECHANIC_CATEGORIES, one rule file each', () => {
        expect(MOVE_CATEGORY_RULES.map(rule => rule.category)).toEqual([...MOVE_MECHANIC_CATEGORIES]);
        const fireFang = getMoveMechanics('Fire Fang').categories;
        expect(fireFang).toEqual(['flinch', 'status-chance']);
    });

    it('says where each value came from', () => {
        const fakeOut = getMoveMechanics('Fake Out');
        expect(fakeOut.effects[0]?.source).toBe('eos');
        expect(fakeOut.sources.hits).toBe('dex');
        expect(fakeOut.sources.accuracy).toBe('dex');
        // Upper Hand is not in EoS: its 100% flinch is held to the cap by the rule.
        expect(getMoveMechanics('Upper Hand').effects[0]?.source).toBe('rule');
        // A flinch under the cap needs no rule.
        expect(getMoveMechanics('Zing Zap').effects.find(e => e.lays === 'cringe')?.source).toBe('dex');
        // Seismic Toss's fixed damage is this game's override row; its range is canon.
        expect(getMoveMechanics('Seismic Toss').sources.damageRule).toBe('override');
        expect(getMoveMechanics('Seismic Toss').sources.range).toBe('eos');
        // A sure hit in EoS is an EoS fact.
        expect(getMoveMechanics('Swift').sources.accuracy).toBe('eos');
    });

    it('classifies every gen-9 move without a throw, and every category holds a move', () => {
        const seen = new Set<MoveMechanicCategory>();
        for (const move of pmdGenerations.get(9).moves) {
            for (const category of getMoveMechanics(move.id).categories) seen.add(category);
        }
        expect([...seen].sort()).toEqual([...MOVE_MECHANIC_CATEGORIES].sort());
    });
});
