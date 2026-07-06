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

    // ─── Band 1: the roaming beasts arc (Raikou → Entei → Suicune) ───
    quest({
        id: 'beasts-thunder-relic',
        title: 'What the Storm Left Behind',
        requires: { dungeonCleared: 'lightning-field' },
        intro: [
            'Growlithe: "After the thunder beast ran, the whole field kept sparking…"',
            'Growlithe: "Grandpa says a charged relic fell out there. Fetch it before the scavengers do!"',
        ],
        outro: [
            'Growlithe: "It still crackles! Grandpa will cry — happy tears, promise."',
        ],
        mission: { type: 'find-item', dungeonId: 'lightning-field', targetFloor: 4, client: 'Growlithe', target: 'stun_seed' },
        reward: { money: 700, rp: 35 },
        setsFlags: ['beasts_arc_started'],
    }),
    quest({
        id: 'beasts-crater-rescue',
        title: 'Smoke over the Crater',
        requires: { quest: 'beasts-thunder-relic', dungeonCleared: 'deep-dark-crater' },
        intro: [
            'Growlithe: "Grandpa went to see where the flame beast slept — and hasn\'t come back!"',
            'Growlithe: "The crater still smoulders. Please, bring him home!"',
        ],
        outro: [
            'Arcanine: "Hrmph. I was FINE. …But the young ones did well to send you."',
            'Growlithe tackles his grandfather, sobbing happily into his mane.',
        ],
        mission: { type: 'rescue', dungeonId: 'deep-dark-crater', targetFloor: 4, client: 'Growlithe', target: 'Arcanine' },
        reward: { money: 900, rp: 45, item: 'rawst_berry' },
        setsFlags: ['beasts_arc_crater'],
    }),
    quest({
        id: 'beasts-north-wind',
        title: 'The Water That Purifies',
        requires: { quest: 'beasts-crater-rescue', dungeonCleared: 'northwind-field' },
        intro: [
            'Arcanine: "Three beasts ran from the tower fire. The last one purifies what it touches."',
            'Arcanine: "Carry this tainted spring water where the north wind blows. See what returns."',
        ],
        outro: [
            'The vial comes back crystal clear — and smells faintly of rain.',
            'Arcanine: "So the legends live. Guard that knowledge, young team."',
        ],
        mission: { type: 'deliver-item', dungeonId: 'northwind-field', targetFloor: 5, client: 'Arcanine', target: 'heal_seed' },
        reward: { money: 1200, rp: 55, item: 'max_elixir' },
        setsFlags: ['beasts_arc_done'],
    }),

    // ─── Band 2: the Aegis Cave cipher (Regirock → Regice → Registeel) ───
    quest({
        id: 'regi-cipher-rock',
        title: 'The Braille on the Wall',
        requires: { dungeonCleared: 'aegis-cave-rock', rankTier: 2 },
        intro: [
            'Baltoy: "The rock golem\'s chamber is covered in dot-script nobody can read…"',
            'Baltoy: "A rubbing stone went missing on the way out. Find it and the Ruin Scholars can begin!"',
        ],
        outro: [
            'Baltoy spins with excitement. "The first cipher line reads: SEALED WHEN THREE…"',
        ],
        mission: { type: 'find-item', dungeonId: 'aegis-cave-rock', targetFloor: 3, client: 'Baltoy', target: 'iron_thorn' },
        reward: { money: 1000, rp: 50 },
        setsFlags: ['regi_cipher_rock'],
    }),
    quest({
        id: 'regi-cipher-ice',
        title: 'A Scholar on Thin Ice',
        requires: { quest: 'regi-cipher-rock', dungeonCleared: 'aegis-cave-ice' },
        intro: [
            'Baltoy: "Elder Claydol insists on reading the ice chamber walls personally."',
            'Baltoy: "Please walk the Elder through — those floors freeze careless feet solid."',
        ],
        outro: [
            'Claydol: "…SEALED WHEN THREE STAND APART. The cipher continues. Marvelous."',
        ],
        mission: { type: 'escort', dungeonId: 'aegis-cave-ice', targetFloor: 4, client: 'Claydol' },
        reward: { money: 1400, rp: 60 },
        setsFlags: ['regi_cipher_ice'],
    }),
    quest({
        id: 'regi-cipher-steel',
        title: 'The Vault Robber',
        requires: { quest: 'regi-cipher-ice', dungeonCleared: 'aegis-cave-steel' },
        intro: [
            'Baltoy: "A thief is chiselling the steel chamber\'s dot-script off the walls to SELL it!"',
            'Baltoy: "Stop them before the third line is lost forever!"',
        ],
        outro: [
            'The recovered fragments read: …WAKE WHEN THREE STAND TOGETHER.',
            'Claydol: "Then the giant sleeping in the Concealed Ruins is no myth at all."',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'aegis-cave-steel', targetFloor: 4, client: 'Baltoy', target: 'Sableye' },
        reward: { money: 2000, rp: 80, item: 'iron' },
        setsFlags: ['regi_cipher_done'],
    }),
    quest({
        id: 'wish-maker-pilgrim',
        title: 'A Thousand-Year Wish',
        requires: { dungeonCleared: 'wish-cave', rankTier: 3 },
        intro: [
            'Shroomish: "They say the wish Pokémon wakes for only seven days in a thousand years."',
            'Shroomish: "My family has carried this offering for six generations. Deliver it to the deepest altar."',
        ],
        outro: [
            'The offering vanishes from the altar in a curl of starlight.',
            'Somewhere far below, something giggles in its sleep.',
        ],
        mission: { type: 'deliver-item', dungeonId: 'wish-cave', targetFloor: 5, client: 'Shroomish', target: 'apple_red' },
        reward: { money: 1800, rp: 70, item: 'joy_seed' },
        setsFlags: ['wish_delivered'],
    }),

    // ─── Band 3: time, space, and nightmares (Silver) ───
    quest({
        id: 'temporal-echo',
        title: 'The Second That Slipped',
        requires: { dungeonCleared: 'temporal-tower', rankTier: 4 },
        intro: [
            'Bronzor: "Since the tower fight, one second per day goes… missing. We measured."',
            'Bronzor: "A gear fragment must still lie on the upper floors. Retrieve it before time forgets us."',
        ],
        outro: [
            'The fragment hums like a heartbeat. The missing second returns that very night.',
        ],
        mission: { type: 'find-item', dungeonId: 'temporal-tower', targetFloor: 5, client: 'Bronzor', target: 'warp_seed' },
        reward: { money: 2600, rp: 90 },
        setsFlags: ['temporal_echo_fixed'],
    }),
    quest({
        id: 'nightmare-patient',
        title: 'The One Who Won\'t Wake',
        requires: { dungeonCleared: 'the-nightmare', rankTier: 4 },
        intro: [
            'Audino: "A patient of mine fell asleep nine days ago and cannot be woken."',
            'Audino: "The lunar Pokémon\'s feather could reach her dream — but she\'s trapped INSIDE it. Go in after her."',
        ],
        outro: [
            'The patient wakes mid-sentence, finishing a conversation nine days old.',
            'Audino: "Whatever you told her in there… thank you."',
        ],
        mission: { type: 'rescue', dungeonId: 'the-nightmare', targetFloor: 4, client: 'Audino', target: 'Munna' },
        reward: { money: 3000, rp: 100, item: 'sleep_seed' },
        setsFlags: ['nightmare_patient_saved'],
    }),
    quest({
        id: 'canyon-post',
        title: 'The Undeliverable Letter',
        requires: { dungeonCleared: 'great-canyon', rankTier: 4 },
        intro: [
            'Pelipper: "Postal regulation 7-C: no carrier may cross the Great Canyon in storm season."',
            'Pelipper: "This letter is forty years late. The recipient\'s grandchild waits at the far rim. Regulations say nothing about rescue teams."',
        ],
        outro: [
            'The grandchild reads the letter twice, laughs once, and cries for a while.',
            'Pelipper stamps the delivery log with tremendous dignity.',
        ],
        mission: { type: 'deliver-item', dungeonId: 'great-canyon', targetFloor: 5, client: 'Pelipper', target: 'chesto_berry' },
        reward: { money: 2200, rp: 85 },
        setsFlags: ['canyon_letter_delivered'],
    }),

    // ─── Band 4: the storm genies (Gold) ───
    quest({
        id: 'genie-stormfront',
        title: 'Two Storms, One Sky',
        requires: { dungeonCleared: 'amp-plains', rankTier: 5 },
        intro: [
            'Maractus: "Our rains come all at once now — the plains flood, then crack dry for weeks."',
            'Maractus: "A trickster rides the thunderhead whipping the storms wild. Drive it off!"',
        ],
        outro: [
            'The thunderhead breaks into honest, boring rain.',
            'Maractus dances. The whole village dances. It goes on for some time.',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'amp-plains', targetFloor: 5, client: 'Maractus', target: 'Pawniard' },
        reward: { money: 4500, rp: 110 },
        setsFlags: ['genie_storm_broken'],
    }),
    quest({
        id: 'genie-landsong',
        title: 'The Fertile Furrow',
        requires: { quest: 'genie-stormfront', dungeonCleared: 'northern-desert' },
        intro: [
            'Maractus: "An old farmer swears the land genie owes him a favor from before the desert WAS a desert."',
            'Maractus: "He means to collect. He is 96. Please make sure he survives the trip."',
        ],
        outro: [
            'Whatever passed between the farmer and the sands, he returns with a pocketful of rich black soil.',
            '"Told you," he says, and plants it.',
        ],
        mission: { type: 'escort', dungeonId: 'northern-desert', targetFloor: 5, client: 'Sunflora' },
        reward: { money: 5000, rp: 120, item: 'protein' },
        setsFlags: ['genie_debt_collected'],
    }),
    quest({
        id: 'tao-embers',
        title: 'Truth in the Ashes',
        requires: { dungeonCleared: 'wyvern-hill', rankTier: 5 },
        intro: [
            'Deino: "Gramps says our clan guarded a truth-flame for the white dragon, ages back."',
            'Deino: "The old shrine on Wyvern Hill should still hold its ember. I can\'t see, so… you look."',
        ],
        outro: [
            'The ember weighs nothing and warms everything.',
            'Deino holds it very carefully and promises to guard it "better than Gramps did, even."',
        ],
        mission: { type: 'find-item', dungeonId: 'wyvern-hill', targetFloor: 4, client: 'Deino', target: 'blast_seed' },
        reward: { money: 4000, rp: 110 },
        setsFlags: ['tao_ember_found'],
    }),

    // ─── Band 5+ seeds: island guardians and the moon (Ultra) ───
    quest({
        id: 'tapu-offering',
        title: 'The Guardian\'s Due',
        requires: { dungeonCleared: 'electric-maze', rankTier: 6 },
        intro: [
            'Oricorio: "The maze guardian expects its seasonal offering, and the village dancers are ALL sick."',
            'Oricorio: "Someone must carry the sweet offering to the maze heart. Mind the lightning. And the pride."',
        ],
        outro: [
            'Thunder rolls twice — the guardian\'s way of saying "acceptable."',
            'Oricorio: "Acceptable is the happiest it\'s been in years!"',
        ],
        mission: { type: 'deliver-item', dungeonId: 'electric-maze', targetFloor: 5, client: 'Oricorio', target: 'sitrus_berry' },
        reward: { money: 7000, rp: 130 },
        setsFlags: ['tapu_offering_made'],
    }),
    quest({
        id: 'moonlight-vigil',
        title: 'Vigil in the Courtyard',
        requires: { dungeonCleared: 'moonlit-courtyard', rankTier: 6 },
        intro: [
            'Lunatone: "An astronomer camped in the courtyard to sketch the moon beast\'s halo."',
            'Lunatone: "That was two moons ago. The courtyard does strange things to time. Retrieve them."',
        ],
        outro: [
            'The astronomer\'s sketchbook holds one drawing: a vast wing over a tiny, sleeping figure.',
            '"It watched over me the whole time," they whisper. "I just couldn\'t leave."',
        ],
        mission: { type: 'rescue', dungeonId: 'moonlit-courtyard', targetFloor: 5, client: 'Lunatone', target: 'Elgyem' },
        reward: { money: 8000, rp: 140, item: 'luminous_orb' },
        setsFlags: ['moonlight_vigil_done'],
    }),
    quest({
        id: 'ruin-treasures-warning',
        title: 'Four Sins, One Ledger',
        requires: { dungeonCleared: 'deep-dusk-forest', rankTier: 7 },
        intro: [
            'Absol appears without a sound, as it always does before disaster.',
            '"A ledger of old sins lies in the deep forest. The moss serpent draws power from every name in it."',
            '"Bring it to me unopened. Do not read it. Especially not the last page."',
        ],
        outro: [
            'Absol takes the ledger and walks into the fog.',
            'You did not read the last page. You are almost entirely sure you did not read the last page.',
        ],
        mission: { type: 'find-item', dungeonId: 'deep-dusk-forest', targetFloor: 5, client: 'Absol', target: 'doom_seed' },
        reward: { money: 10000, rp: 150, item: 'zinc' },
        setsFlags: ['ruin_ledger_recovered'],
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
