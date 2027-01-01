import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { PmdSaveBlob, Withdrawal } from '@singularity/pmd-contracts';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { FakePartyGoods } from '../../../../testing/fake-party-goods';
import type { PmdTownRecords } from '../../../core/services/database/database.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { givenFlag, paidFlag } from '../../../core/services/save/owed-upload';
import { FakeCollection } from '../../../core/services/sync/restore-db.testing';
import { MINUTE, OwedItemsWorld, fullHome, itemsOn, makeRoom, newDevice, type Device, type Page } from '../../../core/services/sync/owed-items.testing';
import { writeSaveOwner } from '../../../core/services/sync/save-owner';
import { dojoPrizeGrantId } from '../../../shared/config/dojo/dojo.config';
import { FISHING_JUNK } from '../../../shared/config/fishing/fishing.config';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { storageStackCap } from '../../../shared/lib/items/storage-pools';
import { emptyFishingRecord, fishingPrizeGrantId } from '../../../shared/lib/fishing-records/fishing-records';
import { emptyYardRecords, yardPrizeGrantId } from '../../../shared/lib/minigames/yard-tickets';
import { dojoPrizesOwned, emptyDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import { FishingService } from '../../fishing/services/fishing.service';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { milestoneGrantId } from '../../restaurant/lib/economy/restaurant-rewards';
import { StoryStateService } from '../../story/services/story-state.service';
import { TutorialRewardService, tutorialMaterialGrantId } from '../../story/services/tutorial-reward.service';
import { DojoPrizeService } from './dojo-prize.service';
import { eggItemGrantId } from './egg-hatch.service';
import { YardPrizeService } from './yard-prize.service';

/**
 * A prize is had once by each purchase the SAVE has (doc 09, "A purchase the
 * save does not have"). "Use the cloud save" can bring back a save from before
 * a purchase, with its tickets; the grant ledger stays on the device and
 * remembers the purchase that save never made. The real walls, over the real
 * save, sync and ledger. Then every other reward, the same way: what the save
 * has not had can be earned again, and what it has comes once.
 */

const A = 7;
/** Enough for one of any prize, and not for two. */
const TICKETS = 100;

interface Wall {
    readonly name: string;
    readonly prize: string;
    readonly piece: string;
    readonly grantId: string;
    buy(): Promise<unknown>;
    visit(): Promise<unknown>;
    tickets(town: PmdTownRecords): number;
    owns(town: PmdTownRecords): boolean;
}

const WALLS: readonly Wall[] = [
    {
        name: 'the yard', prize: 'yard-table-chess', piece: 'chess_table', grantId: yardPrizeGrantId('yard-table-chess'),
        buy: () => TestBed.inject(YardPrizeService).buy('yard-table-chess'),
        visit: () => TestBed.inject(YardPrizeService).reconcile(),
        tickets: town => town.yard!.tickets,
        owns: town => town.yard!.prizes.includes('yard-table-chess'),
    },
    {
        name: 'the dojo', prize: 'dojo-prize-dummy', piece: 'dojo_dummy', grantId: dojoPrizeGrantId('dojo-prize-dummy'),
        buy: () => TestBed.inject(DojoPrizeService).buy('dojo-prize-dummy'),
        visit: () => TestBed.inject(DojoPrizeService).reconcile(),
        tickets: town => town.dojo!.tickets,
        owns: town => dojoPrizesOwned(town.dojo).includes('dojo-prize-dummy'),
    },
    {
        name: 'the pond', prize: 'aquarium', piece: 'aquarium', grantId: fishingPrizeGrantId('aquarium'),
        buy: () => TestBed.inject(FishingService).buyPrize('aquarium'),
        visit: () => TestBed.inject(FishingService).reconcileFurniture(),
        tickets: town => town.fishing!.tickets,
        owns: town => (town.fishing!.prizesOwned ?? []).includes('aquarium'),
    },
];

describe('a prize bought again after "Use the cloud save"', () => {
    let world: OwedItemsWorld;
    let here: Device;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-15T12:00:00.000Z') });
        localStorage.clear();
        sessionStorage.clear();
        const goods = new FakePartyGoods();
        world = new OwedItemsWorld(() => [
            goods.provider(),
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: ChatService, useValue: { unlockedPhraseIds: signal(new Set<string>()) } },
            { provide: ProgressService, useValue: { whenLoaded: async () => undefined, isCleared: () => false, clearedIds: () => new Set<string>() } },
            { provide: StoryStateService, useValue: { hasBeat: async () => false, markBeat: async () => undefined } },
            { provide: PartySessionService, useValue: { updateLocalStatus: () => undefined } },
        ]);
        here = newDevice();
    });
    afterEach(() => {
        world.close();
        convertFurniture(false);
        usePacks(false);
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    /** A's game with tickets for one of each prize, in the cloud too. */
    async function start(room: 'room' | 'full' = 'room'): Promise<Page> {
        here.db.extras['pmdHome'] ??= new FakeCollection('id');
        const page = await world.open(here, A, async save => {
            await fullHome(save);
            // Furniture has a limit of its own
            await here.db.store['pmdStorage'].insert({ itemId: 'lamp', qty: 500 * storageStackCap('lamp') });
            writeSaveOwner(A);
            await save.mutateTownRecords(() => ({
                patch: {
                    yard: { ...emptyYardRecords(), tickets: TICKETS },
                    dojo: { ...emptyDojoRecord(), tickets: TICKETS },
                    fishing: { ...emptyFishingRecord(), tickets: TICKETS },
                },
                result: null,
            }));
        });
        if (room === 'room') await makeRoom(here, page, 5);
        await push(page);
        return page;
    }
    async function push(page: Page): Promise<PmdSaveBlob> {
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        await page.save.earnMoney(1);
        expect(await page.sync.pushSnapshot()).toBe(true);
        return structuredClone(world.clouds.get(A)!);
    }
    /** The sync question, answered "Use the cloud save". */
    async function useCloud(page: Page, blob: PmdSaveBlob): Promise<void> {
        await vi.advanceTimersByTimeAsync(MINUTE);
        await page.sync.restoreFromServer(structuredClone(blob), A);
    }
    const town = (): PmdTownRecords => here.db.extras['pmdTownRecords'].rows[0] as unknown as PmdTownRecords;
    /** Every copy of the piece, owed ones too. */
    const copies = ({ piece }: Wall): number => itemsOn(here)[piece] ?? 0;
    const ledger = () => here.db.store['pmdPendingGrants'];

    describe.each(WALLS)('$name', wall => {
        it('arrives, and the next visits bring no second one', async () => {
            const page = await start();
            const before = world.clouds.get(A)!;
            const cost = TICKETS - (await wall.buy(), wall.tickets(town()));
            expect(copies(wall)).toBe(1);

            await useCloud(page, before);
            expect([copies(wall), wall.owns(town()), wall.tickets(town())]).toEqual([0, false, TICKETS]);

            await wall.buy();
            expect([copies(wall), wall.owns(town()), wall.tickets(town())]).toEqual([1, true, TICKETS - cost]);
            await wall.visit();
            await page.grants.drain();
            await wall.visit();
            expect(copies(wall)).toBe(1);
        });

        it('what had no room goes with the purchase, and the next purchase is owed once', async () => {
            const page = await start('full');
            const before = world.clouds.get(A)!;
            await wall.buy();
            expect([copies(wall), await page.grants.owedCount()]).toEqual([1, 1]);

            await useCloud(page, before);
            await makeRoom(here, page, 5);
            expect(copies(wall), 'the tickets are back, so the piece is not').toBe(0);

            await wall.buy();
            await page.grants.drain();
            await wall.visit();
            expect(copies(wall)).toBe(1);
        });

        it.each(['as uploaded', 'from a build that noted nothing'])('a purchase the cloud save has never arrives twice (%s)', async from => {
            const page = await start();
            await wall.buy();
            const after = await push(page);
            if (from !== 'as uploaded') {
                after.profile.storyFlags = Object.fromEntries(Object.entries(after.profile.storyFlags).filter(([flag]) => !/^(due|paid|given)\./.test(flag)));
            }
            await useCloud(page, after);
            await wall.visit();
            await page.grants.drain();
            await wall.visit();
            expect(copies(wall)).toBe(1);
        });

        it('a page closed right after paying: the next visit brings it, once', async () => {
            const page = await start();
            const before = world.clouds.get(A)!;
            await wall.buy();
            await useCloud(page, before);
            vi.spyOn(page.grants, 'grant').mockRejectedValue(new Error('the page died'));
            await expect(wall.buy()).rejects.toThrow('the page died');
            expect([wall.owns(town()), copies(wall)]).toEqual([true, 0]);

            await world.open(here, A);
            await wall.visit();
            await wall.visit();
            expect(copies(wall)).toBe(1);
        });

        it('two presses at once pay once and bring one', async () => {
            const page = await start();
            const before = world.clouds.get(A)!;
            await wall.buy();
            const left = wall.tickets(town());
            await useCloud(page, before);
            await Promise.all([wall.buy(), wall.buy()]);
            await wall.visit();
            expect([copies(wall), wall.tickets(town())]).toEqual([1, left]);
        });

        /** A device that took the cloud save on a build from before this, and a cloud save it then sent. */
        it.each(['the ledger', 'the save\'s own notes', 'both'])('a purchase remembered by %s, of a save that does not have it, holds nothing up', async where => {
            const page = await start();
            const settledAt = '2026-12-01T00:00:00.000Z';
            const row = { id: wall.grantId, itemId: wall.piece, qty: 1, status: 'settled', outcome: 'storage', createdAt: settledAt, settledAt };
            if (where !== 'the save\'s own notes') await ledger().insert(row);
            if (where !== 'the ledger') {
                const { storyFlags } = await page.save.getProfile();
                await page.save.updateProfile({ storyFlags: { ...storyFlags, [paidFlag(row)]: true, [givenFlag(row.id)]: true } });
            }
            await wall.buy();
            await wall.visit();
            expect(copies(wall)).toBe(1);

            // And it counts as had from now on, here and on another device
            const sent = await push(page);
            await useCloud(page, sent);
            await wall.visit();
            expect(copies(wall)).toBe(1);
            here = newDevice();
            await world.open(here, A);
            await wall.visit();
            expect(copies(wall)).toBe(1);
        });

        /** Doc 09: nothing in the save tells this player from one who sold, traded or threw away theirs. */
        it('a save that has the purchase and no piece is not handed one by a visit', async () => {
            const page = await start();
            await wall.buy();
            const stored = here.db.store['pmdStorage'].rows.some(({ itemId }) => itemId === wall.piece);
            await (stored ? page.save.consumeFromStorage(wall.piece, 1) : page.save.removeFromBag(wall.piece, 1));
            expect(copies(wall)).toBe(0);
            await wall.visit();
            await page.grants.drain();
            expect(copies(wall)).toBe(0);
        });
    });

    /** Every order of four events: as many pieces as the save has purchases, and not a ticket more or less. */
    const EVENTS = ['upload', 'use the cloud save', 'buy', 'visit', 'make room'] as const;
    it.each(WALLS)('$name: every order of uploads, restores, purchases and visits', async wall => {
        const orders = (length: number): (typeof EVENTS)[number][][] =>
            length === 0 ? [[]] : orders(length - 1).flatMap(order => EVENTS.map(event => [...order, event]));
        let bought = 0;
        for (const order of orders(3)) {
            here = newDevice();
            world.clouds.clear();
            const page = await start('full');
            await wall.buy();
            const cost = TICKETS - wall.tickets(town());
            for (const event of order) {
                if (event === 'upload') await push(page);
                else if (event === 'use the cloud save') await useCloud(page, world.clouds.get(A)!);
                else if (event === 'buy') await wall.buy();
                else if (event === 'visit') await wall.visit();
                else await makeRoom(here, page, 5);
            }
            await wall.visit();
            const has = wall.owns(town()) ? 1 : 0;
            bought += has;
            expect([copies(wall), wall.tickets(town())], order.join(', ')).toEqual([has, TICKETS - cost * has]);
        }
        expect(bought).toBeGreaterThan(0);
    });

    it('furniture hauled up at the pond, the same: caught again, it comes again', async () => {
        const junk = FISHING_JUNK.find(row => row.kind === 'furniture')!;
        const page = await start();
        const before = world.clouds.get(A)!;
        // The landing's own half, without the lake
        const haul = () => (TestBed.inject(FishingService) as unknown as { resolveJunk(caught: object): Promise<unknown> }).resolveJunk({ kind: 'junk', junk });
        await haul();
        expect(itemsOn(here)[junk.furnitureId!]).toBe(1);
        await useCloud(page, before);
        expect(itemsOn(here)[junk.furnitureId!]).toBeUndefined();
        await haul();
        expect(itemsOn(here)[junk.furnitureId!]).toBe(1);
    });

    /** What is no furniture is kept in the save itself, so it always went and came with it. */
    it('a phrase, a worn piece and a piece of the art packs come again too', async () => {
        usePacks();
        convertFurniture();
        const page = await start();
        const before = world.clouds.get(A)!;
        const buyAll = async () => {
            await TestBed.inject(YardPrizeService).buy('yard-phrase-rematch');
            await TestBed.inject(YardPrizeService).buy('yard-pack-robot');
            await TestBed.inject(DojoPrizeService).buy('dojo-prize-headband');
        };
        const had = async () => {
            const { placed } = await page.save.getHome();
            return {
                phrases: town().quickChatUnlocked ?? [],
                worn: (town().wardrobe as { owned?: string[] } | undefined)?.owned ?? [],
                robots: (placed ?? []).map(each => (each['owned'] as Record<string, number> | undefined)?.['368/R368_Robot_1']).filter(Boolean),
            };
        };
        await buyAll();
        const all = { phrases: ['social.rematch'], worn: ['dojo-headband'], robots: [1] };
        expect(await had()).toEqual(all);
        await useCloud(page, before);
        expect(await had()).toEqual({ phrases: [], worn: [], robots: [] });
        await buyAll();
        expect(await had()).toEqual(all);
    });

    describe.each([true, false])('a Post Vault withdrawal the server has not heard arrived (bag limits %s)', limits => {
        useBagLimits(limits);
        it('comes to the save that does not have it, and once to each', async () => {
            const page = await start();
            const before = world.clouds.get(A)!;
            const parcel = { id: 41, payload: { kind: 'item', itemId: 'max_elixir', qty: 2 } } as Withdrawal;
            await page.save.applyVaultWithdrawal(parcel);
            expect(itemsOn(here)['max_elixir']).toBe(2);
            const after = await push(page);

            await useCloud(page, after);
            expect(await page.save.applyVaultWithdrawal(parcel)).toMatchObject({ applied: false, reason: 'duplicate' });
            expect(itemsOn(here)['max_elixir']).toBe(2);

            await useCloud(page, before);
            expect(itemsOn(here)['max_elixir']).toBeUndefined();
            await page.save.applyVaultWithdrawal(parcel);
            await page.save.applyVaultWithdrawal(parcel);
            expect(itemsOn(here)['max_elixir']).toBe(2);
        });
    });

    /** A reward under `id`, landed here; then the cloud save from before it, and the same reward earned again. */
    async function earnedAgain(id: string): Promise<number> {
        const page = await start();
        const before = world.clouds.get(A)!;
        await page.grants.grant({ id, itemId: 'max_elixir', qty: 1 });
        expect(itemsOn(here)['max_elixir']).toBe(1);
        await useCloud(page, before);
        expect(itemsOn(here)['max_elixir']).toBeUndefined();
        await page.grants.grant({ id, itemId: 'max_elixir', qty: 1 });
        return itemsOn(here)['max_elixir'] ?? 0;
    }

    it('a story quest turned in again pays its item again', async () => {
        expect(await earnedAgain('mission:story-lost-scarf:reward')).toBe(1);
    });

    it.each([
        ['a job\'s item', 'mission:daily-2026-12-15-2:reward'],
        ['a rank prize', 'rank:3:power_band'],
        ['a first clear', 'clear:tiny-woods'],
        ['a boss, its run taken up again', 'boss:tiny-woods:4242'],
        ['a dojo first clear', 'dojo:marowak-first:first-clear'],
        ['a hatched Egg\'s item', eggItemGrantId('mission:egg-1')],
        ['the tutorial\'s materials', tutorialMaterialGrantId('wood')],
        ['a café milestone', milestoneGrantId('first-star', 'lamp')],
        ['the day\'s Dig', 'dig:2026-12-15'],
        ['weeds', 'weeds:patch-1:plant_fiber'],
    ])('%s comes again (%s)', async (_what, id) => {
        expect(await earnedAgain(id)).toBe(1);
    });

    describe('a reward earned again on the older save', () => {
        const ID = 'mission:job-1:reward';
        const MARK = 'spec.job-1.claimed';
        const PIECE = 'max_elixir';
        const have = () => itemsOn(here)[PIECE] ?? 0;
        const give = (page: Page) => page.grants.grant({ id: ID, itemId: PIECE, qty: 1 });
        const marked = async (page: Page) => !!(await page.save.getProfile()).storyFlags[MARK];

        /** The two ways a reward is claimed: the save's own record of it after the item is owed, or before. */
        const CLAIMS = {
            'owed, then recorded (a job, a first clear, the tutorial)': async (page: Page) => {
                if (await marked(page)) return;
                await give(page);
                await page.save.setStoryFlag(MARK);
            },
            'recorded, then owed (the Dig, a harvest, a dojo bout, a café milestone)': async (page: Page) => {
                if (await marked(page)) return;
                await page.save.setStoryFlag(MARK);
                await give(page);
            },
        };
        const STEPS = ['upload', 'use the cloud save', 'earn', 'owed, and the page closes', 'visit', 'make room', 'another device'] as const;
        type Step = (typeof STEPS)[number];
        const orders = (length: number): Step[][] =>
            length === 0 ? [[]] : orders(length - 1).flatMap(order => STEPS.map(step => [...order, step]));

        describe.each(Object.entries(CLAIMS))('%s: one copy in every order of uploads, restores, retries and visits', (way, earn) => {
            // Recorded first, a page that closes before the item is owed asks for nothing again
            const walked = STEPS.filter(step => way.startsWith('owed') || step !== 'owed, and the page closes');
            it.each(walked)('%s, then any two', async first => {
                const walks = orders(2).filter(order => order.every(step => walked.includes(step))).map(order => [first, ...order]);
                for (const order of walks) {
                    here = newDevice();
                    world.clouds.clear();
                    let page = await start('full');
                    await earn(page);
                    for (const step of order) {
                        if (step === 'upload') await push(page);
                        else if (step === 'use the cloud save') await useCloud(page, world.clouds.get(A)!);
                        else if (step === 'earn') await earn(page);
                        else if (step === 'owed, and the page closes') {
                            if (!(await marked(page))) await give(page);
                            page = await world.open(here, A);
                        } else if (step === 'visit') await page.grants.drain();
                        else if (step === 'make room') await makeRoom(here, page, 5);
                        else {
                            await push(page);
                            here = newDevice();
                            page = await world.open(here, A);
                        }
                        expect(have(), order.join(', ')).toBeLessThanOrEqual(1);
                        if (await marked(page)) expect(have(), order.join(', ')).toBe(1);
                    }
                    await earn(page);
                    await page.grants.drain();
                    expect([have(), await marked(page)], `${order.join(', ')}, then earned`).toEqual([1, true]);
                    await push(page);
                    here = newDevice();
                    page = await world.open(here, A);
                    await earn(page);
                    await give(page);
                    expect(have(), `${order.join(', ')}, then on another device`).toBe(1);
                }
            });
        });

        it('the other way round: one the cloud save has had is refused, whoever asks again', async () => {
            const page = await start();
            await give(page);
            const after = await push(page);
            await useCloud(page, after);
            expect(await give(page)).toBe('already-granted');
            expect(have()).toBe(1);
        });

        it('a cloud save another device made, without what was earned here meanwhile', async () => {
            await start();
            const mine = here;
            const there = newDevice();
            here = there;
            const theirs = await push(await world.open(there, A));
            here = mine;
            const page = await world.open(here, A);
            await give(page);
            await useCloud(page, theirs);
            expect(have()).toBe(0);
            expect(await give(page)).not.toBe('already-granted');
            expect(have()).toBe(1);
        });

        it('the tutorial\'s own handout, whole, and once', async () => {
            const page = await start();
            const before = world.clouds.get(A)!;
            const pay = () => TestBed.inject(TutorialRewardService).pay(() => true);
            await pay();
            const paid = itemsOn(here);
            await useCloud(page, before);
            await pay();
            expect(itemsOn(here)).toEqual(paid);
            await pay();
            expect(itemsOn(here)).toEqual(paid);
        });
    });
});
