import { TestBed } from '@angular/core/testing';
import { afterEach, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { splitCarriedSpend } from './carried-money';
import { CARRIED_WALLET, type CarriedWallet } from './carried-wallet';
import { SaveCarriedWallet } from './carried-wallet.provider';
import { DungeonTurnStore } from './turn-system/dungeon-turn.store';

/**
 * Owner 2026-12-06 (split from #5850): Poké carried into a dungeon can be
 * spent there, run money first and then the wallet. The split is one pure
 * function; the store applies it and hands the wallet's share back to the
 * save through the CARRIED_WALLET seam.
 */
describe('splitCarriedSpend', () => {
    it('takes run money first', () => {
        expect(splitCarriedSpend(100, 500, 60)).toEqual({ fromRun: 60, fromWallet: 0 });
        expect(splitCarriedSpend(100, 500, 160)).toEqual({ fromRun: 100, fromWallet: 60 });
    });

    it('draws on the wallet alone when no run money was picked up', () => {
        expect(splitCarriedSpend(0, 3000, 120)).toEqual({ fromRun: 0, fromWallet: 120 });
    });

    it('refuses when the two together fall short, and an exact total is enough', () => {
        expect(splitCarriedSpend(60, 59, 120)).toBeNull();
        expect(splitCarriedSpend(60, 60, 120)).toEqual({ fromRun: 60, fromWallet: 60 });
    });

    it('never treats a negative purse as credit', () => {
        expect(splitCarriedSpend(-50, 100, 100)).toEqual({ fromRun: 0, fromWallet: 100 });
        expect(splitCarriedSpend(-50, 100, 101)).toBeNull();
    });
});

describe('DungeonTurnStore — the wallet brought in', () => {
    function makeStore() {
        const store = TestBed.configureTestingModule({}).inject(DungeonTurnStore);
        store.startDungeon('Tiny Woods');
        return store;
    }

    it('with no wallet provided (the seam\'s default) it counts nothing and spends nothing', async () => {
        const store = makeStore();
        await Promise.resolve();
        store.earnRunMoney(50);
        expect(store.carriedMoney()).toBe(50);
        expect(store.spendCarriedMoney(60)).toBe(false);
        expect(store.runMoney()).toBe(50);
    });

    it('a bound wallet is carried, spent after run money, and its share written back', () => {
        const store = makeStore();
        const debits: number[] = [];
        store.bindWallet(3000, amount => debits.push(amount));
        store.earnRunMoney(50);
        expect(store.carriedMoney()).toBe(3050);

        expect(store.spendCarriedMoney(120)).toBe(true);
        expect(store.runMoney()).toBe(0);
        expect(store.walletMoney()).toBe(2930);
        expect(debits).toEqual([70]);

        expect(store.spendCarriedMoney(30)).toBe(true);
        expect(debits).toEqual([70, 30]);
    });

    it('short across both changes nothing and writes nothing', () => {
        const store = makeStore();
        const debits: number[] = [];
        store.bindWallet(10, amount => debits.push(amount));
        store.earnRunMoney(5);
        expect(store.spendCarriedMoney(16)).toBe(false);
        expect(store.carriedMoney()).toBe(15);
        expect(debits).toEqual([]);
    });

    it('a new run forgets the last run’s wallet until it is read again', () => {
        const store = makeStore();
        store.bindWallet(3000, () => undefined);
        store.startDungeon('Tiny Woods');
        expect(store.walletMoney()).toBe(0);
    });
});

describe('DungeonTurnStore — reading the wallet when a run starts', () => {
    function withWallet(money: number) {
        const wallet: CarriedWallet & { debits: number[] } = {
            debits: [],
            read: vi.fn(async () => money),
            debit(amount: number) {
                this.debits.push(amount);
            },
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: CARRIED_WALLET, useValue: wallet },
            ],
        });
        return { store: TestBed.inject(DungeonTurnStore), wallet };
    }

    it('a run that starts reads the wallet, and a purchase from it reaches the save', async () => {
        const { store, wallet } = withWallet(3000);
        store.startDungeon('Tiny Woods');
        await store.refreshWallet();
        expect(store.carriedMoney()).toBe(3000);
        expect(store.spendCarriedMoney(120)).toBe(true);
        expect(wallet.debits).toEqual([120]);
        expect(store.walletMoney()).toBe(2880);
    });

    it('a read that answers after the run has closed binds nothing', async () => {
        const { store } = withWallet(3000);
        store.startDungeon('Tiny Woods');
        store.endDungeon();
        await Promise.resolve();
        await Promise.resolve();
        expect(store.walletMoney()).toBe(0);
    });
});

/**
 * Discord #bugs, 2026-12-08: a Kecleon shop counted only the Poké found in
 * the dungeon while the ground menu's purse showed the wallet too. Each shop
 * reads the wallet again as it opens (`rereadWallet`).
 */
describe('DungeonTurnStore — reading the wallet again as a shop opens', () => {
    function withReads(...answers: (() => Promise<number>)[]) {
        const wallet: CarriedWallet & { debits: number[] } = {
            debits: [],
            read: vi.fn(() => (answers.shift() ?? (async () => 0))()),
            debit(amount: number) {
                this.debits.push(amount);
            },
        };
        TestBed.configureTestingModule({ providers: [{ provide: CARRIED_WALLET, useValue: wallet }] });
        return { store: TestBed.inject(DungeonTurnStore), wallet };
    }

    /** `startDungeon` sends the run's first read; let it answer. */
    async function settled() {
        for (let i = 0; i < 5; i++) await Promise.resolve();
    }

    afterEach(() => {
        vi.useRealTimers();
    });

    it('money paid into the wallet mid-run counts at the next shop', async () => {
        const { store, wallet } = withReads(async () => 200, async () => 1200);
        store.startDungeon('Temporal Tower');
        await settled();
        expect(store.carriedMoney()).toBe(200);

        await store.rereadWallet();
        expect(store.carriedMoney()).toBe(1200);
        expect(store.spendCarriedMoney(1000)).toBe(true);
        expect(wallet.debits).toEqual([1000]);
    });

    it('a first read that failed binds nothing, and the shop’s read binds the wallet', async () => {
        const { store, wallet } = withReads(() => Promise.reject(new Error('closed')), async () => 3000);
        store.startDungeon('Temporal Tower');
        await settled();
        expect(store.spendCarriedMoney(120)).toBe(false);

        await store.rereadWallet();
        expect(store.spendCarriedMoney(120)).toBe(true);
        expect(wallet.debits).toEqual([120]);
    });

    it('a read the save never answers keeps the bound figure and lets the shop open', async () => {
        const { store } = withReads(async () => 500, () => new Promise<number>(() => undefined));
        store.startDungeon('Temporal Tower');
        await settled();

        vi.useFakeTimers();
        const reread = store.rereadWallet();
        await vi.advanceTimersByTimeAsync(BALANCE.shopWalletReadMs);
        await reread;
        expect(store.carriedMoney()).toBe(500);
    });

    it('a purchase while the read is out is not undone by the read', async () => {
        let answer!: (money: number) => void;
        const { store } = withReads(async () => 500, () => new Promise<number>(resolve => (answer = resolve)));
        store.startDungeon('Temporal Tower');
        await settled();

        const reread = store.rereadWallet();
        expect(store.spendCarriedMoney(100)).toBe(true);
        answer(500);
        await reread;
        expect(store.walletMoney()).toBe(400);
    });
});

describe('SaveCarriedWallet — the save behind the seam', () => {
    function harness(money: number, spendOk = true, dojo = false) {
        let balance = money;
        const save = {
            findProfile: vi.fn(async () => ({ money: balance }) as never),
            spendMoney: vi.fn(async (amount: number) => {
                if (!spendOk) return false;
                balance -= amount;
                return true;
            }),
        };
        const reports = {
            reportRejection: vi.fn(() => () => undefined),
            captureDegradation: vi.fn(),
        };
        return { wallet: new SaveCarriedWallet(save, reports, () => dojo), save, reports, balance: () => balance };
    }

    it('debits go to the save one after another', async () => {
        const { wallet, save, balance } = harness(1000);
        wallet.debit(100);
        wallet.debit(50);
        expect(await wallet.read()).toBe(850);
        expect(save.spendMoney.mock.calls).toEqual([[100], [50]]);
        expect(balance()).toBe(850);
    });

    it('a read queued behind a debit never shows the money that debit took', async () => {
        const { wallet } = harness(1000);
        const first = wallet.read();
        wallet.debit(300);
        expect(await first).toBe(700);
        expect(await wallet.read()).toBe(700);
    });

    it('a dojo bout is not an expedition: its wallet reads 0 and the save is not asked', async () => {
        const { wallet, save } = harness(3000, true, true);
        expect(await wallet.read()).toBe(0);
        expect(save.findProfile).not.toHaveBeenCalled();
    });

    it('a debit the save refuses is reported, never thrown', async () => {
        const { wallet, reports } = harness(10, false);
        wallet.debit(100);
        await wallet.read();
        expect(reports.captureDegradation).toHaveBeenCalledWith(
            'dungeon/wallet-debit-short',
            expect.any(String),
            { amount: '100' },
        );
    });
});
