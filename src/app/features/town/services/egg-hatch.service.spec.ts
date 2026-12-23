import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { eggHatchDueAt } from '@singularity/pmd-contracts';
import { DatabaseService, type PmdRosterEntry, type PmdTownRecords } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { RegistryService, type EggMint } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { EGG_ITEM_ID, ITEM_REGISTRY } from '../../../shared/config/item-registry';
import type { PmdEgg } from '../../../shared/lib/records/egg-records';
import { hatchRosterId } from '../lib/eggs/egg-hatch';
import { EggHatchService, eggMissionId } from './egg-hatch.service';
import { EggService, provideCarriedEgg } from './egg.service';

/**
 * The hatch (doc 91 §2.3, §4, EG-6) over the real save layer and the real
 * egg service: the roster write, the Egg's record and the bag's `egg` row.
 * The register is a stand-in answering as `pmdMintEgg` would.
 *
 * "A stored Egg gains no steps" is the walk's rule, pinned where it is made:
 * `egg-walk.spec.ts` (no step counts without an `egg` row in the run's bag)
 * and `egg-records.spec.ts` (`withEggSteps` adds nothing to an Egg in storage).
 */

/** 09:00 New York on 15 December: due at 02:00 on the 17th. */
const ARRIVED = Date.parse('2026-12-15T14:00:00Z');
const DUE = eggHatchDueAt(new Date(ARRIVED)).getTime();

const WAITING: PmdEgg = {
    id: 'mission:daily-2026-12-15-3:egg',
    species: 'Pichu',
    gender: 'F',
    floor: 4,
    receivedAt: ARRIVED,
    place: 'bag',
    steps: 250,
    state: 'waiting',
    rosterId: null,
    itemId: null,
    hatchedAt: null,
};

interface Setup {
    egg?: PmdEgg;
    inBag?: boolean;
    now?: number;
    trusted?: boolean;
    mint?: EggMint;
}

function setup(seed: Setup = {}) {
    const egg = seed.egg ?? WAITING;
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: (seed.inBag ?? egg.place === 'bag') ? [{ itemId: EGG_ITEM_ID, qty: 1 }] : [],
        townRecords: [
            {
                id: 'main',
                pendingRegistrations: [],
                pendingReleases: [],
                pendingRunReports: [],
                pendingPrizes: [],
                collectedIds: [],
                updatedAt: '',
                eggs: { v: 1, eggs: [egg] },
            },
        ],
    });
    const now = signal(seed.now ?? DUE);
    const trusted = signal(seed.trusted ?? true);
    const mintEgg = vi.fn(async (): Promise<EggMint> => seed.mint ?? { kind: 'signed-out' });
    const recordMinted = vi.fn(async () => undefined);
    const grant = vi.fn(async () => 'bag' as const);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: ServerClock, useValue: { now: () => new Date(now()), trusted } },
            { provide: RegistryService, useValue: { mintEgg, recordMinted } },
            { provide: ItemGrantService, useValue: { grant } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
            provideCarriedEgg(),
        ],
    });
    const c = fake.collections;
    return {
        hatch: TestBed.inject(EggHatchService),
        eggs: TestBed.inject(EggService),
        save: TestBed.inject(SaveService),
        notices: TestBed.inject(ScreenNoticeService),
        now,
        trusted,
        mintEgg,
        recordMinted,
        grant,
        roster: () => c.pmdRoster.rows as unknown as PmdRosterEntry[],
        stored: () => (c.pmdTownRecords.rows[0] as unknown as PmdTownRecords).eggs as { eggs: PmdEgg[] },
        bagEggs: () => (c.pmdBag.rows as { itemId: string; qty: number }[]).find(row => row.itemId === EGG_ITEM_ID)?.qty ?? 0,
    };
}

/** Sets `BALANCE.eggs.saveOriginEgg` for one test, then puts it back. */
function saveOriginEgg(on: boolean): void {
    const eggs = BALANCE.eggs as { saveOriginEgg: boolean };
    const before = eggs.saveOriginEgg;
    eggs.saveOriginEgg = on;
    onTestFinished(() => void (eggs.saveOriginEgg = before));
}

describe('EggHatchService.hatch (doc 91 §2.3, §4)', () => {
    it('hatches a due Egg at level 1 into storage, with its gender, and takes the Egg out of the bag and the record', async () => {
        const h = setup();
        const outcome = await h.hatch.hatch();
        expect(outcome.kind).toBe('hatched');
        if (outcome.kind !== 'hatched') return;
        const [pokemon] = h.roster();
        expect(pokemon).toMatchObject({ id: hatchRosterId(WAITING), species: 'Pichu', level: 1, xp: 0, gender: 'F', partySlot: -1 });
        expect(pokemon.registered).toBeUndefined();
        expect(pokemon.moves.length).toBeGreaterThan(0);
        expect(pokemon.moves.length).toBeLessThanOrEqual(4);
        for (const move of outcome.eggMoves) expect(pokemon.moves).toContain(move);
        // A female Pichu never brings a Thundershard (§6), so nothing binds and the record is empty.
        expect(outcome.itemId).toBeNull();
        expect(h.stored().eggs).toEqual([]);
        expect(h.bagEggs()).toBe(0);
        expect(await h.eggs.waiting()).toBeNull();
    });

    it('hatches nothing at 249 steps', async () => {
        const h = setup({ egg: { ...WAITING, steps: 249 } });
        expect(await h.hatch.hatch()).toEqual({ kind: 'not-ready' });
        expect(h.roster()).toEqual([]);
        expect((await h.eggs.waiting())?.steps).toBe(249);
    });

    it('hatches nothing before its roll, nor on a moved device clock the server has not vouched for', async () => {
        const early = setup({ now: DUE - 1 });
        expect(await early.hatch.hatch()).toEqual({ kind: 'not-ready' });
        // The device says a month on; the server's clock is not trusted.
        const moved = setup({ now: DUE + 30 * 86_400_000, trusted: false });
        expect(await moved.hatch.hatch()).toEqual({ kind: 'not-ready' });
        expect(moved.roster()).toEqual([]);
        expect(moved.mintEgg).not.toHaveBeenCalled();
    });

    it('hatches from the Eggs tab as from the bag', async () => {
        const h = setup({ egg: { ...WAITING, place: 'storage' }, inBag: false });
        expect((await h.hatch.hatch()).kind).toBe('hatched');
        expect(h.roster()).toHaveLength(1);
    });

    it('waits at the roster cap, and the Egg is not lost', async () => {
        const h = setup();
        vi.spyOn(h.save, 'canAddToRoster').mockResolvedValue(false);
        expect(await h.hatch.hatch()).toEqual({ kind: 'roster-full' });
        expect(h.roster()).toEqual([]);
        expect(await h.eggs.waiting()).toMatchObject({ id: WAITING.id });
        expect(h.bagEggs()).toBe(1);
    });

    it('takes the register’s uuid and coat for a signed-in player, and asks with the notice and species', async () => {
        const h = setup({
            mint: {
                kind: 'minted',
                pokemon: {
                    id: '0b8a3a9e-5e7c-4b8e-9b55-3f1f2b0c9d11',
                    species: 'Pichu',
                    shiny: true,
                    createdAt: '2026-12-17T07:05:00.000Z',
                } as Extract<EggMint, { kind: 'minted' }>['pokemon'],
            },
        });
        const outcome = await h.hatch.hatch();
        expect(h.mintEgg).toHaveBeenCalledWith('daily-2026-12-15-3', 'Pichu');
        expect(outcome).toMatchObject({ kind: 'hatched', registered: true });
        expect(h.roster()[0]).toMatchObject({
            id: '0b8a3a9e-5e7c-4b8e-9b55-3f1f2b0c9d11',
            shiny: true,
            registered: true,
            registeredAt: '2026-12-17T07:05:00.000Z',
        });
        expect(h.recordMinted).toHaveBeenCalledWith('0b8a3a9e-5e7c-4b8e-9b55-3f1f2b0c9d11');
    });

    it('keeps the Egg when the register says not yet or cannot be reached', async () => {
        for (const kind of ['not-yet', 'unreachable'] as const) {
            const h = setup({ mint: { kind } });
            expect(await h.hatch.hatch()).toEqual({ kind: kind === 'not-yet' ? 'register-not-yet' : 'register-unreachable' });
            expect(h.roster()).toEqual([]);
            expect(await h.eggs.waiting()).toMatchObject({ id: WAITING.id });
        }
    });

    it('says the roster is full when the register is at its cap, though this roster is not (doc 93 §5.3)', async () => {
        const h = setup({ mint: { kind: 'roster-full' } });
        expect(await h.hatch.hatch()).toEqual({ kind: 'roster-full' });
        expect(h.roster()).toEqual([]);
        expect(await h.eggs.waiting()).toMatchObject({ id: WAITING.id });
    });

    it('hatches unregistered when the register will never mint this Egg (a guest turned it in)', async () => {
        const h = setup({ mint: { kind: 'refused' } });
        expect(await h.hatch.hatch()).toMatchObject({ kind: 'hatched', registered: false });
        expect(h.roster()[0].id).toBe(hatchRosterId(WAITING));
    });

    it('hatches the same Pokémon once when a cut-off hatch is retried', async () => {
        const h = setup();
        const markHatched = vi.spyOn(h.eggs, 'markHatched').mockRejectedValueOnce(new Error('tab closed'));
        await expect(h.hatch.hatch()).rejects.toThrow('tab closed');
        expect(h.roster()).toHaveLength(1);
        markHatched.mockRestore();
        const again = await h.hatch.hatch();
        expect(again.kind).toBe('hatched');
        expect(h.roster()).toHaveLength(1);
        expect(await h.eggs.waiting()).toBeNull();
    });

    it('hatches once for two presses at once', async () => {
        const h = setup();
        const [a, b] = await Promise.all([h.hatch.hatch(), h.hatch.hatch()]);
        expect(a).toBe(b);
        expect(h.roster()).toHaveLength(1);
    });

    it('has nothing to hatch when the Egg the record names is in no bag (lost to a collapse)', async () => {
        const none = setup({ egg: { ...WAITING, place: 'bag' }, inBag: false });
        expect(await none.hatch.hatch()).toEqual({ kind: 'none' });
    });

});

describe('the hatchling\'s roster origin (doc 91 §4)', () => {
    it('is `egg` once the deployed api-time accepts it in a save', async () => {
        saveOriginEgg(true);
        const h = setup();
        expect(await h.hatch.hatch()).toMatchObject({ kind: 'hatched' });
        expect(h.roster()[0].origin).toBe('egg');
    });

    it('is `egg` for a registered hatchling too', async () => {
        saveOriginEgg(true);
        const h = setup({
            mint: {
                kind: 'minted',
                pokemon: {
                    id: '00000000-0000-4000-8000-000000000091',
                    species: 'Pichu',
                    shiny: false,
                    createdAt: '2026-12-17T07:00:00.000Z',
                } as Extract<EggMint, { kind: 'minted' }>['pokemon'],
            },
        });
        expect(await h.hatch.hatch()).toMatchObject({ kind: 'hatched', registered: true });
        expect(h.roster()[0]).toMatchObject({ id: '00000000-0000-4000-8000-000000000091', origin: 'egg' });
    });

    it('stays `unfiled` while the switch is off, so no push carries a value an older api-time refuses', async () => {
        saveOriginEgg(false);
        const h = setup();
        expect(await h.hatch.hatch()).toMatchObject({ kind: 'hatched' });
        expect(h.roster()[0].origin).toBe('unfiled');
    });

    it('ships off: api-time has not been deployed with `egg` yet', () => {
        // Turned on in the client change that follows that deploy (doc 91 §13).
        expect(BALANCE.eggs.saveOriginEgg).toBe(false);
    });
});

describe('the egg item (doc 91 §6)', () => {
    /** An Egg id whose draw brings `species`'s item at the shipped chance. */
    async function eggWithItem(species: string): Promise<string> {
        const { hatchItem, eggSeed } = await import('../lib/eggs/egg-hatch');
        for (let i = 0; i < 50; i++) {
            const id = `mission:daily-x-${i}:egg`;
            if (hatchItem({ species, gender: 'M' }, eggSeed(id))) return id;
        }
        throw new Error(`no Egg in 50 brings ${species}'s item`);
    }

    it('hands a male Pichu’s Thundershard over at the hatch, once it has a registry row (doc 88 §8, EX-1a)', async () => {
        const id = await eggWithItem('Pichu');
        const h = setup({ egg: { ...WAITING, id, gender: 'M', floor: 3 } });
        const outcome = await h.hatch.hatch();
        expect(outcome).toMatchObject({ kind: 'hatched', itemId: 'thundershard', itemGiven: true });
        const [binding] = h.stored().eggs;
        expect(binding).toMatchObject({ id, state: 'hatched', rosterId: h.roster()[0].id, itemId: 'thundershard', itemGiven: true });
        expect(h.grant).toHaveBeenCalledTimes(1);
        expect(h.grant).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'thundershard', qty: 1, source: 'egg' }));
        // Handed over once: hub entry owes nothing more.
        await h.hatch.deliverOwedItems();
        expect(h.grant).toHaveBeenCalledTimes(1);
    });

    it('binds an item with no registry row yet, and holds it until it has one', async () => {
        // Every egg item has its row since EX-6d, so this one's is taken out for the test.
        const row = ITEM_REGISTRY['heal_dew'];
        expect(row).toBeDefined();
        delete ITEM_REGISTRY['heal_dew'];
        onTestFinished(() => {
            ITEM_REGISTRY['heal_dew'] = row;
        });
        const id = await eggWithItem('Mantyke');
        const h = setup({ egg: { ...WAITING, id, species: 'Mantyke', gender: 'M', floor: 3 } });
        const outcome = await h.hatch.hatch();
        expect(outcome).toMatchObject({ kind: 'hatched', itemId: 'heal_dew', itemGiven: false });
        const [binding] = h.stored().eggs;
        expect(binding).toMatchObject({ id, state: 'hatched', itemId: 'heal_dew' });
        expect(binding.itemGiven).toBeUndefined();
        await h.hatch.deliverOwedItems();
        expect(h.grant).not.toHaveBeenCalled();
        // The row exists: the held item is handed over at the next hub entry.
        ITEM_REGISTRY['heal_dew'] = row;
        await h.hatch.deliverOwedItems();
        expect(h.grant).toHaveBeenCalledTimes(1);
        expect(h.grant).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'heal_dew', qty: 1, source: 'egg' }));
    });
});

describe('the notice back in town (doc 91 §2.3)', () => {
    it('says once per Egg that it is about to hatch, and nothing for an Egg not ready', async () => {
        const h = setup();
        expect(await h.hatch.noticeIfReady()).toBe(true);
        expect(h.notices.current()?.text).toBe('story.eggs.notice.moving');
        expect(await h.hatch.noticeIfReady()).toBe(false);
        const early = setup({ now: DUE - 1 });
        expect(await early.hatch.noticeIfReady()).toBe(false);
        expect(early.notices.current()).toBeNull();
    });
});

describe('eggMissionId', () => {
    it('reads the notice back out of the grant id, and nothing else', () => {
        expect(eggMissionId('mission:daily-2026-12-15-3:egg')).toBe('daily-2026-12-15-3');
        expect(eggMissionId('egg')).toBeNull();
    });
});
