import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../shared/config/balance.config';
import { FISHING_JUNK } from '../../../shared/config/fishing.config';
import { getItemDef } from '../../../shared/config/item-registry';
import type { FishingCatch } from '../../../shared/lib/fishing/fishing-roll';
import { COUNTER_PULL_3D } from '../../../shared/lib/fishing/fishing-machine-3d';
import {
    emptyFishingRecord,
    type PmdFishingRecord,
} from '../../../shared/lib/fishing/fishing-records';
import { FishingService } from './fishing.service';
import { ItemGrantService } from '../grant/item-grant.service';
import { ProgressService } from '../progress/progress.service';
import { PartySessionService } from '../party/party-session.service';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';
import { TownRecordsService } from '../town-records/town-records.service';

/** Reach the private landing-resolution seam directly — the machine phases
 *  around it are specced in fishing-machine.spec.ts; this file pins the
 *  SAVE effects (storage-full refusal, level-5 pond recruit, lines beat). */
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
        entry: { species: 'Magikarp', dexNo: 129, bst: 200, baseSizeCm: 90 },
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
    let savedRecord: PmdFishingRecord | null;
    let rosterEntries: { partySlot: number }[];
    const addToRoster = vi.fn(async () => ({}));
    const markBeat = vi.fn(async () => undefined);
    const earnMoney = vi.fn(async () => undefined);
    const grant = vi.fn(async () => 'bag' as const);
    let fishingRecord: PmdFishingRecord;

    beforeEach(() => {
        savedRecord = null;
        rosterEntries = [];
        fishingRecord = emptyFishingRecord();
        addToRoster.mockClear();
        markBeat.mockClear();
        earnMoney.mockClear();
        grant.mockClear();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        getRoster: async () => rosterEntries,
                        addToRoster,
                        earnMoney,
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
                    useValue: { whenLoaded: async () => undefined, isCleared: () => false },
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

    it('full storage refuses the catch with a logged line — never lost silently', async () => {
        rosterEntries = Array.from({ length: BALANCE.rosterStorageCap }, () => ({
            partySlot: -1,
        }));
        await seams.resolvePokemon(pokemonCatch());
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

    for (const phase of ['wait', 'bite', 'reel'] as const) {
        it(`cancels during ${phase}, clears presence and never resumes or awards a catch`, async () => {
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
                if (phase === 'reel') service.press();
                expect(service.phase()).toBe(phase);
                service.end();
                service.press();
                service.release();
                vi.advanceTimersByTime(60_000);
                expect(service.active()).toBe(false);
                expect(service.phase()).toBe('idle');
                expect(service.snapshot()).toBeNull();
                expect(presence).toHaveBeenLastCalledWith({ fs: 0 });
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
            expect(service.snapshot()).toBeNull();
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('returns control if preparing the cast fails', async () => {
        vi.spyOn(TestBed.inject(ProgressService), 'whenLoaded').mockRejectedValue(new Error('load failed'));
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            await service.start();
            expect(service.active()).toBe(false);
            expect(log).toHaveBeenCalled();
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
            expect(service.messages()).toContain('story.fishing.msg.reel');
        } finally {
            service.end();
            vi.restoreAllMocks();
        }
    });
    /**
     * Doc 44 F3D-5: the Lakeside view casts on the 3D machine, and nothing
     * else forks — the same rod, the same bite roll (its tier handed to the
     * machine on the bite edge), the same landing into the same save paths.
     */
    describe('a Lakeside 3D cast', () => {
        const FRAME = 1_000 / 60;

        async function cast3d(pinned: FishingCatch, settings: Record<string, unknown> = {}) {
            const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
            vi.spyOn(TestBed.inject(StoryStateService), 'hasBeat').mockResolvedValue(true);
            vi.spyOn(TestBed.inject(SaveService), 'getProfile').mockResolvedValue({
                rankPoints: 0,
                settings,
            } as unknown as Awaited<ReturnType<SaveService['getProfile']>>);
            service.pinNextCatch(pinned);
            await service.start('3d');
            let now = 0;
            const at = (ms: number) => {
                now = ms;
                clock.mockReturnValue(now);
                service.advance();
            };
            at(BALANCE.fishWaitMaxMs + 1);
            return { at, now: () => now };
        }

        afterEach(() => {
            service.end();
            vi.restoreAllMocks();
        });

        it('plays wait → bite → wrangle → timing → landed, and lands through the 2D path', async () => {
            const { at, now } = await cast3d(pokemonCatch({ tier: 'rare' }));
            expect(service.reel()).toBe('3d');
            // The 2D overlay does not draw this cast; the 2D gauges stay empty.
            expect(service.pondActive()).toBe(false);
            expect(service.snapshot()).toBeNull();
            expect(service.phase()).toBe('bite');
            // The rolled tier reached the machine on the bite edge.
            expect(service.snapshot3d()?.tier).toBe('rare');

            service.press();
            expect(service.phase()).toBe('wrangle');
            expect(service.messages()).toContain('story.fishing.msg.lake.hooked');
            expect(service.messages().some(m => m.startsWith('story.fishing.msg.lake.swim.'))).toBe(true);

            for (let i = 0; i < 5_000 && service.phase() === 'wrangle'; i++) {
                service.setPull(COUNTER_PULL_3D[service.snapshot3d()!.swim!]);
                at(now() + FRAME);
            }
            expect(service.phase()).toBe('timing');
            expect(service.messages()).toContain('story.fishing.msg.lake.timing');
            expect(service.messages()).toContain('story.fishing.msg.lake.stop');

            // Stop each sweep at the zone's centre.
            for (let i = 0; i < 20_000 && service.phase() === 'timing'; i++) {
                at(now() + 1);
                if (Math.abs(service.snapshot3d()!.marker - 0.5) < 0.004) service.press();
            }
            expect(service.phase()).toBe('landed');
            expect(service.messages()).toContain('story.fishing.msg.lake.hit');
            await service.settled();
            expect(addToRoster).toHaveBeenCalledWith('Magikarp', 5, expect.objectContaining({ toStorage: true, origin: 'pond' }));
            expect(service.lastCatch()?.tier).toBe('rare');
        });

        it('an item catch on Simple reel lands on the strike, into the same grant ledger', async () => {
            const berry = FISHING_JUNK.find(j => j.kind === 'berry')!;
            await cast3d({ kind: 'junk', junk: berry, berryItemId: 'oran_berry' }, { simpleReel: true });
            expect(service.snapshot3d()?.tier).toBe('junk');
            service.press();
            expect(service.phase()).toBe('landed');
            await service.settled();
            expect(grant).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'oran_berry', source: 'fishing' }));
            expect(service.lastCatch()?.landedIn).toBe('bag');
        });

        it('a wrong pull snaps the line and loses the catch, as the 2D reel does', async () => {
            const { at, now } = await cast3d(pokemonCatch());
            service.press();
            const WITH = { left: 'left', right: 'right', away: 'forward' } as const;
            for (let i = 0; i < 5_000 && service.phase() === 'wrangle'; i++) {
                service.setPull(WITH[service.snapshot3d()!.swim!]);
                at(now() + FRAME);
            }
            expect(service.phase()).toBe('escaped');
            expect(service.messages()).toContain('story.fishing.msg.escaped');
            await service.settled();
            expect(addToRoster).not.toHaveBeenCalled();
        });

        /** Lose the cast now on the bite: let the strike window lapse. */
        async function lose3d(pinned: FishingCatch, settings: Record<string, unknown> = {}) {
            const { at } = await cast3d(pinned, settings);
            at(BALANCE.fishWaitMaxMs + BALANCE.fishStrikeWindowMs + 2);
            expect(service.phase()).toBe('missed');
            service.end();
        }

        describe('the settings hint (owner, 2026-09-24)', () => {
            it('appears after two rare-or-better fish lost on the 3D reel, not before', async () => {
                await lose3d(pokemonCatch({ tier: 'rare' }));
                expect(service.settingsHint()).toBe(false);
                await lose3d(pokemonCatch({ tier: 'legendary' }));
                expect(service.settingsHint()).toBe(true);
            });

            it('a lost fight counts as well as a missed strike', async () => {
                await lose3d(pokemonCatch({ tier: 'veryRare' }));
                const { at, now } = await cast3d(pokemonCatch({ tier: 'rare' }));
                service.press();
                const WITH = { left: 'left', right: 'right', away: 'forward' } as const;
                for (let i = 0; i < 5_000 && service.phase() === 'wrangle'; i++) {
                    service.setPull(WITH[service.snapshot3d()!.swim!]);
                    at(now() + FRAME);
                }
                expect(service.phase()).toBe('escaped');
                expect(service.settingsHint()).toBe(true);
            });

            it('commoner fish, junk, and fish lost on the 2D reel do not count', async () => {
                const berry = FISHING_JUNK.find(j => j.kind === 'berry')!;
                await lose3d(pokemonCatch({ tier: 'uncommon' }));
                await lose3d({ kind: 'junk', junk: berry, berryItemId: 'oran_berry' });
                await lose3d(pokemonCatch({ tier: 'common' }));
                // A 2D cast that misses a rare bite.
                const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
                service.pinNextCatch(pokemonCatch({ tier: 'rare' }));
                await service.start();
                clock.mockReturnValue(BALANCE.fishWaitMaxMs + 1);
                service.advance();
                clock.mockReturnValue(BALANCE.fishWaitMaxMs + BALANCE.fishStrikeWindowMs + 2);
                service.advance();
                expect(service.phase()).toBe('missed');
                service.end();
                expect(service.settingsHint()).toBe(false);
            });

            it('is never shown while Patient fishing or Simple reel is on', async () => {
                await lose3d(pokemonCatch({ tier: 'rare' }));
                await lose3d(pokemonCatch({ tier: 'rare' }));
                expect(service.settingsHint()).toBe(true);
                await service.setPatientFishing(true);
                expect(service.settingsHint()).toBe(false);
                await service.setPatientFishing(false);
                await service.setSimpleReel(true);
                expect(service.settingsHint()).toBe(false);
            });

            it('once dismissed it is saved, and a later load keeps it away', async () => {
                const save = TestBed.inject(SaveService) as unknown as {
                    mutateProfile: (fn: (p: { settings: Record<string, unknown> }) => { result: unknown }) => Promise<unknown>;
                };
                let stored: Record<string, unknown> = {};
                save.mutateProfile = vi.fn(async fn => {
                    const out = fn({ settings: stored }) as { patch?: { settings?: Record<string, unknown> }; result: unknown };
                    stored = out.patch?.settings ?? stored;
                    return out.result;
                });
                await lose3d(pokemonCatch({ tier: 'rare' }));
                await lose3d(pokemonCatch({ tier: 'rare' }));
                expect(service.settingsHint()).toBe(true);
                await service.dismissSettingsHint();
                expect(service.settingsHint()).toBe(false);
                expect(stored['fish3dSettingsHintDismissed']).toBe(true);
                await lose3d(pokemonCatch({ tier: 'rare' }), stored);
                expect(service.settingsHint()).toBe(false);
            });
        });

        it('ending the session puts the reel back to 2D and drops the 3D snapshot', async () => {
            await cast3d(pokemonCatch());
            service.end();
            expect(service.reel()).toBe('2d');
            expect(service.snapshot3d()).toBeNull();
            expect(service.active()).toBe(false);
        });
    });
});
