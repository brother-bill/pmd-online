import { TestBed } from '@angular/core/testing';
import { HomeDeedsService } from './home-deeds.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { StoryStateService } from '../story/story-state.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';

class FakeSave {
    home: Record<string, unknown> = { id: 'main', tier: 0 };
    profile = { id: 'main', money: 500, bankMoney: 0 };
    homeWrites = 0;

    async getHome() {
        return this.home as never;
    }

    async updateHome(patch: Record<string, unknown>) {
        this.homeWrites++;
        this.home = { ...this.home, ...patch, id: 'main' };
        return this.home as never;
    }

    async getProfile() {
        return this.profile as never;
    }

    async buyHomeDeed(tier: number, price: number) {
        if (tier !== ((this.home['tier'] as number | undefined) ?? -1) + 1) return 'stale';
        if (!(await this.spendBankMoney(price))) return 'short';
        await this.updateHome({ tier });
        return 'bought';
    }

    async spendBankMoney(amount: number) {
        if (this.profile.bankMoney < amount) return false;
        this.profile.bankMoney -= amount;
        return true;
    }

    /**
     * What the real one returns when nothing was interrupted. The repair
     * itself is SaveService's and is tested against real documents in
     * `save/deed-purchase.recovery.spec.ts`; what belongs here is that the
     * hub's call reaches it and that a refund reaches the sync flag.
     */
    recoverDeedPurchase = vi.fn<() => Promise<'completed' | 'refunded' | null>>(
        async () => null,
    );
}

function setup(
    configure: (save: FakeSave) => void = () => undefined,
    beats: string[] = [],
) {
    const save = new FakeSave();
    configure(save);
    const markBeat = vi.fn().mockResolvedValue(undefined);
    const held = new Set(beats);
    const hasBeat = vi.fn(async (beat: string) => held.has(beat));
    const markDirty = vi.fn();
    // Every deed now also writes an unlock-audit row (owner 2026-09-21), and
    // `UnlockLedgerStore` injects the real `DatabaseService` unless something
    // says otherwise. In jsdom that never opens, so the store would spend its
    // whole 2s budget per tier waiting for a database that is not coming.
    const db = fakeDatabaseService();
    TestBed.configureTestingModule({
        providers: [
            HomeDeedsService,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty } },
            { provide: StoryStateService, useValue: { markBeat, hasBeat } },
            { provide: DatabaseService, useValue: db.service },
        ],
    });
    return {
        save,
        markBeat,
        hasBeat,
        markDirty,
        unlockRows: db.collections.pmdUnlockLedger.rows,
        deeds: TestBed.inject(HomeDeedsService),
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('HomeDeedsService (doc 22 §1.1)', () => {
    it('offers only the next rung of the ladder as buyable', async () => {
        const { deeds } = setup();
        expect((await deeds.nextTier())?.id).toBe('cabin');
        const offers = await deeds.offers();
        expect(offers.map(o => o.def.id)).toEqual(['cabin', 'house', 'extension', 'yard']);
        expect(offers[0].unlocked).toBe(true);
        expect(offers[1].unlocked).toBe(false);
    });

    it('never puts the free campsite on the counter — it is a gift, not stock', async () => {
        const { deeds } = setup(s => (s.home = { id: 'main' })); // no home at all
        const offers = await deeds.offers();
        expect(offers.map(o => o.def.id)).not.toContain('campsite');
        // And it cannot be bought there either: the beat gate is the only door
        expect(await deeds.buy(0)).toEqual({ ok: false, reason: 'gate-locked' });
    });

    it('runs out of ladder at the yard', async () => {
        const { deeds } = setup(s => (s.home = { id: 'main', tier: 4 }));
        expect(await deeds.nextTier()).toBeUndefined();
        expect(await deeds.offers()).toEqual([]);
        expect(await deeds.buy(5)).toEqual({ ok: false, reason: 'no-next-tier' });
    });

    it('pays out of the VAULT, never carried Poké', async () => {
        const { save, deeds } = setup(s => {
            s.profile.bankMoney = BALANCE.homeLoanTier1;
            s.profile.money = 99999;
        });
        const result = await deeds.buy(1);
        expect(result.ok).toBe(true);
        expect(save.profile.bankMoney).toBe(0);
        // Carried money is untouched — the deed was never at risk in transit
        expect(save.profile.money).toBe(99999);
        expect(save.home['tier']).toBe(1);
    });

    it('refuses, and charges nothing, when the vault is short', async () => {
        const { save, deeds } = setup(s => {
            s.profile.bankMoney = BALANCE.homeLoanTier1 - 1;
            s.profile.money = 99999; // plenty carried — still refused
        });
        expect(await deeds.buy(1)).toEqual({ ok: false, reason: 'not-enough-banked' });
        expect(save.profile.bankMoney).toBe(BALANCE.homeLoanTier1 - 1);
        expect(save.home['tier']).toBe(0);
    });

    it('refuses to skip a rung even with the money for it', async () => {
        const { save, deeds } = setup(s => (s.profile.bankMoney = 999999));
        expect(await deeds.buy(3)).toEqual({ ok: false, reason: 'no-next-tier' });
        expect(save.profile.bankMoney).toBe(999999);
        expect(save.home['tier']).toBe(0);
    });

    it('charges each tier its BALANCE loan, in order', async () => {
        const loans = [
            BALANCE.homeLoanTier1,
            BALANCE.homeLoanTier2,
            BALANCE.homeLoanTier3,
            BALANCE.homeLoanTier4,
        ];
        const { save, deeds } = setup(s => (s.profile.bankMoney = loans.reduce((a, b) => a + b, 0)));
        for (const [index, loan] of loans.entries()) {
            const before = save.profile.bankMoney;
            const result = await deeds.buy(index + 1);
            expect(result.ok, `tier ${index + 1}`).toBe(true);
            expect(before - save.profile.bankMoney).toBe(loan);
        }
        expect(save.home['tier']).toBe(4);
        expect(save.profile.bankMoney).toBe(0);
    });

    it('records the deed as a story beat so standing can move', async () => {
        const { markBeat, deeds } = setup(s => (s.profile.bankMoney = BALANCE.homeLoanTier1));
        await deeds.buy(1);
        expect(markBeat).toHaveBeenCalledWith('home.deed.1');
    });

    it('audits the deed against the tier that was OWNED, not the one bought', async () => {
        // The server's rule is "a deed is one step above what you had", so a
        // snapshot naming the tier being bought would be one step above itself
        // and every honest purchase would read as a skip (owner 2026-09-21).
        const { deeds, unlockRows } = setup(s => (s.profile.bankMoney = BALANCE.homeLoanTier1));

        await deeds.buy(1);

        expect(unlockRows).toHaveLength(1);
        expect(unlockRows[0]).toMatchObject({ kind: 'home-tier', unlockId: '1' });
        expect((unlockRows[0]['snapshot'] as { homeTier?: number }).homeTier).toBe(0);
    });

    it('keeps a paid-for deed even if the story record throws', async () => {
        // Through `setup()`, not a hand-rolled TestBed: one without the fake
        // DatabaseService spent the ledger's 2s budget twice (snapshot, then
        // record) on a jsdom database that never opens — 4.0s of a 5s limit.
        const { save, markBeat, deeds } = setup(s => (s.profile.bankMoney = BALANCE.homeLoanTier1));
        markBeat.mockRejectedValue(new Error('nope'));
        const result = await deeds.buy(1);
        expect(result.ok).toBe(true);
        expect(save.home['tier']).toBe(1);
        expect(markBeat).toHaveBeenCalledWith('home.deed.1');
    });

    // The campsite's gate is `beat square.plot`; it used to be evaluated
    // against a hardwired `hasBeat: () => false`, so it could never open
    // however far the player got (audit §F11).
    it('keeps a beat-anchored tier shut while the beat is unset', async () => {
        const { deeds } = setup(s => (s.home = { id: 'main' }));
        expect(await deeds.buy(0)).toEqual({ ok: false, reason: 'gate-locked' });
    });

    it('opens a beat-anchored tier off the REAL beat (audit §F11)', async () => {
        const { deeds, hasBeat } = setup(s => (s.home = { id: 'main' }), ['square.plot']);
        expect((await deeds.buy(0)).ok).toBe(true);
        expect(hasBeat).toHaveBeenCalledWith('square.plot');
    });

    describe('healGrantedPlot (audit §F1 lazy backfill, doc 21 §3.5)', () => {
        it('heals a save the registry damaged: plot beat, no tier', async () => {
            // What the old auto-mark left behind: `square.plot` set without
            // Persian's grant ever running, so no home tier was ever stamped.
            const { save, deeds, markDirty } = setup(
                s => (s.home = { id: 'main' }),
                ['square.plot'],
            );
            expect(await deeds.ownedTier()).toBe(-1);

            expect(await deeds.healGrantedPlot()).toBe(true);

            expect(save.home['tier']).toBe(0);
            expect(save.home['visibility']).toBe('private');
            expect(markDirty).toHaveBeenCalled();
            // And the ladder is live again — the cabin is buyable
            expect((await deeds.nextTier())?.id).toBe('cabin');
            expect((await deeds.offers())[0].unlocked).toBe(true);
        });

        it('is idempotent — a second hub entry writes nothing', async () => {
            const { save, deeds } = setup(s => (s.home = { id: 'main' }), ['square.plot']);
            expect(await deeds.healGrantedPlot()).toBe(true);
            const writesAfterHeal = save.homeWrites;

            expect(await deeds.healGrantedPlot()).toBe(false);
            expect(await deeds.healGrantedPlot()).toBe(false);
            expect(save.homeWrites).toBe(writesAfterHeal);
            expect(save.home['tier']).toBe(0);
        });

        it('leaves an untouched save alone — no plot beat, no home', async () => {
            // The ordinary pre-grant player: nothing to heal, and healing
            // would hand them a campsite Persian has not offered yet.
            const { save, deeds } = setup(s => (s.home = { id: 'main' }));
            expect(await deeds.healGrantedPlot()).toBe(false);
            expect(save.homeWrites).toBe(0);
            expect(save.home).toEqual({ id: 'main' });
            expect(await deeds.ownedTier()).toBe(-1);
        });

        it('never rewrites a tier the player already owns', async () => {
            const { save, deeds } = setup(
                s => (s.home = { id: 'main', tier: 2, visibility: 'public' }),
                ['square.plot'],
            );
            expect(await deeds.healGrantedPlot()).toBe(false);
            expect(save.homeWrites).toBe(0);
            expect(save.home['tier']).toBe(2);
            expect(save.home['visibility']).toBe('public');
        });
    });

    describe('recoverInterruptedPurchase (doc 22 §1.1)', () => {
        it('marks the save dirty when a lost loan comes back', async () => {
            // A refund moves banked Poké, and banked Poké is synced state —
            // a cloud save written before the flag would carry the loss.
            const { save, deeds, markDirty } = setup();
            save.recoverDeedPurchase.mockResolvedValue('refunded');
            expect(await deeds.recoverInterruptedPurchase()).toBe('refunded');
            expect(markDirty).toHaveBeenCalled();
        });

        it('stays silent on a save with nothing in flight', async () => {
            const { save, deeds, markDirty } = setup();
            expect(await deeds.recoverInterruptedPurchase()).toBeNull();
            expect(save.recoverDeedPurchase).toHaveBeenCalled();
            expect(markDirty).not.toHaveBeenCalled();
        });

        it('does not re-sync a purchase that merely lost its receipt', async () => {
            // `completed` moved no money: the deed and the debit both landed.
            const { save, deeds, markDirty } = setup();
            save.recoverDeedPurchase.mockResolvedValue('completed');
            expect(await deeds.recoverInterruptedPurchase()).toBe('completed');
            expect(markDirty).not.toHaveBeenCalled();
        });
    });

    it('names a keyed line for every tier', async () => {
        const { deeds } = setup();
        for (let tier = 1; tier <= 4; tier++) {
            expect(deeds.purchaseLineKey(tier)).toBe(`story.home.persian.tier${tier}.buy`);
            expect(deeds.standingLineKey(tier)).toBe(`story.home.persian.tier${tier}.hint`);
        }
    });
});

describe('tutorial plot grant', () => {
    it('gives a new save the campsite and opens the existing square.plot gate', async () => {
        const { deeds, save, markBeat, markDirty } = setup(s => (s.home = { id: 'main' }));
        await deeds.grantTutorialPlot();
        expect(save.home).toMatchObject({ tier: 0, visibility: 'private' });
        expect(markBeat).toHaveBeenCalledWith('square.plot');
        expect(markDirty).toHaveBeenCalled();
        await deeds.grantTutorialPlot();
        expect(save.homeWrites).toBe(1);
    });

    it('preserves an old save that has bought a house', async () => {
        const { deeds, save, markBeat } = setup(s => (s.home = { id: 'main', tier: 2, visibility: 'public' }));
        await deeds.grantTutorialPlot();
        expect(save.home).toMatchObject({ tier: 2, visibility: 'public' });
        expect(save.homeWrites).toBe(0);
        expect(markBeat).toHaveBeenCalledWith('square.plot');
    });
});
