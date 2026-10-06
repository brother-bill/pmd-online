import type { EnvironmentInjector } from '@angular/core';

import { BALANCE } from '../../../shared/config/balance.config';
import type { RhythmChartIdentity } from '../../../shared/lib/minigames/rhythm/rhythm-sync';
import { RHYTHM_VERSION, type RhythmMessage } from '../../../shared/lib/multiplayer/rhythm-protocol';
import {
    FakeRhythmRoom,
    FakeTime,
    clientInjector,
    type RoomClient,
} from '../../../../testing/rhythm-room.harness';
import { RhythmSessionService, type RhythmEnterResult } from './rhythm-session.service';

/**
 * The Stadium session, several clients at once on one fake timeline
 * (doc 26 §10.6). Every client has its own clock offset and the links can be
 * slow, lopsided, lossy or duplicating; what is asserted is what the players
 * would AGREE on — one run, one coordinator, one song position.
 */
const CFG = BALANCE.stadiumSync;
const IDENTITY: RhythmChartIdentity = {
    chartId: 'stadium-rave',
    gameplayFingerprint: 'f'.repeat(64),
    rulesVersion: 1,
    durationMs: 60_000,
};

interface Player {
    client: RoomClient;
    session: RhythmSessionService;
}

describe('RhythmSessionService (multi-client)', () => {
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

    /** A party member standing in the club (discovery open). */
    function player(id: string, offsetMs = 0): Player {
        const client = room.join(id, offsetMs);
        const injector = clientInjector(client);
        injectors.push(injector);
        const session = injector.get(RhythmSessionService);
        session.openDiscovery();
        return { client, session };
    }

    /** Both clients' view of the shared song, read at the same true instant. */
    function gap(a: Player, b: Player): number {
        return Math.abs(a.session.songPositionMs()! - b.session.songPositionMs()!);
    }

    async function enter(p: Player, identity = IDENTITY, settled?: Set<string>): Promise<RhythmEnterResult> {
        let result: RhythmEnterResult | null = null;
        void p.session.enter(identity, { settledRunIds: settled }).then(r => (result = r));
        await time.advance(CFG.discoveryMs + CFG.proposalSettleMs + CFG.clockTimeoutMs + 200);
        return result!;
    }

    it('plays solo outside a party, and does not touch the wire', async () => {
        const a = player('peer-a');
        room.disconnect('peer-a');
        expect(await a.session.enter(IDENTITY)).toEqual({ kind: 'solo' });
    });

    it('a common start: two presses, one run, one coordinator, one song position', async () => {
        const a = player('peer-a', 0);
        const b = player('peer-b', -3_250);
        const results: RhythmEnterResult[] = [];
        void a.session.enter(IDENTITY).then(r => results.push(r));
        void b.session.enter(IDENTITY).then(r => results.push(r));
        await time.advance(3_000);

        expect(results).toHaveLength(2);
        const joined = results.filter(r => r.kind === 'joined');
        expect(joined).toHaveLength(2);
        expect(new Set(joined.map(r => r.kind === 'joined' && r.run.runId)).size).toBe(1);
        expect(a.session.activeRun()?.role).toBe('coordinator');
        expect(b.session.activeRun()?.role).toBe('participant');
        expect(b.session.activeRun()?.coordinatorId).toBe('peer-a');
        // Still counting in: the song is in the future for both.
        expect(a.session.songPositionMs()!).toBeLessThan(0);
        expect(gap(a, b)).toBeLessThan(2);

        await time.advance(10_000);
        expect(gap(a, b)).toBeLessThan(2);
        expect(a.session.songPositionMs()!).toBeGreaterThan(5_000);
    });

    it('resolves simultaneous proposals the same way everywhere, duplicates and all', async () => {
        room.duplicate = true;
        const c = player('peer-c', 9_000);
        const a = player('peer-a', -1_000);
        const b = player('peer-b', 400);
        for (const p of [c, a, b]) void p.session.enter(IDENTITY);
        await time.advance(4_000);

        const runs = new Set([a, b, c].map(p => p.session.activeRun()?.runId));
        expect(runs.size).toBe(1);
        for (const p of [a, b, c]) expect(p.session.activeRun()?.coordinatorId).toBe('peer-a');
        expect(gap(a, b)).toBeLessThan(2);
        expect(gap(a, c)).toBeLessThan(2);
        // The count-in was committed once, by the winner.
        const states = a.client.sent.filter(s => s.message.kind === 'state');
        expect(states.length).toBeGreaterThan(0);
        expect(b.client.sent.some(s => s.message.kind === 'state')).toBe(false);
        expect(c.client.sent.some(s => s.message.kind === 'state')).toBe(false);
    });

    it('a 30-second late joiner lands on the coordinator’s song position despite a skewed clock', async () => {
        const host = player('peer-b', 0);
        expect((await enter(host)).kind).toBe('joined');
        await time.advance(CFG.countInMs + 30_000);

        room.latency = () => 40;
        const late = player('peer-z', -54_321);
        const result = await enter(late);
        expect(result.kind).toBe('joined');
        expect(late.session.activeRun()?.runId).toBe(host.session.activeRun()?.runId);
        expect(host.session.songPositionMs()!).toBeGreaterThan(30_000);
        expect(gap(host, late)).toBeLessThan(2);
    });

    it('with lopsided links, the error is bounded by half the asymmetry', async () => {
        const host = player('peer-b', 0);
        await enter(host);
        await time.advance(CFG.countInMs + 30_000);

        // Requests crawl uphill (120ms), replies race back (15ms).
        room.latency = (from, to) => (from === 'peer-z' && to === 'peer-b' ? 120 : 15);
        const late = player('peer-z', 77_000);
        expect((await enter(late)).kind).toBe('joined');
        expect(gap(host, late)).toBeLessThanOrEqual((120 - 15) / 2 + 1);
    });

    it('discards slow clock replies as outliers instead of averaging them in', async () => {
        const host = player('peer-b', 0);
        await enter(host);
        let replies = 0;
        // The first two clock replies are stuck in a queue for a second.
        room.latency = (_from, _to, message) => {
            if (message.kind === 'clock-reply') return replies++ < 2 ? 1_000 : 30;
            return 30;
        };
        const late = player('peer-z', 3_000);
        expect((await enter(late)).kind).toBe('joined');
        expect(replies).toBeGreaterThan(2);
        expect(gap(host, late)).toBeLessThan(2);
    });

    it('a lower-id newcomer joins an established run instead of restarting it', async () => {
        const b = player('peer-b');
        const c = player('peer-c');
        void b.session.enter(IDENTITY);
        void c.session.enter(IDENTITY);
        await time.advance(3_000);
        const runId = b.session.activeRun()?.runId;
        await time.advance(5_000);

        const a = player('peer-a');
        const result = await enter(a);
        expect(result.kind === 'joined' && result.role).toBe('participant');
        expect(a.session.activeRun()?.runId).toBe(runId);
        for (const p of [a, b, c]) {
            expect(p.session.activeRun()?.coordinatorId).toBe('peer-b');
            expect(p.session.activeRun()?.generation).toBe(0);
        }
        expect(gap(a, b)).toBeLessThan(2);
    });

    it('refuses a run on a fingerprint or rules mismatch, and tells the coordinator', async () => {
        const host = player('peer-a');
        await enter(host);
        const other = player('peer-b');
        const result = await enter(other, { ...IDENTITY, gameplayFingerprint: 'e'.repeat(64) });
        expect(result).toEqual({ kind: 'refused', reason: 'fingerprint' });
        expect(other.session.songPositionMs()).toBeNull();
        expect(other.client.sent.some(s => s.message.kind === 'reject' && s.target === 'peer-a')).toBe(true);
        expect(other.client.sent.some(s => s.message.kind === 'clock-request')).toBe(false);

        const third = player('peer-c');
        expect(await enter(third, { ...IDENTITY, rulesVersion: 2 })).toEqual({ kind: 'refused', reason: 'rules' });
    });

    it('re-entering a run already paid for is "settled", not a second entry', async () => {
        const host = player('peer-a');
        await enter(host);
        const runId = host.session.activeRun()!.runId;
        const b = player('peer-b');
        expect(await enter(b, IDENTITY, new Set([runId]))).toEqual({ kind: 'settled', runId });
        expect(b.session.songPositionMs()).toBeNull();
    });

    describe('what arrives is held to its sender, run and sequence', () => {
        async function pair(): Promise<{ a: Player; b: Player; runId: string }> {
            const a = player('peer-a');
            await enter(a);
            const b = player('peer-b');
            await enter(b);
            return { a, b, runId: a.session.activeRun()!.runId };
        }

        function state(runId: string, coordinatorId: string, stateSeq: number, songPositionMs: number): RhythmMessage {
            return {
                version: RHYTHM_VERSION,
                kind: 'state',
                run: { runId, ...IDENTITY },
                authority: { coordinatorId, generation: 0, stateSeq },
                phase: songPositionMs < 0 ? 'count-in' : 'playing',
                coordinatorTimeMs: time.now,
                songPositionMs,
            };
        }

        it('drops a stale or duplicated state, and a forged one', async () => {
            const { b, runId } = await pair();
            const before = b.session.songPositionMs()!;
            // An old state, replayed late, ten seconds off.
            room.inject('peer-a', 'peer-b', state(runId, 'peer-a', 1, before + 10_000));
            // A third party claiming to be the coordinator.
            room.inject('peer-c', 'peer-b', state(runId, 'peer-a', 9_999, before + 20_000));
            await time.advance(1);
            expect(Math.abs(b.session.songPositionMs()! - before - 1)).toBeLessThan(2);
        });

        it('applies scoreboard rows in sequence only, binds them to the sender, keeps terminal rows final', async () => {
            const { b, runId } = await pair();
            const row = (seq: number, status: 'playing' | 'finished', score: number) => ({
                version: RHYTHM_VERSION,
                kind: 'participant',
                runId,
                seq,
                joinPositionMs: 0,
                status,
                score,
                combo: 0,
                maxCombo: 0,
                judged: 0,
                accountable: 10,
            });
            room.inject('peer-c', 'peer-b', row(5, 'playing', 100));
            room.inject('peer-c', 'peer-b', row(3, 'playing', 999), 1);
            room.inject('peer-c', 'peer-b', row(5, 'playing', 888), 2);
            await time.advance(5);
            const c = () => b.session.participants().find(r => r.peerId === 'peer-c');
            expect(c()?.score).toBe(100);
            expect(c()?.name).toBe(null);

            room.inject('peer-c', 'peer-b', row(6, 'finished', 200));
            room.inject('peer-c', 'peer-b', row(7, 'playing', 300), 1);
            await time.advance(5);
            expect(c()?.status).toBe('finished');
            expect(c()?.score).toBe(200);
            // Someone else's run never reaches our board.
            room.inject('peer-c', 'peer-b', { ...row(8, 'playing', 1), runId: 'other' });
            await time.advance(5);
            expect(c()?.score).toBe(200);
        });

        it('names a peer by its party presence, never by anything in the payload', async () => {
            const { b } = await pair();
            await time.advance(CFG.scoreIntervalMs);
            const a = b.session.participants().find(r => r.peerId === 'peer-a');
            expect(a?.name).toBe('Name peer-a');
            expect(b.session.participants().find(r => r.self)?.peerId).toBe('peer-b');
        });
    });

    it('a departed coordinator is replaced without restarting anyone: same run, next generation', async () => {
        const a = player('peer-a', 0);
        const b = player('peer-b', 2_000);
        const c = player('peer-c', -7_000);
        for (const p of [a, b, c]) void p.session.enter(IDENTITY);
        await time.advance(4_000);
        await time.advance(10_000);
        const runId = a.session.activeRun()!.runId;
        const before = b.session.songPositionMs()!;

        room.disconnect('peer-a');
        await time.advance(3_000);

        for (const p of [b, c]) {
            expect(p.session.activeRun()?.runId).toBe(runId);
            expect(p.session.activeRun()?.coordinatorId).toBe('peer-b');
            expect(p.session.activeRun()?.generation).toBe(1);
        }
        expect(b.session.activeRun()?.role).toBe('coordinator');
        // The song simply carried on.
        expect(Math.abs(b.session.songPositionMs()! - (before + 3_000))).toBeLessThan(2);
        expect(gap(b, c)).toBeLessThan(2);
    });

    it('a coordinator that walks out hands over by its leave, not only by disconnecting', async () => {
        const a = player('peer-a');
        const b = player('peer-b');
        void a.session.enter(IDENTITY);
        void b.session.enter(IDENTITY);
        await time.advance(8_000);
        const before = b.session.songPositionMs()!;

        a.session.leaveRun();
        await time.advance(500);
        expect(b.session.activeRun()?.role).toBe('coordinator');
        expect(b.session.activeRun()?.generation).toBe(1);
        expect(Math.abs(b.session.songPositionMs()! - before - 500)).toBeLessThan(2);
        // The one who left still sees the run — it is just not in it.
        expect(a.session.activeRun()?.role).toBe('left');
    });

    it('when the party closes, the run finishes alone on its own clock', async () => {
        const a = player('peer-a');
        const b = player('peer-b', 500);
        void a.session.enter(IDENTITY);
        void b.session.enter(IDENTITY);
        await time.advance(8_000);
        await time.advance(CFG.scoreIntervalMs);
        expect(b.session.participants().length).toBe(2);
        const before = b.session.songPositionMs()!;

        room.disconnect('peer-b');
        await time.advance(1_000);
        expect(b.session.activeRun()?.role).toBe('alone');
        // The room's rows go with the room; our own run (and row) carries on.
        expect(b.session.participants().map(r => r.peerId)).toEqual(['peer-b']);
        expect(Math.abs(b.session.songPositionMs()! - before - 1_000)).toBeLessThan(2);
        // …and nothing more goes out.
        const sent = b.client.sent.length;
        await time.advance(5_000);
        expect(b.client.sent.length).toBe(sent);
    });

    it('ends the run after the song, and a late end or state cannot revive it', async () => {
        const a = player('peer-a');
        const b = player('peer-b');
        void a.session.enter(IDENTITY);
        void b.session.enter(IDENTITY);
        await time.advance(2_000);
        const run = a.session.activeRun()!;
        await time.advance(CFG.countInMs + IDENTITY.durationMs + CFG.runEndGraceMs + CFG.stateIntervalMs);

        expect(a.session.activeRun()?.ended).toBe(true);
        expect(b.session.activeRun()?.ended).toBe(true);
        expect(a.client.sent.some(s => s.message.kind === 'end' && s.message.reason === 'completed')).toBe(true);

        // A state from before the end, delivered after it.
        room.inject('peer-a', 'peer-b', {
            version: RHYTHM_VERSION,
            kind: 'state',
            run: { runId: run.runId, ...IDENTITY },
            authority: { coordinatorId: 'peer-a', generation: 0, stateSeq: 9_999 },
            phase: 'playing',
            coordinatorTimeMs: time.now,
            songPositionMs: 1_000,
        });
        await time.advance(1);
        b.session.leaveRun();
        const next = await enter(b);
        expect(next.kind === 'joined' && next.run.runId).not.toBe(run.runId);
    });

    it('when everyone leaves, the run leaves discovery too', async () => {
        const a = player('peer-a');
        const b = player('peer-b');
        void a.session.enter(IDENTITY);
        void b.session.enter(IDENTITY);
        await time.advance(5_000);
        const runId = a.session.activeRun()!.runId;
        const watcher = player('peer-w');
        await time.advance(100);

        b.session.leaveRun();
        await time.advance(100);
        a.session.leaveRun();
        await time.advance(100);
        expect(a.client.sent.some(s => s.message.kind === 'end' && s.message.reason === 'cancelled')).toBe(true);

        const result = await enter(watcher);
        expect(result.kind === 'joined' && result.run.runId).not.toBe(runId);
        expect(result.kind === 'joined' && result.role).toBe('coordinator');
    });

    it('leaving the room mid-entry cancels the entry and every timer it started', async () => {
        const a = player('peer-a');
        await enter(a);
        const b = player('peer-b');
        let result: RhythmEnterResult | null = null;
        void b.session.enter(IDENTITY).then(r => (result = r));
        await time.advance(150);

        b.session.closeDiscovery();
        await time.advance(1);
        expect(result).toEqual({ kind: 'cancelled' });
        expect(b.session.activeRun()).toBeNull();
        const sent = b.client.sent.length;
        await time.advance(10_000);
        expect(b.client.sent.length).toBe(sent);
        expect(b.session.songPositionMs()).toBeNull();
    });
});
