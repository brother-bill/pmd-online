import type { TableEvent, TableIntent, TableState } from '../../multiplayer/lib/seq-table';
import {
    TableHost,
    applyTableEvent,
    initialTableState,
    tableStateHash,
    vetoThreshold,
} from '../../multiplayer/lib/seq-table';
import { parseTableEvent, parseTableSnapshot } from '../../multiplayer/lib/parse';
import { RECIPES } from '../../../shared/config/cafe/recipes.config';
import { RESTAURANT_DAY_TRACKS, RESTAURANT_RADIO_TRACKS, RESTAURANT_RECORD_TRACKS } from '../../../shared/config/music-registry';
import { emptyRestaurantRecord } from '../lib/economy/restaurant-records';
import { RESTAURANT_FAVORITE_TRACKS } from '../scenes/radio/radio-track';
import { KitchenBot } from '../lib/kitchen/kitchen-bot';
import type { KitchenSetup } from '../lib/kitchen/kitchen-machine';
import { initKitchen, stepKitchen } from '../lib/kitchen/kitchen-machine';
import type { RestaurantCheckpoint } from '../lib/kitchen/kitchen-run';
import { checkpointOf } from '../lib/kitchen/kitchen-run';
import type { RestaurantConfig, RestaurantTableGame } from './restaurant-lobby';
import {
    RESTAURANT_GAME_ID,
    RESTAURANT_TABLE_DEF,
    RESTAURANT_TABLE_ID,
    RESTAURANT_TABLE_OPTIONS,
    buildRestaurantStart,
    checkpointEntriesOf,
    configProblem,
    parseRestaurantStart,
    quickStartConfig,
    restaurantStartOf,
    unlocksOfRecord,
} from './restaurant-lobby';

/**
 * The chef's table (doc 45 §3.8, R3) over the table protocol — the
 * `table-sim.spec.ts` idea: a host validates, every client reduces the same
 * ordered log, and the question is always "do they land on the same state".
 * Every event also goes through `parseTableEvent`, because a lobby that only
 * agrees before the wire is not a lobby.
 */

const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const THIRD = 'ccc-third';
const DAY = '2026-09-23';

type Def = typeof RESTAURANT_TABLE_DEF;

/** A fake room: one host, N reducers, every event over the parser. */
class Room {
    readonly host = new TableHost<RestaurantTableGame, never>(
        RESTAURANT_TABLE_DEF,
        RESTAURANT_TABLE_ID,
        0,
        RESTAURANT_TABLE_OPTIONS,
    );
    readonly clients = new Map<string, TableState<RestaurantTableGame>>();
    readonly log: TableEvent[] = [];

    constructor(ids: readonly string[]) {
        for (const id of ids) {
            this.clients.set(id, initialTableState(RESTAURANT_TABLE_ID, RESTAURANT_GAME_ID, HOST));
        }
    }

    get authority(): TableState<RestaurantTableGame> {
        return this.clients.get(HOST)!;
    }

    /** Send an intent; returns how many events the host emitted. */
    send(from: string, intent: TableIntent): number {
        const events = this.host.validate(this.authority, from, intent as TableIntent<never>);
        for (const event of events) {
            const wire = parseTableEvent(JSON.parse(JSON.stringify(event)));
            expect(wire, `event ${event.body.kind} survives the parser`).not.toBeNull();
            this.log.push(wire!);
            for (const [id, state] of this.clients) {
                this.clients.set(id, applyTableEvent(RESTAURANT_TABLE_DEF as Def, state, wire as TableEvent<never>));
            }
        }
        return events.length;
    }

    hashes(): number[] {
        return [...this.clients.values()].map(state => tableStateHash(state));
    }
}

const DINER: RestaurantConfig = quickStartConfig('diner');
const DINER_ASSISTED: RestaurantConfig = { ...DINER, assists: { patience: 1, speed: 0, burn: 2 } };

describe('restaurant lobby — propose / veto on seq-table', () => {
    it('ships a quick-start card the host may propose', () => {
        expect(configProblem(DINER)).toBeNull();
        expect(configProblem({ ...DINER, menu: DINER.menu.slice(0, 2) })).toBe(
            'story.restaurant.lobby.problem.menuShort',
        );
    });

    it('two clients sit, propose, veto, re-propose, ready and read the same start payload', () => {
        const room = new Room([HOST, PEER]);
        expect(room.send(HOST, { kind: 'sit' })).toBe(1);
        expect(room.send(PEER, { kind: 'sit' })).toBe(1);

        // No card yet: nobody can ready, and nothing can start.
        expect(room.send(PEER, { kind: 'ready', ready: true })).toBe(0);
        expect(room.host.canStart(room.authority)).toBe(false);

        // Only the host proposes.
        expect(room.send(PEER, { kind: 'propose', config: DINER })).toBe(0);
        expect(room.send(HOST, { kind: 'propose', config: DINER })).toBe(1);
        expect(room.authority.config).toEqual(DINER);

        // Two seated: one veto is ⌈2/2⌉ and clears the card.
        expect(vetoThreshold(2)).toBe(1);
        room.send(PEER, { kind: 'ready', ready: true });
        expect(room.send(HOST, { kind: 'veto' })).toBe(0);
        expect(room.send(PEER, { kind: 'veto' })).toBe(1);
        for (const state of room.clients.values()) {
            expect(state.config).toBeUndefined();
            expect(state.seats.every(seat => !seat.ready)).toBe(true);
            expect(state.vetoSpent).toEqual([PEER]);
        }

        // The host picks again; the veto is spent for this lobby.
        expect(room.send(HOST, { kind: 'propose', config: DINER_ASSISTED })).toBe(1);
        expect(room.send(PEER, { kind: 'veto' })).toBe(0);
        // Re-proposing the live card changes nothing (and un-readies nobody).
        expect(room.send(HOST, { kind: 'propose', config: DINER_ASSISTED })).toBe(0);

        room.send(HOST, { kind: 'ready', ready: true });
        room.send(PEER, { kind: 'ready', ready: true });
        expect(room.host.canStart(room.authority)).toBe(true);

        const seed = 12345;
        const chefs = [
            { peer: HOST, species: '0001' },
            { peer: PEER, species: '0004' },
        ];
        const start = buildRestaurantStart(DINER_ASSISTED, seed, chefs, DAY);

        // The start is the host's, and only the lobby's own card will do.
        expect(room.send(PEER, { kind: 'start', seed, setup: start })).toBe(0);
        const forged = buildRestaurantStart(DINER, seed, chefs, DAY);
        expect(room.send(HOST, { kind: 'start', seed, setup: forged })).toBe(0);
        const reordered = buildRestaurantStart(DINER_ASSISTED, seed, [...chefs].reverse(), DAY);
        expect(room.send(HOST, { kind: 'start', seed, setup: reordered })).toBe(0);
        expect(room.send(HOST, { kind: 'start', seed: seed + 1, setup: start })).toBe(0);

        expect(room.send(HOST, { kind: 'start', seed, setup: start })).toBe(1);
        const payloads = [...room.clients.values()].map(state => restaurantStartOf(state));
        expect(payloads[0]).not.toBeNull();
        expect(payloads[0]!.setup.assists).toEqual(DINER_ASSISTED.assists);
        expect(payloads[0]!.setup.chefs.map(chef => chef.peer)).toEqual([HOST, PEER]);
        expect(payloads[1]).toEqual(payloads[0]);
        expect(new Set(room.hashes()).size).toBe(1);
    });

    it('needs ⌈seated / 2⌉ vetoes at four chefs, and a new card resets the tally', () => {
        const room = new Room([HOST, PEER, THIRD, 'ddd-fourth']);
        for (const id of room.clients.keys()) room.send(id, { kind: 'sit' });
        room.send(HOST, { kind: 'propose', config: DINER });
        expect(vetoThreshold(4)).toBe(2);

        room.send(PEER, { kind: 'veto' });
        expect(room.authority.config).toEqual(DINER);
        expect(room.authority.vetoes).toEqual([PEER]);

        // A different card: PEER's veto stays spent but no longer counts.
        room.send(HOST, { kind: 'propose', config: DINER_ASSISTED });
        expect(room.authority.vetoes).toEqual([]);
        room.send(THIRD, { kind: 'veto' });
        expect(room.authority.config).toEqual(DINER_ASSISTED);
        room.send('ddd-fourth', { kind: 'veto' });
        expect(room.authority.config).toBeUndefined();
        expect(new Set(room.hashes()).size).toBe(1);
    });

    it('carries the card through a snapshot', () => {
        const room = new Room([HOST, PEER]);
        room.send(HOST, { kind: 'sit' });
        room.send(PEER, { kind: 'sit' });
        room.send(HOST, { kind: 'propose', config: DINER });
        room.send(PEER, { kind: 'veto' });
        room.send(HOST, { kind: 'propose', config: DINER_ASSISTED });
        const snapshot = parseTableSnapshot(
            JSON.parse(JSON.stringify({ tableId: RESTAURANT_TABLE_ID, state: room.authority })),
        );
        expect(snapshot).not.toBeNull();
        expect(tableStateHash(snapshot!.state)).toBe(tableStateHash(room.authority));
    });

    it('leaves a table that never proposes hashing exactly as before', () => {
        const plain = initialTableState('t', 'chess', HOST);
        const withEmpty: TableState = { ...plain, vetoes: [], vetoSpent: [] };
        expect(tableStateHash(withEmpty)).toBe(tableStateHash(plain));
    });
});

/** A planning checkpoint off a won day 1 — KitchenBot cooks, on the run golden's card. */
function wonDayCheckpoint(savedAt: number, tileset = 'TinyWoods'): RestaurantCheckpoint {
    const setup: KitchenSetup = {
        seed: 6,
        blueprintId: 'diner',
        menu: ['apple_slices', 'sitrus_sizzle'],
        chefs: [{ peer: HOST, species: '0001' }],
        assists: { patience: 3, speed: 0, burn: 0 },
        species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
        run: { dishes: ['apple_slices', 'sitrus_sizzle'], playlist: ['d1', 'd2'] },
    };
    const bot = new KitchenBot();
    let s = initKitchen(setup);
    while (s.phase !== 'ended') s = stepKitchen(s, bot.plan(s));
    s = stepKitchen(s, [{ h: { kind: 'next' } }]);
    return checkpointOf(s, { savedAt, palette: { tileset, variant: '0' }, names: { [HOST]: 'Ada' } })!;
}

describe('restaurant lobby — every start is a run (doc 45 §13, §17 "Amends R3")', () => {
    const chefs = [{ peer: HOST, species: '0001' }];

    it("carries the HOST's dish pool and playlist, so every reducer is handed the same run", () => {
        const run = { dishes: ['apple_slices', 'dream_juice'], playlist: ['a', 'b'] };
        const start = buildRestaurantStart(DINER, 1, chefs, DAY, run);
        expect(start.setup.run).toEqual({ ...run, remix: false });
        expect(start.setup.resume).toBeUndefined();
        // Over the wire and back, as a guest reads it.
        expect(parseRestaurantStart(JSON.parse(JSON.stringify(start)))).toEqual(start);
        expect(initKitchen(start.setup).run?.day).toBe(1);
    });

    it("Remix rides along; with no run facts it is one service", () => {
        const run = { dishes: RECIPES.filter(dish => dish.tier === 0).map(dish => dish.id), playlist: [...RESTAURANT_DAY_TRACKS] };
        expect(buildRestaurantStart({ ...DINER, run: { remix: true } }, 1, chefs, DAY, run).setup.run!.remix).toBe(true);
        expect(buildRestaurantStart(DINER, 1, chefs, DAY).setup.run).toBeUndefined();
    });

    it("Continue deals the checkpoint as the setup's resume — into that day's planning — and a bad one starts fresh", () => {
        const checkpoint = wonDayCheckpoint(1);
        const card: RestaurantConfig = { ...DINER, run: { resume: checkpoint as unknown as Record<string, unknown> } };
        const run = { dishes: ['apple_slices', 'sitrus_sizzle'], playlist: ['d1', 'd2'] };
        const start = buildRestaurantStart(card, 1, chefs, DAY, run);
        expect(start.setup.resume).toEqual(checkpoint);
        const state = initKitchen(start.setup);
        expect(state.phase).toBe('planning');
        expect(state.run!.day).toBe(2);

        const broken = buildRestaurantStart({ ...DINER, run: { resume: { ...checkpoint, day: 99 } } }, 1, chefs, DAY, run);
        expect(broken.setup.resume).toBeUndefined();
        expect(initKitchen(broken.setup).run!.day).toBe(1);
    });

    it("offers from the save's café: level from its stars, its prizes, its earned records on the playlist", () => {
        const record = {
            ...emptyRestaurantRecord(),
            xp: 9,
            dishes: ['wonder_gummi'],
            blueprints: ['terrace'],
            records: [RESTAURANT_RECORD_TRACKS[0]],
        };
        expect(unlocksOfRecord(record)).toEqual({
            level: 2,
            dishes: ['wonder_gummi'],
            blueprints: ['terrace'],
            playlist: [
                ...RESTAURANT_DAY_TRACKS,
                ...RESTAURANT_RADIO_TRACKS,
                ...RESTAURANT_FAVORITE_TRACKS,
                RESTAURANT_RECORD_TRACKS[0],
            ],
        });
    });

    it('lists checkpoints newest first, drops one that fails validation, and names its palette and cooks', () => {
        const older = wonDayCheckpoint(100);
        const newer = { ...older, runId: 'rnzz', savedAt: 200, palette: { tileset: 'NoSuchTileset', variant: '0' } };
        const entries = checkpointEntriesOf([older, { ...older, day: 0 }, newer], 'thunderwave-cave');
        expect(entries.map(entry => entry.runId)).toEqual(['rnzz', older.runId]);
        expect(entries[0].palette).toBe('thunderwave-cave');
        expect(entries[1].palette).toBe('tiny-woods');
        expect(entries[1]).toMatchObject({ day: 2, blueprintId: 'diner', cooks: ['Ada'] });
        expect(checkpointEntriesOf(undefined)).toEqual([]);
    });
});
