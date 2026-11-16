import { TestBed } from '@angular/core/testing';
import { HomeDeedsService } from './home-deeds.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { StoryStateService } from '../../../core/services/story/story-state.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { TranslationService } from '@singularity/ngx-utils';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';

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

    async getHomeIfOwned(owned: () => boolean) {
        return owned() ? this.home as never : null;
    }

    async updateHomeIfOwned(patch: Record<string, unknown>, owned: () => boolean, canWrite: (home: never) => boolean) {
        if (!owned()) return null;
        if (!canWrite(this.home as never)) return this.home as never;
        return this.updateHome(patch);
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
            // No cast: these grants write no ground. The partner's ground is
            // proved against the real StoryStateService in the block below.
            { provide: StoryStateService, useValue: { markBeat, hasBeat, cast: async () => null } },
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

describe('tutorial plot handoff', () => {
    it('grants a starter tent and opens the legacy road gate', async () => {
        const { deeds, save, markBeat, markDirty } = setup(s => (s.home = { id: 'main' }));
        await deeds.grantTutorialPlot();
        expect(save.home).toMatchObject({ tier: 0, visibility: 'private' });
        expect(markBeat).toHaveBeenCalledWith('square.plot', expect.any(Function));
        expect(markDirty).toHaveBeenCalledOnce();
    });

    it('does not downgrade an existing house when the handoff is resumed', async () => {
        const { deeds, save, markBeat } = setup(s => (s.home = { id: 'main', tier: 2, visibility: 'public' }));
        await deeds.grantTutorialPlot();
        expect(save.home).toMatchObject({ tier: 2, visibility: 'public' });
        expect(save.homeWrites).toBe(0);
        expect(markBeat).toHaveBeenCalledWith('square.plot', expect.any(Function));
    });
});


describe('tutorial plot handoff ownership — actual saved profile', () => {
    /** Charmander hero + `partner` (Pikachu); null is a solo roster with no partner. */
    function realSetup(home: Record<string, unknown>[] = [], partner: string | null = 'Pikachu') {
        const db = fakeDatabaseService({
            profile: [{ id: 'main', teamName: 'Test', money: 500, bankMoney: 123,
                rankPoints: 0, storyFlags: {}, heroRosterId: 'hero',
                ...(partner ? { partnerRosterId: 'partner' } : {}) }],
            roster: [
                { id: 'hero', species: 'Charmander', dexNo: 4, partySlot: -1, recruitedAt: '2026-01-01' },
                ...(partner ? [{ id: 'partner', species: partner, dexNo: getPMDSpecies(partner)?.num ?? 0,
                    partySlot: 1, recruitedAt: '2026-01-02' }] : []),
                ...(partner ? [{ id: 'leader', species: 'Treecko', dexNo: 252, partySlot: 0, recruitedAt: '2026-01-03' }] : []),
            ], home,
        });
        const markDirty = vi.fn();
        TestBed.configureTestingModule({ providers: [
            HomeDeedsService, SaveService, StoryStateService,
            { provide: DatabaseService, useValue: db.service },
            { provide: SyncService, useValue: { markDirty } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ] });
        return { db, markDirty, save: TestBed.inject(SaveService),
            story: TestBed.inject(StoryStateService), deeds: TestBed.inject(HomeDeedsService) };
    }
    it('persists the private starter plot and road beat exactly once', async () => {
        const { save, deeds, story, db } = realSetup();
        await deeds.grantTutorialPlot();
        expect(await save.getHome()).toMatchObject({ tier: 0, visibility: 'private' });
        expect(await story.hasBeat('square.plot')).toBe(true);
        const writes = vi.spyOn(db.collections.pmdHome, 'upsert');
        await deeds.grantTutorialPlot();
        expect(writes).not.toHaveBeenCalled();
        expect(await save.getProfile()).toMatchObject({ money: 500, bankMoney: 123 });
    });
    it('refuses a visit that is already inactive before the handoff starts', async () => {
        const { save, deeds, story, markDirty } = realSetup();
        await deeds.grantTutorialPlot(() => false);
        expect((await save.getHome()).tier).toBeUndefined();
        expect(await story.hasBeat('square.plot')).toBe(false);
        expect(markDirty).not.toHaveBeenCalled();
        await deeds.grantTutorialPlot(() => true);
        expect(await save.getHome()).toMatchObject({ tier: 0, visibility: 'private' });
        expect(await story.hasBeat('square.plot')).toBe(true);
    });
    it.each(['home-read', 'partner-cast', 'ledger-snapshot'] as const)('refuses a departed visit during the inner %s of the actual grant', async boundary => {
        const { save, deeds, story, db, markDirty } = realSetup();
        let finish!: () => void; let started!: () => void;
        const pending = new Promise<void>(resolve => { finish = resolve; });
        const entered = new Promise<void>(resolve => { started = resolve; });
        if (boundary === 'home-read') {
            const read = save['readHome'].bind(save); let calls = 0;
            vi.spyOn(save, 'getHomeIfOwned').mockImplementation(async active => {
                const home = await read();
                if (++calls === 2) { started(); await pending; }
                return active() ? home : null;
            });
        } else if (boundary === 'partner-cast') {
            const cast = story.cast.bind(story);
            vi.spyOn(story, 'cast').mockImplementation(async () => {
                const result = await cast(); started(); await pending; return result;
            });
        } else {
            const ledger = deeds['unlockLedger'];
            const snapshot = ledger.snapshot.bind(ledger);
            vi.spyOn(ledger, 'snapshot').mockImplementation(async (...args) => {
                const result = await snapshot(...args); started(); await pending; return result;
            });
        }
        let alive = true;
        const handoff = deeds.grantTutorialPlot(() => alive);
        await entered; alive = false; finish(); await handoff;
        expect((await save.getHome()).tier).toBeUndefined();
        expect((await save.getHome()).terrain).toBeUndefined();
        expect(await story.hasBeat('square.plot')).toBe(false);
        expect(db.collections.pmdUnlockLedger.rows).toEqual([]);
        expect(markDirty).not.toHaveBeenCalled();
    });
    it('retires an admitted grant behind the real save replacement barrier', async () => {
        const { save, deeds, story, db, markDirty } = realSetup();
        const read = save.getHomeIfOwned.bind(save);
        let release!: () => void;
        let entered!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        const started = new Promise<void>(resolve => { entered = resolve; });
        vi.spyOn(save, 'getHomeIfOwned').mockImplementation(async active => {
            const home = await read(active);
            entered();
            await held;
            return active() ? home : null;
        });
        const staleGrant = deeds.grantTutorialPlot();
        await started;
        const generation = db.service.saveGeneration;
        await save.resetSave();
        expect(db.service.saveGeneration).toBe(generation + 1);
        release();
        await staleGrant;
        expect((await save.getHome()).tier).toBeUndefined();
        expect(await story.hasBeat('square.plot')).toBe(false);
        expect(db.collections.pmdUnlockLedger.rows).toEqual([]);
        expect(markDirty).not.toHaveBeenCalled();
        vi.mocked(save.getHomeIfOwned).mockRestore();
        await deeds.grantTutorialPlot();
        expect(await save.getHome()).toMatchObject({ tier: 0, visibility: 'private' });
        expect(await story.hasBeat('square.plot')).toBe(true);
    });

    it('serializes a replacement behind an admitted home write without marking its road or sync', async () => {
        const { save, deeds, story, db, markDirty } = realSetup();
        let release!: () => void;
        let entered!: () => void;
        const writing = new Promise<void>(resolve => { entered = resolve; });
        const held = new Promise<void>(resolve => { release = resolve; });
        const upsert = db.collections.pmdHome.upsert.bind(db.collections.pmdHome);
        vi.spyOn(db.collections.pmdHome, 'upsert').mockImplementation(async row => {
            if (row['tier'] === 0) { entered(); await held; }
            return upsert(row);
        });
        const oldGrant = deeds.grantTutorialPlot();
        await writing;
        let resetFinished = false;
        const reset = save.resetSave().then(() => { resetFinished = true; });
        // replaceSave invalidates immediately but cannot enter its write phase
        // while this admitted grant holds the real save-operation barrier.
        await Promise.resolve();
        expect(resetFinished).toBe(false);
        release();
        await Promise.all([oldGrant, reset]);
        expect(db.collections.pmdHome.rows).toEqual([]);
        expect(db.collections.pmdUnlockLedger.rows).toEqual([]);
        expect(await story.hasBeat('square.plot')).toBe(false);
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('keeps an existing paid native or legacy choice and its owned layout', async () => {
        const placed = { instanceId: 'kept', furnitureId: 'lamp', x: 1, y: 1, rot: 0, layer: 'object' };
        const { save, deeds } = realSetup([{ id: 'main', tier: 2, terrain: 'spring',
            visibility: 'public', rooms: [{ id: 'main', w: 12, h: 8, placed: [placed] }] }]);
        const before = await save.getHome();
        await deeds.grantTutorialPlot();
        expect(await save.getHome()).toEqual(before);
    });
    it('leaves a legacy plot repair on its existing ground', async () => {
        const { save, deeds, story } = realSetup([{ id: 'main', terrain: 'forest' }]);
        await story.markBeat('square.plot');
        expect(await deeds.healGrantedPlot()).toBe(true);
        expect(await save.getHome()).toMatchObject({ tier: 0, terrain: 'forest' });
    });

    // The ground follows the PARTNER, the tent the hero (owner 2026-10-13):
    // this fixture's Charmander hero has a Pikachu partner, whose Energetic
    // Forest is a Friend Area, so the base goes on the forest camp (owner
    // 2026-11-05: a base stands only on the seven camps).
    it('grants the starter plot on the camp nearest the partner\'s friend area', async () => {
        const { save, deeds, story, markDirty } = realSetup();
        await deeds.grantTutorialPlot();
        expect(await save.getHome()).toMatchObject({ tier: 0, visibility: 'private', terrain: 'forest' });
        expect(await story.hasBeat('square.plot')).toBe(true);
        expect(markDirty).toHaveBeenCalledOnce();
    });

    it('heals a terrain-less granted save onto the partner\'s camp', async () => {
        const { save, deeds, story } = realSetup([{ id: 'main' }]);
        await story.markBeat('square.plot');
        expect(await deeds.healGrantedPlot()).toBe(true);
        expect(await save.getHome()).toMatchObject({ tier: 0, visibility: 'private', terrain: 'forest' });
    });

    it.each([
        ['Cryogonal', 'snow'],
        ['Trubbish', 'spring'],
        ['Rookidee', 'forest'],
        ['Munna', 'forest'],
        ['Roggenrola', 'cavestop'],
        ['Klink', 'canyon'],
        ['Snorunt', 'snow'],
        // Its own RT row (Legendary Island), not the Ice fallback.
        ['Articuno', 'spring'],
    ] as const)('persists %s on the %s camp through the real grant and keeps it on re-entry', async (partner, terrain) => {
        const { save, deeds, story, db } = realSetup([], partner);
        await deeds.grantTutorialPlot();
        const granted = await save.getHome();
        expect(granted).toMatchObject({ tier: 0, visibility: 'private', terrain });
        expect(db.collections.pmdHome.rows).toEqual([
            expect.objectContaining({ id: 'main', tier: 0, visibility: 'private', terrain }),
        ]);
        expect(await story.hasBeat('square.plot')).toBe(true);
        expect(db.collections.pmdUnlockLedger.rows.filter(row => row['kind'] === 'home-tier')).toHaveLength(1);
        // The hero remains Charmander: only the partner selects the ground.
        expect((await story.cast())?.original.hero.species).toBe('Charmander');
        const upsert = vi.spyOn(db.collections.pmdHome, 'upsert');
        await deeds.grantTutorialPlot();
        expect(upsert).not.toHaveBeenCalled();
        expect(await save.getHome()).toEqual(granted);
        expect(db.collections.pmdUnlockLedger.rows.filter(row => row['kind'] === 'home-tier')).toHaveLength(1);
    });

    it.each(['forest', 'spring', 'frigid-cavern'] as const)(
        'keeps an existing %s terrain when a newly supported fallback partner receives the plot', async terrain => {
            const { save, deeds, story } = realSetup([{ id: 'main', terrain }], 'Klink');
            await deeds.grantTutorialPlot();
            expect(await save.getHome()).toMatchObject({ tier: 0, visibility: 'private', terrain });
            expect(await story.hasBeat('square.plot')).toBe(true);
        });

    it.each([
        ['no partner', null],
    ] as const)('grants the plain tier 0 and no ground for %s', async (_, partner) => {
        const { save, deeds, story, db } = realSetup([], partner);
        await deeds.grantTutorialPlot();
        const home = await save.getHome();
        expect(home).toMatchObject({ tier: 0, visibility: 'private' });
        expect(home.terrain).toBeUndefined();
        expect(await story.hasBeat('square.plot')).toBe(true);
        expect(db.collections.pmdUnlockLedger.rows.filter(row => row['kind'] === 'home-tier')).toHaveLength(1);
    });

    it('does not revive a no-callback grant when reset retires its queued native-home write', async () => {
        const { save, deeds, db } = realSetup();
        const write = save.updateHomeIfOwned.bind(save);
        const find = db.collections.pmdHome.findOne.bind(db.collections.pmdHome);
        let holdNextRead = false;
        let release!: () => void;
        let entered!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        const started = new Promise<void>(resolve => { entered = resolve; });
        vi.spyOn(save, 'updateHomeIfOwned').mockImplementation((...args) => {
            holdNextRead = true;
            return write(...args);
        });
        vi.spyOn(db.collections.pmdHome, 'findOne').mockImplementation(id => {
            const query = find(id);
            return { ...query, exec: async () => {
                const document = await query.exec();
                if (holdNextRead) {
                    holdNextRead = false;
                    entered();
                    await held;
                }
                return document;
            } };
        });
        const granting = deeds.grantPlot();
        await started;
        const generation = db.service.saveGeneration;
        await save.resetSave();
        expect(db.service.saveGeneration).toBe(generation + 1);
        release();
        await granting;
        expect(db.collections.pmdHome.rows).toEqual([]);
        expect(db.collections.pmdUnlockLedger.rows).toEqual([]);
    });

    it('keeps a ground chosen while the grant is in flight, and still stamps the tier', async () => {
        // The free deed pick can land between the grant's home read and its
        // write. The player's choice wins; the campsite still arrives, so the
        // road beat never opens onto no home.
        const { save, deeds, story } = realSetup();
        const ledger = deeds['unlockLedger'];
        const snapshot = ledger.snapshot.bind(ledger);
        vi.spyOn(ledger, 'snapshot').mockImplementation(async (...args) => {
            const result = await snapshot(...args);
            await save.updateHome({ terrain: 'mt-cleft' });
            return result;
        });
        await deeds.grantTutorialPlot();
        expect(await save.getHome()).toMatchObject({ tier: 0, visibility: 'private', terrain: 'mt-cleft' });
        expect(await story.hasBeat('square.plot')).toBe(true);
    });
});
