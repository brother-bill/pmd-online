import { EnvironmentInjector, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CONCENTRATION } from '../../../shared/lib/minigames/concentration';
import { localDayKey } from '@singularity/pmd-contracts';
import { emptyYardRecords, recordYardResult } from '../../../shared/lib/minigames/yard-tickets';
import type { YardRecords, YardResult } from '../../../shared/lib/minigames/yard-tickets';
import { BALANCE } from '../../../shared/config/balance.config';
import type { TableSnapshot } from '../../../shared/lib/multiplayer/seq-table';
import { tableStateHash } from '../../../shared/lib/multiplayer/seq-table';
import { PartySessionService } from './party-session.service';
import { SaveService } from '../save/save.service';
import { TableSessionService } from './table-session.service';

/**
 * The Play Yard's OFFLINE end-to-end path (doc 19 §7 / doc 21 §6): open a
 * table with nobody else on the planet, fill the seats with townsfolk, play
 * the game out, get paid. Everything the acceptance criteria describe as
 * "playable from the yard prop against an NPC" runs through here — the
 * Playwright probes drive the same service through the same methods.
 *
 * `PartySessionService` is stubbed to a solo peer rather than mocked away:
 * the point is that the table code takes the exact same host path whether
 * or not a room exists, so nothing here is a special offline branch.
 */
const SELF = 'solo-peer';

class SoloPartySession {
    readonly selfId = SELF;
    /** Every send is a no-op with no room — exactly what happens offline. */
    peers = () => [];
    announceTable = () => undefined;
    leaveTable = () => undefined;
    sendTableIntent = () => undefined;
    broadcastTableEvents = () => undefined;
    requestTableSnapshot = () => undefined;
    sendTableSnapshot = () => undefined;
    onTableIntent?: unknown;
    onTableEvent?: unknown;
    onTableHello?: unknown;
    onTableBye?: unknown;
    onTableSnapshotRequest?: unknown;
    onTableSnapshot?: (snapshot: TableSnapshot, from: string) => void;
}

/**
 * The yard's ledger is read and paid inside ONE serialised town-records
 * mutation now, so the double is that one call rather than a read/write pair
 * a rival writer could slip between.
 */
class FakeSave {
    records: YardRecords = emptyYardRecords();
    getYardRecords = () => Promise.resolve(this.records);
    recordYardTable = (gameId: string, result: YardResult, now = new Date()) => {
        const award = recordYardResult(this.records, gameId, result, localDayKey(now));
        this.records = award.records;
        return Promise.resolve(award);
    };
}

/** Let the queued persona move (and any promise chain) run. */
async function tick(times = 1): Promise<void> {
    for (let i = 0; i < times; i++) {
        vi.advanceTimersByTime(BALANCE.yardNpcMoveDelayMs + 1);
        await Promise.resolve();
    }
}

describe('TableSessionService — offline tables (doc 26 §2)', () => {
    let table: TableSessionService;
    let save: FakeSave;
    let session: SoloPartySession;

    beforeEach(() => {
        vi.useFakeTimers();
        save = new FakeSave();
        TestBed.configureTestingModule({
            providers: [
                { provide: PartySessionService, useClass: SoloPartySession },
                { provide: SaveService, useValue: save },
            ],
        });
        table = TestBed.inject(TableSessionService);
        session = TestBed.inject(PartySessionService) as unknown as SoloPartySession;
    });

    afterEach(() => {
        table.close();
        vi.useRealTimers();
    });

    it('opening a table seats you and hosts it — no network required', () => {
        table.open('gummi-drop');
        expect(table.isOpen()).toBe(true);
        expect(table.isHost()).toBe(true);
        expect(table.mySeat()).toBe(0);
        expect(table.state()?.phase).toBe('lobby');
        expect(table.state()?.tableId).toBe('yard:gummi-drop');
    });

    it('an unknown game id opens nothing (and does not throw)', () => {
        table.open('tiddlywinks');
        expect(table.isOpen()).toBe(false);
    });

    it('will not start until the seats are filled and you are ready', () => {
        table.open('gummi-drop');
        expect(table.canStart()).toBe(false);
        table.setReady(true);
        expect(table.canStart()).toBe(false); // one seat is not a game
        table.addNpc('munchlax');
        expect(table.canStart()).toBe(true);
    });

    it('offers only the personas that play this game, and never a duplicate', () => {
        table.open('chess');
        const offered = table.availablePersonas().map(persona => persona.id);
        expect(offered).toContain('munchlax');
        expect(offered).toContain('alakazam');
        // Wobbuffet does not play chess.
        expect(offered).not.toContain('wobbuffet');
        table.addNpc('munchlax');
        expect(table.availablePersonas().map(persona => persona.id)).not.toContain('munchlax');
    });

    it('plays Gummi Drop end to end against a persona and pays the tickets', async () => {
        table.open('gummi-drop');
        table.setReady(true);
        table.addNpc('munchlax');
        table.start();
        expect(table.state()?.phase).toBe('playing');

        // Drive our seat; the persona answers on its own timer.
        for (let ply = 0; ply < 200 && table.state()?.phase === 'playing'; ply++) {
            if (table.canAct(0)) {
                const view = table.view({ seat: 0 });
                const cell = view!.cells.findIndex(entry => entry.selectable);
                const picked = table.pickCell(0, cell, null);
                if (picked?.move) table.play(picked.move);
            }
            await tick();
        }

        const state = table.state()!;
        expect(state.phase).toBe('over');
        expect(state.outcome).not.toBeNull();
        // Whatever the result, the game is RECORDED — the yard counts what
        // you played, not just what you won.
        await Promise.resolve();
        expect(save.records.games['gummi-drop'].played).toBe(1);
        const award = table.award();
        expect(award).not.toBeNull();
        if (state.outcome!.winner === 0) {
            expect(award!.granted).toBe(BALANCE.yardTicketsPerWin);
            expect(save.records.games['gummi-drop'].claimed).toBe(1);
        } else {
            expect(award!.granted).toBe(
                state.outcome!.winner === null ? BALANCE.yardTicketsPerDraw : 0,
            );
        }
    });

    it('seats three at Concentration with two personas and finishes the game', async () => {
        table.open('concentration');
        table.setReady(true);
        table.addNpc('munchlax');
        table.addNpc('wobbuffet');
        expect(table.state()?.seats).toHaveLength(3);
        expect(table.canStart()).toBe(true);
        table.start();

        for (let ply = 0; ply < 400 && table.state()?.phase === 'playing'; ply++) {
            if (table.canAct(0)) {
                const view = table.view({ seat: 0 });
                const cell = view!.cells.findIndex(entry => entry.selectable);
                const picked = table.pickCell(0, cell, null);
                if (picked?.move) table.play(picked.move);
            }
            await tick();
        }

        const state = table.state()!;
        expect(state.phase).toBe('over');
        expect(state.outcome?.scores).toHaveLength(3);
        expect(
            (state.outcome!.scores as number[]).reduce((sum, score) => sum + score, 0),
        ).toBe(CONCENTRATION.view(state.game as never).cells.length / 2);
    });

    it('a persona move is queued, not recursed — the board is watchable', () => {
        table.open('gummi-drop');
        table.setReady(true);
        table.addNpc('munchlax');
        table.start();
        // We move; the persona has NOT answered yet.
        const picked = table.pickCell(0, 35, null);
        table.play(picked!.move);
        expect(table.state()!.moveCount).toBe(1);
        vi.advanceTimersByTime(BALANCE.yardNpcMoveDelayMs + 1);
        expect(table.state()!.moveCount).toBe(2);
    });

    it('resigning ends the table and records the loss', async () => {
        table.open('gummi-drop');
        table.setReady(true);
        table.addNpc('munchlax');
        table.start();
        table.resign();
        await Promise.resolve();
        expect(table.state()?.phase).toBe('over');
        expect(table.state()?.outcome).toEqual({
            winner: 1,
            reasonKey: 'story.yard.end.resigned',
        });
        expect(save.records.games['gummi-drop']).toEqual({ played: 1, claimed: 0, drawn: 0 });
        expect(save.records.tickets).toBe(0);
    });

    it('a finished table pays exactly once, however many events land after it', async () => {
        table.open('gummi-drop');
        table.setReady(true);
        table.addNpc('munchlax');
        table.start();
        table.resign();
        await Promise.resolve();
        table.resign();
        table.resign();
        await Promise.resolve();
        expect(save.records.games['gummi-drop'].played).toBe(1);
    });

    it('closing the table clears everything and stops the persona timer', () => {
        table.open('gummi-drop');
        table.setReady(true);
        table.addNpc('munchlax');
        table.start();
        table.close();
        expect(table.isOpen()).toBe(false);
        expect(table.view({ seat: 0 })).toBeNull();
        // No queued move can resurrect a closed table.
        vi.advanceTimersByTime(BALANCE.yardNpcMoveDelayMs * 5);
        expect(table.state()).toBeNull();
    });

    /**
     * F3 (docs/audit/2026-09-11-p2p-plumbing.md): `tblEvent` has always
     * checked that the sender is the host; `tblSnap` did not, and a snapshot is
     * adopted WHOLESALE — so any peer could hand us a finished game, complete
     * with a result that `payOut` then records.
     */
    it('refuses a table snapshot from anyone but the host', async () => {
        table.open('gummi-drop');
        const state = table.state()!;
        const forged: TableSnapshot = {
            tableId: state.tableId,
            state: {
                ...state,
                seq: 99,
                phase: 'over',
                outcome: { winner: 1, reasonKey: 'story.yard.end.resigned' },
            },
        };

        session.onTableSnapshot!(forged, 'somebody-else');
        await Promise.resolve();
        expect(table.state()?.phase).toBe('lobby');
        expect(save.records.games['gummi-drop']).toBeUndefined();

        // The real host's snapshot is still the resync path it has to be.
        session.onTableSnapshot!(forged, state.hostId);
        await Promise.resolve();
        expect(table.state()?.phase).toBe('over');
    });

    it('a save failure does not swallow the result the player just watched', async () => {
        save.recordYardTable = () => Promise.reject(new Error('disk on fire'));
        table.open('gummi-drop');
        table.setReady(true);
        table.addNpc('munchlax');
        table.start();
        table.resign();
        await Promise.resolve();
        await Promise.resolve();
        expect(table.state()?.phase).toBe('over');
        expect(table.state()?.outcome).not.toBeNull();
    });
});

/**
 * Two peers on one in-memory link. Delivery is synchronous and to every
 * other peer; the table code itself decides who acts on what (only the host
 * validates an intent, only the host's events and snapshots are adopted).
 */
class LinkedParty {
    readonly others: LinkedParty[] = [];
    onTableIntent?: (envelope: unknown, from: string) => void;
    onTableEvent?: (event: unknown, from: string) => void;
    onTableHello?: (payload: unknown, from: string) => void;
    onTableBye?: (payload: unknown, from: string) => void;
    onTableSnapshotRequest?: (tableId: string, from: string) => void;
    onTableSnapshot?: (snapshot: TableSnapshot, from: string) => void;

    constructor(readonly selfId: string) {}

    peers = () => this.others.map(peer => ({ peerId: peer.selfId }));
    announceTable = (tableId: string, gameId: string, hostId: string, seq: number) => {
        for (const peer of this.others) peer.onTableHello?.({ tableId, gameId, hostId, seq }, this.selfId);
    };
    leaveTable = (tableId: string) => {
        for (const peer of this.others) peer.onTableBye?.({ tableId }, this.selfId);
    };
    sendTableIntent = (envelope: unknown) => {
        for (const peer of this.others) peer.onTableIntent?.(envelope, this.selfId);
    };
    broadcastTableEvents = (events: readonly unknown[]) => {
        for (const event of events) for (const peer of this.others) peer.onTableEvent?.(event, this.selfId);
    };
    requestTableSnapshot = (tableId: string) => {
        for (const peer of this.others) peer.onTableSnapshotRequest?.(tableId, this.selfId);
    };
    sendTableSnapshot = (snapshot: TableSnapshot, to: string) => {
        this.others.find(peer => peer.selfId === to)?.onTableSnapshot?.(snapshot, this.selfId);
    };
}

describe('TableSessionService — two peers open the same table (doc 26 §2, doc 45 §3.8)', () => {
    // Either order: the first opener may be the one with the lower id (the
    // newcomer yields) or the higher (the first opener yields to the newcomer).
    it.each([
        ['aaa', 'bbb'],
        ['bbb', 'aaa'],
    ])("opened by %s then %s: the one that yields adopts the other's table and sits down at it", (first, second) => {
        const one = new LinkedParty(first);
        const two = new LinkedParty(second);
        one.others.push(two);
        two.others.push(one);
        const parent = TestBed.inject(EnvironmentInjector);
        const tableFor = (party: LinkedParty) =>
            Injector.create({
                parent,
                providers: [
                    { provide: PartySessionService, useValue: party },
                    { provide: SaveService, useValue: new FakeSave() },
                    { provide: TableSessionService },
                ],
            }).get(TableSessionService);
        const tableOne = tableFor(one);
        const tableTwo = tableFor(two);

        // The first walks up while the second is not at the table, so its
        // hello goes nowhere. The second opens — and hosts — its own copy and
        // says hello naming itself host. Whoever has the higher id yields: it
        // elects the other, asks for its snapshot and sits down at it.
        tableOne.open('gummi-drop');
        tableTwo.open('gummi-drop');

        for (const table of [tableOne, tableTwo]) {
            expect(table.state()!.hostId).toBe('aaa');
            expect([...table.state()!.seats.map(seat => seat.id)].sort()).toEqual(['aaa', 'bbb']);
        }
        expect(tableStateHash(tableTwo.state()!)).toBe(tableStateHash(tableOne.state()!));
        tableOne.close();
        tableTwo.close();
    });
});
