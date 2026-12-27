import {
    RESTAURANT_LOBBY_BGM,
    RESTAURANT_RADIO_TRACKS,
    RESTAURANT_RESULTS_STING,
} from '../../../../shared/config/music-registry';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../../lib/kitchen/kitchen-protocol';
import { CafeSongDirector } from './cafe-song-director';
import type { CafeSongKitchen } from './cafe-song-director';
import { runPlaylist } from './radio-track';

/**
 * The café's song across clients (owner 2026-11-26: "the head chef can
 * change the song everyone hears"). A fake room stands in for presence: each
 * client's `publish` is what its next heartbeat carries, and every other
 * client reads it back as `cs`, exactly as `parsePresence` hands it over.
 * The kitchen is a stand-in for the session: one shared state and a host,
 * whose `radio` input moves the dial on every client at once, as a frame
 * does.
 */

const SHELF = RESTAURANT_RADIO_TRACKS;

class FakeMusic {
    track: string | null = RESTAURANT_LOBBY_BGM;
    plays: string[] = [];
    current(): string | null {
        return this.track;
    }
    play(track: string): Promise<unknown> {
        this.track = track;
        this.plays.push(track);
        return Promise.resolve('playing');
    }
}

interface Room {
    /** Who is in the café, and what each one's presence says. */
    presence: Map<string, string>;
    kitchen: CafeSongKitchen | null;
    /** The Zosma café's head chef, in its crew's kitchen. */
    cafes?: string | null;
}

function client(room: Room, id: string, records: readonly string[] = []) {
    const music = new FakeMusic();
    room.presence.set(id, '');
    const director = new CafeSongDirector({
        selfId: () => id,
        peersHere: () =>
            [...room.presence.entries()].filter(([peer]) => peer !== id).map(([peerId, cs]) => ({ peerId, cs })),
        kitchen: () => room.kitchen,
        cafeHeadChef: () => room.cafes ?? null,
        publish: pick => {
            if (room.presence.has(id)) room.presence.set(id, pick);
        },
        music,
        earnedRecords: () => records,
    });
    return { id, director, music };
}

/** Every client's frame, twice: what one says, the next reads. */
function frames(...clients: { director: CafeSongDirector }[]): void {
    for (let i = 0; i < 2; i++) for (const c of clients) c.director.update();
}

function runKitchen(hostId: string, at = 0): CafeSongKitchen & { inputs: KitchenHostInput[] } {
    const state = {
        phase: 'countdown',
        run: { day: 1, status: 'on' },
        radio: { playlist: runPlaylist(), at },
    } as unknown as KitchenState;
    const inputs: KitchenHostInput[] = [];
    return {
        state,
        hostId,
        inputs,
        host(input: KitchenHostInput): boolean {
            inputs.push(input);
            if (input.kind === 'radio' && state.radio) state.radio.at = input.at;
            return true;
        },
    };
}

describe('CafeSongDirector — between services', () => {
    it('the lowest id is the head chef; their pick plays for everyone, and nobody else\'s does', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        const b = client(room, 'b-cook');
        const c = client(room, 'c-cook');
        frames(a, b, c);
        for (const x of [a, b, c]) {
            expect(x.director.headChef()).toBe('a-chef');
            expect(x.music.track).toBe(RESTAURANT_LOBBY_BGM);
        }
        expect(a.director.isHeadChef()).toBe(true);

        // A cook asks: refused, and nothing changes anywhere.
        expect(b.director.choose({ kind: 'pick', track: SHELF[1] })).toBe(false);
        frames(a, b, c);
        for (const x of [a, b, c]) expect(x.music.track).toBe(RESTAURANT_LOBBY_BGM);

        // The head chef picks: every client crossfades to it.
        expect(a.director.choose({ kind: 'pick', track: SHELF[4] })).toBe(true);
        frames(a, b, c);
        for (const x of [a, b, c]) {
            expect(x.director.pick()).toBe(SHELF[4]);
            expect(x.music.track).toBe(SHELF[4]);
        }
        // …once each, not once a frame.
        frames(a, b, c);
        for (const x of [a, b, c]) expect(x.music.plays.filter(t => t === SHELF[4])).toHaveLength(1);
    });

    it('a late joiner hears the pick on its first frames', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        a.director.update();
        a.director.choose({ kind: 'pick', track: SHELF[9] });
        frames(a);
        const late = client(room, 'k-late');
        frames(late);
        expect(late.director.headChef()).toBe('a-chef');
        expect(late.music.track).toBe(SHELF[9]);
    });

    it('when the head chef walks out the next-lowest takes over and the song carries on', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        const b = client(room, 'b-cook');
        frames(a, b);
        a.director.choose({ kind: 'pick', track: SHELF[6] });
        frames(a, b);
        room.presence.delete('a-chef');
        frames(b);
        expect(b.director.headChef()).toBe('b-cook');
        expect(b.director.isHeadChef()).toBe(true);
        expect(b.director.pick()).toBe(SHELF[6]);
        expect(b.music.track).toBe(SHELF[6]);
        // …and the new head chef can change it.
        expect(b.director.choose({ kind: 'pick', track: '' })).toBe(true);
        frames(b);
        expect(b.music.track).toBe(RESTAURANT_LOBBY_BGM);
    });

    it('an older peer heading the café (no `cs`) leaves the room on its own theme', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        room.presence.set('a-old', '');
        const b = client(room, 'b-new');
        frames(b);
        expect(b.director.headChef()).toBe('a-old');
        expect(b.director.choose({ kind: 'pick', track: SHELF[0] })).toBe(false);
        expect(b.music.track).toBe(RESTAURANT_LOBBY_BGM);
    });

    it('a pick plays at once, even over the results sting', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        a.director.update();
        a.music.track = RESTAURANT_RESULTS_STING;
        a.director.choose({ kind: 'pick', track: SHELF[2] });
        frames(a);
        expect(a.music.track).toBe(SHELF[2]);
    });

    it('a song the run left behind waits for the results sting (the radio\'s hand-back plays it)', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        frames(a);
        const kitchen = runKitchen('a-chef');
        room.kitchen = kitchen;
        a.director.choose({ kind: 'dial', at: 12 });
        frames(a);
        // The day ends on its sting, and the service is put away.
        a.music.track = RESTAURANT_RESULTS_STING;
        room.kitchen = null;
        frames(a);
        expect(a.music.track).toBe(RESTAURANT_RESULTS_STING);
        expect(a.director.lobbyTrack()).toBe(runPlaylist()[11]);
    });

    it('walking in on no pick leaves the map\'s own theme alone', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        frames(a);
        expect(a.music.plays).toEqual([]);
    });

    it('leaving the café says nothing any more', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        a.director.choose({ kind: 'pick', track: SHELF[2] });
        frames(a);
        expect(room.presence.get('a-chef')).toBe(SHELF[2]);
        a.director.destroy();
        expect(room.presence.get('a-chef')).toBe('');
    });
});

describe('CafeSongDirector — during a run', () => {
    it('the kitchen\'s host is the head chef; their pick is a `radio` input every client applies', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-cook');
        const b = client(room, 'b-host');
        frames(a, b);
        const kitchen = runKitchen('b-host');
        room.kitchen = kitchen;
        frames(a, b);
        expect(a.director.headChef()).toBe('b-host');
        expect(a.director.choose({ kind: 'dial', at: 3 })).toBe(false);
        expect(kitchen.inputs).toEqual([]);
        expect(b.director.choose({ kind: 'dial', at: 3 })).toBe(true);
        expect(kitchen.inputs).toEqual([{ kind: 'radio', at: 3 }]);
        // A pick (the shelf's rows) is refused in a run: the dial is the song there.
        expect(b.director.choose({ kind: 'pick', track: SHELF[0] })).toBe(false);
        // Both now say what the dial plays, so it carries on after the run.
        frames(a, b);
        expect(room.presence.get('a-cook')).toBe(runPlaylist()[2]);
        expect(room.presence.get('b-host')).toBe(runPlaylist()[2]);
        expect(a.director.snapshot().chosen).toBe(3);
    });

    it('a run starting on "the day\'s own song" is tuned to the pick the café had, by its host, once', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        const b = client(room, 'b-cook');
        frames(a, b);
        a.director.choose({ kind: 'pick', track: SHELF[5] });
        frames(a, b);
        for (const x of [a, b]) x.director.serviceStarting();
        const kitchen = runKitchen('a-chef');
        room.kitchen = kitchen;
        frames(a, b);
        frames(a, b);
        expect(kitchen.inputs).toEqual([{ kind: 'radio', at: runPlaylist().indexOf(SHELF[5]) + 1 }]);
    });

    it('a resumed run whose dial stands on a song keeps it', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        a.director.choose({ kind: 'pick', track: SHELF[5] });
        frames(a);
        a.director.serviceStarting();
        const kitchen = runKitchen('a-chef', 7);
        room.kitchen = kitchen;
        frames(a);
        expect(kitchen.inputs).toEqual([]);
    });

    it('a one-day service (no dial) plays the head chef\'s pick through the radio layer', () => {
        const room: Room = { presence: new Map(), kitchen: null };
        const a = client(room, 'a-chef');
        const b = client(room, 'b-cook');
        a.director.choose({ kind: 'pick', track: SHELF[8] });
        frames(a, b);
        room.kitchen = {
            state: { phase: 'service' } as unknown as KitchenState,
            hostId: 'a-chef',
            host: () => true,
        };
        frames(a, b);
        expect(b.director.servicePick()).toBe(SHELF[8]);
        expect(a.director.choose({ kind: 'pick', track: SHELF[9] })).toBe(true);
        frames(a, b);
        expect(b.director.servicePick()).toBe(SHELF[9]);
    });

    it("in the Zosma crew's kitchen the café's head chef picks, whoever hosts, but never over a run's dial", () => {
        const room: Room = { presence: new Map(), kitchen: null, cafes: 'b-runs-it' };
        const a = client(room, 'a-lowest');
        const b = client(room, 'b-runs-it');
        frames(a, b);
        expect([a.director.headChef(), b.director.headChef()]).toEqual(['b-runs-it', 'b-runs-it']);
        expect(a.director.choose({ kind: 'pick', track: SHELF[1] })).toBe(false);
        expect(b.director.choose({ kind: 'pick', track: SHELF[1] })).toBe(true);
        frames(a, b);
        expect(a.music.track).toBe(SHELF[1]);
        const service = { ...runKitchen('a-lowest'), state: { phase: 'service' } as unknown as KitchenState };
        room.kitchen = service;
        expect(a.director.headChef()).toBe('b-runs-it');
        room.kitchen = runKitchen('a-lowest');
        expect(b.director.headChef()).toBe('a-lowest');
    });
});
