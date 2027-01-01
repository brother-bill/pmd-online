import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PendingGrantStore } from '../../../../core/services/grant/pending-grant.store';
import { SaveService } from '../../../../core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { rankForRp } from '../../../../shared/lib/rank/rank-engine';
import { OLD_GOLD_GIFT, rankQuestFlag, rankTierPaidFlag } from '../../../../shared/lib/rank/rank-rewards';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { enInstant } from '../../../../../testing/en-pack';
import { FakePartyGoods } from '../../../../../testing/fake-party-goods';
import { availableStoryQuests, getStoryQuest, storyQuestToMission } from '../../../story/config/story-quests';
import { evaluateUnlocks } from '../../../story/lib/progression/unlock';
import { EggService } from '../egg.service';
import { MissionPayoutService } from './mission-payout.service';

/**
 * Gold rank opens the quest that pays the Friend Bow (owner 2026-12-23), and
 * every save ends up with exactly one: a team that reaches Gold now, one that
 * reached it before and has its bow, one whose old Gold gift was never
 * delivered, and a save that moves between devices in any of those states.
 *
 * Over the real save, grant ledger, blob and payout. A "device" is an
 * in-memory database of its own; `move` is the cloud save going from one to
 * another, so what the blob does not carry (the grant ledger) stays behind.
 */

const GOLD = RANK_TIERS.find(tier => tier.name === 'Gold')!;
const QUEST = getStoryQuest('skitty-first-day')!;
const MISSION = storyQuestToMission(QUEST);
const FLAG = rankQuestFlag(QUEST.id);

type Device = FakeDatabaseService;

describe('one Friend Bow per save', () => {
    afterEach(() => TestBed.resetTestingModule());

    /** Sit down at a device: a page load over what its database holds. */
    function open(device: Device) {
        TestBed.resetTestingModule();
        const dialog = vi.fn(() => ({ closed: of(undefined) }));
        TestBed.configureTestingModule({
            providers: [
                new FakePartyGoods().provider(),
                { provide: DatabaseService, useValue: device },
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: DialogService, useValue: { open: dialog } },
                { provide: EggService, useValue: { receive: async () => 'bag' } },
            ],
        });
        vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
        const save = TestBed.inject(SaveService);
        const store = TestBed.inject(PendingGrantStore);
        const grants = TestBed.inject(ItemGrantService);
        const payout = TestBed.inject(MissionPayoutService);
        return {
            save,
            store,
            grants,
            payout,
            dialog,
            /** What the square does on entry. */
            enterSquare: () => grants.drain({ interactive: true }),
            /** Is the quest on the board? */
            offered: async () => {
                const profile = await save.getProfile();
                const missions = await save.getMissions();
                const ids = (claimed: boolean) =>
                    missions.filter(doc => (doc.status === 'claimed') === claimed).map(doc => doc.id.replace(/^story-/, ''));
                return availableStoryQuests({
                    tutorialSettled: true,
                    clearedIds: [],
                    unlockedIds: [QUEST.mission.dungeonId],
                    rankTier: rankForRp(profile.rankPoints).tier,
                    storyFlags: profile.storyFlags,
                    beats: new Set(),
                    claimedQuestIds: ids(true),
                    acceptedQuestIds: ids(false),
                }).some(quest => quest.id === QUEST.id);
            },
            accept: () => save.acceptMission(MISSION),
            finish: () => save.completeMission(MISSION.id, { rescued: true }),
            turnIn: async () => {
                const paid = await payout.pay({ id: MISSION.id }, MISSION, { bonusItem: null, treasure: null, flags: QUEST.setsFlags, via: 'board' });
                await grants.drain({ interactive: true });
                return paid;
            },
            bows: async () =>
                [...(await save.getBag()), ...(await save.getStorage())]
                    .filter(row => row.itemId === 'friend_bow')
                    .reduce((sum, row) => sum + row.qty, 0),
        };
    }

    async function doQuest(at: ReturnType<typeof open>): Promise<void> {
        expect(await at.offered()).toBe(true);
        expect(await at.accept()).toBe('accepted');
        await at.finish();
        expect((await at.turnIn())?.itemIds).toEqual(['friend_bow']);
        expect(await at.offered()).toBe(false);
    }

    /** The player's cloud save: built on `from`, restored on `to`, their other device. Resolves with `to` opened. */
    async function move(from: Device, to: Device) {
        open(from);
        const blob = structuredClone(await TestBed.inject(SyncService).buildSaveBlob()) as PmdSaveBlob;
        const at = open(to);
        await at.save.importBlob(blob, { grants: 'device' });
        return at;
    }

    /** A save an older build took to Gold: paid, no quest flag, the bow owed or already delivered. */
    async function oldGoldSave(bow: 'delivered' | 'owed', opts: { full?: boolean; flags?: boolean } = {}): Promise<Device> {
        const device = new FakeDatabaseService();
        const at = open(device);
        await at.save.updateProfile({
            rankPoints: GOLD.rpNeeded + 5,
            storyFlags: opts.flags === false ? {} : { [rankTierPaidFlag(2)]: true, [rankTierPaidFlag(3)]: true, [rankTierPaidFlag(4)]: true },
        });
        if (opts.full) await fill(device);
        await at.store.enqueue({ id: OLD_GOLD_GIFT.grantId, itemId: OLD_GOLD_GIFT.itemId, qty: OLD_GOLD_GIFT.qty, source: 'rank' });
        if (bow === 'delivered') {
            await at.enterSquare();
            expect(await at.bows()).toBe(1);
        }
        return device;
    }

    /** Fill the bag and storage to their Gold limits with things that do not stack. */
    async function fill(device: Device): Promise<void> {
        await device.store['pmdBag'].insert({ itemId: 'power_band', qty: GOLD.bagSlots });
        await device.store['pmdStorage'].insert({ itemId: 'power_band', qty: GOLD.storageCap });
    }
    async function makeRoom(device: Device): Promise<void> {
        await (await device.store['pmdBag'].findOne('power_band').exec())?.remove();
    }

    it('the ladder, the quest and the old gift name the same things', () => {
        expect(GOLD.opensQuest).toBe(QUEST.id);
        expect(GOLD.rewardMoney).toBe(2000);
        expect(GOLD.rewardItems).toEqual([]);
        expect(QUEST.reward.item).toBe('friend_bow');
        expect(QUEST.requires).toEqual({ flag: FLAG });
        expect(OLD_GOLD_GIFT).toEqual({ grantId: 'rank:4:friend_bow', itemId: 'friend_bow', qty: 1, tier: GOLD.tier, questId: QUEST.id });
        // Every quest a tier opens exists and waits on that tier's flag.
        for (const tier of RANK_TIERS.filter(t => t.opensQuest)) {
            expect(getStoryQuest(tier.opensQuest!)?.requires.flag, tier.name).toBe(rankQuestFlag(tier.opensQuest!));
        }
    });

    it("the quest's dungeon is open to any Gold team, whatever it has cleared", () => {
        const { dungeons } = evaluateUnlocks({ ...emptyGateSnapshot(), rankTier: GOLD.tier });
        expect(dungeons.has(QUEST.mission.dungeonId)).toBe(true);
    });

    describe('a team that reaches Gold now', () => {
        it('is paid 2,000 Poké and no bow, and the quest pays the bow once', async () => {
            const at = open(new FakeDatabaseService());
            await at.save.updateProfile({ rankPoints: GOLD.rpNeeded - 10, money: 0 });
            expect(await at.offered()).toBe(false);

            const { crossed } = await at.save.awardRp(10);
            expect(crossed).toEqual([GOLD]);
            await at.enterSquare();
            expect((await at.save.getProfile()).money).toBe(2000);
            expect(await at.bows()).toBe(0);

            await doQuest(at);
            expect(await at.bows()).toBe(1);
            // The job is pay for the bow alone.
            expect((await at.save.getProfile()).money).toBe(2000);
            expect(await at.turnIn()).toBeNull();
            expect(await at.accept()).toBe('duplicate');
            expect(await at.bows()).toBe(1);
        });

        it('keeps the quest below Gold, and climbing back opens nothing new', async () => {
            const at = open(new FakeDatabaseService());
            await at.save.awardRp(GOLD.rpNeeded);
            await at.save.penalizeRp(50);
            await doQuest(at);
            const { crossed } = await at.save.awardRp(50);
            expect(crossed).toEqual([{ ...GOLD, repeat: true }]);
            await at.enterSquare();
            expect(await at.offered()).toBe(false);
            expect(await at.bows()).toBe(1);
        });

        it('names the quest in the ceremony, the first time only', async () => {
            const device = new FakeDatabaseService();
            device.extras['pmdTownRecords'] = new FakeCollection('id');
            const at = open(device);
            const lines = () => (at.dialog.mock.calls as unknown as [unknown, { data: { lines: unknown[] } }][]).flatMap(call => call[1].data.lines);
            await at.payout.showRankUps([{ ...GOLD, repeat: true }]);
            expect(lines().join('\n')).not.toContain('New job');
            await at.payout.showRankUps([GOLD]);
            expect(lines()).toContain("📌 New job on the bulletin board: Skitty's First Day");
        });
    });

    describe('a team already past Gold', () => {
        it.each([
            { from: 'with the paid record', flags: true },
            { from: 'from before the paid record', flags: false },
        ])('keeps its bow and never sees the quest ($from), a theft and a climb back included', async ({ flags }) => {
            const at = open(await oldGoldSave('delivered', { flags }));
            expect(await at.offered()).toBe(false);
            await at.save.penalizeRp(100);
            await at.save.awardRp(5000);
            await at.enterSquare();
            expect(await at.offered()).toBe(false);
            expect(await at.bows()).toBe(1);
        });

        it('does not see it on another device either', async () => {
            const at = await move(await oldGoldSave('delivered'), new FakeDatabaseService());
            await at.enterSquare();
            expect(await at.offered()).toBe(false);
            expect(await at.bows()).toBe(1);
        });
    });

    describe('a team whose old Gold gift was never delivered', () => {
        it('is given it in the square when it fits, and no quest', async () => {
            const at = open(await oldGoldSave('owed'));
            await at.enterSquare();
            expect(await at.bows()).toBe(1);
            expect(await at.offered()).toBe(false);
            await at.enterSquare();
            expect(await at.bows()).toBe(1);
        });

        it('gets the quest instead when nothing has room, and one bow from it', async () => {
            const device = await oldGoldSave('owed', { full: true });
            const at = open(device);
            await at.enterSquare();
            expect(await at.bows()).toBe(0);
            // Nothing left to ask about: the make-room panel never opened.
            expect(at.dialog).not.toHaveBeenCalled();
            expect(await at.store.queued()).toEqual([]);

            await makeRoom(device);
            await at.enterSquare();
            expect(await at.bows()).toBe(0);
            await doQuest(at);
            expect(await at.bows()).toBe(1);
        });

        it('a tab that dies between the quest and the gift still pays one', async () => {
            const device = await oldGoldSave('owed', { full: true });
            const first = open(device);
            vi.spyOn(first.store, 'settle').mockRejectedValueOnce(new Error('tab closed'));
            await expect(first.enterSquare()).rejects.toThrow('tab closed');
            await makeRoom(device);

            const at = open(device);
            await at.enterSquare();
            expect(await at.bows()).toBe(0);
            await doQuest(at);
            expect(await at.bows()).toBe(1);
        });

        it('takes the quest to another device, and the first one does not pay again', async () => {
            const a = await oldGoldSave('owed', { full: true });
            await open(a).enterSquare();
            const b = new FakeDatabaseService();
            const onB = await move(a, b);
            await makeRoom(b);
            await doQuest(onB);
            expect(await onB.bows()).toBe(1);

            const backOnA = await move(b, a);
            await backOnA.enterSquare();
            expect(await backOnA.offered()).toBe(false);
            expect(await backOnA.bows()).toBe(1);
        });

        it('that moved away before the update is given it when the save comes back', async () => {
            const a = await oldGoldSave('owed');
            const b = new FakeDatabaseService();
            const onB = await move(a, b);
            await onB.enterSquare();
            expect(await onB.offered()).toBe(false);

            const backOnA = await move(b, a);
            await backOnA.enterSquare();
            expect(await backOnA.bows()).toBe(1);
            expect(await backOnA.offered()).toBe(false);
        });

        it('is paid by the quest alone when a save from before Gold replaces it', async () => {
            const a = await oldGoldSave('owed');
            const b = new FakeDatabaseService();
            await open(b).save.updateProfile({ rankPoints: GOLD.rpNeeded - 10 });
            const at = await move(b, a);
            // Not this save's gift yet, and not thrown away either.
            await at.enterSquare();
            expect(await at.bows()).toBe(0);
            expect((await at.store.get(OLD_GOLD_GIFT.grantId))?.status).toBe('queued');

            await at.save.awardRp(10);
            await at.enterSquare();
            expect(await at.bows()).toBe(0);
            await doQuest(at);
            await at.enterSquare();
            expect(await at.bows()).toBe(1);
        });

        it('gets the bow from the replay of a turn-in an older build committed and never finished', async () => {
            const device = new FakeDatabaseService();
            const at = open(device);
            const job = { ...MISSION, id: 'daily-2026-12-22-1', kind: 'daily' as const, reward: { money: 10, rp: 20 } };
            await device.store['pmdMissions'].insert({
                id: job.id,
                boardDate: '2026-12-22',
                missionJson: job,
                status: 'completed',
                progress: {},
                acceptedAt: new Date().toISOString(),
            } satisfies Record<keyof Pick<PmdMissionDoc, 'id' | 'boardDate' | 'missionJson' | 'status' | 'progress' | 'acceptedAt'>, unknown>);
            await at.save.updateProfile({
                rankPoints: GOLD.rpNeeded + 5,
                storyFlags: { [`claim:${job.id}`]: true, [`claim:${job.id}:rank:4`]: true, [rankTierPaidFlag(4)]: true },
            });
            await at.payout.pay({ id: job.id }, job, { bonusItem: null, treasure: null, via: 'board' });
            await at.enterSquare();
            expect(await at.bows()).toBe(1);
            expect(await at.offered()).toBe(false);
        });
    });

    describe('the quest on a save that moves', () => {
        async function newGold(): Promise<Device> {
            const device = new FakeDatabaseService();
            await open(device).save.awardRp(GOLD.rpNeeded);
            return device;
        }

        it('is taken on one device and finished on another, for one bow on both', async () => {
            const a = await newGold();
            const b = new FakeDatabaseService();
            expect(await open(a).accept()).toBe('accepted');
            const onB = await move(a, b);
            expect(await onB.offered()).toBe(false);
            await onB.finish();
            await onB.turnIn();
            expect(await onB.bows()).toBe(1);

            const onA = await move(b, a);
            await onA.enterSquare();
            expect(await onA.offered()).toBe(false);
            expect((await onA.save.getMissions()).find(doc => doc.id === MISSION.id)?.status).toBe('claimed');
            expect(await onA.bows()).toBe(1);
        });

        it('still pays its bow after the device that turned it in takes back an older copy', async () => {
            const a = await newGold();
            const b = new FakeDatabaseService();
            await move(a, b);
            await doQuest(open(a));

            // The player keeps B's copy, where the quest is still open.
            const at = await move(b, a);
            expect(await at.bows()).toBe(0);
            await doQuest(at);
            expect(await at.bows()).toBe(1);
        });
    });
});
