import { BALANCE } from '../../../../shared/config/balance.config';
import { favoriteTracks, isRetiredTrack } from '../../../../shared/config/music-catalog';
import {
    RESTAURANT_DAY_TRACKS,
    RESTAURANT_LOBBY_BGM,
    RESTAURANT_RADIO_TRACKS,
    RESTAURANT_RECORD_TRACKS,
    RESTAURANT_RESULTS_STING,
    RESTAURANT_RETIRED_RADIO_TRACKS,
} from '../../../../shared/config/music-registry';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';

/**
 * A lost day's results (R19): EoS's "Jingle ~ Dungeon K.O." — the team-fainted
 * cue, played once. The won day's job-clear theme was the same cue for both,
 * and a lost day sounded like a party. It is one of the CDN's fanfares, which
 * live under `sound/fanfare/<game>/` (not beside the soundtrack), so its id
 * carries the `fanfare/` folder and `musicTrackPath` resolves it like any
 * track.
 */
export const RESTAURANT_LOST_STING = 'fanfare/explorers_of_sky/2-10-jingle-dungeon-k-o';

/** The lost sting's length on the CDN (320 kbps, measured 2026-09-24: 2.98 s). */
export const RESTAURANT_LOST_STING_SECONDS = 3;

/**
 * What the café is playing, read off the machine's state (doc 45 §16.1).
 *
 * Pure, so the music is SYNCED STATE rather than a local choice: two clients
 * holding the same `KitchenState` name the same track, a late joiner's
 * snapshot names it on its first frame, and a new host carries it on — none
 * of that needs a message beyond the `ia` (or planning's `radio { at }`)
 * that moved `state.radio`.
 *
 * - `ended` / `over` — the results sting, whatever the dial says (§D1):
 *   the lost sting when the run's day was lost, the job-clear theme otherwise.
 * - the dial on 1…n — that entry of the run's playlist.
 * - the dial on 0 ("today's track") — in planning, the café's own lobby
 *   theme; in a day, that day's row of `RESTAURANT_DAY_TRACKS`; a one-day
 *   service (no radio state) is day 1.
 *
 * A playlist entry is a string off the wire, so only a track this registry
 * knows is ever played; anything else falls back to today's track rather
 * than asking the CDN for whatever a peer wrote.
 *
 * `pick` is the head chef's song between services (`cafe-song.ts`), which a
 * service with no dial (a one-day service, the tutorial, the Zosma café's)
 * plays instead of day 1's track. A run has its dial, and the dial wins.
 */
export function radioTrack(state: Pick<KitchenState, 'phase' | 'run' | 'radio'>, pick = ''): string {
    if (state.phase === 'ended' || state.phase === 'over') {
        return state.run?.status === 'lost' ? RESTAURANT_LOST_STING : RESTAURANT_RESULTS_STING;
    }
    const radio = state.radio;
    const picked = radio && radio.at > 0 ? radio.playlist[radio.at - 1] : undefined;
    if (picked !== undefined && isRadioTrack(picked)) return picked;
    if (!radio && pick !== '' && isRadioTrack(pick)) return pick;
    if (state.phase === 'planning') return RESTAURANT_LOBBY_BGM;
    return dayTrack(state.run?.day ?? 1);
}

/**
 * What the café plays between services: the head chef's pick when it is a
 * track the radio knows, the café's own theme otherwise (`''`, an older
 * peer, a pick this build does not ship).
 */
export function lobbyTrack(pick: string): string {
    return pick !== '' && isRadioTrack(pick) ? pick : RESTAURANT_LOBBY_BGM;
}

/** Day N's own track (1-based); a day past the table wraps rather than going silent. */
export function dayTrack(day: number): string {
    const n = RESTAURANT_DAY_TRACKS.length;
    const i = (((Math.trunc(day) - 1) % n) + n) % n;
    return RESTAURANT_DAY_TRACKS[i];
}

/**
 * The owner's favorites the jukebox carries beyond the day tracks, the shelf
 * and the records (owner 2026-11-28: every "nice song +1" is the head chef's
 * to choose). Derived from the music catalog (`favorite`), so a track the
 * owner marks later joins every new run's playlist without a list edit; a
 * favorite already on the dial elsewhere is not listed twice, and a record
 * keeps its quest. Library order.
 */
export const RESTAURANT_FAVORITE_TRACKS: readonly string[] = (() => {
    const elsewhere = new Set([
        ...RESTAURANT_DAY_TRACKS,
        ...RESTAURANT_RADIO_TRACKS,
        ...RESTAURANT_RECORD_TRACKS,
        RESTAURANT_LOBBY_BGM,
    ]);
    return favoriteTracks()
        .map(track => track.id)
        .filter(id => !elsewhere.has(id));
})();

const RADIO_TRACKS: ReadonlySet<string> = new Set(
    [
        ...RESTAURANT_DAY_TRACKS,
        ...RESTAURANT_RADIO_TRACKS,
        ...RESTAURANT_FAVORITE_TRACKS,
        ...RESTAURANT_RECORD_TRACKS,
        ...RESTAURANT_RETIRED_RADIO_TRACKS,
        RESTAURANT_LOBBY_BGM,
    ].filter(track => !isRetiredTrack(track)),
);

/**
 * A track the radio may play: a day track, one off the radio's shelf (or
 * the shelf before its rework), a favorite, an earnable record, or the
 * café's own theme, never a track the music catalog retired. A peer on an
 * older build does not know a newer shelf's ids, so it plays today's track
 * for them instead.
 */
export function isRadioTrack(track: string): boolean {
    return RADIO_TRACKS.has(track);
}

/**
 * The playlist a run fixes at `start` (`KitchenRunSetup.playlist`, §16.1):
 * the ten day tracks, then the radio's own shelf (`RESTAURANT_RADIO_TRACKS`,
 * on every run), then the owner's favorites (`RESTAURANT_FAVORITE_TRACKS`,
 * on every run), then the host's earned records in the registry's order —
 * unknown or duplicate ids dropped, capped at the machine's own
 * `playlistMax` so the setup always parses.
 */
export function runPlaylist(earnedRecords: readonly string[] = []): string[] {
    const earned = new Set(earnedRecords);
    const records = RESTAURANT_RECORD_TRACKS.filter(track => earned.has(track));
    return [...RESTAURANT_DAY_TRACKS, ...RESTAURANT_RADIO_TRACKS, ...RESTAURANT_FAVORITE_TRACKS, ...records]
        .filter(track => !isRetiredTrack(track))
        .slice(0, BALANCE.restaurant.run.playlistMax);
}

/**
 * Each track's title key (`story.restaurant.radio.track.*`) — titles are UI
 * strings, keyed like any other. Three of the day tracks are on the list
 * twice in different games' arrangements, so a day track's title names its
 * game; on the radio's shelf only a friend area, which every game has, does.
 */
export const RADIO_TRACK_TITLE_KEYS: Readonly<Record<string, string>> = {
    'explorers_of_sky/1-27-spinda-s-cafe': 'story.restaurant.radio.track.spindasCafe',
    'explorers_of_sky/1-13-job-clear': 'story.restaurant.radio.track.jobClear',
    [RESTAURANT_LOST_STING]: 'story.restaurant.radio.track.dungeonKo',
    'explorers_of_sky/1-28-ludicolo-dance': 'story.restaurant.radio.track.ludicoloDance',
    'explorers_of_sky/1-25-kecleon-s-shop': 'story.restaurant.radio.track.kecleonShopEos',
    'blue_rescue_team/1-14-pokemon-square': 'story.restaurant.radio.track.pokemonSquareRt',
    'rescue_team_dx/1-16-kecleon-shop': 'story.restaurant.radio.track.kecleonShopDx',
    'explorers_of_sky/1-80-shaymin-village': 'story.restaurant.radio.track.shayminVillage',
    'explorers_of_sky/1-14-treasure-town': 'story.restaurant.radio.track.treasureTown',
    'blue_rescue_team/1-15-friend-area-field': 'story.restaurant.radio.track.friendAreaFieldRt',
    'blue_rescue_team/1-35-kecleon-shop': 'story.restaurant.radio.track.kecleonShopRt',
    'rescue_team_dx/1-20-friend-area-field': 'story.restaurant.radio.track.friendAreaFieldDx',
    'explorers_of_sky/1-11-wigglytuff-s-guild-remix': 'story.restaurant.radio.track.guildRemix',
    'explorers_of_sky/1-4-on-the-beach-at-dusk': 'story.restaurant.radio.track.beachAtDusk',
    'explorers_of_sky/1-45-at-the-end-of-the-day': 'story.restaurant.radio.track.endOfTheDay',
    'blue_rescue_team/1-24-makuhita-dojo': 'story.restaurant.radio.track.makuhitaDojo',
    'custom/stadium-rave': 'story.restaurant.radio.track.stadiumRave',
    // The radio's own shelf (`RESTAURANT_RADIO_TRACKS`). A tune more than
    // one game ships names the game it is from.
    'explorers_of_sky/1-3-welcome-to-the-world-of-pokemon': 'story.restaurant.radio.track.welcomeToTheWorld',
    'blue_rescue_team/1-9-happiness': 'story.restaurant.radio.track.happiness',
    'explorers_of_sky/1-5-beach-cave': 'story.restaurant.radio.track.beachCave',
    'blue_rescue_team/1-7-tiny-woods': 'story.restaurant.radio.track.tinyWoodsRt',
    'explorers_of_sky/1-29-apple-woods': 'story.restaurant.radio.track.appleWoods',
    'explorers_of_sky/1-12-drenched-bluff': 'story.restaurant.radio.track.drenchedBluff',
    'explorers_of_sky/1-55-treeshroud-forest': 'story.restaurant.radio.track.treeshroudForest',
    'explorers_of_sky/1-43-crystal-cave': 'story.restaurant.radio.track.crystalCave',
    'explorers_of_sky/1-44-crystal-crossing': 'story.restaurant.radio.track.crystalCrossing',
    'explorers_of_sky/1-89-miracle-sea': 'story.restaurant.radio.track.miracleSea',
    'explorers_of_sky/1-40-northern-desert': 'story.restaurant.radio.track.northernDesert',
    'explorers_of_sky/1-30-craggy-coast': 'story.restaurant.radio.track.craggyCoast',
    'explorers_of_sky/1-32-mt-horn': 'story.restaurant.radio.track.mtHorn',
    'blue_rescue_team/1-30-great-canyon': 'story.restaurant.radio.track.greatCanyonRt',
    'blue_rescue_team/1-39-frosty-forest': 'story.restaurant.radio.track.frostyForestRt',
    'blue_rescue_team/1-28-mt-thunder': 'story.restaurant.radio.track.mtThunderRt',
    'blue_rescue_team/1-34-mt-blaze': 'story.restaurant.radio.track.mtBlazeRt',
    'blue_rescue_team/1-58-buried-relic': 'story.restaurant.radio.track.buriedRelicRt',
    'rescue_team_dx/1-82-oddity-cave-gates-to-infinity-medley': 'story.restaurant.radio.track.oddityCaveMedley',
    'explorers_of_sky/1-58-hidden-land': 'story.restaurant.radio.track.hiddenLand',
    'explorers_of_sky/1-61-time-gear': 'story.restaurant.radio.track.timeGear',
    'explorers_of_sky/1-62-through-the-sea-of-time': 'story.restaurant.radio.track.seaOfTime',
    'explorers_of_sky/1-64-temporal-tower': 'story.restaurant.radio.track.temporalTower',
    'blue_rescue_team/1-48-sky-tower': 'story.restaurant.radio.track.skyTowerRt',
    'rescue_team_dx/1-55-rayquaza-s-domain': 'story.restaurant.radio.track.rayquazasDomain',
    'explorers_of_sky/1-19-boss-battle': 'story.restaurant.radio.track.bossBattleEos',
    'blue_rescue_team/1-50-defy-the-legends-versus-legendary': 'story.restaurant.radio.track.defyTheLegendsRt',
    'explorers_of_sky/1-68-dialga-s-fight-to-the-finish': 'story.restaurant.radio.track.dialgasFight',
    'explorers_of_sky/1-70-don-t-ever-forget': 'story.restaurant.radio.track.dontEverForget',
    'blue_rescue_team/1-54-time-of-reunion': 'story.restaurant.radio.track.timeOfReunion',
    'explorers_of_sky/1-76-ending-theme': 'story.restaurant.radio.track.endingThemeEos',
    'explorers_of_sky/1-1-pokemon-exploration-team-theme': 'story.restaurant.radio.track.explorationTeamTheme',
    // The owner's two originals (2026-11-29), not from a game; Night Town plays on in saved runs.
    'original/sacred-shrine': 'story.restaurant.radio.track.sacredShrine',
    // By kamikazeC300, the night's music (2026-12-26).
    'custom/realm-of-sovereign-grimoire': 'story.restaurant.radio.track.sovereignGrimoire',
    'original/night-town': 'story.restaurant.radio.track.nightTown',
    // The owner's favorites (`RESTAURANT_FAVORITE_TRACKS`, from the music
    // catalog). `radio-track.spec.ts` fails on a favorite with no row here.
    'rescue_team_dx/1-24-friend-area-swamp': 'story.restaurant.radio.track.friendAreaSwampDx',
    'rescue_team_dx/1-30-danger-there-s-trouble': 'story.restaurant.radio.track.dangerTrouble',
    'rescue_team_dx/1-32-mt-thunder': 'story.restaurant.radio.track.mtThunderDx',
    'rescue_team_dx/1-34-great-canyon': 'story.restaurant.radio.track.greatCanyonDx',
    'rescue_team_dx/1-37-run-away-fugitives': 'story.restaurant.radio.track.runAwayFugitives',
    'rescue_team_dx/1-41-mt-blaze': 'story.restaurant.radio.track.mtBlazeDx',
    'rescue_team_dx/1-47-mt-freeze': 'story.restaurant.radio.track.mtFreezeDx',
    'rescue_team_dx/1-51-world-calamity': 'story.restaurant.radio.track.worldCalamityDx',
    'rescue_team_dx/1-53-sky-tower': 'story.restaurant.radio.track.skyTowerDx',
    'rescue_team_dx/1-71-stormy-sea': 'story.restaurant.radio.track.stormySeaDx',
    'rescue_team_dx/1-72-buried-relic': 'story.restaurant.radio.track.buriedRelicDx',
    'explorers_of_sky/1-20-time-gear-remix': 'story.restaurant.radio.track.timeGearRemix',
    'explorers_of_sky/1-72-farther-away': 'story.restaurant.radio.track.fartherAway',
    'explorers_of_sky/1-87-blizzard-island-rescue-team-medley': 'story.restaurant.radio.track.blizzardIslandMedley',
    'explorers_of_sky/1-95-palkia-s-onslaught': 'story.restaurant.radio.track.palkiasOnslaught',
    'explorers_of_sky/1-116-spring-cave': 'story.restaurant.radio.track.springCave',
    // The shelf before 2026-11-26 (`RESTAURANT_RETIRED_RADIO_TRACKS`): saved runs still play it.
    'explorers_of_sky/1-9-guildmaster-wigglytuff': 'story.restaurant.radio.track.guildmasterWigglytuff',
    'explorers_of_sky/1-79-do-your-best-as-always': 'story.restaurant.radio.track.doYourBest',
    'explorers_of_sky/1-83-sky-peak-prairie': 'story.restaurant.radio.track.skyPeakPrairie',
    'explorers_of_sky/1-101-marowak-dojo': 'story.restaurant.radio.track.marowakDojo',
    'explorers_of_sky/1-110-a-fun-exploration': 'story.restaurant.radio.track.funExploration',
    'explorers_of_sky/1-126-for-a-new-life': 'story.restaurant.radio.track.forANewLife',
    'explorers_of_sky/1-133-proud-accomplishment': 'story.restaurant.radio.track.proudAccomplishment',
    'explorers_of_sky/1-136-in-the-morning-sun': 'story.restaurant.radio.track.inTheMorningSun',
    'explorers_of_sky/1-137-a-new-world': 'story.restaurant.radio.track.aNewWorld',
    'blue_rescue_team/1-19-friend-area-swamp': 'story.restaurant.radio.track.friendAreaSwampRt',
    'blue_rescue_team/1-23-friend-area-lab': 'story.restaurant.radio.track.friendAreaLabRt',
    'blue_rescue_team/1-55-friend-area-oceanic': 'story.restaurant.radio.track.friendAreaOceanicRt',
    'blue_rescue_team/2-1-goofy-unused-1': 'story.restaurant.radio.track.goofy',
    'blue_rescue_team/2-2-training-unused-2': 'story.restaurant.radio.track.training',
    'rescue_team_dx/1-19-during-an-adventure': 'story.restaurant.radio.track.duringAnAdventure',
    'rescue_team_dx/1-69-friend-area-southern-island': 'story.restaurant.radio.track.friendAreaSouthernIslandDx',
    'rescue_team_dx/1-70-friend-area-final-island': 'story.restaurant.radio.track.friendAreaFinalIslandDx',
    'rescue_team_dx/1-74-friend-area-deep-sea-current': 'story.restaurant.radio.track.friendAreaDeepSeaCurrentDx',
    'rescue_team_dx/1-78-friend-area-stratos-lookout': 'story.restaurant.radio.track.friendAreaStratosLookoutDx',
    'rescue_team_dx/1-79-friend-area-enclosed-island': 'story.restaurant.radio.track.friendAreaEnclosedIslandDx',
};

/** The i18n key naming a track; an unlisted one reads as "a song". */
export function radioTitleKey(track: string): string {
    return RADIO_TRACK_TITLE_KEYS[track] ?? 'story.restaurant.radio.track.unknown';
}
