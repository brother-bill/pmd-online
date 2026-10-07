import type { EnvironmentInjector } from '@angular/core';

import { BALANCE } from '../../../shared/config/balance.config';
import type { RhythmChartIdentity, RhythmHit } from '../../../shared/lib/minigames/rhythm/rhythm-sync';
import { RHYTHM_VERSION } from '../../../shared/lib/multiplayer/rhythm-protocol';
import {
    FakeRhythmRoom,
    FakeTime,
    clientInjector,
    type RoomClient,
} from '../../../../testing/rhythm-room.harness';
import {
    RhythmSessionService,
    type RhythmEnterResult,
    type RhythmLobbyResult,
    type RhythmProgress,
} from './rhythm-session.service';

/**
 * The Stadium lobby (doc 26 §10.6): join, ready, a start at the run's time,
 * the dancer cap and the per-note hit relay — several clients on one fake
 * timeline, over the same harness as `rhythm-session.service.spec.ts`.
 */
const CFG = BALANCE.stadiumSync;
const IDENTITY: RhythmChartIdentity = {
    chartId: 'stadium-rave',
    gameplayFingerprint: 'f'.repeat(64),
    rulesVersion: 1,
    durationMs: 60_000,
};
/** Long enough for `openLobby` to discover, propose, settle and ask for a seat. */
const OPEN_MS = CFG.discoveryMs + CFG.proposalSettleMs + CFG.stateTimeoutMs + 200;

interface Player {
    client: RoomClient;
    session: RhythmSessionService;
}

describe('RhythmSessionService lobby (multi-client)', () => {
    let time: FakeTime;
    let room: FakeRhythmRoom;
    let injectors: EnvironmentInjector[];

    beforeEach(() => {
        time = new FakeTime();
        room = new FakeRhythmRoom(time);
        injectors = [];
    });

    afterEach(() => {
        for (const injector of injectors) injector.destroy();
    });

    function player(id: string, opts: { offsetMs?: number; synced?: boolean } = {}): Player {
        const client = room.join(id, opts.offsetMs ?? 0);
        if (opts.synced) client.server.isTrusted = true;
        const injector = clientInjector(client);
        injectors.push(injector);
        const session = injector.get(RhythmSessionService);
        session.openDiscovery();
        return { client, session };
    }

    async function open(p: Player): Promise<RhythmLobbyResult> {
        let result: RhythmLobbyResult | null = null;
        void p.session.openLobby(IDENTITY).then(r => (result = r));
        await time.advance(OPEN_MS);
        return result!;
    }

    async function enter(p: Player): Promise<RhythmEnterResult> {
        let result: RhythmEnterResult | null = null;
        void p.session.enter(IDENTITY).then(r => (result = r));
        await time.advance(CFG.discoveryMs + CFG.proposalSettleMs + CFG.stateTimeoutMs + CFG.clockTimeoutMs + 200);
        return result!;
    }

    /** One player opens, the rest join in order. */
    async function lobbyOf(...ids: string[]): Promise<Player[]> {
        const players = ids.map(id => player(id));
        for (const p of players) expect((await open(p)).kind).toBe('lobby');
        return players;
    }

    const memberIds = (p: Player) => p.session.lobby()?.members.map(m => m.peerId).sort();
    const hostOf = (p: Player) => p.session.lobby()?.members.find(m => m.host)?.peerId;
    const gap = (a: Player, b: Player) => Math.abs(a.session.songPositionMs()! - b.session.songPositionMs()!);
    const states = (p: Player, phase: string) =>
        p.client.sent.filter(s => s.message.kind === 'state' && s.message.phase === phase).length;

    it('open, join, ready: everybody ready starts the song after the delay', async () => {
        const [a, b] = await lobbyOf('peer-a', 'peer-b');
        expect(a.session.lobby()?.state).toBe('open');
        expect(a.session.status()).toBe('lobby');
        expect(memberIds(a)).toEqual(['peer-a', 'peer-b']);
        expect(memberIds(b)).toEqual(['peer-a', 'peer-b']);
        expect(hostOf(b)).toBe('peer-a');
        expect(b.session.lobby()?.capacity).toBe(CFG.maxDancers);
        expect(b.session.lobby()?.members.find(m => m.peerId === 'peer-a')?.name).toBe('Name peer-a');
        // Nobody is in a run yet: no song, no scoreboard.
        expect(a.session.activeRun()).toBeNull();
        expect(a.session.songPositionMs()).toBeNull();
        expect(b.session.participants()).toEqual([]);

        a.session.setReady(true);
        await time.advance(100);
        expect(b.session.lobby()?.members.find(m => m.peerId === 'peer-a')?.ready).toBe(true);
        b.session.setReady(true);
        await time.advance(CFG.lobbyAllReadyDelayMs - 200);
        expect(a.session.lobby()?.state).toBe('open');
        expect(states(a, 'count-in')).toBe(0);

        await time.advance(300);
        for (const p of [a, b]) {
            expect(p.session.lobby()?.state).toBe('started');
            expect(p.session.lobby()?.playing).toBe(true);
            expect(p.session.songPositionMs()!).toBeLessThan(0);
            expect(p.session.lobby()?.startAtMs).not.toBeNull();
        }
        expect(a.session.activeRun()?.role).toBe('coordinator');
        expect(b.session.activeRun()?.role).toBe('participant');
        expect(gap(a, b)).toBeLessThan(2);
        // The count-in is the run's own: a full `countInMs` from the start.
        expect(a.session.songPositionMs()!).toBeGreaterThan(-CFG.countInMs);
        expect(a.session.songPositionMs()!).toBeLessThan(-CFG.countInMs + 200);

        // `enter()` for the same chart picks the started song up instead of leaving it.
        expect(await b.session.enter(IDENTITY)).toEqual({
            kind: 'joined',
            run: expect.objectContaining({ runId: a.session.activeRun()!.runId }),
            role: 'participant',
        });
    });

    it('one member un-readying cancels the all-ready start; readying again restarts the wait', async () => {
        const [a, b] = await lobbyOf('peer-a', 'peer-b');
        a.session.setReady(true);
        b.session.setReady(true);
        await time.advance(CFG.lobbyAllReadyDelayMs / 2);
        b.session.setReady(false);
        await time.advance(CFG.lobbyAllReadyDelayMs * 2);
        expect(a.session.lobby()?.state).toBe('open');
        expect(states(a, 'count-in')).toBe(0);

        b.session.setReady(true);
        await time.advance(CFG.lobbyAllReadyDelayMs - 200);
        expect(a.session.lobby()?.state).toBe('open');
        await time.advance(400);
        expect(b.session.lobby()?.state).toBe('started');
    });

    it('a lobby of one does not start itself, however ready', async () => {
        const [a] = await lobbyOf('peer-a');
        player('peer-watcher');
        a.session.setReady(true);
        await time.advance(CFG.lobbyAllReadyDelayMs * 3);
        expect(a.session.lobby()?.state).toBe('open');
    });

    it('the host forces the start; a waiting member is not pulled in, and can join late', async () => {
        const [a, b, c] = await lobbyOf('peer-a', 'peer-b', 'peer-c');
        b.session.setReady(true);
        await time.advance(100);
        // Only the host may start.
        expect(b.session.startLobby()).toBe(false);
        expect(a.session.startLobby()).toBe(true);
        await time.advance(200);

        expect(b.session.lobby()?.playing).toBe(true);
        expect(b.session.songPositionMs()!).toBeLessThan(0);
        // c was waiting: the song started without it, and nothing forces it in.
        expect(c.session.lobby()?.state).toBe('started');
        expect(c.session.lobby()?.playing).toBe(false);
        expect(c.session.songPositionMs()).toBeNull();
        expect(c.session.status()).toBe('idle');
        expect(c.session.inRun()).toBe(false);
        // …and nobody's board counts it.
        await time.advance(CFG.scoreIntervalMs);
        expect(a.session.participants().map(r => r.peerId).sort()).toEqual(['peer-a', 'peer-b']);
        expect(b.session.participants().map(r => r.peerId).sort()).toEqual(['peer-a', 'peer-b']);
        await time.advance(CFG.countInMs + 10_000);
        expect(c.session.songPositionMs()).toBeNull();

        // Later, c joins the same song through the ordinary late join.
        const result = await enter(c);
        expect(result.kind === 'joined' && result.role).toBe('participant');
        expect(c.session.activeRun()?.runId).toBe(a.session.activeRun()?.runId);
        expect(gap(a, c)).toBeLessThan(2);
        await time.advance(CFG.scoreIntervalMs);
        expect(a.session.participants().map(r => r.peerId).sort()).toEqual(['peer-a', 'peer-b', 'peer-c']);
        expect(b.session.participants().find(r => r.peerId === 'peer-c')?.status).toBe('ready');
    });

    it('a host who leaves the lobby hands it over; the last one out ends it', async () => {
        const [a, b, c] = await lobbyOf('peer-a', 'peer-b', 'peer-c');
        const runId = a.session.lobby()!.runId;
        a.session.leaveLobby();
        expect(a.session.lobby()).toBeNull();
        await time.advance(500);

        for (const p of [b, c]) {
            expect(p.session.lobby()?.runId).toBe(runId);
            expect(p.session.lobby()?.state).toBe('open');
            expect(memberIds(p)).toEqual(['peer-b', 'peer-c']);
            expect(hostOf(p)).toBe('peer-b');
        }
        expect(states(b, 'lobby')).toBeGreaterThan(0);
        expect(c.session.startLobby()).toBe(false);

        // A newcomer finds the same lobby under its new host.
        const d = player('peer-d');
        expect(await open(d)).toEqual({ kind: 'lobby', runId, role: 'participant' });
        expect(hostOf(d)).toBe('peer-b');

        for (const p of [c, d]) p.session.leaveLobby();
        await time.advance(500);
        expect(b.session.lobby()?.members.map(m => m.peerId)).toEqual(['peer-b']);
        b.session.leaveLobby();
        expect(b.client.sent.some(s => s.message.kind === 'end' && s.message.reason === 'cancelled')).toBe(true);
        // Gone from discovery: the next opener proposes a new lobby.
        const e = player('peer-e');
        const next = await open(e);
        expect(next.kind === 'lobby' && next.runId).not.toBe(runId);
        expect(next.kind === 'lobby' && next.role).toBe('coordinator');
    });

    it('a host who drops out of the room is replaced too, by the watchdog or the leave', async () => {
        const [, b, c] = await lobbyOf('peer-a', 'peer-b', 'peer-c');
        room.disconnect('peer-a');
        await time.advance(1_000);
        expect(hostOf(c)).toBe('peer-b');
        b.session.setReady(true);
        c.session.setReady(true);
        await time.advance(CFG.lobbyAllReadyDelayMs + 200);
        expect(c.session.lobby()?.playing).toBe(true);
        expect(c.session.activeRun()?.coordinatorId).toBe('peer-b');
        expect(gap(b, c)).toBeLessThan(2);
    });

    it('simultaneous openers end up in one lobby, duplicates and all', async () => {
        room.duplicate = true;
        const players = ['peer-c', 'peer-a', 'peer-b'].map(id => player(id));
        const results: RhythmLobbyResult[] = [];
        for (const p of players) void p.session.openLobby(IDENTITY).then(r => results.push(r));
        await time.advance(OPEN_MS);

        expect(results.map(r => r.kind)).toEqual(['lobby', 'lobby', 'lobby']);
        expect(new Set(results.map(r => r.kind === 'lobby' && r.runId)).size).toBe(1);
        expect(results.filter(r => r.kind === 'lobby' && r.role === 'coordinator')).toHaveLength(1);
        for (const p of players) {
            expect(hostOf(p)).toBe('peer-a');
            expect(memberIds(p)).toEqual(['peer-a', 'peer-b', 'peer-c']);
        }
        // Only the winner ever advertised it.
        expect(states(players[0]!, 'lobby') + states(players[2]!, 'lobby')).toBe(0);
    });

    describe('the dancer cap', () => {
        const ids = Array.from({ length: CFG.maxDancers + 1 }, (_, i) => `peer-${i + 1}`);

        it('turns the ninth joiner away with `full`, and nobody else ever hears of it', async () => {
            const players = await lobbyOf(...ids.slice(0, CFG.maxDancers));
            const ninth = player(ids[CFG.maxDancers]!);
            expect(await open(ninth)).toEqual({ kind: 'refused', reason: 'full' });
            expect(ninth.session.lobby()).toBeNull();
            expect(ninth.session.status()).toBe('idle');

            for (const p of players) {
                expect(p.session.lobby()?.members).toHaveLength(CFG.maxDancers);
                expect(memberIds(p)).not.toContain(ninth.client.id);
            }
            const rejects = players[0]!.client.sent.filter(s => s.message.kind === 'reject');
            expect(rejects).toEqual([
                expect.objectContaining({ message: expect.objectContaining({ reason: 'full' }), target: ninth.client.id }),
            ]);
            // Its seat request went to the host alone.
            expect(ninth.client.sent.filter(s => s.message.kind === 'participant').map(s => s.target)).toEqual(['peer-1']);

            // A seat frees up: the next try gets in.
            players[7]!.session.leaveLobby();
            await time.advance(200);
            expect((await open(ninth)).kind).toBe('lobby');
            expect(memberIds(players[0]!)).toContain(ninth.client.id);
        });

        it('caps a started run too: a late `enter()` past the cap is refused `full`', async () => {
            const players = await lobbyOf(...ids.slice(0, CFG.maxDancers));
            for (const p of players) p.session.setReady(true);
            await time.advance(CFG.lobbyAllReadyDelayMs + 500);
            expect(players.every(p => p.session.lobby()?.playing)).toBe(true);

            const ninth = player(ids[CFG.maxDancers]!);
            expect(await enter(ninth)).toEqual({ kind: 'refused', reason: 'full' });
            expect(ninth.session.songPositionMs()).toBeNull();
            // It never sampled the clock of a run it had no seat in.
            expect(ninth.client.sent.some(s => s.message.kind === 'clock-request')).toBe(false);
            await time.advance(CFG.scoreIntervalMs);
            for (const p of players) expect(p.session.participants()).toHaveLength(CFG.maxDancers);
        });
    });

    it('an idle lobby closes; a membership change restarts its clock', async () => {
        const [a, b] = await lobbyOf('peer-a', 'peer-b');
        // Readying is not membership.
        b.session.setReady(true);
        await time.advance(CFG.lobbyIdleMs / 2);
        const c = player('peer-c');
        expect((await open(c)).kind).toBe('lobby');

        await time.advance(CFG.lobbyIdleMs / 2 + CFG.lobbyHeartbeatMs);
        expect(a.session.lobby()?.state).toBe('open');

        await time.advance(CFG.lobbyIdleMs / 2 + CFG.lobbyHeartbeatMs);
        for (const p of [a, b, c]) {
            expect(p.session.lobby()?.state).toBe('cancelled');
            expect(p.session.lobby()?.members).toEqual([]);
            expect(p.session.status()).toBe('idle');
        }
        expect(a.client.sent.some(s => s.message.kind === 'end' && s.message.reason === 'cancelled')).toBe(true);
        // Nothing more on the wire for a lobby that is over.
        const sent = a.client.sent.length;
        await time.advance(10_000);
        expect(a.client.sent.length).toBe(sent);
    });

    it('`enter()` does not barge into somebody’s lobby: it dances alone', async () => {
        const [a] = await lobbyOf('peer-a');
        const b = player('peer-b');
        expect(await enter(b)).toEqual({ kind: 'solo' });
        expect(a.session.lobby()?.members).toHaveLength(1);
        // …and opening a lobby where a song is playing finds no lobby to join.
        a.session.startLobby();
        await time.advance(500);
        expect(await open(b)).toEqual({ kind: 'started', runId: a.session.activeRun()!.runId });
    });

    describe('per-note hits', () => {
        const progress = (judged: number): RhythmProgress => ({
            score: judged * 300,
            combo: judged,
            maxCombo: judged,
            judged,
            accountable: 135,
        });

        async function playing(): Promise<{ a: Player; b: Player; runId: string }> {
            const [a, b] = await lobbyOf('peer-a', 'peer-b');
            b.session.setReady(true);
            await time.advance(100);
            a.session.startLobby();
            await time.advance(500);
            return { a, b, runId: a.session.activeRun()!.runId };
        }

        it('relays a batch per update, keyed to the transport sender', async () => {
            const [a, b] = await lobbyOf('peer-a', 'peer-b');
            b.session.setReady(true);
            await time.advance(100);
            a.session.startLobby();
            await time.advance(CFG.countInMs);

            const first: RhythmHit[] = [
                { note: 0, judgement: 'perfect' },
                { note: 1, judgement: 'great' },
            ];
            a.session.report(progress(2), first);
            a.session.report(progress(3), [{ note: 2, judgement: 'miss' }]);
            await time.advance(CFG.scoreIntervalMs + 100);
            expect(b.session.peerHits().get('peer-a')).toEqual([...first, { note: 2, judgement: 'miss' }]);
            // Our own hits are not echoed into our own map.
            expect(a.session.peerHits().has('peer-a')).toBe(false);

            // One update, one batch: the next carries only what is new.
            a.session.report(progress(4), [{ note: 3, judgement: 'good' }]);
            await time.advance(CFG.scoreIntervalMs + 100);
            const batches = a.client.sent.flatMap(s => (s.message.kind === 'participant' && s.message.hits ? [s.message.hits] : []));
            expect(batches).toEqual(['0p 1g 2m', '3o']);
            expect(b.session.peerHits().get('peer-a')?.map(h => h.note)).toEqual([0, 1, 2, 3]);
        });

        it('drops a hit batch that arrives out of order or twice, and keeps only the last N', async () => {
            const { a, runId } = await playing();
            const row = (seq: number, hits: string) => ({
                version: RHYTHM_VERSION,
                kind: 'participant',
                runId,
                seq,
                joinPositionMs: 0,
                status: 'playing',
                score: 0,
                combo: 0,
                maxCombo: 0,
                judged: 0,
                accountable: 10,
                hits,
            });
            room.inject('peer-c', 'peer-a', row(5, '0p'));
            room.inject('peer-c', 'peer-a', row(3, '1m'), 1);
            room.inject('peer-c', 'peer-a', row(5, '2m'), 2);
            await time.advance(5);
            expect(a.session.peerHits().get('peer-c')).toEqual([{ note: 0, judgement: 'perfect' }]);
            // Bound to the sender: nothing peer-c sends lands under anybody else.
            expect(a.session.peerHits().get('peer-b')).toBeUndefined();

            const many = Array.from({ length: CFG.peerHitsKept + 8 }, (_, i) => `${(i + 10).toString(36)}g`).join(' ');
            room.inject('peer-c', 'peer-a', row(6, many));
            await time.advance(5);
            const kept = a.session.peerHits().get('peer-c')!;
            expect(kept).toHaveLength(CFG.peerHitsKept);
            expect(kept.at(-1)).toEqual({ note: CFG.peerHitsKept + 8 + 9, judgement: 'great' });
        });

        it('a duplicating link shows each hit once', async () => {
            const { a, b } = await playing();
            room.duplicate = true;
            a.session.report(progress(1), [{ note: 0, judgement: 'perfect' }]);
            await time.advance(CFG.scoreIntervalMs + 100);
            expect(b.session.peerHits().get('peer-a')).toEqual([{ note: 0, judgement: 'perfect' }]);
        });
    });

    describe('send budget: a 60 s song, eight dancers', () => {
        /** Ticket 1's relay budget is 6/s with a burst of 20; the session stays well inside it. */
        const AVERAGE_PER_S = 4;
        const BURST_PER_S = 12;

        async function sixtySeconds(synced: boolean): Promise<{ id: string; average: number; burst: number }[]> {
            const players = Array.from({ length: CFG.maxDancers }, (_, i) =>
                player(`peer-${i + 1}`, { offsetMs: (i - 4) * 1_337, synced }),
            );
            for (const p of players) expect((await open(p)).kind).toBe('lobby');
            for (const p of players) p.session.setReady(true);
            await time.advance(CFG.lobbyAllReadyDelayMs + 200);
            expect(players.every(p => p.session.lobby()?.playing)).toBe(true);

            const songStart = time.now - players[0]!.session.songPositionMs()!;
            const countInStart = songStart - CFG.countInMs;
            // Every dancer judges a note every ~444 ms (135 notes a minute) and reports every frame.
            let judged = 0;
            let frame = 0;
            await time.advance(songStart - time.now + IDENTITY.durationMs, {
                frameMs: 50,
                onFrame: () => {
                    const hit = ++frame % 9 === 0;
                    if (hit) judged++;
                    for (const p of players) {
                        p.session.report(
                            { score: judged * 300, combo: judged, maxCombo: judged, judged, accountable: 1_000 },
                            hit ? [{ note: judged - 1, judgement: 'perfect' }] : [],
                        );
                    }
                },
            });
            expect(judged).toBeGreaterThan(120);

            return players.map(p => {
                const stamps = p.client.sent.map(s => s.atMs);
                const song = stamps.filter(at => at >= songStart && at < songStart + IDENTITY.durationMs);
                const run = stamps.filter(at => at >= countInStart);
                let burst = 0;
                for (let i = 0, j = 0; i < run.length; i++) {
                    while (run[i]! - run[j]! >= 1_000) j++;
                    burst = Math.max(burst, i - j + 1);
                }
                return { id: p.client.id, average: song.length / (IDENTITY.durationMs / 1_000), burst };
            });
        }

        it('on the server time base', async () => {
            const load = await sixtySeconds(true);
            for (const client of load) {
                expect(client.average, client.id).toBeLessThanOrEqual(AVERAGE_PER_S);
                expect(client.burst, client.id).toBeLessThanOrEqual(BURST_PER_S);
            }
            // Somebody actually did the work: the coordinator's heartbeat and everybody's updates.
            expect(Math.max(...load.map(c => c.average))).toBeGreaterThan(2);
        });

        it('on clock samples, where the coordinator also answers everybody’s re-samples', async () => {
            const load = await sixtySeconds(false);
            for (const client of load) {
                expect(client.average, client.id).toBeLessThanOrEqual(AVERAGE_PER_S);
                expect(client.burst, client.id).toBeLessThanOrEqual(BURST_PER_S);
            }
        });
    });

    describe('roomRun — what the floor sees advertised (the star\'s choices)', () => {
        it('is nothing on an empty floor, and nothing once discovery closes', async () => {
            const a = player('peer-a');
            await time.advance(500);
            expect(a.session.roomRun()).toBeNull();
            const [host] = await lobbyOf('peer-b');
            await time.advance(CFG.lobbyHeartbeatMs);
            expect(a.session.roomRun()?.phase).toBe('lobby');
            a.session.closeDiscovery();
            expect(a.session.roomRun()).toBeNull();
            expect(host.session.lobby()?.state).toBe('open');
        });

        it('names the host of an open lobby, by the party\'s name for it, and counts its members', async () => {
            const [a, b] = await lobbyOf('peer-a', 'peer-b');
            const watcher = player('peer-w');
            await time.advance(CFG.lobbyHeartbeatMs + 100);
            expect(watcher.session.roomRun()).toEqual({
                runId: a.session.lobby()!.runId,
                chartId: IDENTITY.chartId,
                phase: 'lobby',
                hostId: 'peer-a',
                hostName: 'Name peer-a',
                members: 2,
                capacity: CFG.maxDancers,
            });
            // A third member, heard by a bystander who arrived before it did.
            const [c] = [player('peer-c')];
            expect((await open(c)).kind).toBe('lobby');
            await time.advance(100);
            expect(watcher.session.roomRun()?.members).toBe(3);
            // …and one walking out is one fewer.
            b.session.leaveLobby();
            await time.advance(100);
            expect(watcher.session.roomRun()?.members).toBe(2);
            // The host's own lobby is not "advertised" to the host.
            expect(a.session.roomRun()).toBeNull();
        });

        it('counts the members of a lobby that filled up before the bystander walked in', async () => {
            await lobbyOf('peer-a', 'peer-b', 'peer-c');
            // The newcomer heard none of their updates: the members answer its hello.
            const late = player('peer-late');
            await time.advance(CFG.lobbyHeartbeatMs + 100);
            expect(late.session.roomRun()?.members).toBe(3);
        });

        it('turns into a song to join late when the lobby starts, and goes when the run ends', async () => {
            const [a] = await lobbyOf('peer-a');
            const watcher = player('peer-w');
            await time.advance(CFG.lobbyHeartbeatMs + 100);
            expect(watcher.session.roomRun()?.phase).toBe('lobby');
            expect(a.session.startLobby()).toBe(true);
            await time.advance(CFG.stateIntervalMs + 100);
            expect(watcher.session.roomRun()).toEqual(
                expect.objectContaining({ phase: 'playing', hostId: 'peer-a', members: 0 }),
            );
            await time.advance(CFG.countInMs + IDENTITY.durationMs + CFG.runEndGraceMs + CFG.stateIntervalMs * 2);
            expect(watcher.session.roomRun()).toBeNull();
        });
    });
});
