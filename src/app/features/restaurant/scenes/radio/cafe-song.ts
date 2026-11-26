import { RESTAURANT_LOBBY_BGM } from '../../../../shared/config/music-registry';
import { electHost } from '../../../multiplayer/lib/host-election';
import type { RadioState } from '../../lib/kitchen/kitchen-run';
import { isRadioTrack, radioTitleKey, runPlaylist } from './radio-track';

/**
 * Who picks the café's song, and what it is (owner 2026-11-26: "the head
 * chef can change the song everyone hears in the cafe during a game and
 * outside of the game … There should always be a head chef").
 *
 * **The head chef is the café's existing host, never a second election.**
 * While a service runs it is the kitchen session's host (`KitchenSession`'s
 * lowest seated chef, handed to the next-lowest when they leave, §3.6).
 * Between services it is `electHost` over everyone of the party standing in
 * the café, this client included: the same lowest-id rule, so every client
 * that sees the same room names the same chef, there is one whenever anyone
 * is in the café (alone, you are it), and when the head chef walks out the
 * next-lowest takes over on the next presence beat.
 *
 * **The song travels in state everyone already holds.**
 *
 * - In a run, the pick IS the radio's dial (`state.radio.at`), moved by the
 *   head chef's `radio` host input, which every build since R12 applies in
 *   any phase. A late joiner reads it off its snapshot.
 * - Anywhere else (the lobby, a service with no dial) it rides presence: each
 *   client's `cs` says the song it hears as a pick, and the café plays the
 *   HEAD CHEF's. Presence repeats on every heartbeat, so a late joiner hears
 *   the pick within one beat. A build without `cs` parses presence by its
 *   own keys and drops this one, so an older client simply plays the café's
 *   own theme. Every client echoes what it hears into its own `cs`, which is
 *   what lets a new head chef carry the room's song on instead of starting
 *   over.
 */

/** One row of the head chef's song list. */
export interface SongRow {
    /** A stable id for the row: the dial stop in a run, the track otherwise. */
    readonly id: string;
    readonly titleKey: string;
    /** The dial stop this row tunes to (a run), or -1 (between services). */
    readonly at: number;
    /** The track the row plays; '' for "the day's own song" / "the café's own song". */
    readonly track: string;
}

/** The head chef's choice, as the list hands it back. */
export type SongChoice = { kind: 'dial'; at: number } | { kind: 'pick'; track: string };

/** The café's own song, first on the list between services. */
export const CAFE_OWN_SONG_KEY = 'story.restaurant.songs.cafeOwn';

/**
 * A run's list: the dial's stops in order — "the day's own song", then the
 * run's playlist. A playlist entry this build does not know is left off (it
 * would play today's track anyway, `radioTrack`).
 */
export function dialRows(radio: Pick<RadioState, 'playlist'>): SongRow[] {
    const rows: SongRow[] = [{ id: 'at:0', titleKey: 'story.restaurant.planning.radio.today', at: 0, track: '' }];
    radio.playlist.forEach((track, i) => {
        if (isRadioTrack(track)) rows.push({ id: `at:${i + 1}`, titleKey: radioTitleKey(track), at: i + 1, track });
    });
    return rows;
}

/**
 * The list between services: the café's own song, then what a run's dial
 * would hold — the day tracks, the shelf and this save's earned records.
 */
export function shelfRows(earnedRecords: readonly string[] = []): SongRow[] {
    return [
        { id: 'pick:', titleKey: CAFE_OWN_SONG_KEY, at: -1, track: '' },
        ...runPlaylist(earnedRecords)
            .filter(track => track !== RESTAURANT_LOBBY_BGM)
            .map(track => ({ id: `pick:${track}`, titleKey: radioTitleKey(track), at: -1, track })),
    ];
}

/** The row a list should mark chosen: the dial's stop in a run, the pick otherwise (-1 when it is not listed). */
export function chosenRow(rows: readonly SongRow[], radio: Pick<RadioState, 'at'> | undefined, pick: string): number {
    if (radio) return rows.findIndex(row => row.at === radio.at);
    const track = pick !== '' && isRadioTrack(pick) ? pick : '';
    return rows.findIndex(row => row.track === track);
}

/** What choosing `row` asks for. */
export function choiceOf(row: SongRow): SongChoice {
    return row.at >= 0 ? { kind: 'dial', at: row.at } : { kind: 'pick', track: row.track };
}

/** A party member as far as the song goes: who, and the pick their presence carries. */
export interface CafeSongPeer {
    readonly peerId: string;
    readonly cs?: string;
}

/**
 * The head chef between services: the lowest id of everyone in the café,
 * this client included (`electHost`, the one election every party channel
 * uses). Never '' while this client is in the café.
 */
export function lobbyHeadChef(selfId: string, peersHere: readonly CafeSongPeer[]): string {
    return electHost([selfId, ...peersHere.map(peer => peer.peerId)]);
}

/**
 * The head chef's pick as this client reads it: its own when it is the head
 * chef, else the head chef's presence. Only a track the radio knows counts;
 * anything else is '' (the café's own song).
 */
export function headChefPick(
    headChef: string,
    selfId: string,
    ownPick: string,
    peersHere: readonly CafeSongPeer[],
): string {
    const pick = headChef === selfId ? ownPick : (peersHere.find(peer => peer.peerId === headChef)?.cs ?? '');
    return pick !== '' && isRadioTrack(pick) ? pick : '';
}

/**
 * The pick a run's dial stands on: its playlist track, or '' on "the day's
 * own song" (and on an entry this build does not know).
 */
export function dialPick(radio: Pick<RadioState, 'at' | 'playlist'>): string {
    const track = radio.at > 0 ? radio.playlist[radio.at - 1] : undefined;
    return track !== undefined && isRadioTrack(track) ? track : '';
}

/**
 * Where a run's dial should stand when it starts on "the day's own song" and
 * the head chef had picked `pick` between services: that track's stop, or
 * null when it is not on this run's playlist (or nothing was picked).
 */
export function carriedDialStop(radio: Pick<RadioState, 'at' | 'playlist'>, pick: string): number | null {
    if (radio.at !== 0 || pick === '' || !isRadioTrack(pick)) return null;
    const i = radio.playlist.indexOf(pick);
    return i >= 0 ? i + 1 : null;
}
