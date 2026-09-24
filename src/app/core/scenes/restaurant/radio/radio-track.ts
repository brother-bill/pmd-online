import { BALANCE } from '../../../../shared/config/balance.config';
import {
    RESTAURANT_DAY_TRACKS,
    RESTAURANT_LOBBY_BGM,
    RESTAURANT_RECORD_TRACKS,
    RESTAURANT_RESULTS_STING,
} from '../../../../shared/config/music-registry';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';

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
 */
export function radioTrack(state: Pick<KitchenState, 'phase' | 'run' | 'radio'>): string {
    if (state.phase === 'ended' || state.phase === 'over') {
        return state.run?.status === 'lost' ? RESTAURANT_LOST_STING : RESTAURANT_RESULTS_STING;
    }
    const radio = state.radio;
    const picked = radio && radio.at > 0 ? radio.playlist[radio.at - 1] : undefined;
    if (picked !== undefined && isRadioTrack(picked)) return picked;
    if (state.phase === 'planning') return RESTAURANT_LOBBY_BGM;
    return dayTrack(state.run?.day ?? 1);
}

/** Day N's own track (1-based); a day past the table wraps rather than going silent. */
export function dayTrack(day: number): string {
    const n = RESTAURANT_DAY_TRACKS.length;
    const i = (((Math.trunc(day) - 1) % n) + n) % n;
    return RESTAURANT_DAY_TRACKS[i];
}

const RADIO_TRACKS: ReadonlySet<string> = new Set([
    ...RESTAURANT_DAY_TRACKS,
    ...RESTAURANT_RECORD_TRACKS,
    RESTAURANT_LOBBY_BGM,
]);

/** A track the radio may play: a day track, an earnable record, or the café's own theme. */
export function isRadioTrack(track: string): boolean {
    return RADIO_TRACKS.has(track);
}

/**
 * The playlist a run fixes at `start` (`KitchenRunSetup.playlist`, §16.1):
 * the ten day tracks, then the host's earned records in the registry's
 * order — unknown or duplicate ids dropped, capped at the machine's own
 * `playlistMax` so the setup always parses.
 */
export function runPlaylist(earnedRecords: readonly string[] = []): string[] {
    const earned = new Set(earnedRecords);
    const records = RESTAURANT_RECORD_TRACKS.filter(track => earned.has(track));
    return [...RESTAURANT_DAY_TRACKS, ...records].slice(0, BALANCE.restaurant.run.playlistMax);
}

/**
 * Each track's title key (`story.restaurant.radio.track.*`) — titles are UI
 * strings, keyed like any other. Three tunes are on the list twice in
 * different games' arrangements, so every title names its game.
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
    'rescue_team_dx/1-13-pokemon-square': 'story.restaurant.radio.track.pokemonSquareDx',
    'blue_rescue_team/1-15-friend-area-field': 'story.restaurant.radio.track.friendAreaFieldRt',
    'blue_rescue_team/1-35-kecleon-shop': 'story.restaurant.radio.track.kecleonShopRt',
    'rescue_team_dx/1-20-friend-area-field': 'story.restaurant.radio.track.friendAreaFieldDx',
    'explorers_of_sky/1-11-wigglytuff-s-guild-remix': 'story.restaurant.radio.track.guildRemix',
    'explorers_of_sky/1-4-on-the-beach-at-dusk': 'story.restaurant.radio.track.beachAtDusk',
    'explorers_of_sky/1-45-at-the-end-of-the-day': 'story.restaurant.radio.track.endOfTheDay',
    'blue_rescue_team/1-24-makuhita-dojo': 'story.restaurant.radio.track.makuhitaDojo',
    'custom/stadium-rave': 'story.restaurant.radio.track.stadiumRave',
};

/** The i18n key naming a track; an unlisted one reads as "a song". */
export function radioTitleKey(track: string): string {
    return RADIO_TRACK_TITLE_KEYS[track] ?? 'story.restaurant.radio.track.unknown';
}
