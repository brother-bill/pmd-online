import { RANK_TIERS } from '../../config/rank.config';
import { highestTierReached, rankRepeatGrantId, rankTierPaidFlag, rankUpsFor, unrecordedHeldTierFlags } from './rank-rewards';

/** Tier rewards pay once per save (owner 2026-12-19, Discord #bugs 2026-12-18). */
describe('rank rewards: once per save', () => {
    const bronze = RANK_TIERS[1];
    const silver = RANK_TIERS[2];

    it('pays every tier crossed for the first time and records each one', () => {
        const ups = rankUpsFor(0, silver.rpNeeded, {});
        expect(ups.rankUps).toEqual([bronze, silver]);
        expect(ups.rankUps.every(up => !up.repeat)).toBe(true);
        expect(ups.money).toBe(bronze.rewardMoney + silver.rewardMoney);
        expect(ups.paidFlags).toEqual({ [rankTierPaidFlag(2)]: true, [rankTierPaidFlag(3)]: true });
    });

    it('marks a tier already paid as a repeat and pays none of its money', () => {
        const ups = rankUpsFor(bronze.rpNeeded, silver.rpNeeded, { [rankTierPaidFlag(3)]: true });
        expect(ups.rankUps).toEqual([{ ...silver, repeat: true }]);
        expect(ups.money).toBe(0);
        expect(ups.paidFlags).toEqual({});
    });

    it('splits one climb across a paid tier and a new one', () => {
        const gold = RANK_TIERS[3];
        const ups = rankUpsFor(bronze.rpNeeded, gold.rpNeeded, { [rankTierPaidFlag(3)]: true });
        expect(ups.rankUps.map(up => [up.name, up.repeat ?? false])).toEqual([['Silver', true], ['Gold', false]]);
        expect(ups.money).toBe(gold.rewardMoney);
        expect(ups.paidFlags).toEqual({ [rankTierPaidFlag(4)]: true });
    });

    it('crossing nothing pays and records nothing', () => {
        expect(rankUpsFor(10, 20, {})).toEqual({ rankUps: [], money: 0, paidFlags: {} });
    });

    it('names every held tier above Normal that is not yet recorded', () => {
        expect(unrecordedHeldTierFlags(0, {})).toEqual({});
        expect(unrecordedHeldTierFlags(silver.rpNeeded, {})).toEqual({ [rankTierPaidFlag(2)]: true, [rankTierPaidFlag(3)]: true });
        expect(unrecordedHeldTierFlags(silver.rpNeeded, { [rankTierPaidFlag(2)]: true, [rankTierPaidFlag(3)]: true })).toEqual({});
    });

    it('remembers the highest tier ever held: today’s, or a paid one from before a theft', () => {
        expect(highestTierReached(0, {})).toBe(1);
        expect(highestTierReached(silver.rpNeeded, {})).toBe(3);
        expect(highestTierReached(bronze.rpNeeded, { [rankTierPaidFlag(2)]: true, [rankTierPaidFlag(3)]: true })).toBe(3);
        expect(highestTierReached(silver.rpNeeded, { [rankTierPaidFlag(2)]: true, 'some.other-flag': true })).toBe(3);
        expect(highestTierReached(0, { [rankTierPaidFlag(4)]: false })).toBe(1);
    });

    it('keys a repeat reward by tier and award', () => {
        expect(rankRepeatGrantId(3, 'm1')).not.toBe(rankRepeatGrantId(3, 'm2'));
        expect(rankRepeatGrantId(3, 'm1')).not.toBe(rankRepeatGrantId(4, 'm1'));
    });
});
