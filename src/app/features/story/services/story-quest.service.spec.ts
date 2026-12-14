import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { availableStoryQuests, STORY_QUESTS, storyBeatIds, type StoryQuestDef } from '../config/story-quests';
import { enText } from '../../../../testing/en-pack';
import { DialogService } from '../../../core/services/dialog/dialog.service';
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
    let storyFlags: Record<string, boolean>;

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
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: { acceptMission, mutateProfile } },
                { provide: StoryStateService, useValue: { markBeat } },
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

    it('keeps the board and gate notices on the same wording path', () => {
        const service = TestBed.inject(StoryQuestService);
        expect(service.notice('expedition')).toBe('dungeon_select.info.story_quest_expedition');
        expect(service.notice('full')).toBe('dungeon_select.info.story_quest_full');
        expect(service.notice('duplicate')).toBe('dungeon_select.info.story_quest_duplicate');
    });

    describe('recordClaim', () => {
        it('writes the quest\'s flags over the profile read inside the lock', async () => {
            await TestBed.inject(StoryQuestService).recordClaim(quest);

            expect(mutateProfile).toHaveBeenCalledOnce();
            expect(storyFlags).toEqual({
                already_set: true,
                ...Object.fromEntries(quest.setsFlags.map(flag => [flag, true])),
            });
            // A quest that records no beat touches no beat.
            expect(markBeat).not.toHaveBeenCalled();
        });

        it('records setsBeat through the story state, after the flags', async () => {
            const beatQuest = { ...quest, setsFlags: ['fixture_claimed'], setsBeat: 'quest.fixture-claimed' };

            await TestBed.inject(StoryQuestService).recordClaim(beatQuest);

            expect(storyFlags['fixture_claimed']).toBe(true);
            expect(markBeat).toHaveBeenCalledExactlyOnceWith('quest.fixture-claimed');
            expect(mutateProfile.mock.invocationCallOrder[0]!).toBeLessThan(markBeat.mock.invocationCallOrder[0]!);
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
            expect(profile.storyFlags).toMatchObject({ fixture_claimed: true, 'quest-fixture-claimed': true });
            expect(offered()).toEqual(['fixture-sequel']);
        });
    });
});
