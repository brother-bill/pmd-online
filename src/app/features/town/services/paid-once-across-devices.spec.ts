import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission, RescueThanks } from '@singularity/pmd-contracts';
import { FakeAccountRestriction } from '../../../../testing/fake-account-restriction';
import { FakePartyGoods } from '../../../../testing/fake-party-goods';
import { servePmdApi } from '../../../../testing/pmd-api-testing';
import type { PmdMissionDoc, PmdTownRecords } from '../../../core/services/database/database.service';
import { giftItemGrantId } from '../../../core/services/grant/gift-rules';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import type { SaveService } from '../../../core/services/save/save.service';
import { MINUTE, OwedItemsWorld, fullHome, itemsIn, itemsOn, makeRoom, newDevice, type Device, type Page } from '../../../core/services/sync/owed-items.testing';
import { writeSaveOwner } from '../../../core/services/sync/save-owner';
import { BALANCE } from '../../../shared/config/balance.config';
import { dojoPrizeGrantId } from '../../../shared/config/dojo/dojo.config';
import { fishingOwnables } from '../../../shared/config/fishing/fishing.config';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { emptyYardRecords } from '../../../shared/lib/minigames/yard-tickets';
import { emptyDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import { formeItemMissFlag, formeItemsOfBoss, settleFormeItem } from '../../dungeon/lib/forme-item-drop';
import { RescueThanksService } from '../../dungeon/services/rescue-thanks.service';
import { FishingService } from '../../fishing/services/fishing.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { TUTORIAL_REWARD } from '../../story/config/tutorial.config';
import { RewardSceneService } from '../../story/services/reward-scene.service';
import { TutorialRewardService } from '../../story/services/tutorial-reward.service';
import { DojoPrizeService } from './dojo-prize.service';
import { EggHatchService } from './egg-hatch.service';
import { EggService } from './egg.service';
import { MissionPayoutService } from './mission-turn-in/mission-payout.service';
import { YardPrizeService } from './yard-prize.service';

/**
 * A reward somebody asks for again by its own record is paid once per SAVE,
 * not once per device (doc 09, "Items on their way home"). The grant ledger
 * that refuses the second one stays on its device, and the records that ask
 * (a rescue thank-you's journal, a mission still `completed`, a prize wall)
 * travel with the save. The real payers, on two devices of one player.
 */

const A = 7;
const WORN = 'joy_ribbon';

describe('a reward asked for again on another device', () => {
    let world: OwedItemsWorld;
    let here: Device;
    let there: Device;
    let goods: FakePartyGoods;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-15T12:00:00.000Z') });
        localStorage.clear();
        sessionStorage.clear();
        goods = new FakePartyGoods();
        world = new OwedItemsWorld(() => [
            goods.provider(),
            new FakeAccountRestriction().provider(),
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: RewardSceneService, useValue: { play: async () => undefined } },
            { provide: ChatService, useValue: { unlockedPhraseIds: signal(new Set<string>()) } },
            { provide: ProgressService, useValue: { whenLoaded: async () => undefined, isCleared: () => false, clearedIds: () => new Set<string>() } },
            { provide: StoryStateService, useValue: { hasBeat: async () => false, markBeat: async () => undefined } },
            { provide: PartySessionService, useValue: { updateLocalStatus: () => undefined } },
        ]);
        here = newDevice();
        there = newDevice();
    });
    afterEach(() => {
        world.close();
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    const open = async (device: Device): Promise<Page> => {
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        return world.open(device, A);
    };
    async function push(page: Page): Promise<void> {
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        await page.save.earnMoney(1);
        expect(await page.sync.pushSnapshot()).toBe(true);
    }
    /** A's game on this device with no room for one more item. */
    async function start(seed: (save: SaveService) => Promise<void> = async () => undefined): Promise<Page> {
        return world.open(here, A, async save => {
            await fullHome(save);
            writeSaveOwner(A);
            await seed(save);
        });
    }

    describe('a rescue thank-you (its journal says `queued` until the item lands)', () => {
        const THANKS: RescueThanks = {
            id: 31, jobId: 7, fromName: 'Pichu', teamName: 'Lampkeepers', gift: { kind: 'item', itemId: 'oran_berry' }, createdAt: '2026-12-15T10:00:00.000Z',
        };
        let collected: number;
        beforeEach(() => (collected = 0));
        const receive = () => servePmdApi(TestBed.inject(HttpTestingController), TestBed.inject(RescueThanksService).receivePending(), request => {
            if (request.url.endsWith('/collect')) {
                collected++;
                return { status: 200, body: THANKS };
            }
            return { status: 200, body: { thanks: collected > 0 ? [] : [THANKS] } };
        });

        it('with no room here: the copy has it, the other device adds none, and the server hears it was collected', async () => {
            const page = await start();
            await receive();
            expect(itemsOn(here)).toEqual({ oran_berry: 1 });
            expect(collected).toBe(0);
            await push(page);

            await open(there);
            expect(itemsOn(there)).toEqual({ oran_berry: 1 });
            await receive();
            expect(itemsOn(there)).toEqual({ oran_berry: 1 });
            expect(collected).toBe(1);
        });

        it('landed here by a drain, and copied before the next visit says so', async () => {
            const page = await start();
            await receive();
            await makeRoom(here, page);
            await push(page);

            await open(there);
            await receive();
            expect(itemsOn(there)).toEqual({ oran_berry: 1 });
            expect(collected).toBe(1);
        });
    });

    it('a mission paid and not yet `claimed`: its item and the rank prizes it crossed', async () => {
        const mission: Mission = {
            id: 'daily-2026-12-15-2', kind: 'daily', type: 'find-item', dungeonId: 'tiny-woods', targetFloor: 3, client: 'Pichu',
            target: 'oran_berry', difficulty: 2, reward: { money: 120, rp: RANK_TIERS[1].rpNeeded, item: 'max_elixir' },
        };
        const page = await start();
        await here.db.store['pmdMissions'].insert({
            id: mission.id, boardDate: '2026-12-15', missionJson: mission as unknown as Record<string, unknown>, status: 'completed', progress: {}, acceptedAt: '2026-12-15T08:00:00.000Z',
        } satisfies Record<keyof Pick<PmdMissionDoc, 'id' | 'boardDate' | 'missionJson' | 'status' | 'progress' | 'acceptedAt'>, unknown>);
        // The page dies as the status would flip
        vi.spyOn(page.save, 'setMissionStatus').mockRejectedValue(new Error('the page died'));
        const pay = () => TestBed.inject(MissionPayoutService).pay({ id: mission.id }, mission, { bonusItem: null, treasure: null, via: 'board' });
        await expect(pay()).rejects.toThrow('the page died');
        const paid = itemsOn(here);
        expect(paid['max_elixir']).toBe(1);
        expect(Object.keys(paid).length, 'a rank prize too').toBeGreaterThan(1);
        await push(page);

        await open(there);
        expect(await pay()).not.toBeNull();
        expect(itemsOn(there)).toEqual(paid);
    });

    it('the tutorial\'s materials, handed over and the Poké not yet', async () => {
        const page = await start();
        let steps = 0;
        // Every material is out, and the page closes before the claim
        expect(await TestBed.inject(TutorialRewardService).pay(() => steps++ < TUTORIAL_REWARD.materials.length)).toBeNull();
        const paid = itemsOn(here);
        expect(Object.keys(paid).length).toBeGreaterThan(0);
        await push(page);

        await open(there);
        expect(await TestBed.inject(TutorialRewardService).pay(() => true)).not.toBeNull();
        for (const [itemId, qty] of Object.entries(paid)) expect(itemsOn(there)[itemId], itemId).toBe(qty);
    });

    it('a hatched Egg\'s item, out and not yet marked given', async () => {
        const page = await start();
        const egg = { id: 'mission:egg-1', itemId: WORN, itemGiven: false };
        const bindings = () => vi.spyOn(TestBed.inject(EggService), 'bindings').mockResolvedValue([egg] as never);
        bindings();
        vi.spyOn(TestBed.inject(EggService), 'markItemGiven').mockRejectedValue(new Error('the page died'));
        await expect(TestBed.inject(EggHatchService).deliverOwedItems()).rejects.toThrow('the page died');
        await push(page);

        await open(there);
        bindings();
        vi.spyOn(TestBed.inject(EggService), 'markItemGiven').mockResolvedValue(undefined as never);
        await TestBed.inject(EggHatchService).deliverOwedItems();
        expect(itemsOn(there)).toEqual({ [WORN]: 1 });
    });

    describe('a prize a wall asks for on every visit', () => {
        const POND = fishingOwnables().find(row => row.kind === 'furniture' && row.furnitureId)!;
        const WALLS: [string, string, (town: PmdTownRecords) => Partial<PmdTownRecords>, () => Promise<unknown>][] = [
            ['the yard\'s', 'chess_table', () => ({ yard: { ...emptyYardRecords(), prizes: ['yard-table-chess'] } }), () => TestBed.inject(YardPrizeService).reconcile()],
            ['the dojo\'s', 'dojo_dummy', () => ({ dojo: { ...emptyDojoRecord(), prizes: ['dojo-prize-dummy'] } }), () => TestBed.inject(DojoPrizeService).reconcile()],
            ['the pond\'s', POND.furnitureId!, town => ({ fishing: { ...town.fishing, prizesOwned: [POND.id] } as PmdTownRecords['fishing'] }),
                () => TestBed.inject(FishingService).reconcileFurniture()],
        ];

        it.each(WALLS)('%s prize is not handed over again on another device, landed long ago or not', async (_wall, piece, bought, visit) => {
            const page = await start(async save => { await save.mutateTownRecords(town => ({ patch: bought(town), result: null })); });
            await visit();
            expect(itemsOn(here)).toEqual({ [piece]: 1 });
            await push(page);
            await open(there);
            await visit();
            expect(itemsOn(there)).toEqual({ [piece]: 1 });
        });

        it.each(WALLS)('%s prize is not handed over again here once the ledger has forgotten it', async (_wall, piece, bought, visit) => {
            const page = await start(async save => { await save.mutateTownRecords(town => ({ patch: bought(town), result: null })); });
            await visit();
            await makeRoom(here, page, 5);
            for (let i = 0; i < 70; i++) {
                await vi.advanceTimersByTimeAsync(1_000);
                await page.grants.grant({ id: `boss:tiny-woods:${i}`, itemId: 'rubble_bit', qty: 1 });
                await page.save.removeFromBag('rubble_bit', 1);
            }
            await visit();
            expect(itemsOn(here)[piece]).toBe(1);
        });
    });

    /** The run is in the copy beside what its end already handed over: played to its end again there, it pays nothing twice. */
    it.each([
        ['a first clear', 'clear:tiny-woods'],
        ['a boss', 'boss:tiny-woods:4242'],
        ['a haul', 'haul:tiny-woods:4242:wood'],
        ['an encounter\'s gift', 'encounter:tiny-woods:4242'],
        ['a Pit mini boss', 'pit-mini:4242:0:5:oran_berry'],
        ['Honey a Combee left', 'honey:room:2026-12-15'],
        ['an admin\'s or a mail gift', giftItemGrantId('0b8a1c5e-6f0f-4e43-9d4b-1c2f0a9e7d11', WORN)],
        ['a dojo prize', dojoPrizeGrantId('dojo-prize-dummy')],
    ])('%s (%s), owed or landed', async (_what, id) => {
        for (const landed of [false, true]) {
            here = newDevice();
            there = newDevice();
            world.clouds.clear();
            const page = await start();
            expect(await page.grants.grant({ id, itemId: WORN, qty: 1 })).toBe('pending');
            if (landed) await makeRoom(here, page);
            await push(page);
            expect(itemsIn(world.clouds.get(A)!)).toEqual({ [WORN]: 1 });

            await open(there);
            const grants = TestBed.inject(ItemGrantService);
            expect(await grants.grant({ id, itemId: WORN, qty: 1 })).toBe('already-granted');
            expect(await grants.outcomeOf(id), 'a caller can say it arrived').toBe('storage');
            expect(itemsOn(there)).toEqual({ [WORN]: 1 });
        }
    });

    /** Safe by its own rule too: no boss drops a second kind, and one waiting in storage is one the player has. */
    it('a boss\'s own forme item: the run settled again there drops none', async () => {
        const win = { dungeonId: 'tiny-woods', species: 'Kyogre', runSeed: 4242, carried: [] };
        const [mine] = formeItemsOfBoss(win.species);
        // So many wins without one that the next is certain
        const page = await start(save => save.updateProfile({
            storyFlags: Object.fromEntries(Array.from({ length: BALANCE.formeItems.certainByWin }, (_, seed) => [formeItemMissFlag(win.dungeonId, seed), true])),
        }).then(() => undefined));
        await page.grants.grant({ id: `forme-item:${win.dungeonId}:${win.runSeed}`, itemId: mine, qty: 1 });
        await push(page);
        const other = await open(there);
        expect(await settleFormeItem({ save: other.save, grants: other.grants }, win)).toBeNull();
        expect(itemsOn(there)).toEqual({ [mine]: 1 });
    });

    it('a run\'s own loot is not refused: a seed can be played twice, and the other device counts its rounds afresh', async () => {
        const page = await start();
        await page.save.returnLootToBag([{ itemId: 'oran_berry', qty: 2 }], 'tiny-woods:4242');
        await push(page);
        const other = await open(there);
        expect(itemsOn(there)).toEqual({ oran_berry: 2 });
        await other.save.returnLootToBag([{ itemId: 'oran_berry', qty: 2 }], 'tiny-woods:4242');
        expect(itemsOn(there)).toEqual({ oran_berry: 4 });
    });
});
