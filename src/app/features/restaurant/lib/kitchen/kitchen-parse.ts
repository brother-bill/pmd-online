import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { getDish, isKitchenIngredient } from '../../../../shared/config/cafe/recipes.config';
import { BLUEPRINT_MAX_H, BLUEPRINT_MAX_W, getBlueprint } from '../../config/restaurant/blueprints';
import type { DayModifierKind } from '../../config/restaurant/days.config';
import { DAY_MODIFIER_KINDS, RUN_DAYS } from '../../config/restaurant/days.config';
import { compileKitchenGrid } from './kitchen-grid';
import type { KitchenLayout } from './kitchen-layout';
import { validateLayout } from './kitchen-layout-validator';
import type {
    Arrival,
    CellState,
    ChefState,
    CustomerMember,
    CustomerPhase,
    CustomerState,
    GuestRecord,
    GuestStage,
    KitchenAssists,
    KitchenChefSeat,
    KitchenItem,
    KitchenItemKind,
    KitchenPhase,
    KitchenRunSetup,
    KitchenSetup,
    KitchenState,
    Order,
    ScoreState,
    ScoreTally,
} from './kitchen-machine';
import { cookMenu } from './kitchen-machine';
import type { DayToday, Puddle, RadioState, RunState, RunStatus } from './kitchen-run';
import type { DayResult } from './kitchen-run';
import type { RestaurantCheckpoint } from './kitchen-run';
import { runIdOf, UPGRADE_IDS, upgradeMax } from './kitchen-run';
import { cafeNameOf } from './cafe-sign';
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
import type { StrokeDir, StrokeState } from './kitchen-work';
import { STROKE_GAP_MAX, STROKE_QUARTERS } from './kitchen-work';
import { isRecord } from '../../../../shared/lib/util/is-record';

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
 * the grid. A forged snapshot is dropped, never stepped. A run's layout is
 * re-validated with `validateLayout`, exactly as the reducer checks the
 * host's `layout` input and a checkpoint is checked on load (§13.4).
 *
 * Authority (who may send what) is not decided here — that is the session's
 * (the transport's peer id, the host's frame order).
 */

// ─── bounds ───

const MAX_ID_CHARS = 64;
const MAX_CELL = BLUEPRINT_MAX_W * BLUEPRINT_MAX_H;
const MAX_X = BLUEPRINT_MAX_W * BALANCE.restaurant.cellUnits;
const MAX_Y = BLUEPRINT_MAX_H * BALANCE.restaurant.cellUnits;
/** Longest service + countdown, in ticks, with room to spare — the bound on every DURATION. */
const MAX_TICK = 20 * 60 * BALANCE.restaurant.tickHz;
/**
 * The bound on an ABSOLUTE tick. A run's planning phase has no timer (§13.3)
 * and its clock keeps counting, so the clock is bounded like a seq.
 */
const MAX_AT = 2 ** 31 - 1;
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
/** A Zosma café order id, as the relay assigns it (`CafeOrderIdSchema`'s pattern). */
const GUEST_ORDER_ID = /^[A-Za-z0-9_-]{1,16}$/;
/** Guests one service remembers (doc 75 §3.5): far past a four-minute service's door. */
const MAX_GUESTS = BALANCE.restaurant.guestsMax;
/** A dev-spawned group (#4264 item 13): one or two, as every customer group is. */
const DEV_SPAWN_MAX = 2;
/** A run's id (§16.6) — distinct from the per-service `ck` id. */
const RESTAURANT_RUN_ID = /^rn[0-9a-z]{1,8}$/;
const MAX_UNLOCKED_DISHES = 32;
const MAX_OUTAGES = 16;
const MAX_SPILLS = 256;
const MAX_VESSELS = 16;
const MAX_NAME_CHARS = 64;

// ─── primitives ───

function int(value: unknown, min: number, max: number): number | null {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
        ? value
        : null;
}

function id(value: unknown, max = MAX_ID_CHARS): string | null {
    return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

/** Free text a person typed (a café's name): a string, possibly empty, bounded. Its rules are the reducer's. */
function text(value: unknown): string | null {
    return typeof value === 'string' && value.length <= MAX_NAME_CHARS ? value : null;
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

const guestOrderId = (value: unknown): string | null =>
    typeof value === 'string' && GUEST_ORDER_ID.test(value) ? value : null;

const seq = (value: unknown): number | null => int(value, 0, MAX_SEQ);
const cell = (value: unknown): number | null => int(value, 0, MAX_CELL - 1);
const dir = (value: unknown): KitchenDir | null => int(value, 0, 8) as KitchenDir | null;
/** A chop stroke's direction: up (1) or down (5) only. */
const strokeDir = (value: unknown): StrokeDir | null => (value === 1 || value === 5 ? value : null);
const dishId = (value: unknown): string | null => {
    const key = id(value);
    return key !== null && getDish(key) !== undefined ? key : null;
};
const itemKey = (value: unknown): string | null => {
    const key = id(value);
    return key !== null && (getItemDef(key) !== undefined || isKitchenIngredient(key)) ? key : null;
};
const appliance = (value: unknown): string | null => oneOf(value, UPGRADE_IDS);
/** A timed dish's doneness band — or how many bands off a serve was: 0–2. */
const band = (value: unknown): number | null => int(value, 0, 2);
/** Most upgrades one run can own: one of each, but for the capped rows. */
const MAX_UPGRADES = UPGRADE_IDS.reduce((sum, u) => sum + upgradeMax(u), 0);

/** A run's upgrades: known ids, each at most its row's `max` times (§15.1). */
function upgradeList(value: unknown): string[] | null {
    const out = list(value, MAX_UPGRADES, appliance);
    if (out === null) return null;
    return UPGRADE_IDS.every(u => out.filter(v => v === u).length <= upgradeMax(u)) ? out : null;
}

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
            if (d === null || x === null || y === null) return null;
            const intent: KitchenIntent & { kind: 'mv' } = { kind: 'mv', d, x, y };
            if (raw['f'] !== undefined) {
                const f = dir(raw['f']);
                if (f === null || f === 0) return null;
                intent.f = f;
            }
            // A sprint is a walk's (`r: 1`); a stop that claims one is malformed.
            if (raw['r'] !== undefined) {
                if (raw['r'] !== 1 || d === 0) return null;
                intent.r = 1;
            }
            return intent;
        }
        case 'ia': {
            const c = cell(raw['c']);
            return c === null ? null : { kind: 'ia', c };
        }
        case 'wk': {
            const on = int(raw['on'], 0, 2) as 0 | 1 | 2 | null;
            const c = cell(raw['c']);
            return on === null || c === null ? null : { kind: 'wk', on, c };
        }
        case 'st': {
            const c = cell(raw['c']);
            const d = strokeDir(raw['d']);
            const g = int(raw['g'], 0, STROKE_GAP_MAX);
            return c === null || d === null || g === null ? null : { kind: 'st', c, d, g };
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
    // ── the run's (§16.6): shape here, the RULES in the reducer ──
    switch (kind) {
        case 'buy': {
            const u = appliance(raw['u']);
            return u === null ? null : { kind, u };
        }
        case 'layout': {
            const layout = parseLayout(raw);
            return layout === null ? null : { kind, rows: layout.rows, vessels: layout.vessels };
        }
        case 'menu': {
            const add = optional(raw['add'], dishId);
            const drop = optional(raw['drop'], dishId);
            if (bad(add) || bad(drop) || (add === undefined && drop === undefined)) return null;
            const out: { kind: 'menu'; add?: string; drop?: string } = { kind };
            if (add !== undefined) out.add = add;
            if (drop !== undefined) out.drop = drop;
            return out;
        }
        case 'radio': {
            const at = int(raw['at'], 0, BALANCE.restaurant.run.playlistMax);
            return at === null ? null : { kind, at };
        }
        case 'sign': {
            const name = text(raw['name']);
            return name === null ? null : { kind, name };
        }
        case 'open': {
            const roster = list(raw['roster'], BALANCE.restaurant.maxChefs, parseChefSeat);
            if (roster === null || roster.length < 1 || !unique(roster.map(seat => seat.peer))) return null;
            return { kind, roster };
        }
        case 'next':
        case 'retire':
            return { kind };
        case 'paused': {
            const on = int(raw['on'], 0, 1) as 0 | 1 | null;
            return on === null ? null : { kind, on };
        }
        // ── the Zosma café's guests (doc 75 §3.5) ──
        case 'guest': {
            const o = guestOrderId(raw['o']);
            const dish = dishId(raw['dish']);
            const sp = id(raw['sp']);
            return o === null || dish === null || sp === null ? null : { kind, o, dish, sp };
        }
        case 'guestGone': {
            const o = guestOrderId(raw['o']);
            return o === null ? null : { kind, o };
        }
        // ── Dev tools → Café (#4264 item 13) ──
        case 'devSpawn': {
            // One or two members, each a known dish or '' for the kitchen's pick.
            const order = list(raw['order'], DEV_SPAWN_MAX, entry => (entry === '' ? '' : dishId(entry)));
            return order === null || order.length < 1 ? null : { kind, order };
        }
        case 'devClose':
            return { kind };
        default:
            return null;
    }
}

/** A layout's shape (§15.2): rows of the room, and the pot or pan on each stove. */
function parseLayout(raw: unknown): KitchenLayout | null {
    if (!isRecord(raw)) return null;
    const rows = list(raw['rows'], BLUEPRINT_MAX_H, row =>
        typeof row === 'string' && row.length > 0 && row.length <= BLUEPRINT_MAX_W ? row : null,
    );
    const rawVessels = raw['vessels'];
    if (rows === null || !isRecord(rawVessels) || Object.keys(rawVessels).length > MAX_VESSELS) return null;
    const vessels: Record<string, 'pot' | 'pan'> = {};
    for (const key of Object.keys(rawVessels)) {
        const vessel = oneOf(rawVessels[key], ['pot', 'pan'] as const);
        if (!/^\d{1,2},\d{1,2}$/.test(key) || vessel === null) return null;
        vessels[key] = vessel;
    }
    return { rows, vessels };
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
    // A capability, not a promise: anything but 1 reads as an older build.
    if (raw['sp'] === 1) out.sp = 1;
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

function parseRunSetup(raw: unknown): KitchenRunSetup | null {
    if (!isRecord(raw)) return null;
    const remix = optional(raw['remix'], flag);
    const dishes = optional(raw['dishes'], v => list(v, MAX_UNLOCKED_DISHES, dishId));
    const playlist = optional(raw['playlist'], v => list(v, BALANCE.restaurant.run.playlistMax, id));
    const sign = optional(raw['sign'], text);
    if (bad(remix) || bad(dishes) || bad(playlist) || bad(sign)) return null;
    const out: KitchenRunSetup = {};
    if (remix !== undefined) out.remix = remix;
    if (dishes !== undefined) out.dishes = dishes;
    if (playlist !== undefined) out.playlist = playlist;
    if (sign !== undefined) out.sign = sign;
    return out;
}

/** The machine's slice of the lobby's `start` payload. */
export function parseKitchenSetup(raw: unknown): KitchenSetup | null {
    if (!isRecord(raw)) return null;
    const seed = int(raw['seed'], -(2 ** 31), 2 ** 32 - 1);
    const blueprintId = id(raw['blueprintId']);
    const menu = list(raw['menu'], 5, dishId);
    const chefs = list(raw['chefs'], BALANCE.restaurant.maxChefs, parseChefSeat);
    const assists = optional(raw['assists'], parseAssists);
    const appliances = optional(raw['appliances'], upgradeList);
    const special = optional(raw['special'], dishId);
    const species = optional(raw['species'], v => list(v, MAX_SPECIES, id));
    const serviceSeconds = optional(raw['serviceSeconds'], v =>
        int(v, BALANCE.restaurant.serviceSecondsFloor, BALANCE.restaurant.serviceSecondsMax),
    );
    const countdownSeconds = optional(raw['countdownSeconds'], v => int(v, 0, 10));
    const run = optional(raw['run'], parseRunSetup);
    const resume = optional(raw['resume'], parseRestaurantCheckpoint);
    if (bad(run) || bad(resume)) return null;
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
    if (run !== undefined) setup.run = run;
    if (resume !== undefined) setup.resume = resume;
    return setup;
}

// ─── the run (§13.4, §16.6) ───

function parseDayResult(raw: unknown): DayResult | null {
    if (!isRecord(raw)) return null;
    const day = int(raw['day'], 1, RUN_DAYS);
    const takings = money(raw['takings']);
    const served = int(raw['served'], 0, MAX_SEQ);
    const lost = int(raw['lost'], 0, MAX_SEQ);
    const limit = int(raw['limit'], 0, MAX_SEQ);
    const stars = int(raw['stars'], 0, 3);
    const mods = list(raw['mods'], DAY_MODIFIER_KINDS.length, v => oneOf<DayModifierKind>(v, DAY_MODIFIER_KINDS));
    if (
        day === null || takings === null || served === null || lost === null ||
        limit === null || stars === null || mods === null
    ) {
        return null;
    }
    return { day, takings, served, lost, limit, stars, mods };
}

/** A ledger is one row per day played, days 1, 2, 3… in order. */
function parseLedger(raw: unknown): DayResult[] | null {
    const ledger = list(raw, RUN_DAYS, parseDayResult);
    return ledger !== null && ledger.every((row, i) => row.day === i + 1) ? ledger : null;
}

function parseRadio(raw: unknown): RadioState | null {
    if (!isRecord(raw)) return null;
    const playlist = list(raw['playlist'], BALANCE.restaurant.run.playlistMax, id);
    if (playlist === null) return null;
    const at = int(raw['at'], 0, playlist.length);
    return at === null ? null : { playlist, at };
}

const pal = (raw: unknown): { tileset: string; variant: string } | null => {
    if (!isRecord(raw)) return null;
    const tileset = id(raw['tileset']);
    const variant = id(raw['variant']);
    return tileset === null || variant === null ? null : { tileset, variant };
};

function parseCook(raw: unknown): { peer: string; name: string; species: string } | null {
    if (!isRecord(raw)) return null;
    const peer = id(raw['peer']);
    const name = id(raw['name'], MAX_NAME_CHARS);
    const species = id(raw['species']);
    return peer === null || name === null || species === null ? null : { peer, name, species };
}

/**
 * A checkpoint off a save or out of a `start` (§13.4), re-validated in full —
 * known `v`, known upgrade and dish ids, a day within 1–10 that follows its
 * ledger, and a layout `validateLayout` accepts. One that fails is dropped
 * whole (the caller toasts), never half-loaded.
 */
export function parseRestaurantCheckpoint(raw: unknown): RestaurantCheckpoint | null {
    try {
        return parseCheckpointUnsafe(raw);
    } catch {
        return null;
    }
}

function parseCheckpointUnsafe(raw: unknown): RestaurantCheckpoint | null {
    if (!isRecord(raw) || raw['v'] !== 1) return null;
    const runId = typeof raw['runId'] === 'string' && RESTAURANT_RUN_ID.test(raw['runId']) ? raw['runId'] : null;
    const day = int(raw['day'], 1, RUN_DAYS);
    const savedAt = int(raw['savedAt'], 0, Number.MAX_SAFE_INTEGER);
    const remix = flag(raw['remix']);
    const blueprintId = id(raw['blueprintId']);
    const blueprint = blueprintId === null ? undefined : getBlueprint(blueprintId);
    const palette = pal(raw['palette']);
    const layout = parseLayout(raw['layout']);
    const menu = list(raw['menu'], BALANCE.restaurant.run.menuMax, dishId);
    const upgrades = upgradeList(raw['upgrades']);
    const till = money(raw['till']);
    const radio = parseRadio(raw['radio']);
    const assists = parseAssists(raw['assists']);
    const rng = int(raw['rng'], -(2 ** 31), 2 ** 31 - 1);
    const ledger = parseLedger(raw['ledger']);
    const cooks = list(raw['cooks'], BALANCE.restaurant.maxChefs, parseCook);
    if (
        runId === null || day === null || savedAt === null || remix === null || !blueprint ||
        palette === null || layout === null || menu === null || menu.length < 1 || !unique(menu) ||
        upgrades === null || till === null || radio === null || assists === null || rng === null ||
        ledger === null || cooks === null
    ) {
        return null;
    }
    // The day to play next follows the days played.
    if (ledger.length !== day - 1) return null;
    if (!validateLayout(blueprint, layout, menu, upgrades).ok) return null;
    return {
        v: 1,
        runId,
        day,
        savedAt,
        remix,
        blueprintId: blueprint.id,
        palette,
        layout,
        menu,
        upgrades,
        till,
        radio,
        assists,
        rng,
        ledger,
        cooks,
    };
}

function parseToday(raw: unknown, cells: number): DayToday | null {
    if (!isRecord(raw)) return null;
    const outages = list(raw['outages'], MAX_OUTAGES * 2, at);
    const spills = list(raw['spills'], MAX_SPILLS * 2, v => int(v, 0, MAX_AT));
    const nextSpill = int(raw['nextSpill'], 0, MAX_SPILLS);
    const short = raw['short'] === '' ? '' : itemKey(raw['short']);
    const restockAt = at(raw['restockAt']);
    const restock = count(raw['restock']);
    const request = raw['request'] === '' ? '' : dishId(raw['request']);
    if (
        outages === null || outages.length % 2 !== 0 || spills === null || spills.length % 2 !== 0 ||
        nextSpill === null || nextSpill * 2 > spills.length || short === null || restockAt === null ||
        restock === null || request === null
    ) {
        return null;
    }
    // Every other `spills` entry is a cell the puddle lands on.
    if (spills.some((v, i) => i % 2 === 1 && v >= cells)) return null;
    return { outages, spills, nextSpill, short, restockAt, restock, request };
}

const RUN_STATUSES: readonly RunStatus[] = ['on', 'lost', 'complete', 'retired'];

function parseRun(raw: unknown, cells: number): RunState | null {
    if (!isRecord(raw)) return null;
    const runId = typeof raw['id'] === 'string' && RESTAURANT_RUN_ID.test(raw['id']) ? raw['id'] : null;
    const seed = int(raw['seed'], -(2 ** 31), 2 ** 31 - 1);
    const day = int(raw['day'], 1, RUN_DAYS);
    const remix = flag(raw['remix']);
    const till = money(raw['till']);
    const ledger = parseLedger(raw['ledger']);
    const status = oneOf(raw['status'], RUN_STATUSES);
    const dishes = list(raw['dishes'], MAX_UNLOCKED_DISHES, dishId);
    const species = list(raw['species'], MAX_SPECIES, id);
    const menuDone = flag(raw['menuDone']);
    const today = optional(raw['today'], v => parseToday(v, cells));
    // Only a name the reducer itself could have hung (R18) — the state is trusted once parsed.
    const sign = optional(raw['sign'], v => cafeNameOf(v) ?? null);
    if (
        runId === null || seed === null || day === null || remix === null || till === null ||
        ledger === null || status === null || dishes === null || species === null ||
        menuDone === null || bad(today) || bad(sign)
    ) {
        return null;
    }
    if (runIdOf(seed) !== runId) return null;
    const out: RunState = { id: runId, seed, day, remix, till, ledger, status, dishes, species, menuDone };
    if (today !== undefined) out.today = today;
    if (sign !== undefined) out.sign = sign;
    return out;
}

function parsePuddle(raw: unknown): Puddle | null {
    if (!isRecord(raw)) return null;
    const c = cell(raw['c']);
    const dry = at(raw['dry']);
    const mop = tick(raw['mop']);
    return c === null || dry === null || mop === null ? null : { c, dry, mop };
}

// ─── the whole state (snapshots) ───

const PHASES: readonly KitchenPhase[] = ['countdown', 'service', 'lastOrders', 'ended', 'planning', 'over'];
const ITEM_KINDS: readonly KitchenItemKind[] = ['ing', 'plate', 'pot', 'pan', 'bottle', 'mix', 'dirty', 'mop'];
const CUSTOMER_PHASES: readonly CustomerPhase[] = [
    'queue', 'walking', 'waiting', 'ordered', 'eating', 'leaving',
];

/** A duration in ticks. */
const tick = (value: unknown): number | null => int(value, 0, MAX_TICK);
/** A point in time, in ticks. */
const at = (value: unknown): number | null => int(value, 0, MAX_AT);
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
    const stroke = optional(raw['stroke'], parseStroke);
    // Sprinting is a walk's: present only as 1, and only on a moving chef.
    const run = raw['run'] === undefined ? undefined : raw['run'] === 1 && move !== 0 ? 1 : null;
    if (
        peer === null || species === null || x === null || y === null || face === null ||
        move === null || held === null || work === null || parked === null || bonk === null ||
        bad(stroke) || run === null
    ) {
        return null;
    }
    const chef: ChefState = { peer, species, x, y, face, move, held, work, parked, bonk };
    if (run === 1) chef.run = 1;
    // A knife is only ever in the hand of a chef at a board.
    if (stroke !== undefined) {
        if (work < 0) return null;
        chef.stroke = stroke;
    }
    return chef;
}

/** The knife (§16.2, `kitchen-work.ts`): a queue no deeper than the cap allows. */
function parseStroke(raw: unknown): StrokeState | null {
    if (!isRecord(raw)) return null;
    const grip = int(raw['grip'], 0, 1) as 0 | 1 | null;
    const d = raw['d'] === 0 ? 0 : strokeDir(raw['d']);
    const g = int(raw['g'], -1, STROKE_GAP_MAX);
    const last = int(raw['at'], -1, MAX_AT);
    const quarters = (value: unknown): number | null =>
        value === STROKE_QUARTERS || value === BALANCE.restaurant.grooveQuarters ? (value as number) : null;
    const q = list(raw['q'], BALANCE.restaurant.strokeQueueMax + 1, quarters);
    if (grip === null || d === null || g === null || last === null || q === null) return null;
    return { grip, d, g, at: last, q };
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
    const done = optional(raw['done'], band);
    if (
        itemId === null || kind === null || progress === null || bad(key) || bad(via) ||
        bad(contents) || bad(vessel) || bad(burnt) || bad(n) || bad(done)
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
    if (done !== undefined) item.done = done;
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
    const change = optional(raw['change'], v => {
        if (!isRecord(v)) return null;
        const to = oneOf(v['dish'], menu);
        const after = tick(v['after']);
        return to === null || after === null ? null : { dish: to, after };
    });
    const next = optional(raw['next'], v => oneOf(v, menu));
    const fallback = optional(raw['fallback'], v => oneOf(v, menu));
    if (
        species === null || dish === null || x === null || y === null || path === null || seat === null ||
        bad(change) || bad(next) || bad(fallback)
    ) {
        return null;
    }
    const member: CustomerMember = { species, dish, x, y, path, seat };
    if (change !== undefined) member.change = change;
    if (next !== undefined) member.next = next;
    if (fallback !== undefined) member.fallback = fallback;
    return member;
}

/** An optional `true` marker: absent, or exactly `true`. */
const marker = (value: unknown): true | null => (value === true ? true : null);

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
    const critic = optional(raw['critic'], marker);
    const rush = optional(raw['rush'], marker);
    const course = optional(raw['course'], v => (v === 2 ? (2 as const) : null));
    const guest = optional(raw['guest'], guestOrderId);
    if (
        groupId === null || phase === null || members === null || members.length < 1 ||
        table === null || patience === null || patienceMax === null || timer === null || angry === null ||
        bad(critic) || bad(rush) || bad(course) || bad(guest)
    ) {
        return null;
    }
    const group: CustomerState = { id: groupId, phase, members, table, patience, patienceMax, timer, angry };
    if (critic !== undefined) group.critic = critic;
    if (rush !== undefined) group.rush = rush;
    if (course !== undefined) group.course = course;
    if (guest !== undefined) group.guest = guest;
    return group;
}

function parseArrival(raw: unknown, menu: readonly string[]): Arrival | null {
    if (!isRecord(raw)) return null;
    const t = at(raw['tick']);
    const size = int(raw['size'], 1, 2);
    const species = list(raw['species'], 2, id);
    const order = list(raw['order'], 2, v => oneOf(v, menu));
    const critic = optional(raw['critic'], marker);
    const rush = optional(raw['rush'], marker);
    const change = optional(raw['change'], v => {
        if (!isRecord(v)) return null;
        const m = int(v['m'], 0, 1);
        const to = oneOf(v['dish'], menu);
        const after = tick(v['after']);
        return m === null || to === null || after === null ? null : { m, dish: to, after };
    });
    const courses = optional(raw['courses'], v => list(v, 2, d => oneOf(d, menu)));
    const request = optional(raw['request'], dishId);
    if (
        t === null || size === null || species === null || order === null ||
        bad(critic) || bad(rush) || bad(change) || bad(courses) || bad(request)
    ) {
        return null;
    }
    if (species.length !== size || order.length !== size) return null;
    if ((change !== undefined && change.m >= size) || (courses !== undefined && courses.length !== size)) {
        return null;
    }
    const arrival: Arrival = { tick: t, size, species, order };
    if (critic !== undefined) arrival.critic = critic;
    if (rush !== undefined) arrival.rush = rush;
    if (change !== undefined) arrival.change = change;
    if (courses !== undefined) arrival.courses = courses;
    if (request !== undefined) arrival.request = request;
    return arrival;
}

function parseOrder(raw: unknown, menu: readonly string[], stations: number): Order | null {
    if (!isRecord(raw)) return null;
    const orderId = itemRef(raw['id']);
    const group = itemRef(raw['group']);
    const table = int(raw['table'], 0, stations - 1);
    const dish = oneOf(raw['dish'], menu);
    const placed = at(raw['placed']);
    const served = flag(raw['served']);
    const pay = money(raw['pay']);
    const tip = money(raw['tip']);
    const mult = optional(raw['mult'], v => int(v, 1, 100));
    const done = optional(raw['done'], band);
    const miss = optional(raw['miss'], band);
    const guest = optional(raw['guest'], guestOrderId);
    if (
        orderId === null || group === null || table === null || dish === null ||
        placed === null || served === null || pay === null || tip === null || bad(mult) ||
        bad(done) || bad(miss) || bad(guest)
    ) {
        return null;
    }
    const order: Order = { id: orderId, group, table, dish, placed, served, pay, tip };
    if (mult !== undefined) order.mult = mult;
    if (done !== undefined) order.done = done;
    if (miss !== undefined) order.miss = miss;
    if (guest !== undefined) order.guest = guest;
    return order;
}

const GUEST_STAGES: readonly GuestStage[] = ['in', 'plated', 'ate', 'gone'];

/** One Zosma café guest's record (doc 75 §3.5). */
function parseGuest(raw: unknown, menu: readonly string[]): GuestRecord | null {
    if (!isRecord(raw)) return null;
    const o = guestOrderId(raw['o']);
    const dish = oneOf(raw['dish'], menu);
    const group = itemRef(raw['group']);
    const st = oneOf(raw['st'], GUEST_STAGES);
    return o === null || dish === null || group === null || st === null ? null : { o, dish, group, st };
}

/** `Record<string, number>` of counts, keys passing `key`. */
function counts(raw: unknown, key: (k: string) => boolean): Record<string, number> | null {
    if (!isRecord(raw) || Object.keys(raw).length > MAX_SPECIES) return null;
    const out: Record<string, number> = {};
    for (const k of Object.keys(raw)) {
        const n = int(raw[k], 0, MAX_SEQ);
        if (!key(k) || n === null) return null;
        out[k] = n;
    }
    return out;
}

function parseTally(raw: unknown): ScoreTally | null {
    if (!isRecord(raw)) return null;
    const species = counts(raw['species'], k => id(k) !== null);
    const strokes = int(raw['strokes'], 0, MAX_SEQ);
    const bussed = int(raw['bussed'], 0, MAX_SEQ);
    const courses = int(raw['courses'], 0, MAX_SEQ);
    const critic = int(raw['critic'], 0, MAX_SEQ);
    if (species === null || strokes === null || bussed === null || courses === null || critic === null) {
        return null;
    }
    return { species, strokes, bussed, courses, critic };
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
    const perDish = counts(raw['perDish'], k => menu.includes(k));
    const tally = parseTally(raw['tally']);
    if (
        takings === null || tips === null || combo === null || bestCombo === null ||
        served === null || lost === null || burnt === null || stars === null ||
        perDish === null || tally === null
    ) {
        return null;
    }
    return { takings, tips, combo, bestCombo, served, lost, burnt, perDish, stars, tally };
}

function parseClock(raw: unknown): KitchenState['clock'] | null {
    if (!isRecord(raw)) return null;
    const start = at(raw['start']);
    const lastOrders = at(raw['lastOrders']);
    const end = at(raw['end']);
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
    const blueprint = blueprintId === null ? undefined : getBlueprint(blueprintId);
    const menu = list(raw['menu'], MAX_MENU, dishId);
    const appliances = upgradeList(raw['appliances']);
    if (blueprintId === null || !blueprint || menu === null || appliances === null) {
        return null;
    }
    if (!unique(menu)) return null;
    // A run's re-organised room must be one the reducer would have accepted.
    const layout = optional(raw['layout'], parseLayout);
    if (bad(layout)) return null;
    if (layout !== undefined && !validateLayout(blueprint, layout, menu, appliances).ok) return null;
    const cellCount = blueprint.rows.length * blueprint.rows[0].length;
    const run = optional(raw['run'], v => parseRun(v, cellCount));
    const radio = optional(raw['radio'], parseRadio);
    const puddles = optional(raw['puddles'], v => list(v, MAX_CELL, parsePuddle));
    if (bad(run) || bad(radio) || bad(puddles)) return null;
    // Only a one-day service seats guests (doc 75 §3.5).
    const guests = optional(raw['guests'], v =>
        run === undefined ? list(v, MAX_GUESTS, g => parseGuest(g, menu)) : null,
    );
    if (bad(guests)) return null;
    if (guests !== undefined && !unique(guests.map(guest => guest.o))) return null;
    // The dishes today's recipe rules accept: the menu (or the day's own), and an off-menu request.
    const cooking = cookMenu({ menu, run });
    const grid = compileKitchenGrid(blueprintId, appliances, cooking, layout);
    const stations = grid.stations.length;

    const tickNow = at(raw['tick']);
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
    // Only a run plans or ends a run.
    if ((phase === 'planning' || phase === 'over') && run === undefined) return null;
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
    const customers = list(raw['customers'], MAX_CUSTOMERS, c => parseCustomer(c, cooking, tables));
    const schedule = list(raw['schedule'], MAX_ARRIVALS, a => parseArrival(a, cooking));
    const orders = list(raw['orders'], MAX_ORDERS, o => parseOrder(o, cooking, stations));
    const score = parseScore(raw['score'], cooking);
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
    const isPuddle = (c: number) => (puddles ?? []).some(p => p.c === c);
    const isWorkable = (c: number) => c === -1 || grid.stationAt[c] >= 0 || isPuddle(c);
    if (chefs.some(chef => !isWorkable(chef.work) || chef.x > grid.w * 256 || chef.y > grid.h * 256)) {
        return null;
    }
    if ((puddles ?? []).some(p => !cellOk(p.c))) return null;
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

    const state: KitchenState = {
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
    if (run !== undefined) state.run = run;
    if (layout !== undefined) state.layout = layout;
    if (radio !== undefined) state.radio = radio;
    if (puddles !== undefined) state.puddles = puddles;
    if (guests !== undefined) state.guests = guests;
    return state;
}
