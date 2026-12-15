import {
    KECLEON_MESSAGES_OPENS,
    STORY_QUESTS,
    availableStoryQuests,
    getStoryQuest,
    storyBeatIds,
    storyQuestBoard,
    storyQuestClientVariant,
    storyQuestToMission,
    tutorialSettled,
    type StoryQuestDef,
} from './story-quests';
import { ACT2_CAMPAIGN } from '../lib/campaigns/act2.campaign';
import { KECLEON_CUSTOMER_GATE, KECLEON_MESSAGES_BEAT } from '../lib/campaigns/act2-epilogue.campaign';
import { jirachiDayBeat } from '../lib/jirachi-week';
import { TM_KECLEON_COAT } from '../../../shared/config/shops/kecleon-shop.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { MissionSchema } from '@singularity/pmd-contracts';
import { ACT4_BEATS } from '../lib/campaigns/act4.campaign';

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
        // A fixture catalog, so the rule is pinned apart from the shipped
        // quests (Kirlia's two, below, are the shipped use).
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

    // Doc 71 §15 item 16: Kirlia's two quests moved to Lastlight's own board,
    // and open from A4-2a (`act4.lastlight`) instead of rank tier 5.
    describe("a place's own board (StoryQuestDef.board)", () => {
        const KIRLIA = ['loyal-three-rumor', 'loyal-three-hunt'];
        const input = {
            tutorialSettled: true,
            clearedIds: [] as string[],
            unlockedIds: ['rock-path', 'forest-path', 'tiny-woods'],
            rankTier: 1,
            storyFlags: {},
            beats: new Set<string>([ACT4_BEATS.lastlight]),
            claimedQuestIds: [] as string[],
            acceptedQuestIds: [] as string[],
        };
        const ids = (over: Partial<typeof input> & { board?: 'square' | 'lastlight' }) =>
            availableStoryQuests({ ...input, ...over }).map(q => q.id);

        it('posts the Loyal Three pair on Lastlight, every other quest on the square', () => {
            for (const quest of STORY_QUESTS) {
                expect(storyQuestBoard(quest), quest.id).toBe(KIRLIA.includes(quest.id) ? 'lastlight' : 'square');
            }
        });

        it('opens the rumor on A4-2a, not on a rank, and keeps the shipped mission ids', () => {
            const rumor = getStoryQuest('loyal-three-rumor')!;
            expect(rumor.requires).toEqual({ beat: ACT4_BEATS.lastlight });
            expect(getStoryQuest('loyal-three-hunt')!.requires).toEqual({ quest: 'loyal-three-rumor' });
            expect(KIRLIA.map(id => storyQuestToMission(getStoryQuest(id)!).id)).toEqual([
                'story-loyal-three-rumor',
                'story-loyal-three-hunt',
            ]);
        });

        it('offers them on Lastlight once A4-2a has played, whatever the rank', () => {
            expect(ids({ board: 'lastlight', beats: new Set() })).toEqual([]);
            expect(ids({ board: 'lastlight', rankTier: 9, beats: new Set() })).toEqual([]);
            expect(ids({ board: 'lastlight' })).toEqual(['loyal-three-rumor']);
            expect(ids({ board: 'lastlight', claimedQuestIds: ['loyal-three-rumor'] })).toEqual(['loyal-three-hunt']);
            // A save that claimed the rumor before the move still opens the hunt.
            expect(ids({ board: 'lastlight', storyFlags: { loyal_three_rumor: true }, beats: new Set() })).toEqual([
                'loyal-three-hunt',
            ]);
        });

        it('never offers them on the square, which is also what the gate offers', () => {
            const everything = { rankTier: 99, claimedQuestIds: ['loyal-three-rumor'] };
            expect(ids(everything).some(id => KIRLIA.includes(id))).toBe(false);
            expect(ids({ ...everything, board: 'square' }).some(id => KIRLIA.includes(id))).toBe(false);
            // …and Lastlight's board offers nothing of the square's.
            expect(ids({ board: 'lastlight', rankTier: 99, clearedIds: ['tiny-woods'] })).toEqual(['loyal-three-rumor']);
        });

        it('takes a quest off its own board once accepted', () => {
            expect(ids({ board: 'lastlight', acceptedQuestIds: ['loyal-three-rumor'] })).toEqual([]);
        });
    });

    // Doc 68 §1 and §2.7 A2-5e: the Kecleon board quest (`kecleon-messages`),
    // a message carried out and the reply carried back. The second claim is
    // what the brothers' dinner waits on.
    describe('the Kecleon board quest (kecleon-messages)', () => {
        const LEGS = ['kecleon-messages-out', 'kecleon-messages-back'];
        const input = {
            tutorialSettled: true,
            clearedIds: [] as string[],
            unlockedIds: ['mt-thunder', 'tiny-woods'],
            rankTier: 1,
            storyFlags: {},
            beats: new Set<string>(),
            claimedQuestIds: [] as string[],
            acceptedQuestIds: [] as string[],
        };
        const legs = (over: Partial<typeof input>) =>
            availableStoryQuests({ ...input, ...over }).map(q => q.id).filter(id => LEGS.includes(id));

        it('is two deliver-item legs to a Kecleon, on the square, the second after the first', () => {
            const [out, back] = LEGS.map(id => getStoryQuest(id)!);
            for (const leg of [out, back]) {
                expect(leg.mission.type).toBe('deliver-item');
                expect(leg.mission.client).toBe('Kecleon');
                expect(storyQuestBoard(leg)).toBe('square');
            }
            expect(back.requires).toEqual({ quest: 'kecleon-messages-out' });
            expect(out.setsBeat).toBeUndefined();
            expect(back.setsBeat).toBe(KECLEON_MESSAGES_BEAT);
            expect(KECLEON_CUSTOMER_GATE).toEqual({ kind: 'beat', beat: back.setsBeat });
        });

        it("opens on Jirachi's day 2, a key Act 2 beat that always plays before the act card", () => {
            expect(KECLEON_MESSAGES_OPENS).toBe(jirachiDayBeat(2));
            expect(getStoryQuest('kecleon-messages-out')!.requires).toEqual({ beat: KECLEON_MESSAGES_OPENS });
            const day2 = ACT2_CAMPAIGN.beats.find(beat => beat.id === KECLEON_MESSAGES_OPENS)!;
            expect(day2.key).toBe(true);
            expect(day2.required).not.toBe(false);
            // After the trade post, before the act card: Act 2 opens only once
            // Act 1 is complete, which is long after the square's first doors.
            expect(ACT2_CAMPAIGN.gate).toEqual({ kind: 'beat', beat: 'act1.complete' });
        });

        it('offers the message from day 2, the reply once the message is claimed', () => {
            expect(legs({})).toEqual([]);
            expect(legs({ beats: new Set(['square.post-intro', jirachiDayBeat(1)]) })).toEqual([]);
            expect(legs({ beats: new Set([KECLEON_MESSAGES_OPENS]) })).toEqual(['kecleon-messages-out']);
            expect(legs({ beats: new Set([KECLEON_MESSAGES_OPENS]), acceptedQuestIds: ['kecleon-messages-out'] })).toEqual([]);
            expect(legs({ beats: new Set([KECLEON_MESSAGES_OPENS]), claimedQuestIds: ['kecleon-messages-out'] })).toEqual([
                'kecleon-messages-back',
            ]);
            expect(legs({ claimedQuestIds: LEGS })).toEqual([]);
        });

        it('dresses the purple brother in his own coat on his floor, and no other client', () => {
            const out = storyQuestToMission(getStoryQuest('kecleon-messages-out')!);
            const back = storyQuestToMission(getStoryQuest('kecleon-messages-back')!);
            expect(storyQuestClientVariant(out)).toEqual(TM_KECLEON_COAT);
            expect(storyQuestClientVariant(back)).toBeUndefined();
            expect(storyQuestClientVariant({ ...out, kind: 'daily' })).toBeUndefined();
            expect(STORY_QUESTS.filter(q => q.clientVariant).map(q => q.id)).toEqual(['kecleon-messages-out']);
        });
    });
});
