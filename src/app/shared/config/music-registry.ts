import { BALANCE } from './balance.config';
import type { DungeonDef, ThemeTag } from './dungeon-registry';

/**
 * BGM mapping over the CDN soundtrack library (`sound/<game>/<slug>.mp3`,
 * see sound/manifest.json — games: blue_rescue_team, explorers_of_sky,
 * rescue_team_dx). Tracks are referenced as `<game>/<slug>` without
 * extension; MusicService resolves the URL.
 *
 * Dungeon floors 1–5 loop one track for the whole dungeon (design
 * decision): explicit per-dungeon override first, then the first matching
 * themeTag.
 */

/**
 * A track id's path under the CDN root: `<game>/<slug>` becomes
 * `sound/<game>/<slug>.mp3`, an explicit `.mp3`/`.ogg` keeps its extension,
 * and a `feature/` screen theme stays where it is. The ONE place that rule
 * is spelled — MusicService streams from it and the title registry names
 * the intro film's song with it.
 */
export function musicTrackPath(track: string): string {
    const original = ORIGINAL_TRACK_FILES[track];
    if (original) return original;
    const file = track.endsWith('.mp3') || track.endsWith('.ogg') ? track : `${track}.mp3`;
    return file.startsWith('feature/') ? file : `sound/${file}`;
}

/**
 * The owner's original tracks (`original/<slug>`, owner 2026-11-29: "i liked
 * night-A and sacred-B"): made for this game with the owner's ElevenLabs
 * subscription, not ripped from a game's soundtrack, and leveled to the
 * library's loudness (-14.6 LUFS) before upload. 75 s each.
 *
 * Their files are spelled out in full, unlike the library's, for one reason:
 * the CDN's `sound/manifest.json` (which the attribution and the catalog
 * are checked against) has no `original` folder, so a static key is what
 * puts them under the asset-reference check (`scripts/assets/cdn-keys.json`,
 * `pnpm run test:asset-refs`). `musicTrackPath` reads them from here.
 */
const ORIGINAL_TRACK_FILES: Readonly<Record<string, string>> = {
    'original/night-town': 'sound/original/night-town.mp3',
    'original/sacred-shrine': 'sound/original/sacred-shrine.mp3',
};

/**
 * Night Town (original): a calm music-box night theme. The town's night bed:
 * the square and the base camp play it in the lighting clock's `night` phase
 * (`DistrictDescriptor.nightBgm`, `placeTrackAt`) instead of their own track.
 */
export const NIGHT_TOWN_BGM = 'original/night-town';

/** Sacred Shrine (original): a slow, reverent shrine theme (the story score's `sacredShrine`, and a Keeper's `pass`). */
const SACRED_SHRINE_BGM = 'original/sacred-shrine';

/** How a track crosses its own loop point when the file cannot (`MusicService`). */
export interface LoopSeam {
    /** The next pass starts this long before the file ends, and the ending pass fades out over it. */
    readonly leadMs: number;
    /** The next pass fades in over this long; 0 starts it at full level. */
    readonly fadeInMs: number;
}

/**
 * The loop seam of a track that cannot loop on its own (`BALANCE.musicLoop`),
 * or null for one the element's native loop carries. Both originals need one,
 * measured on the uploaded files (2026-11-29): Night Town ends mid-note on a
 * hard step into its first sample, a click on a native loop; Sacred Shrine
 * fades out over its last four seconds and ends in 0.6 s of silence, a
 * dip and a gap on a native loop.
 */
export function loopSeam(track: string): LoopSeam | null {
    if (track === NIGHT_TOWN_BGM) return BALANCE.musicLoop.nightTown;
    if (track === SACRED_SHRINE_BGM) return BALANCE.musicLoop.sacredShrine;
    return null;
}

export const HUB_BGM = 'rescue_team_dx/1-13-pokemon-square';

/**
 * The west-road plot / home scene (doc 22): the Rescue Team Base theme.
 *
 * Still the track for the interior overlay and for a terrain that somehow has
 * none; W5a gives each CAMP its own (below), because the ground the base
 * stands on changed and the music is part of the ground.
 */
export const PLOT_BGM = 'rescue_team_dx/1-10-rescue-team-base';

/**
 * The seven base terrains (doc 33 §2/§3, W5a).
 *
 * PMDO gives each camp a `music` map property — `Base Town.ogg`,
 * `Canyon Camp.ogg`, `Snow Camp.ogg` … — naming tracks the gamerip library
 * does not carry under those names. The translation is not a guess, though:
 * these maps ARE Red/Blue Rescue Team's **friend areas**, and the library
 * carries the friend-area themes verbatim. So `Base Town.ogg` over
 * `forest_camp` is Friend Area - Forest, and so on down the list.
 *
 * Every file below was checked live on the CDN (2026-09-15) — a track that
 * 404s is silence under a whole terrain, and `MusicService` has no way to
 * tell us.
 */
export const FOREST_BGM = 'blue_rescue_team/1-17-friend-area-forest';
export const CANYON_BGM = 'blue_rescue_team/1-18-friend-area-wilds';
export const CLIFF_BGM = 'blue_rescue_team/1-16-friend-area-steppe';
/** No friend area is a snowfield; DX's Rainbow Peak is the coldest calm we have. */
export const SNOW_BGM = 'rescue_team_dx/1-66-friend-area-rainbow-peak';
/** Shaymin's gracidea clearing — DX's Healing Forest, not RB's `Aftermath`. */
export const GARDEN_BGM = 'rescue_team_dx/1-75-friend-area-healing-forest';
/** The evolution pool: the friend area that is literally a pool. */
export const SPRING_BGM = 'blue_rescue_team/1-20-friend-area-pond';
export const CAVESTOP_BGM = 'blue_rescue_team/1-56-friend-area-caves';
/** A friend-area zone whose tags name none of the landscapes above (`zoneMusic`): the field. */
export const FIELD_BGM = 'blue_rescue_team/1-15-friend-area-field';

/**
 * The Guild Grounds — the town's north district (doc 32 §2, H2).
 *
 * A town mood that is NOT the square's: the guild tree-hut at the top of the
 * painting is the place, so the guild's own theme is what plays under it.
 * Verified on the CDN (`sound/explorers_of_sky/1-8-wigglytuff-s-guild.mp3`).
 */
export const NORTH_BGM = 'explorers_of_sky/1-8-wigglytuff-s-guild';

/**
 * The Landing — the town's south district (doc 32 §2, H3).
 *
 * A port with a ferry dock, a postmaster and the sea moving behind all of
 * it, so the track is EoS's own harbour theme: Pelipper Island is the game's
 * "somebody will carry this across the water for you" music, and Pelipper is
 * standing right there. Deliberately NOT `On the Beach at Dusk` — that one is
 * A1-1's, and a story beat's leitmotif playing on a shopping trip spends it
 * (doc 13 §12). Verified on the CDN
 * (`sound/explorers_of_sky/1-102-pelipper-island.mp3`, 62s).
 */
export const SOUTH_BGM = 'explorers_of_sky/1-102-pelipper-island';

/**
 * A place's music while its ambient bed is up (`ambience-registry.ts`,
 * owner 2026-11-28: "#5114 ticket ambient sound can use our new music
 * data"). Each is a track the owner's listening pass named as ambience
 * (`ambienceTracks` in `music-catalog.ts`), and it REPLACES the place's
 * own track while the bed is claimed, with the generated noise loop under
 * it.
 */
export const AMBIENCE_BGM = {
    /** The Landing once A2-0a has let the sea be heard: "water splashing on coast and wind ambience". */
    landingSea: 'rescue_team_dx/1-69-friend-area-southern-island',
    /** Whiscash Pond while it is up: "trickling river water ambience". */
    pondLake: 'rescue_team_dx/1-75-friend-area-healing-forest',
    /** The Vast Ice Mountain summit in A3-7e, "only the wind": "windy ambient music" (calm, tense, lonely). */
    summitWind: 'rescue_team_dx/1-66-friend-area-rainbow-peak',
} as const;

/**
 * The Stadium's club floor (doc 26 §10.4).
 *
 * The same track the rhythm chart is cut from, looping as room ambience: the
 * club IS the song, so anything else playing in there would be a second party
 * happening in the same room. Starting a run stops this and replays the track
 * from the top, un-looped, because a chart's timings are measured from the
 * first sample of the file.
 *
 * Lives under the `custom/` namespace on the CDN
 * (`sound/custom/stadium-rave.mp3`, 154.36s), which is already in
 * `sound/manifest.json`.
 */
export const CLUB_BGM = 'custom/stadium-rave';

/**
 * Spinda's Café (doc 45 D1, §16.1) — every restaurant row lives here (R12).
 *
 * The café's "home" music: the room between shifts — the lobby, and a run's
 * planning phase unless the radio has been turned. EoS's own café theme.
 */
export const RESTAURANT_LOBBY_BGM = 'explorers_of_sky/1-27-spinda-s-cafe';

/**
 * The day results (§1.4, §D1): EoS's job-clear theme. Played ONCE, not
 * looped — it is the day's "that went well" beat, and the room's own music
 * comes back after it.
 */
export const RESTAURANT_RESULTS_STING = 'explorers_of_sky/1-13-job-clear';

/** The results sting's length on the CDN (`1-13-job-clear.mp3`, 320 kbps, measured 2026-09-23). */
export const RESTAURANT_RESULTS_STING_SECONDS = 75;

/** A radio turn crossfades the outgoing track into the new one this fast (§16.1, R12). */
export const RESTAURANT_RADIO_CROSSFADE_MS = 400;

/**
 * A different song every day (§16.1): day N of a run plays row N, and a
 * one-day service plays row 1. Ten distinct tracks, none of them a bed the
 * town already plays under the player (`HUB_BGM`, `PLOT_BGM`, `NORTH_BGM`,
 * `SOUTH_BGM`), every one in `public/asset-attribution/audio.json`.
 *
 * The doc's candidate order, kept: it moves from bright (the opener) through
 * the town's shop, square and Treasure Town themes to the guild remix as the finale. Three
 * tunes appear twice in different games' arrangements — the Kecleon shop,
 * the square (the DX one is the hub's bed since 2026-10-27, so only Rescue
 * Team's is on the radio) and the field friend area — which is why the radio's titles
 * name the game (`story.restaurant.radio.track.*`).
 */
export const RESTAURANT_DAY_TRACKS: readonly string[] = [
    'explorers_of_sky/1-28-ludicolo-dance',
    'explorers_of_sky/1-25-kecleon-s-shop',
    'blue_rescue_team/1-14-pokemon-square',
    'rescue_team_dx/1-16-kecleon-shop',
    'explorers_of_sky/1-80-shaymin-village',
    'explorers_of_sky/1-14-treasure-town',
    'blue_rescue_team/1-15-friend-area-field',
    'blue_rescue_team/1-35-kecleon-shop',
    'rescue_team_dx/1-20-friend-area-field',
    'explorers_of_sky/1-11-wigglytuff-s-guild-remix',
];

/**
 * The radio's own shelf: the series' best-known tracks, on every run's
 * playlist after the ten day tracks and before the earned records, and the
 * head chef's song list between services. They are never a day's track, so
 * `dayTrack` and the record quests do not move.
 *
 * Reworked 2026-11-26 (owner: "can we pick more popular songs from the
 * Mystery Dungeon series?"): the main themes, the famous dungeon, boss and
 * legendary themes and the ending themes, from what the CDN already ships
 * (every one is a row of `public/asset-attribution/audio.json`). Dungeon and
 * boss themes are welcome now even where a dungeon plays them too; still
 * left out: the town's own beds (`HUB_BGM`, `PLOT_BGM`, `NORTH_BGM`,
 * `SOUTH_BGM`, the camps), a day track, a record or a second arrangement of
 * one (DX's Makuhita Dojo), which would give away a prize for free.
 *
 * In a café order: the calm towns and first dungeons, then the climbs, then
 * the big legendary and boss themes, the owner's two originals, and the
 * endings with the main theme to close the dial.
 *
 * The originals joined on 2026-11-29 (owner: "i liked night-A and sacred-B
 * if we wanted to keep those"). Night Town is the town's night bed as well;
 * the town-bed rule above is about the game rips' day themes, which the
 * player hears on every visit, while Night Town only plays after dark.
 */
export const RESTAURANT_RADIO_TRACKS: readonly string[] = [
    // Calm: a welcome, and the first dungeons.
    'explorers_of_sky/1-3-welcome-to-the-world-of-pokemon',
    'blue_rescue_team/1-9-happiness',
    'explorers_of_sky/1-5-beach-cave',
    'blue_rescue_team/1-7-tiny-woods',
    'explorers_of_sky/1-29-apple-woods',
    'explorers_of_sky/1-12-drenched-bluff',
    'explorers_of_sky/1-55-treeshroud-forest',
    'explorers_of_sky/1-43-crystal-cave',
    'explorers_of_sky/1-44-crystal-crossing',
    'explorers_of_sky/1-89-miracle-sea',
    // The climbs.
    'explorers_of_sky/1-40-northern-desert',
    'explorers_of_sky/1-30-craggy-coast',
    'explorers_of_sky/1-32-mt-horn',
    'blue_rescue_team/1-30-great-canyon',
    'blue_rescue_team/1-39-frosty-forest',
    'blue_rescue_team/1-28-mt-thunder',
    'blue_rescue_team/1-34-mt-blaze',
    'blue_rescue_team/1-58-buried-relic',
    'rescue_team_dx/1-82-oddity-cave-gates-to-infinity-medley',
    // The big themes.
    'explorers_of_sky/1-58-hidden-land',
    'explorers_of_sky/1-61-time-gear',
    'explorers_of_sky/1-62-through-the-sea-of-time',
    'explorers_of_sky/1-64-temporal-tower',
    'blue_rescue_team/1-48-sky-tower',
    'rescue_team_dx/1-55-rayquaza-s-domain',
    'explorers_of_sky/1-19-boss-battle',
    'blue_rescue_team/1-50-defy-the-legends-versus-legendary',
    'explorers_of_sky/1-68-dialga-s-fight-to-the-finish',
    // The owner's originals (2026-11-29): a quiet pair after the big themes.
    SACRED_SHRINE_BGM,
    NIGHT_TOWN_BGM,
    // The endings, and the main theme.
    'explorers_of_sky/1-70-don-t-ever-forget',
    'blue_rescue_team/1-54-time-of-reunion',
    'explorers_of_sky/1-76-ending-theme',
    'explorers_of_sky/1-1-pokemon-exploration-team-theme',
];

/**
 * The shelf before 2026-11-26, off every new playlist but still a track the
 * radio may play: a run saved before the rework carries them in its
 * checkpoint's playlist, and a peer on an older build still sends them.
 * Without this they would fall back to today's track on Continue.
 *
 * The Blizzard Island medley left this list on 2026-11-28: it is one of the
 * owner's favorites, which every run's playlist carries again
 * (`RESTAURANT_FAVORITE_TRACKS` in the café's `radio-track.ts`).
 */
export const RESTAURANT_RETIRED_RADIO_TRACKS: readonly string[] = [
    'explorers_of_sky/1-9-guildmaster-wigglytuff',
    'explorers_of_sky/1-79-do-your-best-as-always',
    'explorers_of_sky/1-83-sky-peak-prairie',
    'explorers_of_sky/1-101-marowak-dojo',
    'explorers_of_sky/1-110-a-fun-exploration',
    'explorers_of_sky/1-126-for-a-new-life',
    'explorers_of_sky/1-133-proud-accomplishment',
    'explorers_of_sky/1-136-in-the-morning-sun',
    'explorers_of_sky/1-137-a-new-world',
    'blue_rescue_team/1-19-friend-area-swamp',
    'blue_rescue_team/1-23-friend-area-lab',
    'blue_rescue_team/1-55-friend-area-oceanic',
    'blue_rescue_team/2-1-goofy-unused-1',
    'blue_rescue_team/2-2-training-unused-2',
    'rescue_team_dx/1-19-during-an-adventure',
    'rescue_team_dx/1-69-friend-area-southern-island',
    'rescue_team_dx/1-70-friend-area-final-island',
    'rescue_team_dx/1-74-friend-area-deep-sea-current',
    'rescue_team_dx/1-78-friend-area-stratos-lookout',
    'rescue_team_dx/1-79-friend-area-enclosed-island',
];

/**
 * Earnable records (§16.4): extend the radio's playlist beyond the ten day
 * tracks and the radio's own shelf, fixed
 * into a run at `start` from the host's save. The Stadium's rave is the joke
 * prize. Two of these are story leitmotifs (doc 13 §12) — on the radio they
 * are a player's own choice to play, never the room's default.
 */
export const RESTAURANT_RECORD_TRACKS: readonly string[] = [
    'explorers_of_sky/1-4-on-the-beach-at-dusk',
    'explorers_of_sky/1-45-at-the-end-of-the-day',
    'blue_rescue_team/1-24-makuhita-dojo',
    CLUB_BGM,
];

/**
 * The title menu: Rescue Team DX's "File Select" (owner's call, 2026-10-27).
 * Before that it was Explorers of Sky's "Top Menu Theme", which on
 * 2026-10-13 replaced `feature/main-menu/002-TopMenuTheme.mp3`, a YouTube
 * download whose uploader was the only credit it carried
 * (records/handoffs/2026-10-13-generated-art-and-unknown-licences.md).
 */
export const MENU_BGM = 'rescue_team_dx/1-3-file-select';

/**
 * Screen themes outside the `sound/` library: `feature/` paths resolve
 * against the CDN root (`musicTrackPath`). Playing these through
 * MusicService keeps them on the master/music volume sliders — the menu
 * theme used to bypass the mixer at a hardcoded whisper.
 */
export const QUIZ_BGM = 'feature/personality-quiz/quiz-music.ogg';

/**
 * The title screen's loop (doc 40 §4) — Rescue Team DX's title theme
 * (owner 2026-10-27), 34.48 s: Blue Rescue Team's arrangement beat for beat
 * with a longer tail. The title film's loop (`TITLE_SCREEN_LOOP_FRAMES`) is
 * cut to that length.
 *
 * Reached through `MusicService.play(TITLE_BGM, { loop: true })` like every
 * other screen theme, so it follows the master/music sliders.
 */
export const TITLE_BGM = 'rescue_team_dx/1-2-title-screen';

/**
 * The intro song — **preloaded, and normally never played.**
 *
 * That is not a mistake. The intro film carries its own audio muxed in
 * (`TITLE_INTRO_VIDEO`), so nothing plays this during the intro; it is
 * warmed alongside the other two so the boot sequence is holding the whole
 * front door in cache, and it is the track to reach for if the intro ever
 * needs scoring from the app side rather than from the file. Rescue Team DX's
 * (owner 2026-10-27): the Blue Rescue Team intro beat for beat, so the film's
 * edit kept its timings (`TITLE_INTRO_SECONDS`).
 */
export const INTRO_BGM = 'rescue_team_dx/1-1-intro';

/** Default fight music on a boss floor without a scripted cutscene. */
export const BOSS_BATTLE_BGM = 'rescue_team_dx/1-27-boss-battle';

/**
 * The ambush (doc 30 §1.7): EoS's own Monster House theme, crossfaded in on
 * the trigger and back out to the floor's track when the house is cleared.
 * Verified on the CDN (`sound/explorers_of_sky/1-38-monster-house.mp3`).
 */
/** Marowak's Colosseum (doc 64 §8.4): the boss theme until the arena has its own. */
export const COLOSSEUM_BGM = 'explorers_of_sky/1-19-boss-battle';
export const MONSTER_HOUSE_BGM = 'explorers_of_sky/1-38-monster-house';

/** Every theme tag maps to a looping dungeon track from the EoS gamerip. */
export const THEME_BGM: Record<ThemeTag, string> = {
    forest: 'explorers_of_sky/1-29-apple-woods',
    meadow: 'explorers_of_sky/1-36-amp-plains',
    jungle: 'explorers_of_sky/1-120-southern-jungle',
    grass: 'explorers_of_sky/1-18-mt-bristle',
    ice: 'explorers_of_sky/1-132-icicle-forest',
    electric: 'explorers_of_sky/1-37-far-amp-plains',
    fire: 'explorers_of_sky/1-34-steam-cave',
    water: 'explorers_of_sky/1-24-waterfall-cave',
    cave: 'explorers_of_sky/1-31-cave-and-side-path',
    rock: 'explorers_of_sky/1-121-boulder-quarry',
    crystal: 'explorers_of_sky/1-43-crystal-cave',
    mountain: 'explorers_of_sky/1-32-mt-horn',
    desert: 'explorers_of_sky/1-40-northern-desert',
    steel: 'explorers_of_sky/1-122-illusion-stone-chamber',
    ruin: 'explorers_of_sky/1-111-fortune-ravine',
    sky: 'explorers_of_sky/1-129-spacial-cliffs',
    spooky: 'explorers_of_sky/1-109-murky-forest',
    space: 'explorers_of_sky/1-107-deep-star-cave',
    poison: 'explorers_of_sky/1-128-dark-wasteland',
};

/** Hand-picked canon tracks, keyed by dungeon id. Wins over themeTags. */
export const DUNGEON_BGM_OVERRIDES: Record<string, string> = {
    'tiny-woods': 'rescue_team_dx/1-32-mt-thunder',
    'frosty-forest': 'blue_rescue_team/1-39-frosty-forest',
    'mt-blaze': 'blue_rescue_team/1-34-mt-blaze',
    /** Marowak Dojo bouts (dojo-config) — the canon dojo theme. */
    'marowak-dojo': 'blue_rescue_team/1-24-makuhita-dojo',
};

/** Looping BGM for a dungeon's regular floors (1–5). */
export function bgmForDungeon(def: DungeonDef): string {
    return DUNGEON_BGM_OVERRIDES[def.id] ?? THEME_BGM[def.themeTags[0]] ?? THEME_BGM.cave;
}

/**
 * Story-scene score (doc 14 §6, doc 15). Slugs verified against the R2
 * manifest. Rule from doc 13 §12: the Silence gets NO music — graypatch
 * beats author explicit `music.stop()` calls, never a track swap.
 */
export const STORY_BGM = {
    /** A1-1 waking at the well (night). */
    duskBeach: 'explorers_of_sky/1-4-on-the-beach-at-dusk',
    /** A1-6 partner vignettes / the evening hill. */
    endOfDay: 'explorers_of_sky/1-45-at-the-end-of-the-day',
    /** A1-4 guild interior. */
    guild: 'explorers_of_sky/1-8-wigglytuff-s-guild',
    /** A1-3 celebrity walk sting. */
    teamCharm: 'explorers_of_sky/1-125-team-charm-s-theme',
    /** A1-9 Lugia's Refrain — grief's leitmotif from here on. */
    fartherAway: 'explorers_of_sky/1-72-farther-away',
    /** A1-9 legendary fight. */
    defyLegends: 'explorers_of_sky/1-91-defy-the-legends-versus-legendary',
    /** A1-9 aftermath — the first graypatch the player ever heals. */
    heartwarming: 'explorers_of_sky/1-15-heartwarming',
} as const;

/**
 * The story score's own tracks (`features/story/config/story-score.config.ts`,
 * R20): every one chosen from the owner's listening pass
 * (`music-vibes.data.json`, 2026-11-28) by its tags and notes, and each one on
 * the CDN (`public/asset-attribution/audio.json`; `music-catalog.spec.ts`
 * checks the whole library). The table says which story point plays which,
 * and why; a track here is never a place's own bed.
 */
export const STORY_SCORE_BGM = {
    /** "Really concerning vibe, nice song +1" (favorite). */
    dangerTrouble: 'rescue_team_dx/1-30-danger-there-s-trouble',
    /** "Play this silly song for a certain character that appears a lot in the story." */
    guildmaster: 'explorers_of_sky/1-9-guildmaster-wigglytuff',
    /** "Twinkle, windy ambience" (night). */
    finalIsland: 'rescue_team_dx/1-70-friend-area-final-island',
    /** "Piano, wind, and coast water splash ambience." */
    legendaryIsland: 'rescue_team_dx/1-73-friend-area-legendary-island',
    /** Bittersweet, hopeful. */
    sympathy: 'explorers_of_sky/1-103-sympathy',
    /** "Silly villains theme song." */
    teamSkull: 'explorers_of_sky/1-26-team-skull',
    /** Adventurous, playful, dramatic, epic, tense (favorite). */
    mtThunderBlue: 'blue_rescue_team/1-28-mt-thunder',
    /** Adventurous, mysterious, eerie, tense; a sea storm (favorite). */
    stormySea: 'rescue_team_dx/1-71-stormy-sea',
    /** Dramatic, epic, boss, tense (favorite). */
    palkiasOnslaught: 'explorers_of_sky/1-95-palkia-s-onslaught',
    /** Adventurous, tense, epic, boss: Rayquaza's own climb (favorite). */
    skyTower: 'rescue_team_dx/1-53-sky-tower',
    /** "Silly shopkeeper." */
    kecleonShopDx: 'rescue_team_dx/1-16-kecleon-shop',
    /** Cheerful, playful: Treasure Town's shopkeepers. */
    kecleonShopEos: 'explorers_of_sky/1-25-kecleon-s-shop',
    /** Calm, mysterious; reveal and comedy. */
    puzzling: 'rescue_team_dx/1-81-puzzling',
    /** "Storytelling vibe." */
    legendOfNinetales: 'rescue_team_dx/1-35-the-legend-of-ninetales',
    /** "Great song to play when revealing plot/storytelling. Can be a recurring song" (favorite). */
    timeGearRemix: 'explorers_of_sky/1-20-time-gear-remix',
    /** "Closing cutscene music for an act/nostalgic." */
    memoriesReturned: 'explorers_of_sky/1-74-memories-returned',
    /** "Thought provoking and spooky dialogue ambience." */
    sawSomethingAgain: 'explorers_of_sky/1-23-i-saw-something-again',
    /** "Nice song +1 for dialogue" (favorite). */
    worldCalamity: 'rescue_team_dx/1-51-world-calamity',
    /** Cheerful, playful, adventurous, dramatic (favorite). */
    buriedRelic: 'rescue_team_dx/1-72-buried-relic',
    /** Adventurous, mysterious, lonely, calm (favorite). */
    mtFreeze: 'rescue_team_dx/1-47-mt-freeze',
    /** "Good betrayal music or clever villain theme." */
    powerOfDarkness: 'explorers_of_sky/1-54-the-power-of-darkness',
    /** Calm, bittersweet, hopeful, triumphant: a reunion. */
    timeOfReunion: 'rescue_team_dx/1-64-time-of-reunion-2',
    /** Epic, tense, adventurous, hopeful (favorite). */
    mtThunderDx: 'rescue_team_dx/1-32-mt-thunder',
    /** "Thought provoking dialogue ambience." */
    theOtherSide: 'rescue_team_dx/1-58-the-other-side',
    /** Cozy, cheerful, adventurous, epic (favorite). */
    friendAreaSwamp: 'rescue_team_dx/1-24-friend-area-swamp',
    /** Adventurous, mysterious, dramatic, epic (favorite). */
    greatCanyonDx: 'rescue_team_dx/1-34-great-canyon',
    /** Hopeful, dramatic, calm, bittersweet (favorite). */
    greatCanyonBlue: 'blue_rescue_team/1-30-great-canyon',
    /** "A tragedy in the works, a dramatic sacrifice or farewell" (favorite). */
    seaOfTime: 'explorers_of_sky/1-62-through-the-sea-of-time',
    /** Playful, cheerful: town comedy. */
    goofy: 'blue_rescue_team/2-1-goofy-unused-1',
    /** "Dreamlike/thought provoking." */
    dream: 'rescue_team_dx/1-12-dream',
    /** Adventurous, sad, bittersweet, hopeful, lonely (favorite). */
    runAwayFugitives: 'rescue_team_dx/1-37-run-away-fugitives',
    /** Adventurous, mysterious, dramatic, hopeful (favorite). */
    mtBlaze: 'rescue_team_dx/1-41-mt-blaze',
    /** Adventurous, tense, mysterious, playful (favorite). */
    blizzardIsland: 'explorers_of_sky/1-87-blizzard-island-rescue-team-medley',
    /** Adventurous, mysterious, tense (favorite). */
    springCave: 'explorers_of_sky/1-116-spring-cave',
    /** Calm, cheerful, bittersweet, hopeful: time coming back. */
    timeRestored: 'explorers_of_sky/1-69-time-restored',
    /** Calm, bittersweet, hopeful, triumphant. */
    aftermath: 'rescue_team_dx/1-59-aftermath',
    /** Mysterious, epic, bittersweet, lonely, sacred. */
    benevolentSpirit: 'rescue_team_dx/1-46-benevolent-spirit',
    /** The owner's original (2026-11-29): "slow reverent shrine theme" (sacred, legendary). */
    sacredShrine: SACRED_SHRINE_BGM,
} as const;

/** The ending (doc 71 §12): the unbinding, the credits, the return, Evensong. */
export const BOSS_ENDING_BGM = {
    /** A4-5c, everything lifting. */
    dontEverForget: 'explorers_of_sky/1-70-don-t-ever-forget',
    /** A4-6a, the credits. */
    endingTheme: 'explorers_of_sky/1-76-ending-theme',
    /** A4-6a, the credits' second half. */
    epilogueTheme: 'explorers_of_sky/1-77-epilogue-theme',
    /** A4-6c, from the bell on. */
    wishForPeace: 'explorers_of_sky/1-73-a-wish-for-peace',
    /** A4-7c, the evening song from its own tower. */
    goodnight: 'explorers_of_sky/1-10-goodnight',
} as const;

/** Boss cutscene score, shared by every guardian (doc 03 §1). */
export const BOSS_CUTSCENE_BGM = {
    /** Ominous empty boss room + post-battle confrontation. */
    depths: 'explorers_of_sky/1-6-in-the-depths-of-the-pit',
    /** Bidoof snaps — battle spool-up and the fight itself. */
    fight: 'explorers_of_sky/1-68-dialga-s-fight-to-the-finish',
    /** Reconciliation + life savings. */
    heartwarming: 'explorers_of_sky/1-15-heartwarming',
    /**
     * A Keeper who lets the team by without a fight (`pass`): Jirachi asleep
     * in its crystal at the bottom of Wish Cave (A2-4c) and the star dreaming
     * in The Nightmare (A3-5c). Calm legendary scenes with no reconciliation
     * in them, which played the reconciliation theme until 2026-11-29; now
     * the owner's original "slow reverent shrine theme".
     */
    pass: SACRED_SHRINE_BGM,
} as const;
