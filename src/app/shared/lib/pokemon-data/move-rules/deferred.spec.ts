import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import {
    deferredRule,
    doublesOnHiddenPlace,
    hiddenPlaceOf,
    reachesHiddenPlace,
    resolveCharge,
    resolveRecharge,
    resolveRepeatLockout,
    weatherSkipsCharge,
} from './deferred';

describe('move rules: deferred', () => {
    it('reads the charge flag and the recharge volatile off the dex', () => {
        expect(resolveCharge(moveRuleInput('Solar Beam'))).toEqual({ value: true, source: 'dex' });
        expect(resolveCharge(moveRuleInput('Tackle')).value).toBe(false);
        expect(resolveRecharge(moveRuleInput('Hyper Beam'))).toEqual({ value: true, source: 'dex' });
        expect(resolveRecharge(moveRuleInput('Tackle')).value).toBe(false);
    });

    it('takes an override over the dex', () => {
        const input = { ...moveRuleInput('Solar Beam'), mechanics: { charge: false } };
        expect(resolveCharge(input)).toEqual({ value: false, source: 'override' });
    });

    it('charges Focus Punch, a two-turn move in Explorers of Sky the dex does not flag', () => {
        expect(resolveCharge(moveRuleInput('Focus Punch'))).toEqual({ value: true, source: 'eos' });
    });

    it('reads the repeat lockout off the dex\'s cantusetwice flag (Blood Moon, Gigaton Hammer)', () => {
        expect(resolveRepeatLockout(moveRuleInput('Blood Moon'))).toEqual({ value: true, source: 'dex' });
        expect(resolveRepeatLockout(moveRuleInput('Gigaton Hammer'))).toEqual({ value: true, source: 'dex' });
        expect(resolveRepeatLockout(moveRuleInput('Hyper Beam')).value).toBe(false);
        expect(resolveRepeatLockout(moveRuleInput('Tackle')).value).toBe(false);
        const freed = { ...moveRuleInput('Gigaton Hammer'), mechanics: { repeatLockout: false } };
        expect(resolveRepeatLockout(freed)).toEqual({ value: false, source: 'override' });
    });

    it('holds charge, recharge and delayed moves', () => {
        for (const name of ['Solar Beam', 'Dig', 'Focus Punch', 'Hyper Beam', 'Future Sight', 'Doom Desire', 'Blood Moon', 'Gigaton Hammer']) {
            const input = moveRuleInput(name);
            expect(deferredRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(deferredRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });

    it('skips a charge only in the weather that names the move', () => {
        expect(weatherSkipsCharge('Solar Beam', 'sunny')).toBe(true);
        expect(weatherSkipsCharge('Solar Blade', 'sunny')).toBe(true);
        expect(weatherSkipsCharge('Electro Shot', 'rain')).toBe(true);
        expect(weatherSkipsCharge('Solar Beam', 'rain')).toBe(false);
        expect(weatherSkipsCharge('Electro Shot', 'sunny')).toBe(false);
        expect(weatherSkipsCharge('Sky Attack', 'sunny')).toBe(false);
        expect(weatherSkipsCharge('Solar Beam', null)).toBe(false);
    });

    it('hides the user of the five EoS out-of-view moves and their later twins, and no other', () => {
        expect(hiddenPlaceOf('Fly')).toBe('sky');
        expect(hiddenPlaceOf('Bounce')).toBe('sky');
        expect(hiddenPlaceOf('Sky Drop')).toBe('sky');
        expect(hiddenPlaceOf('Dig')).toBe('underground');
        expect(hiddenPlaceOf('Dive')).toBe('underwater');
        expect(hiddenPlaceOf('Shadow Force')).toBe('vanished');
        expect(hiddenPlaceOf('Phantom Force')).toBe('vanished');
        for (const charging of ['Solar Beam', 'Skull Bash', 'Focus Punch', 'Bide', undefined, null]) {
            expect(hiddenPlaceOf(charging), String(charging)).toBeNull();
        }
    });

    it('lets through only the moves that name the place (EoS: Fissure does not reach underground)', () => {
        expect(['Gust', 'Twister', 'Thunder', 'Sky Uppercut'].every(m => reachesHiddenPlace(m, 'sky'))).toBe(true);
        expect(['Earthquake', 'Magnitude'].every(m => reachesHiddenPlace(m, 'underground'))).toBe(true);
        expect(['Surf', 'Whirlpool'].every(m => reachesHiddenPlace(m, 'underwater'))).toBe(true);
        expect(reachesHiddenPlace('Fissure', 'underground')).toBe(false);
        expect(reachesHiddenPlace('Earthquake', 'sky')).toBe(false);
        expect(reachesHiddenPlace('Tackle', 'sky')).toBe(false);
        for (const move of ['Thunder', 'Earthquake', 'Surf', 'Gust']) {
            expect(reachesHiddenPlace(move, 'vanished'), move).toBe(false);
        }
    });

    it('doubles the moves whose descriptions say so, and only on their own place', () => {
        expect(doublesOnHiddenPlace('Gust', 'sky')).toBe(true);
        expect(doublesOnHiddenPlace('Twister', 'sky')).toBe(true);
        expect(doublesOnHiddenPlace('Earthquake', 'underground')).toBe(true);
        expect(doublesOnHiddenPlace('Magnitude', 'underground')).toBe(true);
        expect(doublesOnHiddenPlace('Surf', 'underwater')).toBe(true);
        expect(doublesOnHiddenPlace('Whirlpool', 'underwater')).toBe(true);
        // Reaching is not doubling: Thunder and Sky Uppercut hit at their usual damage.
        expect(doublesOnHiddenPlace('Thunder', 'sky')).toBe(false);
        expect(doublesOnHiddenPlace('Sky Uppercut', 'sky')).toBe(false);
        expect(doublesOnHiddenPlace('Earthquake', 'underwater')).toBe(false);
        expect(doublesOnHiddenPlace('Earthquake', undefined)).toBe(false);
    });
});
