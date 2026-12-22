import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { NEVER } from 'rxjs';
import { SaveService } from './save.service';
import { DatabaseService, type PmdPendingGrant } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { DialogService } from '../dialog/dialog.service';
import { ItemGrantService } from '../grant/item-grant.service';
import { PendingGrantStore } from '../grant/pending-grant.store';
import { LoggerService } from '../logger/logger.service';
import { rankForRp } from '../../../features/dungeon/lib/progression';
import { SPARE_THANKS_SETTING } from '../../../shared/lib/roster/duplicate-thanks';

/**
 * Gummis for spare duplicates set free (#7371, owner 2026-12-22): the release,
 * the day's count and the owed grant are one save operation, delivered through
 * the grant ledger. The arithmetic is `duplicate-thanks.spec.ts`'s. The real
 * grant service runs here over the same rows, and `reload` is a page reload.
 */
describe('SaveService: Gummis for spares set free', () => {
    const DAY = new Date('2026-12-22T17:00:00Z');
    const NEXT_DAY = new Date('2026-12-23T17:00:00Z');

    const mon = (id: string, extra: Record<string, unknown> = {}) => ({
        id,
        species: 'Pikachu',
        dexNo: 25,
        level: 12,
        xp: 0,
        moves: [],
        heldItem: null,
        partySlot: -1,
        isBossRecruit: false,
        recruitedAt: '2026-09-01T00:00:00.000Z',
        origin: 'wild',
        ...extra,
    });
    /** `s0`.. are the spares; the hero is a Pikachu too, so one copy always stays. */
    const spares = (count: number, from = 0) => Array.from({ length: count }, (_, i) => `s${from + i}`);

    function harness(count: number, seed: Parameters<typeof fakeDatabaseService>[0] = {}) {
        const db = fakeDatabaseService({
            profile: [
                {
                    id: 'main',
                    rankPoints: 0,
                    money: 0,
                    storyFlags: {},
                    settings: { other: 'kept' },
                    updatedAt: '',
                    heroRosterId: 'hero',
                    partnerRosterId: 'partner',
                },
            ],
            roster: [mon('hero', { origin: 'quiz', partySlot: 0 }), ...spares(count).map(id => mon(id))],
            ...seed,
        });
        const build = () => {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
                providers: [
                    { provide: DatabaseService, useValue: db.service },
                    { provide: TranslationService, useValue: { instant: (key: string) => key } },
                    { provide: DialogService, useValue: { open: () => ({ closed: NEVER }) } },
                ],
            });
            return {
                save: TestBed.inject(SaveService),
                grants: TestBed.inject(ItemGrantService),
                store: TestBed.inject(PendingGrantStore),
            };
        };
        const ledger = () => db.collections.pmdPendingGrants.rows as unknown as PmdPendingGrant[];
        const settings = () => db.collections.pmdProfile.rows[0]['settings'] as Record<string, unknown>;
        const qtyIn = (rows: Record<string, unknown>[], itemId = 'electric_gummi') =>
            rows.filter(r => r['itemId'] === itemId).reduce((sum, r) => sum + Number(r['qty']), 0);
        return {
            ...build(),
            reload: build,
            db,
            ledger,
            settings,
            inBag: () => qtyIn(db.collections.pmdBag.rows),
            inStorage: () => qtyIn(db.collections.pmdStorage.rows),
        };
    }

    it('owes the Gummis in the release, and says exactly what the preview said', async () => {
        const h = harness(11);
        const preview = await h.save.previewSpareThanks(spares(11), DAY);
        expect(preview).toMatchObject({ itemId: 'electric_gummi', count: 2, leftover: 1 });

        const { thanks, freed } = await h.save.releaseFromRoster(spares(11), { thanksAt: DAY });

        expect(freed).toHaveLength(11);
        expect(thanks).toMatchObject({ itemId: preview!.itemId, qty: preview!.count });
        expect(h.ledger()).toMatchObject([{ id: thanks!.grantId, itemId: 'electric_gummi', qty: 2, status: 'queued', source: 'spares' }]);
        expect(h.settings()).toEqual({ other: 'kept', [SPARE_THANKS_SETTING]: '2026-12-22|2' });

        await expect(h.grants.grant({ id: thanks!.grantId, itemId: 'electric_gummi', qty: 2 })).resolves.toBe('bag');
        expect(h.inBag()).toBe(2);
    });

    it('gives nothing for a release that did not ask: the pond letting a catch go', async () => {
        const h = harness(5);
        expect((await h.save.releaseFromRoster(spares(5))).thanks).toBeNull();
        expect(h.ledger()).toEqual([]);
        expect(h.settings()).toEqual({ other: 'kept' });
    });

    it('carries no points over to the next release', async () => {
        const h = harness(8);
        expect((await h.save.releaseFromRoster(spares(4), { thanksAt: DAY })).thanks).toBeNull();
        expect((await h.save.releaseFromRoster(spares(4, 4), { thanksAt: DAY })).thanks).toBeNull();
        expect(h.ledger()).toEqual([]);
        expect(h.settings()).toEqual({ other: 'kept' });
    });

    it('stops at three across the releases of a day, and starts again the next', async () => {
        const h = harness(35);
        const release = async (from: number, count: number, at: Date) => {
            const said = (await h.save.previewSpareThanks(spares(count, from), at))!.count;
            const { thanks } = await h.save.releaseFromRoster(spares(count, from), { thanksAt: at });
            expect(thanks?.qty ?? 0).toBe(said);
            return said;
        };
        expect(await release(0, 10, DAY)).toBe(2);
        expect(await release(10, 10, DAY)).toBe(1);
        expect(await release(20, 5, DAY)).toBe(0);
        expect(await release(25, 5, NEXT_DAY)).toBe(1);
        expect(h.settings()[SPARE_THANKS_SETTING]).toBe('2026-12-23|1');
        // The day's clock wound back: the count stands, on the earlier stamp.
        expect(await release(30, 5, DAY)).toBe(1);
        expect(h.settings()[SPARE_THANKS_SETTING]).toBe('2026-12-22|2');
    });

    it('opens no second allowance on a clock wound back, and heals the stamp', async () => {
        const h = harness(20);
        expect((await h.save.releaseFromRoster(spares(15), { thanksAt: NEXT_DAY })).thanks?.qty).toBe(3);
        expect((await h.save.releaseFromRoster(spares(5, 15), { thanksAt: DAY })).thanks).toBeNull();
        expect(h.settings()[SPARE_THANKS_SETTING]).toBe('2026-12-22|3');
    });

    it('counts only who really went: a refused or missing Pokémon pays nothing', async () => {
        const h = harness(4, {
            roster: [
                mon('hero', { origin: 'wild' }),
                mon('partner', { origin: 'wild', partySlot: 1 }),
                mon('lead', { partySlot: 0 }),
                ...spares(4).map(id => mon(id)),
            ],
        });
        const ids = ['hero', 'partner', 'lead', 'gone', ...spares(4)];
        expect(await h.save.previewSpareThanks(ids, DAY)).toMatchObject({ points: 4, count: 0 });
        const outcome = await h.save.releaseFromRoster(ids, { thanksAt: DAY });
        expect(outcome.freed.map(e => e.id)).toEqual(spares(4));
        expect(outcome.refused).toHaveLength(4);
        expect(outcome.thanks).toBeNull();
    });

    it('pays once when the tab closed after the count and before the ledger', async () => {
        const h = harness(10);
        vi.spyOn(h.store, 'enqueueOwned').mockRejectedValueOnce(new Error('tab closed'));
        vi.spyOn(TestBed.inject(LoggerService), 'warn').mockImplementation(() => undefined);

        // The Pokémon are free either way.
        const outcome = await h.save.releaseFromRoster(spares(10), { thanksAt: DAY });
        expect(outcome.freed).toHaveLength(10);
        expect(outcome.thanks).toBeNull();
        expect(h.ledger()).toEqual([]);

        const back = h.reload();
        await back.grants.drain();
        await back.grants.drain();
        expect(h.inBag()).toBe(2);
        expect(h.ledger()).toHaveLength(1);
        expect(h.settings()[SPARE_THANKS_SETTING]).toBe('2026-12-22|2');
        // The same release again frees nobody and gives nothing.
        expect((await back.save.releaseFromRoster(spares(10), { thanksAt: DAY })).thanks).toBeNull();
        await back.grants.drain();
        expect(h.inBag()).toBe(2);
    });

    it('pays once when the tab closed after the ledger row and before it was struck off', async () => {
        const h = harness(5);
        const { thanks } = await h.save.releaseFromRoster(spares(5), { thanksAt: DAY });
        const before = `2026-12-22|1|electric_gummi|1|${thanks!.grantId}`;
        h.db.collections.pmdProfile.rows[0]['settings'] = { [SPARE_THANKS_SETTING]: before };

        const back = h.reload();
        await back.grants.drain();
        await back.grants.drain();
        expect(h.inBag()).toBe(1);
        expect(h.settings()[SPARE_THANKS_SETTING]).toBe('2026-12-22|1');
    });

    it('sends the Gummis to storage when the bag is full, and keeps them owed when both are', async () => {
        const tier = rankForRp(0);
        const bag = Array.from({ length: tier.bagSlots }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 }));
        const toStorage = harness(5, { bag });
        const first = (await toStorage.save.releaseFromRoster(spares(5), { thanksAt: DAY })).thanks!;
        await expect(toStorage.grants.grant({ id: first.grantId, itemId: first.itemId, qty: first.qty })).resolves.toBe('storage');
        expect(toStorage.inStorage()).toBe(1);

        const full = harness(5, { bag, storage: [{ itemId: 'oran_berry', qty: 100000 }] });
        const second = (await full.save.releaseFromRoster(spares(5), { thanksAt: DAY })).thanks!;
        await expect(full.grants.grant({ id: second.grantId, itemId: second.itemId, qty: second.qty })).resolves.toBe('pending');
        expect(full.ledger()).toMatchObject([{ id: second.grantId, status: 'queued' }]);
    });
});
