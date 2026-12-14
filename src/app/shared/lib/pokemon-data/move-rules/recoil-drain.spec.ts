import { BALANCE } from '../../../config/balance.config';
import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import {
    EOS_CRASH_SHARE,
    EOS_DRAIN_SHARE,
    EOS_RECOIL_MAX_HP_SHARE,
    drainRuleShare,
    recoilDrainRule,
    recoilRuleMaxHpShare,
    resolveCrash,
    resolveDrain,
    resolveRecoil,
    resolveRecoilMaxHp,
} from './recoil-drain';

describe('move rules: recoil, drain and crash', () => {
    it('reads the dex recoil share of the damage, which combat still charges', () => {
        expect(resolveRecoil(moveRuleInput('Brave Bird'))).toEqual({ value: [33, 100], source: 'dex' });
        expect(resolveRecoil(moveRuleInput('Tackle')).value).toBeNull();
        expect(Object.isFrozen(resolveRecoil(moveRuleInput('Brave Bird')).value)).toBe(true);
    });

    it("gives every EoS drain EoS's half", () => {
        for (const name of ['Absorb', 'Mega Drain', 'Giga Drain', 'Leech Life', 'Drain Punch', 'Dream Eater']) {
            expect(resolveDrain(moveRuleInput(name)), name).toEqual({ value: [1, 2], source: 'eos' });
        }
        expect(Object.keys(EOS_DRAIN_SHARE)).toHaveLength(6);
    });

    it('holds a drain EoS never had to the cap, and lets a smaller share stand', () => {
        expect(BALANCE.nonEosDrainShareCap).toEqual([1, 2]);
        for (const name of ['Draining Kiss', 'Oblivion Wing']) {
            expect(resolveDrain(moveRuleInput(name)), name).toEqual({ value: [1, 2], source: 'rule' });
        }
        for (const name of ['Parabolic Charge', 'Horn Leech', 'Bitter Blade']) {
            expect(resolveDrain(moveRuleInput(name)), name).toEqual({ value: [1, 2], source: 'dex' });
        }
        expect(drainRuleShare([3, 4])).toEqual([1, 2]);
        expect(drainRuleShare([1, 2])).toBeUndefined();
        expect(drainRuleShare(null)).toBeUndefined();
    });

    it("records EoS's recoil as a share of the user's max HP: an eighth, Head Smash a quarter", () => {
        for (const name of [
            'Take Down',
            'Double-Edge',
            'Submission',
            'Volt Tackle',
            'Flare Blitz',
            'Brave Bird',
            'Wood Hammer',
        ]) {
            expect(resolveRecoilMaxHp(moveRuleInput(name)), name).toEqual({ value: [1, 8], source: 'eos' });
        }
        expect(resolveRecoilMaxHp(moveRuleInput('Head Smash'))).toEqual({ value: [1, 4], source: 'eos' });
        expect(Object.keys(EOS_RECOIL_MAX_HP_SHARE)).toHaveLength(8);
    });

    it('puts a recoil EoS never had on the max-HP rule, by its dex share', () => {
        for (const name of ['Wave Crash', 'Head Charge', 'Wild Charge']) {
            expect(resolveRecoilMaxHp(moveRuleInput(name)), name).toEqual({ value: [1, 8], source: 'rule' });
        }
        expect(resolveRecoilMaxHp(moveRuleInput('Light of Ruin'))).toEqual({ value: [1, 4], source: 'rule' });
        expect(recoilRuleMaxHpShare(null)).toBeNull();
        expect(resolveRecoilMaxHp(moveRuleInput('Tackle'))).toEqual({ value: null, source: 'dex' });
    });

    it('takes an override over the dex and EoS', () => {
        const input = { ...moveRuleInput('Brave Bird'), mechanics: { recoil: null } };
        expect(resolveRecoil(input)).toEqual({ value: null, source: 'override' });
        expect(resolveRecoilMaxHp(input)).toEqual({ value: null, source: 'override' });
        const drain = { ...moveRuleInput('Giga Drain'), mechanics: { drain: [1, 4] as const } };
        expect(resolveDrain(drain)).toEqual({ value: [1, 4], source: 'override' });
    });

    it("gives Jump Kick and High Jump Kick EoS's crash share: half the damage the miss would have dealt", () => {
        for (const name of ['Jump Kick', 'High Jump Kick']) {
            expect(resolveCrash(moveRuleInput(name)), name).toEqual({ value: [1, 2], source: 'eos' });
        }
        expect(Object.keys(EOS_CRASH_SHARE).sort()).toEqual(['highjumpkick', 'jumpkick']);
        expect(Object.isFrozen(resolveCrash(moveRuleInput('Jump Kick')).value)).toBe(true);
    });

    it("puts a crash move EoS never had on EoS's share, not the main series' half of max HP", () => {
        expect(BALANCE.nonEosCrashShare).toEqual([1, 2]);
        for (const name of ['Axe Kick', 'Supercell Slam']) {
            expect(resolveCrash(moveRuleInput(name)), name).toEqual({ value: [1, 2], source: 'rule' });
        }
    });

    it('crashes nothing else, and takes an override over EoS', () => {
        for (const name of ['Tackle', 'Brave Bird', 'Mega Kick']) {
            expect(resolveCrash(moveRuleInput(name)).value, name).toBeNull();
        }
        const input = { ...moveRuleInput('Jump Kick'), mechanics: { crash: null } };
        expect(resolveCrash(input)).toEqual({ value: null, source: 'override' });
    });

    it('holds recoil, drain, crash and the HP-share recoils', () => {
        for (const name of ['Brave Bird', 'Giga Drain', 'Jump Kick', 'High Jump Kick', 'Mind Blown', 'Struggle']) {
            const input = moveRuleInput(name);
            expect(recoilDrainRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(recoilDrainRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});
