import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../shared/config/balance.config';
import { FISHING_JUNK } from '../../../shared/config/fishing.config';
import type { FishingCatch } from '../../../shared/lib/fishing/fishing-roll';
import {
    emptyFishingRecord,
    type PmdFishingRecord,
} from '../../../shared/lib/fishing/fishing-records';
import { FishingService } from './fishing.service';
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
    resolveJunk(caught: Extract<FishingCatch, { kind: 'junk' }>): Promise<void>;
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
    let fishingRecord: PmdFishingRecord;

    beforeEach(() => {
        savedRecord = null;
        rosterEntries = [];
        fishingRecord = emptyFishingRecord();
        addToRoster.mockClear();
        markBeat.mockClear();
        earnMoney.mockClear();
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

    it('pearls pay out on the spot', async () => {
        const pearl = FISHING_JUNK.find(j => j.id === 'pearl')!;
        await seams.resolveJunk({ kind: 'junk', junk: pearl, berryItemId: null });
        expect(earnMoney).toHaveBeenCalledWith(BALANCE.fishPearlMoney);
    });
});
