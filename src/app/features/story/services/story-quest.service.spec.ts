import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { availableStoryQuests, getStoryQuest, STORY_QUESTS, storyBeatIds, type StoryQuestDef } from '../config/story-quests';
import { enInstant, enText } from '../../../../testing/en-pack';
import { esInstant } from '../../../../testing/es-pack';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { KEEPSAKE_ITEMS } from '../../../shared/config/item-registry';
import { SaveService } from '../../../core/services/save/save.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';
import { StoryQuestService } from './story-quest.service';
import { StoryStateService } from './story-state.service';

describe('StoryQuestService', () => {
    const quest = STORY_QUESTS[0]!;
    let acceptMission: ReturnType<typeof vi.fn>;
    let open: ReturnType<typeof vi.fn>;
    let mutateProfile: ReturnType<typeof vi.fn>;
    let markBeat: ReturnType<typeof vi.fn>;
    let grant: ReturnType<typeof vi.fn>;
    let bag: { itemId: string; qty: number; stickyQty: number }[];
    let storage: { itemId: string; qty: number; lockedQty: number }[];
    let storyFlags: Record<string, boolean>;
    /** What a saved run elsewhere holds in its bag. */
    let parkedBag: string[];

    beforeEach(() => {
        acceptMission = vi.fn();
        open = vi.fn();
        storyFlags = { already_set: true };
        // The real writer's contract: the mutation sees the profile as it
        // stands inside the lock, and its patch is what lands.
        mutateProfile = vi.fn(async (mutate: (current: { storyFlags: Record<string, boolean> }) => {
            patch: { storyFlags?: Record<string, boolean> };
        }) => {
            const { patch } = mutate({ storyFlags });
            if (patch.storyFlags) storyFlags = patch.storyFlags;
        });
        markBeat = vi.fn(async () => undefined);
        grant = vi.fn(async () => 'bag');
        bag = [];
        storage = [];
        parkedBag = [];
        const getMissions = vi.fn(async () => [{ id: 'story-return-ribbon', acceptedAt: '2026-12-15T09:00:00.000Z' }]);
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        acceptMission, mutateProfile, getMissions, getBag: async () => bag, getStorage: async () => storage,
                        inParkedBag: async (itemId: string) => parkedBag.includes(itemId),
                    },
                },
                {
                    provide: StoryStateService,
                    useValue: {
                        markBeat,
                        storyParams: async () => ({ nib: 'Keepsake' }),
                        peekCast: async () => ({ current: { hero: { name: 'Pikachu' }, partner: { name: 'Eevee' } } }),
                    },
                },
                { provide: ItemGrantService, useValue: { grant } },
                { provide: DialogService, useValue: { open } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    it('uses the target dungeon unlock, not its clear history, as the offer gate', () => {
        const input = {
            tutorialSettled: true,
            clearedIds: [] as string[],
            unlockedIds: ['tiny-woods'],
            rankTier: 1,
            storyFlags: {},
            beats: new Set<string>(),
            claimedQuestIds: [] as string[],
            acceptedQuestIds: [] as string[],
        };
        expect(availableStoryQuests(input).map(entry => entry.id)).toContain(
            'whismur-lost-sibling',
        );
        expect(
            availableStoryQuests({ ...input, unlockedIds: [], clearedIds: ['tiny-woods'] }).map(
                entry => entry.id,
            ),
        ).not.toContain('whismur-lost-sibling');
    });

    it('opens the intro only for a newly accepted quest', async () => {
        acceptMission.mockResolvedValueOnce('accepted').mockResolvedValueOnce('duplicate');
        const service = TestBed.inject(StoryQuestService);

        expect(await service.accept(quest)).toBe('accepted');
        expect(await service.accept(quest)).toBe('duplicate');

        expect(acceptMission).toHaveBeenCalledTimes(2);
        expect(acceptMission).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({ id: `story-${quest.id}` }),
        );
        expect(open).toHaveBeenCalledOnce();
    });

    it('shows the intro as the pack\'s sentences, not its keys', async () => {
        TestBed.overrideProvider(TranslationService, { useValue: { instant: enText } });
        acceptMission.mockResolvedValueOnce('accepted');

        await TestBed.inject(StoryQuestService).accept(quest);

        const lines = (open.mock.calls[0]![1] as { data: { lines: string[] } }).data.lines;
        expect(lines).toEqual(quest.intro.map(key => enText(key)));
        expect(lines[0]).toMatch(/^Whismur: "/);
    });

    describe("a job that hands its item over (A3-4b's keepsakes)", () => {
        const ribbon = getStoryQuest('return-ribbon')!;

        it('grants the keepsake once the job is accepted, and only then', async () => {
            acceptMission.mockResolvedValueOnce('accepted').mockResolvedValueOnce('duplicate').mockResolvedValueOnce('full');
            const service = TestBed.inject(StoryQuestService);

            await service.accept(ribbon);
            await service.accept(ribbon);
            await service.accept(ribbon);

            expect(grant).toHaveBeenCalledExactlyOnceWith({
                // One grant per acceptance: the doc's acceptance time is in the id.
                id: 'story-return-ribbon:hands-over:2026-12-15T09:00:00.000Z',
                itemId: KEEPSAKE_ITEMS.ribbon,
                source: 'generic',
                interactive: true,
            });
            // Before the intro that says it is in the bag.
            expect(grant.mock.invocationCallOrder[0]!).toBeLessThan(open.mock.invocationCallOrder[0]!);
        });

        it('hands over nothing to a save that still holds one, in the bag or in storage', async () => {
            acceptMission.mockResolvedValue('accepted');
            const service = TestBed.inject(StoryQuestService);
            bag = [{ itemId: KEEPSAKE_ITEMS.ribbon, qty: 1, stickyQty: 0 }];
            await service.accept(ribbon);
            bag = [];
            storage = [{ itemId: KEEPSAKE_ITEMS.ribbon, qty: 0, lockedQty: 1 }];
            await service.accept(ribbon);
            expect(grant).not.toHaveBeenCalled();
        });

        it('hands over nothing while a saved run elsewhere has it in its bag', async () => {
            acceptMission.mockResolvedValue('accepted');
            parkedBag = [KEEPSAKE_ITEMS.ribbon];
            await TestBed.inject(StoryQuestService).accept(ribbon);
            expect(grant).not.toHaveBeenCalled();
        });

        it("hands nothing over for a job that names nothing (every other quest's)", async () => {
            acceptMission.mockResolvedValueOnce('accepted');
            await TestBed.inject(StoryQuestService).accept(quest);
            expect(grant).not.toHaveBeenCalled();
        });

        it("reads the label under Nib's name, as the story calls it", async () => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: enInstant } });
            acceptMission.mockResolvedValueOnce('accepted');

            await TestBed.inject(StoryQuestService).accept(ribbon);

            const lines = (open.mock.calls[0]![1] as { data: { lines: string[] } }).data.lines;
            expect(lines[0]).toMatch(/^A label in Keepsake's round handwriting: "AZURILL\./);
        });

        it("fills the cast's names and Nib's into a claim's outro", async () => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: enInstant } });
            const service = TestBed.inject(StoryQuestService);
            const shell = getStoryQuest('return-shell')!;

            const lines = service.lines(shell.outro, await service.lineParams());

            expect(lines[2]).toMatch(/^Keepsake: "That one was the hardest label/);
            expect(lines[3]).toMatch(/^Eevee: "Whiscash got half a name back/);
            expect(lines[4]).toMatch(/^Pikachu wonders: /);
        });
    });

    it('keeps the board and gate notices on the same wording path', () => {
        const service = TestBed.inject(StoryQuestService);
        expect(service.notice('expedition', quest)).toBe('dungeon_select.info.story_quest_expedition');
        expect(service.notice('full', quest)).toBe('dungeon_select.info.story_quest_full');
        expect(service.notice('duplicate', quest)).toBe('dungeon_select.info.story_quest_duplicate');
    });

    it.each([
        ['English', enInstant, 'You have a saved expedition in Tiny Woods. Finish or abandon it before taking jobs there.'],
        ['Spanish', esInstant, 'Tienes una expedición guardada en Bosque Diminuto. Termínala o abandónala antes de aceptar trabajos allí.'],
    ])('names the dungeon with the saved expedition, in %s', (_language, instant, line) => {
        TestBed.overrideProvider(TranslationService, { useValue: { instant } });
        expect(quest.mission.dungeonId).toBe('tiny-woods');
        expect(TestBed.inject(StoryQuestService).notice('expedition', quest)).toBe(line);
    });

    describe('recordClaim', () => {
        it('writes no flags: they go in the payout\'s commit (doc 82 §6)', async () => {
            await TestBed.inject(StoryQuestService).recordClaim(quest);

            expect(mutateProfile).not.toHaveBeenCalled();
            expect(storyFlags).toEqual({ already_set: true });
            // A quest that records no beat touches no beat.
            expect(markBeat).not.toHaveBeenCalled();
        });

        it('records setsBeat through the story state, and nothing else', async () => {
            const beatQuest = { ...quest, setsFlags: ['fixture_claimed'], setsBeat: 'quest.fixture-claimed' };

            await TestBed.inject(StoryQuestService).recordClaim(beatQuest);

            expect(markBeat).toHaveBeenCalledExactlyOnceWith('quest.fixture-claimed');
            expect(mutateProfile).not.toHaveBeenCalled();
            expect(storyFlags['fixture_claimed']).toBeUndefined();
        });

        it('records the beat in the save, where it opens a quest that requires it', async () => {
            // The real story state over a fake profile writer: the claim's
            // beat lands in the stored record, not just in a call.
            let profile = { id: 'main', storyFlags: {} } as unknown as PmdProfile;
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
                providers: [
                    {
                        provide: SaveService,
                        useValue: {
                            mutateProfile: async <T>(
                                mutate: (current: PmdProfile) => { patch: Partial<PmdProfile>; result: T },
                            ): Promise<T> => {
                                const { patch, result } = mutate(profile);
                                profile = { ...profile, ...patch };
                                return result;
                            },
                            getProfile: async () => profile,
                        },
                    },
                    { provide: UnlockLedgerStore, useValue: { record: vi.fn(), snapshot: vi.fn(async () => ({})) } },
                    { provide: ItemGrantService, useValue: { grant } },
                    { provide: DialogService, useValue: { open } },
                    { provide: TranslationService, useValue: { instant: (key: string) => key } },
                ],
            });
            const claimed: StoryQuestDef = { ...quest, setsFlags: ['fixture_claimed'], setsBeat: 'quest.fixture-claimed' };
            const sequel: StoryQuestDef = {
                ...quest,
                id: 'fixture-sequel',
                requires: { beat: 'quest.fixture-claimed' },
                setsFlags: ['fixture_sequel'],
            };
            const offered = () => availableStoryQuests({
                tutorialSettled: true,
                clearedIds: [quest.mission.dungeonId],
                rankTier: 1,
                storyFlags: profile.storyFlags,
                beats: storyBeatIds(profile.story),
                claimedQuestIds: [claimed.id],
                acceptedQuestIds: [],
            }, [claimed, sequel]).map(q => q.id);
            expect(offered()).toEqual([]);

            await TestBed.inject(StoryQuestService).recordClaim(claimed);

            expect(profile.story?.beats?.['spine.quest.fixture-claimed']).toBe(true);
            expect(profile.storyFlags).toMatchObject({ 'quest-fixture-claimed': true });
            expect(offered()).toEqual(['fixture-sequel']);
        });
    });
});
