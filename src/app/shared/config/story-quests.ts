import type { Mission } from '@singularity/pmd-contracts';

/**
 * Hand-authored story questlines (design doc 05 §3), themed on the boss
 * lore established in doc 02 §4's mapping notes. Launch arcs cover the
 * early bands with seeds for the later ones; grow this file with content,
 * not code — the runtime below never needs to change for a new quest.
 */

export interface StoryQuestDef {
    id: string;
    title: string;
    /** Prerequisites — all must hold before the quest appears. */
    requires: {
        dungeonCleared?: string;
        rankTier?: number;
        quest?: string;
    };
    /** Shown when accepting (StoryTextDialog). */
    intro: string[];
    /** Shown when claiming the reward. */
    outro: string[];
    /** Objective payload — same runtime as daily missions (doc 05 §1). */
    mission: Pick<Mission, 'type' | 'dungeonId' | 'targetFloor' | 'client' | 'target'>;
    reward: { money: number; rp: number; item?: string };
    /** Profile story flags written on claim (doc 05 §3). */
    setsFlags: string[];
}

function quest(def: StoryQuestDef): StoryQuestDef {
    return def;
}

export const STORY_QUESTS: readonly StoryQuestDef[] = [
    // ─── Band 1: the Whismur siblings arc (Tiny Woods → Mt. Blaze) ───
    quest({
        id: 'whismur-lost-sibling',
        title: 'A Cry from Tiny Woods',
        requires: { dungeonCleared: 'tiny-woods' },
        intro: [
            'Whismur: "M-my little sibling wandered into Tiny Woods chasing a berry…"',
            'Whismur: "The Bidoof gang has been rowdy since you beat them. Please bring my sibling home!"',
        ],
        outro: [
            'Whismur: "You found them! Thank you, thank you!"',
            'The Whismur family cheers — word of your team is spreading.',
        ],
        mission: { type: 'rescue', dungeonId: 'tiny-woods', targetFloor: 3, client: 'Whismur', target: 'Whismur' },
        reward: { money: 300, rp: 20, item: 'oran_berry' },
        setsFlags: ['whismur_arc_started'],
    }),
    quest({
        id: 'whismur-frosty-echo',
        title: 'Echoes in the Frost',
        requires: { quest: 'whismur-lost-sibling', dungeonCleared: 'frosty-forest' },
        intro: [
            'Whismur: "My sibling swears they heard a giant bird sing over Frosty Forest…"',
            'Whismur: "Something shiny fell where it flew. Could you find it for us?"',
        ],
        outro: [
            'Whismur: "A feather-shaped charm! It’s beautiful…"',
            'Whismur: "Keep the finder’s fee — you’ve earned a friend for life."',
        ],
        mission: { type: 'find-item', dungeonId: 'frosty-forest', targetFloor: 4, client: 'Whismur', target: 'sitrus_berry' },
        reward: { money: 500, rp: 30 },
        setsFlags: ['whismur_arc_done'],
    }),

    // ─── Band 1: the rowdy rival gang (Mt. Thunder / Mt. Blaze) ───
    quest({
        id: 'poochyena-outlaw',
        title: 'The Storm Ridge Bandit',
        requires: { dungeonCleared: 'mt-thunder' },
        intro: [
            'Magnemite: "BZZT. An outlaw Poochyena robs travelers on Mt. Thunder. BZZT."',
            'Magnemite: "The Officer Magnezone Squad authorizes your team. Apprehend it!"',
        ],
        outro: [
            'Magnemite: "BZZT. Outlaw delivered. Justice ratio improving. BZZT."',
            'The bounty is yours — and the mountain paths feel safer already.',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'mt-thunder', targetFloor: 4, client: 'Magnemite', target: 'Poochyena' },
        reward: { money: 800, rp: 40 },
        setsFlags: ['magnezone_squad_intro'],
    }),
    quest({
        id: 'torchic-blaze-walk',
        title: 'Fledgling of the Flame',
        requires: { dungeonCleared: 'mt-blaze', rankTier: 2 },
        intro: [
            'Torchic: "I want to see the summit where Moltres blazed! But alone I’d roast…"',
            'Torchic: "Walk me up Mt. Blaze — I promise I won’t slow you down. Much."',
        ],
        outro: [
            'Torchic: "The summit! The cinders! I’ll remember this forever!"',
            'Torchic struts home twice as bright — your rank grows with the tale.',
        ],
        mission: { type: 'escort', dungeonId: 'mt-blaze', targetFloor: 4, client: 'Torchic' },
        reward: { money: 600, rp: 50, item: 'rawst_berry' },
        setsFlags: ['torchic_escorted'],
    }),

    // ─── Band 2: the lake guardians chain (Uxie → Mesprit → Azelf) ───
    quest({
        id: 'lake-guardians-1',
        title: 'The Fog of Memory',
        requires: { dungeonCleared: 'foggy-forest' },
        intro: [
            'A hush falls. Uxie’s voice curls through the fog…',
            '"Knowledge scattered when I fell. Recover what the forest took from me."',
        ],
        outro: [
            '"…Yes. This fragment remembers. The lakes are stirring."',
            '"My sibling of emotion waits beneath the sands. It will test you differently."',
        ],
        mission: { type: 'find-item', dungeonId: 'foggy-forest', targetFloor: 5, client: 'Uxie', target: 'wonder_orb' },
        reward: { money: 1200, rp: 60 },
        setsFlags: ['lake_guardian_uxie'],
    }),
    quest({
        id: 'lake-guardians-2',
        title: 'The Sands of Feeling',
        requires: { quest: 'lake-guardians-1', dungeonCleared: 'quicksand-cave' },
        intro: [
            'Mesprit’s laughter echoes off the dunes…',
            '"Emotion cannot be carried — only guarded. Bring my herald safely through the sand."',
        ],
        outro: [
            '"You guarded a stranger’s heart as your own. The last of us watches already."',
        ],
        mission: { type: 'escort', dungeonId: 'quicksand-cave', targetFloor: 4, client: 'Ralts' },
        reward: { money: 1500, rp: 70 },
        setsFlags: ['lake_guardian_mesprit'],
    }),
    quest({
        id: 'lake-guardians-3',
        title: 'The Will of the Crystal',
        requires: { quest: 'lake-guardians-2', dungeonCleared: 'crystal-crossing' },
        intro: [
            'Azelf does not whisper. Azelf challenges.',
            '"Willpower is proven, never spoken. An impostor wearing my likeness haunts the crossing. End it."',
        ],
        outro: [
            '"Proven. Knowledge, emotion, will — the trio acknowledges your team."',
            'Something tells you the lake guardians will answer if you ever call…',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'crystal-crossing', targetFloor: 5, client: 'Azelf', target: 'Sableye' },
        reward: { money: 2500, rp: 100, item: 'reviver_seed' },
        setsFlags: ['lake_guardian_azelf', 'lake_guardians_done'],
    }),

    // ─── Band 2 seed: the Cosmog line pays off at Solar Cave/Moonlit Courtyard ───
    quest({
        id: 'cosmog-first-light',
        title: 'A Speck of Stardust',
        requires: { dungeonCleared: 'sky-tower', rankTier: 3 },
        intro: [
            'Something tiny and gaseous bumps into your leader. "Pyuu…?"',
            'It seems lost — and it keeps drifting toward the old peak passes.',
            'Carry the little one up Sky Peak before something hungry finds it.',
        ],
        outro: [
            '"Pyuu!" The speck naps, safe. You have the strangest feeling it will grow…',
        ],
        mission: { type: 'escort', dungeonId: 'sky-peak-summit', targetFloor: 4, client: 'Cosmog' },
        reward: { money: 2000, rp: 80 },
        setsFlags: ['cosmog_found'],
    }),

    // ─── Late-band seeds: the Loyal Three ambush arc (Path dungeons) ───
    quest({
        id: 'loyal-three-rumor',
        title: 'Whispers on the Paths',
        requires: { dungeonCleared: 'rock-path', rankTier: 5 },
        intro: [
            'Kirlia: "Travelers vanish on the three Paths. Survivors describe masked bullies…"',
            'Kirlia: "Someone dropped this ransom note on Rock Path. Find who wrote it."',
        ],
        outro: [
            'The note’s author was an underling — but the masks it describes match old legends.',
            'Kirlia: "The Loyal Three… then Ogerpon’s forest is next. Be ready."',
        ],
        mission: { type: 'find-item', dungeonId: 'rock-path', targetFloor: 3, client: 'Kirlia', target: 'apple_red' },
        reward: { money: 4000, rp: 120 },
        setsFlags: ['loyal_three_rumor'],
    }),
    quest({
        id: 'loyal-three-hunt',
        title: 'Unmasking the Bully',
        requires: { quest: 'loyal-three-rumor', dungeonCleared: 'forest-path' },
        intro: [
            'Kirlia: "Their enforcer shakes down travelers on Forest Path in Okidogi’s name."',
            'Kirlia: "Defeat it, and the Paths breathe again."',
        ],
        outro: [
            'The enforcer flees toward Uproar Forest, mask cracked.',
            'Kirlia: "Ogerpon endures because of teams like yours. Thank you."',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'forest-path', targetFloor: 4, client: 'Kirlia', target: 'Krokorok' },
        reward: { money: 6000, rp: 150, item: 'joy_seed' },
        setsFlags: ['loyal_three_hunted'],
    }),
];

/** Quest availability (pure — spec'd): prereqs met, not yet claimed. */
export function availableStoryQuests(input: {
    clearedIds: readonly string[];
    rankTier: number;
    storyFlags: Record<string, boolean>;
    claimedQuestIds: readonly string[];
    acceptedQuestIds: readonly string[];
}): StoryQuestDef[] {
    const claimed = new Set(input.claimedQuestIds);
    const accepted = new Set(input.acceptedQuestIds);
    const flagFor = (questId: string) =>
        STORY_QUESTS.find(q => q.id === questId)?.setsFlags[0] ?? '';

    return STORY_QUESTS.filter(questDef => {
        if (claimed.has(questDef.id) || accepted.has(questDef.id)) return false;
        const r = questDef.requires;
        if (r.dungeonCleared && !input.clearedIds.includes(r.dungeonCleared)) return false;
        if (r.rankTier && input.rankTier < r.rankTier) return false;
        if (r.quest) {
            // A prerequisite quest counts once claimed (its first flag is set)
            const flag = flagFor(r.quest);
            if (!claimed.has(r.quest) && !(flag && input.storyFlags[flag])) return false;
        }
        return true;
    });
}

/** The story quest's mission payload as a runtime Mission (doc 05 §1). */
export function storyQuestToMission(questDef: StoryQuestDef): Mission {
    return {
        id: `story-${questDef.id}`,
        kind: 'story',
        type: questDef.mission.type,
        dungeonId: questDef.mission.dungeonId,
        targetFloor: questDef.mission.targetFloor,
        client: questDef.mission.client,
        target: questDef.mission.target,
        difficulty: Math.min(5, Math.max(1, Math.ceil(questDef.reward.rp / 40))) as 1 | 2 | 3 | 4 | 5,
        reward: questDef.reward,
    };
}

export function getStoryQuest(id: string): StoryQuestDef | undefined {
    return STORY_QUESTS.find(q => q.id === id);
}
