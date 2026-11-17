import type { FloorRoundDiagnostics } from '../../../multiplayer/lib/connection-diagnostics';
import { bufferedActionLabel, bufferedActionTag } from './buffered-action';
import type { EntityAction } from './entity-types';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import type { EngineRoundDiagnostics } from '../../../../shared/types/engine-round-diagnostics';

/**
 * Unstuck (owner, 2026-10-06, after the co-op softlock of ticket #1568):
 * "maybe a reset/unstuck button in the tab menu". It tries, in order, and
 * stops at the first that gives the player control back:
 *
 *  1. clear the buffered action and every input lock that is not the turn
 *     engine's to hold (solo and co-op alike);
 *  2. re-read the local turn gate from the host's floor at its current
 *     round (co-op);
 *  3. run the resync — the cold-join heal #1568 wired to desyncs (co-op),
 *     but ONLY where the game would run that heal itself (below).
 *
 * What it can never do, and why:
 *
 *  - Spend a turn or move the character. Nothing here resolves a prompt,
 *    submits an action or touches a position. Dropping the buffered action
 *    is a cancel, not a use.
 *  - Skip an enemy turn. Steps 1 and 2 never touch a round ledger: the world
 *    ticks still run once per round, in order (`requestExternalTick`). Step
 *    2 only retires actions the host has ALREADY ordered, so it cannot open
 *    the gate to an action the host's allowance does not grant.
 *  - Dodge damage. A resync throws away work the old event stream had queued
 *    (`FloorSyncService.resync`), and that work can carry an enemy's hit on
 *    us. So step 3 refuses whenever anything of a round is still in flight
 *    — a world tick playing or queued, events queued behind a scene effect,
 *    our own action on the wire, the engine's ledger behind the floor's
 *    round, a resync or recovery already running — and says "still playing
 *    out" instead. It resyncs only a floor that is already DESYNCED (the
 *    heal the scene runs on its own; Unstuck merely retries it), or one
 *    DEADLOCKED with nothing in flight: our gate closed while the round
 *    waits on nobody, so no round can complete and no enemy turn is
 *    pending to be skipped. Our own HP is never taken from a snapshot.
 *  - Be spammed. The service in front of it has a cooldown
 *    (`BALANCE.unstuckCooldownMs`).
 */

/** What Unstuck ended on — one per log line. */
export type UnstuckOutcome =
    | 'released'
    | 'nothing'
    | 'idle'
    | 'gate'
    | 'waiting'
    | 'playing-out'
    | 'busy-here'
    | 'resynced'
    | 'resync-failed';

export interface UnstuckLeader {
    dropBufferedAction(): EntityAction | null;
    releaseInputLocks(): { walker: boolean; turnLock: boolean };
    readonly promptOpen: boolean;
    /** The action buffered right now, for the report (`DungeonActionService.buffered`). */
    buffered(): EntityAction | null;
}

export interface UnstuckEngine {
    roundDiagnostics(): EngineRoundDiagnostics;
    nudgeTurnGate(): void;
    isHalted(): boolean;
}

export interface UnstuckFloor {
    readonly selfId: string;
    roundDiagnostics(): FloorRoundDiagnostics | null;
    reopenTurnGate(): void;
    resync(): Promise<boolean>;
    /** Teammates' display names for the "waiting on" line. */
    names(peerIds: readonly string[]): string;
}

export interface UnstuckTargets {
    leader: UnstuckLeader;
    /** Null when no turn engine is running (between floors). */
    engine: UnstuckEngine | null;
    /** The co-op floor; null in solo play. */
    floor: UnstuckFloor | null;
    /** Let the turn loop run, so a released prompt has opened by the next read. */
    settle(): Promise<void>;
}

export interface UnstuckReport {
    outcome: UnstuckOutcome;
    /** The one line the player reads. */
    line: LogLine;
    /** What it found and did, id-free, for the event log and the co-op report. */
    detail: string;
}

/** The state Unstuck found, before it changed anything: rounds, gate, buffer, engine. */
export function describeUnstuckState(targets: UnstuckTargets): string {
    const engine = targets.engine?.roundDiagnostics();
    const floor = targets.floor?.roundDiagnostics() ?? null;
    const parts = [
        `buf=${bufferedActionTag(targets.leader.buffered())}`,
        `prompt=${targets.leader.promptOpen ? 'open' : 'closed'}`,
        engine
            ? `engine=${engine.state} last=${engine.lastProcessedRound} active=${engine.activeRound ?? '-'}` +
              ` queued=${engine.pendingRounds.length}${engine.roundGap ? ' gap' : ''}`
            : 'engine=none',
    ];
    if (floor) {
        parts.push(
            `round=${floor.round} gate=${floor.turn.open ? 'open' : 'closed'}` +
                ` spent=${floor.turn.spent}/${floor.turn.allowance} wire=${floor.turn.pendingSpends}` +
                ` fx=${floor.turn.pendingEffects} work=${floor.turn.pendingWork} waiting=${floor.turn.waitingOn.length}` +
                `${floor.hosting ? ' host' : ''}${floor.desync ? ' desync' : ''}${floor.resyncing ? ' resyncing' : ''}`,
        );
    }
    return parts.join(' ');
}

/** Is anything of a round still in flight? Then a resync could throw away a hit on us. */
function roundInFlight(floor: FloorRoundDiagnostics, engine: EngineRoundDiagnostics | undefined): boolean {
    return (
        floor.resyncing ||
        floor.recovering ||
        floor.handover ||
        floor.turn.catchingUp ||
        floor.turn.pendingEffects > 0 ||
        floor.turn.pendingWork > 0 ||
        floor.turn.pendingSpends > 0 ||
        (engine !== undefined &&
            (engine.activeRound !== null ||
                engine.pendingRounds.length > 0 ||
                engine.lastProcessedRound < floor.round))
    );
}

/**
 * Run the three steps. Never throws for a state it does not understand: it
 * reports what it found, which is what the next connection report needs.
 */
export async function runUnstuck(targets: UnstuckTargets): Promise<UnstuckReport> {
    const found = describeUnstuckState(targets);
    const { leader, engine, floor } = targets;
    const report = (outcome: UnstuckOutcome, line: LogLine, cleared: EntityAction | null): UnstuckReport => ({
        outcome,
        line: cleared
            ? logLine('dungeon.log.unstuck.with-cleared', { line, action: bufferedActionLabel(cleared) })
            : line,
        detail: `${found} -> ${outcome}${cleared ? ' (cleared buffer)' : ''}`,
    });

    // ── 1. The buffered action and the input locks ──
    const cleared = leader.dropBufferedAction();
    const locks = leader.releaseInputLocks();
    const released = locks.walker || locks.turnLock;
    await targets.settle();
    if (leader.promptOpen) {
        // A clear on its own already says what happened in its own words.
        if (released) return report('released', logLine('dungeon.log.unstuck.released'), cleared);
        return report('nothing', logLine('dungeon.log.unstuck.nothing'), cleared);
    }
    if (!floor || !engine || engine.isHalted()) {
        return report(released ? 'released' : 'idle', logLine(
            released ? 'dungeon.log.unstuck.released' : 'dungeon.log.unstuck.idle',
        ), cleared);
    }

    // ── 2. The local turn gate, from the host's floor at its current round ──
    floor.reopenTurnGate();
    engine.nudgeTurnGate();
    await targets.settle();
    const state = floor.roundDiagnostics();
    if (leader.promptOpen) {
        return report('gate', logLine('dungeon.log.unstuck.gate', { round: (state?.round ?? 0) + 1 }), cleared);
    }
    if (!state) return report('idle', logLine('dungeon.log.unstuck.idle'), cleared);

    // ── 3. The resync — only where the game itself would heal this way ──
    const engineState = engine.roundDiagnostics();
    const desynced = state.desync !== null || engineState.roundGap !== null;
    if (!desynced) {
        if (roundInFlight(state, engineState)) {
            return report('playing-out', logLine('dungeon.log.unstuck.playing-out', { round: state.round + 1 }), cleared);
        }
        if (state.turn.open) {
            // The floor says we may act and nothing is in flight, yet the
            // engine is not at a prompt: something on THIS screen holds it
            // (a dialog, a cutscene reader). A snapshot would not move it.
            return report('busy-here', logLine('dungeon.log.unstuck.busy-here'), cleared);
        }
        const others = state.turn.waitingOn.filter(peerId => peerId !== floor.selfId);
        if (others.length > 0) {
            return report('waiting', logLine('dungeon.log.unstuck.waiting', { names: floor.names(others) }), cleared);
        }
        // Gate closed, the round waits on nobody but us, nothing in flight:
        // a deadlock no round can leave on its own.
    }
    const healed = await floor.resync();
    return healed
        ? report('resynced', logLine('dungeon.log.unstuck.resynced'), cleared)
        : report('resync-failed', logLine('dungeon.log.unstuck.resync-failed'), cleared);
}
