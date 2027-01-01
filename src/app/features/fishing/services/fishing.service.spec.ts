import { TestBed } from '@angular/core/testing';
import { type Mock, vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../shared/config/balance.config';
import { FISHING_JUNK } from '../../../shared/config/fishing/fishing.config';
import { getItemDef } from '../../../shared/config/item-registry';
import type { FishingCatch } from '../lib/fishing-roll';
import { emptyFishingRecord } from '../../../shared/lib/fishing-records/fishing-records';
import type { PmdFishingRecord } from '../../../shared/types/records/fishing';
import { FishingService } from './fishing.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { GUILD_NIGHT_REPORT } from '../../multiplayer/services/guild-night-report';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { hearVisits } from '../../../../testing/heard-visits';
import { fakeCrashReports } from '../../../../testing/fake-crash-reports';
import { gameDayKey } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { RegistryService } from '../../../core/services/registry/registry.service';

/** Reach the private landing-resolution seam directly — the lake machine
 *  phases are specced in fishing-machine-3d.spec.ts; this file pins SAVE
 *  effects (storage-full refusal, level-5 pond recruit, lines beat). */
interface FishingSeams {
    resolvePokemon(caught: Extract<FishingCatch, { kind: 'pokemon' }>): Promise<void>;
    resolveJunk(caught: Extract<FishingCatch, { kind: 'junk' }>): Promise<unknown>;
    /** What the machine put on the hook, waiting for the landing to claim it. */
    pendingCatch: FishingCatch | null;
    resolveLanding(): Promise<void>;
}

function pokemonCatch(
    overrides: Partial<Extract<FishingCatch, { kind: 'pokemon' }>> = {},
): Extract<FishingCatch, { kind: 'pokemon' }> {
    return {
        kind: 'pokemon',
        entry: { species: 'Magikarp', dexNo: 129, bst: 200, baseSizeCm: 90, stage: 'basic', opensAtLevel: 0 },
        tier: 'common',
        shiny: false,
        sizeCm: 95,
        isContest: false,
        ...overrides,
    };
}

describe('FishingService landing resolution (doc 27 §5)', () => {
    let service: FishingService;
    let seams: FishingSeams;
    let hears: ReturnType<typeof hearVisits>;
    let savedRecord: PmdFishingRecord | null;
    let rosterEntries: { partySlot: number; level?: number }[];
    const addToRoster = vi.fn(async (species: string) => ({ id: `${species.toLowerCase()}-1`, species }));
    const releaseFromRoster = vi.fn(async (ids: readonly string[]) => ({
        freed: ids.map(id => ({ id, species: 'Magikarp', registered: true })),
        refused: [] as { id: string; reason: string }[],
        stored: [] as string[],
    }));
    const registryRelease = vi.fn(async () => undefined);
    const markBeat = vi.fn(async () => undefined);
    const earnMoney = vi.fn(async () => undefined);
    const grant = vi.fn(async () => 'bag' as const);
    const did = vi.fn();
    let fishingRecord: PmdFishingRecord;
    let crashReports: ReturnType<typeof fakeCrashReports>;

    beforeEach(() => {
        savedRecord = null;
        hears = hearVisits();
        crashReports = fakeCrashReports();
        rosterEntries = [];
        fishingRecord = emptyFishingRecord();
        addToRoster.mockClear();
        releaseFromRoster.mockClear();
        registryRelease.mockClear();
        markBeat.mockClear();
        earnMoney.mockClear();
        grant.mockClear();
        did.mockClear();
        TestBed.configureTestingModule({
            providers: [
                { provide: CrashReportService, useValue: crashReports },
                {
                    provide: SaveService,
                    useValue: {
                        getRoster: async () => rosterEntries,
                        addToRoster,
                        releaseFromRoster,
                        earnMoney,
                        forgetPrizeNotHad: async () => undefined,
                        addToBag: async () => true,
                        getProfile: async () => ({ rankPoints: 0, settings: {} }),
                        updateProfile: async () => ({}),
                        mutateProfile: async () => null,
                    },
                },
                {
                    provide: TownRecordsService,
                    useValue: {
                        getFishing: async () => savedRecord ?? fishingRecord,
                        // The pond reads and writes inside ONE serialised
                        // town-records mutation now, so the double is the
                        // mutator rather than a read/write pair.
                        mutateFishing: async <T,>(
                            update: (rec: PmdFishingRecord) => {
                                rec: PmdFishingRecord;
                                result: T;
                            },
                        ) => {
                            const before = savedRecord ?? fishingRecord;
                            const { rec, result } = update(before);
                            if (rec !== before) savedRecord = rec;
                            return result;
                        },
                        updateFishing: async (
                            update: (rec: PmdFishingRecord) => PmdFishingRecord,
                        ) => {
                            const before = savedRecord ?? fishingRecord;
                            const rec = update(before);
                            if (rec !== before) savedRecord = rec;
                            return rec;
                        },
                    },
                },
                {
                    provide: ProgressService,
                    useValue: {
                        whenLoaded: async () => undefined,
                        isCleared: () => false,
                        clearedIds: () => new Set<string>(),
                    },
                },
                {
                    provide: StoryStateService,
                    useValue: { hasBeat: async () => false, markBeat },
                },
                {
                    provide: ItemGrantService,
                    useValue: { grant, offerRoomFor: async () => false },
                },
                { provide: PartySessionService, useValue: { updateLocalStatus: () => undefined } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: RegistryService, useValue: { release: registryRelease } },
                { provide: GUILD_NIGHT_REPORT, useValue: { did } },
                hears.provider,
            ],
        });
        service = TestBed.inject(FishingService);
        seams = service as unknown as FishingSeams;
    });

    it('a catch lands in storage at level 5 with origin pond', async () => {
        await seams.resolvePokemon(pokemonCatch({ shiny: true }));
        expect(addToRoster).toHaveBeenCalledTimes(1);
        const [species, level, opts] = addToRoster.mock.calls[0] as unknown as [
            string,
            number,
            { shiny?: boolean; toStorage?: boolean; origin?: string; moves?: string[] },
        ];
        expect(species).toBe('Magikarp');
        expect(level).toBe(5);
        expect(opts.toStorage).toBe(true);
        expect(opts.origin).toBe('pond');
        expect(opts.shiny).toBe(true);
        // Level-5 learnset, not an empty moveset.
        expect(opts.moves?.length).toBeGreaterThan(0);
        // The Log recorded it and a ticket was paid.
        expect(savedRecord?.totalCatches).toBe(1);
        expect(savedRecord?.bySpecies['Magikarp']?.best).toBe(95);
        expect(savedRecord?.tickets).toBe(BALANCE.fishTicketsPerCatch);
        expect(service.messages()).toContain('story.fishing.msg.landed');
    });

    describe('the daily ticket cap, said out loud (Discord, 2026-12-06)', () => {
        const capped = (ticketsToday: number): PmdFishingRecord => ({
            ...emptyFishingRecord(),
            ticketDayKey: gameDayKey(TestBed.inject(ServerClock).now()),
            ticketsToday,
        });

        it('says nothing of it on a catch well under the cap', async () => {
            await seams.resolvePokemon(pokemonCatch());
            expect(service.messages()).toContain('story.fishing.msg.tickets');
            expect(service.messages()).not.toContain('story.fishing.msg.ticketCapHit');
            expect(service.messages()).not.toContain('story.fishing.msg.ticketCapReached');
        });

        it('says so on the catch that reaches it', async () => {
            fishingRecord = capped(BALANCE.fishTicketCapPerDay - BALANCE.fishTicketsPerCatch);
            await seams.resolvePokemon(pokemonCatch());
            expect(savedRecord?.ticketsToday).toBe(BALANCE.fishTicketCapPerDay);
            expect(service.messages()).toContain('story.fishing.msg.tickets');
            expect(service.messages()).toContain('story.fishing.msg.ticketCapHit');
            expect(service.messages()).not.toContain('story.fishing.msg.ticketCapReached');
        });

        it('says why a catch past it paid no ticket', async () => {
            fishingRecord = capped(BALANCE.fishTicketCapPerDay);
            await seams.resolvePokemon(pokemonCatch());
            expect(savedRecord?.tickets).toBe(0);
            expect(service.messages()).not.toContain('story.fishing.msg.tickets');
            expect(service.messages()).toContain('story.fishing.msg.ticketCapReached');
        });
    });

    it('a catch never lands above the leader (owner, 2026-12-06)', async () => {
        rosterEntries = [{ partySlot: 0, level: 3 }, { partySlot: 1, level: 40 }];
        await seams.resolvePokemon(pokemonCatch());
        expect((addToRoster.mock.calls[0] as unknown as [string, number])[1]).toBe(3);

        addToRoster.mockClear();
        rosterEntries = [{ partySlot: 0, level: 40 }];
        await seams.resolvePokemon(pokemonCatch());
        expect((addToRoster.mock.calls[0] as unknown as [string, number])[1]).toBe(
            BALANCE.fishCatchLevel,
        );
    });

    it.each([false, true])('full storage refuses the catch with a logged line — never lost silently (shiny: %s)', async shiny => {
        rosterEntries = Array.from({ length: BALANCE.rosterStorageCap }, () => ({
            partySlot: -1,
        }));
        await seams.resolvePokemon(pokemonCatch({ shiny }));
        expect(addToRoster).not.toHaveBeenCalled();
        expect(savedRecord).toBeNull();
        expect(service.messages()).toContain('story.fishing.msg.storageFull');
    });

    it('party members do not count against the pond storage cap', async () => {
        rosterEntries = [{ partySlot: 0 }, { partySlot: 1 }];
        await seams.resolvePokemon(pokemonCatch());
        expect(addToRoster).toHaveBeenCalledTimes(1);
    });

    it('the last recovered line marks the square.pond.lines beat exactly once', async () => {
        const lines = FISHING_JUNK.find(j => j.kind === 'lines')!;
        fishingRecord = { ...emptyFishingRecord(), linesFound: BALANCE.fishLinesTotal - 1 };
        await seams.resolveJunk({ kind: 'junk', junk: lines, berryItemId: null });
        expect(savedRecord?.linesFound).toBe(BALANCE.fishLinesTotal);
        expect(markBeat).toHaveBeenCalledWith('square.pond.lines');
        expect(service.messages()).toContain('story.fishing.msg.linesComplete');
        // Every line already found → pearls instead, no second beat.
        markBeat.mockClear();
        await seams.resolveJunk({ kind: 'junk', junk: lines, berryItemId: null });
        expect(markBeat).not.toHaveBeenCalled();
        expect(earnMoney).toHaveBeenCalledWith(BALANCE.fishPearlMoney);
    });

    // ─── Keep or let it go (Discord 2026-12-08) ───

    describe('what guild night hears (doc 107 §2)', () => {
        const land = (caught: FishingCatch | null) => {
            seams.pendingCatch = caught;
            return seams.resolveLanding();
        };

        it('one catch for a Pokémon, let go or not', async () => {
            await land(pokemonCatch());
            expect(did.mock.calls).toEqual([['fishing']]);
            await service.releaseCatch();
            await land(pokemonCatch());
            expect(did.mock.calls).toEqual([['fishing'], ['fishing']]);
        });

        it.each(FISHING_JUNK.map(junk => [junk.id, junk] as const))('one catch for an item: %s', async (_, junk) => {
            await land({ kind: 'junk', junk, berryItemId: null });
            expect(did.mock.calls).toEqual([['fishing']]);
        });

        it('nothing for a Pokémon the full storage sent back, a landing the save refused, or an empty line', async () => {
            rosterEntries = Array.from({ length: BALANCE.rosterStorageCap }, () => ({ partySlot: -1 }));
            await land(pokemonCatch());
            grant.mockRejectedValueOnce(new Error('closed'));
            await land({ kind: 'junk', junk: FISHING_JUNK.find(j => j.kind === 'berry')!, berryItemId: 'oran_berry' });
            expect(crashReports.reported.map(({ where }) => where)).toEqual(['fishing/landing']);
            await land(null);
            expect(did).not.toHaveBeenCalled();
        });
    });

    describe('keep or let it go', () => {
        const land = async () => {
            seams.pendingCatch = pokemonCatch();
            await seams.resolveLanding();
        };

        it('lets the Pokémon on the card go: off the roster, and through the register', async () => {
            await land();
            expect(await service.releaseCatch()).toBe(true);
            expect(releaseFromRoster).toHaveBeenCalledWith(['magikarp-1']);
            expect(registryRelease).toHaveBeenCalledWith([expect.objectContaining({ id: 'magikarp-1' })]);
            expect(service.lastCatch()?.choice).toBe('released');
            expect(service.messages()).toContain('story.fishing.msg.released');
            // The catch still counts: the Log and the ticket are the pond's.
            expect(savedRecord?.totalCatches).toBe(1);
            // Decided once: a second press does nothing.
            expect(await service.releaseCatch()).toBe(false);
            expect(service.keepCatch()).toBe(false);
            expect(releaseFromRoster).toHaveBeenCalledTimes(1);
        });

        it('keeps the Pokémon on the card without a write', async () => {
            await land();
            expect(service.keepCatch()).toBe(true);
            expect(service.lastCatch()?.choice).toBe('kept');
            expect(service.messages()).toContain('story.fishing.msg.kept');
            expect(await service.releaseCatch()).toBe(false);
            expect(releaseFromRoster).not.toHaveBeenCalled();
        });

        it('a card cast over or left is a catch kept, never a release', async () => {
            await land();
            service.end();
            expect(await service.releaseCatch()).toBe(false);
            expect(releaseFromRoster).not.toHaveBeenCalled();
        });

        it('offers no choice when storage was full and nothing joined', async () => {
            rosterEntries = Array.from({ length: BALANCE.rosterStorageCap }, () => ({ partySlot: -1 }));
            await land();
            expect(service.lastCatch()?.choice).toBeUndefined();
            expect(await service.releaseCatch()).toBe(false);
        });

        it('says it is kept when the save refuses the release', async () => {
            await land();
            releaseFromRoster.mockResolvedValueOnce({
                freed: [],
                refused: [{ id: 'magikarp-1', reason: 'leader' }],
                stored: [],
            });
            expect(await service.releaseCatch()).toBe(false);
            expect(service.lastCatch()?.choice).toBe('kept');
            expect(service.messages()).not.toContain('story.fishing.msg.released');
        });

        it('offers no choice for junk', async () => {
            const berry = FISHING_JUNK.find(j => j.kind === 'berry')!;
            seams.pendingCatch = { kind: 'junk', junk: berry, berryItemId: 'pecha_berry' };
            await seams.resolveLanding();
            expect(service.lastCatch()?.choice).toBeUndefined();
            expect(await service.releaseCatch()).toBe(false);
        });
    });

    // ─── The catch card (presentation projection, 2026-09-20) ───

    it('publishes a catch card from the same roll the landing resolves', async () => {
        seams.pendingCatch = pokemonCatch({ shiny: true, tier: 'rare', sizeCm: 61 });
        await seams.resolveLanding();
        expect(service.lastCatch()).toEqual({
            kind: 'pokemon',
            label: 'Magikarp',
            species: 'Magikarp',
            shiny: true,
            sizeCm: 61,
            tier: 'rare',
            choice: 'open',
        });
        // Leaving the pond takes the card with it — a stale card over a
        // fresh cast would be the overlay claiming a fish nobody caught.
        service.end();
        expect(service.lastCatch()).toBeNull();
    });

    it('a berry card carries the registry name and the CDN texture', async () => {
        const berry = FISHING_JUNK.find(j => j.kind === 'berry')!;
        seams.pendingCatch = { kind: 'junk', junk: berry, berryItemId: 'pecha_berry' };
        await seams.resolveLanding();
        const card = service.lastCatch()!;
        expect(card.kind).toBe('junk');
        expect(card.junkKind).toBe('berry');
        expect(card.label).toBe(getItemDef('pecha_berry')!.name);
        expect(card.itemTexture).toBe(getItemDef('pecha_berry')!.texture);
    });

    // ─── Crafting materials (doc 53 §2.2) ───

    it('a material pull is granted through the ledger with the row quantity', async () => {
        const material = FISHING_JUNK.find(j => j.kind === 'material')!;
        await seams.resolveJunk({ kind: 'junk', junk: material, berryItemId: 'shell' });
        expect(grant).toHaveBeenCalledTimes(1);
        const [request] = grant.mock.calls[0] as unknown as [
            { id: string; itemId: string; qty?: number; source?: string },
        ];
        expect(request.itemId).toBe('shell');
        expect(request.qty).toBe(material.qty);
        expect(request.source).toBe('fishing');
        expect(service.messages()).toEqual([material.nameKey]);
    });

    it('a material card names the item and the quantity, with its bag icon', async () => {
        const material = FISHING_JUNK.find(j => j.kind === 'material')!;
        seams.pendingCatch = { kind: 'junk', junk: material, berryItemId: 'wood' };
        await seams.resolveLanding();
        const card = service.lastCatch()!;
        expect(card.junkKind).toBe('material');
        expect(card.label).toBe('story.fishing.ui.catch.material');
        expect(card.itemTexture).toBe(getItemDef('wood')!.texture);
    });

    it('junk with no art still gets a SHORT label, not the log sentence', async () => {
        const bigPearl = FISHING_JUNK.find(j => j.id === 'big-pearl')!;
        seams.pendingCatch = { kind: 'junk', junk: bigPearl, berryItemId: null };
        await seams.resolveLanding();
        // The TranslationService double answers with the key, so this pins
        // WHICH key the card asks for — the short one, not `junk.bigPearl`.
        expect(service.lastCatch()?.label).toBe('story.fishing.ui.catch.bigPearl');
        expect(service.lastCatch()?.junkKind).toBe('money');
    });

    // ─── Furniture prizes are objects, not receipts (doc 27 §7.3 × doc 31) ───

    it('a fished piece is handed over as the item the editor places', async () => {
        const piece = FISHING_JUNK.find(j => j.kind === 'furniture')!;
        await seams.resolveJunk({ kind: 'junk', junk: piece, berryItemId: null });
        expect(savedRecord?.prizesOwned).toEqual([piece.id]);
        expect(grant).toHaveBeenCalledTimes(1);
        const [request] = grant.mock.calls[0] as unknown as [
            { id: string; itemId: string; source?: string },
        ];
        expect(request.itemId).toBe(piece.furnitureId);
        expect(request.id).toBe(`fishing:prize:${piece.id}`);
        expect(request.source).toBe('fishing');
        // A second pull of the same piece is still traded for pearl money,
        // and must not hand over a second copy.
        grant.mockClear();
        await seams.resolveJunk({ kind: 'junk', junk: piece, berryItemId: null });
        expect(grant).not.toHaveBeenCalled();
        expect(earnMoney).toHaveBeenCalledWith(BALANCE.fishPearlMoney);
    });

    it('a piece with nowhere to go is owed out loud, not claimed as bagged', async () => {
        // No make-room panel mid-cast, so the honest line is "Whiscash is
        // holding it" — the grant stays owed and the next drain offers it.
        grant.mockResolvedValueOnce('pending' as never);
        const piece = FISHING_JUNK.find(j => j.kind === 'furniture')!;
        await seams.resolveJunk({ kind: 'junk', junk: piece, berryItemId: null });
        expect(service.messages()).toContain('story.fishing.junk.held');
        expect(service.messages()).not.toContain(piece.nameKey);
        // Still recorded as owned: the piece is owed, not lost.
        expect(savedRecord?.prizesOwned).toEqual([piece.id]);
    });

    it('buying the aquarium hands over the aquarium', async () => {
        fishingRecord = { ...emptyFishingRecord(), tickets: 999 };
        expect(await service.buyPrize('aquarium')).toBe('bought');
        expect(savedRecord?.prizesOwned).toEqual(['aquarium']);
        const [request] = grant.mock.calls[0] as unknown as [{ id: string; itemId: string }];
        expect(request.itemId).toBe('aquarium');
        expect(request.id).toBe('fishing:prize:aquarium');
        // A rod skin is a declared cosmetic — nothing to deliver.
        grant.mockClear();
        expect(await service.buyPrize('skin-reed')).toBe('bought');
        expect(grant).not.toHaveBeenCalled();
    });

    it('a prize you cannot afford hands over nothing', async () => {
        fishingRecord = { ...emptyFishingRecord(), tickets: 0 };
        expect(await service.buyPrize('aquarium')).toBe('refused');
        expect(grant).not.toHaveBeenCalled();
    });

    it('backfills a save that owns prizes it was never handed', async () => {
        // The bug this whole lane exists for: bought before the pond handed
        // anything over, so the record says "owned" and the home has nothing.
        const piece = FISHING_JUNK.find(j => j.kind === 'furniture')!;
        fishingRecord = {
            ...emptyFishingRecord(),
            prizesOwned: ['aquarium', 'skin-gilded', piece.id],
        };
        await service.reconcileFurniture();
        const granted = grant.mock.calls.map(
            call => (call as unknown as [{ itemId: string }])[0].itemId,
        );
        expect(granted).toEqual(['aquarium', piece.furnitureId]);
        // Idempotent: the grant ids are deterministic, so a second pass asks
        // for exactly the same deliveries and the ledger settles them once.
        const first = grant.mock.calls.map(
            call => (call as unknown as [{ id: string }])[0].id,
        );
        grant.mockClear();
        await service.reconcileFurniture();
        expect(grant.mock.calls.map(call => (call as unknown as [{ id: string }])[0].id)).toEqual(
            first,
        );
    });

    it('a pinned catch replaces exactly one roll (probe seam)', async () => {
        const piece = FISHING_JUNK.find(j => j.kind === 'furniture')!;
        const pinned: FishingCatch = { kind: 'junk', junk: piece, berryItemId: null };
        const rolls = service as unknown as {
            _rod: { set(rod: string): void };
            rollAtBite(): Promise<void>;
        };
        rolls._rod.set('old');
        service.pinNextCatch(pinned);
        await rolls.rollAtBite();
        expect(seams.pendingCatch).toBe(pinned);
        // The next bite rolls normally again.
        await rolls.rollAtBite();
        expect(seams.pendingCatch).not.toBe(pinned);
        expect(seams.pendingCatch).not.toBeNull();
    });

    it('pearls pay out on the spot', async () => {
        const pearl = FISHING_JUNK.find(j => j.id === 'pearl')!;
        await seams.resolveJunk({ kind: 'junk', junk: pearl, berryItemId: null });
        expect(earnMoney).toHaveBeenCalledWith(BALANCE.fishPearlMoney);
    });

    for (const phase of ['wait', 'bite'] as const) {
        it(`cancels during the ${phase} phase, clears presence and never resumes or awards a catch`, async () => {
            vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
            const presence = vi.spyOn(TestBed.inject(PartySessionService), 'updateLocalStatus');
            vi.spyOn(TestBed.inject(StoryStateService), 'hasBeat').mockResolvedValue(true);
            try {
                await service.start();
                if (phase !== 'wait') {
                    for (let elapsed = 0; elapsed <= BALANCE.fishWaitMaxMs && service.phase() === 'wait'; elapsed += 33) {
                        vi.advanceTimersByTime(33);
                    }
                }
                expect(service.phase()).toBe(phase);
                service.end();
                service.press();
                vi.advanceTimersByTime(60_000);
                expect(service.active()).toBe(false);
                expect(service.phase()).toBe('idle');
                expect(service.snapshot3d()).toBeNull();
                expect(presence).toHaveBeenLastCalledWith({ fs: 0, fl: 0, fc: '', fcs: 0 });
                expect(vi.getTimerCount()).toBe(0);
                expect(addToRoster).not.toHaveBeenCalled();
                expect(earnMoney).not.toHaveBeenCalled();
            } finally {
                service.end();
                vi.useRealTimers();
                vi.restoreAllMocks();
            }
        });
    }

    it('cancels a cast still loading without allowing it to lock the player later', async () => {
        let loaded!: () => void;
        vi.spyOn(TestBed.inject(ProgressService), 'whenLoaded').mockReturnValue(
            new Promise<void>(resolve => { loaded = resolve; }),
        );
        try {
            const start = service.start();
            expect(service.phase()).toBe('starting');
            service.end();
            loaded();
            await start;
            expect(service.active()).toBe(false);
            expect(service.snapshot3d()).toBeNull();
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('returns control if preparing the cast fails', async () => {
        vi.spyOn(TestBed.inject(ProgressService), 'whenLoaded').mockRejectedValue(new Error('load failed'));
        try {
            await service.start();
            expect(service.active()).toBe(false);
            expect(crashReports.reported).toEqual([
                { where: 'fishing/cast', error: expect.objectContaining({ message: 'load failed' }) },
            ]);
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('publishes the bite before a strike that arrives ahead of the delayed timer', async () => {
        const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
        vi.spyOn(TestBed.inject(StoryStateService), 'hasBeat').mockResolvedValue(true);
        try {
            await service.start();
            clock.mockReturnValue(BALANCE.fishWaitMaxMs + 1);
            service.press();
            expect(service.phase()).toBe('reel');
            expect(service.messages()).toContain('story.fishing.msg.bite');
            expect(service.messages()).toContain('story.fishing.msg.hooked');
        } finally {
            service.end();
            vi.restoreAllMocks();
        }
    });
    /** A lake cast has one bite window, one strike, a reel, and shared rewards. */
    describe('a Lakeside cast: strike, then reel', () => {
        async function cast3d(pinned: FishingCatch) {
            const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
            vi.spyOn(TestBed.inject(StoryStateService), 'hasBeat').mockResolvedValue(true);
            vi.spyOn(TestBed.inject(SaveService), 'getProfile').mockResolvedValue({
                rankPoints: 0,
                settings: {},
            } as unknown as Awaited<ReturnType<SaveService['getProfile']>>);
            service.pinNextCatch(pinned);
            await service.start();
            clock.mockReturnValue(BALANCE.fishWaitMaxMs + 1);
            service.advance();
            return clock;
        }

        /**
         * Play the reel on 60 Hz frames until it ends: `hold` is the player
         * (null leaves it to the reference controller, `autoReelForTest`).
         */
        function reelOut(clock: ReturnType<typeof vi.spyOn>, hold: boolean | null): void {
            let t = performance.now();
            for (let i = 0; i < 60 * 120 && service.phase() === 'reel'; i++) {
                t += 1000 / 60;
                clock.mockReturnValue(t);
                if (hold === null) service.advance();
                else service.setReelHold(hold);
            }
        }

        afterEach(() => {
            service.end();
            vi.restoreAllMocks();
        });

        it('the strike hooks the shared roll, and a reel that is played lands the Pokémon reward', async () => {
            const clock = await cast3d(pokemonCatch({ tier: 'rare' }));
            expect(service.phase()).toBe('bite');
            expect(service.snapshot3d()?.tier).toBe('rare');
            service.press();
            expect(service.phase()).toBe('reel');
            expect(service.snapshot3d()?.reel?.progress).toBe(BALANCE.fishReel.startProgress);
            // Nothing is landed while the fish is still fighting.
            expect(addToRoster).not.toHaveBeenCalled();
            service.autoReelForTest(true);
            reelOut(clock, null);
            expect(service.phase()).toBe('landed');
            await service.settled();
            expect(addToRoster).toHaveBeenCalledWith(
                'Magikarp',
                5,
                expect.objectContaining({ toStorage: true, origin: 'pond' }),
            );
            expect(service.lastCatch()?.tier).toBe('rare');
            clock.mockRestore();
        });

        it('a stay at the lake is one visit, a round for each cast, for the player numbers', async () => {
            service.lakeOpened();
            service.autoReelForTest(true);
            for (let cast = 0; cast < 2; cast++) {
                service.end();
                const clock = await cast3d(pokemonCatch());
                service.press();
                reelOut(clock, null);
                expect(service.phase()).toBe('landed');
                await service.settled();
            }
            expect(hears.heard).toEqual([]);
            service.lakeClosed();
            void service.leave();
            service.lakeClosed();
            expect(hears.heard).toEqual([{ game: 'fishing', end: 'done', rounds: 2, players: 1 }]);
        });

        it('leaving with the line in the water is a visit left', async () => {
            service.lakeOpened();
            await cast3d(pokemonCatch());
            service.lakeClosed();
            void service.leave();
            expect(hears.heard).toEqual([{ game: 'fishing', end: 'left', rounds: 0, players: 1 }]);
            service.lakeOpened();
            service.lakeClosed();
            expect(hears.heard).toHaveLength(1);
        });

        it('lands a junk item through the existing grant ledger', async () => {
            service.autoReelForTest(true);
            const clock = await cast3d({ kind: 'junk', junk: FISHING_JUNK.find(j => j.kind === 'berry')!, berryItemId: 'oran_berry' });
            service.press();
            reelOut(clock, null);
            expect(service.phase()).toBe('landed');
            await service.settled();
            expect(grant).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'oran_berry', source: 'fishing' }));
            expect(service.lastCatch()?.landedIn).toBe('bag');
        });

        it('a bite left alone stays on the hook: no miss and no reward, however long it waits', async () => {
            const clock = await cast3d(pokemonCatch());
            clock.mockReturnValue(BALANCE.fishWaitMaxMs + 10 * 60_000);
            service.advance();
            expect(service.phase()).toBe('bite');
            expect(service.messages()).not.toContain('story.fishing.msg.missed');
            await service.settled();
            expect(addToRoster).not.toHaveBeenCalled();
            expect(grant).not.toHaveBeenCalled();
        });

        it('nothing casts on its own: a result stays up until the player casts again', async () => {
            const clock = await cast3d(pokemonCatch());
            service.press();
            reelOut(clock, false);
            expect(service.phase()).toBe('missed');
            // However long it sits there.
            clock.mockReturnValue(performance.now() + 60_000);
            service.advance();
            expect(service.phase()).toBe('missed');

            await service.cast();
            expect(service.phase()).toBe('wait');
            expect(service.messages()).toEqual(['story.fishing.msg.cast']);
        });

        it('cast() leaves a line already in the water alone', async () => {
            await cast3d(pokemonCatch());
            expect(service.phase()).toBe('bite');
            await service.cast();
            expect(service.phase()).toBe('bite');
        });

        it('a strike however late hooks the bite, and lands the same roll', async () => {
            const clock = await cast3d(pokemonCatch({ tier: 'rare' }));
            clock.mockReturnValue(BALANCE.fishWaitMaxMs + 10 * 60_000);
            service.advance();
            expect(service.phase()).toBe('bite');
            service.press();
            expect(service.phase()).toBe('reel');
            service.autoReelForTest(true);
            reelOut(clock, null);
            expect(service.phase()).toBe('landed');
            await service.settled();
            expect(service.lastCatch()?.tier).toBe('rare');
        });

        it('fishing writes no settings: the old Patient fishing and Easy reel keys are left as they are', async () => {
            const mutate = vi.spyOn(TestBed.inject(SaveService), 'mutateProfile');
            const clock = await cast3d(pokemonCatch({ tier: 'common' }));
            service.press();
            service.autoReelForTest(true);
            reelOut(clock, null);
            expect(service.phase()).toBe('landed');
            await service.settled();
            expect(mutate).not.toHaveBeenCalled();
        });

        it('a hooked fish nobody reels gets away: no reward, and the log says it escaped', async () => {
            const clock = await cast3d(pokemonCatch({ tier: 'common' }));
            service.press();
            expect(service.phase()).toBe('reel');
            reelOut(clock, false);
            expect(service.phase()).toBe('missed');
            expect(service.snapshot3d()?.escaped).toBe(true);
            expect(service.messages()).toContain('story.fishing.msg.escaped');
            expect(service.messages()).not.toContain('story.fishing.msg.missed');
            await service.settled();
            expect(addToRoster).not.toHaveBeenCalled();
            expect(grant).not.toHaveBeenCalled();
        });

        it('the hold reaches the reel: holding lifts the band, letting go drops it', async () => {
            const clock = await cast3d(pokemonCatch({ tier: 'common' }));
            service.press();
            let t = performance.now();
            for (let i = 0; i < 30; i++) {
                clock.mockReturnValue((t += 1000 / 60));
                service.setReelHold(true);
            }
            const lifted = service.snapshot3d()!.reel!;
            expect(lifted.holding).toBe(true);
            expect(lifted.zonePos).toBeGreaterThan(0);
            // The band carries its lift for a moment, then sinks (FriendSlop's momentum).
            for (let i = 0; i < 150; i++) {
                clock.mockReturnValue((t += 1000 / 60));
                service.setReelHold(false);
            }
            expect(service.snapshot3d()!.reel!.zonePos).toBeLessThan(lifted.zonePos);
        });

        describe('what the others are told (doc 108 §5)', () => {
            const balance = BALANCE as { sharedPier: boolean };
            const shipped = balance.sharedPier;
            const berry: FishingCatch = { kind: 'junk', junk: FISHING_JUNK.find(j => j.kind === 'berry')!, berryItemId: 'oran_berry' };
            /** The lake's keys with nothing held up. */
            const bare = (fl: number) => ({ fl, fc: '', fcs: 0 });
            let sent: Mock<PartySessionService['updateLocalStatus']>;
            /** The patches since the last look. */
            const news = () => sent.mock.calls.splice(0).map(([patch]) => patch as unknown);

            beforeEach(() => {
                balance.sharedPier = true;
                sent = vi.fn<PartySessionService['updateLocalStatus']>();
                vi.spyOn(TestBed.inject(PartySessionService), 'updateLocalStatus').mockImplementation(sent);
            });
            afterEach(() => {
                balance.sharedPier = shipped;
            });

            async function land(caught: FishingCatch): Promise<void> {
                const clock = await cast3d(caught);
                service.press();
                service.autoReelForTest(true);
                reelOut(clock, null);
                expect(service.phase()).toBe('landed');
                await service.settled();
            }

            it('sends one patch at every phase, `fs` as before and the lake beside it', async () => {
                service.lakeOpened();
                expect(news()).toEqual([bare(1)]);
                await land(pokemonCatch({ shiny: true }));
                expect(news()).toEqual([
                    { fs: 1, ...bare(2) },
                    // The bite says nothing about what bit, and neither does the reel.
                    { fs: 2, ...bare(3) },
                    bare(4),
                    { fs: 2, fl: 5, fc: 'Magikarp', fcs: 1 },
                ]);
            });

            it('puts the last catch away with a new cast, and stays at the lake in between', async () => {
                service.lakeOpened();
                await land(pokemonCatch());
                news();
                await service.cast();
                expect(news()).toEqual([{ fs: 0, ...bare(1) }, { fs: 1, ...bare(2) }]);
            });

            it('names no item, and never says whether a catch was kept or let go', async () => {
                service.lakeOpened();
                await land(berry);
                expect(news().at(-1)).toEqual({ fs: 2, ...bare(5) });
                for (const decide of [() => service.keepCatch(), () => service.releaseCatch()]) {
                    service.end();
                    await land(pokemonCatch());
                    news();
                    expect(await decide()).toBe(true);
                    expect(news()).toEqual([]);
                }
            });

            it('says a fish got away', async () => {
                service.lakeOpened();
                const clock = await cast3d(pokemonCatch());
                service.press();
                news();
                reelOut(clock, false);
                expect(news()).toEqual([{ fs: 1, ...bare(6) }]);
            });

            it('is off the pier the moment the lake closes, mid-cast or holding a catch, and stays off', async () => {
                service.lakeOpened();
                await cast3d(pokemonCatch());
                news();
                service.lakeClosed();
                await service.leave();
                service.lakeClosed();
                expect(news()).toEqual([bare(0), { fs: 0, ...bare(0) }]);

                service.lakeOpened();
                await land(pokemonCatch());
                news();
                service.lakeClosed();
                expect(news()).toEqual([bare(0)]);
            });

            it('says nothing of a lake that is not open', async () => {
                service.lakeClosed();
                expect(news()).toEqual([]);
                await land(pokemonCatch({ shiny: true }));
                expect(news()).toEqual([{ fs: 1, ...bare(0) }, { fs: 2, ...bare(0) }, bare(0), { fs: 2, ...bare(0) }]);
            });

            it('sends none of the three keys with the switch off, only `fs`', async () => {
                balance.sharedPier = false;
                service.lakeOpened();
                await land(pokemonCatch({ shiny: true }));
                service.lakeClosed();
                service.end();
                expect(news()).toEqual([{ fs: 1 }, { fs: 2 }, { fs: 2 }, { fs: 0 }]);
            });
        });

        it('clears the 3D state when the lake session ends', async () => {
            await cast3d(pokemonCatch());
            service.end();
            expect(service.snapshot3d()).toBeNull();
            expect(service.active()).toBe(false);
        });
    });
});
