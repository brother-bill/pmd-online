import { BALANCE } from '../../../shared/config/balance.config';
import { YARD_PERSONAS } from '../../../shared/config/yard-personas';
import { CHESS } from '../../../shared/lib/minigames/chess/chess';
import { CONCENTRATION } from '../../../shared/lib/minigames/concentration';
import { GUMMI_DROP } from '../../../shared/lib/minigames/gummi-drop';
import type { MinigameDef } from '../../../shared/lib/minigames/minigame-def';
import { isLegalMove, moveKey } from '../../../shared/lib/minigames/minigame-def';
import { personaMove } from '../../../shared/lib/minigames/yard-games';
import type { TableEvent, TableIntent, TableState } from './seq-table';
import {
    TableHost,
    applyTableEvent,
    hasTableGap,
    initialTableState,
    tableStateHash,
} from './seq-table';
import { electHost } from './host-election';
import type { Outbox, OutboxEntry } from './intent-outbox';
import { allocate, createOutbox, dueAt, retireThrough } from './intent-outbox';
import { INTENT_RESEND_INTERVAL_MS, INTENT_RESEND_MAX_TRIES } from './protocol';

/**
 * The table protocol's sim test — the sibling of `floor-sim.spec.ts` and the
 * same invariant: two independent reducers fed the same ordered event log
 * must land on byte-identical states. If this passes, two peers cannot
 * disagree about a board; if it fails, they will, silently, on someone
 * else's screen.
 */

const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const WATCHER = 'ccc-watcher';

type AnyDef = MinigameDef<unknown, unknown>;
const DEFS: { id: string; def: AnyDef; seats: number }[] = [
    { id: 'chess', def: CHESS as unknown as AnyDef, seats: 2 },
    { id: 'gummi-drop', def: GUMMI_DROP as unknown as AnyDef, seats: 2 },
    { id: 'concentration', def: CONCENTRATION as unknown as AnyDef, seats: 3 },
];

/** Replay a log through a fresh reducer — the convergence check itself. */
function replay(def: AnyDef, log: TableEvent[], base: TableState): TableState {
    return log.reduce((state, event) => applyTableEvent(def, state, event), base);
}

/**
 * Personas used to drive the convergence sims. Deliberately the CHEAP ones:
 * the point of these tests is the protocol, and Alakazam's depth-3 search
 * costs ~150 ms a move, which would turn one chess game into a minute of CI
 * for no extra coverage. His move quality is tested on its own below.
 */
const SIM_BRAINS = ['munchlax', 'chatot', 'bidoof', 'wobbuffet'].map(
    id => YARD_PERSONAS.find(persona => persona.id === id)!,
);

/**
 * Drive a whole table to completion with every seat played by a persona,
 * recording every event. Returns the authoritative state plus the log.
 */
function playOut(
    def: AnyDef,
    gameId: string,
    seatIds: string[],
    seed: number,
    maxPlies = 600,
): { state: TableState; log: TableEvent[]; hashes: number[] } {
    const host = new TableHost(def, 'table-1');
    let state = initialTableState('table-1', gameId, HOST);
    const log: TableEvent[] = [];
    const hashes: number[] = [];

    const record = (events: TableEvent[]) => {
        for (const event of events) {
            if (event.body.kind === 'stateHash') {
                hashes.push(event.body.hash);
                continue;
            }
            log.push(event);
            state = applyTableEvent(def, state, event);
        }
    };

    for (const id of seatIds) {
        // Seat everyone, humans ready. Persona seats are ready by definition.
        record(host.validate(state, id, id === HOST || id === PEER ? { kind: 'sit' } : { kind: 'sit' }));
        record(host.validate(state, id, { kind: 'ready', ready: true }));
    }
    record(host.validate(state, HOST, { kind: 'start', seed }));

    // Every seat is played by a persona so the game finishes deterministically.
    const brains = seatIds.map(
        (_, index) => SIM_BRAINS.filter(persona => persona.games.includes(gameId))[index % 3],
    );
    for (let ply = 0; ply < maxPlies && state.phase === 'playing'; ply++) {
        const seat = state.seats.findIndex(
            (_, index) => def.legal(state.game, index).length > 0,
        );
        if (seat < 0) break;
        const move = personaMove(
            brains[seat],
            def,
            state.game,
            seat,
            state.seed,
            state.moveCount,
        );
        if (move === null) break;
        record(host.validate(state, state.seats[seat].id, { kind: 'move', move }));
    }
    return { state, log, hashes };
}

describe('SeqTable convergence (doc 26 §2)', () => {
    for (const { id, def, seats } of DEFS) {
        it(`${id}: two in-memory peers replaying the log reach identical hashes`, () => {
            const seatIds = [HOST, PEER, WATCHER].slice(0, seats);
            const { state, log } = playOut(def, id, seatIds, 0x5eed);
            expect(log.length).toBeGreaterThan(4);
            // The game actually finished — a table that stalled on ply 1
            // would converge trivially and prove nothing.
            expect(state.phase).toBe('over');

            const simA = replay(def, log, initialTableState('table-1', id, HOST));
            const simB = replay(def, log, initialTableState('table-1', id, HOST));
            expect(tableStateHash(simA)).toBe(tableStateHash(simB));
            expect(tableStateHash(simA)).toBe(tableStateHash(state));
            expect(JSON.stringify(simA.game)).toBe(JSON.stringify(state.game));
        });

        it(`${id}: the same seed deals the same board on every peer`, () => {
            const seatIds = [HOST, PEER, WATCHER].slice(0, seats);
            const first = playOut(def, id, seatIds, 12345);
            const second = playOut(def, id, seatIds, 12345);
            expect(tableStateHash(first.state)).toBe(tableStateHash(second.state));
        });

        it(`${id}: the periodic stateHash matches what a replaying peer computes`, () => {
            const seatIds = [HOST, PEER, WATCHER].slice(0, seats);
            const { log, hashes } = playOut(def, id, seatIds, 777);
            if (hashes.length === 0) return; // game shorter than one hash window
            // Replay up to each fingerprint and compare.
            let state = initialTableState('table-1', id, HOST);
            let seen = 0;
            let moves = 0;
            for (const event of log) {
                state = applyTableEvent(def, state, event);
                if (event.body.kind !== 'moved') continue;
                moves++;
                if (moves % BALANCE.yardHashEvery !== 0) continue;
                if (state.phase !== 'playing') break;
                expect(tableStateHash(state)).toBe(hashes[seen]);
                seen++;
                if (seen >= hashes.length) break;
            }
            expect(seen).toBeGreaterThan(0);
        });

        it(`${id}: a tampered log diverges from the authoritative hash`, () => {
            const seatIds = [HOST, PEER, WATCHER].slice(0, seats);
            const { state, log } = playOut(def, id, seatIds, 99);
            const firstMove = log.findIndex(event => event.body.kind === 'moved');
            const tampered = log.slice(0, firstMove + 1);
            const clean = replay(def, tampered, initialTableState('table-1', id, HOST));
            expect(tableStateHash(clean)).not.toBe(tableStateHash(state));
        });
    }

    it('a seq gap is detected instead of silently applied', () => {
        const def = GUMMI_DROP as unknown as AnyDef;
        const host = new TableHost(def, 'table-1');
        let state = initialTableState('table-1', 'gummi-drop', HOST);
        for (const event of host.validate(state, HOST, { kind: 'sit' })) {
            state = applyTableEvent(def, state, event);
        }
        const ahead: TableEvent = {
            tableId: 'table-1',
            seq: state.seq + 3,
            body: { kind: 'seated', id: PEER, seatKind: 'peer' },
        };
        expect(hasTableGap(state, ahead)).toBe(true);
        // …and applying it anyway is a no-op, so a missed event can never
        // become a quiet divergence.
        expect(applyTableEvent(def, state, ahead)).toBe(state);
    });

    it('host election is deterministic and lowest-id-wins', () => {
        expect(electHost([PEER, HOST, WATCHER])).toBe(HOST);
        expect(electHost([WATCHER, PEER])).toBe(PEER);
        expect(electHost([])).toBe('');
    });

    it('a migrated host resumes the seq counter without leaving a gap', () => {
        const def = GUMMI_DROP as unknown as AnyDef;
        const first = new TableHost(def, 'table-1');
        let state = initialTableState('table-1', 'gummi-drop', HOST);
        for (const event of first.validate(state, HOST, { kind: 'sit' })) {
            state = applyTableEvent(def, state, event);
        }
        const migrated = new TableHost(def, 'table-1', state.seq);
        const announce = migrated.announceHost(PEER);
        expect(announce.seq).toBe(state.seq + 1);
        expect(hasTableGap(state, announce)).toBe(false);
    });
});

/**
 * What the network does to one send of `from`'s intent #`seq` (its
 * `attempt`th try): deliver it, lose it, or deliver it AND a stale copy
 * that turns up after the next intent anyone sends — a late resend, which is
 * the duplicate that can actually hurt (by then it may be that seat's turn
 * again).
 */
type Fate = 'deliver' | 'drop' | 'late-copy';
type Network = (from: string, seq: number, attempt: number) => Fate;
const CLEAN: Network = () => 'deliver';

interface Wire {
    from: string;
    intent: TableIntent;
    seq?: number;
}

/**
 * Doc 39 §2.10 end to end, without Angular: every sender (the host too) holds
 * its intents in the shared outbox, the host receives through
 * `TableHost.receive`, a second peer reduces the broadcast log, and a sweep
 * resends on the table's cadence. `sequenced: false` is the build before
 * this — no seq, no outbox — kept as the control that proves each fault
 * really does break a table.
 */
class DeliverySim {
    readonly host: TableHost<unknown, unknown>;
    authority: TableState;
    replica: TableState;
    readonly log: TableEvent[] = [];
    /** Sends the network did something other than deliver. */
    faults = 0;
    private readonly outboxes = new Map<string, Outbox<TableIntent>>();
    private readonly late: Wire[] = [];
    private now = 0;

    constructor(
        private readonly def: AnyDef,
        gameId: string,
        private readonly network: Network,
        private readonly sequenced = true,
    ) {
        this.host = new TableHost(def, 'table-1');
        this.authority = initialTableState('table-1', gameId, HOST);
        this.replica = initialTableState('table-1', gameId, HOST);
    }

    submit(from: string, intent: TableIntent): void {
        const due = this.late.splice(0);
        if (!this.sequenced) {
            this.send({ from, intent }, 1);
        } else {
            const allocated = allocate(this.outboxes.get(from) ?? createOutbox<TableIntent>(), intent, this.now);
            this.outboxes.set(from, allocated.box);
            this.send(this.wire(from, allocated.entry), 1);
        }
        for (const copy of due) this.receive(copy);
    }

    /** One sweep tick later: resend whatever is due. True when nothing is left unacked. */
    sweep(): boolean {
        this.now += INTENT_RESEND_INTERVAL_MS;
        for (const [from, box] of this.outboxes) {
            const retry = dueAt(box, this.now, { intervalMs: INTENT_RESEND_INTERVAL_MS, maxTries: INTENT_RESEND_MAX_TRIES });
            this.outboxes.set(from, retry.box);
            for (const entry of retry.due) this.send(this.wire(from, entry), entry.tries);
        }
        return [...this.outboxes.values()].every(box => box.entries.length === 0);
    }

    pending(from: string): number {
        return this.outboxes.get(from)?.entries.length ?? 0;
    }

    private wire(from: string, entry: OutboxEntry<TableIntent>): Wire {
        return { from, intent: entry.payload, seq: entry.seq };
    }

    private send(wire: Wire, attempt: number): void {
        // The host's own intents never cross the network.
        const fate = wire.from === HOST ? 'deliver' : this.network(wire.from, wire.seq ?? 0, attempt);
        if (fate !== 'deliver') this.faults++;
        if (fate === 'drop') return;
        this.receive(wire);
        if (fate === 'late-copy') this.late.push(wire);
    }

    private receive(wire: Wire): void {
        const { events } = this.host.receive(this.authority, wire.from, wire.intent, wire.seq);
        for (const event of events) {
            if (event.body.kind === 'stateHash') {
                // Every fingerprint the host sends must match the replica at that point in the log.
                expect(tableStateHash(this.replica)).toBe(event.body.hash);
                continue;
            }
            this.log.push(event);
            this.authority = applyTableEvent(this.def, this.authority, event);
            this.replica = applyTableEvent(this.def, this.replica, event);
            if (event.body.kind !== 'intentsSeen') continue;
            for (const [id, through] of Object.entries(event.body.through)) {
                const box = this.outboxes.get(id);
                if (box) this.outboxes.set(id, retireThrough(box, through));
            }
        }
    }
}

interface DeliveryRun {
    state: TableState;
    replica: TableState;
    log: TableEvent[];
    faults: number;
    /** The intent that never landed, when the table stalled. */
    stalledOn: string | null;
}

/** Sweeps a player waits for an answer before we call the table stalled (~1 min). */
const PATIENCE = 30;

/**
 * `playOut` over a `DeliverySim`: every seat a persona, every intent sent as
 * a client would send it — once — and then waited on. A client never
 * re-submits a move it has not seen land; it waits, which is exactly why a
 * lost intent used to be forever.
 */
function playDelivered(
    def: AnyDef,
    gameId: string,
    seatIds: string[],
    seed: number,
    network: Network,
    sequenced = true,
): DeliveryRun {
    const sim = new DeliverySim(def, gameId, network, sequenced);
    const result = (stalledOn: string | null): DeliveryRun => ({
        state: sim.authority,
        replica: sim.replica,
        log: sim.log,
        faults: sim.faults,
        stalledOn,
    });
    /** Send, then wait until it has visibly landed. */
    const act = (from: string, intent: TableIntent, landed: () => boolean): boolean => {
        sim.submit(from, intent);
        for (let tick = 0; tick < PATIENCE && !landed(); tick++) sim.sweep();
        return landed();
    };
    for (const id of seatIds) {
        const seats = () => sim.authority.seats;
        if (!act(id, { kind: 'sit' }, () => seats().some(seat => seat.id === id))) return result(`${id} sit`);
        const ready = () => seats().some(seat => seat.id === id && seat.ready);
        if (!act(id, { kind: 'ready', ready: true }, ready)) return result(`${id} ready`);
    }
    if (!act(HOST, { kind: 'start', seed }, () => sim.authority.phase === 'playing')) return result('start');

    const brains = seatIds.map(
        (_, index) => SIM_BRAINS.filter(persona => persona.games.includes(gameId))[index % 3],
    );
    for (let ply = 0; ply < 600 && sim.authority.phase === 'playing'; ply++) {
        const state = sim.authority;
        const seat = state.seats.findIndex((_, index) => def.legal(state.game, index).length > 0);
        if (seat < 0) break;
        const move = personaMove(brains[seat], def, state.game, seat, state.seed, state.moveCount);
        if (move === null) break;
        const before = state.moveCount;
        const id = state.seats[seat].id;
        const landed = () => sim.authority.moveCount > before || sim.authority.phase !== 'playing';
        if (!act(id, { kind: 'move', move }, landed)) return result(`${id} move ${before + 1}`);
    }
    // Let the last acks land, so both books are settled before comparing.
    for (let tick = 0; tick < PATIENCE && !sim.sweep(); tick++);
    return result(null);
}

/** PEER's #n, lost on its first try only. */
const dropFirstTry = (n: number): Network => (from, seq, attempt) =>
    from === PEER && seq === n && attempt === 1 ? 'drop' : 'deliver';
/** PEER's #n, delivered and then delivered again after the next intent. */
const lateCopyOf = (n: number): Network => (from, seq) =>
    from === PEER && seq === n ? 'late-copy' : 'deliver';

describe('SeqTable intent delivery (doc 39 §2.10)', () => {
    // PEER's #1 and #2 are its sit and ready; #6 is well into the game.
    for (const { id, def, seats } of DEFS) {
        const seatIds = [HOST, PEER, WATCHER].slice(0, seats);
        let cleanRun: DeliveryRun | undefined;
        const cleanOf = () => (cleanRun ??= playDelivered(def, id, seatIds, 0x7ab1e, CLEAN));

        it(`${id}: a clean run finishes, and both peers agree on it`, () => {
            const clean = cleanOf();
            expect(clean.stalledOn).toBeNull();
            expect(clean.state.phase).toBe('over');
            expect(tableStateHash(clean.replica)).toBe(tableStateHash(clean.state));
            // Every sender's watermark is in the shared state — and so in the hash.
            expect(Object.keys(clean.state.intentSeen ?? {}).sort()).toEqual([...seatIds].sort());
        });

        for (const [label, network] of [
            ['a lost lobby intent (sit)', dropFirstTry(1)],
            ['a lost move', dropFirstTry(6)],
            ['a lost move, then its first two resends too', ((from, seq, attempt) =>
                from === PEER && seq === 6 && attempt <= 3 ? 'drop' : 'deliver') as Network],
            ['a duplicated move arriving late', lateCopyOf(6)],
            ['a duplicated lobby intent arriving late', lateCopyOf(2)],
        ] as const) {
            it(`${id}: ${label} — the game completes exactly as the clean run did`, () => {
                const clean = cleanOf();
                const run = playDelivered(def, id, seatIds, 0x7ab1e, network);
                // The fault really happened (a game too short to reach it proves nothing).
                expect(run.faults).toBeGreaterThan(0);
                expect(run.stalledOn).toBeNull();
                expect(run.state.phase).toBe('over');
                expect(run.state.outcome).toEqual(clean.state.outcome);
                // Not just the same result: the same log, event for event, so
                // the same board, the same hash and the same watermarks.
                expect(run.log).toEqual(clean.log);
                expect(tableStateHash(run.state)).toBe(tableStateHash(clean.state));
                expect(tableStateHash(run.replica)).toBe(tableStateHash(run.state));
            });
        }
    }

    // The controls: the build before this, where a send carries no number.
    // PEER's third send is its first move (after its sit and ready).
    const peersThirdSend = (fate: Fate): Network => {
        let sends = 0;
        return from => (from === PEER && ++sends === 3 ? fate : 'deliver');
    };

    it('control: without a seq, a lost move stalls the table for good', () => {
        const def = GUMMI_DROP as unknown as AnyDef;
        const run = playDelivered(def, 'gummi-drop', [HOST, PEER], 0x7ab1e, peersThirdSend('drop'), false);
        expect(run.faults).toBe(1);
        // Seat 0 opens, so PEER's first move is the game's second.
        expect(run.stalledOn).toBe(`${PEER} move 2`);
        expect(run.state.phase).toBe('playing');
    });

    it('control: without a seq, a late duplicate is applied as a second move', () => {
        const def = GUMMI_DROP as unknown as AnyDef;
        const legacyClean = playDelivered(def, 'gummi-drop', [HOST, PEER], 0x7ab1e, CLEAN, false);
        const run = playDelivered(def, 'gummi-drop', [HOST, PEER], 0x7ab1e, peersThirdSend('late-copy'), false);
        expect(run.faults).toBe(1);
        const moves = (log: TableEvent[]) => log.filter(event => event.body.kind === 'moved');
        // Host, PEER, host — and then PEER's first move a second time.
        expect(moves(run.log)[3].body).toEqual(moves(run.log)[1].body);
        expect(run.log).not.toEqual(legacyClean.log);
    });

    it("an older peer's unsequenced intent is still applied — and not acked", () => {
        const def = GUMMI_DROP as unknown as AnyDef;
        const host = new TableHost(def, 'table-1');
        const state = initialTableState('table-1', 'gummi-drop', HOST);
        const receipt = host.receive(state, PEER, { kind: 'sit' });
        expect(receipt.verdict).toBe('unsequenced');
        expect(receipt.events.map(event => event.body.kind)).toEqual(['seated']);
        const seated = applyTableEvent(def, state, receipt.events[0]);
        expect(seated.intentSeen).toBeUndefined();
        // …and its hash is the one a table before doc 39 had.
        expect(tableStateHash(seated)).toBe(tableStateHash({ ...seated, intentSeen: {} }));
    });

    it('receipt is acked even when the intent is refused, so the sender stops resending', () => {
        const def = GUMMI_DROP as unknown as AnyDef;
        const host = new TableHost(def, 'table-1');
        const state = initialTableState('table-1', 'gummi-drop', HOST);
        // Nobody may move in the lobby.
        const receipt = host.receive(state, PEER, { kind: 'move', move: { col: 3 } }, 1);
        expect(receipt.verdict).toBe('applied');
        expect(receipt.events.map(event => event.body)).toEqual([
            { kind: 'intentsSeen', through: { [PEER]: 1 } },
        ]);
    });

    it('a duplicate and an early seq are dropped unapplied', () => {
        const def = GUMMI_DROP as unknown as AnyDef;
        const host = new TableHost(def, 'table-1');
        let state = initialTableState('table-1', 'gummi-drop', HOST);
        for (const event of host.receive(state, PEER, { kind: 'sit' }, 1).events) {
            state = applyTableEvent(def, state, event);
        }
        expect(state.intentSeen).toEqual({ [PEER]: 1 });
        expect(host.receive(state, PEER, { kind: 'sit' }, 1)).toEqual({ verdict: 'duplicate', events: [] });
        expect(host.receive(state, PEER, { kind: 'stand' }, 3)).toEqual({ verdict: 'early', events: [] });
    });

    it('the watermark is in the hash, so a divergence in it is caught like any other', () => {
        const base = initialTableState('table-1', 'chess', HOST);
        const a = { ...base, intentSeen: { [HOST]: 2, [PEER]: 1 } };
        expect(tableStateHash(a)).not.toBe(tableStateHash(base));
        expect(tableStateHash(a)).not.toBe(tableStateHash({ ...a, intentSeen: { [HOST]: 2, [PEER]: 2 } }));
        // Insertion order is not state.
        expect(tableStateHash(a)).toBe(tableStateHash({ ...base, intentSeen: { [PEER]: 1, [HOST]: 2 } }));
    });

    it('a goodbye (through 0) forgets the sender, so its next count starts at 1', () => {
        const def = GUMMI_DROP as unknown as AnyDef;
        const host = new TableHost(def, 'table-1');
        let state: TableState = { ...initialTableState('table-1', 'gummi-drop', HOST), intentSeen: { [PEER]: 9 } };
        state = applyTableEvent(def, state, host.intentsSeen({ [PEER]: 0 }));
        expect(state.intentSeen).toEqual({});
        expect(host.receive(state, PEER, { kind: 'sit' }, 1).verdict).toBe('applied');
    });
});

describe('SeqTable arbitration', () => {
    const def = GUMMI_DROP as unknown as AnyDef;

    function seatedTable(): { host: TableHost<unknown, unknown>; state: TableState } {
        const host = new TableHost(def, 'table-1');
        let state = initialTableState('table-1', 'gummi-drop', HOST);
        const run = (from: string, intent: Parameters<typeof host.validate>[2]) => {
            for (const event of host.validate(state, from, intent)) {
                state = applyTableEvent(def, state, event);
            }
        };
        run(HOST, { kind: 'sit' });
        run(PEER, { kind: 'sit' });
        run(HOST, { kind: 'ready', ready: true });
        run(PEER, { kind: 'ready', ready: true });
        run(HOST, { kind: 'start', seed: 4 });
        return { host, state };
    }

    it('seats are assigned in join order', () => {
        const { state } = seatedTable();
        expect(state.seats.map(seat => seat.id)).toEqual([HOST, PEER]);
    });

    it('rejects a move from the seat whose turn it is not', () => {
        const { host, state } = seatedTable();
        // Seat 0 moves first, so seat 1's move must be rejected outright.
        expect(host.validate(state, PEER, { kind: 'move', move: { col: 3 } })).toHaveLength(0);
        expect(host.validate(state, HOST, { kind: 'move', move: { col: 3 } })).not.toHaveLength(0);
    });

    it('rejects a move nobody could make (legal() is the only validator)', () => {
        const { host, state } = seatedTable();
        expect(host.validate(state, HOST, { kind: 'move', move: { col: 99 } })).toHaveLength(0);
    });

    it('maySit refuses a seat to a peer it rules out, read live at each sit, and never the spectator stand (doc 75 §3.2)', () => {
        const allowed = new Set([HOST]);
        const host = new TableHost(def, 'table-1', 0, { maySit: peer => allowed.has(peer) });
        let state = initialTableState('table-1', 'gummi-drop', HOST);
        const run = (from: string, intent: Parameters<typeof host.validate>[2]) => {
            const events = host.validate(state, from, intent);
            for (const event of events) state = applyTableEvent(def, state, event);
            return events.length;
        };
        expect(run(HOST, { kind: 'sit' })).toBe(1);
        expect(run(PEER, { kind: 'sit' })).toBe(0);
        expect(run(PEER, { kind: 'spectate' })).toBe(1);
        allowed.add(PEER);
        expect(run(PEER, { kind: 'sit' })).toBe(1);
        expect(state.seats.map(seat => seat.id)).toEqual([HOST, PEER]);
    });

    it('rejects an intent from a peer with no seat', () => {
        const { host, state } = seatedTable();
        expect(host.validate(state, WATCHER, { kind: 'move', move: { col: 3 } })).toHaveLength(0);
        expect(host.validate(state, WATCHER, { kind: 'resign' })).toHaveLength(0);
    });

    it('resigning hands a two-seat game to the other player', () => {
        const { host, state } = seatedTable();
        const [event] = host.validate(state, PEER, { kind: 'resign' });
        expect(event.body).toEqual({
            kind: 'ended',
            outcome: { winner: 0, reasonKey: 'story.yard.end.resigned' },
        });
    });

    it('a departure mid-game resolves exactly like a resignation', () => {
        const { host, state } = seatedTable();
        const [event] = host.seatLeft(state, PEER);
        expect(event.body).toMatchObject({ kind: 'ended' });
        // …but in the LOBBY it only frees the seat.
        const lobby = initialTableState('table-1', 'gummi-drop', HOST);
        const seated = applyTableEvent(def, lobby, {
            tableId: 'table-1',
            seq: 1,
            body: { kind: 'seated', id: PEER, seatKind: 'peer' },
        });
        expect(new TableHost(def, 'table-1', 1).seatLeft(seated, PEER)[0].body).toEqual({
            kind: 'stood',
            id: PEER,
        });
    });

    it('a draw offer needs the OTHER seat to accept it', () => {
        const { host, state } = seatedTable();
        const [offered] = host.validate(state, HOST, { kind: 'offerDraw' });
        const withOffer = applyTableEvent(def, state, offered);
        expect(withOffer.drawOfferSeat).toBe(0);
        // The offering seat cannot accept its own offer.
        expect(host.validate(withOffer, HOST, { kind: 'acceptDraw' })).toHaveLength(0);
        const [accepted] = host.validate(withOffer, PEER, { kind: 'acceptDraw' });
        expect(accepted.body).toMatchObject({ kind: 'ended' });
    });

    it('will not start below the minimum seat count', () => {
        const host = new TableHost(def, 'table-1');
        let state = initialTableState('table-1', 'gummi-drop', HOST);
        for (const event of host.validate(state, HOST, { kind: 'sit' })) {
            state = applyTableEvent(def, state, event);
        }
        for (const event of host.validate(state, HOST, { kind: 'ready', ready: true })) {
            state = applyTableEvent(def, state, event);
        }
        expect(host.canStart(state)).toBe(false);
        expect(host.validate(state, HOST, { kind: 'start', seed: 1 })).toHaveLength(0);
    });

    it('will not start until every human seat is ready', () => {
        const host = new TableHost(def, 'table-1');
        let state = initialTableState('table-1', 'gummi-drop', HOST);
        const run = (from: string, intent: Parameters<typeof host.validate>[2]) => {
            for (const event of host.validate(state, from, intent)) {
                state = applyTableEvent(def, state, event);
            }
        };
        run(HOST, { kind: 'sit' });
        run(PEER, { kind: 'sit' });
        run(HOST, { kind: 'ready', ready: true });
        expect(host.canStart(state)).toBe(false);
        run(PEER, { kind: 'ready', ready: true });
        expect(host.canStart(state)).toBe(true);
    });

    it('an NPC seat is ready the moment it sits (nobody waits on a persona)', () => {
        const host = new TableHost(def, 'table-1');
        let state = initialTableState('table-1', 'gummi-drop', HOST);
        for (const intent of [
            { kind: 'sit' } as const,
            { kind: 'ready', ready: true } as const,
            { kind: 'addNpc', personaId: 'munchlax' } as const,
        ]) {
            for (const event of host.validate(state, HOST, intent)) {
                state = applyTableEvent(def, state, event);
            }
        }
        expect(state.seats[1]).toEqual({ id: 'munchlax', kind: 'npc', ready: true });
        expect(host.canStart(state)).toBe(true);
    });

    it('spectators never take a seat and never change the hash', () => {
        const { state } = seatedTable();
        const watching = applyTableEvent(def, state, {
            tableId: 'table-1',
            seq: state.seq + 1,
            body: { kind: 'spectating', id: WATCHER },
        });
        expect(watching.spectators).toEqual([WATCHER]);
        expect(watching.seats.map(seat => seat.id)).toEqual([HOST, PEER]);
        // The fingerprint deliberately ignores who is watching.
        expect(tableStateHash({ ...watching, seq: state.seq })).toBe(tableStateHash(state));
    });
});

describe('personas (doc 26 §4)', () => {
    for (const { id, def, seats } of DEFS) {
        for (const persona of YARD_PERSONAS.filter(entry => entry.games.includes(id))) {
            // Alakazam searches (~150 ms a move, both seats here), so a full
            // chess game of his would dominate the suite's runtime. A budget
            // of plies proves the same thing — every move he produces came
            // out of `legal()` — and the generous timeout is for the loaded
            // machine running 89 spec files at once, not for this loop.
            const searching = persona.id === 'alakazam' && id === 'chess';
            const budget = searching ? 10 : 600;
            it(
                `${persona.id} only ever plays legal ${id} moves`,
                () => {
                    let state: unknown = def.init(1, seats);
                    let plies = 0;
                    for (; plies < budget; plies++) {
                        const seat = Array.from({ length: seats }, (_, index) => index).find(
                            index => def.legal(state, index).length > 0,
                        );
                        if (seat === undefined) break;
                        const move = personaMove(persona, def, state, seat, 4242, plies);
                        expect(move).not.toBeNull();
                        expect(isLegalMove(def, state, seat, move!)).toBe(true);
                        state = def.apply(state, seat, move!);
                    }
                    // The game actually got somewhere — an AI that passes on
                    // ply 0 would satisfy the legality check vacuously.
                    expect(plies).toBeGreaterThan(5);
                    if (plies < budget) expect(def.terminal(state)).not.toBeNull();
                },
                30_000,
            );
        }
    }

    it('the same seed and ply always produce the same move', () => {
        const def = CHESS as unknown as AnyDef;
        const state = def.init(1, 2);
        const persona = YARD_PERSONAS.find(entry => entry.id === 'munchlax')!;
        const first = personaMove(persona, def, state, 0, 7, 0);
        const second = personaMove(persona, def, state, 0, 7, 0);
        expect(moveKey(first)).toBe(moveKey(second));
    });

    it('Alakazam takes a hanging queen (the search is doing something)', () => {
        const alakazam = YARD_PERSONAS.find(entry => entry.id === 'alakazam')!;
        // Black queen on d5 is en prise to the pawn on e4; anything else loses material.
        const state = {
            position: {
                board: [
                    0, 0, 0, 0, -6, 0, 0, 0,
                    0, 0, 0, 0, 0, 0, 0, 0,
                    0, 0, 0, 0, 0, 0, 0, 0,
                    0, 0, 0, -5, 0, 0, 0, 0,
                    0, 0, 0, 0, 1, 0, 0, 0,
                    0, 0, 0, 0, 0, 0, 0, 0,
                    0, 0, 0, 0, 0, 0, 0, 0,
                    0, 0, 0, 0, 6, 0, 0, 0,
                ],
                turn: 0 as const,
                castling: [false, false, false, false],
                ep: -1,
                halfmove: 0,
                fullmove: 1,
                history: [],
            },
            moves: [],
            claimed: null,
        };
        const move = personaMove(
            alakazam,
            CHESS as unknown as AnyDef,
            state as unknown,
            0,
            1,
            0,
        ) as { from: number; to: number };
        // e4 (index 36) takes d5 (index 27).
        expect(move).toMatchObject({ from: 36, to: 27 });
    });
});
