import {
    STORY_QUESTS,
    availableStoryQuests,
    getStoryQuest,
    storyQuestToMission,
} from './story-quests';
import { getDungeonById } from './dungeon-registry';
import { ITEM_REGISTRY } from './item-registry';
import { MissionSchema } from '@singularity/pmd-contracts';

describe('story quests (doc 05 §3)', () => {
    it('every quest references real dungeons, items, and prerequisite quests', () => {
        for (const quest of STORY_QUESTS) {
            expect(getDungeonById(quest.mission.dungeonId), `${quest.id} dungeon`).toBeDefined();
            if (quest.requires.dungeonCleared) {
                expect(
                    getDungeonById(quest.requires.dungeonCleared),
                    `${quest.id} prereq dungeon`,
                ).toBeDefined();
            }
            if (quest.requires.quest) {
                expect(getStoryQuest(quest.requires.quest), `${quest.id} prereq quest`).toBeDefined();
            }
            if (quest.reward.item) {
                expect(ITEM_REGISTRY[quest.reward.item], `${quest.id} reward item`).toBeDefined();
            }
            if (quest.mission.type === 'find-item' || quest.mission.type === 'deliver-item') {
                expect(
                    ITEM_REGISTRY[quest.mission.target ?? ''],
                    `${quest.id} mission item`,
                ).toBeDefined();
            }
            expect(quest.intro.length).toBeGreaterThanOrEqual(1);
            expect(quest.outro.length).toBeGreaterThanOrEqual(1);
            expect(quest.setsFlags.length).toBeGreaterThanOrEqual(1);
        }
        expect(new Set(STORY_QUESTS.map(q => q.id)).size).toBe(STORY_QUESTS.length);
    });

    it('converts to schema-valid runtime missions', () => {
        for (const quest of STORY_QUESTS) {
            const mission = storyQuestToMission(quest);
            expect(() => MissionSchema.parse(mission)).not.toThrow();
            expect(mission.kind).toBe('story');
            expect(mission.id).toBe(`story-${quest.id}`);
        }
    });

    it('gates availability on cleared dungeons, rank, and prior quests', () => {
        const base = {
            clearedIds: [] as string[],
            rankTier: 1,
            storyFlags: {},
            claimedQuestIds: [] as string[],
            acceptedQuestIds: [] as string[],
        };
        expect(availableStoryQuests(base)).toEqual([]);

        // Clearing Tiny Woods surfaces the first Whismur quest only
        const afterTinyWoods = availableStoryQuests({ ...base, clearedIds: ['tiny-woods'] });
        expect(afterTinyWoods.map(q => q.id)).toEqual(['whismur-lost-sibling']);

        // Its sequel needs BOTH the prior quest claimed and Frosty Forest cleared
        const sequelLocked = availableStoryQuests({
            ...base,
            clearedIds: ['tiny-woods', 'frosty-forest'],
        });
        expect(sequelLocked.map(q => q.id)).not.toContain('whismur-frosty-echo');
        const sequelOpen = availableStoryQuests({
            ...base,
            clearedIds: ['tiny-woods', 'frosty-forest'],
            claimedQuestIds: ['whismur-lost-sibling'],
        });
        expect(sequelOpen.map(q => q.id)).toContain('whismur-frosty-echo');

        // Flags also satisfy quest prereqs (restored saves without mission docs)
        const viaFlags = availableStoryQuests({
            ...base,
            clearedIds: ['tiny-woods', 'frosty-forest'],
            storyFlags: { whismur_arc_started: true },
        });
        expect(viaFlags.map(q => q.id)).toContain('whismur-frosty-echo');
    });

    it('hides accepted and claimed quests, enforces rank tiers', () => {
        const input = {
            clearedIds: ['mt-blaze'],
            rankTier: 1,
            storyFlags: {},
            claimedQuestIds: [],
            acceptedQuestIds: [],
        };
        // torchic-blaze-walk needs rank tier 2
        expect(availableStoryQuests(input).map(q => q.id)).not.toContain('torchic-blaze-walk');
        expect(
            availableStoryQuests({ ...input, rankTier: 2 }).map(q => q.id),
        ).toContain('torchic-blaze-walk');
        expect(
            availableStoryQuests({
                ...input,
                rankTier: 2,
                acceptedQuestIds: ['torchic-blaze-walk'],
            }).map(q => q.id),
        ).not.toContain('torchic-blaze-walk');
    });
});
