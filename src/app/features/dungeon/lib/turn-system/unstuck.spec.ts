import { describe, expect, it, vi, type Mock } from 'vitest';
import type { FloorRoundDiagnostics } from '../../../multiplayer/lib/connection-diagnostics';
import type { EntityAction } from './entity-types';
import type { EngineRoundDiagnostics } from '../../../../shared/types/engine-round-diagnostics';
import { runUnstuck, type UnstuckTargets } from './unstuck';

/**
 * Unstuck's three steps (co-op ticket 2026-10-06), each against the state
 * that should stop it there — and, above all, the states where it must NOT
 * resync, because a resync can throw away a round's hit on us.
 *
 * coop-buffered-action.spec.ts runs the same steps against a real FloorSync
 * and turn engine; this pins the decision table on its own.
 */

function engineState(over: Partial<EngineRoundDiagnostics> = {}): EngineRoundDiagnostics {
    return { state: 'running', lastProcessedRound: 4, activeRound: null, pendingRounds: [], roundGap: null, ...over };
}

function floorState(
    over: Partial<Omit<FloorRoundDiagnostics, 'turn'>> = {},
    turn: Partial<FloorRoundDiagnostics['turn']> = {},
): FloorRoundDiagnostics {
    return {
        floor: 2, hostId: 'host', hosting: false, seq: 30, round: 4, engine: null,
        desync: null, lastDesync: null, lastUnstuck: null, resyncing: false, recovering: false, handover: false,
        ...over,
        turn: {
            open: false, engaged: true, spent: 1, allowance: 1, pendingSpends: 0, catchingUp: false,
            pendingEffects: 0, pendingWork: 0, waitingOn: [], ...turn,
        },
    };
}

interface Rig {
    targets: UnstuckTargets;
    buffered: EntityAction | null;
    prompt: boolean;
    locks: { walker: boolean; turnLock: boolean };
    /** What the prompt does after each settle (step 1 → index 0, step 2 → index 1). */
    opensAfter: boolean[];
    floor: FloorRoundDiagnostics;
    engine: EngineRoundDiagnostics;
    resync: Mock<() => Promise<boolean>>;
    reopen: Mock<() => void>;
    nudge: Mock<() => void>;
}

function rig(coop: boolean): Rig {
    const r = {
        buffered: null as EntityAction | null,
        prompt: false,
        locks: { walker: false, turnLock: false },
        opensAfter: [] as boolean[],
        floor: floorState(),
        engine: engineState(),
        resync: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
        reopen: vi.fn<() => void>(),
        nudge: vi.fn<() => void>(),
    } as Rig;
    let settles = 0;
    r.targets = {
        leader: {
            dropBufferedAction: () => {
                const was = r.buffered;
                r.buffered = null;
                return was;
            },
            releaseInputLocks: () => r.locks,
            get promptOpen() {
                return r.prompt;
            },
            buffered: () => r.buffered,
        },
        engine: { roundDiagnostics: () => r.engine, nudgeTurnGate: r.nudge, isHalted: () => false },
        floor: coop
            ? {
                  selfId: 'me',
                  roundDiagnostics: () => r.floor,
                  reopenTurnGate: r.reopen,
                  resync: r.resync,
                  names: ids => ids.map(id => id.toUpperCase()).join(', '),
              }
            : null,
        settle: () => {
            if (r.opensAfter[settles++]) r.prompt = true;
            return Promise.resolve();
        },
    };
    return r;
}

describe('runUnstuck', () => {
    it('step 1: a freed lock at an open prompt stops there — no gate, no resync', async () => {
        const r = rig(true);
        r.prompt = true;
        r.locks = { walker: true, turnLock: false };
        const report = await runUnstuck(r.targets);
        expect(report.outcome).toBe('released');
        expect(report.line).toEqual({ key: 'dungeon.log.unstuck.released' });
        expect(r.reopen).not.toHaveBeenCalled();
        expect(r.resync).not.toHaveBeenCalled();
    });

    it('step 1 clears the buffered action and says so in the same one line', async () => {
        const r = rig(false);
        r.buffered = { type: 'attack', moveName: 'Tackle' };
        r.opensAfter = [true];
        const report = await runUnstuck(r.targets);
        expect(r.buffered).toBeNull();
        expect(report.outcome).toBe('nothing');
        expect(report.line).toEqual({
            key: 'dungeon.log.unstuck.with-cleared',
            params: {
                line: { key: 'dungeon.log.unstuck.nothing' },
                action: { key: 'dungeon.hud.buffer.kind.move', params: { move: 'Tackle' } },
            },
        });
        // The report keeps what it FOUND — the buffer before it was cleared.
        expect(report.detail).toContain('buf=attack:Tackle');
        expect(report.detail).toContain('(cleared buffer)');
    });

    it('solo stops after step 1: a turn still playing out is "idle", never an error', async () => {
        const r = rig(false);
        const report = await runUnstuck(r.targets);
        expect(report.outcome).toBe('idle');
        expect(report.detail).not.toContain('round=');
    });

    it('step 2: the gate re-read from the host opens the prompt — reported with the round, no resync', async () => {
        const r = rig(true);
        r.opensAfter = [false, true];
        const report = await runUnstuck(r.targets);
        expect(r.reopen).toHaveBeenCalledOnce();
        expect(r.nudge).toHaveBeenCalledOnce();
        expect(report.outcome).toBe('gate');
        expect(report.line).toEqual({ key: 'dungeon.log.unstuck.gate', params: { round: 5 } });
        expect(r.resync).not.toHaveBeenCalled();
    });

    it.each<[string, () => Partial<FloorRoundDiagnostics['turn']> | null, Partial<EngineRoundDiagnostics>]>([
        ['a world tick playing', () => ({}), { activeRound: 5 }],
        ['a world tick queued', () => ({}), { pendingRounds: [5] }],
        ['the engine behind the floor', () => ({}), { lastProcessedRound: 3 }],
        ['events queued behind a scene effect', () => ({ pendingEffects: 1, pendingWork: 2 }), {}],
        ['our action on the wire', () => ({ pendingSpends: 1 }), {}],
        ['the floor catching up', () => ({ catchingUp: true }), {}],
    ])('step 3 refuses to resync with %s: that work can carry a hit on us', async (_, turn, engine) => {
        const r = rig(true);
        r.floor = floorState({}, turn() ?? {});
        r.engine = engineState(engine);
        const report = await runUnstuck(r.targets);
        expect(report.outcome).toBe('playing-out');
        expect(report.line).toEqual({ key: 'dungeon.log.unstuck.playing-out', params: { round: 5 } });
        expect(r.resync).not.toHaveBeenCalled();
    });

    it('step 3 does not resync a round that is simply waiting on teammates — it names them', async () => {
        const r = rig(true);
        r.floor = floorState({}, { waitingOn: ['bo', 'me', 'cy'] });
        const report = await runUnstuck(r.targets);
        expect(report.outcome).toBe('waiting');
        expect(report.line).toEqual({ key: 'dungeon.log.unstuck.waiting', params: { names: 'BO, CY' } });
        expect(r.resync).not.toHaveBeenCalled();
    });

    it('step 3 does not resync an open gate the engine is not prompting at: this screen holds it', async () => {
        const r = rig(true);
        r.floor = floorState({}, { open: true });
        const report = await runUnstuck(r.targets);
        expect(report.outcome).toBe('busy-here');
        expect(r.resync).not.toHaveBeenCalled();
    });

    it('step 3 resyncs a DESYNCED floor (the heal the game runs itself) and says how it went', async () => {
        const r = rig(true);
        r.floor = floorState({ desync: 'World round gap' }, { pendingWork: 3 });
        expect((await runUnstuck(r.targets)).outcome).toBe('resynced');
        expect(r.resync).toHaveBeenCalledOnce();

        const failed = rig(true);
        failed.engine = engineState({ roundGap: 'expected 5, received 6' });
        failed.resync.mockResolvedValue(false);
        const report = await runUnstuck(failed.targets);
        expect(report.outcome).toBe('resync-failed');
        expect(report.line).toEqual({ key: 'dungeon.log.unstuck.resync-failed' });
    });

    it('step 3 resyncs a DEADLOCK: our gate closed, the round waiting on nobody, nothing in flight', async () => {
        const r = rig(true);
        r.floor = floorState({}, { waitingOn: [] });
        const report = await runUnstuck(r.targets);
        expect(report.outcome).toBe('resynced');
        expect(r.resync).toHaveBeenCalledOnce();
        expect(report.detail).toContain('round=4 gate=closed spent=1/1');
        expect(report.detail).toContain('engine=running last=4 active=- queued=0');
        expect(report.detail).toMatch(/-> resynced$/);
    });

    it('the report never carries a peer id', async () => {
        const r = rig(true);
        r.floor = floorState({ hostId: 'SECRET-HOST-ID' }, { waitingOn: ['SECRET-PEER-ID'] });
        const report = await runUnstuck(r.targets);
        expect(report.detail).not.toContain('SECRET');
        expect(report.detail).toContain('waiting=1');
    });
});
