import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from './save.service';
import { PendingGrantStore } from '../grant/pending-grant.store';
import { UnlockLedgerStore } from '../unlock-ledger/unlock-ledger.store';
import { DatabaseService } from '../database/database.service';
import type { PmdProfile } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { rankRepeatGrantId, rankTierPaidFlag } from '../../../shared/lib/rank/rank-rewards';

/**
 * Tier rewards pay once per save (owner 2026-12-19). The report (Discord
 * #bugs, 2026-12-18): a rescue, a Kecleon theft and an Escape Orb dropped a
 * Silver team to Bronze, and the rescue that took it back to Silver paid
 * Silver's money and prize again. A tier climbed back into now pays
 * `BALANCE.rankRepeatReward` and nothing else.
 */
const BRONZE = RANK_TIERS[1];
const SILVER = RANK_TIERS[2];

const BASE: PmdProfile = {
    id: 'main',
    teamName: 'Rescue Team',
    quizCompletedAt: null,
    quizNature: null,
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-12-19T00:00:00.000Z',
};

function setup(seed: Partial<PmdProfile> = {}) {
    const profiles = new FakeCollection<PmdProfile & Record<string, unknown>>('id', [{ ...BASE, ...seed } as PmdProfile & Record<string, unknown>]);
    const missions = new FakeCollection<Record<string, unknown>>('id', []);
    const collections = withFakeLocal({
        pmdRoster: new FakeCollection('id', []),
        pmdProfile: profiles,
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: missions,
        pmdTownRecords: new FakeCollection('id', []),
        pmdPendingGrants: new FakeCollection('id', []),
    });
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: { collections: async () => collections, listRunStates: async () => [] } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const audit = vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
    return {
        save: TestBed.inject(SaveService),
        grants: TestBed.inject(PendingGrantStore),
        audit,
        missions,
        stored: () => profiles.rows[0] as unknown as PmdProfile,
    };
}

describe('rank tier rewards pay once per save', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('a theft that drops a tier, then a rescue back over it, pays the small item and not the tier again', async () => {
        const { save, grants, audit, missions, stored } = setup();

        await save.awardRp(SILVER.rpNeeded);
        expect(stored().money).toBe(BRONZE.rewardMoney + SILVER.rewardMoney);
        expect(audit).toHaveBeenCalledTimes(2);

        await save.penalizeRp(10);
        expect(stored().rankPoints).toBe(SILVER.rpNeeded - 10);

        await missions.insert({ id: 'rescue-1', status: 'completed' });
        const claim = await save.claimMissionReward('rescue-1', { money: 40, rp: 30 });
        expect(claim?.crossed).toEqual([{ ...SILVER, repeat: true }]);
        expect(stored().money).toBe(BRONZE.rewardMoney + SILVER.rewardMoney + 40);
        expect(audit).toHaveBeenCalledTimes(2);

        const ids = (await grants.queued()).map(grant => grant.id);
        expect(ids.filter(id => id.startsWith(`rank:${SILVER.tier}:`))).toHaveLength(SILVER.rewardItems.length);
        expect(await grants.get(rankRepeatGrantId(SILVER.tier, 'rescue-1'))).toMatchObject({
            itemId: BALANCE.rankRepeatReward.itemId,
            qty: BALANCE.rankRepeatReward.qty,
            source: 'rank',
        });

        // A replay (the tab died before the status flip) shows the same
        // ceremony, pays nothing and queues no second item.
        const replay = await save.claimMissionReward('rescue-1', { money: 40, rp: 30 });
        expect(replay).toEqual({ claimed: false, crossed: [{ ...SILVER, repeat: true }] });
        expect(stored().money).toBe(BRONZE.rewardMoney + SILVER.rewardMoney + 40);
        expect((await grants.queued()).filter(grant => grant.id.startsWith('rank-repeat:'))).toHaveLength(1);
    });

    it('each climb back gives its own small item', async () => {
        const { save, grants, stored } = setup();
        await save.awardRp(SILVER.rpNeeded);
        for (let i = 0; i < 2; i++) {
            await save.penalizeRp(10);
            const { crossed } = await save.awardRp(10);
            expect(crossed).toEqual([{ ...SILVER, repeat: true }]);
        }
        expect(stored().money).toBe(BRONZE.rewardMoney + SILVER.rewardMoney);
        expect((await grants.queued()).filter(grant => grant.id.startsWith(`rank-repeat:${SILVER.tier}:`))).toHaveLength(2);
    });

    it('a save from before the record has its held tiers recorded by the first penalty', async () => {
        const { save, stored } = setup({ rankPoints: SILVER.rpNeeded, money: 5 });

        await save.penalizeRp(10);
        expect(stored().storyFlags).toMatchObject({ [rankTierPaidFlag(BRONZE.tier)]: true, [rankTierPaidFlag(SILVER.tier)]: true });

        const { crossed } = await save.awardRp(10);
        expect(crossed).toEqual([{ ...SILVER, repeat: true }]);
        expect(stored().money).toBe(5);
    });

    it('a penalty that docks nothing writes nothing', async () => {
        const { save, stored } = setup({ rankPoints: 0 });
        expect(await save.penalizeRp(10)).toBe(0);
        expect(stored().storyFlags).toEqual({});
    });

    it('a story reward that climbs back into a paid tier pays its own money and the small item', async () => {
        const { save, grants, stored } = setup({
            rankPoints: SILVER.rpNeeded - 5,
            storyFlags: { [rankTierPaidFlag(SILVER.tier)]: true },
        });
        const first = await save.claimStoryReward('some-reward', 100, 20);
        expect(first).toEqual({ claimed: true, crossed: [{ ...SILVER, repeat: true }] });
        expect(stored().money).toBe(100);
        expect(await grants.get(rankRepeatGrantId(SILVER.tier, 'some-reward'))).not.toBeNull();
    });
});
