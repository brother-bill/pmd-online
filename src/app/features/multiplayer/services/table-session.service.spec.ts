import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CONCENTRATION } from '../../../shared/lib/minigames/concentration';
import { gameDayKey } from '@singularity/pmd-contracts';
import { emptyYardRecords, recordYardResult } from '../../../shared/lib/minigames/yard-tickets';
import type { YardRecords, YardResult } from '../../../shared/lib/minigames/yard-tickets';
import { BALANCE } from '../../../shared/config/balance.config';
import type { TableSnapshot } from '../lib/seq-table';
import { PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TableSessionService } from './table-session.service';
import { FakeServerClock } from '../../../../testing/fake-server-clock';
import { hearVisits, type HeardVisit } from '../../../../testing/heard-visits';
import { YARD_GAME_IDS } from '../../../shared/lib/minigames/yard-games';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { homeTableOpening } from '../../home/lib/home-interact';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import {
    RESTAURANT_GAME_ID,
    RESTAURANT_TABLE_DEF,
    RESTAURANT_TABLE_ID,
    RESTAURANT_TABLE_OPTIONS,
    quickStartConfig,
} from '../../restaurant/services/restaurant-lobby';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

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
    recordYardTable = (gameId: string, result: YardResult, now: Date) => {
        const award = recordYardResult(this.records, gameId, result, gameDayKey(now));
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
    let hears: ReturnType<typeof hearVisits>;

    beforeEach(() => {
        vi.useFakeTimers();
        save = new FakeSave();
        hears = hearVisits();
        TestBed.configureTestingModule({
            providers: [
                { provide: PartySessionService, useClass: SoloPartySession },
                { provide: SaveService, useValue: save },
                hears.provider,
                new FakeServerClock('2026-09-09T16:00:00Z').provider(),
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

    describe('the visit, for the player numbers', () => {
        function sitDown(game: string): void {
            table.open(game);
            table.setReady(true);
            table.addNpc('munchlax');
            table.start();
        }

        it('covers every yard game', () => expect(YARD_GAME_IDS).toEqual(['chess', 'gummi-drop', 'concentration']));

        it.each(YARD_GAME_IDS)('%s: a finished game is one round, lost by the player who resigned', game => {
            sitDown(game);
            table.resign();
            expect(hears.heard).toEqual([]);
            table.close();
            table.close();
            expect(hears.heard).toEqual([{ game, end: 'lost', rounds: 1, players: 1 }]);
        });

        it.each(YARD_GAME_IDS)('%s: a game walked out of is left, and still recorded as it was before', async game => {
            sitDown(game);
            table.close();
            await Promise.resolve();
            expect(hears.heard).toEqual([{ game, end: 'left', rounds: 0, players: 1 }]);
            expect(save.records.games[game]).toEqual({ played: 1, claimed: 0, drawn: 0 });
        });

        it('says who won, as the table does', async () => {
            sitDown('gummi-drop');
            for (let ply = 0; ply < 200 && table.state()?.phase === 'playing'; ply++) {
                if (table.canAct(0)) {
                    const cell = table.view({ seat: 0 })!.cells.findIndex(entry => entry.selectable);
                    table.play(table.pickCell(0, cell, null)!.move);
                }
                await tick();
            }
            const { winner } = table.state()!.outcome!;
            table.close();
            expect(hears.heard).toMatchObject([{ end: winner === 0 ? 'won' : winner === null ? 'drawn' : 'lost', rounds: 1 }]);
        });

        it('a lobby nobody started, and the chef\'s table, are no visit', () => {
            table.open('chess');
            table.close();
            table.openCustom(RESTAURANT_TABLE_DEF, RESTAURANT_GAME_ID, RESTAURANT_TABLE_ID, RESTAURANT_TABLE_OPTIONS);
            table.close();
            expect(hears.heard).toEqual([]);
        });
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
     * F3 (records/audit/2026-09-11-p2p-plumbing.md): `tblEvent` has always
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
 * Two clients over one room (doc 45 R6b): a table hello is broadcast once, at
 * open, so whoever opened FIRST never heard it from whoever came later — and
 * both went on hosting a table of one (two cafés each showing "Chefs 1").
 * The bus below delivers every table message to the other peers, queued and
 * in order, so the merge is the real handler code, not a stub's say-so.
 */
describe('TableSessionService — two clients merge into one table', () => {
    type Handler = ((...args: unknown[]) => void) | undefined;
    class Bus {
        readonly peers = new Map<string, BusSession>();
        readonly queue: (() => void)[] = [];
        /** What the network does to one `tblIntent` (doc 39 §2.10's faults). */
        intentFate: (envelope: { from: string; intent: { kind: string }; seq?: number }) =>
            'deliver' | 'drop' | 'late-copy' = () => 'deliver';
        /** Stale copies held back by `late-copy`, for the spec to release. */
        readonly held: (() => void)[] = [];
        release(): void {
            this.queue.push(...this.held.splice(0));
            this.flush();
        }
        flush(): void {
            for (let guard = 0; this.queue.length > 0 && guard < 10_000; guard++) this.queue.shift()!();
        }
        others(self: string): BusSession[] {
            return [...this.peers.values()].filter(peer => peer.selfId !== self);
        }
    }
    class BusSession {
        onTableIntent?: Handler;
        onTableEvent?: Handler;
        onTableHello?: Handler;
        onTableBye?: Handler;
        onTableSnapshotRequest?: Handler;
        onTableSnapshot?: Handler;
        constructor(
            readonly selfId: string,
            private readonly bus: Bus,
        ) {
            bus.peers.set(selfId, this);
        }
        peers = () => this.bus.others(this.selfId).map(peer => ({ peerId: peer.selfId }));
        private post(to: BusSession[], deliver: (peer: BusSession) => void): void {
            for (const peer of to) this.bus.queue.push(() => deliver(peer));
        }
        announceTable = (tableId: string, gameId: string, hostId: string, seq: number) =>
            this.post(this.bus.others(this.selfId), peer => peer.onTableHello?.({ tableId, gameId, hostId, seq }, this.selfId));
        leaveTable = (tableId: string) =>
            this.post(this.bus.others(this.selfId), peer => peer.onTableBye?.({ tableId }, this.selfId));
        sendTableIntent = (envelope: { from: string; intent: { kind: string }; seq?: number }) => {
            const fate = this.bus.intentFate(envelope);
            if (fate === 'drop') return;
            this.post(this.bus.others(this.selfId), peer => peer.onTableIntent?.(envelope, this.selfId));
            if (fate !== 'late-copy') return;
            for (const peer of this.bus.others(this.selfId)) {
                this.bus.held.push(() => peer.onTableIntent?.(envelope, this.selfId));
            }
        };
        broadcastTableEvents = (events: unknown[]) =>
            this.post(this.bus.others(this.selfId), peer => {
                for (const event of events) peer.onTableEvent?.(event, this.selfId);
            });
        requestTableSnapshot = (tableId: string) =>
            this.post(this.bus.others(this.selfId), peer => peer.onTableSnapshotRequest?.(tableId, this.selfId));
        sendTableSnapshot = (snapshot: unknown, to: string) =>
            this.post(this.bus.others(this.selfId).filter(peer => peer.selfId === to), peer => peer.onTableSnapshot?.(snapshot, this.selfId));
    }

    /** What each client's last table told the player numbers. */
    const heardBy: Record<string, HeardVisit[]> = {};

    function client(id: string, bus: Bus): TableSessionService {
        const hears = hearVisits();
        heardBy[id] = hears.heard;
        const injector = Injector.create({
            providers: [
                { provide: PartySessionService, useValue: new BusSession(id, bus) },
                { provide: SaveService, useValue: new FakeSave() },
                new FakeServerClock('2026-09-09T16:00:00Z').provider(),
                { provide: TableSessionService },
                hears.provider,
            ],
        });
        return injector.get(TableSessionService);
    }

    const sitDown = (table: TableSessionService) =>
        table.openCustom(RESTAURANT_TABLE_DEF, RESTAURANT_GAME_ID, RESTAURANT_TABLE_ID, RESTAURANT_TABLE_OPTIONS);

    for (const [first, second] of [['aaa', 'bbb'], ['bbb', 'aaa']] as const) {
        it(`${first} sits first, ${second} second: one table, both seated, the lower id hosting`, () => {
            const bus = new Bus();
            const tables = { aaa: client('aaa', bus), bbb: client('bbb', bus) };
            sitDown(tables[first]);
            bus.flush();
            tables[first].propose(quickStartConfig('diner'));
            bus.flush();
            sitDown(tables[second]);
            bus.flush();

            const [a, b] = [tables.aaa.state()!, tables.bbb.state()!];
            expect(a.hostId).toBe('aaa');
            expect(b.hostId).toBe('aaa');
            expect(a.seats.map(seat => seat.id).sort()).toEqual(['aaa', 'bbb']);
            expect(b.seats).toEqual(a.seats);
            expect(b.seq).toBe(a.seq);
            for (const table of Object.values(tables)) table.close();
        });
    }

    /**
     * A prize table in somebody's house (doc 26 §5): the owner and a live
     * visitor each walk up to the same piece and press. Both build the id from
     * the HOUSE (`plotKey`, the owner's peer id on both sides), so they land at
     * one board — the host's table — with no handshake beyond the yard's own.
     */
    it('four sit down in every order: one table on every screen, all four seated, the lowest id hosting', () => {
        // The first three to sit agree on a host; a lower id that opens the
        // table after them is at a table of its own. Only the old host used to
        // ask for that one, and the rest kept their old seats under the new
        // host's name, deaf to it.
        const ids = ['aa', 'bb', 'cc', 'dd'];
        const orders = (left: string[]): string[][] =>
            left.length === 0 ? [[]] : left.flatMap(id => orders(left.filter(other => other !== id)).map(rest => [id, ...rest]));
        for (const order of orders(ids)) {
            const bus = new Bus();
            const tables = new Map(ids.map(id => [id, client(id, bus)]));
            for (const id of order) {
                sitDown(tables.get(id)!);
                bus.flush();
            }
            for (const table of tables.values()) {
                expect(table.state()!.hostId, order.join()).toBe('aa');
                expect(table.state()!.seats.map(seat => seat.id).sort(), order.join()).toEqual(ids);
            }
            for (const table of tables.values()) table.close();
        }
    });

    it('an owner and a visitor at the same home table sit at one board', () => {
        const bus = new Bus();
        const owner = client('bbb', bus);
        const visitor = client('aaa', bus);
        const def = getFurnitureDef('chess_table')!;
        const item: PlacedItem = { instanceId: 'chess_table-1', furnitureId: 'chess_table', x: 1, y: 1, rot: 0, layer: 'object' };
        const opening = homeTableOpening(def, item, 'bbb')!;

        owner.open(opening.gameId, opening.tableId);
        bus.flush();
        visitor.open(opening.gameId, opening.tableId);
        bus.flush();

        const [o, v] = [owner.state()!, visitor.state()!];
        expect(o.tableId).toBe('home:bbb:chess_table-1');
        expect(v.tableId).toBe(o.tableId);
        expect(v.hostId).toBe(o.hostId);
        expect(o.seats.map(seat => seat.id).sort()).toEqual(['aaa', 'bbb']);
        expect(v.seats).toEqual(o.seats);
        owner.close();
        visitor.close();
    });

    /**
     * Doc 39 §2.10 through the real service: a lost `tblIntent` used to stall
     * the table forever (no event, so no gap; both sides equally behind, so
     * no hash mismatch). Now the table's own sweep resends it.
     */
    describe('intent delivery (doc 39 §2.10)', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        /** Two clients at one Gummi Drop table, both seated and ready, started. */
        function startedTable(bus: Bus): { aaa: TableSessionService; bbb: TableSessionService } {
            const aaa = client('aaa', bus);
            const bbb = client('bbb', bus);
            aaa.open('gummi-drop');
            bus.flush();
            bbb.open('gummi-drop');
            bus.flush();
            aaa.setReady(true);
            bbb.setReady(true);
            bus.flush();
            aaa.start(4);
            bus.flush();
            return { aaa, bbb };
        }

        /** One sweep tick past the resend interval, then let the bus drain. */
        function sweep(bus: Bus, times = 1): void {
            for (let i = 0; i < times; i++) {
                vi.advanceTimersByTime(2_000);
                bus.flush();
            }
        }

        const dropOnce = (kind: string) => {
            let dropped = false;
            return (envelope: { from: string; intent: { kind: string } }) => {
                if (dropped || envelope.from !== 'bbb' || envelope.intent.kind !== kind) return 'deliver' as const;
                dropped = true;
                return 'drop' as const;
            };
        };

        it('a lost ready is resent by the sweep, and the lobby can start', () => {
            const bus = new Bus();
            const aaa = client('aaa', bus);
            const bbb = client('bbb', bus);
            aaa.open('gummi-drop');
            bus.flush();
            bbb.open('gummi-drop');
            bus.flush();
            bus.intentFate = dropOnce('ready');
            aaa.setReady(true);
            bbb.setReady(true);
            bus.flush();
            expect(aaa.canStart()).toBe(false);

            sweep(bus, 2);
            expect(aaa.state()!.seats.every(seat => seat.ready)).toBe(true);
            expect(aaa.canStart()).toBe(true);
            expect(bbb.state()).toEqual(aaa.state());
            aaa.close();
            bbb.close();
        });

        it('a lost move is resent, lands once, and both boards agree', () => {
            const bus = new Bus();
            const { aaa, bbb } = startedTable(bus);
            expect(bbb.state()!.phase).toBe('playing');
            aaa.play({ col: 0 });
            bus.flush();
            bus.intentFate = dropOnce('move');
            bbb.play({ col: 1 });
            bus.flush();
            expect(aaa.state()!.moveCount).toBe(1);

            sweep(bus, 2);
            expect(aaa.state()!.moveCount).toBe(2);
            expect(bbb.state()).toEqual(aaa.state());
            expect(aaa.state()!.intentSeen?.['bbb']).toBeGreaterThan(0);
            expect(aaa.desynced() || bbb.desynced()).toBe(false);
            aaa.close();
            bbb.close();
        });

        it('one resigns: each says its own side of the game, with both at the table, for the player numbers', () => {
            const bus = new Bus();
            const { aaa, bbb } = startedTable(bus);
            bbb.resign();
            bus.flush();
            aaa.close();
            bbb.close();
            expect(heardBy).toMatchObject({ aaa: [{ end: 'won', rounds: 1, players: 2 }], bbb: [{ end: 'lost', rounds: 1, players: 2 }] });
        });

        it('one walks out: theirs is left, and the other one won', () => {
            const bus = new Bus();
            const { aaa, bbb } = startedTable(bus);
            bbb.close();
            bus.flush();
            aaa.close();
            expect(heardBy).toMatchObject({ aaa: [{ end: 'won', rounds: 1 }], bbb: [{ end: 'left', rounds: 0 }] });
        });

        it('a late duplicate of a move is not applied a second time', () => {
            const bus = new Bus();
            const { aaa, bbb } = startedTable(bus);
            aaa.play({ col: 0 });
            bus.flush();
            bus.intentFate = envelope => (envelope.intent.kind === 'move' ? 'late-copy' : 'deliver');
            bbb.play({ col: 0 });
            bus.flush();
            aaa.play({ col: 2 });
            bus.flush();
            expect(aaa.state()!.moveCount).toBe(3);
            // The stale copy turns up when it is bbb's turn again, and the
            // column is still open — without the seq it would be a legal move.
            bus.release();
            expect(aaa.state()!.moveCount).toBe(3);
            sweep(bus, 3);
            expect(aaa.state()!.moveCount).toBe(3);
            expect(bbb.state()).toEqual(aaa.state());
            aaa.close();
            bbb.close();
        });
    });
});
