import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { availableStoryQuests, STORY_QUESTS } from '../config/story-quests';
import { enText } from '../../../../testing/en-pack';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryQuestService } from './story-quest.service';

describe('StoryQuestService', () => {
    const quest = STORY_QUESTS[0]!;
    let acceptMission: ReturnType<typeof vi.fn>;
    let open: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        acceptMission = vi.fn();
        open = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: { acceptMission } },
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
});
