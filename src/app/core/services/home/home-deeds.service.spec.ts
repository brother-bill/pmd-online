import { TestBed } from '@angular/core/testing';
import { HomeDeedsService } from './home-deeds.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { StoryStateService } from '../story/story-state.service';
import { BALANCE } from '../../../shared/config/balance.config';

class FakeSave {
    home: Record<string, unknown> = { id: 'main', tier: 0 };
    profile = { id: 'main', money: 500, bankMoney: 0 };

    async getHome() {
        return this.home as never;
    }

    async updateHome(patch: Record<string, unknown>) {
        this.home = { ...this.home, ...patch, id: 'main' };
        return this.home as never;
    }

    async getProfile() {
        return this.profile as never;
    }

    async spendBankMoney(amount: number) {
        if (this.profile.bankMoney < amount) return false;
        this.profile.bankMoney -= amount;
        return true;
    }
}

function setup(configure: (save: FakeSave) => void = () => undefined) {
    const save = new FakeSave();
    configure(save);
    const markBeat = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
        providers: [
            HomeDeedsService,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: StoryStateService, useValue: { markBeat } },
        ],
    });
    return { save, markBeat, deeds: TestBed.inject(HomeDeedsService) };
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

    it('keeps a paid-for deed even if the story record throws', async () => {
        const save = new FakeSave();
        save.profile.bankMoney = BALANCE.homeLoanTier1;
        TestBed.configureTestingModule({
            providers: [
                HomeDeedsService,
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                {
                    provide: StoryStateService,
                    useValue: { markBeat: vi.fn().mockRejectedValue(new Error('nope')) },
                },
            ],
        });
        const result = await TestBed.inject(HomeDeedsService).buy(1);
        expect(result.ok).toBe(true);
        expect(save.home['tier']).toBe(1);
    });

    it('names a keyed line for every tier', async () => {
        const { deeds } = setup();
        for (let tier = 1; tier <= 4; tier++) {
            expect(deeds.purchaseLineKey(tier)).toBe(`story.home.persian.tier${tier}.buy`);
            expect(deeds.standingLineKey(tier)).toBe(`story.home.persian.tier${tier}.hint`);
        }
    });
});
