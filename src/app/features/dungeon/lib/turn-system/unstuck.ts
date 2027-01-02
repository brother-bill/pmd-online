import type { FloorRoundDiagnostics } from '../../../multiplayer/lib/connection-diagnostics';
import { bufferedActionLabel, bufferedActionTag } from './buffered-action';
import type { EntityAction } from './entity-types';
import { logLine, type LogLine, type LogParamValue } from '../../../../shared/lib/log-line/log-line';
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
 * And when none of that was needed, because the prompt is open and nothing
 * was stuck, one more (owner, 2027-01-02): if NOBODY on the team has any way
 * to the stairs (`team-way.ts`), the one who asked is set down on the nearest
 * ground that has one. While anybody has a way, nobody is moved and the line
 * says what the way is.
 *
 * What it can never do, and why:
 *
 *  - Move the character while there is a way, or move it for free. Steps 1 to
 *    3 resolve no prompt, submit no action and touch no position (dropping
 *    the buffered action is a cancel, not a use). The last step is an action
 *    like any other (`comeAshore`): the turn engine asks again before it
 *    moves anybody, it costs the turn, and the enemies act after it. In a
 *    party the floor host orders it (`FloorHost.comeAshore`).
 *  - Be a shortcut. A foe or a shopkeeper in the road is not "no way", so it
 *    gets nobody past a fight; it lands on the tile nearest the body, never
 *    one nearer the stairs, and never on an item or the stairs.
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
    | 'resync-failed'
    /** Nobody was moved: something still gets the team to the stairs. */
    | 'way'
    /** Nobody had a way: the one who asked is being set down where there is one. */
    | 'ashore';

/** What still gets the team to the stairs (`TeamWay`), by the names the player reads. */
export type UnstuckWay =
    /** Nothing to say: no stairs here, or no telling in this party. */
    | { kind: 'unasked' }
    | { kind: 'leader' }
    | { kind: 'member' | 'trap' | 'mega'; name: LogParamValue }
    | { kind: 'move'; name: LogParamValue; move: string }
    /** No `item` when it must not be named. */
    | { kind: 'item'; item?: string }
    | { kind: 'none' };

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
    /** The last step: is there any way to the stairs, and the action that comes ashore. */
    shore: {
        way(): UnstuckWay;
        /** Submit it. False when the floor is not taking actions, which says so itself. */
        come(): boolean;
    };
    /** Let the turn loop run, so a released prompt has opened by the next read. */
    settle(): Promise<void>;
}

export interface UnstuckReport {
    outcome: UnstuckOutcome;
    /** The one line the player reads. Null for `ashore`, whose line comes with the landing. */
    line: LogLine | null;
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

/** Why nobody was moved, in one line. */
function wayLine(way: Exclude<UnstuckWay, { kind: 'none' | 'unasked' }>): LogLine {
    switch (way.kind) {
        case 'leader':
            return logLine('dungeon.log.unstuck.way-leader');
        case 'member':
            return logLine('dungeon.log.unstuck.way-member', { name: way.name });
        case 'trap':
            return logLine('dungeon.log.unstuck.way-trap', { name: way.name });
        case 'mega':
            return logLine('dungeon.log.unstuck.way-mega', { name: way.name });
        case 'move':
            return logLine('dungeon.log.unstuck.way-move', { name: way.name, move: way.move });
        case 'item':
            return way.item
                ? logLine('dungeon.log.unstuck.way-item', { item: way.item })
                : logLine('dungeon.log.unstuck.way-bag');
    }
}

/**
 * Run the steps. Never throws for a state it does not understand: it
 * reports what it found, which is what the next connection report needs.
 */
export async function runUnstuck(targets: UnstuckTargets): Promise<UnstuckReport> {
    const found = describeUnstuckState(targets);
    const { leader, engine, floor } = targets;
    const report = (outcome: UnstuckOutcome, line: LogLine | null, cleared: EntityAction | null): UnstuckReport => ({
        outcome,
        line: cleared && line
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
        // So does a pick that was waiting: taking it back was the help.
        if (cleared) return report('nothing', logLine('dungeon.log.unstuck.nothing'), cleared);
        // ── The last step: nothing was stuck. Is the team? ──
        const way = targets.shore.way();
        if (way.kind === 'unasked') return report('nothing', logLine('dungeon.log.unstuck.nothing'), null);
        if (way.kind !== 'none') return report('way', wayLine(way), null);
        return targets.shore.come()
            ? report('ashore', null, null)
            : report('busy-here', null, null);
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
