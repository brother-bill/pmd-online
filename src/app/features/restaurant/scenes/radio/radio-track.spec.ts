import AUDIO from '../../../../../../public/asset-attribution/audio.json';
import EN from '../../../../../../public/i18n/en.json';
import ES from '../../../../../../public/i18n/es.json';
import JA from '../../../../../../public/i18n/ja.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import { MUSIC_CATALOG, favoriteTracks } from '../../../../shared/config/music-catalog';
import { getBlueprint } from '../../config/restaurant/blueprints';
import {
    CLUB_BGM,
    HUB_BGM,
    NORTH_BGM,
    PLOT_BGM,
    RESTAURANT_DAY_TRACKS,
    RESTAURANT_LOBBY_BGM,
    RESTAURANT_RADIO_TRACKS,
    RESTAURANT_RECORD_TRACKS,
    RESTAURANT_RESULTS_STING,
    RESTAURANT_RETIRED_RADIO_TRACKS,
    SOUTH_BGM,
    CANYON_BGM,
    CAVESTOP_BGM,
    CLIFF_BGM,
    FOREST_BGM,
    GARDEN_BGM,
    SNOW_BGM,
    SPRING_BGM,
    musicTrackPath,
} from '../../../../shared/config/music-registry';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import { initKitchen, stepKitchen } from '../../lib/kitchen/kitchen-machine';
import { layoutOf } from '../../lib/kitchen/kitchen-layout';
import { parseKitchenState } from '../../lib/kitchen/kitchen-parse';
import type { KitchenIntent, TickInput } from '../../lib/kitchen/kitchen-protocol';
import type { RestaurantCheckpoint } from '../../lib/kitchen/kitchen-run';
import { runIdOf } from '../../lib/kitchen/kitchen-run';
import {
    RADIO_TRACK_TITLE_KEYS,
    RESTAURANT_FAVORITE_TRACKS,
    RESTAURANT_LOST_STING,
    dayTrack,
    isRadioTrack,
    lobbyTrack,
    radioTitleKey,
    radioTrack,
    runPlaylist,
} from './radio-track';

/**
 * The café's music is read off the machine's state (doc 45 §16.1, R12), so
 * "everyone hears the same track" is "every reducer holds the same state" —
 * which R1/R10 already prove — plus this: the reading is a pure function of
 * what the wire carries. Two reducers fed the same frames name the same
 * track after either chef turns the dial, and a late joiner's parsed
 * snapshot names it on its first frame.
 *
 * Diner: the radio is at (22,10) — `kitchen-modifiers.spec.ts`'s map.
 */

const R = BALANCE.restaurant;
const W = 24;
const U = R.cellUnits;
const at = (x: number, y: number) => y * W + x;
const secs = (s: number) => Math.round(s * R.tickHz);
const DINER = getBlueprint('diner')!;
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const DUO = [
    { peer: 'aaa', species: 'Pikachu' },
    { peer: 'bbb', species: 'Piplup' },
];

/** A two-chef run on the eve of `day`, from its checkpoint. */
function planning(day: number, playlist = runPlaylist()): KitchenState {
    const cp: RestaurantCheckpoint = {
        v: 1,
        runId: runIdOf(7),
        day,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: { tileset: 't', variant: 'v' },
        layout: layoutOf(DINER),
        menu: MENU,
        upgrades: [],
        till: 0,
        radio: { playlist, at: 0 },
        assists: { patience: 0, speed: 0, burn: 0 },
        rng: 7,
        ledger: Array.from({ length: day - 1 }, (_, i) => ({
            day: i + 1, takings: 0, served: 0, lost: 0, limit: 5, stars: 1, mods: [],
        })),
        cooks: [],
    };
    const s = initKitchen({
        seed: 0,
        blueprintId: 'diner',
        menu: MENU,
        chefs: DUO,
        species: ['Fomantis', 'Wingull'],
        run: { dishes: MENU },
        resume: cp,
    });
    // Both chefs within reach of the set.
    s.chefs[0].x = 21 * U + U / 2;
    s.chefs[0].y = 10 * U + U / 2;
    s.chefs[1].x = 22 * U + U / 2;
    s.chefs[1].y = 9 * U + U / 2;
    return s;
}

let seq = 0;
const press = (c: number, i: KitchenIntent): TickInput => ({ c, q: ++seq, i });
const dial = (c: number) => press(c, { kind: 'ia', c: at(22, 10) });

function idle(s: KitchenState, ticks: number): KitchenState {
    for (let i = 0; i < ticks; i++) s = stepKitchen(s, []);
    return s;
}

describe('radioTrack — the café music is state (§16.1)', () => {
    it('two reducers hear the same track after either chef turns the dial, and a late joiner starts on it', () => {
        let host = planning(3);
        let guest = structuredClone(host);
        expect(radioTrack(host)).toBe(RESTAURANT_LOBBY_BGM);

        // Chef 0 turns it; both reducers apply the same frame.
        const first = [dial(0)];
        host = stepKitchen(host, first);
        guest = stepKitchen(guest, first);
        expect(radioTrack(host)).toBe(RESTAURANT_DAY_TRACKS[0]);
        expect(radioTrack(guest)).toBe(radioTrack(host));

        // Past the cooldown, chef 1 turns it again.
        host = idle(host, secs(R.run.radioCooldownSeconds));
        guest = idle(guest, secs(R.run.radioCooldownSeconds));
        const second = [dial(1)];
        host = stepKitchen(host, second);
        guest = stepKitchen(guest, second);
        expect(radioTrack(host)).toBe(RESTAURANT_DAY_TRACKS[1]);
        expect(radioTrack(guest)).toBe(radioTrack(host));

        // A late joiner's snapshot, through the wire's own parser.
        const joiner = parseKitchenState(JSON.parse(JSON.stringify(host)));
        expect(joiner).not.toBeNull();
        expect(radioTrack(joiner!)).toBe(radioTrack(host));

        // ...and it carries into the day the doors open on.
        host = stepKitchen(host, [{ h: { kind: 'open', roster: DUO } }]);
        expect(host.phase).toBe('countdown');
        expect(radioTrack(host)).toBe(RESTAURANT_DAY_TRACKS[1]);
    });

    it('the dial on 0 plays the day\'s own row; planning plays the lobby theme', () => {
        for (const day of [1, 4, 10]) {
            let s = planning(day);
            expect(radioTrack(s)).toBe(RESTAURANT_LOBBY_BGM);
            s = stepKitchen(s, [{ h: { kind: 'open', roster: DUO } }]);
            expect(radioTrack(s)).toBe(RESTAURANT_DAY_TRACKS[day - 1]);
        }
    });

    it('a one-day service plays day 1; its end plays the results sting', () => {
        const s = initKitchen({ seed: 1, blueprintId: 'diner', menu: MENU, chefs: DUO, countdownSeconds: 0 });
        expect(s.radio).toBeUndefined();
        expect(radioTrack(s)).toBe(dayTrack(1));
        expect(radioTrack({ ...s, phase: 'ended' })).toBe(RESTAURANT_RESULTS_STING);
        expect(radioTrack({ ...s, phase: 'over' })).toBe(RESTAURANT_RESULTS_STING);
    });

    it('a lost day\'s results play the lost sting — a fanfare off the CDN, never the job-clear theme (R19)', () => {
        const s = planning(2);
        s.radio!.at = 3;
        const lost = { ...s, run: { ...s.run!, status: 'lost' as const } };
        expect(radioTrack({ ...lost, phase: 'ended' })).toBe(RESTAURANT_LOST_STING);
        expect(radioTrack({ ...lost, phase: 'over' })).toBe(RESTAURANT_LOST_STING);
        expect(radioTrack({ ...s, phase: 'ended' })).toBe(RESTAURANT_RESULTS_STING);
        expect(RESTAURANT_LOST_STING).not.toBe(RESTAURANT_RESULTS_STING);
        expect(musicTrackPath(RESTAURANT_LOST_STING)).toBe('sound/fanfare/explorers_of_sky/2-10-jingle-dungeon-k-o.mp3');
        expect(isRadioTrack(RESTAURANT_LOST_STING)).toBe(false);
    });

    it('a service with no dial plays the head chef\'s pick; a run\'s dial wins over it', () => {
        const one = initKitchen({ seed: 1, blueprintId: 'diner', menu: MENU, chefs: DUO, countdownSeconds: 0 });
        expect(radioTrack(one, RESTAURANT_RADIO_TRACKS[3])).toBe(RESTAURANT_RADIO_TRACKS[3]);
        expect(radioTrack(one, 'https://example.invalid/x')).toBe(dayTrack(1));
        expect(radioTrack({ ...one, phase: 'ended' }, RESTAURANT_RADIO_TRACKS[3])).toBe(RESTAURANT_RESULTS_STING);
        const run = planning(2);
        expect(radioTrack(run, RESTAURANT_RADIO_TRACKS[3])).toBe(RESTAURANT_LOBBY_BGM);
        run.radio!.at = 1;
        expect(radioTrack(run, RESTAURANT_RADIO_TRACKS[3])).toBe(RESTAURANT_DAY_TRACKS[0]);
    });

    it('between services the café plays the head chef\'s pick, or its own theme', () => {
        expect(lobbyTrack('')).toBe(RESTAURANT_LOBBY_BGM);
        expect(lobbyTrack(RESTAURANT_RADIO_TRACKS[0])).toBe(RESTAURANT_RADIO_TRACKS[0]);
        expect(lobbyTrack('nope/1-1-x')).toBe(RESTAURANT_LOBBY_BGM);
    });

    it('a run saved before the shelf\'s rework still plays its old shelf', () => {
        const s = planning(2, [...RESTAURANT_DAY_TRACKS, ...RESTAURANT_RETIRED_RADIO_TRACKS]);
        s.radio!.at = RESTAURANT_DAY_TRACKS.length + 1;
        expect(radioTrack(s)).toBe(RESTAURANT_RETIRED_RADIO_TRACKS[0]);
        for (const track of RESTAURANT_RETIRED_RADIO_TRACKS) expect(isRadioTrack(track), track).toBe(true);
        for (const track of RESTAURANT_RETIRED_RADIO_TRACKS) expect(RESTAURANT_RADIO_TRACKS).not.toContain(track);
    });

    it('a playlist entry the registry does not know is never played', () => {
        const s = planning(2, ['https://example.invalid/x', ...runPlaylist()]);
        s.radio!.at = 1;
        expect(radioTrack(s)).toBe(RESTAURANT_LOBBY_BGM);
        s.phase = 'service';
        expect(radioTrack(s)).toBe(dayTrack(2));
    });
});

describe('the restaurant rows (§16.1)', () => {
    it('ten distinct day tracks, none of them a bed the town plays', () => {
        expect(RESTAURANT_DAY_TRACKS.length).toBe(10);
        expect(new Set(RESTAURANT_DAY_TRACKS).size).toBe(10);
        for (const bed of [HUB_BGM, PLOT_BGM, NORTH_BGM, SOUTH_BGM, RESTAURANT_LOBBY_BGM]) {
            expect(RESTAURANT_DAY_TRACKS).not.toContain(bed);
        }
    });

    it('a run\'s playlist: the ten, then the radio\'s shelf, then the favorites, then the earned records in registry order', () => {
        expect(runPlaylist()).toEqual([...RESTAURANT_DAY_TRACKS, ...RESTAURANT_RADIO_TRACKS, ...RESTAURANT_FAVORITE_TRACKS]);
        expect(runPlaylist([CLUB_BGM, 'nope', RESTAURANT_RECORD_TRACKS[0], CLUB_BGM])).toEqual([
            ...RESTAURANT_DAY_TRACKS,
            ...RESTAURANT_RADIO_TRACKS,
            ...RESTAURANT_FAVORITE_TRACKS,
            RESTAURANT_RECORD_TRACKS[0],
            CLUB_BGM,
        ]);
    });

    it('the full playlist — every day track, the whole shelf, every favorite, every record — fits playlistMax and parses', () => {
        const full = runPlaylist([...RESTAURANT_RECORD_TRACKS]);
        expect(full.length).toBe(
            RESTAURANT_DAY_TRACKS.length +
                RESTAURANT_RADIO_TRACKS.length +
                RESTAURANT_FAVORITE_TRACKS.length +
                RESTAURANT_RECORD_TRACKS.length,
        );
        expect(full.length).toBeLessThanOrEqual(R.run.playlistMax);

        // The last stop on the dial survives the wire and is played.
        const s = planning(2, full);
        s.radio!.at = full.length;
        const joiner = parseKitchenState(JSON.parse(JSON.stringify(s)));
        expect(joiner).not.toBeNull();
        expect(joiner!.radio!.playlist).toEqual(full);
        expect(radioTrack(joiner!)).toBe(CLUB_BGM);
    });

    it('about thirty shelf tracks: distinct, shipped, none a day track, record, town bed or the room\'s own', () => {
        expect(RESTAURANT_RADIO_TRACKS.length).toBeGreaterThanOrEqual(28);
        // Room for the favorites and the records under playlistMax, and a couple more.
        expect(
            RESTAURANT_DAY_TRACKS.length +
                RESTAURANT_RADIO_TRACKS.length +
                RESTAURANT_FAVORITE_TRACKS.length +
                RESTAURANT_RECORD_TRACKS.length,
        ).toBeLessThanOrEqual(R.run.playlistMax - 2);
        expect(new Set(RESTAURANT_RADIO_TRACKS).size).toBe(RESTAURANT_RADIO_TRACKS.length);
        const shipped = new Set(AUDIO.assets.filter(a => a.kind === 'music').map(a => a.path));
        const elsewhere = [
            ...RESTAURANT_DAY_TRACKS,
            ...RESTAURANT_RECORD_TRACKS,
            RESTAURANT_LOBBY_BGM,
            RESTAURANT_RESULTS_STING,
            HUB_BGM,
            PLOT_BGM,
            NORTH_BGM,
            SOUTH_BGM,
            FOREST_BGM,
            CANYON_BGM,
            CLIFF_BGM,
            SNOW_BGM,
            GARDEN_BGM,
            SPRING_BGM,
            CAVESTOP_BGM,
            // A second arrangement of a record would give the prize away.
            'rescue_team_dx/1-18-makuhita-dojo',
            'explorers_of_sky/2-2-on-the-beach-at-dusk-alternate-arrangement-unused',
        ];
        for (const track of RESTAURANT_RADIO_TRACKS) {
            expect(shipped.has(musicTrackPath(track)), track).toBe(true);
            expect(elsewhere, track).not.toContain(track);
            expect(isRadioTrack(track), track).toBe(true);
        }
    });

    it('every track the radio can play has a title key, in all three packs', () => {
        const packs: unknown[] = [EN, ES, JA];
        const lookup = (pack: unknown, key: string): unknown =>
            key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
        const tracks = [
            ...RESTAURANT_DAY_TRACKS,
            ...RESTAURANT_RADIO_TRACKS,
            ...RESTAURANT_FAVORITE_TRACKS,
            ...RESTAURANT_RETIRED_RADIO_TRACKS,
            ...RESTAURANT_RECORD_TRACKS,
            RESTAURANT_LOBBY_BGM,
            RESTAURANT_RESULTS_STING,
            RESTAURANT_LOST_STING,
        ];
        for (const track of tracks) {
            const key = RADIO_TRACK_TITLE_KEYS[track];
            expect(key, track).toMatch(/^story\.restaurant\.radio\.track\./);
            for (const pack of packs) {
                expect(typeof lookup(pack, key), `${track} → ${key}`).toBe('string');
            }
        }
        // No two tracks share a title.
        const titleKeys = tracks.map(track => RADIO_TRACK_TITLE_KEYS[track]);
        expect(new Set(titleKeys).size).toBe(titleKeys.length);
        expect(radioTitleKey('nope')).toBe('story.restaurant.radio.track.unknown');
    });
});

describe('the jukebox carries every favorite (owner 2026-11-28)', () => {
    const shelf = (records: readonly string[] = []) => new Set(runPlaylist(records));

    it('every favorite in the music catalog is on every run\'s playlist, which is the head chef\'s list', () => {
        const favorites = favoriteTracks().map(track => track.id);
        expect(favorites.length).toBeGreaterThanOrEqual(21);
        const onEveryRun = shelf();
        for (const id of favorites) {
            expect(onEveryRun.has(id), id).toBe(true);
            expect(isRadioTrack(id), id).toBe(true);
        }
    });

    it('the favorites list is derived, not typed: exactly the favorites the rest of the dial lacks, in library order', () => {
        const elsewhere = new Set([...RESTAURANT_DAY_TRACKS, ...RESTAURANT_RADIO_TRACKS, ...RESTAURANT_RECORD_TRACKS]);
        expect(RESTAURANT_FAVORITE_TRACKS).toEqual(
            MUSIC_CATALOG.filter(track => track.favorite && !elsewhere.has(track.id)).map(track => track.id),
        );
        expect(new Set(RESTAURANT_FAVORITE_TRACKS).size).toBe(RESTAURANT_FAVORITE_TRACKS.length);
    });

    it('a record is still earned: no favorite skips a record\'s quest', () => {
        for (const record of RESTAURANT_RECORD_TRACKS) {
            expect(RESTAURANT_FAVORITE_TRACKS, record).not.toContain(record);
            expect(runPlaylist(), record).not.toContain(record);
        }
    });

    it('a shelf track retired in the rework that is a favorite is back on the dial', () => {
        const medley = 'explorers_of_sky/1-87-blizzard-island-rescue-team-medley';
        expect(RESTAURANT_RETIRED_RADIO_TRACKS).not.toContain(medley);
        expect(RESTAURANT_FAVORITE_TRACKS).toContain(medley);
    });

    it('every favorite is a shipped library file', () => {
        const shipped = new Set(AUDIO.assets.filter(a => a.kind === 'music').map(a => a.path));
        for (const id of RESTAURANT_FAVORITE_TRACKS) expect(shipped.has(musicTrackPath(id)), id).toBe(true);
    });

    it('a track the catalog retired is never on the dial and never played', () => {
        const retired = MUSIC_CATALOG.filter(track => track.retired).map(track => track.id);
        expect(retired.length).toBeGreaterThan(0);
        const everything = shelf([...RESTAURANT_RECORD_TRACKS]);
        for (const id of retired) {
            expect(everything.has(id), id).toBe(false);
            expect(isRadioTrack(id), id).toBe(false);
        }
    });
});
