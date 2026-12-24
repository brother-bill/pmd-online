import { describe, expect, it, vi } from 'vitest';

import type { RhythmRoomRun } from '../services/rhythm-session.service';
import { starEntry, starLobbyLine } from './club-stage';
import { ClubScene } from './club.scene';

/**
 * Talking to the star with company on the floor (doc 26 §10.6): alone she
 * starts the song at once, exactly as before there were lobbies; with
 * anybody else here she offers her choices (`RhythmService.choose`). And her
 * nameplate mentions a lobby somebody else has open.
 *
 * `startRun` is the shipped method, called on a stand-in `this` with only
 * what it reads — the same idiom as `spar-arena-entry.service.spec.ts` — so
 * nothing about the room has to be built to ask which way it goes.
 */

const ROOM: RhythmRoomRun = {
    runId: 'run-1',
    chartId: 'stadium-rave',
    phase: 'lobby',
    hostId: 'peer-a',
    hostName: 'Azurill',
    members: 3,
    capacity: 8,
};

function stage(opts: { peers: number; active?: boolean; sceneActive?: boolean }) {
    const rhythm = {
        active: vi.fn(() => opts.active ?? false),
        start: vi.fn(async () => undefined),
        choose: vi.fn(),
    };
    const self = {
        scene: { isActive: () => opts.sceneActive ?? true },
        rhythm,
        chartId: 'stadium-rave',
        peersHere: () => Array.from({ length: opts.peers }, (_, i) => ({ peerId: `peer-${i}` })),
    };
    return { self, rhythm };
}

const startRun = (self: object): Promise<void> => ClubScene.prototype.startRun.call(self as ClubScene);

describe("the star's answer to 'dance'", () => {
    it('starts at once on an empty floor — the old path, still joinable late', async () => {
        expect(starEntry(0)).toBe('start');
        const { self, rhythm } = stage({ peers: 0 });
        await startRun(self);
        expect(rhythm.start).toHaveBeenCalledWith('stadium-rave');
        expect(rhythm.choose).not.toHaveBeenCalled();
    });

    it('keeps the dance interaction available while a club actor is loading', async () => {
        const { self, rhythm } = stage({ peers: 0 });
        let finish!: (value: undefined) => void;
        const actorLoad = new Promise<undefined>(resolve => { finish = resolve; });
        const scene = Object.assign(Object.create(ClubScene.prototype) as object, self, {
            clubVisitId: 1,
            pokemonLoader: { loadPokemon: () => actorLoad },
        }) as unknown as ClubScene;
        const pending = scene['spawn']({ dexNo: '0025', name: 'Pikachu' }, 0, 0, { scale: 3 });
        await scene.startRun();
        expect(rhythm.start).toHaveBeenCalledWith('stadium-rave');
        finish(undefined);
        expect(await pending).toBeNull();
    });

    it('offers her choices when anybody else is on the floor', async () => {
        expect(starEntry(1)).toBe('choose');
        expect(starEntry(7)).toBe('choose');
        const { self, rhythm } = stage({ peers: 2 });
        await startRun(self);
        expect(rhythm.choose).toHaveBeenCalledWith('stadium-rave');
        expect(rhythm.start).not.toHaveBeenCalled();
    });

    it('does nothing over a run already up, or from a room that is not on screen', async () => {
        for (const opts of [{ peers: 2, active: true }, { peers: 0, active: true }, { peers: 2, sceneActive: false }]) {
            const { self, rhythm } = stage(opts);
            await startRun(self);
            expect(rhythm.start).not.toHaveBeenCalled();
            expect(rhythm.choose).not.toHaveBeenCalled();
        }
    });
});

describe("the star's nameplate", () => {
    it("names somebody else's open lobby and its count", () => {
        expect(starLobbyLine(ROOM, 'peer-self')).toEqual({ name: 'Azurill', count: 3, capacity: 8 });
    });

    it('leaves the name to the caller when presence has none yet', () => {
        expect(starLobbyLine({ ...ROOM, hostName: '  ' }, 'peer-self')?.name).toBeNull();
        expect(starLobbyLine({ ...ROOM, hostName: null }, 'peer-self')?.name).toBeNull();
    });

    it('says nothing for no lobby, a song under way, or our own lobby', () => {
        expect(starLobbyLine(null, 'peer-self')).toBeNull();
        expect(starLobbyLine({ ...ROOM, phase: 'playing' }, 'peer-self')).toBeNull();
        expect(starLobbyLine(ROOM, 'peer-a')).toBeNull();
    });
});

/**
 * "Cannot read properties of null (reading 'drawImage')" (error reports read
 * 2026-12-23): the scene object is reused, and a second visit's first frames
 * wrote the nameplate into the first visit's label, destroyed with its room,
 * because the star had not loaded and made a new one yet.
 */
describe('the nameplate label goes with its visit', () => {
    /** Every property another one, every call returns one, and never a thenable. */
    const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
        get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
        apply: () => inert,
    });

    it('is not written to before the next visit makes its own, which then gets the line', () => {
        const label = () => {
            const made = { setText: vi.fn((_text: string) => made), setVisible: vi.fn(() => made) };
            return made;
        };
        const first = label();
        let nameplate = 'Azurill 3/8';
        const fields: Record<string, unknown> = {
            starLobbyLabel: first,
            starLobbyText: '',
            clubVisitId: 1,
            danceTimers: [],
            reflections: [],
            ghostMirrorSources: new Set(),
            rhythm: { roomRun: () => ROOM, active: () => false, closeDiscovery: vi.fn() },
            session: { selfId: 'peer-self' },
            trans: { instant: () => nameplate },
        };
        const scene = new Proxy(Object.assign(Object.create(ClubScene.prototype) as object, fields), {
            get: (target, key, receiver) => (key in target ? Reflect.get(target, key, receiver) as unknown : inert),
        }) as unknown as { updateStarLobby(): void; onShutdown(): void; starLobbyLabel: unknown };

        scene.updateStarLobby();
        expect(first.setText).toHaveBeenCalledExactlyOnceWith('Azurill 3/8');

        scene.onShutdown();
        // A destroyed Phaser text throws on a new string.
        first.setText.mockImplementation(() => { throw new TypeError("Cannot read properties of null (reading 'drawImage')"); });
        nameplate = 'Azurill 4/8';
        expect(() => scene.updateStarLobby()).not.toThrow();

        const second = label();
        scene.starLobbyLabel = second;
        scene.updateStarLobby();
        expect(second.setText).toHaveBeenCalledExactlyOnceWith('Azurill 4/8');
    });
});
