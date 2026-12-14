import {
    STORY_QUESTS,
    availableStoryQuests,
    getStoryQuest,
    storyBeatIds,
    storyQuestToMission,
    tutorialSettled,
    type StoryQuestDef,
} from './story-quests';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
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
            tutorialSettled: true,
            clearedIds: [] as string[],
            rankTier: 1,
            storyFlags: {},
            beats: new Set<string>(),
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

    it('offers nothing until the tutorial rescue is finished or skipped', () => {
        const input = {
            clearedIds: ['tiny-woods', 'mt-blaze'],
            unlockedIds: ['tiny-woods', 'mt-blaze'],
            rankTier: 5,
            storyFlags: {},
            beats: new Set<string>(),
            claimedQuestIds: [],
            acceptedQuestIds: [],
        };
        // The owner's 2026-10-17 save: woke on the beach, owes the plea. The
        // Whismur arc's Tiny Woods rescue is not a way round the tutorial.
        expect(availableStoryQuests({ ...input, tutorialSettled: false })).toEqual([]);
        expect(availableStoryQuests({ ...input, tutorialSettled: true }).map(q => q.id))
            .toContain('whismur-lost-sibling');
    });

    it('reads the tutorial as settled from its recorded beat, legacy records included', () => {
        expect(tutorialSettled(undefined)).toBe(false);
        expect(tutorialSettled({ v: 3, beats: { 'spine.act1.awakening': true } })).toBe(false);
        // Finished in the square, or skipped from the options menu: both
        // record the beat.
        expect(tutorialSettled({ v: 3, beats: { 'spine.act1.awakening': true, 'spine.act1.tutorial': true } })).toBe(true);
        // A record from before the tutorial existed is stamped on read, so a
        // returning player keeps every story quest.
        expect(tutorialSettled({ v: 2, beats: { 'spine.act1.awakening': true } })).toBe(true);
    });

    it('hides accepted and claimed quests, enforces rank tiers', () => {
        const input = {
            tutorialSettled: true,
            clearedIds: ['mt-blaze'],
            rankTier: 1,
            storyFlags: {},
            beats: new Set<string>(),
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

    describe('a beat requirement (requires.beat)', () => {
        // No shipped quest asks for a beat yet: the fixture is the catalog.
        const gated: StoryQuestDef = {
            ...STORY_QUESTS[0]!,
            id: 'fixture-beat-gated',
            titleKey: 'story.quest-title.fixture-beat-gated',
            requires: { beat: 'square.post-intro' },
            setsFlags: ['fixture_beat_gated'],
            setsBeat: 'quest.fixture-beat-gated',
        };
        const sequel: StoryQuestDef = {
            ...gated,
            id: 'fixture-beat-sequel',
            titleKey: 'story.quest-title.fixture-beat-sequel',
            requires: { beat: 'quest.fixture-beat-gated' },
            setsFlags: ['fixture_beat_sequel'],
            setsBeat: undefined,
        };
        const input = {
            tutorialSettled: true,
            clearedIds: [gated.mission.dungeonId],
            rankTier: 1,
            storyFlags: {},
            beats: new Set<string>(),
            claimedQuestIds: [] as string[],
            acceptedQuestIds: [] as string[],
        };
        const ids = (beats: readonly string[]) =>
            availableStoryQuests({ ...input, beats: new Set(beats) }, [gated, sequel]).map(q => q.id);

        it('hides the quest until its beat has played, and shows it once it has', () => {
            expect(ids([])).toEqual([]);
            expect(ids(['act1.tutorial'])).toEqual([]);
            expect(ids(['square.post-intro'])).toEqual(['fixture-beat-gated']);
        });

        it('opens a quest on the beat an earlier claim recorded (setsBeat)', () => {
            expect(ids(['square.post-intro', 'quest.fixture-beat-gated'])).toEqual([
                'fixture-beat-gated',
                'fixture-beat-sequel',
            ]);
        });

        it('reads the beats from a stored story record, without the spine prefix', () => {
            const beats = storyBeatIds({
                v: 3,
                beats: { 'spine.square.post-intro': true, 'spine.act1.awakening': false },
            });
            expect([...beats]).toEqual(['square.post-intro']);
            expect(ids([...beats])).toEqual(['fixture-beat-gated']);
            expect(storyBeatIds(undefined).size).toBe(0);
            // A record from before the tutorial is stamped on read, as
            // `tutorialSettled` reads it.
            expect(storyBeatIds({ v: 2, beats: { 'spine.act1.awakening': true } }).has('act1.tutorial')).toBe(true);
            // A record newer than this client is read as having no beats.
            expect(storyBeatIds({ v: 99, beats: 'unreadable' }).size).toBe(0);
        });
    });
});
