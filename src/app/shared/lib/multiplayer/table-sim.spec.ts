import { YARD_PERSONAS } from '../../config/yard-personas';
import { CHESS } from '../minigames/chess/chess';
import { CONCENTRATION } from '../minigames/concentration';
import { GUMMI_DROP } from '../minigames/gummi-drop';
import type { MinigameDef } from '../minigames/minigame-def';
import { isLegalMove, moveKey } from '../minigames/minigame-def';
import { personaMove } from '../minigames/yard-games';
import type { TableEvent, TableState } from './seq-table';
import {
    TABLE_HASH_INTERVAL,
    TableHost,
    applyTableEvent,
    hasTableGap,
    initialTableState,
    tableStateHash,
} from './seq-table';
import { electHost } from './host-election';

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
                if (moves % TABLE_HASH_INTERVAL !== 0) continue;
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
