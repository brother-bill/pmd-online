import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CasinoService } from './casino.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import { blackjackRound } from '../../../shared/lib/minigames/casino';
import { resetGameplayRng, setGameplayRng } from '../../../shared/lib/dungeon/rng';

function setup(seed: Partial<PmdProfile> = {}) {
    TestBed.resetTestingModule();
    const profile = new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
        {
            id: 'main',
            teamName: 'Casino tests',
            money: 1000,
            bankMoney: 5000,
            rankPoints: 0,
            storyFlags: {},
            updatedAt: '',
            ...seed,
        },
    ]);
    const markDirty = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => ({ pmdProfile: profile }) },
            },
            { provide: SyncService, useValue: { markDirty } },
        ],
    });
    setGameplayRng(() => 0.999); // unshuffled deck: A,2,3,4,5,...
    return {
        casino: TestBed.inject(CasinoService),
        save: TestBed.inject(SaveService),
        profile,
        markDirty,
        stored: () => profile.rows[0] as PmdProfile,
    };
}

afterEach(() => {
    resetGameplayRng();
    vi.restoreAllMocks();
});

describe('casino money and receipt commit together', () => {
    it('uses exactly one seeded draw and saves that side before returning to the animation', async () => {
        const { casino, stored } = setup();
        const draw = vi.fn(() => 0.2);
        setGameplayRng(draw);
        const result = await casino.start('coin', 100, 0, 'heads');
        expect(draw).toHaveBeenCalledTimes(1);
        expect(result).toMatchObject({ money: 1100, round: { side: 'heads', outcome: 'win' } });
        expect(JSON.parse(stored().settings!['casino.round.v1'] as string)).toEqual(result.round);
        expect(await casino.snapshot()).toEqual({ money: 1100, round: result.round });
        expect(draw).toHaveBeenCalledTimes(1);
    });
    it('debits carried money and resumes the identical hand after reload', async () => {
        const first = setup({ settings: { musicVolume: 0.5 } });
        const result = await first.casino.start('blackjack', 100, 0);
        expect(result).toMatchObject({
            ok: true,
            money: 900,
            round: { player: [1, 3], dealer: [2, 4] },
        });
        expect(first.stored().bankMoney).toBe(5000);
        expect(first.stored().settings?.['musicVolume']).toBe(0.5);
        const reopened = setup(first.stored());
        expect(await reopened.casino.snapshot()).toEqual({ money: 900, round: result.round });
        expect((await reopened.casino.start('coin', 100, 1)).ok).toBe(false);
    });

    it('accepts only one of two simultaneous deals with the same receipt', async () => {
        const { casino, stored } = setup();
        const results = await Promise.all([
            casino.start('blackjack', 100, 0),
            casino.start('blackjack', 100, 0),
        ]);
        expect(results.filter(result => result.ok)).toHaveLength(1);
        expect(stored().money).toBe(900);
    });

    it('replayed coin bets cannot credit twice, including after reload', async () => {
        const first = setup();
        const results = await Promise.all([
            first.casino.start('coin', 100, 0, 'tails'),
            first.casino.start('coin', 100, 0, 'tails'),
        ]);
        expect(results.filter(result => result.ok)).toHaveLength(1);
        expect(first.stored().money).toBe(1100);
        const reopened = setup(first.stored());
        expect((await reopened.casino.start('coin', 100, 0, 'tails')).ok).toBe(false);
        expect(reopened.stored().money).toBe(1100);
    });

    it('a deposit racing a wager cannot spend the same money twice', async () => {
        const { casino, save, stored } = setup({ money: 100 });
        const [deposited, bet] = await Promise.all([
            save.depositMoney(100),
            casino.start('blackjack', 100, 0),
        ]);
        expect(deposited).toBe(true);
        expect(bet.ok).toBe(false);
        expect(stored()).toMatchObject({ money: 0, bankMoney: 5100 });
    });

    it('a shop purchase after a wager sees the debit', async () => {
        const { casino, save, stored } = setup({ money: 100 });
        const [bet, bought] = await Promise.all([
            casino.start('blackjack', 100, 0),
            save.spendMoney(100),
        ]);
        expect(bet.ok).toBe(true);
        expect(bought).toBe(false);
        expect(stored()).toMatchObject({ money: 0, bankMoney: 5000 });
    });

    it('does not borrow from the bank or accept invalid stakes', async () => {
        const { casino, stored, markDirty } = setup({ money: 0 });
        for (const bet of [100, -10, 10.5, NaN, Infinity, 100000]) {
            expect((await casino.start('coin', bet, 0)).ok).toBe(false);
        }
        expect(stored()).toMatchObject({ money: 0, bankMoney: 5000 });
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('a repeated hit draws once and a repeated settlement pays once', async () => {
        const { casino, stored } = setup();
        await casino.start('blackjack', 100, 0);
        const hits = await Promise.all([casino.act(1, 0, 'hit'), casino.act(1, 0, 'hit')]);
        expect(hits.filter(result => result.ok)).toHaveLength(1);
        expect((await casino.snapshot()).round?.player).toEqual([1, 3, 5]);
        const stands = await Promise.all([casino.act(1, 1, 'stand'), casino.act(1, 1, 'stand')]);
        expect(stands.filter(result => result.ok)).toHaveLength(1);
        expect(stands[0].round).toMatchObject({ outcome: 'push', payout: 100 });
        expect(stored().money).toBe(1000);
    });

    it('a failed deal writes neither debit nor receipt, and the save queue recovers', async () => {
        const { casino, profile, stored } = setup();
        vi.spyOn(profile, 'upsert').mockRejectedValueOnce(new Error('disk full'));
        await expect(casino.start('blackjack', 100, 0)).rejects.toThrow('disk full');
        expect(stored().money).toBe(1000);
        expect((await casino.snapshot()).round).toBeNull();
        expect((await casino.start('blackjack', 100, 0)).ok).toBe(true);
    });

    it('a failed settlement keeps the paid hand and retries without a second debit', async () => {
        const { casino, profile, stored } = setup();
        await casino.start('blackjack', 100, 0);
        await casino.act(1, 0, 'hit');
        vi.spyOn(profile, 'upsert').mockRejectedValueOnce(new Error('disk full'));
        await expect(casino.act(1, 1, 'stand')).rejects.toThrow('disk full');
        expect(stored().money).toBe(900);
        expect((await casino.snapshot()).round?.outcome).toBeUndefined();
        expect((await casino.act(1, 1, 'stand')).ok).toBe(true);
        expect(stored().money).toBe(1000);
    });

    it('refuses a corrupt persisted receipt instead of clearing it and refunding', async () => {
        const { casino, stored } = setup({ settings: { 'casino.round.v1': 'null' } });
        await expect(casino.snapshot()).rejects.toThrow('Invalid casino receipt');
        await expect(casino.start('coin', 100, 0)).rejects.toThrow('Invalid casino receipt');
        expect(stored().money).toBe(1000);
    });

    it('an error reported after the write cannot replay the payout', async () => {
        const { casino, profile, stored } = setup();
        const upsert = profile.upsert.bind(profile);
        vi.spyOn(profile, 'upsert').mockImplementationOnce(async row => {
            await upsert(row);
            throw new Error('lost acknowledgement');
        });
        await expect(casino.start('coin', 100, 0, 'tails')).rejects.toThrow('lost acknowledgement');
        expect((await casino.start('coin', 100, 0, 'tails')).ok).toBe(false);
        expect(stored().money).toBe(1100);
    });
});

/** A complete, rank-valid single-deck receipt with a controlled deal prefix. */
function receipt(prefix: number[], bet = 100): Record<string, string> {
    const deck = Array.from({ length: 52 }, (_, i) => (i % 13) + 1);
    for (const rank of prefix) deck.splice(deck.indexOf(rank), 1);
    return { 'casino.round.v1': JSON.stringify(blackjackRound(1, bet, [...prefix, ...deck])) };
}

describe('additional wagers use the same money transaction', () => {
    it('serializes duplicate splits, persists both hands, and resumes without a second debit', async () => {
        const first = setup({ money: 900, settings: receipt([8, 10, 8, 8, 10, 3, 10]) });
        const results = await Promise.all([
            first.casino.act(1, 0, 'split'),
            first.casino.act(1, 0, 'split'),
        ]);
        expect(results.filter(result => result.ok)).toHaveLength(1);
        expect(first.stored().money).toBe(800);
        const saved = await first.casino.snapshot();
        const reopened = setup(first.stored());
        expect(await reopened.casino.snapshot()).toEqual(saved);
        expect((await reopened.casino.act(1, 0, 'split')).ok).toBe(false);
        await reopened.casino.act(1, 1, 'stand');
        const settled = await reopened.casino.act(1, 2, 'double');
        expect(settled).toMatchObject({ ok: true, money: 1200, round: { payout: 500 } });
        expect((await reopened.casino.act(1, 2, 'double')).ok).toBe(false);
        expect(reopened.stored()).toMatchObject({ money: 1200, bankMoney: 5000 });
    });

    it('refuses double/split without carried funds and after an ineligible hit', async () => {
        const { casino, stored, markDirty } = setup({
            money: 99,
            settings: receipt([8, 10, 8, 8, 2]),
        });
        const before = JSON.stringify(stored());
        expect((await casino.act(1, 0, 'double')).ok).toBe(false);
        expect((await casino.act(1, 0, 'split')).ok).toBe(false);
        expect(JSON.stringify(stored())).toBe(before);
        expect(markDirty).not.toHaveBeenCalled();
        await casino.act(1, 0, 'hit');
        expect((await casino.act(1, 1, 'double')).ok).toBe(false);
    });

    it('a deposit racing a double cannot spend the added stake twice', async () => {
        const { casino, save, stored } = setup({
            money: 100,
            settings: receipt([5, 10, 6, 8, 10]),
        });
        const [deposit, doubled] = await Promise.all([
            save.depositMoney(100),
            casino.act(1, 0, 'double'),
        ]);
        expect(deposit).toBe(true);
        expect(doubled.ok).toBe(false);
        expect(stored()).toMatchObject({ money: 0, bankMoney: 5100 });
    });

    it('a failed split saves neither the extra debit nor partial hands', async () => {
        const { casino, profile, stored } = setup({
            money: 900,
            settings: receipt([8, 10, 8, 8, 10]),
        });
        vi.spyOn(profile, 'upsert').mockRejectedValueOnce(new Error('disk full'));
        await expect(casino.act(1, 0, 'split')).rejects.toThrow('disk full');
        expect(stored().money).toBe(900);
        expect((await casino.snapshot()).round?.hands).toBeUndefined();
        expect((await casino.act(1, 0, 'split')).ok).toBe(true);
        expect(stored().money).toBe(800);
    });

    it('allows doubling the maximum opening bet and refuses unsafe balances/credits', async () => {
        const { casino } = setup({ money: 1000, settings: receipt([5, 10, 6, 8, 10], 1000) });
        expect(await casino.act(1, 0, 'double')).toMatchObject({ ok: true, money: 4000 });
        expect((await casino.snapshot()).round?.hands?.[0].bet).toBe(2000);
        for (const money of [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, 100.5]) {
            const test = setup({ money, settings: receipt([5, 10, 6, 8, 10]) });
            expect((await test.casino.act(1, 0, 'double')).ok).toBe(false);
            expect(test.stored().money).toBe(money);
        }
    });
});
