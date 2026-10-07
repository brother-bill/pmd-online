import type { EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../shared/config/balance.config';
import { RHYTHM_LANES } from '../../../shared/config/rhythm.config';
import type { RhythmMachine } from '../../../shared/lib/minigames/rhythm/rhythm-machine';
import type { RhythmHit } from '../../../shared/lib/minigames/rhythm/rhythm-sync';
import {
    FakeRhythmRoom,
    FakeSyncedMusic,
    FakeTime,
    clientInjector,
    flushMacrotask,
    type RoomClient,
} from '../../../../testing/rhythm-room.harness';
import { MusicService } from '../music/music.service';
import { SaveService } from '../save/save.service';
import { RhythmSessionService } from './rhythm-session.service';
import { RhythmService } from './rhythm.service';

/**
 * `RhythmService` in a session lobby (doc 26 §10.6): the run orchestrator fed
 * from `RhythmSessionService`'s lobby — open, ready, the count-in arriving off
 * the wire, and the per-note hits going back out.
 *
 * What only this layer can get wrong, and so what is asserted: that a READY
 * member's count-in becomes the ordinary synced join (with the audio prepared
 * on open, not at the start), that a WAITING member is never started, that
 * "dance alone" is invisible to the room, that each judged note reaches the
 * session under its chart index, and that the payout is still once per run.
 */
const CFG = BALANCE.stadiumSync;
/** Long enough for `openLobby` to discover, propose, settle and ask for a seat. */
const OPEN_MS = CFG.discoveryMs + CFG.proposalSettleMs + CFG.stateTimeoutMs + 200;

/** A note every 500ms from 1s to 59s, cycling the lanes — 117 notes. */
const CHART = {
    version: 1,
    id: 'lobby-chart',
    track: 'custom/lobby-chart',
    title: 'Lobby Chart',
    durationSec: 60,
    notes: Array.from({ length: 117 }, (_, i) => ({ t: 1 + i * 0.5, lane: RHYTHM_LANES[i % 4] })),
};

interface Seams {
    machine: RhythmMachine | null;
    tick(): void;
}

interface Dancer {
    client: RoomClient;
    music: FakeSyncedMusic;
    earnMoney: ReturnType<typeof vi.fn>;
    rhythm: RhythmService;
    session: RhythmSessionService;
    seams: Seams;
}

describe('RhythmService: the session lobby', () => {
    let time: FakeTime;
    let room: FakeRhythmRoom;
    let injectors: EnvironmentInjector[];
    let dancers: Dancer[];

    beforeEach(() => {
        time = new FakeTime();
        room = new FakeRhythmRoom(time);
        injectors = [];
        dancers = [];
        vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => CHART }));
        // The loop is the harness's `onFrame`, on fake time.
        vi.stubGlobal('requestAnimationFrame', () => 1);
        vi.stubGlobal('cancelAnimationFrame', () => undefined);
    });

    afterEach(() => {
        for (const d of dancers) d.rhythm.close();
        for (const injector of injectors) injector.destroy();
        vi.unstubAllGlobals();
    });

    function dancer(id: string): Dancer {
        const client = room.join(id);
        const music = new FakeSyncedMusic(time, CHART.track);
        const earnMoney = vi.fn(async () => undefined);
        const injector = clientInjector(client, [
            RhythmService,
            { provide: MusicService, useValue: music },
            { provide: SaveService, useValue: { earnMoney } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ]);
        injectors.push(injector);
        const rhythm = injector.get(RhythmService);
        rhythm.openDiscovery();
        const d: Dancer = {
            client,
            music,
            earnMoney,
            rhythm,
            session: injector.get(RhythmSessionService),
            seams: rhythm as unknown as Seams,
        };
        dancers.push(d);
        return d;
    }

    /** One rAF: effects flush (the lobby is followed by one), then every running dancer ticks and autoplays. */
    function frame(): void {
        TestBed.tick();
        for (const d of dancers) {
            if (!d.rhythm.running()) continue;
            d.seams.tick();
            for (const note of d.rhythm.notes()) {
                if (note.progress >= 0.995) d.rhythm.press(note.lane);
            }
        }
    }

    async function advance(ms: number): Promise<void> {
        await time.advance(ms, { frameMs: 16, onFrame: frame });
    }

    /** Open (or join) the lobby: the chart fetch and its WebCrypto fingerprint leave the microtask queue. */
    async function openLobby(d: Dancer): Promise<void> {
        void d.rhythm.openLobby(CHART.id);
        for (let i = 0; i < 200 && (d.rhythm.syncStatus().kind === 'off' || d.session.status() === 'idle'); i++) {
            await flushMacrotask();
        }
        await advance(OPEN_MS);
    }

    async function lobbyOf(...ids: string[]): Promise<Dancer[]> {
        const all = ids.map(id => dancer(id));
        for (const d of all) {
            await openLobby(d);
            expect(d.rhythm.phase()).toBe('lobby');
        }
        return all;
    }

    const wireCount = (d: Dancer) => d.client.sent.length;

    it('lobby → count-in → playing: a ready member is started by the lobby, with the audio prepared on open', async () => {
        const host = dancer('peer-a');
        const guest = dancer('peer-b');
        const prepares = [host, guest].map(d => vi.spyOn(d.music, 'prepareSynced'));
        const starts = [host, guest].map(d => vi.spyOn(d.music, 'startSynced'));
        for (const d of [host, guest]) await openLobby(d);

        for (const d of [host, guest]) {
            expect(d.rhythm.phase()).toBe('lobby');
            expect(d.rhythm.lobby()?.state).toBe('open');
            expect(d.rhythm.lobby()?.members.map(m => m.peerId).sort()).toEqual(['peer-a', 'peer-b']);
            // Nothing judged, nothing held: the club keeps its ambience.
            expect(d.rhythm.running()).toBe(false);
            expect(d.rhythm.holdsMusic()).toBe(false);
            expect(d.seams.machine).toBeNull();
            expect(d.music.track).toBe(CHART.track);
        }
        // Prepared once, on open — the count-in will not prepare again.
        for (const spy of prepares) expect(spy).toHaveBeenCalledTimes(1);

        host.rhythm.setReady(true);
        guest.rhythm.setReady(true);
        await advance(CFG.lobbyAllReadyDelayMs - 200);
        expect(host.rhythm.phase()).toBe('lobby');
        expect(guest.rhythm.phase()).toBe('lobby');

        await advance(400);
        for (const d of [host, guest]) {
            expect(d.rhythm.lobby()?.state).toBe('started');
            expect(d.rhythm.phase()).toBe('leadIn');
            expect(d.rhythm.holdsMusic()).toBe(true);
        }
        expect(host.rhythm.activeRun()?.runId).toBe(guest.rhythm.activeRun()?.runId);
        expect(host.rhythm.activeRun()?.runId).toBe(host.rhythm.lobby()?.runId);
        for (const spy of prepares) expect(spy).toHaveBeenCalledTimes(1);

        await advance(CFG.countInMs);
        for (const d of [host, guest]) {
            expect(d.rhythm.phase()).toBe('playing');
            expect(d.rhythm.syncStatus().kind).toBe('synced');
        }
        for (const spy of starts) expect(spy).toHaveBeenCalledTimes(1);
        // Both songs started from the top, on the shared zero.
        expect(host.music.seeks[0]!).toBeLessThan(40);
        expect(guest.music.seeks[0]!).toBeLessThan(40);

        await advance(62_000);
        for (const d of [host, guest]) {
            expect(d.rhythm.phase()).toBe('results');
            expect(d.rhythm.result()!.tally.skipped).toBe(0);
            expect(d.rhythm.result()!.tally.miss).toBe(0);
        }
    });

    it('the host starts the lobby; a member who was still waiting is not started, and may join late', async () => {
        const [host, ready, waiting] = await lobbyOf('peer-a', 'peer-b', 'peer-c');
        ready.rhythm.setReady(true);
        await advance(100);
        // Only the host may start it.
        expect(ready.rhythm.startLobby()).toBe(false);
        const startSynced = vi.spyOn(waiting.music, 'startSynced');
        expect(host.rhythm.startLobby()).toBe(true);
        // The host's own start needs no round trip.
        expect(host.rhythm.phase()).not.toBe('lobby');
        await advance(300);

        expect(host.rhythm.phase()).toBe('leadIn');
        expect(ready.rhythm.phase()).toBe('leadIn');
        expect(waiting.rhythm.phase()).toBe('lobby');
        expect(waiting.rhythm.syncStatus()).toEqual({ kind: 'lobby-started' });
        expect(waiting.rhythm.lobby()?.playing).toBe(false);

        await advance(CFG.countInMs + 5_000);
        // Still not in it: no machine, no music, nothing judged, ambience untouched.
        expect(waiting.rhythm.phase()).toBe('lobby');
        expect(waiting.rhythm.running()).toBe(false);
        expect(waiting.seams.machine).toBeNull();
        expect(waiting.rhythm.holdsMusic()).toBe(false);
        expect(startSynced).not.toHaveBeenCalled();
        expect(host.rhythm.participants().map(r => r.peerId).sort()).toEqual(['peer-a', 'peer-b']);

        // Readying after the start changes nothing: the song went without us.
        waiting.rhythm.setReady(true);
        await advance(500);
        expect(waiting.rhythm.phase()).toBe('lobby');

        // The late join ticket 7 offers is the ordinary `start()`.
        void waiting.rhythm.start(CHART.id);
        // (The fingerprint leaves the microtask queue; the session is idle until it is done.)
        for (let i = 0; i < 200 && waiting.session.status() === 'idle'; i++) await flushMacrotask();
        await advance(CFG.discoveryMs + CFG.stateTimeoutMs + CFG.clockTimeoutMs + 500);
        expect(waiting.rhythm.phase()).toBe('playing');
        expect(waiting.rhythm.activeRun()?.runId).toBe(host.rhythm.activeRun()?.runId);
        expect(waiting.rhythm.result()).toBeNull();
        expect(waiting.rhythm.lobby()).toBeNull();
        expect(waiting.seams.machine!.snapshot().tally.skipped).toBeGreaterThan(0);
    });

    it('a full lobby surfaces as `refused: full`, and dancing alone from there puts nothing on the wire', async () => {
        const seated = await lobbyOf(...Array.from({ length: CFG.maxDancers }, (_, i) => `peer-${i}`));
        expect(seated[0]!.rhythm.lobby()?.members).toHaveLength(CFG.maxDancers);

        const extra = dancer('peer-extra');
        await openLobby(extra);
        expect(extra.rhythm.phase()).toBe('lobby');
        expect(extra.rhythm.syncStatus()).toEqual({ kind: 'refused', reason: 'full' });
        expect(extra.rhythm.lobby()).toBeNull();

        const before = wireCount(extra);
        const othersBefore = seated.map(d => d.rhythm.lobby()?.members.length);
        void extra.rhythm.danceAlone(CHART.id);
        for (let i = 0; i < 200 && extra.rhythm.phase() !== 'leadIn'; i++) await flushMacrotask();
        // At once: our own count-in, nothing to discover or wait for.
        expect(extra.rhythm.phase()).toBe('leadIn');
        expect(extra.rhythm.syncStatus()).toEqual({ kind: 'off' });

        await advance(65_000);
        expect(extra.rhythm.phase()).toBe('results');
        expect(extra.rhythm.result()!.tally.miss).toBe(0);
        expect(extra.earnMoney).toHaveBeenCalledTimes(1);
        // Not a word: no hello, no proposal, no state, no score.
        expect(wireCount(extra)).toBe(before);
        // The room never heard of it: nobody's lobby changed, nobody could find a run to join.
        expect(seated.map(d => d.rhythm.lobby()?.members.length)).toEqual(othersBefore);
        expect(seated[0]!.session.participants().some(r => r.peerId === 'peer-extra')).toBe(false);
    });

    it('danceAlone in a party is not advertised: nothing sent, and a peer pressing play finds no run to join', async () => {
        const alone = dancer('peer-a');
        const other = dancer('peer-b');
        await advance(500);
        const before = wireCount(alone);

        void alone.rhythm.danceAlone(CHART.id);
        for (let i = 0; i < 200 && alone.rhythm.phase() !== 'leadIn'; i++) await flushMacrotask();
        await advance(10_000);
        expect(alone.rhythm.phase()).toBe('playing');
        expect(alone.rhythm.activeRun()).toBeNull();
        expect(wireCount(alone)).toBe(before);

        // b's own lobby is its own: there is nothing of a's to join.
        await openLobby(other);
        expect(other.rhythm.lobby()?.members.map(m => m.peerId)).toEqual(['peer-b']);
        expect(other.rhythm.lobby()?.members[0]!.host).toBe(true);
        // a still has said nothing about its song (the hello answer to b's search is discovery, not the run).
        expect(alone.client.sent.slice(before).every(s => s.message.kind === 'hello')).toBe(true);
    });

    it('every judged note reaches the session under its chart index, and the run is paid once', async () => {
        const [host, guest] = await lobbyOf('peer-a', 'peer-b');
        const reports: RhythmHit[] = [];
        const report = host.session.report.bind(host.session);
        vi.spyOn(host.session, 'report').mockImplementation((progress, hits = []) => {
            reports.push(...hits);
            report(progress, hits);
        });

        host.rhythm.setReady(true);
        guest.rhythm.setReady(true);
        await advance(CFG.lobbyAllReadyDelayMs + 200 + CFG.countInMs + 62_000);
        expect(host.rhythm.phase()).toBe('results');

        // Each of the 117 notes once, in chart order, each judged as the machine judged it.
        expect(reports.map(h => h.note)).toEqual(CHART.notes.map((_, i) => i));
        const tally = host.rhythm.result()!.tally;
        expect(reports.filter(h => h.judgement === 'perfect').length).toBe(tally.perfect);
        expect(reports.filter(h => h.judgement === 'miss').length).toBe(tally.miss);
        // …and they came out the other side, as the guest's pips.
        const pips = guest.rhythm.peerHits().get('peer-a') ?? [];
        expect(pips.length).toBeGreaterThan(0);
        expect(pips.every(h => Number.isInteger(h.note) && h.note >= 0 && h.note < CHART.notes.length)).toBe(true);
        expect(pips.at(-1)!.note).toBe(CHART.notes.length - 1);

        // Payout: once per run id, from our own machine, however we leave.
        for (const d of [host, guest]) {
            expect(d.earnMoney).toHaveBeenCalledTimes(1);
            expect(d.earnMoney).toHaveBeenCalledWith(d.rhythm.result()!.money);
            await d.rhythm.quit();
            await d.rhythm.quit();
            d.rhythm.close();
            expect(d.earnMoney).toHaveBeenCalledTimes(1);
            expect(d.rhythm.phase()).toBe('idle');
            expect(d.rhythm.lobby()).toBeNull();
        }
    });

    it('leaving the lobby is leaving it: back to idle, and the room sees the member go', async () => {
        const [host, guest] = await lobbyOf('peer-a', 'peer-b');
        guest.rhythm.leaveLobby();
        expect(guest.rhythm.phase()).toBe('idle');
        expect(guest.rhythm.lobby()).toBeNull();
        expect(guest.rhythm.syncStatus()).toEqual({ kind: 'off' });
        await advance(500);
        expect(host.rhythm.lobby()?.members.map(m => m.peerId)).toEqual(['peer-a']);
        // And a lobby we left does not start us when it starts.
        expect(host.rhythm.startLobby()).toBe(true);
        await advance(CFG.countInMs + 1_000);
        expect(guest.rhythm.phase()).toBe('idle');
        expect(guest.seams.machine).toBeNull();
    });

    describe('the star\'s choices (`choose`)', () => {
        it('puts the overlay up with nothing loaded and nothing sent, and every choice starts from it', async () => {
            const d = dancer('peer-a');
            const fetches = vi.fn(async () => ({ ok: true, json: async () => CHART }));
            vi.stubGlobal('fetch', fetches);
            const sent = wireCount(d);

            d.rhythm.choose(CHART.id);
            expect(d.rhythm.phase()).toBe('choose');
            expect(d.rhythm.active()).toBe(true);
            expect(d.rhythm.running()).toBe(false);
            expect(d.rhythm.holdsMusic()).toBe(false);
            expect(d.rhythm.chartId()).toBe(CHART.id);
            await advance(1_000);
            expect(fetches).not.toHaveBeenCalled();
            expect(wireCount(d)).toBe(sent);

            // A second choose, or a start fired on the same frame, changes nothing it should not.
            d.rhythm.choose('another-chart');
            expect(d.rhythm.chartId()).toBe(CHART.id);

            // Leave is `close()`, as everywhere: back to the floor.
            d.rhythm.close();
            expect(d.rhythm.phase()).toBe('idle');

            // And from the choices, Open is the ordinary lobby.
            d.rhythm.choose(CHART.id);
            await openLobby(d);
            expect(d.rhythm.phase()).toBe('lobby');
            expect(d.rhythm.lobby()?.state).toBe('open');
        });

        it('dances alone from the choices, and Escape-style quit leaves them', async () => {
            const d = dancer('peer-a');
            d.rhythm.choose(CHART.id);
            await d.rhythm.quit();
            expect(d.rhythm.phase()).toBe('idle');

            d.rhythm.choose(CHART.id);
            const sent = wireCount(d);
            await d.rhythm.danceAlone(CHART.id);
            expect(d.rhythm.phase()).toBe('leadIn');
            expect(d.rhythm.syncStatus().kind).toBe('off');
            await advance(500);
            expect(wireCount(d)).toBe(sent);
        });

        it('is not offered over a run in progress', async () => {
            const d = dancer('peer-a');
            await d.rhythm.danceAlone(CHART.id);
            d.rhythm.choose(CHART.id);
            expect(d.rhythm.phase()).toBe('leadIn');
        });
    });
});
