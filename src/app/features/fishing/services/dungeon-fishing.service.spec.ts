import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { gameDayKey } from '@singularity/pmd-contracts';
import { vi } from 'vitest';

import { fakeCrashReports } from '../../../../testing/fake-crash-reports';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DUNGEON_FISHING } from '../../../core/services/fishing/dungeon-fishing';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { contestSpeciesForDayKey } from '../../../shared/config/fishing/fishing.config';
import type { PmdFishingRecord } from '../../../shared/types/records/fishing';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { FISHING_POOLS } from '../config/fishing-pools.generated';
import { rollDungeonCast } from '../lib/dungeon-cast-roll';
import { CatchLandingService } from './catch-landing.service';
import { provideDungeonFishing } from './dungeon-fishing.service';
import { FishingService } from './fishing.service';

const DUNGEON_ID = 'tiny-woods';
/** What the seeds below roll: the Old Rod, nothing cleared. */
const ROLL = { def: getDungeonById(DUNGEON_ID)!, rod: 'old', progressLevel: 0 } as const;

/** The first seed whose cast answers `wanted`. */
function seedWhere(
    wanted: (caught: ReturnType<typeof rollDungeonCast>) => boolean,
    roll: Parameters<typeof rollDungeonCast>[1] = ROLL,
): number {
    for (let seed = 1; seed < 200_000; seed++) if (wanted(rollDungeonCast(seed, roll))) return seed;
    throw new Error('no seed rolls the wanted cast');
}

const CATCH_SEED = seedWhere(caught => caught !== null && !caught.shiny);
const SHINY_SEED = seedWhere(caught => caught?.shiny === true);
const MISS_SEED = seedWhere(caught => caught === null);

/** The real save and town records over the in-memory database. */
function setup(opts: { pond?: boolean; roster?: Record<string, unknown>[]; fishing?: Partial<PmdFishingRecord> } = {}) {
    const updateLocalStatus = vi.fn();
    const crashReports = fakeCrashReports();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: fakeDatabaseService({
                    profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
                    roster: opts.roster ?? [],
                }).service,
            },
            { provide: CrashReportService, useValue: crashReports },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            {
                provide: ProgressService,
                useValue: { whenLoaded: async () => undefined, clearedIds: () => new Set<string>() },
            },
            {
                provide: StoryStateService,
                useValue: { hasBeat: async (beat: string) => beat === 'square.pond' && (opts.pond ?? true) },
            },
            { provide: PartySessionService, useValue: { updateLocalStatus } },
            provideDungeonFishing(),
        ],
    });
    const records = TestBed.inject(TownRecordsService);
    const save = TestBed.inject(SaveService);
    return {
        fishing: TestBed.inject(DUNGEON_FISHING),
        records,
        save,
        pendingPrizes: () => TestBed.inject(RegistryService).pendingPrizes(),
        updateLocalStatus,
        crashReports,
        today: () => gameDayKey(TestBed.inject(ServerClock).now()),
        record: (patch: Partial<PmdFishingRecord>) => records.updateFishing(rec => ({ ...rec, ...patch })),
        cast: (seed: number, dungeonId = DUNGEON_ID) =>
            TestBed.inject(DUNGEON_FISHING).cast({ dungeonId, floor: 1, seed }),
    };
}

const stored = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        id: `stored-${i}`,
        species: 'Rattata',
        level: 5,
        partySlot: -1,
        updatedAt: '',
    }));
const leader = (level: number) => ({ id: 'lead', species: 'Pikachu', level, partySlot: 0, updatedAt: '' });

describe('DungeonFishingService (doc 27 §2.3)', () => {
    it('has a rod once the pond is open, and none before', async () => {
        await expect(setup().fishing.hasRod()).resolves.toBe(true);
        TestBed.resetTestingModule();
        await expect(setup({ pond: false }).fishing.hasRod()).resolves.toBe(false);
    });

    it('answers no-rod without a rod, and saves nothing', async () => {
        const h = setup({ pond: false });
        await expect(h.cast(CATCH_SEED)).resolves.toEqual({ kind: 'no-rod' });
        expect(await h.save.getRoster()).toEqual([]);
    });

    it('answers nothing on a cast that lands no Pokémon, and saves nothing', async () => {
        const h = setup();
        await expect(h.cast(MISS_SEED)).resolves.toEqual({ kind: 'nothing' });
        expect(await h.save.getRoster()).toEqual([]);
        expect((await h.records.getFishing()).totalCatches).toBe(0);
    });

    it('lands the roll in storage at the catch level, from the pond, in the Log', async () => {
        const h = setup({ roster: [leader(40)] });
        const rolled = rollDungeonCast(CATCH_SEED, ROLL)!;
        await expect(h.cast(CATCH_SEED)).resolves.toEqual({
            kind: 'caught',
            species: rolled.entry.species,
            shiny: rolled.shiny,
            sizeCm: rolled.sizeCm,
            level: BALANCE.fishCatchLevel,
            ticketsAwarded: BALANCE.fishTicketsPerCatch,
            ticketCapReached: false,
            rodUnlocked: null,
        });
        const landed = (await h.save.getRoster()).filter(entry => entry.id !== 'lead');
        expect(landed).toEqual([
            expect.objectContaining({
                species: rolled.entry.species,
                level: BALANCE.fishCatchLevel,
                partySlot: -1,
                origin: 'pond',
            }),
        ]);
        expect(landed[0].moves?.length).toBeGreaterThan(0);
        const log = await h.records.getFishing();
        expect(log.totalCatches).toBe(1);
        expect(log.bySpecies[rolled.entry.species]?.best).toBe(rolled.sizeCm);
        expect(log.tickets).toBe(BALANCE.fishTicketsPerCatch);
    });

    it('never lands above the leader', async () => {
        const h = setup({ roster: [leader(3)] });
        await expect(h.cast(CATCH_SEED)).resolves.toMatchObject({ kind: 'caught', level: 3 });
    });

    it('refuses with the species when storage is full, and adds nothing', async () => {
        const h = setup({ roster: stored(BALANCE.rosterStorageCap) });
        await expect(h.cast(CATCH_SEED)).resolves.toEqual({
            kind: 'storage-full',
            species: rollDungeonCast(CATCH_SEED, ROLL)!.entry.species,
        });
        expect(await h.save.getRoster()).toHaveLength(BALANCE.rosterStorageCap);
        const log = await h.records.getFishing();
        expect(log.totalCatches).toBe(0);
        expect(log.tickets).toBe(0);
        expect(await h.pendingPrizes()).toEqual([]);
    });

    describe('a shiny at the storage cap waits at the Guild Register (doc 93 §5.3)', () => {
        const rolled = rollDungeonCast(SHINY_SEED, ROLL)!;

        it('is held once, from the pond, and counts as caught', async () => {
            const h = setup({ roster: [leader(40), ...stored(BALANCE.rosterStorageCap)] });
            await expect(h.cast(SHINY_SEED)).resolves.toEqual({
                kind: 'held',
                species: rolled.entry.species,
                sizeCm: rolled.sizeCm,
                ticketsAwarded: BALANCE.fishTicketsPerCatch,
                ticketCapReached: false,
                rodUnlocked: null,
            });
            expect(await h.save.getRoster()).toHaveLength(BALANCE.rosterStorageCap + 1);
            expect(await h.pendingPrizes()).toEqual([
                expect.objectContaining({
                    species: rolled.entry.species,
                    level: BALANCE.fishCatchLevel,
                    shiny: true,
                    origin: 'pond',
                    prizeSource: null,
                }),
            ]);
            const log = await h.records.getFishing();
            expect(log.totalCatches).toBe(1);
            expect(log.bySpecies[rolled.entry.species]).toMatchObject({ best: rolled.sizeCm, shiny: true });
        });

        it('names the rod it opened', async () => {
            const h = setup({ roster: stored(BALANCE.rosterStorageCap) });
            await h.record({ totalCatches: 24 });
            await expect(h.cast(SHINY_SEED)).resolves.toMatchObject({ kind: 'held', rodUnlocked: 'good' });
        });

        it('lands in storage with one place left', async () => {
            const h = setup({ roster: stored(BALANCE.rosterStorageCap - 1) });
            await expect(h.cast(SHINY_SEED)).resolves.toMatchObject({ kind: 'caught', shiny: true });
            expect(await h.pendingPrizes()).toEqual([]);
        });
    });

    describe('tickets share the pond\'s day', () => {
        it('says the cap is reached on the catch that reaches it', async () => {
            const h = setup();
            await h.record({
                ticketDayKey: h.today(),
                ticketsToday: BALANCE.fishTicketCapPerDay - BALANCE.fishTicketsPerCatch,
            });
            await expect(h.cast(CATCH_SEED)).resolves.toMatchObject({
                ticketsAwarded: BALANCE.fishTicketsPerCatch,
                ticketCapReached: true,
            });
        });

        it('pays none past it, and the catch still lands', async () => {
            const h = setup();
            await h.record({ ticketDayKey: h.today(), ticketsToday: BALANCE.fishTicketCapPerDay });
            await expect(h.cast(CATCH_SEED)).resolves.toMatchObject({
                kind: 'caught',
                ticketsAwarded: 0,
                ticketCapReached: true,
            });
            expect((await h.records.getFishing()).tickets).toBe(0);
            expect(await h.save.getRoster()).toHaveLength(1);
        });

        it('never pays the contest bonus, even for the day\'s contest species', async () => {
            const h = setup();
            const contest = contestSpeciesForDayKey(h.today(), {
                common: FISHING_POOLS.common,
                uncommon: FISHING_POOLS.uncommon,
            })!.species;
            // A dungeon the registry does not know fishes the whole pond.
            const seed = seedWhere(caught => caught?.entry.species === contest, { ...ROLL, def: undefined });
            await expect(h.cast(seed, 'no-such-dungeon')).resolves.toMatchObject({ kind: 'caught', species: contest });
            const log = await h.records.getFishing();
            expect(log.tickets).toBe(BALANCE.fishTicketsPerCatch);
            expect(log.contestDayKey).not.toBe(h.today());
        });
    });

    describe('the rod ladder', () => {
        it('names the rod the catch opened', async () => {
            const h = setup();
            await h.record({ totalCatches: 24 });
            await expect(h.cast(CATCH_SEED)).resolves.toMatchObject({ rodUnlocked: 'good' });
            expect((await h.records.getFishing()).rod).toBe('good');
        });

        it('does not credit the catch with a rod the player already had', async () => {
            const h = setup();
            // Good Rod by the count, with the Log still on the Old Rod: no cast since.
            await h.record({ totalCatches: 30, rod: 'old' });
            const seed = seedWhere(caught => caught !== null, { ...ROLL, rod: 'good' });
            await expect(h.cast(seed)).resolves.toMatchObject({ kind: 'caught', rodUnlocked: null });
            expect((await h.records.getFishing()).rod).toBe('good');
        });

        it('still answers caught when the ladder cannot be read after the save', async () => {
            const h = setup();
            vi.spyOn(TestBed.inject(CatchLandingService), 'unlockRods').mockRejectedValue(new Error('closed'));
            await expect(h.cast(CATCH_SEED)).resolves.toMatchObject({ kind: 'caught', rodUnlocked: null });
            expect(await h.save.getRoster()).toHaveLength(1);
            expect(h.crashReports.reportRejection).toHaveBeenCalledWith('fishing/dungeon-rod-unlock');
        });
    });

    it('touches neither presence nor the pond\'s own session', async () => {
        const h = setup();
        const pond = TestBed.inject(FishingService);
        await h.cast(CATCH_SEED);
        expect(h.updateLocalStatus).not.toHaveBeenCalled();
        expect(pond.phase()).toBe('idle');
        expect(pond.lastCatch()).toBeNull();
        expect(pond.messages()).toEqual([]);
    });
});
