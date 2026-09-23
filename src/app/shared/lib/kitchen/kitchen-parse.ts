import { BALANCE } from '../../config/balance.config';
import { getItemDef } from '../../config/item-registry';
import { getDish } from '../../config/recipes.config';
import { BLUEPRINT_MAX_H, BLUEPRINT_MAX_W, getBlueprint } from '../../config/restaurant/blueprints';
import { compileKitchenGrid } from './kitchen-grid';
import type {
    Arrival,
    CellState,
    ChefState,
    CustomerMember,
    CustomerPhase,
    CustomerState,
    KitchenAssists,
    KitchenChefSeat,
    KitchenItem,
    KitchenItemKind,
    KitchenPhase,
    KitchenSetup,
    KitchenState,
    Order,
    ScoreState,
} from './kitchen-machine';
import type {
    CkByePayload,
    CkFramePayload,
    CkHelloPayload,
    CkHistPayload,
    CkHistReqPayload,
    CkIntentPayload,
    CkSnapPayload,
    CkSnapReqPayload,
    KitchenDir,
    KitchenHostInput,
    KitchenIntent,
    TickInput,
} from './kitchen-protocol';

/**
 * The café's parse gate (doc 45 §3.3) — `multiplayer/parse.ts`'s rules, for
 * the `ck*` channel, in its own file so the floor's gate is not touched:
 *
 * 1. A peer's bytes become a typed value here or they become `null`.
 *    Present-but-wrong is a refusal of the whole payload; absent is absent.
 * 2. Never throws — these run on a WebRTC message handler.
 *
 * A snapshot is the one payload that is a whole `KitchenState`, and the
 * reducer trusts its state completely, so `parseKitchenState` checks more
 * than shape: every item a chef, cell or container names exists and is
 * named exactly once (no dangling ids, no cycles for `destroy` to chase),
 * the cells are the blueprint's own stations, and every cell index is on
 * the grid. A forged snapshot is dropped, never stepped.
 *
 * Authority (who may send what) is not decided here — that is the session's
 * (the transport's peer id, the host's frame order).
 */

// ─── bounds ───

const MAX_ID_CHARS = 64;
const MAX_CELL = BLUEPRINT_MAX_W * BLUEPRINT_MAX_H;
const MAX_X = BLUEPRINT_MAX_W * BALANCE.restaurant.cellUnits;
const MAX_Y = BLUEPRINT_MAX_H * BALANCE.restaurant.cellUnits;
/** Longest service + countdown, in ticks, with room to spare. */
const MAX_TICK = 20 * 60 * BALANCE.restaurant.tickHz;
const MAX_SEQ = 2 ** 31 - 1;
/** One frame: four chefs pressing a few things in one tick, plus host inputs. */
const MAX_FRAME_INPUTS = 64;
const MAX_MENU = 8;
const MAX_ITEMS = 512;
const MAX_CUSTOMERS = 32;
const MAX_ARRIVALS = 256;
const MAX_ORDERS = 64;
const MAX_PATH = 128;
const MAX_HOLDS = 8;
const MAX_COUNT = 64;
const MAX_SPECIES = 64;

const RUN_ID = /^ck[0-9a-z]{1,8}$/;

// ─── primitives ───

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

function int(value: unknown, min: number, max: number): number | null {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
        ? value
        : null;
}

function id(value: unknown, max = MAX_ID_CHARS): string | null {
    return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
    return typeof value === 'string' && (allowed as readonly string[]).includes(value)
        ? (value as T)
        : null;
}

const flag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

function list<T>(value: unknown, max: number, parse: (entry: unknown) => T | null): T[] | null {
    if (!Array.isArray(value) || value.length > max) return null;
    const out: T[] = [];
    for (const entry of value) {
        const parsed = parse(entry);
        if (parsed === null) return null;
        out.push(parsed);
    }
    return out;
}

/** Absent → undefined; present-but-bad → null. */
function optional<T>(value: unknown, parse: (raw: unknown) => T | null): T | null | undefined {
    return value === undefined ? undefined : parse(value);
}

const bad = <T>(value: T | null | undefined): value is null => value === null;

const runId = (value: unknown): string | null =>
    typeof value === 'string' && RUN_ID.test(value) ? value : null;

const seq = (value: unknown): number | null => int(value, 0, MAX_SEQ);
const cell = (value: unknown): number | null => int(value, 0, MAX_CELL - 1);
const dir = (value: unknown): KitchenDir | null => int(value, 0, 8) as KitchenDir | null;
const dishId = (value: unknown): string | null => {
    const key = id(value);
    return key !== null && getDish(key) !== undefined ? key : null;
};
const itemKey = (value: unknown): string | null => {
    const key = id(value);
    return key !== null && getItemDef(key) !== undefined ? key : null;
};
const APPLIANCES = Object.keys(BALANCE.restaurant.appliances);
const appliance = (value: unknown): string | null => oneOf(value, APPLIANCES);

/** `Record<number, number>` keyed by chef index. */
function chefMap(value: unknown, parse: (raw: unknown) => number | null): Record<number, number> | null {
    if (!isRecord(value)) return null;
    const keys = Object.keys(value);
    if (keys.length > BALANCE.restaurant.maxChefs) return null;
    const out: Record<number, number> = {};
    for (const key of keys) {
        const c = int(Number(key), 0, BALANCE.restaurant.maxChefs - 1);
        if (c === null || String(c) !== key) return null;
        const parsed = parse(value[key]);
        if (parsed === null) return null;
        out[c] = parsed;
    }
    return out;
}

function unique<T>(values: readonly T[]): boolean {
    return new Set(values).size === values.length;
}

// ─── intents and frames ───

export function parseKitchenIntent(raw: unknown): KitchenIntent | null {
    if (!isRecord(raw)) return null;
    switch (raw['kind']) {
        case 'mv': {
            const d = dir(raw['d']);
            const x = int(raw['x'], 0, MAX_X);
            const y = int(raw['y'], 0, MAX_Y);
            return d === null || x === null || y === null ? null : { kind: 'mv', d, x, y };
        }
        case 'ia': {
            const c = cell(raw['c']);
            return c === null ? null : { kind: 'ia', c };
        }
        case 'wk': {
            const on = int(raw['on'], 0, 1) as 0 | 1 | null;
            const c = cell(raw['c']);
            return on === null || c === null ? null : { kind: 'wk', on, c };
        }
        default:
            return null;
    }
}

function parseHostInput(raw: unknown): KitchenHostInput | null {
    if (!isRecord(raw)) return null;
    const kind = raw['kind'];
    if (kind === 'park' || kind === 'resume' || kind === 'release') {
        const c = int(raw['c'], 0, BALANCE.restaurant.maxChefs - 1);
        return c === null ? null : { kind, c };
    }
    if (kind === 'hostChanged' || kind === 'handoff') {
        const to = id(raw['to']);
        return to === null ? null : { kind, to };
    }
    return null;
}

export function parseTickInput(raw: unknown): TickInput | null {
    if (!isRecord(raw)) return null;
    if ('h' in raw) {
        if (Object.keys(raw).length !== 1) return null;
        const h = parseHostInput(raw['h']);
        return h === null ? null : { h };
    }
    const c = int(raw['c'], 0, BALANCE.restaurant.maxChefs - 1);
    const q = seq(raw['q']);
    const i = parseKitchenIntent(raw['i']);
    return c === null || q === null || i === null ? null : { c, q, i };
}

export function parseCkIntent(raw: unknown): CkIntentPayload | null {
    if (!isRecord(raw)) return null;
    const run = runId(raw['run']);
    const from = int(raw['from'], 0, BALANCE.restaurant.maxChefs - 1);
    const q = int(raw['seq'], 1, MAX_SEQ);
    const i = parseKitchenIntent(raw['i']);
    return run === null || from === null || q === null || i === null
        ? null
        : { run, from, seq: q, i };
}

export function parseCkFrame(raw: unknown): CkFramePayload | null {
    if (!isRecord(raw)) return null;
    const run = runId(raw['run']);
    const s = seq(raw['s']);
    const t = int(raw['t'], 0, MAX_TICK);
    const inputs = list(raw['in'], MAX_FRAME_INPUTS, parseTickInput);
    const w = optional(raw['w'], v => chefMap(v, seq));
    const h = optional(raw['h'], v => int(v, 0, 2 ** 32 - 1));
    if (run === null || s === null || t === null || inputs === null || bad(w) || bad(h)) return null;
    const frame: CkFramePayload = { run, s, t, in: inputs };
    if (w !== undefined) frame.w = w;
    if (h !== undefined) frame.h = h;
    return frame;
}

export function parseCkHello(raw: unknown): CkHelloPayload | null {
    if (!isRecord(raw)) return null;
    const run = optional(raw['run'], runId);
    const s = optional(raw['s'], seq);
    const q = optional(raw['q'], seq);
    if (bad(run) || bad(s) || bad(q)) return null;
    const out: CkHelloPayload = {};
    if (run !== undefined) out.run = run;
    if (s !== undefined) out.s = s;
    if (q !== undefined) out.q = q;
    return out;
}

export function parseCkBye(raw: unknown): CkByePayload | null {
    if (!isRecord(raw)) return null;
    const run = optional(raw['run'], runId);
    if (bad(run)) return null;
    return run === undefined ? {} : { run };
}

export function parseCkSnapReq(raw: unknown): CkSnapReqPayload | null {
    if (!isRecord(raw)) return null;
    const run = runId(raw['run']);
    return run === null ? null : { run };
}

export function parseCkSnap(raw: unknown): CkSnapPayload | null {
    if (!isRecord(raw)) return null;
    const run = runId(raw['run']);
    const frameSeq = seq(raw['frameSeq']);
    const state = parseKitchenState(raw['state']);
    return run === null || frameSeq === null || state === null ? null : { run, frameSeq, state };
}

export function parseCkHistReq(raw: unknown): CkHistReqPayload | null {
    if (!isRecord(raw)) return null;
    const run = runId(raw['run']);
    const from = seq(raw['from']);
    return run === null || from === null ? null : { run, from };
}

export function parseCkHist(raw: unknown): CkHistPayload | null {
    if (!isRecord(raw)) return null;
    const run = runId(raw['run']);
    const frames = list(raw['frames'], BALANCE.restaurant.journalFrames, parseCkFrame);
    if (run === null || frames === null) return null;
    // A page is one service's frames, in order.
    if (frames.some((frame, i) => frame.run !== run || (i > 0 && frame.s !== frames[i - 1].s + 1))) {
        return null;
    }
    return { run, frames };
}

// ─── the lobby's start (§3.8) ───

function parseAssists(raw: unknown): KitchenAssists | null {
    if (!isRecord(raw)) return null;
    const a = BALANCE.restaurant.assist;
    const patience = int(raw['patience'], 0, a.patience.length - 1);
    const speed = int(raw['speed'], 0, a.speed.length - 1);
    const burn = int(raw['burn'], 0, a.burn.length - 1);
    return patience === null || speed === null || burn === null ? null : { patience, speed, burn };
}

function parseChefSeat(raw: unknown): KitchenChefSeat | null {
    if (!isRecord(raw)) return null;
    const peer = id(raw['peer']);
    const species = id(raw['species']);
    return peer === null || species === null ? null : { peer, species };
}

/** The machine's slice of the lobby's `start` payload. */
export function parseKitchenSetup(raw: unknown): KitchenSetup | null {
    if (!isRecord(raw)) return null;
    const seed = int(raw['seed'], -(2 ** 31), 2 ** 32 - 1);
    const blueprintId = id(raw['blueprintId']);
    const menu = list(raw['menu'], 5, dishId);
    const chefs = list(raw['chefs'], BALANCE.restaurant.maxChefs, parseChefSeat);
    const assists = optional(raw['assists'], parseAssists);
    const appliances = optional(raw['appliances'], v => list(v, APPLIANCES.length, appliance));
    const special = optional(raw['special'], dishId);
    const species = optional(raw['species'], v => list(v, MAX_SPECIES, id));
    const serviceSeconds = optional(raw['serviceSeconds'], v =>
        int(v, 30, BALANCE.restaurant.serviceSecondsMax),
    );
    const countdownSeconds = optional(raw['countdownSeconds'], v => int(v, 0, 10));
    if (
        seed === null ||
        blueprintId === null ||
        !getBlueprint(blueprintId) ||
        menu === null ||
        menu.length < 1 ||
        !unique(menu) ||
        chefs === null ||
        chefs.length < 1 ||
        !unique(chefs.map(chef => chef.peer)) ||
        bad(assists) ||
        bad(appliances) ||
        (appliances !== undefined && !unique(appliances)) ||
        bad(special) ||
        bad(species) ||
        bad(serviceSeconds) ||
        bad(countdownSeconds)
    ) {
        return null;
    }
    const setup: KitchenSetup = { seed, blueprintId, menu, chefs };
    if (assists !== undefined) setup.assists = assists;
    if (appliances !== undefined) setup.appliances = appliances;
    if (special !== undefined) setup.special = special;
    if (species !== undefined) setup.species = species;
    if (serviceSeconds !== undefined) setup.serviceSeconds = serviceSeconds;
    if (countdownSeconds !== undefined) setup.countdownSeconds = countdownSeconds;
    return setup;
}

// ─── the whole state (snapshots) ───

const PHASES: readonly KitchenPhase[] = ['countdown', 'service', 'lastOrders', 'ended'];
const ITEM_KINDS: readonly KitchenItemKind[] = ['ing', 'plate', 'pot', 'pan', 'bottle', 'mix', 'dirty'];
const CUSTOMER_PHASES: readonly CustomerPhase[] = [
    'queue', 'walking', 'waiting', 'ordered', 'eating', 'leaving',
];

const tick = (value: unknown): number | null => int(value, 0, MAX_TICK);
const count = (value: unknown): number | null => int(value, 0, MAX_COUNT);
const itemRef = (value: unknown): number | null => int(value, 1, MAX_SEQ);
const posX = (value: unknown): number | null => int(value, 0, MAX_X);
const posY = (value: unknown): number | null => int(value, 0, MAX_Y);
const money = (value: unknown): number | null => int(value, 0, 10_000_000);

function parseChef(raw: unknown, cells: number): ChefState | null {
    if (!isRecord(raw)) return null;
    const peer = id(raw['peer']);
    const species = id(raw['species']);
    const x = posX(raw['x']);
    const y = posY(raw['y']);
    const face = dir(raw['face']);
    const move = dir(raw['move']);
    const held = int(raw['held'], -1, MAX_SEQ);
    const work = int(raw['work'], -1, cells - 1);
    const parked = flag(raw['parked']);
    const bonk = int(raw['bonk'], 0, MAX_SEQ);
    if (
        peer === null || species === null || x === null || y === null || face === null ||
        move === null || held === null || work === null || parked === null || bonk === null
    ) {
        return null;
    }
    return { peer, species, x, y, face, move, held, work, parked, bonk };
}

function parseCell(raw: unknown, chefs: number): CellState | null {
    if (!isRecord(raw)) return null;
    const c = cell(raw['c']);
    const holds = list(raw['holds'], MAX_HOLDS, itemRef);
    const n = count(raw['count']);
    const progress = tick(raw['progress']);
    const worker = int(raw['worker'], -1, chefs - 1);
    if (c === null || holds === null || n === null || progress === null || worker === null) return null;
    return { c, holds, count: n, progress, worker };
}

function parseItem(raw: unknown): KitchenItem | null {
    if (!isRecord(raw)) return null;
    const itemId = itemRef(raw['id']);
    const kind = oneOf(raw['kind'], ITEM_KINDS);
    const progress = tick(raw['progress']);
    const key = optional(raw['itemId'], itemKey);
    const via = optional(raw['via'], v => list(v, 4, p => oneOf(p, ['chop'] as const)));
    const contents = optional(raw['contents'], v => list(v, MAX_HOLDS, itemRef));
    const vessel = optional(raw['vessel'], v => oneOf(v, ['pot', 'pan', 'press'] as const));
    const burnt = optional(raw['burnt'], flag);
    const n = optional(raw['count'], count);
    if (
        itemId === null || kind === null || progress === null || bad(key) || bad(via) ||
        bad(contents) || bad(vessel) || bad(burnt) || bad(n)
    ) {
        return null;
    }
    const item: KitchenItem = { id: itemId, kind, progress };
    if (key !== undefined) item.itemId = key;
    if (via !== undefined) item.via = via;
    if (contents !== undefined) item.contents = contents;
    if (vessel !== undefined) item.vessel = vessel;
    if (burnt !== undefined) item.burnt = burnt;
    if (n !== undefined) item.count = n;
    return item;
}

function parseMember(raw: unknown, menu: readonly string[]): CustomerMember | null {
    if (!isRecord(raw)) return null;
    const species = id(raw['species']);
    const dish = oneOf(raw['dish'], menu);
    const x = posX(raw['x']);
    const y = posY(raw['y']);
    const path = list(raw['path'], MAX_PATH, cell);
    const seat = int(raw['seat'], -1, MAX_CELL - 1);
    if (species === null || dish === null || x === null || y === null || path === null || seat === null) {
        return null;
    }
    return { species, dish, x, y, path, seat };
}

function parseCustomer(raw: unknown, menu: readonly string[], tables: number): CustomerState | null {
    if (!isRecord(raw)) return null;
    const groupId = itemRef(raw['id']);
    const phase = oneOf(raw['phase'], CUSTOMER_PHASES);
    const members = list(raw['members'], 2, m => parseMember(m, menu));
    const table = int(raw['table'], -1, tables - 1);
    const patience = tick(raw['patience']);
    const patienceMax = tick(raw['patienceMax']);
    const timer = tick(raw['timer']);
    const angry = flag(raw['angry']);
    if (
        groupId === null || phase === null || members === null || members.length < 1 ||
        table === null || patience === null || patienceMax === null || timer === null || angry === null
    ) {
        return null;
    }
    return { id: groupId, phase, members, table, patience, patienceMax, timer, angry };
}

function parseArrival(raw: unknown, menu: readonly string[]): Arrival | null {
    if (!isRecord(raw)) return null;
    const t = tick(raw['tick']);
    const size = int(raw['size'], 1, 2);
    const species = list(raw['species'], 2, id);
    const order = list(raw['order'], 2, v => oneOf(v, menu));
    if (t === null || size === null || species === null || order === null) return null;
    if (species.length !== size || order.length !== size) return null;
    return { tick: t, size, species, order };
}

function parseOrder(raw: unknown, menu: readonly string[], stations: number): Order | null {
    if (!isRecord(raw)) return null;
    const orderId = itemRef(raw['id']);
    const group = itemRef(raw['group']);
    const table = int(raw['table'], 0, stations - 1);
    const dish = oneOf(raw['dish'], menu);
    const placed = tick(raw['placed']);
    const served = flag(raw['served']);
    const pay = money(raw['pay']);
    const tip = money(raw['tip']);
    if (
        orderId === null || group === null || table === null || dish === null ||
        placed === null || served === null || pay === null || tip === null
    ) {
        return null;
    }
    return { id: orderId, group, table, dish, placed, served, pay, tip };
}

function parseScore(raw: unknown, menu: readonly string[]): ScoreState | null {
    if (!isRecord(raw)) return null;
    const r = BALANCE.restaurant;
    const takings = money(raw['takings']);
    const tips = money(raw['tips']);
    const combo = int(raw['combo'], r.comboStartTenths, r.comboMaxTenths);
    const bestCombo = int(raw['bestCombo'], r.comboStartTenths, r.comboMaxTenths);
    const served = int(raw['served'], 0, MAX_SEQ);
    const lost = int(raw['lost'], 0, MAX_SEQ);
    const burnt = int(raw['burnt'], 0, MAX_SEQ);
    const stars = int(raw['stars'], 0, 3);
    const rawPerDish = raw['perDish'];
    if (!isRecord(rawPerDish) || Object.keys(rawPerDish).some(key => !menu.includes(key))) return null;
    const perDish: Record<string, number> = {};
    for (const key of Object.keys(rawPerDish)) {
        const n = int(rawPerDish[key], 0, MAX_SEQ);
        if (n === null) return null;
        perDish[key] = n;
    }
    if (
        takings === null || tips === null || combo === null || bestCombo === null ||
        served === null || lost === null || burnt === null || stars === null
    ) {
        return null;
    }
    return { takings, tips, combo, bestCombo, served, lost, burnt, perDish, stars };
}

function parseClock(raw: unknown): KitchenState['clock'] | null {
    if (!isRecord(raw)) return null;
    const start = tick(raw['start']);
    const lastOrders = tick(raw['lastOrders']);
    const end = tick(raw['end']);
    if (start === null || lastOrders === null || end === null) return null;
    if (!(start <= lastOrders && lastOrders <= end)) return null;
    return { start, lastOrders, end };
}

/** A whole `KitchenState` from a snapshot, or null. See the header for what beyond shape it checks. */
export function parseKitchenState(raw: unknown): KitchenState | null {
    try {
        return parseStateUnsafe(raw);
    } catch {
        return null;
    }
}

function parseStateUnsafe(raw: unknown): KitchenState | null {
    if (!isRecord(raw)) return null;
    const blueprintId = id(raw['blueprintId']);
    const menu = list(raw['menu'], MAX_MENU, dishId);
    const appliances = list(raw['appliances'], APPLIANCES.length, appliance);
    if (blueprintId === null || !getBlueprint(blueprintId) || menu === null || appliances === null) {
        return null;
    }
    if (!unique(menu) || !unique(appliances)) return null;
    const grid = compileKitchenGrid(blueprintId, appliances, menu);
    const stations = grid.stations.length;

    const tickNow = tick(raw['tick']);
    const rng = int(raw['rng'], -(2 ** 31), 2 ** 31 - 1);
    const phase = oneOf(raw['phase'], PHASES);
    const special = raw['special'] === '' ? '' : oneOf(raw['special'], menu);
    const assists = parseAssists(raw['assists']);
    const clock = parseClock(raw['clock']);
    const chefs = list(raw['chefs'], BALANCE.restaurant.maxChefs, c => parseChef(c, MAX_CELL));
    if (
        tickNow === null || rng === null || phase === null || special === null ||
        assists === null || clock === null || chefs === null || chefs.length < 1
    ) {
        return null;
    }
    const cells = list(raw['cells'], stations, c => parseCell(c, chefs.length));
    if (cells === null || cells.length !== stations) return null;
    if (cells.some((c, i) => c.c !== grid.stations[i].c)) return null;

    const rawItems = raw['items'];
    if (!isRecord(rawItems) || Object.keys(rawItems).length > MAX_ITEMS) return null;
    const items: Record<number, KitchenItem> = {};
    for (const key of Object.keys(rawItems)) {
        const item = parseItem(rawItems[key]);
        if (item === null || String(item.id) !== key) return null;
        items[item.id] = item;
    }

    const tables = stations;
    const customers = list(raw['customers'], MAX_CUSTOMERS, c => parseCustomer(c, menu, tables));
    const schedule = list(raw['schedule'], MAX_ARRIVALS, a => parseArrival(a, menu));
    const orders = list(raw['orders'], MAX_ORDERS, o => parseOrder(o, menu, stations));
    const score = parseScore(raw['score'], menu);
    const seen = chefMap(raw['seen'], seq);
    const nextId = int(raw['nextId'], 1, MAX_SEQ);
    if (customers === null || schedule === null || orders === null || score === null || seen === null) {
        return null;
    }
    const nextArrival = int(raw['nextArrival'], 0, schedule.length);
    if (nextArrival === null || nextId === null) return null;

    // ── referential integrity: the reducer dereferences all of these ──
    const cellOk = (c: number) => c >= 0 && c < grid.w * grid.h;
    const isTable = (t: number) => t === -1 || grid.stations[t]?.kind === 'table';
    const isWorkable = (c: number) => c === -1 || grid.stationAt[c] >= 0;
    if (chefs.some(chef => !isWorkable(chef.work) || chef.x > grid.w * 256 || chef.y > grid.h * 256)) {
        return null;
    }
    if (customers.some(g => !isTable(g.table))) return null;
    if (customers.some(g => g.members.some(m => !m.path.every(cellOk) || (m.seat !== -1 && !cellOk(m.seat))))) {
        return null;
    }
    if (orders.some(o => grid.stations[o.table]?.kind !== 'table')) return null;
    if (Object.keys(seen).some(key => Number(key) >= chefs.length)) return null;

    const refs: number[] = [
        ...chefs.map(chef => chef.held).filter(held => held >= 0),
        ...cells.flatMap(c => c.holds),
        ...Object.values(items).flatMap(item => item.contents ?? []),
    ];
    if (!unique(refs) || refs.some(ref => !items[ref])) return null;
    if (Object.values(items).some(item => item.id >= nextId)) return null;

    return {
        tick: tickNow,
        rng,
        phase,
        blueprintId,
        menu,
        appliances,
        special,
        assists,
        clock,
        chefs,
        cells,
        items,
        customers,
        schedule,
        nextArrival,
        orders,
        score,
        seen,
        nextId,
    };
}
