import {
    RESTAURANT_DAY_TRACKS,
    RESTAURANT_LOBBY_BGM,
    RESTAURANT_RADIO_TRACKS,
    RESTAURANT_RECORD_TRACKS,
} from '../../../../shared/config/music-registry';
import { parsePresence } from '../../../multiplayer/lib/parse';
import {
    CAFE_OWN_SONG_KEY,
    carriedDialStop,
    choiceOf,
    chosenRow,
    dialPick,
    dialRows,
    headChefPick,
    lobbyHeadChef,
    shelfRows,
} from './cafe-song';
import { runPlaylist } from './radio-track';

/**
 * The head chef and the song (owner 2026-11-26). The rules are pure, so
 * "everyone hears it" is "every client reads the same thing off the same
 * presence and state": these hold the reading.
 */

const SHELF = RESTAURANT_RADIO_TRACKS;

describe('lobbyHeadChef — there is always exactly one, by the party\'s one election', () => {
    it('is this client when it is alone in the café', () => {
        expect(lobbyHeadChef('m-self', [])).toBe('m-self');
    });

    it('is the lowest id of everyone in the café, the same on every client', () => {
        const room = ['c-peer', 'a-peer', 'm-self'];
        for (const self of room) {
            const others = room.filter(id => id !== self).map(peerId => ({ peerId }));
            expect(lobbyHeadChef(self, others)).toBe('a-peer');
        }
    });

    it('passes on to the next-lowest when the head chef walks out', () => {
        expect(lobbyHeadChef('m-self', [{ peerId: 'a-peer' }, { peerId: 'c-peer' }])).toBe('a-peer');
        expect(lobbyHeadChef('m-self', [{ peerId: 'c-peer' }])).toBe('c-peer');
        expect(lobbyHeadChef('m-self', [])).toBe('m-self');
    });
});

describe('headChefPick — only the head chef\'s pick plays', () => {
    const peers = [
        { peerId: 'a-chef', cs: SHELF[3] },
        { peerId: 'b-cook', cs: SHELF[7] },
    ];

    it('reads the head chef\'s presence, never another chef\'s', () => {
        expect(headChefPick('a-chef', 'z-self', SHELF[0], peers)).toBe(SHELF[3]);
    });

    it('reads our own pick when we are the head chef', () => {
        expect(headChefPick('z-self', 'z-self', SHELF[5], peers)).toBe(SHELF[5]);
    });

    it('an older peer (no `cs`), an empty pick or a track this build does not know is the café\'s own song', () => {
        expect(headChefPick('a-old', 'z-self', '', [{ peerId: 'a-old' }])).toBe('');
        expect(headChefPick('a-chef', 'z-self', '', [{ peerId: 'a-chef', cs: '' }])).toBe('');
        expect(headChefPick('a-chef', 'z-self', '', [{ peerId: 'a-chef', cs: 'https://example.invalid/x.mp3' }])).toBe('');
        expect(headChefPick('a-chef', 'z-self', '', [{ peerId: 'a-chef', cs: 'some_game/9-99-a-newer-song' }])).toBe('');
    });
});

describe('the pick on the wire (`PeerPresence.cs`)', () => {
    const base = { name: 'Team', species: 'Pikachu', badge: '★', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0 };

    it('a presence carrying it parses, and keeps it for the café to check', () => {
        expect(parsePresence({ ...base, cs: SHELF[2] })?.cs).toBe(SHELF[2]);
        expect(parsePresence({ ...base, cs: '' })?.cs).toBe('');
    });

    it('a presence without it (an older build) parses with none', () => {
        const parsed = parsePresence(base);
        expect(parsed).not.toBeNull();
        expect(parsed?.cs).toBeUndefined();
    });

    it('a malformed one is refused like any other malformed field', () => {
        expect(parsePresence({ ...base, cs: 7 })).toBeNull();
        expect(parsePresence({ ...base, cs: 'x'.repeat(500) })).toBeNull();
    });
});

describe('the song list', () => {
    it('between services: the café\'s own song, then the day tracks, the shelf and this save\'s records', () => {
        const rows = shelfRows([RESTAURANT_RECORD_TRACKS[0]]);
        expect(rows[0]).toEqual({ id: 'pick:', titleKey: CAFE_OWN_SONG_KEY, at: -1, track: '' });
        expect(rows.slice(1).map(row => row.track)).toEqual(runPlaylist([RESTAURANT_RECORD_TRACKS[0]]));
        expect(rows.map(row => row.track)).not.toContain(RESTAURANT_LOBBY_BGM);
        expect(new Set(rows.map(row => row.id)).size).toBe(rows.length);
        for (const row of rows) expect(row.titleKey).toMatch(/^story\.restaurant\./);
    });

    it('in a run: the dial\'s stops, "the day\'s own song" first', () => {
        const playlist = [...RESTAURANT_DAY_TRACKS, ...SHELF];
        const rows = dialRows({ playlist });
        expect(rows[0]).toMatchObject({ at: 0, track: '', titleKey: 'story.restaurant.planning.radio.today' });
        expect(rows[5]).toMatchObject({ at: 5, track: playlist[4] });
        expect(rows).toHaveLength(playlist.length + 1);
    });

    it('a playlist entry this build does not know is left off the list', () => {
        const rows = dialRows({ playlist: ['https://example.invalid/x', SHELF[0]] });
        expect(rows.map(row => row.at)).toEqual([0, 2]);
    });

    it('marks the row playing now: the dial in a run, the pick otherwise', () => {
        const playlist = [...RESTAURANT_DAY_TRACKS, ...SHELF];
        const dial = dialRows({ playlist });
        expect(chosenRow(dial, { at: 12 }, '')).toBe(12);
        const shelf = shelfRows();
        expect(chosenRow(shelf, undefined, '')).toBe(0);
        expect(shelf[chosenRow(shelf, undefined, SHELF[4])].track).toBe(SHELF[4]);
        expect(chosenRow(shelf, undefined, 'nope')).toBe(0);
    });

    it('a row asks for a dial stop in a run and a pick otherwise', () => {
        expect(choiceOf({ id: 'at:3', titleKey: 'k', at: 3, track: SHELF[0] })).toEqual({ kind: 'dial', at: 3 });
        expect(choiceOf({ id: 'pick:x', titleKey: 'k', at: -1, track: SHELF[0] })).toEqual({ kind: 'pick', track: SHELF[0] });
    });
});

describe('a run and the pick', () => {
    const playlist = runPlaylist();

    it('the dial on a stop is that track; on 0 it is no pick', () => {
        expect(dialPick({ playlist, at: 0 })).toBe('');
        expect(dialPick({ playlist, at: 11 })).toBe(playlist[10]);
        expect(dialPick({ playlist: ['https://example.invalid/x'], at: 1 })).toBe('');
    });

    it('a run starting on "the day\'s own song" takes the pick the room had, when its playlist holds it', () => {
        expect(carriedDialStop({ playlist, at: 0 }, SHELF[2])).toBe(playlist.indexOf(SHELF[2]) + 1);
        expect(carriedDialStop({ playlist, at: 0 }, '')).toBeNull();
        expect(carriedDialStop({ playlist, at: 4 }, SHELF[2])).toBeNull();
        expect(carriedDialStop({ playlist: [...RESTAURANT_DAY_TRACKS], at: 0 }, SHELF[2])).toBeNull();
    });
});
