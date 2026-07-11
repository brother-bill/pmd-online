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

export const HUB_BGM = 'explorers_of_sky/1-14-treasure-town';

/**
 * Screen themes outside the `sound/` library: `feature/` paths resolve
 * against the CDN root (MusicService.trackUrl). Playing these through
 * MusicService keeps them on the master/music volume sliders — the menu
 * theme used to bypass the mixer at a hardcoded whisper.
 */
export const MENU_BGM = 'feature/main-menu/002-TopMenuTheme';
export const QUIZ_BGM = 'feature/personality-quiz/quiz-music.ogg';

/** Default fight music on a boss floor without a scripted cutscene. */
export const BOSS_BATTLE_BGM = 'explorers_of_sky/1-19-boss-battle';

/** Every theme tag maps to a looping dungeon track from the EoS gamerip. */
const THEME_BGM: Record<ThemeTag, string> = {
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
const DUNGEON_BGM_OVERRIDES: Record<string, string> = {
    'tiny-woods': 'blue_rescue_team/1-7-tiny-woods',
    'frosty-forest': 'blue_rescue_team/1-39-frosty-forest',
    'mt-blaze': 'blue_rescue_team/1-34-mt-blaze',
};

/** Looping BGM for a dungeon's regular floors (1–5). */
export function bgmForDungeon(def: DungeonDef): string {
    return DUNGEON_BGM_OVERRIDES[def.id] ?? THEME_BGM[def.themeTags[0]] ?? THEME_BGM.cave;
}

/** Boss cutscene score, shared by every guardian (doc 03 §1). */
export const BOSS_CUTSCENE_BGM = {
    /** Ominous empty boss room + post-battle confrontation. */
    depths: 'explorers_of_sky/1-6-in-the-depths-of-the-pit',
    /** Bidoof snaps — battle spool-up and the fight itself. */
    fight: 'explorers_of_sky/1-68-dialga-s-fight-to-the-finish',
    /** Reconciliation + life savings. */
    heartwarming: 'explorers_of_sky/1-15-heartwarming',
} as const;
