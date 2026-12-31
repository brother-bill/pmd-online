import type { AmbienceId } from '../../../core/services/ambience/ambience-registry';
import { AMBIENCE_BGM, BOSS_ENDING_BGM, STORY_BGM, STORY_SCORE_BGM } from '../../../shared/config/music-registry';

/**
 * The story score (owner R20, 2026-11-28): which music every town story
 * point plays, and why.
 *
 * Before this table no beat named a track. A cutscene reached music only
 * through its host's callbacks, so most of them kept whatever the map was
 * playing, and the owner heard the square's theme under Chime's betrayal
 * (A3-3b, "A recurring theme for not the right music being played"). Now
 * every built beat whose home is the square, a station or a town district
 * has a row (`story-score.config.spec.ts`), and each row is a choice:
 *
 * - `track`: a library track from the scene's first line. The district
 *   runner (`DistrictScene.runStoryScene`) plays it when the beat's scene
 *   starts and gives the map its own track back when the scene ends.
 * - `silence`: no music from the first line, optionally over an ambient
 *   bed (`ambience-registry.ts`) the runner holds for the scene.
 * - `map`: the map's own track plays on, on purpose (a piece of town
 *   business the town's theme is the right bed for).
 * - `scene`: the scene plays its own music, or none (`plays` lists what it
 *   plays, for the Music page).
 *
 * Any row may name a `cue`: the track the scene's own cue
 * (`playScoreCue`, `playEveningTheme`) brings in at its moment, mid-scene.
 * Without one, the cue keeps a `track` row's opening and does nothing
 * otherwise.
 *
 * Any row may also hold an `ambience` bed for the scene (doc 70 §11, doc 71
 * §12: the place's sound under the scene). Under `silence` it is all there
 * is; under a track it is a PURE loop (a registry row with no `music` of its
 * own, so it can never replace the row's track), and `AmbienceService`
 * ducks it under the music (owner 2026-11-28: ambience "quiet/subtle
 * underneath" a scene's music). A bed whose loop is not shipped is silent.
 *
 * Every track was chosen from the owner's listening pass
 * (`shared/config/music-vibes.data.json`, read through `music-catalog.ts`)
 * by the owner's tags and notes, not by title, and `why` quotes the note
 * that justifies it. The rules the spec holds: no track is the choice of
 * more than three story points, every one of the owner's favorites is used
 * at least once (here, or as the guardians' shared fight theme), and
 * favorites are used more often than other tracks.
 *
 * Beats whose home is a dungeon floor keep their own score (each boss's
 * own arrival, fight and after-battle tracks in `BOSS_INTRO_BGM`,
 * `BOSS_FIGHT_BGM` and `BOSS_OUTRO_BGM`, else `BOSS_CUTSCENE_BGM`, and
 * the keeper scenes' cues); the beach's cold open and the
 * home's arrival are their own scenes' (`BeachIntroScene`, `PlotScene`).
 */
export type StoryScore = StoryScoreBase &
    (
        | { readonly kind: 'track'; readonly track: string }
        | { readonly kind: 'silence' }
        | { readonly kind: 'map' }
        | { readonly kind: 'scene'; readonly plays: readonly string[] }
    );

interface StoryScoreBase {
    /** The track the scene's own cue brings in mid-scene. */
    readonly cue?: string;
    /** The place's bed under the scene (`ambience-registry.ts`); a pure loop under any music. */
    readonly ambience?: AmbienceId;
    readonly why: string;
}

/** Beat id → its score. Order is story order, nothing more. */
export const STORY_SCORE: Readonly<Record<string, StoryScore>> = {
    // ─── Act 1 and the square's own beats ───
    'act1.tutorial': {
        kind: 'track',
        track: STORY_SCORE_BGM.dangerTrouble,
        why: 'A parent asking the team to find a lost child: "Really concerning vibe, nice song +1".',
    },
    'act1.alakazam-sighting': {
        kind: 'scene',
        plays: [STORY_BGM.teamCharm],
        why: 'Team Alakazam walk in on their own sting: Team Charm\'s theme, "good as a recurring theme for a group of pokemon".',
    },
    'act1.guild-induction': {
        kind: 'track',
        track: STORY_SCORE_BGM.guildmaster,
        why: 'Ampharos inducts the team: "play this silly song for a certain character that appears a lot in the story".',
    },
    'act1.vignette-bell': {
        kind: 'map',
        cue: STORY_BGM.endOfDay,
        why: 'The evening hill: the square\'s theme until the pair sit down, then "At the End of the Day" (owner: cheerful, calm, hopeful; a night and rest track).',
    },
    'square.charter': {
        kind: 'map',
        why: 'Kangaskhan and the founding ledger: town paperwork, and the square\'s own theme is its bed.',
    },
    'square.chat-intro': {
        kind: 'track',
        track: STORY_SCORE_BGM.guildmaster,
        why: 'Ampharos hands over the Quick Chat words at the guild desk, the morning after the induction: the Guildmaster\'s own theme again, "play this silly song for a certain character that appears a lot in the story". It was the square\'s theme.',
    },
    'square.plot': {
        kind: 'map',
        why: 'Persian grants the west-road plot: a bit of town business, on the square\'s theme.',
    },
    'square.pond': {
        kind: 'scene',
        plays: [AMBIENCE_BGM.landingSea],
        why: 'Whiscash opens his pond at the Landing: the harbor theme gives way to the beach\'s own song as the sea gets its color back.',
    },
    'square.yard': {
        kind: 'map',
        why: 'Munchlax opens the Play Yard: the Guild Grounds\' theme is the yard\'s.',
    },
    'square.post-intro': {
        kind: 'map',
        why: 'Pelipper introduces the Trade Post at the post office\'s counter: the Guild Grounds\' theme, which the room plays.',
    },

    // ─── Act 2 ───
    'act2.sea-sound': {
        kind: 'scene',
        plays: [AMBIENCE_BGM.landingSea],
        why: 'The first time the sea is heard: the waves come in under the beach\'s song, which plays on from the arrival.',
    },
    'act2.team-alakazam': {
        kind: 'scene',
        plays: [STORY_BGM.teamCharm],
        why: 'Team Alakazam again, on their sting: Team Charm\'s theme, "good as a recurring theme for a group of pokemon".',
    },
    'act2.jirachi-day-1': {
        kind: 'track',
        track: STORY_SCORE_BGM.finalIsland,
        why: 'A star comes down at night onto the crossroads stone: "twinkle, windy ambience".',
    },
    'act2.saltlight': {
        kind: 'track',
        track: STORY_SCORE_BGM.legendaryIsland,
        why: 'Lanturn relights the lighthouse at dusk: "piano, wind, and coast water splash ambience".',
    },
    'act2.cafe-visitor': {
        kind: 'track',
        track: STORY_SCORE_BGM.sympathy,
        why: 'Latias at the café, asking after her brother who has not come back (owner: bittersweet, hopeful; heartfelt).',
    },
    'act2.rascal-heist': {
        kind: 'track',
        track: STORY_SCORE_BGM.teamSkull,
        why: 'Team Rascal steal the Soul Dew in the rain: "silly villains theme song". It was the evening theme.',
    },
    'act2.rascal-chase': {
        kind: 'track',
        track: STORY_SCORE_BGM.mtThunderBlue,
        why: 'After them? The chase offer (owner: adventurous, playful, dramatic, epic, tense; "nice song +1").',
    },
    'act2.two-weathers': {
        kind: 'track',
        track: STORY_SCORE_BGM.stormySea,
        why: 'Rain and sun take turns and "the sea and the land are not talking" (owner: eerie, tense, a sea track; "nice song +1").',
    },
    'act2.clash': {
        kind: 'track',
        track: STORY_SCORE_BGM.palkiasOnslaught,
        cue: STORY_SCORE_BGM.skyTower,
        why: 'Groudon and Kyogre fight across the painting; owner: "should be much more dramatic". A legendary battle (dramatic, epic, tense; "nice song +1"), and Rayquaza comes down on its own climb, Sky Tower ("nice song +1"). It was the evening theme.',
    },
    'act2.jirachi-day-2': {
        kind: 'track',
        track: STORY_SCORE_BGM.kecleonShopDx,
        why: 'Green Kecleon wishes his brother\'s shop would close: "silly shopkeeper".',
    },
    'act2.jirachi-day-3': {
        kind: 'track',
        track: STORY_SCORE_BGM.puzzling,
        why: 'Jirachi looks at Chime, pulls a face and goes back to sleep: the first clue, played as comedy (owner: calm, mysterious; reveal, comedy).',
    },
    'act2.jirachi-day-4': {
        kind: 'track',
        track: STORY_SCORE_BGM.sacredShrine,
        why: 'The first Lantern Festival, names of forgotten things set on the water: a rite, and doc 68 asks for the calmest track. The owner\'s original "slow reverent shrine theme" (sacred), which plays nowhere else in town. It was Time Gear (Remix), which still carries day 6 and Two seats, and the evening theme before that.',
    },
    'act2.jirachi-day-5': {
        kind: 'track',
        track: STORY_SCORE_BGM.legendOfNinetales,
        why: 'Whiscash wishes for the name of a friend from his youth and gets one letter: "storytelling vibe".',
    },
    'act2.jirachi-day-6': {
        kind: 'track',
        track: STORY_SCORE_BGM.timeGearRemix,
        why: 'The Partner almost wishes, foreshadowing by pondering: "great song to play when revealing plot/storytelling. Can be a recurring song". It was the evening theme.',
    },
    'act2.old-well': {
        kind: 'track',
        track: STORY_BGM.duskBeach,
        why: 'The act\'s long two-person scene: "If I could go back to that night". The beach at dusk where they met (owner: "relaxing, thought provoking"). It was the evening theme.',
    },
    'act2.epilogue.kecleon-dinner': {
        kind: 'track',
        track: STORY_SCORE_BGM.kecleonShopEos,
        why: 'Dinner with the Kecleon brothers, paying off Jirachi\'s day 2: the other shopkeepers\' theme (owner: cheerful, playful; town).',
    },
    'act2.epilogue.saltlight': {
        kind: 'track',
        track: STORY_SCORE_BGM.memoriesReturned,
        why: 'Ampharos and Lanturn light the lighthouse together, the Act 2 epilogue: "closing cutscene music for an act/nostalgic".',
    },

    // ─── Act 3 ───
    'act3.square-skips': {
        kind: 'track',
        track: STORY_SCORE_BGM.sawSomethingAgain,
        ambience: 'clocks-out-of-step',
        why: 'The day cycle stutters and the brothers swap counters: "thought provoking and spooky dialogue ambience".',
    },
    'act3.briefing': {
        kind: 'scene',
        plays: [STORY_BGM.teamCharm],
        cue: STORY_SCORE_BGM.worldCalamity,
        why: 'Team Alakazam walk in on their sting; as the map unrolls and the Refrain is named, "nice song +1 for dialogue" (World Calamity).',
    },
    'act3.halfturn': {
        kind: 'track',
        track: STORY_SCORE_BGM.buriedRelic,
        ambience: 'halfturn-river',
        why: 'The ferry arrives before it leaves and Slowpoke is early: a new region, told as comedy (owner: cheerful, playful, adventurous, dramatic; "nice song +1").',
    },
    'act3.offer': {
        kind: 'track',
        track: STORY_SCORE_BGM.atTheEndOfTheRoad,
        cue: BOSS_ENDING_BGM.goodnight,
        why: 'The Hour Before, from the first line: two Keepers quarrel over one town\'s hour and room, and the lane turns out to be Evensong. "Dialogue music/plot line reveal" (eerie, mysterious, dramatic; legendary), the theme Palkia folds the rooms to (A3-1c) and Mesprit hears "I wished" to (A2-5b). Owner, 2026-11-29: "no appropriate music is being played in this scene for a lot of the early dialogue" (it was silence, doc 70\'s "Music: none while they argue", and the square\'s theme before that). The tower plays the evening song ("Goodnight") as the door of dusk opens; it stops mid-phrase when the door shuts, and the opening comes back under the hold.',
    },
    'act3.long-walk': {
        kind: 'track',
        track: STORY_SCORE_BGM.mtFreeze,
        why: 'The long walk up to the waystation at dusk (owner: adventurous, mysterious, lonely, calm; "nice song +1").',
    },
    'act3.empty-post': {
        kind: 'track',
        track: STORY_SCORE_BGM.dangerTrouble,
        why: 'The party post has no Chimecho at it for the first time: "Really concerning vibe, nice song +1".',
    },
    'act3.stash': {
        kind: 'track',
        track: STORY_SCORE_BGM.powerOfDarkness,
        why: 'The shelves, and what they say about Chime; owner: "the music is the hub world music and isn\'t fitting at all". "Good betrayal music or clever villain theme".',
    },
    'act3.soul-dew': {
        kind: 'track',
        track: STORY_SCORE_BGM.timeOfReunion,
        why: 'The Soul Dew comes home to Latias, and Latios is in the chair (owner: calm, bittersweet, hopeful, triumphant).',
    },
    'act3.chime': {
        kind: 'track',
        track: STORY_SCORE_BGM.mtThunderDx,
        why: 'The offer to climb to the waystation bell (owner: epic, tense, adventurous, hopeful; "nice song +1").',
    },
    'act3.nib': {
        kind: 'track',
        track: STORY_SCORE_BGM.theOtherSide,
        why: 'Nib on the top shelf after the graypatch, who wrote everybody\'s name but its own; owner: "It would be nice if music … helped add more detail". "Thought provoking dialogue ambience" (calm, eerie, sad, lonely).',
    },
    'act3.return-to-sender': {
        kind: 'track',
        track: STORY_SCORE_BGM.friendAreaSwamp,
        why: 'The stash goes home a keepsake at a time, and Whiscash gets half a name (owner: cozy, cheerful, adventurous; "nice song +1").',
    },
    'act3.worst-oath': {
        kind: 'track',
        track: STORY_SCORE_BGM.teamSkull,
        why: 'Team Rascal take the lamp oath at the guild desk: their theme, "silly villains theme song".',
    },
    'act3.grief-talk': {
        kind: 'track',
        track: STORY_BGM.fartherAway,
        why: 'The grief talk at night, doc 13\'s vignette 4: Lugia\'s Refrain, grief\'s leitmotif since A1-9 (owner: sad, bittersweet; "nice song +1").',
    },
    'act3.the-road-north': {
        kind: 'track',
        track: STORY_SCORE_BGM.greatCanyonDx,
        ambience: 'observatory-snow',
        why: 'The Observatory\'s map wall, both dragon doors opening (owner: adventurous, mysterious, dramatic, epic; legendary, reveal; "nice song +1").',
    },
    'act3.charizard-goes': {
        kind: 'track',
        track: STORY_SCORE_BGM.greatCanyonBlue,
        ambience: 'observatory-snow',
        why: 'Charizard leaves at dawn, "I\'m not staying to watch" (owner: hopeful, dramatic, calm, bittersweet; heartfelt; "nice song +1").',
    },
    'act3.map': {
        kind: 'track',
        track: STORY_SCORE_BGM.worldCalamity,
        cue: STORY_SCORE_BGM.seaOfTime,
        why: 'Alakazam\'s loss on the summit. From the first line the theme he named the Refrain over in A3-0b, "nice song +1 for dialogue" (owner: tense, dramatic, sad, bittersweet), until he hands over the map: "a tragedy in the works, a dramatic sacrifice or farewell". Owner 2026-11-29: the farewell "is good though, just before that part is not good" (it was the windy ambience bed, and before that the square\'s theme).',
    },
    'act3.epilogue.charizard-letter': {
        kind: 'track',
        track: STORY_SCORE_BGM.greatCanyonBlue,
        why: 'Charizard\'s letter on the board, the morning after: his departure theme again (owner: hopeful, calm, bittersweet; heartfelt; "nice song +1").',
    },
    'act3.epilogue.charter': {
        kind: 'track',
        track: STORY_SCORE_BGM.goofy,
        why: 'The overdue charter settled at Persian\'s bank: town comedy (owner: playful, cheerful).',
    },

    // ─── Act 4 and the epilogue ───
    'act4.two-seats': {
        kind: 'track',
        track: STORY_SCORE_BGM.timeGearRemix,
        why: 'Tyranitar alone on the stone, and the margin note on the map: "great song to play when revealing plot/storytelling. Can be a recurring song".',
    },
    'act4.harrowfield': {
        kind: 'track',
        track: STORY_SCORE_BGM.dream,
        ambience: 'barley-wind',
        why: 'Harrowfield and the shrine carrot Calyrex reads: "dreamlike/thought provoking" (sacred).',
    },
    'act4.hold-it': {
        kind: 'track',
        track: STORY_SCORE_BGM.runAwayFugitives,
        why: 'The hill at night, "Hold it for me" (owner: sad, bittersweet, hopeful, lonely; farewell, heartfelt; "nice song +1"). It was the evening theme.',
    },
    'act4.lastlight': {
        kind: 'track',
        track: STORY_SCORE_BGM.mtBlaze,
        ambience: 'lastlight-cliff',
        why: 'The farthest lamp and Kirlia\'s board (owner: adventurous, mysterious, dramatic, hopeful; reveal; "nice song +1").',
    },
    'act4.masks': {
        kind: 'track',
        track: STORY_SCORE_BGM.blizzardIsland,
        why: 'Kirlia sends the team to the ogre\'s forest (owner: adventurous, tense, mysterious, playful; "nice song +1").',
    },
    'act4.festival': {
        kind: 'track',
        track: STORY_BGM.fartherAway,
        why: 'The last Lantern Festival; owner: "music needs to be more emotional". Grief\'s leitmotif for the forgotten names on the water (owner: sad, bittersweet, dramatic; "nice song +1"). It was the evening theme.',
    },
    'act4.walk': {
        kind: 'track',
        track: STORY_SCORE_BGM.springCave,
        ambience: 'crowd-cobbles',
        why: 'The walk to the Chasm\'s gate (owner: adventurous, mysterious, tense; "nice song +1").',
    },
    'act4.unbinding': {
        kind: 'scene',
        plays: [BOSS_ENDING_BGM.dontEverForget],
        why: 'Played on the Chasm\'s last floor by Pecharunt\'s scene: "a final farewell, use sparingly, in hard hitting emotional moments".',
    },
    'act4.farewell': {
        kind: 'scene',
        plays: [],
        why: 'Played straight on from the unbinding, in silence: doc 13 §12 rule 7, no jokes, and no music under the goodbye.',
    },
    'act4.three-seats': {
        kind: 'track',
        track: BOSS_ENDING_BGM.epilogueTheme,
        why: 'Mid-credits on the hill: the credits\' own second half carries on (owner: calm, cozy, bittersweet, hopeful, triumphant).',
    },
    'act4.return': {
        kind: 'track',
        track: STORY_SCORE_BGM.timeGearRemix,
        cue: BOSS_ENDING_BGM.wishForPeace,
        ambience: 'well-voices',
        why: 'The Return, Act 4\'s last scene. From the first line, the voices out of the well at dusk: "great song to play when revealing plot/storytelling" (owner: bittersweet, lonely, calm, mysterious; favorite). Until 2026-11-29 the opening played over the square\'s theme (act-end check, owner playtest: music from the first line). At the bell from the hill path the cue: "A remix of 161, Farther Away…", grief\'s leitmotif turned hopeful.',
    },
    'epilogue.names': {
        kind: 'track',
        track: STORY_SCORE_BGM.timeRestored,
        why: 'Nib\'s name back, said out loud (owner: calm, cheerful, bittersweet, hopeful; heartfelt).',
    },
    'epilogue.post': {
        kind: 'track',
        track: STORY_SCORE_BGM.aftermath,
        why: 'Chime asks for the party post back (owner: calm, bittersweet, hopeful, triumphant).',
    },
    'epilogue.evensong': {
        kind: 'track',
        track: STORY_BGM.endOfDay,
        cue: BOSS_ENDING_BGM.goodnight,
        ambience: 'evensong-evening',
        why: 'The Partner\'s town at dusk, the lamps lit door by door: from the first line the evening theme, the end of a day (owner: cheerful, calm, hopeful). Until 2026-11-29 the opening played over the square\'s theme (act-end check, owner playtest: music from the first line). At the step onto the lane the cue: the evening song from its own tower, "Goodnight", the cue A3-2a first played (doc 71 A4-7c).',
    },
    'epilogue.well': {
        kind: 'track',
        track: STORY_SCORE_BGM.benevolentSpirit,
        why: 'Ho-Oh\'s cracked bell at the Old Well (owner: mysterious, epic, bittersweet, lonely, sacred).',
    },
};

/** The score for `beat`, or undefined for a beat with no row (a dungeon floor's, or none). */
export function storyScore(beat: string): StoryScore | undefined {
    return Object.hasOwn(STORY_SCORE, beat) ? STORY_SCORE[beat] : undefined;
}

/**
 * The track a scene's own music cue plays (`playScoreCue`): the row's `cue`,
 * else a `track` row's opening (already playing, so the cue changes
 * nothing), else null (the cue does nothing). With no beat, or a beat with
 * no row, the evening theme every cue played before the score existed.
 * `rowOf` is the table's lookup (a district runner's, `storyScoreRow`).
 */
export function storyScoreCue(beat: string | null, rowOf: (beat: string) => StoryScore | undefined = storyScore): string | null {
    const row = beat === null ? undefined : rowOf(beat);
    if (!row) return STORY_BGM.endOfDay;
    return row.cue ?? (row.kind === 'track' ? row.track : null);
}

/** Every track a row names: its opening, its cue and what its scene plays. */
export function storyScoreTracks(score: StoryScore): readonly string[] {
    const tracks: string[] = [];
    if (score.kind === 'track') tracks.push(score.track);
    if (score.kind === 'scene') tracks.push(...score.plays);
    if (score.cue) tracks.push(score.cue);
    return [...new Set(tracks)];
}

/**
 * Track id → the beats whose scenes play it, in story order: where each
 * track is used, for the Music page. An ambient bed's track is not here
 * (`ambience-registry.ts` names it).
 */
export const STORY_SCORE_USES: ReadonlyMap<string, readonly string[]> = (() => {
    const uses = new Map<string, string[]>();
    for (const [beat, score] of Object.entries(STORY_SCORE)) {
        for (const track of storyScoreTracks(score)) {
            const list = uses.get(track) ?? [];
            list.push(beat);
            uses.set(track, list);
        }
    }
    return uses;
})();

/**
 * The story points the owner named as wrong or weak music (R20), each with
 * the owner's words. The rows above fixed every one with the best existing
 * track; the Dev tools Music page marks the tracks they play now, so the
 * owner can listen and say whether the fix fits. Beat id → the owner's note.
 */
export const STORY_SCORE_OWNER_FLAGGED: Readonly<Record<string, string>> = {
    'act2.clash':
        '"The cutscene where Groudon and Kyogre are animated on a backdrop, the music is not fitting at all. And should be much more dramatic."',
    'act3.stash':
        '"The scene where team rascal talks about Chime\'s betrayal in the room with the shelves, the music is the hub world music and isn\'t fitting at all. A recurring theme for not the right music being played"',
    'act3.nib': '"It would be nice if music, dialogue, and reactions from pokemon portraits helped add more detail"',
    'act4.festival': '"Lantern Festival #2, music needs to be more emotional"',
    'act2.epilogue.saltlight': "The lighthouse being lit forever (A2-5e), from the owner's playthrough.",
    'act3.map':
        '"Alakazam going grey, needs to be more dramatic, play better music (the song that plays dramatic and sad when alakazam disappears is good though, just before that part is not good)."',
};
