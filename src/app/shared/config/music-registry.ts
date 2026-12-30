import { BALANCE } from './balance.config';
import { MUSIC_LOOP_ROWS, MUSIC_SEAM_ROWS } from './music-loops.generated';
import type { DungeonDef, ThemeTag } from './dungeon-registry';

/**
 * BGM mapping over the CDN soundtrack library (`sound/<game>/<slug>.mp3`,
 * see sound/manifest.json — games: blue_rescue_team, explorers_of_sky,
 * rescue_team_dx). Tracks are referenced as `<game>/<slug>` without
 * extension; MusicService resolves the URL.
 *
 * A dungeon's regular floors loop one track for the whole dungeon (design
 * decision): its row in `DUNGEON_BGM`, else its first theme tag's. A deeper
 * section with its own theme in the original plays that instead
 * (`DUNGEON_SECTION_BGM`, #7034).
 */

/**
 * A track id's path under the CDN root: `<game>/<slug>` becomes
 * `sound/<game>/<slug>.mp3`, an explicit `.mp3` keeps its extension,
 * and a `feature/` screen theme stays where it is. The ONE place that rule
 * is spelled — MusicService streams from it and the title registry names
 * the intro film's song with it.
 */
export function musicTrackPath(track: string): string {
    const original = ORIGINAL_TRACK_FILES[track];
    if (original) return original;
    const file = track.endsWith('.mp3') ? track : `${track}.mp3`;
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
    // Not one of the two originals: kamikazeC300's song (`NIGHT_BGM`). Here for the same reason, a key the manifest does not list.
    'custom/realm-of-sovereign-grimoire': 'sound/custom/realm-of-sovereign-grimoire.mp3',
    // Olde World Melodies' song (`CAMP_BGM`), for the same reason.
    'custom/wayfarers-rest': 'sound/custom/wayfarers-rest.mp3',
    // The beach's song (`AMBIENCE_BGM.landingSea`), for the same reason.
    'custom/beach-at-dusk-long': 'sound/custom/beach-at-dusk-long.mp3',
};

/**
 * "Realm of Sovereign Grimoire" by kamikazeC300, the night's music since
 * 2026-12-26 (owner): the square, the base camp and Evensong play it in the
 * lighting clock's `night` phase (`DistrictDescriptor.nightBgm`,
 * `placeTrackAt`) instead of their own track. The file is cut to loop
 * (`BALANCE.musicLoop.sovereignGrimoire`).
 */
export const NIGHT_BGM = 'custom/realm-of-sovereign-grimoire';

/**
 * "Wayfarer's Rest" by Olde World Melodies, every base camp's music by day
 * since 2026-12-26 (owner), whatever ground the camp stands on. After dark
 * the camps play `NIGHT_BGM`. The song ends on a fade, so it starts over
 * under its own tail (`BALANCE.musicLoop.wayfarersRest`).
 */
export const CAMP_BGM = 'custom/wayfarers-rest';

/**
 * Night Town (original): a calm music-box night theme. The night's music from
 * 2026-11-29 to 2026-12-26 (`NIGHT_BGM` now); a saved café run may still play it.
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
 * The loop seam of a track that starts over from its top but cannot do it on
 * its own (`BALANCE.musicLoop`), or null for one that loops inside its file
 * (`loopPoint`) or that the element's native loop carries. A piece with an
 * ending starts over under its own quiet tail. Both originals need one,
 * measured on the uploaded files (2026-11-29): Night Town ends mid-note on a
 * hard step into its first sample, a click on a native loop; Sacred Shrine
 * fades out over its last four seconds and ends in 0.6 s of silence, a
 * dip and a gap on a native loop.
 */
export function loopSeam(track: string): LoopSeam | null {
    if (track === NIGHT_TOWN_BGM) return BALANCE.musicLoop.nightTown;
    if (track === CAMP_BGM) return BALANCE.musicLoop.wayfarersRest;
    if (track === SACRED_SHRINE_BGM) return BALANCE.musicLoop.sacredShrine;
    const row = MUSIC_SEAM_ROWS[track];
    return row ? { leadMs: row[0], fadeInMs: row[1] } : null;
}

/** Where a track loops inside its own file, in seconds from the file's start (`MusicService`). */
export interface LoopPoint {
    /** The next pass is joined here. */
    readonly startS: number;
    /** The playing pass is left here: the same music as at `startS`, one loop later. */
    readonly endS: number;
}

/**
 * Where a track loops, or null for one that has no loop inside its file.
 *
 * The library's files are soundtrack rips, never cut to loop: Blue Rescue
 * Team's and Explorers of Sky's hold the loop twice and then fade out, and
 * Rescue Team DX's hold it once and run a little into the next pass. Looped
 * whole, the first kind dies away and starts over from its intro, and the
 * second jumps back into its intro mid-phrase (player report, 2026-12-24).
 * The points are measured from the files: `docs/audit/music-loops.md`.
 */
export function loopPoint(track: string): LoopPoint | null {
    if (track === NIGHT_BGM) return BALANCE.musicLoop.sovereignGrimoire;
    if (track === AMBIENCE_BGM.landingSea) return BALANCE.musicLoop.beachAtDusk;
    const row = MUSIC_LOOP_ROWS[track];
    return row ? { startS: row[0], endS: row[1] } : null;
}

export const HUB_BGM = 'rescue_team_dx/1-13-pokemon-square';

/**
 * The west-road plot / home scene (doc 22): the Rescue Team Base theme.
 *
 * Still the track for the interior overlay and for a terrain that somehow has
 * none; W5a gives each CAMP its own (below), because the ground the base
 * stands on changed and the music is part of the ground. A player may choose
 * it for the whole home, day and night (`HomeSongService`, owner 2026-12-29).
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
 * standing right there. It is the beach before the story lets the sea be
 * heard; from then on the beach has its own song (`AMBIENCE_BGM.landingSea`). Verified on the CDN
 * (`sound/explorers_of_sky/1-102-pelipper-island.mp3`, 62s).
 */
export const SOUTH_BGM = 'explorers_of_sky/1-102-pelipper-island';

/**
 * A place's music while its ambient bed is up (`ambience-registry.ts`,
 * owner 2026-11-28: "#5114 ticket ambient sound can use our new music
 * data"). Each is a track the owner's listening pass named as ambience
 * (`ambienceTracks` in `music-catalog.ts`), and it REPLACES the place's
 * own track while the bed is claimed, with the place's loop under it.
 */
export const AMBIENCE_BGM = {
    /**
     * The Landing once A2-0a has let the sea be heard, its fishing lake with
     * it: one song for both, so a cast does not start it again (owner
     * 2026-12-30, in place of Southern Island and Healing Forest). On the
     * Beach at Dusk and its other arrangement, joined into one longer loop
     * (`BALANCE.musicLoop.beachAtDusk`).
     */
    landingSea: 'custom/beach-at-dusk-long',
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
 * the big legendary and boss themes, a quiet pair, and the
 * endings with the main theme to close the dial.
 *
 * The originals joined on 2026-11-29 (owner: "i liked night-A and sacred-B
 * if we wanted to keep those"); Night Town gave its place to the new night
 * song on 2026-12-26. That song is the town's night music as well;
 * the town-bed rule above is about the game rips' day themes, which the
 * player hears on every visit, while the night song only plays after dark.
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
    // A quiet pair after the big themes: the owner's original and the night's song.
    SACRED_SHRINE_BGM,
    NIGHT_BGM,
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
    // Off the shelf on 2026-12-26, when the night's music changed.
    NIGHT_TOWN_BGM,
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
 *
 * The quiz theme was an Ogg until 2026-12-02, which Safari on iOS before
 * 18.4 cannot decode, so the quiz played in silence on an iPhone
 * (PMD-ONLINE-11). It is now an MP3 like the library, encoded from that Ogg.
 * The file fades out into 1.18 s of quiet across its two ends (`cdn-upload/
 * README.md`), so since 2026-12-24 it loops before the fade (`loopPoint`).
 */
export const QUIZ_BGM = 'feature/personality-quiz/quiz-music.mp3';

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

/**
 * The fallback only: a dungeon with no row in `DUNGEON_BGM` plays its first
 * theme tag's track. No registry dungeon falls through to it today
 * (`dungeon-bgm.spec.ts` fails one that does); it is here for a def built
 * outside the registry with a new id.
 */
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

/** A dungeon's regular-floor track, and why it was chosen. */
export interface DungeonBgm {
    readonly track: string;
    /** The owner's tags and notes that justify it (the Dev tools Music page shows it). */
    readonly why: string;
}

/**
 * Every dungeon's regular-floor track (floors before the boss), keyed by
 * dungeon id, in story order (owner 2026-11-29: "you're telling me all of
 * our dungeons 100+ use the same 22 songs?"). Until then a dungeon played its
 * first theme tag's track, so 104 dungeons shared 22 (Apple Woods in 11).
 *
 * Each row is chosen from the catalog's `explore` tracks by the owner's
 * listening pass (`music-vibes.data.json`: tags and vibe) against the
 * dungeon's tags, its guardian and where it sits in the story: a dungeon's
 * own theme where the library has one, then the owner's favorites where
 * they fit, calm and playful tracks early, tense and eerie ones deep in the
 * post-game. `why` says which. The rules (`dungeon-bgm.spec.ts`,
 * docs/design/music-catalog.md): every registry dungeon has a row, every
 * row is an `explore` track and never a town or camp bed, no track plays
 * under more than two dungeons, and two dungeons next to each other in story
 * order never share one.
 *
 * The one row that is not a registry dungeon is the Marowak Dojo's bouts
 * (`dojo.config.ts`): a dojo in town, so its canon theme, not a floor track.
 */
export const DUNGEON_BGM: Readonly<Record<string, DungeonBgm>> = {
    // The Hometown Wilds (1–8)
    'tiny-woods': { track: 'rescue_team_dx/1-32-mt-thunder', why: "the owner's pick (2026-10-27), a favorite: hopeful, adventurous, playful for the first dungeon" },
    'frosty-forest': { track: 'blue_rescue_team/1-39-frosty-forest', why: 'its own theme: mysterious, adventurous, tense' },
    'mt-thunder': { track: 'blue_rescue_team/1-28-mt-thunder', why: "its own theme, a favorite: adventurous, dramatic, epic, Zapdos's peak" },
    'mt-blaze': { track: 'blue_rescue_team/1-34-mt-blaze', why: "its own theme: adventurous, tense, dramatic, Moltres's volcano" },
    'western-cave': { track: 'rescue_team_dx/1-38-lapis-cave', why: '"exploration": adventurous, playful, tense, a first real cave with Mewtwo at the bottom' },
    'buried-relic': { track: 'rescue_team_dx/1-72-buried-relic', why: 'its own theme, a favorite: cheerful, adventurous, dramatic' },
    'lightning-field': { track: 'rescue_team_dx/1-11-thunderwave-cave', why: '"exploring a dungeon": playful, mysterious, an electric field for Raikou' },
    'deep-dark-crater': { track: 'explorers_of_sky/1-97-deep-dark-crater', why: "its own theme: calm, eerie, tense, Entei's smoldering crater" },
    // The Sealed Coast (9–16)
    'northwind-field': { track: 'explorers_of_sky/1-12-drenched-bluff', why: 'calm, adventurous: wet grassland under the north wind' },
    'surrounded-sea': { track: 'explorers_of_sky/1-88-surrounded-sea', why: 'its own theme: adventurous, mysterious, calm, the sea before Lugia' },
    'mt-faraway': { track: 'rescue_team_dx/1-47-mt-freeze', why: 'a favorite: adventurous, mysterious, lonely, calm, a snowy climb to Ho-Oh' },
    'purity-forest': { track: 'explorers_of_sky/1-81-sky-peak-forest', why: "playful, cheerful, hopeful: Celebi's bright, untouched forest" },
    'aegis-cave-rock': { track: 'explorers_of_sky/1-90-aegis-cave', why: 'its own theme: dramatic, tense, adventurous' },
    'aegis-cave-ice': { track: 'rescue_team_dx/1-45-frosty-grotto', why: "an ice cave: mysterious, eerie, tense, Regice's chamber" },
    'aegis-cave-steel': { track: 'explorers_of_sky/1-57-lower-brine-cave', why: 'adventurous, mysterious, tense: the third sealed chamber' },
    'pitfall-valley': { track: 'explorers_of_sky/1-111-fortune-ravine', why: 'a ravine: adventurous, mysterious, the valley Latias guards' },
    // The Spine of the Sky (17–25)
    'northern-range': { track: 'rescue_team_dx/1-36-over-the-mountains', why: '"a quiet climb": calm, mysterious, bittersweet mountain travel' },
    'stormy-sea': { track: 'rescue_team_dx/1-71-stormy-sea', why: 'its own theme, a favorite: eerie, tense, a sea storm for Kyogre' },
    'magma-cavern': { track: 'rescue_team_dx/1-49-magma-cavern', why: "its own theme: mysterious, eerie, tense, Groudon's lava" },
    'sky-tower': { track: 'blue_rescue_team/1-48-sky-tower', why: "its own theme: dramatic, epic, hopeful, Rayquaza's climb" },
    'wish-cave': { track: 'explorers_of_sky/1-106-star-cave', why: "calm, cheerful, playful: a starry cave for Jirachi's wish" },
    'meteor-cave': { track: 'explorers_of_sky/1-107-deep-star-cave', why: 'calm, adventurous: deep among the stars where Deoxys fell' },
    'foggy-forest': { track: 'explorers_of_sky/1-33-foggy-forest', why: 'its own theme: calm, cozy, mysterious' },
    'quicksand-cave': { track: 'explorers_of_sky/1-41-quicksand-cave', why: 'its own theme: mysterious, tense, epic' },
    'crystal-crossing': { track: 'explorers_of_sky/1-44-crystal-crossing', why: 'its own theme: adventurous, mysterious, tense' },
    // The Riven Hours (26–36)
    'temporal-tower': { track: 'explorers_of_sky/1-64-temporal-tower', why: "its own theme: tense, dramatic, epic, Dialga's tower" },
    'spacial-rift': { track: 'explorers_of_sky/1-129-spacial-cliffs', why: 'the cliffs that lead into the rift: tense, dramatic, epic, Palkia' },
    'magma-cavern-pit': { track: 'rescue_team_dx/1-50-magma-cavern-pit', why: 'its own theme: eerie, tense, deeper into the magma' },
    'concealed-ruins': { track: 'explorers_of_sky/1-92-concealed-ruins', why: 'its own theme, "a slower rendition of Aegis Cave": Regigigas over the Regis\' music' },
    'world-abyss': { track: 'explorers_of_sky/1-112-fortune-ravine-depths', why: "mysterious, eerie, tense: the depths of Giratina's abyss" },
    'the-nightmare': { track: 'explorers_of_sky/1-104-beyond-the-dream', why: "mysterious, eerie, bittersweet: past the dream into Cresselia's nightmare" },
    'miracle-sea': { track: 'explorers_of_sky/1-89-miracle-sea', why: 'its own theme: calm, mysterious, tense' },
    'waterfall-pond': { track: 'explorers_of_sky/1-24-waterfall-cave', why: 'mysterious, eerie, a cave behind falling water for Manaphy' },
    'dark-crater': { track: 'explorers_of_sky/1-96-dark-crater', why: "its own theme: mysterious, tense, eerie, Darkrai's lair" },
    'sky-peak-summit': { track: 'explorers_of_sky/1-86-sky-peak-final-pass', why: "Sky Peak's last pass: adventurous, mysterious, tense" },
    'hidden-land': { track: 'explorers_of_sky/1-58-hidden-land', why: 'its own theme: mysterious, bittersweet, calm' },
    // The Northern Reach (37–49)
    'final-maze': { track: 'rescue_team_dx/1-82-oddity-cave-gates-to-infinity-medley', why: 'a dungeon medley: adventurous, playful, triumphant, for Victini' },
    'mt-steel-depths': { track: 'explorers_of_sky/1-18-mt-bristle', why: 'a mountain climb: adventurous, mysterious, tense' },
    'great-canyon': { track: 'rescue_team_dx/1-34-great-canyon', why: "its own theme, a favorite: dramatic, epic, Terrakion's canyon" },
    'lush-prairie': { track: 'explorers_of_sky/1-83-sky-peak-prairie', why: "a prairie: hopeful, calm, cheerful, Virizion's grassland" },
    'sky-peak-pass': { track: 'explorers_of_sky/1-82-sky-peak-cave', why: "Sky Peak's passes: playful, adventurous, mysterious" },
    'amp-plains': { track: 'explorers_of_sky/1-36-amp-plains', why: 'its own theme: playful, adventurous, tense' },
    'wyvern-hill': { track: 'rescue_team_dx/1-41-mt-blaze', why: 'a favorite: adventurous, dramatic, hopeful, a fiery climb for Reshiram' },
    'far-amp-plains': { track: 'explorers_of_sky/1-37-far-amp-plains', why: "its own theme: mysterious, tense, Zekrom's storm" },
    'northern-desert': { track: 'explorers_of_sky/1-40-northern-desert', why: 'its own theme: adventurous, calm, bittersweet' },
    'vast-ice-mountain': { track: 'explorers_of_sky/1-134-vast-ice-mountain', why: 'its own theme: adventurous, mysterious, tense' },
    'craggy-coast': { track: 'explorers_of_sky/1-30-craggy-coast', why: 'its own theme: calm, hopeful, a coast' },
    'mystifying-forest': { track: 'explorers_of_sky/1-78-mystifying-forest', why: 'its own theme: adventurous, calm, mysterious' },
    'darknight-relic': { track: 'explorers_of_sky/1-117-lower-spring-cave', why: 'mysterious, tense, eerie: a relic after dark' },
    // The Lantern Marches (50–61)
    'treeshroud-forest': { track: 'explorers_of_sky/1-55-treeshroud-forest', why: 'its own theme: mysterious, bittersweet, hopeful' },
    'dark-wasteland': { track: 'explorers_of_sky/1-128-dark-wasteland', why: 'its own theme: calm, bittersweet' },
    'southern-cavern': { track: 'rescue_team_dx/1-68-friend-area-cryptic-cave', why: '"windy ambience with bells": calm, mysterious, lonely, Zygarde\'s long cavern' },
    'crystal-cave': { track: 'explorers_of_sky/1-43-crystal-cave', why: 'its own theme: calm, adventurous, mysterious' },
    'deep-sealed-ruin': { track: 'explorers_of_sky/1-51-deep-sealed-ruin', why: 'its own theme: tense, dramatic, mysterious' },
    'steam-cave': { track: 'explorers_of_sky/1-34-steam-cave', why: "its own theme: mysterious, eerie, Volcanion's steam" },
    'electric-maze': { track: 'rescue_team_dx/1-28-friend-area-lab', why: "playful, mysterious, a lab's hum for Tapu Koko's maze" },
    'joyous-tower': { track: 'explorers_of_sky/1-110-a-fun-exploration', why: '"A Fun Exploration": playful, cheerful, hopeful, a joyous tower' },
    'grass-maze': { track: 'explorers_of_sky/1-100-random-dungeon-theme-3', why: 'a mystery-dungeon theme for a maze: cheerful, playful, hopeful' },
    'water-maze': { track: 'rescue_team_dx/1-76-friend-area-seafloor-cave', why: '"underwater ambience": eerie, tense, dramatic, Tapu Fini\'s sunken maze' },
    'sky-peak-7th-pass': { track: 'explorers_of_sky/1-85-sky-peak-snowfield', why: "Sky Peak's snowfield, high up the passes: calm, playful, mysterious" },
    'spacial-cliffs': { track: 'explorers_of_sky/1-129-spacial-cliffs', why: 'its own theme: tense, dramatic, epic' },
    // The Riftfall Isles (62–73)
    'solar-cave': { track: 'rescue_team_dx/1-77-friend-area-volcanic-pit', why: "hot, bubbling-lava ambience: tense, dramatic, Solgaleo's burning cave" },
    'moonlit-courtyard': { track: 'rescue_team_dx/1-65-friend-area-oceanic', why: 'calm, mysterious, sacred: a moonlit holy place for Lunala' },
    'poison-maze': { track: 'explorers_of_sky/1-98-random-dungeon-theme-1', why: "a mystery-dungeon theme for a maze: mysterious, calm, eerie, Nihilego's" },
    'southern-jungle': { track: 'explorers_of_sky/1-120-southern-jungle', why: 'its own theme: calm, adventurous, playful' },
    'mystery-jungle': { track: 'rescue_team_dx/1-79-friend-area-enclosed-island', why: 'playful, adventurous, mysterious: an island jungle' },
    'thunderwave-cave': { track: 'blue_rescue_team/1-12-thunderwave-cave', why: 'its own theme: adventurous, playful' },
    'hidden-highland': { track: 'rescue_team_dx/1-54-sky-tower-summit', why: 'calm, mysterious, tense, bittersweet: high above the clouds for Celesteela' },
    'treeshroud-thicket': { track: 'explorers_of_sky/1-131-living-spirit', why: 'eerie, bittersweet, calm: a living, watchful thicket' },
    'murky-cave': { track: 'explorers_of_sky/1-123-limestone-cavern', why: 'mysterious, eerie: a dripping cave for Guzzlord' },
    'dark-hill': { track: 'explorers_of_sky/1-49-dark-hill', why: 'its own theme: playful, eerie, tense' },
    'buried-relic-vault': { track: 'blue_rescue_team/1-58-buried-relic', why: "Rescue Team's Buried Relic, the vault under the relic" },
    'murky-forest': { track: 'explorers_of_sky/1-109-murky-forest', why: 'its own theme: adventurous, mysterious' },
    // The Sunless Span (74–85)
    'chasm-cave': { track: 'explorers_of_sky/1-48-chasm-cave', why: 'its own theme: tense, dramatic, epic' },
    'chasm-cave-depths': { track: 'explorers_of_sky/1-42-quicksand-pit', why: 'mysterious, eerie, tense: the bottom of the pit' },
    'rock-maze': { track: 'explorers_of_sky/1-99-random-dungeon-theme-2', why: 'a mystery-dungeon theme for a maze: playful, adventurous, mysterious' },
    'dark-hill-summit': { track: 'rescue_team_dx/1-33-mt-thunder-peak', why: "a summit: mysterious, eerie, tense, Blacephalon's" },
    'northern-range-peak': { track: 'rescue_team_dx/1-48-mt-freeze-peak', why: 'a cold peak: adventurous, mysterious, tense, lonely' },
    'mt-steel': { track: 'rescue_team_dx/1-26-mt-steel', why: "its own theme: playful, mysterious, dramatic, lonely, Meltan's mountain" },
    'deep-boulder-quarry': { track: 'explorers_of_sky/1-121-boulder-quarry', why: 'its own theme: tense, dramatic' },
    'howling-forest': { track: 'rescue_team_dx/1-44-frosty-forest', why: 'adventurous, mysterious, eerie, tense: a howling wood for Zacian' },
    'howling-forest-depths': { track: 'rescue_team_dx/1-29-sinister-woods', why: 'eerie, tense, dramatic, sad, lonely: deeper in the howling wood' },
    'barren-valley': { track: 'explorers_of_sky/1-127-barren-valley', why: 'its own theme: adventurous, bittersweet, calm' },
    'mt-travail': { track: 'explorers_of_sky/1-93-mt-travail', why: 'its own theme: adventurous, tense' },
    'mt-horn': { track: 'explorers_of_sky/1-32-mt-horn', why: 'its own theme: adventurous, dramatic, epic' },
    // The Hollow Crown (86–96)
    'mystery-jungle-depths': { track: 'rescue_team_dx/1-24-friend-area-swamp', why: 'a favorite: mysterious, dramatic, epic, the swampy heart of the jungle' },
    'sealed-ruin': { track: 'explorers_of_sky/1-50-sealed-ruin', why: 'its own theme: playful, mysterious, hopeful' },
    'southern-cavern-pit': { track: 'explorers_of_sky/1-116-spring-cave', why: "a favorite: adventurous, mysterious, tense, the cavern's deepest pit" },
    'snow-path': { track: 'explorers_of_sky/1-87-blizzard-island-rescue-team-medley', why: 'a favorite: adventurous, tense, mysterious, playful, a blizzard road for Glastrier' },
    'dusk-forest': { track: 'explorers_of_sky/1-52-dusk-forest', why: 'its own theme: playful, adventurous, mysterious' },
    'apple-woods': { track: 'explorers_of_sky/1-29-apple-woods', why: 'its own theme: cheerful, playful, adventurous' },
    'tiny-meadow': { track: 'rescue_team_dx/1-7-tiny-woods', why: "Tiny Woods' theme for its meadow: adventurous, playful, mysterious" },
    'deep-dusk-forest': { track: 'explorers_of_sky/1-53-deep-dusk-forest', why: 'its own theme: mysterious, eerie, tense' },
    'ice-maze': { track: 'explorers_of_sky/1-135-vast-ice-mountain-peak', why: 'adventurous, mysterious, tense: an icy maze for Chien-Pao' },
    'desert-region': { track: 'blue_rescue_team/1-30-great-canyon', why: 'a favorite: hopeful, dramatic, bittersweet, a canyon across the desert' },
    'golden-chamber': {
        track: 'rescue_team_dx/1-42-mt-blaze-peak',
        why: "Mt. Blaze's peak (the owner's pick 2026-12-20, #7045): adventurous, mysterious, lonely, eerie, a fire mountain's summit for Chi-Yu's burning hall",
    },
    // The World's Edge (97–104)
    'deep-limestone-cavern': { track: 'explorers_of_sky/1-124-deep-limestone-cavern', why: 'its own theme: mysterious, eerie' },
    'future-temporal-tower': { track: 'explorers_of_sky/1-65-temporal-spire', why: "Temporal Tower's spire: mysterious, eerie, tense" },
    'rock-path': { track: 'explorers_of_sky/1-35-upper-steam-cave', why: 'mysterious, eerie: fumes rising over the rocks' },
    'side-path': { track: 'explorers_of_sky/1-31-cave-and-side-path', why: 'its own theme: adventurous, mysterious, hopeful' },
    'forest-path': { track: 'explorers_of_sky/1-132-icicle-forest', why: 'eerie, mysterious: a poisoned forest road' },
    'uproar-forest': { track: 'explorers_of_sky/2-1-a-grand-tale-of-time-and-darkness', why: 'adventurous, dramatic, epic, triumphant: the last great forest' },
    'crystal-cave-depths': { track: 'explorers_of_sky/1-61-time-gear', why: 'mysterious, calm, tense, bittersweet: the deepest crystal, Terapagos' },
    'silent-chasm': { track: 'rescue_team_dx/1-31-silent-chasm', why: 'its own theme: calm, mysterious, bittersweet, lonely, the last dungeon' },
    // Not a registry dungeon: the dojo's bouts.
    'marowak-dojo': { track: 'blue_rescue_team/1-24-makuhita-dojo', why: 'the canon dojo theme, for the bouts in town' },
};

/** Looping BGM for a dungeon's regular floors: its `DUNGEON_BGM` row, else its first theme tag's. */
export function bgmForDungeon(def: DungeonDef): string {
    return DUNGEON_BGM[def.id]?.track ?? THEME_BGM[def.themeTags[0]] ?? THEME_BGM.cave;
}

/**
 * The tracks of a dungeon's deeper sections (`DungeonDef.tilesetSections`,
 * #7034), keyed by the section's tileset: the section's own theme in the
 * original, and only where it has one. A section with no row keeps its
 * dungeon's track (`bgmForFloor`). `dungeon-bgm.spec.ts` holds every key to
 * a section some registry row wears, and every track to the catalog's
 * `explore` tracks.
 */
export const DUNGEON_SECTION_BGM: Readonly<Record<string, DungeonBgm>> = {
    MtThunderPeak: { track: 'rescue_team_dx/1-33-mt-thunder-peak', why: "its own theme: Mt. Thunder Peak, the summit under Zapdos's storm" },
    QuicksandPit: { track: 'explorers_of_sky/1-42-quicksand-pit', why: "its own theme: Quicksand Pit, the sand's depths before Mesprit" },
    TemporalSpire: { track: 'explorers_of_sky/1-65-temporal-spire', why: "its own theme: Temporal Spire, the tower's top floors before Dialga" },
    VastIceMountainPeak: { track: 'explorers_of_sky/1-135-vast-ice-mountain-peak', why: "its own theme: Vast Ice Mountain Peak, the climb's last floors before Kyurem" },
};

/**
 * Looping BGM for a regular floor that wears `floorTileset` (the run's
 * `floorTileset`): its deeper section's own track (`DUNGEON_SECTION_BGM`)
 * when it is one of `def`'s sections, else the dungeon's (`bgmForDungeon`).
 */
export function bgmForFloor(def: DungeonDef, floorTileset: string): string {
    const isSection = def.tilesetSections?.some(section => section.tileset === floorTileset) ?? false;
    return (isSection ? DUNGEON_SECTION_BGM[floorTileset]?.track : undefined) ?? bgmForDungeon(def);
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
    /** "Dialogue music/plot line reveal" (eerie, mysterious, dramatic, epic; legendary). */
    atTheEndOfTheRoad: 'rescue_team_dx/1-8-at-the-end-of-the-road',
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

/**
 * Boss cutscene score, shared by every guardian (doc 03 §1): what a boss
 * scene plays where its boss has no row of its own in `BOSS_INTRO_BGM`,
 * `BOSS_FIGHT_BGM` or `BOSS_OUTRO_BGM` (below).
 */
export const BOSS_CUTSCENE_BGM = {
    /** Ominous empty boss room + post-battle confrontation. */
    depths: 'explorers_of_sky/1-6-in-the-depths-of-the-pit',
    /** Bidoof snaps — battle spool-up and the fight itself. */
    fight: 'explorers_of_sky/1-68-dialga-s-fight-to-the-finish',
    /**
     * Reconciliation + life savings: Bidoof's, and the plain template's
     * (a raid, the pit, a revisit of Tiny Woods). Every other boss's
     * after-battle scene has its own track in `BOSS_OUTRO_BGM`.
     */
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


/** One boss scene's track, and why it was chosen (the Dev tools Music page shows both). */
export interface BossSceneBgm {
    /** Who is met there, in words (the Music page's label). */
    readonly boss: string;
    readonly track: string;
    /** The owner's tags and notes that justify it, against what happens in the scene. */
    readonly why: string;
    /**
     * An arrival row only (`BOSS_INTRO_BGM`): the track comes in with the
     * Keeper's FIRST LINE where its arrival changes the music (ticket #5223,
     * owner playtest 2026-11-29: whole scenes of talk played over silence or
     * over the floor's own track). A loud Keeper's thunderclap cuts the room's
     * shared theme, a solemn one's music dies, an unseen one leaves the floor
     * playing; with this the Keeper's own track starts as it speaks. A calm,
     * swift or playful Keeper plays its row from the walk-in either way.
     * Without it the arrival keeps the cut (Act 1's Zapdos: "Oh No!", "great
     * song to time/cut other music with").
     */
    readonly firstLine?: true;
}

/**
 * Every boss's after-battle scene, keyed by its `BOSS_ENCOUNTERS` id
 * (`features/dungeon/config/boss-encounters.config.ts`), in story order
 * (owner playtest 2026-11-29: "all the music is the same for the outro for
 * the bosses (like bidoof's song)", and on Ho-Oh: "the music also doesn't
 * match the mood"). Until then every Keeper scene, Moltres's quarrel,
 * Lugia's heal and every voiced guardian made up to the same
 * `BOSS_CUTSCENE_BGM.heartwarming`.
 *
 * Each row is chosen from the owner's listening pass
 * (`music-vibes.data.json`: tags and vibe) against what the scene does: a
 * goodbye gets a farewell or heartfelt track, a warning a reveal or dread
 * one, a blessing a sacred one, a grudging joke a playful one. Tracks that
 * played nowhere in a scene before were preferred, and a family of Keepers
 * written as one thread keeps one family of tracks (the Regi archive in
 * Rescue Team's chiptune arrangements, the Swords of Justice on three
 * friend areas, the loyal three on DX's two endings and its parting).
 *
 * The rules (`music-catalog.spec.ts`, `boss-scene-music.spec.ts`): every
 * boss with a fought outro has a row, no two bosses share a track
 * (`BOSS_OUTRO_SHARED` in the catalog spec is the allow-list, empty
 * today), a row is never its own dungeon's floor track, and Bidoof keeps
 * the template's (no row: the template plays `heartwarming`). A row plays
 * on the first meeting, the revisit and an off-story meeting alike: it is
 * the boss's, not the visit's.
 */
export const BOSS_OUTRO_BGM: Readonly<Record<string, BossSceneBgm>> = {
    // ─── Act 1 ───
    'frosty-forest': {
        boss: 'Articuno',
        track: 'explorers_of_sky/1-71-have-to-get-home',
        why: 'The revisit: the broom is by the tree, and Articuno is always serious about brooms. The guide who first showed the team the way home, on a calm, hopeful, lonely ambient track ("Have to Get Home").',
    },
    'mt-thunder': {
        boss: 'Zapdos',
        track: 'rescue_team_dx/1-9-mission-clear',
        why: '"HA! The whole mountain rang!": a scared bird with its echo back. Playful, cheerful, hopeful, triumphant.',
    },
    'mt-blaze': {
        boss: 'Moltres',
        track: 'explorers_of_sky/2-3-title-theme-alternate-arrangement-1-unused',
        why: '"Your verdict stands" (or "it proves NOTHING about Zapdos"): the judge of the quarrel, puffed up either way. Adventurous, dramatic, triumphant.',
    },
    'western-cave': {
        boss: 'Mewtwo',
        track: 'rescue_team_dx/2-2-at-the-end-of-the-road-alternate-arrangement-1',
        why: 'Crossing cost the hero their memories, and the homework: go to the sea, come back with who called you. The owner: "this would be nice to play in post dungeon dialogue" (mysterious, eerie, tense). It was the empty boss room\'s own track.',
    },
    'buried-relic': {
        boss: 'Mew',
        track: 'rescue_team_dx/1-80-at-just-such-a-moment',
        why: '"You pass the practical!", then the road ahead and the one thing Mew will not joke about. Calm, cozy, cheerful, hopeful, with the bittersweet turn.',
    },
    'lightning-field': {
        boss: 'Raikou',
        track: 'blue_rescue_team/1-32-run-away',
        why: '"Tell it the field is kept. Tell it I\'m still running." The first of the waiting siblings: adventurous, bittersweet, sad, lonely; a farewell.',
    },
    'deep-dark-crater': {
        boss: 'Entei',
        track: 'explorers_of_sky/1-139-thoughts-for-friends',
        why: '"Your fire is not hot. But it is warm." Sad, bittersweet, hopeful, calm: the warm one of the three.',
    },
    'northwind-field': {
        boss: 'Suicune',
        track: 'blue_rescue_team/1-38-escape-through-the-snow',
        why: 'The promise to the bird of every color, and the water that comes back gray. Bittersweet, hopeful, calm, lonely, sad; farewell and heartfelt.',
    },
    'surrounded-sea': {
        boss: 'Lugia',
        track: 'explorers_of_sky/1-75-ending-theme-intro',
        why: 'The heal: the first graypatch the player ever lifts, and the act\'s close. The owner: "Completing an entire story/quest sequence music. Subtle finale" (calm, bittersweet, hopeful, triumphant).',
    },
    // ─── Act 2 ───
    'mt-faraway': {
        boss: 'Ho-Oh',
        track: 'rescue_team_dx/1-63-time-of-reunion-1',
        why: 'Ho-Oh lets the fire go out, and a cracked bell is found in the ash; owner: "the music also doesn\'t match the mood". Solemn and warm, not triumphant: calm, bittersweet, sacred.',
    },
    'purity-forest': {
        boss: 'Celebi',
        track: 'explorers_of_sky/1-140-a-message-on-the-wind',
        why: '"I\'ve been to your festival. The next one. Your lantern is full." A message from later: playful, cheerful, bittersweet, hopeful.',
    },
    'aegis-cave-rock': {
        boss: 'Regirock',
        track: 'blue_rescue_team/1-3-file-select',
        why: 'Not one dot chipped off the wall, and coins stacked squared at the edges. The archive\'s keepers on Rescue Team\'s chiptune arrangements ("an old school 8bit remix"): calm, cozy.',
    },
    'aegis-cave-ice': {
        boss: 'Regice',
        track: 'blue_rescue_team/1-4-personality-test',
        why: '"Very loud. And very well done. Both. Shh." The quiet one of the archive, on its chiptune: calm, cozy, hopeful, mysterious.',
    },
    'aegis-cave-steel': {
        boss: 'Registeel',
        track: 'blue_rescue_team/1-5-awakening',
        why: '"You pass inspection." The archive\'s last door, on its chiptune: calm, cheerful, hopeful, triumphant.',
    },
    'pitfall-valley': {
        boss: 'Latias',
        track: 'explorers_of_sky/1-126-for-a-new-life',
        why: '"He told me to stay home. He said it was because he loves me." Bittersweet, sad, hopeful, calm; farewell and heartfelt.',
    },
    'northern-range': {
        boss: 'Latios',
        track: 'explorers_of_sky/1-137-a-new-world',
        why: 'The hold breaks, the gray lifts off the summit and the mountain is still there: "Let\'s go home. Both of us." Adventurous, dramatic, hopeful, bittersweet, triumphant.',
    },
    'stormy-sea': {
        boss: 'Kyogre',
        track: 'rescue_team_dx/1-74-friend-area-deep-sea-current',
        why: 'Kyogre sinks to its eyes and the rain eases. The owner\'s "underwater ambience" (tense, lonely, sea); its rival Groudon cools on the lava one.',
    },
    'magma-cavern': {
        boss: 'Groudon',
        track: 'rescue_team_dx/1-40-the-mountain-of-fire-2',
        why: 'Groudon sits down hard and the lava cools a shade darker. The owner\'s "ambient sounds for large area of lava/fire on a mountain" (mysterious, tense, dramatic): the rock-thing\'s side of the pair.',
    },
    'sky-tower': {
        boss: 'Rayquaza',
        track: 'rescue_team_dx/1-57-rayquaza-defeated',
        why: 'Rayquaza laughs like weather, then tells the hero they smell like the other side of something. Rayquaza\'s own after-battle track, the owner\'s "post battle dialogue music".',
    },
    'meteor-cave': {
        boss: 'Deoxys',
        track: 'explorers_of_sky/1-46-in-the-future',
        why: '"I love being wrong", and the stars going quiet too. Calm, mysterious, eerie, tense, dramatic: something far bigger than the town.',
    },
    'wish-cave': {
        boss: 'Jirachi',
        track: 'rescue_team_dx/1-70-friend-area-final-island',
        why: 'A revisit\'s scuffle, and the star goes back to sleep. Its own track since it came down on the first night (A2-0c): "twinkle, windy ambience". (Day 7 is a pass, on the pass\'s Sacred Shrine.)',
    },
    'foggy-forest': {
        boss: 'Uxie',
        track: 'rescue_team_dx/2-3-at-the-end-of-the-road-alternate-arrangement-2',
        why: '"Shelf four stays shut. I\'m sorry." A lake that keeps what is paid, holding something back. Mysterious, tense, eerie: the lower-pitched arrangement.',
    },
    'quicksand-cave': {
        boss: 'Mesprit',
        track: 'rescue_team_dx/1-8-at-the-end-of-the-road',
        why: '"I wished… And then there was someone on the beach. It cost you everything you were." The act\'s confession. The owner: "dialogue music/plot line reveal" (eerie, mysterious, dramatic, epic).',
    },
    'crystal-crossing': {
        boss: 'Azelf',
        track: 'explorers_of_sky/1-133-proud-accomplishment',
        why: '"Hah. You mean it. Go home." The last lake passed, and night coming on: cheerful, adventurous, bittersweet, triumphant.',
    },
    'rascal-chase': {
        boss: 'Team Rascal',
        track: 'rescue_team_dx/1-17-stop-thief',
        why: 'A puff of black smoke, and the thieves are gone with the Soul Dew. "Stop! Thief!": playful, adventurous, mysterious; the owner\'s "sudden conundrum".',
    },
    // ─── Act 3 ───
    'temporal-tower': {
        boss: 'Dialga',
        track: 'explorers_of_sky/1-47-planet-s-paralysis',
        why: 'On the last blow every clock in the tower stops for one second. Legendary, mysterious, eerie, tense, epic.',
    },
    'spacial-rift': {
        boss: 'Palkia',
        track: 'explorers_of_sky/1-108-one-for-all-all-for-one',
        why: '"If I go up there myself, it turns into a whole THING." A grudging joke: playful, cheerful, adventurous, hopeful.',
    },
    'magma-cavern-pit': {
        boss: 'Heatran',
        track: 'explorers_of_sky/1-28-ludicolo-dance',
        why: '"WHAT? I SAID FRIENDS!" and life savings too hot to hold: the voiced template\'s joke, on the loudest playful track.',
    },
    'miracle-sea': {
        boss: 'Phione',
        track: 'explorers_of_sky/1-84-sky-peak-coast',
        why: '"Wave-tired. You can keep one wave." A sea track: playful, calm, cheerful, cozy.',
    },
    'waterfall-pond': {
        boss: 'Manaphy',
        track: 'rescue_team_dx/1-25-friend-area-pond',
        why: '"Can the little one come too?" and supper for Phione. A pond, a parent: cozy, cheerful, playful, hopeful.',
    },
    'world-abyss': {
        boss: 'Giratina',
        track: 'explorers_of_sky/1-113-it-can-t-be',
        why: 'The world flips back the right way up; "I\'ll come back for you", and the door does not answer. Calm, mysterious, eerie, bittersweet, sad, lonely.',
    },
    'concealed-ruins': {
        boss: 'Regigigas',
        track: 'blue_rescue_team/1-53-staff-roll',
        why: '"AWAKE. NOW. THANK. YOU." The archive\'s giant on the archive\'s chiptune, its biggest: dramatic, epic, bittersweet, triumphant.',
    },
    'the-nightmare': {
        boss: 'Cresselia',
        track: 'blue_rescue_team/1-13-dream',
        why: '"Tell him I\'m still cross", and every sleeper turns over at once. Mysterious, calm, cozy, hopeful: the good dream.',
    },
    'dark-crater': {
        boss: 'Darkrai',
        track: 'rescue_team_dx/1-52-dream-eater',
        why: '"I\'ll keep doing mine until you do." A warning. The owner: "spooky, menacing aura" (calm, eerie, tense, lonely).',
    },
    'hidden-land': {
        boss: 'Arceus',
        track: 'explorers_of_sky/1-122-illusion-stone-chamber',
        why: '"Mm-hm. Like that." Arceus lies down on the ruins and watches the sky: a blessing. Calm, sacred.',
    },
    'sky-peak-summit': {
        boss: 'Shaymin',
        track: 'explorers_of_sky/1-80-shaymin-village',
        why: '"There. Flowers. I\'ll expect the note by Thursday." Shaymin\'s own village theme: playful, cheerful, calm, hopeful.',
    },
    'final-maze': {
        boss: 'Victini',
        track: 'explorers_of_sky/1-13-job-clear',
        why: '"Winner takes it all": the victory Pokémon\'s voiced joke, on the win jingle. Cheerful, playful, triumphant.',
    },
    'mt-steel-depths': {
        boss: 'Cobalion',
        track: 'rescue_team_dx/1-18-makuhita-dojo',
        why: '"The court finds in your favor!" The Swords of Justice, each on a training ground: cozy, playful, hopeful, adventurous.',
    },
    'great-canyon': {
        boss: 'Terrakion',
        track: 'rescue_team_dx/1-23-friend-area-wilds',
        why: '"Good hit!", and the graypatch it charged straight through. The Swords\' wilds: cozy, cheerful, playful, adventurous, eerie.',
    },
    'lush-prairie': {
        boss: 'Virizion',
        track: 'rescue_team_dx/1-21-friend-area-steppe',
        why: '"I run the edges every morning, so it remembers how loud it is." The Swords\' steppe for a prairie: adventurous, cheerful, cozy, playful.',
    },
    'sky-peak-pass': {
        boss: 'Tornadus',
        track: 'blue_rescue_team/1-1-intro',
        why: '"My brother isn\'t on it, is he?" The bickering brothers in matching chiptune ("an old school 8bit remix"): adventurous, cheerful, hopeful, triumphant.',
    },
    'amp-plains': {
        boss: 'Thundurus',
        track: 'blue_rescue_team/1-2-title-screen',
        why: '"If Tornadus says he won, he didn\'t." The other brother, the other chiptune: adventurous, cheerful, epic, hopeful.',
    },
    'northern-desert': {
        boss: 'Landorus',
        track: 'explorers_of_sky/1-21-the-gatekeepers',
        why: 'The brother who kept the score ("It\'s a tie") and remembers the farmer\'s favor: cheerful, playful, hopeful.',
    },
    'wyvern-hill': {
        boss: 'Reshiram',
        track: 'explorers_of_sky/1-7-title-theme',
        why: '"Go and tell Alakazam what I said, word for word." The dragon of truth sends the team on. The owner: "a nice reveal song, could play this when completing an act" (cheerful, triumphant, calm, hopeful).',
    },
    'far-amp-plains': {
        boss: 'Zekrom',
        track: 'explorers_of_sky/1-1-pokemon-exploration-team-theme',
        why: 'The same message from the dragon of ideals: "Worth it. I believed it, which is better." Cheerful, adventurous, hopeful, triumphant.',
    },
    'vast-ice-mountain': {
        boss: 'Kyurem',
        track: 'explorers_of_sky/1-115-defend-globe-ending',
        why: '"I still don\'t know what I was guarding. But I know who. I\'ll keep the wind off him." Calm, bittersweet, sad; a farewell over Alakazam in the snow.',
    },
    'skyreach-bell': {
        boss: 'Chime',
        track: 'blue_rescue_team/1-52-farewell',
        why: 'The chain draws Chime up into the dark: "Tell everyone I\'m sorry. Tell them by name." Sad, bittersweet, calm, lonely; a farewell.',
    },
    // ─── Act 4 ───
    'apple-woods': {
        boss: 'Calyrex',
        track: 'explorers_of_sky/1-138-it-s-not-a-miracle',
        why: 'The harvest table, the little dance, then the crossing over black: the kitchen and the empty chair. Calm, mysterious, sad, bittersweet, hopeful.',
    },
    'tiny-meadow': {
        boss: 'Enamorus',
        track: 'explorers_of_sky/1-136-in-the-morning-sun',
        why: '"Not tied. Just a ribbon. You decide what it\'s for." Bittersweet, hopeful, adventurous; heartfelt.',
    },
    'rock-path': {
        boss: 'Okidogi',
        track: 'rescue_team_dx/1-61-ending-1',
        why: 'The chain breaks for a breath: "We were friends. Three of us." The loyal three on DX\'s two endings and its parting: bittersweet, hopeful, lonely.',
    },
    'side-path': {
        boss: 'Munkidori',
        track: 'rescue_team_dx/1-62-ending-2',
        why: '"I used to know where all the good berries were." The second of the three: bittersweet, lonely, dramatic, cozy, hopeful.',
    },
    'forest-path': {
        boss: 'Fezandipiti',
        track: 'rescue_team_dx/1-60-parting-farewell',
        why: '"Tell them I\'m sorry about that part." The last of the three: "Parting (Farewell)", bittersweet, hopeful, calm.',
    },
    'uproar-forest': {
        boss: 'Ogerpon',
        track: 'rescue_team_dx/1-22-friend-area-forest',
        why: 'The masks given back, and a festival invitation: "Can I come?" "GAPON!" The forest made a friend: cozy, cheerful, playful, adventurous.',
    },
    'crystal-cave-depths': {
        boss: 'Terapagos',
        track: 'explorers_of_sky/1-114-defend-globe',
        why: 'The shell cracks and light spills out, warm and steady: the Stellar Lamp for the Chasm. Calm, epic, bittersweet, hopeful.',
    },
    'silent-chasm': {
        boss: 'Pecharunt',
        track: 'rescue_team_dx/2-1-run-away-fugitives-variation',
        why: 'One by one the friends\' chains give, before the music drops away for Phase 2 (the scene\'s own cues). A variation on "Hold it for me"\'s track (A4-1c): bittersweet, dramatic, adventurous, calm.',
    },
};

/**
 * Each Keeper's own arrival track: what plays under the Keeper's talk until
 * the fight, in place of `BOSS_CUTSCENE_BGM.depths`. Keyed like
 * `BOSS_OUTRO_BGM`, and read on every visit (`keeperSceneMusic` in
 * `keeper-scene.ts` says when it comes in).
 *
 * Act 1 (owner 2026-11-29: "I am not seeing all the categorized songs I made
 * being used efficiently in the story in Act 1", ticket #5206): from the
 * walk-in. Entei's arrival is silent (a solemn Keeper: the music dies) and
 * Lugia's is the Refrain (`lugia-cutscene.ts`), so neither has a row; nor
 * does Bidoof (the template's room).
 *
 * Acts 2 to 4 (ticket #5223, owner playtest 2026-11-29: "no appropriate
 * music is being played in this scene for a lot of the early dialogue",
 * and on Calyrex "would be nice to have better music"): every Keeper scene
 * had opened on the shared room theme, or, for a solemn, loud or unseen
 * Keeper, on silence or the floor's own track until the fight. Each now has
 * a row chosen from the owner's listening pass by its tags and notes against
 * what the Keeper says, and `firstLine` where the arrival changes the music,
 * so the talk always has the Keeper's own track under it. Tracks that played
 * nowhere in a scene before were preferred, a family written as one thread
 * keeps one family (the Regis on Blue Rescue Team's chiptunes, the Forces of
 * Nature on two friend-area ambiences, the lake trio on the arrangements of
 * "At the End of the Road"), and no two Keepers share one
 * (`boss-scene-music.spec.ts`).
 */
export const BOSS_INTRO_BGM: Readonly<Record<string, BossSceneBgm>> = {
    'frosty-forest': {
        boss: 'Articuno',
        track: 'rescue_team_dx/1-42-mt-blaze-peak',
        why: 'Articuno declines to fight and points the way to the mountains still unfinished: adventurous, mysterious, lonely, calm.',
    },
    'mt-thunder': {
        boss: 'Zapdos',
        track: 'explorers_of_sky/1-17-oh-no',
        why: 'The walk-in, cut off by the thunderclap of a loud arrival. The owner: "sudden emergency, great song to time/cut other music with".',
    },
    'mt-blaze': {
        boss: 'Moltres',
        track: 'explorers_of_sky/1-22-outlaw',
        why: 'Two birds in the middle of an accusation: "Outlaw!" (tense, dramatic).',
    },
    'western-cave': {
        boss: 'Mewtwo',
        track: 'explorers_of_sky/1-16-growing-anxiety',
        why: 'The Testing mood, and the silence held one breath too long. The owner: "spooky, good dialogue ambience".',
    },
    'buried-relic': {
        boss: 'Mew',
        track: 'rescue_team_dx/1-81-puzzling',
        why: 'Mew\'s quiz: calm, mysterious; a reveal played as comedy.',
    },
    'lightning-field': {
        boss: 'Raikou',
        track: 'rescue_team_dx/1-6-there-s-trouble',
        why: 'A swift arrival and a question about waiting: adventurous, mysterious, dramatic, tense.',
    },
    'northwind-field': {
        boss: 'Suicune',
        track: 'blue_rescue_team/1-47-world-calamity',
        why: 'The springs going gray: the act\'s trouble arriving early. Adventurous, mysterious, dramatic, bittersweet, hopeful.',
    },

    // ─── Act 2 ───
    'mt-faraway': {
        boss: 'Ho-Oh',
        track: 'rescue_team_dx/1-19-during-an-adventure',
        why: 'A keeper tending the fire of a tower that is already ash, then Raikou bursting in to be seen: calm, mysterious, bittersweet, lonely, sacred, tense (sacred, farewell).',
        firstLine: true,
    },
    'purity-forest': {
        boss: 'Celebi',
        track: 'rescue_team_dx/1-79-friend-area-enclosed-island',
        why: '"It\'s you early!": a time-hopper avoiding everything in a lovely forest. Playful, adventurous, mysterious.',
    },
    'aegis-cave-rock': {
        boss: 'Regirock',
        track: 'blue_rescue_team/1-44-magma-cavern',
        why: 'The archive\'s filing clerk, sorting pebbles and dust: adventurous, mysterious, tense. The Regi family on Blue Rescue Team\'s chiptunes, as their after-battle tracks are.',
        firstLine: true,
    },
    'aegis-cave-ice': {
        boss: 'Regice',
        track: 'blue_rescue_team/1-39-frosty-forest',
        why: 'The reading room in the ice ("Shh."): mysterious, adventurous, tense. A Regi on Blue Rescue Team\'s chiptunes.',
    },
    'aegis-cave-steel': {
        boss: 'Registeel',
        track: 'blue_rescue_team/1-25-sinister-woods',
        why: '"HALT. Paws where I can see them": the suspicious guard. Mysterious, eerie, tense. A Regi on Blue Rescue Team\'s chiptunes.',
        firstLine: true,
    },
    'pitfall-valley': {
        boss: 'Latias',
        track: 'rescue_team_dx/1-4-personality-quiz',
        why: 'Latias on the ledge, glad the team came and afraid for her brother: bittersweet, hopeful, calm, cozy (heartfelt).',
    },
    'northern-range': {
        boss: 'Latios',
        track: 'explorers_of_sky/1-59-hidden-highland',
        why: 'Latios holding a whole gray mountain by memory, and asking to be knocked loose: tense, dramatic, bittersweet, sacred.',
        firstLine: true,
    },
    'stormy-sea': {
        boss: 'Kyogre',
        track: 'rescue_team_dx/1-76-friend-area-seafloor-cave',
        why: 'The thing under the storm, forgetting where the sand was: "Underwater ambience" (sea, eerie, tense, dramatic, epic). Groudon\'s arrival is its fire-side twin.',
    },
    'magma-cavern': {
        boss: 'Groudon',
        track: 'rescue_team_dx/1-77-friend-area-volcanic-pit',
        why: '"GRAH." over the lava, then very quiet at "even before": "fire/bubbling lava/hot ambience" (mysterious, tense, dramatic). Kyogre\'s arrival is its sea-side twin.',
        firstLine: true,
    },
    'sky-tower': {
        boss: 'Rayquaza',
        track: 'rescue_team_dx/1-55-rayquaza-s-domain',
        why: 'Rayquaza laughing above the clouds, and quietly saying the silence is hungrier: its own domain, "ambient windy sounds" (calm, eerie, tense, dramatic, sacred).',
        firstLine: true,
    },
    'meteor-cave': {
        boss: 'Deoxys',
        track: 'explorers_of_sky/1-130-dark-ice-mountain',
        why: 'A visitor measuring the locals, then counting the stars that went quiet: adventurous, mysterious, eerie.',
    },
    'wish-cave': {
        boss: 'Jirachi',
        track: 'explorers_of_sky/2-2-on-the-beach-at-dusk-alternate-arrangement-unused',
        why: 'Jirachi says something walked through the well, and the Partner asks for one minute about Jirachi: the beach where the pair met, in another arrangement (cozy, calm, bittersweet, hopeful). The goodbye after is the pass\'s own track.',
    },
    'foggy-forest': {
        boss: 'Uxie',
        track: 'explorers_of_sky/1-3-welcome-to-the-world-of-pokemon',
        why: 'Uxie explains what crossing between worlds costs, shelf four under the water: calm, cozy, mysterious, on the track named for arriving in this world.',
    },
    'quicksand-cave': {
        boss: 'Mesprit',
        track: 'explorers_of_sky/1-79-do-your-best-as-always',
        why: '"Walking in step and pretending you\'re not": warm teasing before the heavy part. Calm, cheerful, playful.',
    },
    'crystal-crossing': {
        boss: 'Azelf',
        track: 'blue_rescue_team/1-8-at-the-end-of-the-road',
        why: 'One question, and Azelf waits: tense, mysterious (reveal). The lake trio share "At the End of the Road": Mesprit and Uxie make up to two arrangements of it.',
    },
    'rascal-chase': {
        boss: 'Team Rascal',
        track: 'blue_rescue_team/1-36-stop-thief',
        why: 'The gang cornered at the end of the drain, introducing themselves: tense, adventurous, playful (comedy). They escape to the other "Stop Thief!".',
    },

    // ─── Act 3 ───
    'temporal-tower': {
        boss: 'Dialga',
        track: 'explorers_of_sky/1-66-temporal-pinnacle',
        why: 'A clock stuck at twelve past four for an hour, and the shelf that keeps pulling east: the top of the tower, "ambient" (mysterious, eerie, tense).',
        firstLine: true,
    },
    'spacial-rift': {
        boss: 'Palkia',
        track: 'rescue_team_dx/2-4-at-the-end-of-the-road-alternate-arrangement-3',
        why: 'Palkia folds the rooms of forgotten places, and one will not fold: mysterious, eerie, tense, "even lower pitched". The Hour Before, where Palkia brings the fold, opens on the same theme.',
        firstLine: true,
    },
    'miracle-sea': {
        boss: 'Phione',
        track: 'explorers_of_sky/1-56-brine-cave',
        why: '"One fewer wave." (it adds two): playful, adventurous, calm, by the sea.',
    },
    'world-abyss': {
        boss: 'Giratina',
        track: 'rescue_team_dx/1-58-the-other-side',
        why: 'The world turned over, the last things hanging in it, and the Partner\'s door: "thought provoking dialogue ambience" (calm, mysterious, eerie, sad, lonely). The other side, Giratina\'s own.',
        firstLine: true,
    },
    'concealed-ruins': {
        boss: 'Regigigas',
        track: 'blue_rescue_team/1-26-danger',
        why: '"THREE. TOGETHER.": the giant the three Regis waited for, grinding awake. Tense, dramatic, on the Regis\' Blue Rescue Team chiptunes.',
        firstLine: true,
    },
    'the-nightmare': {
        boss: 'Cresselia',
        track: 'explorers_of_sky/1-94-in-the-nightmare',
        why: 'A room of sleepers who will not wake, and Cresselia cross with the dark one: eerie, calm (dread).',
    },
    'dark-crater': {
        boss: 'Darkrai',
        track: 'explorers_of_sky/1-67-down-a-dark-path',
        why: '"A feared place is a remembered place", and Evensong, which nobody feared: eerie, tense. It returns at the Chasm\'s mouth (A4-5a).',
        firstLine: true,
    },
    'hidden-land': {
        boss: 'Arceus',
        track: 'rescue_team_dx/1-65-friend-area-oceanic',
        why: 'A sky of lit wells, "Chosen is a job. Answered is a friendship": calm, cozy, mysterious, sacred.',
    },
    'sky-peak-summit': {
        boss: 'Shaymin',
        track: 'explorers_of_sky/1-101-marowak-dojo',
        why: 'A flower that wants a thank-you note by Thursday: calm, playful, cheerful.',
    },
    'wyvern-hill': {
        boss: 'Reshiram',
        track: 'explorers_of_sky/1-63-in-the-hands-of-fate',
        why: '"Whoever holds it in shape by memory will likely be forgotten along with it": dramatic, calm, sad, bittersweet, lonely (farewell).',
        firstLine: true,
    },
    'far-amp-plains': {
        boss: 'Zekrom',
        track: 'explorers_of_sky/1-141-life-goes-on-ending',
        why: '"Some things you do because someone must. Even when they cost": dramatic, bittersweet, hopeful (heartfelt).',
        firstLine: true,
    },
    'vast-ice-mountain': {
        boss: 'Kyurem',
        track: 'rescue_team_dx/1-48-mt-freeze-peak',
        why: '"I\'m good at being left over": the guardian who stayed, on a summit, with Alakazam in the snow behind it. Adventurous, mysterious, tense, lonely.',
        firstLine: true,
    },
    'skyreach-bell': {
        boss: 'Chime',
        track: 'explorers_of_sky/1-105-air-of-unease',
        why: 'Chime\'s confession under the bell: who it belongs to, and fourteen past six. Mysterious, eerie, bittersweet, tense (reveal, dread).',
        firstLine: true,
    },

    // ─── Act 4 ───
    'apple-woods': {
        boss: 'Calyrex',
        track: 'rescue_team_dx/1-5-awakening',
        why: 'The steeds bicker over the king, and a carrot gives him back his word, Harvest: cheerful, cozy, calm, and the owner\'s note "thankful". Owner on A4-1b: "would be nice to have better music" (it was the shared room theme).',
    },
    'tiny-meadow': {
        boss: 'Enamorus',
        track: 'rescue_team_dx/1-20-friend-area-field',
        why: '"Love! Love, love, love." and ribbons that never hold: adventurous, playful, cheerful, cozy, in a meadow.',
    },
    'rock-path': {
        boss: 'Okidogi',
        track: 'rescue_team_dx/1-15-monster-house',
        why: '"RAWF. Toll road. Pay up.": the chain flaring, "sudden panic" (adventurous, tense, dramatic).',
        firstLine: true,
    },
    'side-path': {
        boss: 'Munkidori',
        track: 'rescue_team_dx/1-67-friend-area-caves',
        why: 'A joke that is only a forgotten thing, and an itch for the hero\'s kitchen: adventurous, mysterious, tense, lonely.',
    },
    'forest-path': {
        boss: 'Fezandipiti',
        track: 'rescue_team_dx/1-82-oddity-cave-gates-to-infinity-medley',
        why: '"Isn\'t this chain becoming?": the show-off, on a showy medley (adventurous, mysterious, playful, triumphant).',
    },
    'uproar-forest': {
        boss: 'Ogerpon',
        track: 'explorers_of_sky/1-53-deep-dusk-forest',
        why: 'A mask in a bush, a cry from somewhere else, and "THIEVES": hide and seek in a forest, playful, mysterious, eerie, tense. It used to play over the floor\'s own track.',
        firstLine: true,
    },
    'crystal-cave-depths': {
        boss: 'Terapagos',
        track: 'explorers_of_sky/1-43-crystal-cave',
        why: '"A single crystal note", and light for the dark floors below: calm, adventurous, mysterious.',
    },
    'silent-chasm': {
        boss: 'Pecharunt',
        track: 'explorers_of_sky/1-39-rising-fear',
        why: 'The buyer at last, on its hoard: "Have a mochi!" and the three friends dragged up on their chains. The owner\'s note: "evil scheming music" (tense, dramatic).',
    },
};

/**
 * The Act 1 guardians' own fight track, in place of
 * `BOSS_CUTSCENE_BGM.fight` (Bidoof keeps it; Lugia's is Defy the Legends,
 * `lugia-cutscene.ts`). The three beasts, written as siblings, fight to
 * the three arrangements of one theme, each lower and slower than the last.
 */
export const BOSS_FIGHT_BGM: Readonly<Record<string, BossSceneBgm>> = {
    'frosty-forest': {
        boss: 'Articuno',
        track: 'explorers_of_sky/1-19-boss-battle',
        why: 'The revisit\'s fight (the first meeting is a pass): adventurous, tense, dramatic, epic.',
    },
    'mt-thunder': {
        boss: 'Zapdos',
        track: 'rescue_team_dx/1-56-defy-the-legends-versus-legendary',
        why: 'The first legendary bird the team fights: "epic boss battle".',
    },
    'mt-blaze': {
        boss: 'Moltres',
        track: 'blue_rescue_team/1-22-versus-boss',
        why: 'The quarrel settled by strength: adventurous, dramatic, epic.',
    },
    'western-cave': {
        boss: 'Mewtwo',
        track: 'explorers_of_sky/1-60-battle-against-dusknoir',
        why: 'A cold test, not a brawl: tense, dramatic, eerie.',
    },
    'buried-relic': {
        boss: 'Mew',
        track: 'blue_rescue_team/1-45-monster-house',
        why: 'The quiz\'s practical: playful, dramatic, tense.',
    },
    'lightning-field': {
        boss: 'Raikou',
        track: 'rescue_team_dx/2-5-danger-there-s-trouble-alternate-arrangement-1',
        why: 'The first of the siblings. The owner: "dangerous encounter" (tense, dramatic, eerie).',
    },
    'deep-dark-crater': {
        boss: 'Entei',
        track: 'rescue_team_dx/2-6-danger-there-s-trouble-alternate-arrangement-2',
        why: 'The second sibling, the solemn one. The owner: "same as 87, but lower pitch/slower".',
    },
    'northwind-field': {
        boss: 'Suicune',
        track: 'rescue_team_dx/2-7-danger-there-s-trouble-alternate-arrangement-3',
        why: 'The last of the three, the lowest and slowest arrangement of the siblings\' theme.',
    },
};

/**
 * A Keeper scene's own mid-scene cue (`{ music }` in its blocks) where the
 * scene turns: a track no other table names. Calyrex's crossing (A4-1b,
 * ticket #5223): the meal's joke stops at "Show me.", and the hero's
 * memory of a kitchen is told over black.
 */
export const KEEPER_CUE_BGM = {
    /** Mysterious, bittersweet, calm, sad, hopeful (farewell, heartfelt). */
    crossing: 'rescue_team_dx/1-43-escape-through-the-snow',
} as const;

/**
 * The story scenes said on a dungeon floor (`story-floor-encounters.config.ts`)
 * that have a track of their own, keyed by beat (ticket #5223). The floor's
 * own track crossfades to it as the scene starts and comes back when it
 * ends. The mochi-bound rescues keep the floor's track (a line or two over a
 * mini-boss fought on the live floor), and the dreaming star is said in the
 * silence its own narration asks for.
 */
export const STORY_FLOOR_BGM: Readonly<Record<string, BossSceneBgm>> = {
    'act4.mouth': {
        boss: 'Darkrai',
        track: 'explorers_of_sky/1-67-down-a-dark-path',
        why: 'Darkrai at the Chasm\'s mouth, parting its nightmares for the team: its own theme from the crater (A3-5b) again (eerie, tense).',
    },
    'act4.lost-and-found': {
        boss: 'Chime',
        track: 'blue_rescue_team/1-52-farewell',
        why: 'Chime bound in the hoard, counting, sorry: the track the chain drew it away on at the bell (A3-3d), taken up again. Sad, bittersweet, calm, lonely.',
    },
};

/** A floor scene's own track (`STORY_FLOOR_BGM`), or null where the floor's own track (or silence) is its bed. */
export function storyFloorTrack(beat: string): string | null {
    return Object.hasOwn(STORY_FLOOR_BGM, beat) ? STORY_FLOOR_BGM[beat].track : null;
}

/** A boss's own arrival track (`BOSS_INTRO_BGM`), or null where it keeps the shared one. */
export function bossIntroTrack(dungeonId: string): string | null {
    return bossIntroRow(dungeonId)?.track ?? null;
}

/** A boss's arrival row (`BOSS_INTRO_BGM`): its track and whether it waits for the first line. */
export function bossIntroRow(dungeonId: string): BossSceneBgm | null {
    return Object.hasOwn(BOSS_INTRO_BGM, dungeonId) ? BOSS_INTRO_BGM[dungeonId] : null;
}

/** A boss's own fight track (`BOSS_FIGHT_BGM`), or null where it keeps the shared one. */
export function bossFightTrack(dungeonId: string): string | null {
    return Object.hasOwn(BOSS_FIGHT_BGM, dungeonId) ? BOSS_FIGHT_BGM[dungeonId].track : null;
}

/** A boss's own after-battle track (`BOSS_OUTRO_BGM`), or null where it keeps the template's. */
export function bossOutroTrack(dungeonId: string): string | null {
    return Object.hasOwn(BOSS_OUTRO_BGM, dungeonId) ? BOSS_OUTRO_BGM[dungeonId].track : null;
}
