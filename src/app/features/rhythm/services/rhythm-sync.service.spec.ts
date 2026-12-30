import type { EnvironmentInjector } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../shared/config/balance.config';
import { RHYTHM, RHYTHM_LANES } from '../config/rhythm.config';
import type { RhythmMachine } from '../lib/rhythm-machine';
import { RHYTHM_VERSION } from '../../multiplayer/lib/rhythm-protocol';
import {
    FakeRhythmRoom,
    FakeSyncedMusic,
    FakeTime,
    clientInjector,
    flushMacrotask,
    type RoomClient,
} from '../../../../testing/rhythm-room.harness';
import { hearVisits, type HeardVisit } from '../../../../testing/heard-visits';
import { MusicService } from '../../../core/services/music/music.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RhythmSessionService } from './rhythm-session.service';
import { RhythmService } from './rhythm.service';

/**
 * `RhythmService` on the shared timeline (doc 26 §10.6): several players, one
 * fake clock, fake audio that can be slow, refused or stalled.
 *
 * What only this layer can get wrong, and so what is asserted: WHEN the join
 * position is read (after the load, never on arrival), that notes are
 * `skipped` only on that initial join, that a recovery keeps the tally, and
 * that every payout is our own machine's, exactly once per run.
 */
const CFG = BALANCE.stadiumSync;
const MISS = RHYTHM.windows.miss;

/** A note every 500ms from 1s to 59s, cycling the lanes — 117 notes. */
const CHART = {
    version: 1,
    id: 'sync-chart',
    track: 'custom/sync-chart',
    title: 'Sync Chart',
    durationSec: 60,
    notes: Array.from({ length: 117 }, (_, i) => ({ t: 1 + i * 0.5, lane: RHYTHM_LANES[i % 4] })),
};
const NOTE_MS = CHART.notes.map(n => Math.round(n.t * 1000));
const skippedAt = (positionMs: number) => NOTE_MS.filter(t => t + MISS < positionMs).length;

interface Seams {
    machine: RhythmMachine | null;
    tick(): void;
}

interface Dancer {
    client: RoomClient;
    music: FakeSyncedMusic;
    earnMoney: ReturnType<typeof vi.fn>;
    rhythm: RhythmService;
    heard: HeardVisit[];
    session: RhythmSessionService;
    seams: Seams;
    /** Press every note as it reaches the receptor. */
    autoplay: boolean;
}

describe('RhythmService: the shared run', () => {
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

    function dancer(id: string, opts: { offsetMs?: number; ambience?: boolean } = {}): Dancer {
        const client = room.join(id, opts.offsetMs ?? 0);
        const music = new FakeSyncedMusic(time, opts.ambience === false ? null : CHART.track);
        const earnMoney = vi.fn(async () => undefined);
        const hears = hearVisits();
        const injector = clientInjector(client, [
            RhythmService,
            { provide: MusicService, useValue: music },
            { provide: SaveService, useValue: { earnMoney } },
            hears.provider,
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
            heard: hears.heard,
            session: injector.get(RhythmSessionService),
            seams: rhythm as unknown as Seams,
            autoplay: true,
        };
        dancers.push(d);
        return d;
    }

    function frame(): void {
        for (const d of dancers) {
            if (!d.rhythm.running()) continue;
            d.seams.tick();
            if (!d.autoplay) continue;
            for (const note of d.rhythm.notes()) {
                if (note.progress >= 0.995) d.rhythm.press(note.lane);
            }
        }
    }

    async function advance(ms: number): Promise<void> {
        await time.advance(ms, { frameMs: 16, onFrame: frame });
    }

    /** Press dance: the chart fetch and its WebCrypto fingerprint leave the microtask queue. */
    async function press(...who: Dancer[]): Promise<void> {
        for (const d of who) void d.rhythm.start(CHART.id);
        for (let i = 0; i < 200 && who.some(d => d.rhythm.syncStatus().kind === 'off' || d.session.status() === 'idle'); i++) {
            await flushMacrotask();
        }
    }

    it('a song danced to its end is a round of the visit, and one walked out of leaves it, for the player numbers', async () => {
        const [a, b] = [dancer('peer-a'), dancer('peer-b')];
        await press(a, b);
        await advance(1_500 + CFG.countInMs + 5_000);
        // As the club's shutdown does it.
        void b.rhythm.abandon();
        b.rhythm.closeDiscovery();
        expect(b.heard).toEqual([{ game: 'rhythm', end: 'left', rounds: 0, players: 2 }]);
        await advance(60_000);
        expect(a.rhythm.phase()).toBe('results');
        a.rhythm.close();
        expect(a.heard).toEqual([]);
        a.rhythm.closeDiscovery();
        expect(a.heard).toEqual([{ game: 'rhythm', end: 'done', rounds: 1, players: 2 }]);
    });

    it('a common start: one run, both on the same timeline, each paid once from their own machine', async () => {
        const a = dancer('peer-a');
        const b = dancer('peer-b', { offsetMs: 4_321 });
        await press(a, b);
        await advance(1_500);
        expect(a.rhythm.activeRun()?.runId).toBe(b.rhythm.activeRun()?.runId);
        expect(a.rhythm.phase()).toBe('leadIn');
        expect(b.rhythm.phase()).toBe('leadIn');
        expect(a.rhythm.holdsMusic()).toBe(true);

        await advance(CFG.countInMs);
        expect(a.rhythm.phase()).toBe('playing');
        expect(b.rhythm.phase()).toBe('playing');
        // Both songs started from the top, on the shared zero.
        expect(a.music.seeks[0]!).toBeLessThan(40);
        expect(b.music.seeks[0]!).toBeLessThan(40);
        expect(Math.abs(a.music.audioMs() - b.music.audioMs())).toBeLessThan(40);

        // A forged scoreboard row claiming a fortune: cosmetic, and only that.
        room.inject('peer-x', 'peer-b', {
            version: RHYTHM_VERSION,
            kind: 'participant',
            runId: b.rhythm.activeRun()!.runId,
            seq: 1,
            joinPositionMs: 0,
            status: 'finished',
            score: 999_999_999,
            combo: 0,
            maxCombo: 0,
            judged: 0,
            accountable: 0,
        });

        await advance(62_000);
        for (const d of [a, b]) {
            expect(d.rhythm.phase()).toBe('results');
            const result = d.rhythm.result()!;
            expect(result.tally.skipped).toBe(0);
            expect(result.tally.miss).toBe(0);
            expect(d.earnMoney).toHaveBeenCalledTimes(1);
            expect(d.earnMoney).toHaveBeenCalledWith(result.money);
        }
        expect(b.rhythm.participants().find(r => r.peerId === 'peer-x')?.score).toBe(999_999_999);
        expect(b.rhythm.result()!.money).toBeLessThanOrEqual(RHYTHM.payout.max);
        // Each other's rows, from the wire, ended as finished.
        expect(a.rhythm.participants().find(r => r.peerId === 'peer-b')?.status).toBe('finished');
    });

    it('a 30-second late join reads its position AFTER a slow load, and skips only what came before that', async () => {
        const host = dancer('peer-a');
        await press(host);
        await advance(CFG.countInMs + 30_000);

        const late = dancer('peer-z', { offsetMs: -60_000 });
        late.music.prepareDelayMs = 2_000;
        late.music.metadataDelayMs = 300;
        await press(late);
        await advance(CFG.discoveryMs + 1_000);
        // Still loading: the arrival-time position must not have been used.
        expect(late.rhythm.phase()).toBe('loading');
        expect(late.seams.machine).toBeNull();
        await advance(2_500);

        expect(late.rhythm.phase()).toBe('playing');
        const join = late.rhythm.activeRun()!.joinPositionMs!;
        const sharedNow = host.session.songPositionMs()!;
        expect(join).toBeGreaterThan(32_000);
        expect(Math.abs(late.music.audioMs() - sharedNow)).toBeLessThan(40);
        const snapshot = late.rhythm.snapshot()!;
        expect(snapshot.tally.skipped).toBe(skippedAt(join));
        expect(snapshot.tally.miss).toBe(0);

        await advance(30_000);
        const result = late.rhythm.result()!;
        expect(result.tally.skipped).toBe(skippedAt(join));
        expect(result.tally.miss).toBe(0);
        expect(late.earnMoney).toHaveBeenCalledTimes(1);
    });

    it('refuses entry once no playable notes remain', async () => {
        const host = dancer('peer-a');
        await press(host);
        await advance(CFG.countInMs + NOTE_MS.at(-1)! + MISS + 200);

        const late = dancer('peer-z');
        await press(late);
        await advance(2_000);
        expect(late.rhythm.phase()).toBe('error');
        expect(late.rhythm.syncStatus()).toEqual({ kind: 'refused', reason: 'too-late' });
        expect(late.rhythm.message()).toBe('story.rhythm.ui.syncTooLate');
        expect(late.seams.machine).toBeNull();
        expect(late.earnMoney).not.toHaveBeenCalled();
    });

    it('a brief stall pauses judging, then seeks to the shared position and retires the gap once, as misses', async () => {
        const d = dancer('peer-a');
        await press(d);
        await advance(CFG.countInMs + 10_000);
        const machine = d.seams.machine;
        const before = d.rhythm.snapshot()!;
        expect(before.tally.miss).toBe(0);

        const stalledAt = d.music.audioMs();
        d.music.stall();
        await advance(1_500);
        expect(d.rhythm.syncStatus().kind).toBe('stalled');
        // Nothing judged while the audio stood still, presses included.
        d.rhythm.press('left');
        expect(d.rhythm.snapshot()!.tally).toEqual(before.tally);

        d.music.resume();
        await advance(500);
        expect(d.rhythm.syncStatus().kind).toBe('synced');
        const shared = d.session.songPositionMs()!;
        expect(Math.abs(d.music.audioMs() - shared)).toBeLessThan(40);
        // The same machine: no rebuild, nothing newly skipped.
        expect(d.seams.machine).toBe(machine);
        const after = d.rhythm.snapshot()!;
        expect(after.tally.skipped).toBe(0);
        expect(after.tally.perfect).toBeGreaterThanOrEqual(before.tally.perfect);
        // Exactly the notes that went by in the gap — the stall plus the seek.
        const seekTo = d.music.seeks.at(-1)!;
        const elapsed = NOTE_MS.filter(t => t > stalledAt && t + MISS < seekTo).length;
        expect(elapsed).toBeGreaterThan(0);
        expect(after.tally.miss).toBe(elapsed);

        await advance(60_000);
        expect(d.earnMoney).toHaveBeenCalledTimes(1);
    });

    it('music the page paused in the background comes back at the shared position, on the same machine', async () => {
        const d = dancer('peer-a');
        await press(d);
        await advance(CFG.countInMs + 10_000);
        const machine = d.seams.machine;
        const seeks = d.music.seeks.length;

        d.music.pausedByPage();
        await advance(200);

        expect(d.music.syncedHealth()).toBe('playing');
        expect(d.music.seeks.length).toBe(seeks + 1);
        expect(Math.abs(d.music.audioMs() - d.session.songPositionMs()!)).toBeLessThan(40);
        expect(d.rhythm.syncStatus().kind).toBe('synced');
        expect(d.seams.machine).toBe(machine);
    });

    it('a prolonged stall settles once, locally, and leaves the run', async () => {
        const a = dancer('peer-a');
        const b = dancer('peer-b');
        await press(a, b);
        await advance(CFG.countInMs + 8_000);

        b.music.stall();
        await advance(CFG.stallGiveUpMs + 1_000);
        expect(b.rhythm.phase()).toBe('results');
        expect(b.rhythm.syncStatus().kind).toBe('failed');
        expect(b.earnMoney).toHaveBeenCalledTimes(1);
        expect(b.rhythm.activeRun()?.role).toBe('left');
        // The room saw a failure, and the other dancer kept playing.
        expect(a.rhythm.participants().find(r => r.peerId === 'peer-b')?.status).toBe('failed');
        expect(a.rhythm.phase()).toBe('playing');
    });

    it('a refused start waits for a gesture, and the retry seeks to where the song is NOW', async () => {
        const host = dancer('peer-a');
        await press(host);
        await advance(CFG.countInMs + 20_000);

        const late = dancer('peer-z', { ambience: false });
        late.music.refuseNextPlay = 'blocked';
        await press(late);
        await advance(1_500);
        expect(late.rhythm.syncStatus().kind).toBe('blocked');
        expect(late.rhythm.phase()).toBe('loading');
        await advance(3_000);
        expect(late.rhythm.phase()).toBe('loading');

        // The gesture: a lane press (the overlay's button calls the same).
        late.rhythm.press('down');
        await advance(100);
        expect(late.rhythm.phase()).toBe('playing');
        const shared = host.session.songPositionMs()!;
        expect(Math.abs(late.music.audioMs() - shared)).toBeLessThan(40);
        // The join completed at the retry, so the wait is skipped, not missed.
        const join = late.rhythm.activeRun()!.joinPositionMs!;
        expect(join).toBeGreaterThan(24_000);
        expect(late.rhythm.snapshot()!.tally.skipped).toBe(skippedAt(join));
        expect(late.rhythm.snapshot()!.tally.miss).toBe(0);
    });

    it('quitting and coming back to the same run shows its results — no second payout, no restart for anyone', async () => {
        const a = dancer('peer-a');
        const b = dancer('peer-b');
        await press(a, b);
        await advance(CFG.countInMs + 10_000);

        await b.rhythm.quit();
        expect(b.earnMoney).toHaveBeenCalledTimes(1);
        const paid = b.rhythm.result()!;
        b.rhythm.close();

        const aSeeks = a.music.seeks.length;
        await press(b);
        await advance(CFG.discoveryMs + 500);
        expect(b.rhythm.phase()).toBe('results');
        expect(b.rhythm.result()).toEqual(paid);
        expect(b.rhythm.syncStatus()).toEqual({ kind: 'settled', runId: a.rhythm.activeRun()!.runId });
        // Play Again, from the results panel: still the same answer.
        await press(b);
        await advance(CFG.discoveryMs + 500);
        expect(b.rhythm.phase()).toBe('results');
        expect(b.earnMoney).toHaveBeenCalledTimes(1);
        expect(a.music.seeks.length).toBe(aSeeks);
        expect(a.rhythm.phase()).toBe('playing');
    });

    it('when the coordinator leaves mid-song, the song plays on — no machine reset, no seek', async () => {
        const a = dancer('peer-a');
        const b = dancer('peer-b', { offsetMs: 1_234 });
        await press(a, b);
        await advance(CFG.countInMs + 15_000);
        const machine = b.seams.machine;
        const seeks = b.music.seeks.length;

        room.disconnect('peer-a');
        await advance(3_000);
        expect(b.rhythm.activeRun()?.role).toBe('coordinator');
        expect(b.rhythm.activeRun()?.generation).toBe(1);
        expect(b.seams.machine).toBe(machine);
        expect(b.music.seeks.length).toBe(seeks);
        expect(b.rhythm.syncStatus().kind).toBe('synced');
        expect(b.rhythm.snapshot()!.tally.miss).toBe(0);
    });

    it('a party that closes mid-song leaves the run to finish on its own clock', async () => {
        const a = dancer('peer-a');
        const b = dancer('peer-b');
        await press(a, b);
        await advance(CFG.countInMs + 15_000);

        room.disconnect('peer-b');
        await advance(50_000);
        expect(b.rhythm.phase()).toBe('results');
        expect(b.rhythm.result()!.tally.miss).toBe(0);
        expect(b.earnMoney).toHaveBeenCalledTimes(1);
    });

    it('leaving the club mid-load cancels everything: no overlay comes back, no music is touched', async () => {
        const host = dancer('peer-a');
        await press(host);
        await advance(CFG.countInMs + 5_000);

        const late = dancer('peer-z');
        late.music.prepareDelayMs = 2_000;
        await press(late);
        await advance(CFG.discoveryMs + 300);
        expect(late.rhythm.phase()).toBe('loading');

        // ClubScene.onShutdown.
        void late.rhythm.abandon();
        late.rhythm.closeDiscovery();
        const sent = late.client.sent.length;
        await advance(10_000);
        expect(late.rhythm.phase()).toBe('idle');
        expect(late.rhythm.active()).toBe(false);
        expect(late.music.seeks).toEqual([]);
        expect(late.music.play).not.toHaveBeenCalled();
        expect(late.client.sent.length).toBe(sent);
        expect(late.earnMoney).not.toHaveBeenCalled();
    });

    it('outside a party the run is the ordinary solo one', async () => {
        const d = dancer('peer-a');
        room.disconnect('peer-a');
        void d.rhythm.start(CHART.id);
        await flushMacrotask();
        expect(d.rhythm.phase()).toBe('leadIn');
        expect(d.rhythm.syncStatus()).toEqual({ kind: 'off' });
        expect(d.rhythm.holdsMusic()).toBe(false);
    });
});
