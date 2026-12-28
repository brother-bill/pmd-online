import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdPendingGrant, PmdTownRecords } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PackHomeService } from '../../home/services/pack-home.service';
import { YardPrizeService } from './yard-prize.service';
import { emptyYardRecords } from '../../../shared/lib/minigames/yard-tickets';
import type { YardRecords } from '../../../shared/lib/minigames/yard-tickets';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { getYardPrize, yardPrizeGrantId, yardPrizesOffered } from '../config/yard-prizes';
import { FakeServerClock } from '../../../../testing/fake-server-clock';

/**
 * The prize wall end to end, over the real save layer: `SaveService`'s
 * serialised town-records mutation for the payment, the real
 * `ItemGrantService` for a piece of furniture, the real `TownRecordsService` unlock list
 * for a phrase. Only the chat is a stand-in — its unlock set is the one
 * thing read here, and the real service boots the whole party layer.
 */

/** Noon in New York, game day 2026-09-28. */
const NOW = '2026-09-28T16:00:00Z';
const CHESS = 'yard-table-chess';
const GOOD_GAME = 'yard-phrase-good-game';
const PLAQUE = 'yard-piece-bidoof-plaque';

function setup(yard: Partial<YardRecords> = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        townRecords: [
            {
                id: 'main',
                pendingRegistrations: [],
                pendingReleases: [],
                pendingRunReports: [],
                pendingPrizes: [],
                collectedIds: [],
                updatedAt: '',
                yard: { ...emptyYardRecords(), ...yard },
            },
        ],
    });
    const unlocked = signal<ReadonlySet<string>>(new Set(['social.hello']));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { open: () => { throw new Error('no panel'); } } },
            { provide: ChatService, useValue: { unlockedPhraseIds: unlocked } },
            new FakeServerClock(NOW).provider(),
        ],
    });
    const c = fake.collections;
    return {
        wall: TestBed.inject(YardPrizeService),
        unlocked,
        town: () => c.pmdTownRecords.rows[0] as unknown as PmdTownRecords,
        bag: () => c.pmdBag.rows as { itemId: string; qty: number }[],
        storage: () =>
            (c.pmdStorage.rows as { itemId: string; qty: number }[]).map(({ itemId, qty }) => ({ itemId, qty })),
        grants: () => c.pmdPendingGrants.rows as unknown as PmdPendingGrant[],
    };
}

describe('YardPrizeService — buying (doc 26 §5)', () => {
    it('a table: spends the tickets and hands the piece over to home storage', async () => {
        const h = setup({ tickets: 35 });

        const bought = await h.wall.buy(CHESS);

        // Furniture goes to storage first, bag room or not (doc 53 §1.5).
        expect(bought).toMatchObject({ ok: true, delivery: 'storage' });
        expect(h.town().yard).toMatchObject({ tickets: 5, prizes: [CHESS] });
        expect(h.bag()).toEqual([]);
        expect(h.storage()).toEqual([{ itemId: 'chess_table', qty: 1 }]);
        expect(h.grants()).toEqual([
            expect.objectContaining({ id: yardPrizeGrantId(CHESS), status: 'settled', source: 'yard' }),
        ]);
    });

    it('a phrase: spends the tickets, stores the unlock, and puts it on the menu now', async () => {
        const h = setup({ tickets: 6 });

        const bought = await h.wall.buy(GOOD_GAME);

        expect(bought).toMatchObject({ ok: true, delivery: 'unlocked' });
        expect(h.town().yard).toMatchObject({ tickets: 0, prizes: [GOOD_GAME] });
        expect(h.town().quickChatUnlocked).toEqual(['social.good-game']);
        expect(h.unlocked().has('social.good-game')).toBe(true);
        expect(h.unlocked().has('social.hello')).toBe(true);
        expect(h.bag()).toEqual([]);
    });

    it('a piece that is not a table: handed over the same way, to home storage', async () => {
        const h = setup({ tickets: 12 });

        const bought = await h.wall.buy(PLAQUE);

        expect(bought).toMatchObject({ ok: true, delivery: 'storage' });
        expect(h.town().yard).toMatchObject({ tickets: 0, prizes: [PLAQUE] });
        expect(h.storage()).toEqual([{ itemId: 'bidoof_plaque', qty: 1 }]);
        expect(h.grants()).toEqual([
            expect.objectContaining({ id: yardPrizeGrantId(PLAQUE), status: 'settled', source: 'yard' }),
        ]);
    });

    it('refuses when the tickets are short, says by how many, and writes nothing', async () => {
        const h = setup({ tickets: 25 });
        const before = h.town().updatedAt;

        const refused = await h.wall.buy(CHESS);

        expect(refused).toMatchObject({ ok: false, reason: 'short', short: 5 });
        expect(h.town().yard).toMatchObject({ tickets: 25, prizes: [] });
        expect(h.town().updatedAt).toBe(before);
        expect(h.bag()).toEqual([]);
        expect(h.grants()).toEqual([]);
    });

    it('refuses a second buy of a one-time prize, and charges nothing for it', async () => {
        const h = setup({ tickets: 20 });
        await h.wall.buy(GOOD_GAME);

        const again = await h.wall.buy(GOOD_GAME);

        expect(again).toMatchObject({ ok: false, reason: 'owned' });
        expect(h.town().yard).toMatchObject({ tickets: 14, prizes: [GOOD_GAME] });
    });

    it('two presses racing each other buy the prize once', async () => {
        const h = setup({ tickets: 70 });

        const [first, second] = await Promise.all([h.wall.buy(CHESS), h.wall.buy(CHESS)]);

        expect([first.ok, second.ok].sort()).toEqual([false, true]);
        expect(h.town().yard).toMatchObject({ tickets: 40, prizes: [CHESS] });
        expect(h.storage()).toEqual([{ itemId: 'chess_table', qty: 1 }]);
    });

    it('a refusal still persists a healed day stamp (#1453), and nothing else', async () => {
        // A device-local stamp from Tokyo: already the 29th there, still the
        // 28th's game day in New York. The refusal writes no spend, but the
        // heal is written, or tomorrow would read this stamp as "today".
        const h = setup({ tickets: 25, day: '2026-09-29', earnedToday: 12 });

        const refused = await h.wall.buy(CHESS);

        expect(refused).toMatchObject({ ok: false, reason: 'short', short: 5 });
        expect(h.town().yard).toMatchObject({ tickets: 25, prizes: [], day: '2026-09-28', earnedToday: 12 });
    });

    it('refuses an id the wall does not carry', async () => {
        const h = setup({ tickets: 99 });
        await expect(h.wall.buy('yard-nothing')).resolves.toMatchObject({
            ok: false,
            reason: 'unknown',
        });
        expect(h.town().yard?.tickets).toBe(99);
    });
});

describe('YardPrizeService — reconcile', () => {
    it('delivers what was paid for but never handed over, once', async () => {
        // A tab that died between the payment and the delivery.
        const h = setup({ tickets: 0, prizes: [CHESS, GOOD_GAME] });

        const ledger = await h.wall.reconcile();
        await h.wall.reconcile();

        expect(ledger.prizes).toEqual([CHESS, GOOD_GAME]);
        expect(h.storage()).toEqual([{ itemId: 'chess_table', qty: 1 }]);
        expect(h.town().quickChatUnlocked).toEqual(['social.good-game']);
        expect(getYardPrize(CHESS)?.furnitureId).toBe('chess_table');
    });
});

describe('YardPrizeService — once the old furniture is converted', () => {
    beforeEach(() => {
        usePacks();
        convertFurniture();
    });
    afterEach(() => {
        usePacks(false);
        convertFurniture(false);
    });

    it('offers no piece that would only be paid back, and takes no tickets for one', async () => {
        const offered = yardPrizesOffered().map(({ id }) => id);
        expect(offered).not.toContain(CHESS);
        expect(offered).not.toContain(PLAQUE);
        expect(offered).toContain('yard-piece-lantern-stone');
        const h = setup({ tickets: 35 });
        expect(await h.wall.buy(CHESS)).toMatchObject({ ok: false, reason: 'unknown' });
        expect(h.town().yard?.tickets).toBe(35);
    });

    it('takes a prize of the packs home, once', async () => {
        const h = setup({ tickets: 35 });
        expect(await h.wall.buy('yard-pack-dance-machine')).toMatchObject({ ok: true, delivery: 'home' });
        expect(h.town().yard).toMatchObject({ tickets: 5, prizes: ['yard-pack-dance-machine'] });
        await h.wall.reconcile();
        expect(await h.wall.buy('yard-pack-dance-machine')).toMatchObject({ ok: false, reason: 'owned' });
        expect((await TestBed.inject(PackHomeService).load()).owned).toEqual({ '410/R410_Arcade_Dance_Game_1': 1 });
        expect(h.storage()).toEqual([]);
    });

    it('hands over one that was paid for by a tab that died', async () => {
        const h = setup({ prizes: ['yard-pack-robot'] });
        await h.wall.reconcile();
        expect((await TestBed.inject(PackHomeService).load()).owned).toEqual({ '368/R368_Robot_1': 1 });
    });

    it('takes an old piece home as what it became, with nothing left to tell', async () => {
        const h = setup({ tickets: 15 });
        expect(await h.wall.buy('yard-piece-fish-mount')).toMatchObject({ ok: true, delivery: 'home' });
        const home = await TestBed.inject(PackHomeService).load();
        expect(home.owned).toEqual({ '6/R6_Painting_11': 1 });
        expect(home.converted.done).toEqual({ fish_mount: 1 });
        expect(home.converted.due).toEqual([]);
    });

    it('still hands over one that was paid for before, for the conversion to pay back', async () => {
        const h = setup({ prizes: [CHESS] });
        await h.wall.reconcile();
        expect(h.storage()).toEqual([{ itemId: 'chess_table', qty: 1 }]);
    });
});
