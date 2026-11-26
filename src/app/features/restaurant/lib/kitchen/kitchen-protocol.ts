import type { KitchenState } from './kitchen-machine';

/**
 * The café's wire (doc 45 §3.3): eight `ck*` actions on the party room, and
 * the intents and frames they carry.
 *
 * A sibling of `multiplayer/protocol.ts`, never an extension of it — the
 * floor's protocol-surface guard stays green and the floor stays out of this
 * design's blast radius. Every payload here is parsed field by field in
 * `kitchen-parse.ts` before anything reads it; `kitchen-protocol-surface.spec.ts`
 * pins the action ids (Trystero caps them at 12 bytes) and every kind below,
 * so growth is a deliberate edit rather than a side effect.
 */

/** The eight actions (§3.3), each inside Trystero's 12-byte id cap. */
export const KITCHEN_ACTIONS = {
    /** chef → host: one sequenced intent. */
    intent: 'ckIntent',
    /** host → all: one closed tick. */
    frame: 'ckFrame',
    /** any → all: "I am in the restaurant, here is my run and seq". */
    hello: 'ckHello',
    /** any → all: leaving the room. */
    bye: 'ckBye',
    /** any → host: send me a snapshot. */
    snapReq: 'ckSnapReq',
    /** host → one: a snapshot. */
    snap: 'ckSnap',
    /** any → host: frames from `from` on. */
    histReq: 'ckHistReq',
    /** host → one: up to `journalFrames` frames. */
    hist: 'ckHist',
} as const;

/**
 * Movement direction on the wire: 0 = stop, 1…8 = `DIR_ORDER` + 1
 * (up, up-right, right, down-right, down, down-left, left, up-left).
 */
export type KitchenDir = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/**
 * What a chef's client sends (§3.3). Compact on purpose: this is 6–12
 * messages a second per chef.
 *
 * - `mv` is SUPERSEDED — only the newest matters. `x,y` are where the sender
 *   believes its chef stands; the machine ignores them (the host's position
 *   is authoritative) and the session uses them to reconcile (§3.5). `f`,
 *   when present, is the way the walking chef FACES instead of `d` (1–8):
 *   a diagonal let go one key at a time is still faced for a moment while
 *   the chef already walks the key still held (`steerFacing`, owner
 *   2026-11-26). Absent, the chef faces `d`, and a stop keeps its facing. A
 *   stop carries `f` too, because `mv` is superseded: a turn to the key
 *   still held and the stop right after it can share a tick, and only the
 *   stop survives to say which way the chef was left facing. `r: 1` while
 *   the walk is a SPRINT (owner 2026-11-26: the hub's Sprint, at the
 *   walker's own ratio, `chefSprintMult`); a stop never carries it. An
 *   older build's parser drops the field, so the host sends it only into a
 *   room where every client said it reads it (`CkHelloPayload.sp`).
 * - `ia` is reliable and deduplicated: the cell the player FACED when they
 *   pressed, so a press made a cell ahead of the host's view still hits what
 *   was aimed at. Applied only within reach of the authoritative position.
 * - `wk` starts or stops work at a board or sink; superseded per chef.
 *   `on: 1` holds (hold-to-chop, washing, mopping), `on: 2` grips the knife
 *   at a board so it moves on strokes only (doc 45 §16.2), `on: 0` lets go.
 * - `st` is ONE chop stroke at the board the chef is engaged on (R13,
 *   §16.2): `d` the direction in `KitchenDir` numbering (1 up, 5 down), `g`
 *   the gap in ticks since the sender's previous stroke by its OWN clock (the
 *   groove is judged on it, so link jitter cannot cost the bonus). Reliable
 *   and COUNTED, never superseded — every stroke matters, which is why it is
 *   its own kind rather than a field on `wk`.
 */
export type KitchenIntent =
    | { kind: 'mv'; d: KitchenDir; x: number; y: number; f?: KitchenDir; r?: 1 }
    | { kind: 'ia'; c: number }
    | { kind: 'wk'; on: 0 | 1 | 2; c: number }
    | { kind: 'st'; c: number; d: 1 | 5; g: number };

/**
 * The intent kinds an outbox SUPERSEDES — only a chef's newest one matters
 * (doc 39 `supersede`). Every other kind (`ia`, `st`) is reliable and sent in
 * full. One list, so the outbox never has to read a payload to decide.
 */
export const SUPERSEDED_INTENT_KINDS: readonly KitchenIntent['kind'][] = ['mv', 'wk'];

/**
 * What only the HOST injects into a frame (§3.2, §3.6). Unsequenced.
 *
 * - `park`: the chef's peer dropped — stop them where they stand.
 * - `resume`: back inside the grace.
 * - `release`: the grace ran out — what they held goes on the nearest free
 *   counter (a plate is never lost into a missing player's hands).
 * - `hostChanged` / `handoff`: presentation for the session layer; the
 *   machine applies them as no-ops, so they cost nothing in the hash.
 *
 * The run's inputs (doc 45 §13, §16.6) — every planning change is one of
 * these, so there is exactly one author and nothing to arbitrate. Every
 * client VALIDATES them in the reducer: an unaffordable `buy` or a layout
 * `validateLayout` refuses is a no-op on every client alike.
 *
 * - `buy`: an upgrade `u` from the till (planning).
 * - `layout`: the host's re-organised room, committed by *Done* (planning).
 * - `menu`: add one dish and/or drop one — one change a planning phase.
 * - `radio`: the planning panel's direct pick, `at` into the run's playlist
 *   (0 = today's track). A chef's `ia` on the radio cycles it anywhere.
 * - `sign`: the café's name on its sign (R18), from the Tomorrow tab's Sign
 *   field — `''` takes it back to Spinda's own. `cafe-sign.ts` is the rule.
 * - `open`: *Open the doors* — the next day, with the roster that sits.
 * - `next`: *Continue* on the day's results — planning, or the run's end.
 * - `retire`: *Close the café* in planning; the run ends, paying its days.
 * - `paused`: presentation (a solo pause stops the runner, never the
 *   machine); a no-op like `hostChanged`, so a spectator sees the chip.
 *
 * The Zosma café's (doc 75 §3.5): a visitor's order on the relay's book
 * comes into a one-day service as a GUEST, a customer group of one. Only
 * the host injects, so it is in the frames, the same on every client and
 * under the hash. The reducer validates both (`kitchen-machine.ts`).
 *
 * - `guest`: the relay's order `o` (`CafeOrderIdSchema`), its `dish` and the
 *   visitor's leader species `sp` for the view.
 * - `guestGone`: the relay no longer lists order `o` (the visitor cancelled
 *   or left): a guest not yet fed walks out, counted as nobody's loss.
 *
 * Dev tools → Spinda's Café (#4264 item 13): the host's scene sends these
 * only while Dev tools are open to it (`canUseDevTools`), and they ride the
 * frames like every other host input, so a party's clients all apply them on
 * the same tick. A service that never sees one hashes exactly as before.
 *
 * - `devSpawn`: a group of one or two walks in now, through the door like a
 *   scheduled one. `order` holds one dish per member, `''` for the kitchen's
 *   own pick from today's cook menu. Refused (a no-op) outside the service,
 *   at a full door, or for a dish today's recipes cannot cook
 *   (`devSpawnBlocked`).
 * - `devClose`: the service closes on this tick (`closeService`), as if the
 *   room had emptied — a run's day is settled and its results shown.
 */
export type KitchenHostInput =
    | { kind: 'park'; c: number }
    | { kind: 'resume'; c: number }
    | { kind: 'release'; c: number }
    | { kind: 'hostChanged'; to: string }
    | { kind: 'handoff'; to: string }
    | { kind: 'buy'; u: string }
    | { kind: 'layout'; rows: string[]; vessels: Record<string, 'pot' | 'pan'> }
    | { kind: 'menu'; add?: string; drop?: string }
    | { kind: 'radio'; at: number }
    | { kind: 'sign'; name: string }
    | { kind: 'open'; roster: { peer: string; species: string }[] }
    | { kind: 'next' }
    | { kind: 'retire' }
    | { kind: 'paused'; on: 0 | 1 }
    | { kind: 'guest'; o: string; dish: string; sp: string }
    | { kind: 'guestGone'; o: string }
    | { kind: 'devSpawn'; order: string[] }
    | { kind: 'devClose' };

/**
 * One entry of a frame, applied in order.
 *
 * `c` is the chef index (the roster order, fixed at tick 0); `q` is that
 * chef's intent seq (doc 39). The reducer skips an entry whose `q` is at or
 * below `seen[c]` — a resend that slipped past the host's dedupe cannot
 * apply twice, on any client.
 */
export type TickInput =
    | { c: number; q: number; i: KitchenIntent }
    | { h: KitchenHostInput };

export function isHostInput(input: TickInput): input is { h: KitchenHostInput } {
    return 'h' in input;
}

// ─── payloads (§3.3) ───

/** `ckIntent` — chef → host. */
export interface CkIntentPayload {
    run: string;
    /** Sender's chef index. Identity is still the transport's peer id. */
    from: number;
    seq: number;
    i: KitchenIntent;
}

/** `ckFrame` — host → all, one per tick, even when empty. */
export interface CkFramePayload {
    run: string;
    /** Frame seq: gap → `ckHistReq`. */
    s: number;
    /** The tick this frame closes. */
    t: number;
    in: TickInput[];
    /** Watermarks that moved this frame (chef → seq). The ack; also in the state. */
    w?: Record<number, number>;
    /** `kitchenHash` after this tick, every `hashEveryTicks`. */
    h?: number;
}

/** `ckHello` — join or rejoin. */
export interface CkHelloPayload {
    /** The service the sender is in, if any. */
    run?: string;
    /** Last frame seq it applied. */
    s?: number;
    /** Its own last intent seq (for re-anchoring, doc 39 §2.7). */
    q?: number;
    /**
     * 1: this client's machine reads `mv.r` (a sprinting chef, 2026-11-26).
     * An older build sends no `sp`, and while one is in the room nobody's
     * `r` reaches a frame: its reducer would walk a chef every other client
     * sprints, and desync.
     */
    sp?: 1;
}

/** `ckBye` — leaving the room. */
export interface CkByePayload {
    run?: string;
}

/** `ckSnapReq` — any → host. */
export interface CkSnapReqPayload {
    run: string;
}

/** `ckSnap` — host → one (targeted, like the floor's `snap`). */
export interface CkSnapPayload {
    run: string;
    frameSeq: number;
    state: KitchenState;
}

/** `ckHistReq` — any → host. */
export interface CkHistReqPayload {
    run: string;
    from: number;
}

/** `ckHist` — host → one. */
export interface CkHistPayload {
    run: string;
    frames: CkFramePayload[];
}

/**
 * The service id every `ck*` payload carries, derived from the seed so a
 * stale frame from the last service can never land in this one.
 */
export function kitchenRunId(seed: number): string {
    return `ck${(seed >>> 0).toString(36)}`;
}
