import type { ExclusiveSetPayload, ZonePresenceFields } from './protocol';
import { MAX_VOTE_OPTIONS } from './party-vote';
import type { MeshMember } from './party-mesh';
import type { PartyVoteMessage } from './party-vote';
import { RHYTHM_HIT_CODES, RHYTHM_LIMITS, RHYTHM_VERSION } from './rhythm-protocol';
import type { RhythmAuthority, RhythmMessage, RhythmRunIdentity } from './rhythm-protocol';
import { isBase64Url, TRADE_ANSWERS, TRADE_LIMITS, TRADE_VERSION } from './trade-protocol';
import type { TradeMessage, TradeRow } from './trade-protocol';
import { STORY_SHARE_MAX_PREMISES, STORY_SHARE_MAX_WATCHERS } from './story-share';
import type { StoryShareAnswer, StoryShareHave, StorySharePack, StorySharePhase, StoryShareTitle } from './story-share';
import { isTradeableRow, tradeRowMost, wareOfRow } from '../../../shared/lib/items/ware-trade';
import {
    fromBase64,
    MissionSchema,
    RegisterMirrorSchema,
    toBase64,
    WORLD_PARTY_TAG_RE,
    WORLD_TOWN_MEGA_RE,
    WorldIdSchema,
    WorldPeerIdSchema,
    decodeTownGuildMark,
    type TownGuildMark,
} from '@singularity/pmd-contracts';
import type { AttestationResponse, Mission, RegisterMirror, ScenePackRefusal } from '@singularity/pmd-contracts';
import { readScenePack, ScenePackIdSchema, ScenePackNameTextSchema } from '@singularity/pmd-contracts';
import type {
    PartyEscapePayload,
    PeerPresence,
    StairsVotePayload,
    TableByePayload,
    TableHelloPayload,
    TableSnapshotRequestPayload,
} from '../services/party-session.service';
import { normalizeShareCode } from '../../../shared/lib/net/share-code';
import { lateNumberOf, numberAskDayOf } from '../../../shared/lib/registry/late-number';
import { noRunNumberWordOf, runNumberKeyOf } from '../../../shared/lib/registry/run-number';
import { isLayoutSource } from '../../../shared/lib/run-seeds/run-seeds';
import { pitRunOrderOf } from '../../../shared/lib/pit-order/pit-order';
import { BALANCE, BOARD } from '../../../shared/config/balance.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { treasureBoxFoe } from '../../../shared/config/treasure-box.config';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { DIR_ORDER } from '../../../shared/lib/grid/grid-util';
import { DETOUR_WIRE_CODE } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import { pokemonType } from '../../../shared/config/type-labels.config';
import { trapDef } from '../../../shared/config/trap-table';
import { knownAbilityName, WEATHER_ABILITY_VERDICTS } from '../../../shared/lib/pokemon-data/pmd-ability-effects';
import { STATUS_META } from '../../dungeon/lib/turn-system/status-engine';
import { filterChatText } from '../../../shared/lib/chat-filter/chat-filter';
import { TEAM_NAME_MAX_LENGTH } from '../../../shared/lib/team/team-name';
import type { MinigameOutcome } from '../../../shared/lib/minigames/minigame-def';
import type { DojoMatchState } from './dojo-match';
import { SPAR_NONCE_BYTES, SPAR_REFUSE_REASONS } from './dojo-seal';
import type { SealDeclaration, SparRefuseReason, SparSeal } from './dojo-seal';
import type { DojoRuleset } from './dojo-ruleset';
import { normalizeRuleset } from './dojo-ruleset';
import type {
    EnemyLiveState,
    RangedThreat,
    EscortLiveState,
    FloorItemInstance,
    MissionItemClaim,
    FloorPeerState,
    FloorSimState,
} from './floor-state';
import { tileKey } from './floor-state';
import { parseBoxFoe } from './floor-item-wire';
import { floorMakes } from './party-goods';
import { PRESENCE_LOCATIONS } from '../../../shared/config/scene-registry';
import { DEFAULT_PMD_STAT_STAGES } from '../../../shared/lib/pokemon-data/pmd-types';
import { battleFormeSpecies } from '../../../shared/lib/pokemon-data/battle-formes';
import { TOWN_FORMES } from '../../../shared/lib/pokemon-data/held-formes';
import { ALTCOLOR_LOOK_MAX } from '../../../shared/lib/pokemon-data/altcolor-look';
import { PRESENCE_GENDER } from '../../../shared/lib/sprites/sprite-variant';
import { SPOT_SEED_MAX } from '../../../shared/lib/sprites/spot-seed';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { PMD_VARIABLE_DAMAGE } from '../../../shared/lib/pokemon-data/pmd-move-overrides';
import { IQ_SKILLS } from '../../../shared/lib/pokemon-data/pmd-iq';
import { MAX_MOVES } from '../../../shared/types/pokemon';
import {
    LOG_SIDES,
    LOG_TONE_NAMES,
    type LogEntityRef,
    type LogLine,
    type LogParams,
} from '../../../shared/lib/log-line/log-line';
import type {
    CombatSheet,
    DecoyState,
    FloorEvent,
    FloorEventBody,
    FloorHistoryRequest,
    FloorHistoryPage,
    FloorIntent,
    GridPos,
    IntentEnvelope,
    MissionPlanRequest,
    MissionPlanResponse,
    PartyInvitePayload,
    PartyInviteReplyPayload,
    PartyWhereabouts,
    PeerHit,
    PeerSelfEffect,
    PeerDisplacement,
    PeerItemFlight,
    PeerStrikeSfx,
    PeerStrikeTiming,
    PeerShotEnd,
    PeerVfxHit,
    PeerItemAction,
    GardenWaterPayload,
    PartyExit,
    PartyLeave,
    ReplicatedHit,
    ResolvedStrike,
    LateNumberMessage,
    RunShortcuts,
    RunStartPayload,
    SharedFloorWeather,
} from './protocol';
import {
    DECOY_CARRIER_KINDS,
    MAX_NOTE_SECONDS,
    NOTE_AWAY,
    FLOOR_WEATHERS,
    MAX_SEAL_ATTESTATION_B64,
    MAX_WIRE_SEATS,
    MOVE_VIA_MAX,
    PARTY_INVITE_REPLIES,
    PEER_CUES,
    PEER_ITEM_ACTIONS,
    landsBelow,
    LATE_NUMBER_STEPS,
    peerHitOf,
    STRIKE_REFUSALS,
} from './protocol';
import type { DungeonMissionPlan } from '../../../shared/lib/mission-ledger/run-missions';
import type {
    TableEvent,
    TableEventBody,
    TableIntent,
    TableIntentEnvelope,
    TableSeat,
    TableSnapshot,
    TableState,
} from './seq-table';
import { isRecord } from '../../../shared/lib/util/is-record';
import {
    MAX_EXCLUSIVE_BAG_ENTRIES,
    type ExclusiveBagEntry,
} from '../../../shared/lib/items/exclusive-bag-set';
import { FLOOR_TAKEN_MAX, TRAP_USES_MAX, isSharedEntry, isTileKey, type FloorTaken } from '../../../shared/lib/floor-taken/floor-taken';
import type { FloorBoostOffer, FloorBoosts } from '../../../shared/lib/items/exclusive-floor-boosts';
import { parseReportTag } from './party-report-tag';
import { SCENE_PHASES, type FloorSceneState } from './scene-sync';

/**
 * The parse gate for every UNTRUSTED multiplayer payload (doc 19 §1, MP-1).
 *
 * `chat-protocol.ts`'s `parseChatPayload` and `home-snapshot.ts`'s
 * `sanitizeHomeSnapshot` established the house rule: a peer's bytes become a
 * typed value here or they become `null`. Six channels cross the wire and
 * only those two obeyed it; the floor (`intent`/`event`/`snap`), the tables
 * (`tblIntent`/`tblEvent`/`tblSnap`) and `runStart` used a cast, which is how
 * a peer could name any `itemKey` in a `dropItem` and watch it travel
 * floor → bag → `returnLootToBag` → RxDB → the server.
 *
 * Two rules, applied everywhere in this file:
 *
 * 1. **Present-but-wrong is a refusal, absent is absent.** An optional field
 *    that arrives malformed rejects the whole payload rather than being
 *    quietly dropped — a well-behaved client never sends it, so anything
 *    else is a modified client and gets no partial delivery (the same
 *    decision `parseChatPayload` made about oversize Team Talk).
 * 2. **Never throws.** These run on a WebRTC message handler, where an
 *    exception has nowhere useful to go (`home-snapshot.ts:180`).
 *
 * What this file deliberately does NOT do:
 *
 * - It does not decide whether a sender is ALLOWED to say a thing. Identity
 *   is the transport's (`context.peerId`, see `PartySessionService`) and
 *   authority is the host's (`FloorHost.validate`, `TableHost.validate`).
 *   Shape and identity are separate gates and neither substitutes for the
 *   other.
 * - It does not validate a minigame's `move` or `game` state. Contract rule
 *   5 (`minigame-def.ts`) makes `def.legal()` the sole judge of a move, and
 *   the def owns its state's shape; second-guessing either here would put
 *   two validators on one question.
 */

// ─── primitives ───

/** Peer ids, item keys, species names, i18n keys: labels, not payloads. */
export const MAX_ID_CHARS = 64;
/**
 * Tile-coordinate ceiling. The largest floor this build generates is 136×78
 * (`DungeonConfig.TILE.PATCHED`) and the dojo mat is far smaller, so this is
 * generous; the point of the bound is to refuse NaN, Infinity, 1e99 and
 * fractional tiles before they reach `setItemAt` or the state hash.
 */
const MAX_TILE = 256;
/**
 * Status-condition name lists (`StatusType[]`).
 *
 * The ceiling is the SIZE OF THE TABLE, not a guess at how many a Pokémon
 * realistically carries: `list` refuses an over-long array outright rather
 * than truncating it, so a bound below the table's size does not trim a
 * greedy message — it drops the whole packet, and the peer silently stops
 * seeing a teammate's conditions. It was 16 against "~10 in total" until
 * doc 30 §1.1's G4d block took the table to 32, at which point one body
 * holding a major plus every stackable boon and lock could pass it.
 *
 * Still a real bound: it refuses the forged 10 000-entry array this whole
 * file exists to refuse, which is all it was ever for.
 */
const MAX_STATUS = Object.keys(STATUS_META).length;
/** Stat-stage maps, move-VFX lists, and the hits of one enemy attack. */
const MAX_BOOSTS = 16;
const MAX_VFX = 32;
/**
 * A strike's timeline and sound offsets, ms. The engine abandons an
 * animation after 2s (`ANIMATION_BOUND_MS`), so no real swing comes near
 * this; the bound refuses a forged one that would park a ghost for minutes.
 */
const MAX_STRIKE_MS = 5000;
const MAX_HITS = 32;
/**
 * Peers in one snapshot/plan list. Deliberately NOT derived: it is room to
 * spare over `BALANCE.partyMaxPlayers` (8 today), and `party-cap.spec.ts`
 * fails the day the cap outgrows it.
 */
export const MAX_PEERS_IN_SNAPSHOT = 16;
/** Claimed tiles / dead enemies / reinforcements accumulated over a floor. */
const MAX_TILE_KEYS = 2048;
/**
 * Ceiling on one trap's recorded use count in a snapshot. Room to spare
 * over `BALANCE.trapSummonUses` (2 today): the count stops at the limit,
 * so this only bounds what a hostile snapshot can claim.
 */
const MAX_TRAP_USES = 99;
/**
 * A sky's turns left. The longest any sky is set for is a floor-long 999
 * (`DungeonScene.rollFloorWeather`); a bound, not a balance number.
 */
const MAX_WEATHER_TURNS = 999;
const MAX_ENEMY_IDS = 512;
/** The highest coat draw a floor names: what `pmdRunStateSchema.coatsTaken` stores. */
const COAT_DRAW_MAX = 100000;
/**
 * Missions in one `runStart` (doc 50 §7a.7). Every board — daily, story,
 * rescue — accepts through `SaveService.acceptMission`, which caps a player
 * at `BOARD.maxAcceptedMissions`, so a full party of hoarders holding only
 * distinct jobs builds a plan of exactly this many entries. It was a flat 32
 * once, and five such players built a plan every follower's `parseRunStart`
 * refused whole — they silently stayed behind. A forged list of 10 000 still
 * costs us one truncation.
 */
export const MAX_SHARED_MISSIONS = BALANCE.partyMaxPlayers * BOARD.maxAcceptedMissions;
/** Seats/spectators at one table, and team entries in one arena. */
export const MAX_SEATS = 16;

/** A finite number (rejects NaN/Infinity, which poison every comparison). */
const num = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

/** A finite integer in [min, max]. */
function int(value: unknown, min: number, max: number): number | null {
    const n = num(value);
    if (n === null || !Number.isInteger(n) || n < min || n > max) return null;
    return n;
}

/** A non-empty label of at most `max` characters. */
function id(value: unknown, max = MAX_ID_CHARS): string | null {
    return typeof value === 'string' && value.length > 0 && value.length <= max
        ? value
        : null;
}

/** A label that may legitimately be empty (`hostId` before an election). */
function text(value: unknown, max = MAX_ID_CHARS): string | null {
    return typeof value === 'string' && value.length <= max ? value : null;
}

/** One of a closed set of wire strings. */
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
    return typeof value === 'string' && (allowed as readonly string[]).includes(value)
        ? (value as T)
        : null;
}

/**
 * An item key THIS build knows. Same rule `sanitizePlaced` uses for
 * furniture: a peer cannot make us look up art we do not have, and — the
 * point here — cannot mint a key that is not an item into a bag.
 *
 * A Treasure Box's own id with its foe in it is this device's alone, never
 * a message's (`floor-item-wire.ts`), so it is refused.
 */
function itemKey(value: unknown): string | null {
    const key = id(value);
    return key !== null && treasureBoxFoe(key) === null && getItemDef(key) !== undefined ? key : null;
}

/**
 * A trap type the floor could actually hold. Checked against the trap table
 * for `itemKey`'s reason: an unknown key travels straight into the tile
 * state and out again as a sprite key and a display name, and a trap nobody
 * declared would draw nothing and spring nothing on the receiving floor.
 */
function trapType(value: unknown): string | null {
    const key = id(value);
    return key !== null && trapDef(key) !== undefined ? key : null;
}

/** A grid tile on the floor. */
function tile(value: unknown): GridPos | null {
    if (!isRecord(value)) return null;
    const x = int(value['x'], 0, MAX_TILE);
    const y = int(value['y'], 0, MAX_TILE);
    return x === null || y === null ? null : { x, y };
}

/** Where a move that reached nobody ended (`PeerShotEnd`). */
function shotEnd(value: unknown): PeerShotEnd | null {
    const at = tile(value);
    const wall = at && isRecord(value) ? optional(value['wall'], flag) : null;
    if (!at || bad(wall)) return null;
    return wall ? { ...at, wall: true } : at;
}

/** A collapsed move's path (doc 39 §2.5.1): floor tiles, at most `MOVE_VIA_MAX`. */
function movePath(value: unknown): GridPos[] | null {
    return list(value, MOVE_VIA_MAX, tile);
}

/**
 * An enemy's replicated tile, which uses `{ x: -1, y: -1 }` for "no
 * authoritative position yet" (see `seedEnemies`).
 */
function enemyTile(value: unknown): GridPos | null {
    if (!isRecord(value)) return null;
    const x = int(value['x'], -1, MAX_TILE);
    const y = int(value['y'], -1, MAX_TILE);
    return x === null || y === null ? null : { x, y };
}

/**
 * Apply `parse` to every entry of an array, refusing the lot if any entry
 * fails. Absent reads as absent; a present non-array is a refusal.
 */
function list<T>(
    value: unknown,
    max: number,
    parse: (entry: unknown) => T | null,
): T[] | null {
    if (!Array.isArray(value) || value.length > max) return null;
    const out: T[] = [];
    for (const entry of value) {
        const parsed = parse(entry);
        if (parsed === null) return null;
        out.push(parsed);
    }
    return out;
}

/** `Record<string, T>` with bounded keys and a parsed value per entry. */
function map<T>(
    value: unknown,
    max: number,
    parse: (entry: unknown, key: string) => T | null,
): Record<string, T> | null {
    if (!isRecord(value)) return null;
    const keys = Object.keys(value);
    if (keys.length > max) return null;
    const out: Record<string, T> = {};
    for (const key of keys) {
        if (id(key) === null) return null;
        const parsed = parse(value[key], key);
        if (parsed === null) return null;
        out[key] = parsed;
    }
    return out;
}

/**
 * Rule 1 in one helper: run `parse` when the field is present, report
 * `undefined` when it is absent, and report failure (`null`) when it is
 * present but malformed.
 */
function optional<T>(value: unknown, parse: (raw: unknown) => T | null): T | null | undefined {
    return value === undefined ? undefined : parse(value);
}

/** True when an `optional()` result says "present but malformed". */
function bad<T>(value: T | null | undefined): value is null {
    return value === null;
}

/** A flag that must be a real boolean when present. */
const flag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/**
 * A field whose VALID value may be `null` (`winnerTeam: null` is a real draw,
 * `drawOfferSeat: null` is "no offer"), where `null` therefore cannot double
 * as the failure signal. `undefined` means malformed.
 */
function nullable<T>(value: unknown, parse: (raw: unknown) => T | null): T | null | undefined {
    if (value === null) return null;
    const parsed = parse(value);
    return parsed === null ? undefined : parsed;
}

/** True when a `nullable()` result says "present but malformed". */
function broken<T>(value: T | null | undefined): value is undefined {
    return value === undefined;
}

/** Sanity ceiling for a replicated level — not a game rule, just a bound. */
const MAX_LEVEL = 200;

// ─── floor: intents (peer → host) ───

function vfx(value: unknown): PeerVfxHit[] | null {
    return list(value, MAX_VFX, entry => {
        if (!isRecord(entry)) return null;
        const particleKey = optional(entry['particleKey'], v => id(v));
        const fallbackKey = optional(entry['fallbackKey'], v => id(v));
        const animationType = optional(entry['animationType'], v => id(v));
        const beamKey = optional(entry['beamKey'], v => id(v));
        const beamFallbackKey = optional(entry['beamFallbackKey'], v => id(v));
        const beamShape = optional(entry['beamShape'], v => oneOf(v, ['line', 'column'] as const));
        const anchor = optional(entry['anchor'], v => oneOf(v, ['user'] as const));
        const attacker = optional(entry['attacker'], tile);
        const target = optional(entry['target'], tile);
        const end = optional(entry['end'], shotEnd);
        if (bad(particleKey) || bad(animationType) || bad(attacker) || bad(target) || bad(end)) return null;
        if (bad(fallbackKey) || bad(beamKey) || bad(beamFallbackKey) || bad(beamShape) || bad(anchor)) return null;
        return {
            particleKey: particleKey ?? undefined,
            fallbackKey: fallbackKey ?? undefined,
            animationType: animationType ?? undefined,
            beamKey: beamKey ?? undefined,
            beamFallbackKey: beamFallbackKey ?? undefined,
            beamShape: beamShape ?? undefined,
            ...(anchor ? { anchor } : {}),
            attacker: attacker ?? undefined,
            target: target ?? undefined,
            ...(end ? { end } : {}),
        };
    });
}

/** A thrown item's resolved path, kept separate from attack particle VFX. */
function itemFlight(value: unknown): PeerItemFlight | null {
    if (!isRecord(value)) return null;
    const from = tile(value['from']);
    const to = tile(value['to']);
    const pierce = flag(value['pierce']);
    const impactMs = optional(value['impactMs'], strikeMs);
    if (!from || !to || pierce === null || bad(impactMs)) return null;
    return { from, to, pierce, ...(impactMs !== undefined ? { impactMs } : {}) };
}

/** A target's host-ordered movement caused by an item hit. */
function displacement(value: unknown): PeerDisplacement | null {
    if (!isRecord(value)) return null;
    const from = tile(value['from']);
    const to = tile(value['to']);
    return from && to ? { from, to } : null;
}

const itemAction = (value: unknown): PeerItemAction | null => oneOf(value, PEER_ITEM_ACTIONS);

const strikeMs = (value: unknown): number | null => int(value, 0, MAX_STRIKE_MS);

function strikeSfx(value: unknown): PeerStrikeSfx | null {
    if (!isRecord(value)) return null;
    const outcome = optional(value['outcome'], v => oneOf(v, ['hit', 'miss'] as const));
    const eff = optional(value['eff'], v => {
        const n = num(v);
        return n === null || n < 0 || n > 4 ? null : n;
    });
    const impactMs = optional(value['impactMs'], strikeMs);
    const critMs = optional(value['critMs'], strikeMs);
    if (bad(outcome) || bad(eff) || bad(impactMs) || bad(critMs)) return null;
    return {
        outcome: outcome ?? undefined,
        eff: eff ?? undefined,
        impactMs: impactMs ?? undefined,
        critMs: critMs ?? undefined,
    };
}

/** The `PeerStrikeTiming` fields an attack and its `peerActed` carry. */
function strikeTiming(raw: Record<string, unknown>): PeerStrikeTiming | null {
    const hitDelayMs = optional(raw['hitDelayMs'], strikeMs);
    const animMs = optional(raw['animMs'], strikeMs);
    const sfx = optional(raw['sfx'], strikeSfx);
    if (bad(hitDelayMs) || bad(animMs) || bad(sfx)) return null;
    return {
        hitDelayMs: hitDelayMs ?? undefined,
        animMs: animMs ?? undefined,
        sfx: sfx ?? undefined,
    };
}

const statuses = (value: unknown): string[] | null =>
    list(value, MAX_STATUS, entry => id(entry));

/**
 * A whole stage table's worth either way: Belly Drum lifts Attack from any
 * stage to the top, and Power Trick swaps two stages, so one hit's delta can
 * be the full 0–20 span.
 */
const boosts = (value: unknown): Record<string, number> | null =>
    map(value, MAX_BOOSTS, entry => int(entry, -MAX_STAT_STAGE, MAX_STAT_STAGE));

/** Damage and healing are never negative — a negative "hit" is a heal. */
const amount = (value: unknown): number | null => {
    const n = num(value);
    return n === null || n < 0 ? null : n;
};

// ─── host-authoritative combat (doc 55 §4.2) ───

/**
 * Where a combat log line's key may live. `dungeon.log.` is the combat log's
 * own namespace (doc 30 §1.7) and the rule. The story.dungeon namespace is
 * the turn system's four stragglers that still log under the dungeon UI's
 * namespace
 * (`story.dungeon.item.no-effect`, `.item.orb-thrown`, `.item.orb-no-effect`,
 * `.status.unaffected`): a host resolving an orb or a status move against an
 * immune foe puts exactly those in an outcome's `log`, and refusing them here
 * would drop the whole event on every screen. Moving those keys under
 * `dungeon.log.` is what lets this shrink to one namespace. A regex rather
 * than a list of strings because `i18n-keys.spec.ts` reads any quoted
 * `dungeon.…` literal as a key that must have an English row.
 */
const LOG_KEY_NAMESPACE = /^(?:dungeon\.log|story\.dungeon)\./;
/** The longest `dungeon.log.*` key is 42 characters today. */
const MAX_LOG_KEY_CHARS = 96;
/** The most placeholders one `dungeon.log.*` line has is 6. */
const MAX_LOG_PARAMS = 8;
/** A species, move, item or team name; a team name is the long one (128). */
const MAX_LOG_PARAM_CHARS = 128;
/**
 * A line, its nested params, and theirs. The engine nests one level today
 * (a stat's name inside "rose"/"fell"), so three is room, not a guess.
 */
const MAX_LOG_DEPTH = 3;
/** Log lines on one outcome: room for a long linked chain, not for a forged 10 000. */
const MAX_LOG_LINES = 64;
/** Swings in one resolved action (multi-hit, a linked chain, Extra Striker). */
const MAX_STRIKES = 16;
/** PMD stat stages run 0–20, 10 neutral (`combat-resolver.ts`). */
const MAX_STAT_STAGE = 20;
/** Travel speed: half (0.5) to quad (4), the clamp the engine applies. */
const MIN_TRAVEL_SPEED = 0.5;
const MAX_TRAVEL_SPEED = 4;
/** A combat stat or HP on a sheet. A bound, not a balance number. */
const MAX_SHEET_STAT = 1_000_000;
const STAT_STAGE_KEYS = Object.keys(DEFAULT_PMD_STAT_STAGES);
const BONUS_KEYS = ['atk', 'def', 'spAtk', 'spDef'] as const;
const DAMAGE_MEMORY_KEYS = ['physical', 'special', 'bide'] as const;

/**
 * One combat log line (doc 30 §1.7): a key in the combat log's namespace and
 * params that are a string, a number, or a nested line — the `LogLine` the
 * HUD resolves at render time. Depth, param count and string length are all
 * bounded, so a forged line cannot nest forever or print a novel.
 */
export function parseLogLine(raw: unknown, depth = 1): LogLine | null {
    if (depth > MAX_LOG_DEPTH || !isRecord(raw)) return null;
    const key = id(raw['key'], MAX_LOG_KEY_CHARS);
    if (!key || !LOG_KEY_NAMESPACE.test(key)) return null;
    // An explicit tone (doc 69 §5.1) is optional; a forged one is refused.
    const tone = optional(raw['tone'], value => oneOf(value, LOG_TONE_NAMES));
    if (bad(tone)) return null;
    const withTone = tone === undefined ? {} : { tone };
    if (raw['params'] === undefined) return { key, ...withTone };
    const params = map<LogParams[string]>(raw['params'], MAX_LOG_PARAMS, value => {
        if (typeof value === 'string') return text(value, MAX_LOG_PARAM_CHARS);
        if (typeof value === 'number') return num(value);
        if (isRecord(value) && 'ref' in value) return logEntityRef(value);
        return parseLogLine(value, depth + 1);
    });
    return params ? { key, params, ...withTone } : null;
}

/**
 * A named entity param (doc 69 §5.1): a known side and a bounded name.
 *
 * A side is the SENDER's point of view: its `self` is the sender's own
 * Pokémon, which on this screen is a peer's. So a received `self` reads as
 * `peer` here (H9). The sender's `peer` may be us or a third player; it
 * stays `peer`, still coloured as our team, never as a foe.
 */
function logEntityRef(raw: Record<string, unknown>): LogEntityRef | null {
    const side = oneOf(raw['ref'], LOG_SIDES);
    const name = text(raw['name'], MAX_LOG_PARAM_CHARS);
    if (!side || name === null) return null;
    return { ref: side === 'self' ? 'peer' : side, name };
}

const logLines = (value: unknown): LogLine[] | null =>
    list(value, MAX_LOG_LINES, entry => parseLogLine(entry));

/**
 * A host-built outcome cut to what every receiver's parse accepts (doc 55
 * §4.2). The receivers refuse an over-long list or a line outside the log's
 * namespace by dropping the WHOLE event, and a dropped ordered event is a
 * seq gap on every screen — so the host trims its own outcome instead: a
 * line no receiver could print goes, a list keeps its first entries, a swing
 * timing is clamped. Run on what the host is about to broadcast, never on a
 * peer's payload (that is what the parse is for). A hit's `logTo` follows
 * the lines that stay, so it still ends at the same line.
 */
export function fitStrikeOutcome<T extends { log: readonly LogLine[]; strikes: readonly ResolvedStrike[] }>(
    outcome: T,
): T {
    // keptBefore[i]: how many of the first i lines survive the filter.
    const keptBefore = [0];
    for (const line of outcome.log) keptBefore.push(keptBefore[keptBefore.length - 1] + (parseLogLine(line) ? 1 : 0));
    const fitHit = (hit: ReplicatedHit): ReplicatedHit => {
        if (hit.logTo === undefined) return hit;
        const { logTo, ...rest } = hit;
        if (!Number.isInteger(logTo) || logTo < 0) return rest;
        return { ...hit, logTo: Math.min(keptBefore[Math.min(logTo, outcome.log.length)], MAX_LOG_LINES) };
    };
    return {
        ...outcome,
        log: outcome.log.filter(line => parseLogLine(line) !== null).slice(0, MAX_LOG_LINES),
        strikes: outcome.strikes.slice(0, MAX_STRIKES).map(strike => ({
            ...strike,
            vfx: strike.vfx.slice(0, MAX_VFX),
            hits: strike.hits.slice(0, MAX_HITS).map(fitHit),
        })),
    };
}

/** A swing timing the wire accepts (`strikeMs`): a whole number in its bound. */
export function fitStrikeMs(ms: number | undefined): number | undefined {
    if (ms === undefined || !Number.isFinite(ms)) return undefined;
    return Math.max(0, Math.min(MAX_STRIKE_MS, Math.round(ms)));
}

/**
 * A number clamped into [min, max] — the sheet's rule (doc 55 §4.2). Not a
 * number at all, or not a finite one, is still a refusal: that is a forged
 * body, where an out-of-range one is only a body this build would cap.
 */
function clamped(value: unknown, min: number, max: number): number | null {
    const n = num(value);
    return n === null ? null : Math.min(max, Math.max(min, n));
}

const clampedInt = (value: unknown, min: number, max: number): number | null => {
    const n = clamped(value, min, max);
    return n === null ? null : Math.round(n);
};

const sheetStat = (value: unknown): number | null => clampedInt(value, 0, MAX_SHEET_STAT);

/** The highest move rank (doc 87 §3): one per threshold in `BALANCE.moveRanks`. */
const MAX_MOVE_RANK = BALANCE.moveRanks.thresholds.length;

/**
 * One slot of a sheet's `moveRanks`, held to 1..5 the way `clampMoveRank`
 * holds a rank off a body (rounded down), never refused: anything that is
 * not a finite number is rank 1.
 */
const sheetMoveRank = (value: unknown): number => {
    const n = clamped(value, 1, MAX_MOVE_RANK);
    return n === null ? 1 : Math.floor(n);
};

/**
 * A sheet's `moveRanks` (doc 87 §6), clamped and never refused: a list
 * longer than a moveset keeps its first `MAX_MOVES` slots, and anything
 * that is not a list at all is no ranks (every move at rank 1).
 */
const sheetMoveRanks = (value: unknown): number[] | undefined =>
    Array.isArray(value) ? value.slice(0, MAX_MOVES).map(sheetMoveRank) : undefined;
const stockpileCount = (value: unknown): number | null =>
    clampedInt(value, 0, PMD_VARIABLE_DAMAGE.maxStockpile);
/** Rage Fist's hits: more than the power reads changes nothing, so they clamp there. */
const hitsTakenCount = (value: unknown): number | null =>
    clampedInt(value, 0, PMD_VARIABLE_DAMAGE.hitsTakenMaxHits);

/**
 * The attacker's body (`CombatSheet`). Labels must be labels and lists must
 * be bounded, as everywhere in this file; NUMBERS are clamped rather than
 * refused, so an honest client's body always arrives and the host resolves
 * at most at the bounds. `heldItem` is a label, not `itemKey()`: it never
 * enters a bag, and the resolver ignores an item this build does not know.
 */
export function parseCombatSheet(raw: unknown): CombatSheet | null {
    if (!isRecord(raw)) return null;
    const labels = {
        species: optional(raw['species'], v => id(v)),
        megaForme: optional(raw['megaForme'], v => id(v)),
        formeSpecies: optional(raw['formeSpecies'], v => id(v)),
        ability: optional(raw['ability'], v => id(v)),
        secondAbility: optional(raw['secondAbility'], v => id(v)),
        abilityOverride: optional(raw['abilityOverride'], v => id(v)),
        heldItem: optional(raw['heldItem'], v => id(v)),
    };
    const numbers = {
        level: optional(raw['level'], v => clampedInt(v, 1, MAX_LEVEL)),
        levelCap: optional(raw['levelCap'], v => clampedInt(v, 1, MAX_LEVEL)),
        hp: optional(raw['hp'], sheetStat),
        maxHp: optional(raw['maxHp'], v => clampedInt(v, 1, MAX_SHEET_STAT)),
        atk: optional(raw['atk'], sheetStat),
        def: optional(raw['def'], sheetStat),
        spAtk: optional(raw['spAtk'], sheetStat),
        spDef: optional(raw['spDef'], sheetStat),
        speed: optional(raw['speed'], sheetStat),
        travelSpeed: optional(raw['travelSpeed'], v =>
            clamped(v, MIN_TRAVEL_SPEED, MAX_TRAVEL_SPEED),
        ),
        belly: optional(raw['belly'], sheetStat),
    };
    const iqSkills = optional(raw['iqSkills'], v => list(v, IQ_SKILLS.length, entry => id(entry)));
    const sheetStatuses = optional(raw['statuses'], statuses);
    const statStages = optional(raw['statStages'], v =>
        map(v, STAT_STAGE_KEYS.length, (entry, key) =>
            STAT_STAGE_KEYS.includes(key) ? clampedInt(entry, 0, MAX_STAT_STAGE) : null,
        ),
    );
    const combatBonuses = optional(raw['combatBonuses'], v =>
        map(v, BONUS_KEYS.length, (entry, key) =>
            oneOf(key, BONUS_KEYS) ? clampedInt(entry, -MAX_SHEET_STAT, MAX_SHEET_STAT) : null,
        ),
    );
    const gender = optional(raw['gender'], v => oneOf(v, ['M', 'F'] as const));
    const moves = optional(raw['moves'], v => list(v, MAX_MOVES, entry => id(entry)));
    const moveLinks = optional(raw['moveLinks'], v => list(v, MAX_MOVES, flag));
    const charging = optional(raw['charging'], v => id(v));
    const lastDamageTaken = optional(raw['lastDamageTaken'], v =>
        map(v, DAMAGE_MEMORY_KEYS.length, (entry, key) =>
            oneOf(key, DAMAGE_MEMORY_KEYS) ? sheetStat(entry) : null,
        ),
    );
    if (Object.values(labels).some(bad) || Object.values(numbers).some(bad)) return null;
    if (bad(iqSkills) || bad(sheetStatuses) || bad(statStages) || bad(combatBonuses) || bad(gender)) {
        return null;
    }
    const iq = optional(raw['iq'], sheetStat);
    const stockpile = optional(raw['stockpile'], stockpileCount);
    const lastMoveFailed = optional(raw['lastMoveFailed'], flag);
    const hitsTaken = optional(raw['hitsTaken'], hitsTakenCount);
    const movesUsed = optional(raw['movesUsed'], v => list(v, MAX_MOVES, entry => id(entry)));
    const statsRose = optional(raw['statsRose'], flag);
    const pp = optional(raw['pp'], v =>
        list(v, MAX_MOVES, entry => {
            if (!isRecord(entry)) return null;
            const max = clampedInt(entry['max'], 0, MAX_SHEET_STAT);
            const current = clampedInt(entry['current'], 0, MAX_SHEET_STAT);
            return max === null || current === null ? null : { current: Math.min(current, max), max };
        }),
    );
    const moveRanks = sheetMoveRanks(raw['moveRanks']);
    if (bad(moves) || bad(moveLinks) || bad(charging) || bad(lastDamageTaken)) return null;
    if (bad(iq) || bad(stockpile) || bad(lastMoveFailed) || bad(hitsTaken) || bad(movesUsed) || bad(statsRose) || bad(pp)) return null;
    const sheet: CombatSheet = {};
    for (const [key, value] of Object.entries({ ...labels, ...numbers })) {
        if (value !== undefined) (sheet as Record<string, unknown>)[key] = value;
    }
    // HP above max is a body no reducer writes; cap it rather than refuse it.
    if (sheet.hp !== undefined && sheet.maxHp !== undefined) sheet.hp = Math.min(sheet.hp, sheet.maxHp);
    // A move's forme, clamped like a number: one the battle-formes table
    // names, in its spelling, or none (the base forme, `CombatSheet.
    // formeSpecies`). A later build's forme costs that field, not the strike.
    if (sheet.formeSpecies !== undefined) {
        const forme = battleFormeSpecies(sheet.formeSpecies);
        if (forme) sheet.formeSpecies = forme;
        else delete sheet.formeSpecies;
    }
    // An ability swap's ability (#6486, part 17), clamped the same way: one
    // the dex knows, in its spelling, or none (the body's own abilities).
    if (sheet.abilityOverride !== undefined) {
        const ability = knownAbilityName(sheet.abilityOverride);
        if (ability) sheet.abilityOverride = ability;
        else delete sheet.abilityOverride;
    }
    // The type a bag item gave the body (doc 88 §8 EX-6g): one of the 18, or
    // none (its own types). Anything else costs the field, never the strike.
    const typeShift = pokemonType(raw['typeShift']);
    if (typeShift) sheet.typeShift = typeShift;
    if (iqSkills !== undefined) sheet.iqSkills = iqSkills;
    if (sheetStatuses !== undefined) sheet.statuses = sheetStatuses;
    if (statStages !== undefined) sheet.statStages = statStages;
    if (combatBonuses !== undefined) sheet.combatBonuses = combatBonuses;
    if (gender !== undefined) sheet.gender = gender;
    if (moves !== undefined) sheet.moves = moves;
    if (moveLinks !== undefined) sheet.moveLinks = moveLinks;
    if (charging !== undefined) sheet.charging = charging;
    if (lastDamageTaken !== undefined) sheet.lastDamageTaken = lastDamageTaken;
    if (iq !== undefined) sheet.iq = iq;
    if (stockpile !== undefined) sheet.stockpile = stockpile;
    if (lastMoveFailed === true) sheet.lastMoveFailed = true;
    if (hitsTaken) sheet.hitsTaken = hitsTaken;
    if (movesUsed && movesUsed.length > 0) sheet.movesUsed = movesUsed;
    if (statsRose === true) sheet.statsRose = true;
    if (pp !== undefined) sheet.pp = pp;
    if (moveRanks !== undefined) sheet.moveRanks = moveRanks;
    return sheet;
}

/** What an outcome did to the actor's own body (`PeerSelfEffect`). */
function selfEffect(value: unknown): PeerSelfEffect | null {
    if (!isRecord(value)) return null;
    const damage = optional(value['damage'], amount);
    const heal = optional(value['heal'], amount);
    const status = optional(value['status'], statuses);
    const stages = optional(value['boosts'], boosts);
    const stocks = optional(value['stockpile'], stockpileCount);
    const lastMoveFailed = optional(value['lastMoveFailed'], flag);
    const cured = optional(value['cured'], statuses);
    const belly = optional(value['belly'], sheetStat);
    const grudge = optional(value['grudge'], flag);
    const sealed = optional(value['sealed'], v => list(v, MAX_MOVES, entry => id(entry)));
    const warp = optional(value['warp'], flag);
    const forme = optional(value['forme'], v => id(v));
    const ability = optional(value['ability'], v => id(v));
    const statsRose = optional(value['statsRose'], flag);
    if (bad(damage) || bad(heal) || bad(status) || bad(stages) || bad(stocks)) return null;
    if (bad(cured) || bad(belly) || bad(grudge) || bad(warp) || bad(lastMoveFailed) || bad(forme)) return null;
    if (bad(ability) || bad(statsRose) || bad(sealed)) return null;
    const out: PeerSelfEffect = {};
    if (damage !== undefined) out.damage = damage;
    if (heal !== undefined) out.heal = heal;
    if (status !== undefined) out.status = status;
    if (stages !== undefined) out.boosts = stages;
    if (stocks !== undefined) out.stockpile = stocks;
    if (lastMoveFailed !== undefined) out.lastMoveFailed = lastMoveFailed;
    if (cured !== undefined) out.cured = cured;
    if (belly !== undefined) out.belly = belly;
    if (grudge === true) out.grudge = true;
    if (sealed !== undefined) out.sealed = sealed;
    if (warp === true) out.warp = true;
    if (statsRose === true) out.statsRose = true;
    // Only a forme the battle-formes table names, in its spelling; another
    // label is dropped, as `parseCombatSheet` drops it.
    const knownForme = battleFormeSpecies(forme);
    if (knownForme) out.forme = knownForme;
    // An ability swap's ability (#6486, part 17): one the dex knows, in its
    // spelling; another label is dropped, as `parseCombatSheet` drops it.
    const knownAbility = knownAbilityName(ability);
    if (knownAbility) out.ability = knownAbility;
    return out;
}

const cueLevel = (value: unknown): number | null => int(value, 1, MAX_LEVEL);

/** 0 = the floor's own exit, plus every detour this build can build. */
const DETOUR_CODES: readonly number[] = [0, ...Object.values(DETOUR_WIRE_CODE)];
const detourCode = (value: unknown): number | null =>
    typeof value === 'number' && DETOUR_CODES.includes(value) ? value : null;

const moveWaitNote = (value: unknown): number | null => int(value, NOTE_AWAY, MAX_NOTE_SECONDS);

/** The party's word on leaving (doc 97 §5.3): a room we can build, and whether it goes. */
function partyLeave(value: unknown): PartyLeave | null {
    const exit = partyExit(value);
    const go = isRecord(value) ? flag(value['go']) : null;
    return exit === null || go === null ? null : { ...exit, go };
}

function partyExit(value: unknown): PartyExit | null {
    if (!isRecord(value)) return null;
    const secret = detourCode(value['secret']);
    const from = detourCode(value['from']);
    // Whether it lies below is the caller's check: it knows the floor.
    const landing = optional(value['landing'], v => int(v, 1, MAX_FLOOR));
    if (secret === null || from === null || bad(landing)) return null;
    return landing === undefined ? { secret, from } : { secret, from, landing };
}

export function parseFloorIntent(raw: unknown): FloorIntent | null {
    if (!isRecord(raw)) return null;
    switch (raw['kind']) {
        case 'move': {
            const to = tile(raw['to']);
            const roomIndex = optional(raw['roomIndex'], v => int(v, 0, 0xff));
            const spd = optional(raw['spd'], num);
            const swap = optional(raw['swap'], flag);
            const swapOffer = optional(raw['swapOffer'], flag);
            const ashore = optional(raw['ashore'], flag);
            const via = optional(raw['via'], movePath);
            if (!to || bad(roomIndex) || bad(spd) || bad(swap) || bad(swapOffer) || bad(ashore) || bad(via)) return null;
            return {
                kind: 'move',
                to,
                roomIndex: roomIndex ?? undefined,
                spd: spd ?? undefined,
                swap: swap ?? undefined,
                swapOffer: swapOffer ?? undefined,
                ashore: ashore ?? undefined,
                via: via && via.length > 0 ? via : undefined,
            };
        }
        case 'attack': {
            const direction = id(raw['direction']);
            const moveName = id(raw['moveName']);
            const spd = optional(raw['spd'], num);
            const hitVfx = optional(raw['vfx'], vfx);
            const followUp = optional(raw['followUp'], flag);
            const timing = strikeTiming(raw);
            if (!direction || !moveName || bad(spd) || bad(hitVfx) || bad(followUp) || !timing) return null;
            return {
                kind: 'attack',
                direction,
                moveName,
                spd: spd ?? undefined,
                vfx: hitVfx ?? undefined,
                followUp: followUp ?? undefined,
                ...timing,
            };
        }
        case 'claimItem': {
            const at = tile(raw['at']);
            const key = itemKey(raw['itemKey']);
            const missionId = optional(raw['missionId'], value => id(value));
            const consumed = optional(raw['consumed'], flag);
            if (!at || !key || bad(missionId) || bad(consumed)) return null;
            return {
                kind: 'claimItem',
                at,
                itemKey: key,
                missionId: missionId ?? undefined,
                consumed: consumed ?? undefined,
            };
        }
        case 'adoptMissionItem': {
            const missionId = id(raw['missionId']);
            return missionId ? { kind: 'adoptMissionItem', missionId } : null;
        }
        case 'dropItem': {
            const at = tile(raw['at']);
            const key = itemKey(raw['itemKey']);
            // A drop comes out of a bag slot, so one stack is the most there
            // can honestly be. Absent reads as 1 (the shape older clients
            // send); present-but-absurd is a refusal, per rule 1.
            const count = optional(raw['count'], v => int(v, 1, BALANCE.itemStackCap));
            const catcher = optional(raw['catcher'], v => id(v));
            if (!at || !key || bad(count) || bad(catcher)) return null;
            return {
                kind: 'dropItem',
                at,
                itemKey: key,
                count: count ?? undefined,
                catcher: catcher ?? undefined,
                ...parseBoxFoe(raw['boxFoe']),
                ...(raw['spawned'] === true ? { spawned: true as const } : {}),
            };
        }
        case 'throwItem': {
            const direction = oneOf(raw['direction'], DIR_ORDER);
            const key = itemKey(raw['itemKey']);
            const spd = optional(raw['spd'], num);
            const sheet = optional(raw['sheet'], parseCombatSheet);
            const flight = optional(raw['flight'], itemFlight);
            const hitDelayMs = optional(raw['hitDelayMs'], strikeMs);
            const animMs = optional(raw['animMs'], strikeMs);
            if (!direction || !key || bad(spd) || bad(sheet) || bad(flight) || bad(hitDelayMs) || bad(animMs)) return null;
            return {
                kind: 'throwItem',
                direction,
                itemKey: key,
                spd: spd ?? undefined,
                ...(sheet !== undefined ? { sheet } : {}),
                ...(flight !== undefined ? { flight } : {}),
                ...(hitDelayMs !== undefined ? { hitDelayMs } : {}),
                ...(animMs !== undefined ? { animMs } : {}),
            };
        }
        case 'reviveTeammate': {
            const targetPeerId = id(raw['targetPeerId']);
            if (!targetPeerId) return null;
            return { kind: 'reviveTeammate', targetPeerId };
        }
        case 'itemHitPeer': {
            const targetPeerId = id(raw['targetPeerId']);
            const key = itemKey(raw['itemKey']);
            if (!targetPeerId || !key) return null;
            return { kind: 'itemHitPeer', targetPeerId, itemKey: key };
        }
        case 'attackHitPeer': {
            const targetPeerId = id(raw['targetPeerId']);
            const hit = peerHit(raw);
            const moveName = optional(raw['moveName'], v => id(v));
            const hitVfx = optional(raw['vfx'], vfx);
            const speed = optional(raw['speed'], num);
            if (!targetPeerId || !hit) return null;
            if (bad(moveName) || bad(hitVfx) || bad(speed)) return null;
            return {
                kind: 'attackHitPeer',
                targetPeerId,
                ...hit,
                moveName: moveName ?? undefined,
                vfx: hitVfx ?? undefined,
                speed: speed ?? undefined,
            };
        }
        case 'faint': {
            const by = optional(raw['by'], v => id(v));
            if (bad(by)) return null;
            return { kind: 'faint', by: by ?? undefined };
        }
        case 'forfeit':
            return { kind: 'forfeit' };
        case 'stairsWait': {
            // The transition id is a per-floor monotonic watermark, not a
            // quantity: it only orders this sender's on/off changes. Absent
            // remains valid for mixed-build parties.
            const waiting = flag(raw['waiting']);
            const floor = optional(raw['floor'], v =>
                int(v, 0, Number.MAX_SAFE_INTEGER),
            );
            const transitionId = optional(raw['transitionId'], v =>
                int(v, 1, Number.MAX_SAFE_INTEGER),
            );
            const deciding = optional(raw['deciding'], flag);
            const restock = optional(raw['restock'], flag);
            const leave = optional(raw['leave'], partyExit);
            const note = optional(raw['note'], moveWaitNote);
            if (bad(note) || bad(restock)) return null;
            if (waiting === null || bad(floor) || bad(transitionId) || bad(deciding) || bad(leave)) return null;
            // A landing with no floor to hold it against is refused too.
            if (leave && !landsBelow(leave, floor ?? Infinity)) return null;
            return {
                kind: 'stairsWait',
                waiting,
                floor: floor ?? undefined,
                transitionId: transitionId ?? undefined,
                ...(deciding !== undefined ? { deciding } : {}),
                ...(restock !== undefined ? { restock } : {}),
                ...(note !== undefined ? { note } : {}),
                ...(leave !== undefined ? { leave } : {}),
            };
        }
        case 'shopkeeperSwap': {
            const from = tile(raw['from']);
            const to = tile(raw['to']);
            if (!from || !to) return null;
            return { kind: 'shopkeeperSwap', from, to };
        }
        case 'kecleonTheft': {
            const cause = optional(raw['cause'], v => oneOf(v, ['unpaid', 'assault'] as const));
            if (bad(cause)) return null;
            return { kind: 'kecleonTheft', cause: cause ?? undefined };
        }
        case 'kecleonCheckout': {
            const action = oneOf(raw['action'], ['paid', 'returned'] as const);
            const items = optional(raw['items'], v => list(v, 32, entry => tile(entry)));
            const transactionId = optional(raw['transactionId'], v =>
                int(v, 1, Number.MAX_SAFE_INTEGER),
            );
            if (!action || bad(items) || bad(transactionId)) return null;
            return {
                kind: 'kecleonCheckout',
                action,
                items: items ?? undefined,
                transactionId: transactionId ?? undefined,
            };
        }
        case 'defeatEnemy': {
            const enemyId = id(raw['enemyId']);
            const byPlayer = optional(raw['byPlayer'], flag);
            if (!enemyId || bad(byPlayer)) return null;
            return { kind: 'defeatEnemy', enemyId, byPlayer: byPlayer ?? undefined };
        }
        case 'damageEnemy': {
            const enemyId = id(raw['enemyId']);
            const damage = amount(raw['damage']);
            if (!enemyId || damage === null) return null;
            return { kind: 'damageEnemy', enemyId, damage };
        }
        case 'damageEscort': {
            const escortId = id(raw['escortId']);
            const damage = amount(raw['damage']);
            if (!escortId?.startsWith('escort-') || damage === null) return null;
            return { kind: 'damageEscort', escortId, damage };
        }
        case 'enemyEffect': {
            const enemyId = id(raw['enemyId']);
            const status = optional(raw['status'], statuses);
            const stages = optional(raw['boosts'], boosts);
            if (!enemyId || bad(status) || bad(stages)) return null;
            return {
                kind: 'enemyEffect',
                enemyId,
                status: status ?? undefined,
                boosts: stages ?? undefined,
            };
        }
        // A trap report (doc 30 §1.2). The trap TYPE is checked against the
        // table for the same reason `itemKey` is checked against the
        // registry: it becomes a sprite key and a display name on every
        // receiving floor. `status`/`boosts` reuse the `enemyEffect`
        // validators — they end up in the same `applyReplicatedEnemyEffect`.
        case 'trapSprung': {
            const at = tile(raw['at']);
            const type = trapType(raw['trapType']);
            const outcome = oneOf(raw['outcome'], ['sprung', 'revealed', 'smashed'] as const);
            const reportId = int(raw['reportId'], 1, Number.MAX_SAFE_INTEGER);
            const targetPeerId = optional(raw['targetPeerId'], v => id(v));
            const targetEnemyId = optional(raw['targetEnemyId'], v => id(v));
            const status = optional(raw['status'], statuses);
            const stages = optional(raw['boosts'], boosts);
            if (!at || !type || !outcome || reportId === null) return null;
            if (bad(targetPeerId) || bad(targetEnemyId) || bad(status) || bad(stages)) return null;
            return {
                kind: 'trapSprung',
                reportId,
                at,
                trapType: type,
                outcome,
                targetPeerId: targetPeerId ?? undefined,
                targetEnemyId: targetEnemyId ?? undefined,
                status: status ?? undefined,
                boosts: stages ?? undefined,
            };
        }
        case 'breakWall': {
            const at = tile(raw['at']);
            return at ? { kind: 'breakWall', at } : null;
        }
        case 'wait': {
            const spd = optional(raw['spd'], num);
            if (bad(spd)) return null;
            return { kind: 'wait', spd: spd ?? undefined, ...(raw['chargeLost'] === true ? { chargeLost: true as const } : {}) };
        }
        case 'completeMission': {
            const missionId = id(raw['missionId']);
            return missionId ? { kind: 'completeMission', missionId } : null;
        }
        case 'leaveRun':
            return { kind: 'leaveRun' };
        case 'strike': {
            const moveName = optional(raw['moveName'], v => id(v));
            const struggle = optional(raw['struggle'], v => (v === true ? true : null));
            const direction = oneOf(raw['direction'], DIR_ORDER);
            const spd = optional(raw['spd'], num);
            const sheet = parseCombatSheet(raw['sheet']);
            const hitDelayMs = optional(raw['hitDelayMs'], strikeMs);
            const animMs = optional(raw['animMs'], strikeMs);
            if (!direction || !sheet || bad(moveName) || bad(spd) || bad(hitDelayMs) || bad(animMs)) {
                return null;
            }
            // Struggle is sent as the regular attack, so never beside a move.
            if (bad(struggle) || (struggle && moveName !== undefined)) return null;
            // The links paid for: only beside the move that heads them, and
            // only moves the sheet holds.
            const paidMoves = optional(raw['paidMoves'], v =>
                list(v, BALANCE.maxLinkedMoves, entry => {
                    const move = id(entry);
                    return move && sheet.moves?.includes(move) ? move : null;
                }),
            );
            if (bad(paidMoves) || (paidMoves && !moveName)) return null;
            return {
                kind: 'strike',
                moveName: moveName ?? undefined,
                ...(struggle ? { struggle } : {}),
                ...(paidMoves ? { paidMoves } : {}),
                direction,
                spd: spd ?? undefined,
                sheet,
                hitDelayMs: hitDelayMs ?? undefined,
                animMs: animMs ?? undefined,
            };
        }
        case 'useItem': {
            const key = itemKey(raw['itemKey']);
            const target = optional(raw['target'], v => id(v));
            const action = optional(raw['action'], itemAction);
            const direction = optional(raw['direction'], v => oneOf(v, DIR_ORDER));
            const spd = optional(raw['spd'], num);
            const sheet = optional(raw['sheet'], parseCombatSheet);
            if (!key || bad(target) || bad(action) || bad(direction) || bad(spd) || bad(sheet)) return null;
            return {
                kind: 'useItem',
                itemKey: key,
                target: target ?? undefined,
                action: action ?? undefined,
                direction: direction ?? undefined,
                spd: spd ?? undefined,
                sheet: sheet ?? undefined,
            };
        }
        case 'peerCue': {
            const cue = oneOf(raw['cue'], PEER_CUES);
            const level = optional(raw['level'], cueLevel);
            const forme = optional(raw['forme'], v => id(v));
            const key = optional(raw['itemKey'], itemKey);
            const targetPeerId = optional(raw['targetPeerId'], v => id(v));
            if (!cue || bad(level) || bad(forme) || bad(key) || bad(targetPeerId)) return null;
            return {
                kind: 'peerCue',
                cue,
                level: level ?? undefined,
                forme: forme ?? undefined,
                itemKey: key ?? undefined,
                targetPeerId: targetPeerId ?? undefined,
            };
        }
        default:
            return null;
    }
}

/**
 * An intent envelope. `from` survives the parse so older peers still read the
 * wire they were built for, but NOTHING downstream may trust it — the
 * transport's `context.peerId` is the sender (F2 / `table-session.ts`'s rule:
 * "otherwise any peer could act as any seat").
 */
export function parseIntentEnvelope(raw: unknown): IntentEnvelope | null {
    if (!isRecord(raw)) return null;
    const from = text(raw['from']);
    const sentAt = num(raw['sentAt']);
    const seq = optional(raw['seq'], value => int(value, 1, Number.MAX_SAFE_INTEGER));
    const floor = optional(raw['floor'], value => int(value, 0, Number.MAX_SAFE_INTEGER));
    const intent = parseFloorIntent(raw['intent']);
    if (from === null || sentAt === null || bad(seq) || bad(floor) || !intent) return null;
    return { from, intent, sentAt, seq: seq ?? undefined, floor: floor ?? undefined };
}

/**
 * The part of the floor number a message was sent from (`FloorPlaceField`).
 * Undefined from a build that does not say, or for anything that is not one.
 */
export function parseFloorPlace(raw: unknown): number | undefined {
    return isRecord(raw) ? int(raw['place'], 0, 0xff) ?? undefined : undefined;
}

// ─── floor: events (host → everyone) ───

/**
 * The hits of one event. `withLog` is true on an event that carries a `log`
 * (`strikeResolved`, `itemUsed`): only there does a hit's `logTo` mean
 * anything, so anywhere else it is dropped like any field a hit does not have.
 */
function replicatedHits(value: unknown, withLog = false): ReplicatedHit[] | null {
    return list(value, MAX_HITS, entry => {
        if (!isRecord(entry)) return null;
        const targetPeerId = optional(entry['targetPeerId'], v => id(v));
        const targetEnemyId = optional(entry['targetEnemyId'], v => id(v));
        const targetEscortId = optional(entry['targetEscortId'], v => id(v));
        const miss = optional(entry['miss'], flag);
        const damage = amount(entry['damage']);
        const crit = optional(entry['crit'], flag);
        const eff = optional(entry['eff'], num);
        const status = optional(entry['status'], statuses);
        const stages = optional(entry['boosts'], boosts);
        const cured = optional(entry['cured'], statuses);
        const levelAfter = optional(entry['levelAfter'], cueLevel);
        const heal = optional(entry['heal'], amount);
        const hpAfter = optional(entry['hpAfter'], v => int(v, 0, Number.MAX_SAFE_INTEGER));
        const fainted = optional(entry['fainted'], flag);
        const flight = optional(entry['flight'], itemFlight);
        const displacementResult = optional(entry['displacement'], displacement);
        // Grouping is a nicety: a bad index drops the field, never the hit.
        // `groupHitLogs` checks it against the event's log once all are read.
        const logTo = withLog ? optional(entry['logTo'], v => int(v, 0, MAX_LOG_LINES)) : undefined;
        // The supporters' EXP share: only `true` means anything, and only on
        // a logged event (an actor's own action). Anything else drops the
        // field, never the hit.
        const support = withLog && entry['support'] === true;
        // The forme the target's ability took on this hit (#6486, part 19):
        // only one the battle-formes table names, in its spelling. Anything
        // else drops the field, never the hit.
        const formeAfter = battleFormeSpecies(entry['formeAfter']);
        // The target's bag item sends it away (doc 88 §8 EX-6c): only `true`
        // means anything, and only for a player. Anything else drops it.
        const warp = entry['warp'] === true && typeof targetPeerId === 'string';
        // The type its bag item turned it into (doc 88 §8 EX-6g), by the same
        // rule: one of the 18, and only for a player.
        const typeShift = typeof targetPeerId === 'string' ? pokemonType(entry['typeShift']) : undefined;
        // Its stocks and its Grudge (EX-6h), only a player's and by the same
        // rule: anything else drops the field, never the hit.
        const stockpile = typeof targetPeerId === 'string' ? optional(entry['stockpile'], stockpileCount) : undefined;
        const grudge = entry['grudge'] === true && typeof targetPeerId === 'string';
        if (damage === null) return null;
        if (bad(targetPeerId) || bad(targetEnemyId) || bad(targetEscortId) || bad(miss) || bad(crit)) return null;
        if (
            bad(eff) || bad(status) || bad(stages) || bad(heal) || bad(hpAfter) || bad(fainted) ||
            bad(flight) || bad(displacementResult) || bad(cured) || bad(levelAfter)
        ) return null;
        // Absent stays absent: an `enemyActed` hit from an older host has
        // none of these fields, and must read back exactly as it was sent.
        const outcome: Pick<ReplicatedHit, 'hpAfter' | 'fainted' | 'cured' | 'levelAfter' | 'logTo' | 'support' | 'formeAfter' | 'warp' | 'typeShift' | 'stockpile' | 'grudge'> = {};
        if (warp) outcome.warp = true;
        if (typeShift) outcome.typeShift = typeShift;
        if (typeof stockpile === 'number') outcome.stockpile = stockpile;
        if (grudge) outcome.grudge = true;
        if (formeAfter !== undefined) outcome.formeAfter = formeAfter;
        if (hpAfter !== undefined) outcome.hpAfter = hpAfter;
        if (fainted !== undefined) outcome.fainted = fainted;
        if (cured !== undefined) outcome.cured = cured;
        if (levelAfter !== undefined) outcome.levelAfter = levelAfter;
        if (typeof logTo === 'number') outcome.logTo = logTo;
        if (support) outcome.support = true;
        return {
            targetPeerId: targetPeerId ?? undefined,
            targetEnemyId: targetEnemyId ?? undefined,
            targetEscortId: targetEscortId ?? undefined,
            miss: miss ?? undefined,
            damage,
            crit: crit ?? undefined,
            eff: eff ?? undefined,
            status: status ?? undefined,
            boosts: stages ?? undefined,
            heal: heal ?? undefined,
            flight: flight ?? undefined,
            displacement: displacementResult ?? undefined,
            ...outcome,
        };
    });
}

/**
 * The one hit a message carries by itself (`PeerHit`): the same row an
 * event's hit is, by the same rules, so a malformed field refuses it.
 */
function peerHit(raw: Record<string, unknown>): PeerHit | null {
    const [hit] = replicatedHits([raw]) ?? [];
    return hit ? peerHitOf(hit) : null;
}

/**
 * Drops every hit's `logTo` that does not index the event's `log` (doc 55
 * §4.2): one past `log.length`, or one below an earlier hit's, counted across
 * the event's hits in wire order. A bad value drops the field, never the
 * event, so the observer falls back to printing the log as one block.
 */
function groupHitLogs(hits: readonly ReplicatedHit[], logLength: number): void {
    let from = 0;
    for (const hit of hits) {
        if (hit.logTo === undefined) continue;
        if (hit.logTo > logLength || hit.logTo < from) delete hit.logTo;
        else from = hit.logTo;
    }
}

/** One swing of a resolved action (`ResolvedStrike`). */
function resolvedStrike(value: unknown): ResolvedStrike | null {
    if (!isRecord(value)) return null;
    const hitVfx = vfx(value['vfx']);
    const sfx = optional(value['sfx'], strikeSfx);
    const hits = replicatedHits(value['hits'], true);
    if (!hitVfx || !hits || bad(sfx)) return null;
    return sfx === undefined ? { vfx: hitVfx, hits } : { vfx: hitVfx, sfx, hits };
}

/** An intent's envelope seq, echoed by the outcome that answers it. */
const actionSeq = (value: unknown): number | null => int(value, 1, Number.MAX_SAFE_INTEGER);

/** More decoys than a floor can hold at once (one per caster) is no list. */
const MAX_DECOYS = 32;

/** One standing decoy on the host's board (`DecoyState`). */
function decoyState(value: unknown): DecoyState | null {
    if (!isRecord(value)) return null;
    const decoyId = id(value['id']);
    const at = tile(value['at']);
    const ally = flag(value['ally']);
    const hp = int(value['hp'], 1, Number.MAX_SAFE_INTEGER);
    const level = int(value['level'], 1, MAX_LEVEL);
    if (!decoyId?.startsWith('decoy-') || !at || ally === null || hp === null || level === null) return null;
    return { id: decoyId, at, ally, hp, level };
}

const DECOY_CARRIERS: ReadonlySet<string> = new Set(DECOY_CARRIER_KINDS);

/**
 * A floor event body, with the host's decoy list on the kinds that carry it
 * (doc 55 §4.12). A malformed list drops the FIELD and keeps the event: the
 * event still holds its seq, and the next carrier brings the list again.
 */
function parseFloorEventBody(raw: unknown): FloorEventBody | null {
    const body = parseFloorEventCore(raw);
    if (!body || !isRecord(raw) || raw['decoys'] === undefined || !DECOY_CARRIERS.has(body.kind)) return body;
    const decoys = list(raw['decoys'], MAX_DECOYS, decoyState);
    return decoys ? { ...body, decoys } as FloorEventBody : body;
}

function parseFloorEventCore(raw: unknown): FloorEventBody | null {
    if (!isRecord(raw)) return null;
    switch (raw['kind']) {
        case 'intentsSeen': {
            if (!isRecord(raw['through'])) return null;
            const through: Record<string, number> = {};
            for (const [peerId, value] of Object.entries(raw['through'])) {
                const seq = int(value, 1, Number.MAX_SAFE_INTEGER);
                if (!id(peerId) || seq === null) return null;
                through[peerId] = seq;
            }
            return { kind: 'intentsSeen', through };
        }
        case 'peerMoved': {
            const peerId = id(raw['peerId']);
            const to = tile(raw['to']);
            const roomIndex = optional(raw['roomIndex'], v => int(v, 0, 0xff));
            const spd = optional(raw['spd'], num);
            const free = optional(raw['free'], flag);
            const swap = optional(raw['swap'], flag);
            const ashore = optional(raw['ashore'], flag);
            const via = optional(raw['via'], movePath);
            if (!peerId || !to || bad(roomIndex) || bad(spd) || bad(free) || bad(swap) || bad(ashore) || bad(via)) {
                return null;
            }
            return {
                kind: 'peerMoved',
                peerId,
                to,
                roomIndex: roomIndex ?? undefined,
                spd: spd ?? undefined,
                free: free ?? undefined,
                swap: swap ?? undefined,
                ashore: ashore ?? undefined,
                via: via && via.length > 0 ? via : undefined,
            };
        }
        case 'peerActed': {
            const peerId = id(raw['peerId']);
            const direction = id(raw['direction']);
            const moveName = id(raw['moveName']);
            const spd = optional(raw['spd'], num);
            const hitVfx = optional(raw['vfx'], vfx);
            const followUp = optional(raw['followUp'], flag);
            const timing = strikeTiming(raw);
            if (!peerId || !direction || !moveName || bad(spd) || bad(hitVfx) || bad(followUp) || !timing) {
                return null;
            }
            return {
                kind: 'peerActed',
                peerId,
                direction,
                moveName,
                spd: spd ?? undefined,
                vfx: hitVfx ?? undefined,
                followUp: followUp ?? undefined,
                ...timing,
            };
        }
        case 'peerWaited': {
            const peerId = id(raw['peerId']);
            const spd = optional(raw['spd'], num);
            if (!peerId || bad(spd)) return null;
            return {
                kind: 'peerWaited',
                peerId,
                spd: spd ?? undefined,
                ...(raw['timedOut'] === true ? { timedOut: true as const } : {}),
                ...(raw['chargeLost'] === true ? { chargeLost: true as const } : {}),
            };
        }
        case 'roundAdvanced': {
            const round = int(raw['round'], 0, Number.MAX_SAFE_INTEGER);
            if (round === null) return null;
            return { kind: 'roundAdvanced', round };
        }
        case 'itemClaimed': {
            const peerId = id(raw['peerId']);
            const at = tile(raw['at']);
            const key = itemKey(raw['itemKey']);
            const instanceId = id(raw['instanceId']);
            const missionId = optional(raw['missionId'], value => id(value));
            const recipientPeerId = optional(raw['recipientPeerId'], value => id(value));
            const ownerPending = optional(raw['ownerPending'], flag);
            const count = optional(raw['count'], v => int(v, 1, BALANCE.itemStackCap));
            const shopPrice = optional(raw['shopPrice'], amount);
            const consumed = optional(raw['consumed'], flag);
            if (!peerId || !at || !key || !instanceId) return null;
            if (
                bad(missionId) || bad(recipientPeerId) || bad(ownerPending) ||
                bad(count) || bad(shopPrice) || bad(consumed)
            ) return null;
            if ((missionId === undefined) !== (recipientPeerId === undefined)) return null;
            if (ownerPending !== undefined && (missionId === undefined || recipientPeerId !== peerId)) {
                return null;
            }
            return {
                kind: 'itemClaimed',
                peerId,
                at,
                itemKey: key,
                instanceId,
                missionId: missionId ?? undefined,
                recipientPeerId: recipientPeerId ?? undefined,
                ownerPending: ownerPending ?? undefined,
                count: count ?? undefined,
                shopPrice: shopPrice ?? undefined,
                consumed: consumed ?? undefined,
            };
        }
        case 'missionItemAdopted': {
            const missionId = id(raw['missionId']);
            const recipientPeerId = id(raw['recipientPeerId']);
            if (!missionId || !recipientPeerId) return null;
            return { kind: 'missionItemAdopted', missionId, recipientPeerId };
        }
        case 'itemDropped': {
            const byPeerId = id(raw['byPeerId']);
            const at = tile(raw['at']);
            const key = itemKey(raw['itemKey']);
            const instanceId = id(raw['instanceId']);
            const count = optional(raw['count'], v => int(v, 1, BALANCE.itemStackCap));
            const catcherPeerId = optional(raw['catcherPeerId'], v => id(v));
            if (!byPeerId || !at || !key || !instanceId || bad(count) || bad(catcherPeerId)) {
                return null;
            }
            return {
                kind: 'itemDropped',
                byPeerId,
                at,
                itemKey: key,
                count: count ?? undefined,
                instanceId,
                catcherPeerId: catcherPeerId ?? undefined,
                ...parseBoxFoe(raw['boxFoe']),
                ...(raw['spawned'] === true ? { spawned: true as const } : {}),
            };
        }
        case 'peerThrew': {
            const peerId = id(raw['peerId']);
            const direction = oneOf(raw['direction'], DIR_ORDER);
            const key = itemKey(raw['itemKey']);
            const flight = optional(raw['flight'], itemFlight);
            const hitDelayMs = optional(raw['hitDelayMs'], strikeMs);
            const animMs = optional(raw['animMs'], strikeMs);
            const impactMs = optional(raw['impactMs'], strikeMs);
            if (!peerId || !direction || !key || bad(flight) || bad(hitDelayMs) || bad(animMs) || bad(impactMs)) return null;
            return {
                kind: 'peerThrew',
                peerId,
                direction,
                itemKey: key,
                ...(flight !== undefined ? { flight } : {}),
                ...(hitDelayMs !== undefined ? { hitDelayMs } : {}),
                ...(animMs !== undefined ? { animMs } : {}),
                ...(impactMs !== undefined ? { impactMs } : {}),
            };
        }
        case 'peerRevived': {
            const peerId = id(raw['peerId']);
            const byPeerId = id(raw['byPeerId']);
            if (!peerId || !byPeerId) return null;
            return { kind: 'peerRevived', peerId, byPeerId };
        }
        case 'reviveRejected': {
            // Same two ids as peerRevived, opposite verdict — the reviver
            // (`byPeerId`) refunds the seed it already spent.
            const peerId = id(raw['peerId']);
            const byPeerId = id(raw['byPeerId']);
            if (!peerId || !byPeerId) return null;
            return { kind: 'reviveRejected', peerId, byPeerId };
        }
        case 'peerItemApplied': {
            const targetPeerId = id(raw['targetPeerId']);
            const byPeerId = id(raw['byPeerId']);
            const key = itemKey(raw['itemKey']);
            if (!targetPeerId || !byPeerId || !key) return null;
            return { kind: 'peerItemApplied', targetPeerId, byPeerId, itemKey: key };
        }
        case 'peerAttackApplied': {
            const targetPeerId = id(raw['targetPeerId']);
            const byPeerId = id(raw['byPeerId']);
            const hit = peerHit(raw);
            const moveName = optional(raw['moveName'], v => id(v));
            const hitVfx = optional(raw['vfx'], vfx);
            if (!targetPeerId || !byPeerId || !hit) return null;
            if (bad(moveName) || bad(hitVfx)) return null;
            return {
                kind: 'peerAttackApplied',
                targetPeerId,
                byPeerId,
                ...hit,
                moveName: moveName ?? undefined,
                vfx: hitVfx ?? undefined,
            };
        }
        case 'peerFainted': {
            const peerId = id(raw['peerId']);
            const by = optional(raw['by'], v => id(v));
            if (!peerId || bad(by)) return null;
            return { kind: 'peerFainted', peerId, by: by ?? undefined };
        }
        case 'peerAtStairs': {
            const peerId = id(raw['peerId']);
            const waiting = flag(raw['waiting']);
            const transitionId = optional(raw['transitionId'], v =>
                int(v, 1, Number.MAX_SAFE_INTEGER),
            );
            const deciding = optional(raw['deciding'], flag);
            const restock = optional(raw['restock'], flag);
            const leave = optional(raw['leave'], partyLeave);
            const note = optional(raw['note'], moveWaitNote);
            if (bad(note) || bad(restock)) return null;
            if (!peerId || waiting === null || bad(transitionId) || bad(deciding) || bad(leave)) return null;
            return {
                kind: 'peerAtStairs',
                peerId,
                waiting,
                transitionId: transitionId ?? undefined,
                ...(deciding !== undefined ? { deciding } : {}),
                ...(restock !== undefined ? { restock } : {}),
                ...(note !== undefined ? { note } : {}),
                ...(leave !== undefined ? { leave } : {}),
            };
        }
        case 'peerForfeited': {
            const peerId = id(raw['peerId']);
            const reason = oneOf(raw['reason'], ['quit', 'disconnect'] as const);
            if (!peerId || !reason) return null;
            return { kind: 'peerForfeited', peerId, reason };
        }
        case 'matchEnded': {
            const winnerTeam = nullable(raw['winnerTeam'], v => id(v));
            const reason = oneOf(raw['reason'], ['ko', 'turnLimit', 'forfeit'] as const);
            const game = int(raw['game'], 1, Number.MAX_SAFE_INTEGER);
            if (broken(winnerTeam) || !reason || game === null) return null;
            return { kind: 'matchEnded', winnerTeam: winnerTeam ?? null, reason, game };
        }
        case 'matchRestarted': {
            const game = int(raw['game'], 1, Number.MAX_SAFE_INTEGER);
            const round = int(raw['round'], 0, Number.MAX_SAFE_INTEGER);
            if (game === null || round === null) return null;
            return { kind: 'matchRestarted', game, round };
        }
        case 'missionCompleted': {
            const missionId = id(raw['missionId']);
            const byPeerId = id(raw['byPeerId']);
            if (!missionId || !byPeerId) return null;
            return { kind: 'missionCompleted', missionId, byPeerId };
        }
        case 'enemyDefeated': {
            const enemyId = id(raw['enemyId']);
            const byPeerId = id(raw['byPeerId']);
            // The host's frozen EXP roster. Bounded by the party ceiling —
            // a forged list can name at most the peers that fit on a floor.
            const participants = optional(raw['participants'], v =>
                list(v, MAX_PEERS_IN_SNAPSHOT, entry => id(entry)),
            );
            // The host's regular-only EXP verdict; absent pays in full.
            const regularOnly = optional(raw['regularOnly'], flag);
            if (!enemyId || !byPeerId || bad(participants) || bad(regularOnly)) return null;
            return {
                kind: 'enemyDefeated',
                enemyId,
                byPeerId,
                participants: participants ?? undefined,
                ...(regularOnly !== undefined ? { regularOnly } : {}),
            };
        }
        case 'enemyReinforced': {
            const enemyId = id(raw['enemyId']);
            const species = id(raw['species']);
            const level = int(raw['level'], 1, MAX_LEVEL);
            const at = tile(raw['at']);
            const shiny = optional(raw['shiny'], flag);
            const coatDraw = optional(raw['coatDraw'], coatDrawIn);
            if (!enemyId || !species || level === null || !at || bad(shiny) || bad(coatDraw)) return null;
            return {
                kind: 'enemyReinforced',
                enemyId,
                species,
                level,
                at,
                shiny: shiny ?? undefined,
                ...(coatDraw !== undefined ? { coatDraw } : {}),
            };
        }
        case 'enemyActed': {
            const enemyId = id(raw['enemyId']);
            const action = oneOf(raw['action'], ['move', 'attack'] as const);
            const direction = id(raw['direction']);
            const to = optional(raw['to'], tile);
            const moveName = optional(raw['moveName'], v => id(v));
            const at = optional(raw['at'], tile);
            const hits = optional(raw['hits'], replicatedHits);
            const end = optional(raw['end'], shotEnd);
            const swap = optional(raw['swap'], flag);
            if (!enemyId || !action || !direction) return null;
            if (bad(to) || bad(moveName) || bad(at) || bad(hits) || bad(end) || bad(swap)) return null;
            return {
                kind: 'enemyActed',
                enemyId,
                action,
                direction,
                to: to ?? undefined,
                moveName: moveName ?? undefined,
                at: at ?? undefined,
                hits: hits ?? undefined,
                ...(end ? { end } : {}),
                swap: swap ?? undefined,
            };
        }
        case 'enemyHpSet': {
            const enemyId = id(raw['enemyId']);
            // -1 is the "no authoritative HP yet" sentinel (EnemyLiveState).
            const hp = int(raw['hp'], -1, Number.MAX_SAFE_INTEGER);
            const byPeerId = optional(raw['byPeerId'], v => id(v));
            if (!enemyId || hp === null || bad(byPeerId)) return null;
            return { kind: 'enemyHpSet', enemyId, hp, byPeerId: byPeerId ?? undefined };
        }
        case 'escortMoved': {
            const escortId = id(raw['escortId']);
            const to = tile(raw['to']);
            const direction = id(raw['direction']);
            if (!escortId?.startsWith('escort-') || !to || !direction) return null;
            return { kind: 'escortMoved', escortId, to, direction };
        }
        case 'escortHpSet': {
            const escortId = id(raw['escortId']);
            const hp = int(raw['hp'], 0, Number.MAX_SAFE_INTEGER);
            if (!escortId?.startsWith('escort-') || hp === null) return null;
            return { kind: 'escortHpSet', escortId, hp };
        }
        case 'escortDefeated': {
            const escortId = id(raw['escortId']);
            return escortId?.startsWith('escort-') ? { kind: 'escortDefeated', escortId } : null;
        }
        case 'escortRevived': {
            const escortId = id(raw['escortId']);
            const hp = int(raw['hp'], 1, Number.MAX_SAFE_INTEGER);
            if (!escortId?.startsWith('escort-') || hp === null) return null;
            return { kind: 'escortRevived', escortId, hp };
        }
        case 'escortsCarried':
            return { kind: 'escortsCarried' };
        case 'enemyEffectSet': {
            const enemyId = id(raw['enemyId']);
            const byPeerId = id(raw['byPeerId']);
            const status = optional(raw['status'], statuses);
            const stages = optional(raw['boosts'], boosts);
            const ended = optional(raw['ended'], statuses);
            if (!enemyId || !byPeerId || bad(status) || bad(stages) || bad(ended)) return null;
            return {
                kind: 'enemyEffectSet',
                enemyId,
                byPeerId,
                status: status ?? undefined,
                boosts: stages ?? undefined,
                ...(ended ? { ended } : {}),
            };
        }
        case 'moveRejected': {
            const peerId = id(raw['peerId']);
            const at = tile(raw['at']);
            const reason = oneOf(raw['reason'], ['occupied', 'allowance'] as const);
            if (!peerId || !at || !reason) return null;
            return { kind: 'moveRejected', peerId, at, reason };
        }
        case 'itemClaimRejected': {
            const peerId = id(raw['peerId']);
            const at = tile(raw['at']);
            const key = itemKey(raw['itemKey']);
            const outOfReach = optional(raw['outOfReach'], flag);
            if (!peerId || !at || !key || bad(outOfReach)) return null;
            return {
                kind: 'itemClaimRejected',
                peerId,
                at,
                itemKey: key,
                ...(outOfReach ? { outOfReach: true as const } : {}),
            };
        }
        case 'shopTurnedHostile': {
            const byPeerId = id(raw['byPeerId']);
            const value = optional(raw['value'], amount);
            if (!byPeerId || bad(value)) return null;
            return { kind: 'shopTurnedHostile', byPeerId, value: value ?? undefined };
        }
        case 'shopDebtSettled': {
            const peerId = id(raw['peerId']);
            const action = oneOf(raw['action'], ['paid', 'returned'] as const);
            const transactionId = optional(raw['transactionId'], v =>
                int(v, 1, Number.MAX_SAFE_INTEGER),
            );
            const items = list(raw['items'], 32, entry => {
                if (!isRecord(entry)) return null;
                const at = tile(entry['at']);
                const instanceId = id(entry['instanceId']);
                const key = itemKey(entry['itemKey']);
                const count = int(entry['count'], 1, BALANCE.itemStackCap);
                const price = amount(entry['price']);
                if (!at || !instanceId || !key || count === null || price === null) return null;
                return { at, instanceId, itemKey: key, count, price };
            });
            if (!peerId || !action || !items || bad(transactionId)) return null;
            return {
                kind: 'shopDebtSettled',
                peerId,
                action,
                transactionId: transactionId ?? undefined,
                items,
            };
        }
        case 'trapResolved': {
            const byPeerId = id(raw['byPeerId']);
            const at = tile(raw['at']);
            const type = trapType(raw['trapType']);
            const outcome = oneOf(raw['outcome'], ['sprung', 'revealed', 'smashed'] as const);
            const reportId = int(raw['reportId'], 1, Number.MAX_SAFE_INTEGER);
            const targetPeerId = optional(raw['targetPeerId'], v => id(v));
            const targetEnemyId = optional(raw['targetEnemyId'], v => id(v));
            const status = optional(raw['status'], statuses);
            const stages = optional(raw['boosts'], boosts);
            if (!byPeerId || !at || !type || !outcome || reportId === null) return null;
            if (bad(targetPeerId) || bad(targetEnemyId) || bad(status) || bad(stages)) return null;
            return {
                kind: 'trapResolved',
                byPeerId,
                reportId,
                at,
                trapType: type,
                outcome,
                targetPeerId: targetPeerId ?? undefined,
                targetEnemyId: targetEnemyId ?? undefined,
                status: status ?? undefined,
                boosts: stages ?? undefined,
            };
        }
        case 'windEjected':
            // Bodyless by design (doc 30 §1.3): the clock is shared, only the
            // verdict is the host's
            return { kind: 'windEjected' };
        case 'weatherSet': {
            const weather = sharedFloorWeather(raw);
            const announce = optional(raw['announce'], v => (v === true ? true : null));
            if (!weather || bad(announce)) return null;
            return announce ? { kind: 'weatherSet', ...weather, announce } : { kind: 'weatherSet', ...weather };
        }
        case 'scenePhase': {
            const scene = sceneState(raw);
            return scene ? { kind: 'scenePhase', ...scene } : null;
        }
        case 'wallBroken': {
            const at = tile(raw['at']);
            const by = id(raw['by']);
            return at && by ? { kind: 'wallBroken', at, by } : null;
        }
        case 'peerLeftFloor': {
            const peerId = id(raw['peerId']);
            if (!peerId) return null;
            const reason = optional(raw['reason'], v => oneOf(v, ['leftRun'] as const));
            if (bad(reason)) return null;
            return reason ? { kind: 'peerLeftFloor', peerId, reason } : { kind: 'peerLeftFloor', peerId };
        }
        case 'hostChanged': {
            const hostId = id(raw['hostId']);
            if (!hostId) return null;
            return { kind: 'hostChanged', hostId };
        }
        case 'strikeResolved': {
            const peerId = id(raw['peerId']);
            const seq = actionSeq(raw['seq']);
            const moveName = id(raw['moveName']);
            const direction = oneOf(raw['direction'], DIR_ORDER);
            const at = tile(raw['at']);
            const spd = optional(raw['spd'], num);
            const strikes = list(raw['strikes'], MAX_STRIKES, resolvedStrike);
            const self = optional(raw['self'], selfEffect);
            const log = logLines(raw['log']);
            const hitDelayMs = optional(raw['hitDelayMs'], strikeMs);
            const animMs = optional(raw['animMs'], strikeMs);
            const followUp = optional(raw['followUp'], v => (v === true ? true : null));
            const regular = optional(raw['regular'], v => (v === true ? true : null));
            // Only the attacker reads it, to earn its own rank points, and
            // no shared state does: a malformed list costs the points, never
            // the floor's outcome.
            const foeHurtBy = optional(raw['foeHurtBy'], v => list(v, MAX_MOVES, entry => id(entry))) ?? undefined;
            if (!peerId || seq === null || !moveName || !direction || !at || !strikes || !log) return null;
            if (bad(spd) || bad(self) || bad(hitDelayMs) || bad(animMs) || bad(followUp) || bad(regular)) return null;
            groupHitLogs(strikes.flatMap(strike => strike.hits), log.length);
            return {
                kind: 'strikeResolved',
                peerId,
                seq,
                moveName,
                ...(regular ? { regular } : {}),
                direction,
                at,
                spd: spd ?? undefined,
                strikes,
                self: self ?? undefined,
                log,
                ...(hitDelayMs !== undefined ? { hitDelayMs } : {}),
                ...(animMs !== undefined ? { animMs } : {}),
                ...(followUp ? { followUp } : {}),
                ...(foeHurtBy && foeHurtBy.length > 0 ? { foeHurtBy } : {}),
            };
        }
        case 'strikeRefused': {
            const peerId = id(raw['peerId']);
            const seq = actionSeq(raw['seq']);
            const reason = oneOf(raw['reason'], STRIKE_REFUSALS);
            if (!peerId || seq === null || !reason) return null;
            return { kind: 'strikeRefused', peerId, seq, reason };
        }
        case 'itemUsed': {
            const peerId = id(raw['peerId']);
            const seq = actionSeq(raw['seq']);
            const key = itemKey(raw['itemKey']);
            const action = optional(raw['action'], itemAction);
            const direction = optional(raw['direction'], v => oneOf(v, DIR_ORDER));
            const at = optional(raw['at'], tile);
            const flight = optional(raw['flight'], itemFlight);
            const displacementResult = optional(raw['displacement'], displacement);
            const hitVfx = optional(raw['vfx'], vfx);
            const spd = optional(raw['spd'], num);
            const hits = optional(raw['hits'], v => replicatedHits(v, true));
            const self = optional(raw['self'], selfEffect);
            const log = logLines(raw['log']);
            const hitDelayMs = optional(raw['hitDelayMs'], strikeMs);
            const animMs = optional(raw['animMs'], strikeMs);
            const impactMs = optional(raw['impactMs'], strikeMs);
            if (!peerId || seq === null || !key || !log) return null;
            if (
                bad(action) || bad(direction) || bad(at) || bad(flight) || bad(displacementResult) ||
                bad(hitVfx) || bad(spd) || bad(hits) || bad(self) || bad(hitDelayMs) || bad(animMs) ||
                bad(impactMs)
            ) return null;
            if (hits) groupHitLogs(hits, log.length);
            return {
                kind: 'itemUsed',
                peerId,
                seq,
                itemKey: key,
                action: action ?? undefined,
                direction: direction ?? undefined,
                at: at ?? undefined,
                flight: flight ?? undefined,
                displacement: displacementResult ?? undefined,
                vfx: hitVfx ?? undefined,
                spd: spd ?? undefined,
                hits: hits ?? undefined,
                self: self ?? undefined,
                log,
                ...(hitDelayMs !== undefined ? { hitDelayMs } : {}),
                ...(animMs !== undefined ? { animMs } : {}),
                ...(impactMs !== undefined ? { impactMs } : {}),
            };
        }
        case 'peerCue': {
            const peerId = id(raw['peerId']);
            const cue = oneOf(raw['cue'], PEER_CUES);
            const level = optional(raw['level'], cueLevel);
            const forme = optional(raw['forme'], v => id(v));
            const key = optional(raw['itemKey'], itemKey);
            const targetPeerId = optional(raw['targetPeerId'], v => id(v));
            if (!peerId || !cue || bad(level) || bad(forme) || bad(key) || bad(targetPeerId)) return null;
            return {
                kind: 'peerCue',
                peerId,
                cue,
                level: level ?? undefined,
                forme: forme ?? undefined,
                itemKey: key ?? undefined,
                targetPeerId: targetPeerId ?? undefined,
            };
        }
        case 'stateHash': {
            const hash = int(raw['hash'], 0, 0xffffffff);
            if (hash === null) return null;
            const round = raw['round'] === undefined ? undefined : int(raw['round'], 0, 0xffffffff);
            if (round === null) return null;
            return { kind: 'stateHash', hash, ...(round !== undefined ? { round } : {}) };
        }
        default:
            return null;
    }
}

export function parseFloorEvent(raw: unknown): FloorEvent | null {
    if (!isRecord(raw)) return null;
    const seq = int(raw['seq'], 0, Number.MAX_SAFE_INTEGER);
    const floor = int(raw['floor'], 0, Number.MAX_SAFE_INTEGER);
    const body = parseFloorEventBody(raw['body']);
    if (seq === null || floor === null || !body) return null;
    if (body.kind === 'peerAtStairs' && body.leave && !landsBelow(body.leave, floor)) return null;
    return { seq, floor, body };
}

// ─── floor: bounded event history ───

export function parseFloorHistoryRequest(raw: unknown): FloorHistoryRequest | null {
    if (!isRecord(raw)) return null;
    const floor = int(raw['floor'], 0, Number.MAX_SAFE_INTEGER);
    const requestId = int(raw['requestId'], 1, Number.MAX_SAFE_INTEGER);
    const afterSeq = int(raw['afterSeq'], 0, Number.MAX_SAFE_INTEGER);
    if (floor === null || requestId === null || afterSeq === null) return null;
    return { floor, requestId, afterSeq };
}

export function parseFloorHistoryPage(raw: unknown): FloorHistoryPage | null {
    const request = parseFloorHistoryRequest(raw);
    if (!request || !isRecord(raw)) return null;
    const throughSeq = int(raw['throughSeq'], 0, Number.MAX_SAFE_INTEGER);
    if (throughSeq === null) return null;
    if (raw['events'] === null) return { ...request, throughSeq, events: null };
    if (throughSeq < request.afterSeq || !Array.isArray(raw['events']) ||
        raw['events'].length !== Math.min(throughSeq - request.afterSeq, BALANCE.floorEventReplayPageSize)) {
        return null;
    }
    const events: FloorEvent[] = [];
    for (const rawEvent of raw['events']) {
        const event = parseFloorEvent(rawEvent);
        if (!event || event.floor !== request.floor || event.seq !== request.afterSeq + events.length + 1 ||
            event.body.kind === 'stateHash') return null;
        events.push(event);
    }
    return { ...request, throughSeq, events };
}

// ─── floor: snapshots (host → one requester) ───

function peerState(value: unknown, peerId: string): FloorPeerState | null {
    if (!isRecord(value)) return null;
    const pos = tile(value['pos']);
    const roomIndex = int(value['roomIndex'], 0, 0xff);
    const spent = int(value['spent'], 0, 8);
    const allowance = int(value['allowance'], 1, 8);
    if (!pos || roomIndex === null || spent === null || allowance === null) return null;
    // The KEY is the peer id, never the body's claim about itself — a
    // snapshot whose entry disagreed with its key would index one peer and
    // hash as another.
    return { peerId, pos, roomIndex, spent, allowance };
}

function enemyState(value: unknown): EnemyLiveState | null {
    if (!isRecord(value)) return null;
    const pos = enemyTile(value['pos']);
    const dir = id(value['dir']);
    const hp = int(value['hp'], -1, Number.MAX_SAFE_INTEGER);
    // '' and 0 are the "not known yet" identity (`EnemyLiveState`), and an
    // honest host can hold one, so they parse; a missing field does not.
    const species = text(value['species']);
    const level = int(value['level'], 0, MAX_LEVEL);
    const shiny = flag(value['shiny']);
    const coatDraw = optional(value['coatDraw'], coatDrawIn);
    if (!pos || !dir || hp === null || species === null || level === null || shiny === null || bad(coatDraw)) {
        return null;
    }
    // Both halves of the sentinel or neither: a named species at level 0,
    // or a level with no species, is not a state any reducer writes.
    if ((species === '') !== (level === 0)) return null;
    return { pos, dir, hp, species, level, shiny, ...(coatDraw !== undefined ? { coatDraw } : {}) };
}

/** A coat draw (`EnemyEntity.coatDraw`), bounded as the parked row holds it (`pmdRunStateSchema.coatsTaken`). */
function coatDrawIn(value: unknown): number | null {
    return int(value, 0, COAT_DRAW_MAX);
}

/** One `FloorSimState.rangedThreats` entry: a sorted, unique peer list and its round. */
function rangedThreat(value: unknown): RangedThreat | null {
    if (!isRecord(value)) return null;
    const peers = list(value['peers'], MAX_PEERS_IN_SNAPSHOT, entry => id(entry));
    const round = int(value['round'], 0, Number.MAX_SAFE_INTEGER);
    if (!peers || peers.length === 0 || round === null) return null;
    return { peers: [...new Set(peers)].sort(), round };
}

function escortState(value: unknown, key: string): EscortLiveState | null {
    if (!isRecord(value)) return null;
    const escortId = id(value['escortId']);
    const missionId = id(value['missionId']);
    const species = id(value['species']);
    const level = int(value['level'], 1, MAX_LEVEL);
    const pos = tile(value['pos']);
    const dir = id(value['dir']);
    const hp = int(value['hp'], 0, Number.MAX_SAFE_INTEGER);
    const maxHp = int(value['maxHp'], 1, Number.MAX_SAFE_INTEGER);
    const defeated = optional(value['defeated'], flag);
    if (
        !escortId || escortId !== key || !missionId || escortId !== `escort-${missionId}` ||
        !species || level === null || !pos || !dir || hp === null || maxHp === null ||
        hp > maxHp || bad(defeated)
    ) return null;
    return { escortId, missionId, species, level, pos, dir, hp, maxHp, defeated: defeated ?? undefined };
}

/** Item-ledger keys are `tileKey()` output — "x,y", nothing else. */
const ledgerTileKey = (value: unknown): string | null => {
    const key = text(value, 16);
    return key !== null && /^\d+,\d+$/.test(key) ? key : null;
};

/**
 * One broken wall's tile key (`FloorSimState.brokenWalls`): a tile `tile()`
 * would accept, spelled exactly as `tileKey` spells it, so "07,3" cannot sit
 * beside "7,3" as a second record of one wall.
 */
function wallTileKey(value: unknown): string | null {
    const key = ledgerTileKey(value);
    if (key === null) return null;
    const [x, y] = key.split(',').map(Number);
    const at = tile({ x, y });
    return at && tileKey(at) === key ? key : null;
}

/**
 * One entry of the floor-item ledger (`FloorItemInstance`). This is the
 * payload a JOINER heals from, so it is the one that decides whether items
 * appear and disappear correctly on a client that missed the events — hence
 * the same refusal discipline the rest of the file uses rather than a cast.
 */
function floorItem(value: unknown): FloorItemInstance | null {
    if (!isRecord(value)) return null;
    const instanceId = id(value['id']);
    const key = itemKey(value['itemKey']);
    const count = int(value['count'], 1, BALANCE.itemStackCap);
    const by = optional(value['by'], v => id(v));
    const missionId = optional(value['missionId'], v => id(v));
    const ownerPeerIds = optional(value['ownerPeerIds'], v =>
        list(v, MAX_PEERS_IN_SNAPSHOT, entry => id(entry)),
    );
    const recipientPeerId = optional(value['recipientPeerId'], v => id(v));
    if (!instanceId || !key || count === null || bad(by)) return null;
    if (bad(missionId) || bad(ownerPeerIds) || bad(recipientPeerId)) return null;
    if (missionId !== undefined && (!ownerPeerIds || ownerPeerIds.length === 0)) return null;
    if (missionId === undefined && (ownerPeerIds !== undefined || recipientPeerId !== undefined)) {
        return null;
    }
    const shopPrice = optional(value['shopPrice'], amount);
    const from = optional(value['from'], v => id(v));
    const caughtBy = optional(value['caughtBy'], v => id(v));
    if (bad(shopPrice) || bad(from) || bad(caughtBy)) return null;
    return {
        id: instanceId,
        itemKey: key,
        count,
        by: by ?? undefined,
        missionId: missionId ?? undefined,
        ownerPeerIds: ownerPeerIds ? [...new Set(ownerPeerIds)].sort() : undefined,
        recipientPeerId: recipientPeerId ?? undefined,
        shopPrice: shopPrice ?? undefined,
        ...parseBoxFoe(value['boxFoe']),
        ...(from ? { from } : {}),
        ...(caughtBy ? { caughtBy } : {}),
        // Believed only of an item a floor makes; anything else marked so
        // reads as a player's goods, which the trade table then judges.
        ...(value['spawned'] === true && floorMakes(key) ? { spawned: true as const } : {}),
    };
}

function missionItemClaim(value: unknown, missionId: string): MissionItemClaim | null {
    if (!isRecord(value)) return null;
    const embeddedMissionId = id(value['missionId']);
    const key = itemKey(value['itemKey']);
    const count = int(value['count'], 1, BALANCE.itemStackCap);
    const claimantPeerId = id(value['claimantPeerId']);
    const ownerPeerIds = list(value['ownerPeerIds'], MAX_PEERS_IN_SNAPSHOT, entry => id(entry));
    const recipientPeerId = id(value['recipientPeerId']);
    const ownerPending = optional(value['ownerPending'], flag);
    if (
        embeddedMissionId !== missionId || !key || count === null || !claimantPeerId ||
        !ownerPeerIds || ownerPeerIds.length === 0 || !recipientPeerId || bad(ownerPending)
    ) {
        return null;
    }
    if (ownerPending === true && recipientPeerId !== claimantPeerId) return null;
    return {
        missionId,
        itemKey: key,
        count,
        claimantPeerId,
        ownerPeerIds: [...new Set(ownerPeerIds)].sort(),
        recipientPeerId,
        ownerPending: ownerPending ?? undefined,
    };
}

function matchState(value: unknown): DojoMatchState | null {
    if (!isRecord(value)) return null;
    const seats = list(value['seats'], MAX_SEATS, entry => id(entry));
    const startRound = int(value['startRound'], 0, Number.MAX_SAFE_INTEGER);
    const game = int(value['game'], 1, Number.MAX_SAFE_INTEGER);
    const fainted = list(value['fainted'], MAX_SEATS, entry => id(entry));
    const forfeited = list(value['forfeited'], MAX_SEATS, entry => id(entry));
    const wins = map(value['wins'], MAX_SEATS, entry =>
        int(entry, 0, Number.MAX_SAFE_INTEGER),
    );
    if (!seats || startRound === null || game === null || !fainted || !forfeited) return null;
    if (!wins) return null;
    const rawResult = value['result'];
    let result: DojoMatchState['result'];
    if (rawResult !== undefined) {
        if (!isRecord(rawResult)) return null;
        const winnerTeam = nullable(rawResult['winnerTeam'], v => id(v));
        const reason = oneOf(rawResult['reason'], ['ko', 'turnLimit', 'forfeit'] as const);
        if (broken(winnerTeam) || !reason) return null;
        result = { winnerTeam: winnerTeam ?? null, reason };
    }
    return {
        // A ruleset from outside this device already has a canonical gate —
        // `normalizeRuleset` is idempotent, so a host's already-normalised
        // ruleset survives this untouched.
        ruleset: normalizeRuleset(
            isRecord(value['ruleset'])
                ? (value['ruleset'] as Partial<DojoRuleset>)
                : null,
        ),
        seats,
        startRound,
        game,
        fainted,
        forfeited,
        wins,
        result,
    };
}

/** The story scene's shared record (`scene-sync.ts`): an event body or a snapshot field. */
/**
 * The floor's weather as the host set it (`SharedFloorWeather`): a sky this
 * build draws, or null for clear; its turns left (999 is a floor-long sky);
 * the shared round it was set at.
 */
function sharedFloorWeather(raw: unknown): SharedFloorWeather | null {
    if (!isRecord(raw)) return null;
    const type = raw['type'] === null ? null : oneOf(raw['type'], FLOOR_WEATHERS);
    const turns = int(raw['turns'], 0, MAX_WEATHER_TURNS);
    const round = int(raw['round'], 0, Number.MAX_SAFE_INTEGER);
    if (type === null && raw['type'] !== null) return null;
    if (turns === null || round === null) return null;
    return { type, turns, round };
}

function sceneState(raw: unknown): FloorSceneState | null {
    if (!isRecord(raw)) return null;
    const sceneId = id(raw['sceneId']);
    const phase = oneOf(raw['phase'], SCENE_PHASES);
    const step = int(raw['step'], 0, Number.MAX_SAFE_INTEGER);
    return sceneId && phase && step !== null ? { sceneId, phase, step } : null;
}

/**
 * A host snapshot of the whole floor. The optional fields stay optional on
 * purpose: `floorStateHash` branches on `teams !== undefined` and reads
 * `freeMoves ?? 0`, so inventing a `{}` here would make a co-op floor hash
 * differently from one that never met this parser.
 */
export function parseFloorSnapshot(raw: unknown): FloorSimState | null {
    if (!isRecord(raw)) return null;
    const floor = int(raw['floor'], 0, Number.MAX_SAFE_INTEGER);
    const seq = int(raw['seq'], 0, Number.MAX_SAFE_INTEGER);
    const hostId = text(raw['hostId']);
    const intentSeen = optional(raw['intentSeen'], v =>
        map(v, MAX_PEERS_IN_SNAPSHOT, entry => int(entry, 1, Number.MAX_SAFE_INTEGER)),
    );
    const peers = map(raw['peers'], MAX_PEERS_IN_SNAPSHOT, peerState);
    const round = int(raw['round'], 0, Number.MAX_SAFE_INTEGER);
    // The item ledger (2026-09-21). This is how a client that joined
    // mid-floor learns which items are already gone and which were dropped
    // after it generated its own copy of the floor — and how a client that
    // lost an intent heals. Keys carry the tile, so both are checked here.
    const items = map(raw['items'], MAX_TILE_KEYS, (entry, key) =>
        ledgerTileKey(key) === null ? null : floorItem(entry),
    );
    const missionItemClaims = optional(raw['missionItemClaims'], value =>
        map(value, MAX_SHARED_MISSIONS, (entry, key) => {
            const missionId = id(key);
            return missionId ? missionItemClaim(entry, missionId) : null;
        }),
    );
    const shopDebts = optional(raw['shopDebts'], value => map(value, MAX_TILE_KEYS, (entry, key) => {
        if (!isRecord(entry)) return null;
        const instanceId = id(entry['instanceId']);
        const peerId = id(entry['peerId']);
        const at = tile(entry['at']);
        const parsedItemKey = itemKey(entry['itemKey']);
        const count = int(entry['count'], 1, BALANCE.itemStackCap);
        const price = amount(entry['price']);
        if (!instanceId || instanceId !== key || !peerId || !at || !parsedItemKey || count === null || price === null) return null;
        return { instanceId, peerId, at, itemKey: parsedItemKey, count, price };
    }));
    const shopHostile = optional(raw['shopHostile'], flag);
    const shopTransactions = optional(raw['shopTransactions'], v =>
        map(v, MAX_PEERS_IN_SNAPSHOT, entry => int(entry, 1, Number.MAX_SAFE_INTEGER)),
    );
    const missionIds = optional(raw['missionIds'], value =>
        list(value, MAX_SHARED_MISSIONS, entry => id(entry)),
    );
    const completedMissions = optional(raw['completedMissions'], value =>
        list(value, MAX_SHARED_MISSIONS, entry => id(entry)),
    );
    // The trap ledger (doc 30 §1.2), the item ledger's twin: which traps the
    // party has revealed, and which are off the floor for good. A joiner
    // generated the traps itself from the seed — what it cannot know is what
    // has been walked on since. `trapReports` rides along so the joiner (and
    // a migrated host) inherits the dedupe watermarks (doc 39 §2.7).
    const traps = optional(raw['traps'], v =>
        map(v, MAX_TILE_KEYS, (entry, key) => {
            if (ledgerTileKey(key) === null || !isRecord(entry)) return null;
            const type = trapType(entry['trapType']);
            const gone = optional(entry['gone'], flag);
            // Times sprung, for a trap with a use limit (the Summon Trap).
            const uses = optional(entry['uses'], value => int(value, 1, MAX_TRAP_USES));
            if (!type || bad(gone) || bad(uses)) return null;
            return {
                trapType: type,
                gone: gone ?? undefined,
                ...(uses !== undefined ? { uses } : {}),
            };
        }),
    );
    const trapReports = optional(raw['trapReports'], v =>
        map(v, MAX_PEERS_IN_SNAPSHOT, entry => int(entry, 1, Number.MAX_SAFE_INTEGER)),
    );
    const defeatedEnemies = list(raw['defeatedEnemies'], MAX_ENEMY_IDS, entry => id(entry));
    const reinforcements = list(raw['reinforcements'], MAX_ENEMY_IDS, entry => {
        if (!isRecord(entry)) return null;
        const enemyId = id(entry['enemyId']);
        const species = id(entry['species']);
        const level = int(entry['level'], 1, MAX_LEVEL);
        const at = tile(entry['at']);
        const shiny = optional(entry['shiny'], flag);
        const coatDraw = optional(entry['coatDraw'], coatDrawIn);
        if (!enemyId || !species || level === null || !at || bad(shiny) || bad(coatDraw)) return null;
        return {
            enemyId, species, level, at, shiny: shiny ?? undefined,
            ...(coatDraw !== undefined ? { coatDraw } : {}),
        };
    });
    // Who is down (2026-09-21): a resyncing peer has to learn it from the
    // snapshot, or its first rebuilt round would gate on a corpse again.
    const downed = optional(raw['downed'], v => list(v, MAX_PEERS_IN_SNAPSHOT, entry => id(entry)));
    // Who is parked on the stairs (2026-09-22) — same reason as `downed`: a
    // resyncing peer that missed it would gate its next round on somebody who
    // is done with the floor and will never act again.
    const atStairs = optional(raw['atStairs'], v =>
        list(v, MAX_PEERS_IN_SNAPSHOT, entry => id(entry)),
    );
    const stairsTransitions = optional(raw['stairsTransitions'], v =>
        map(v, MAX_PEERS_IN_SNAPSHOT, entry =>
            int(entry, 1, Number.MAX_SAFE_INTEGER),
        ),
    );
    // Who has a move decision open, and whether the party is waiting to leave
    // (doc 97 §5.3): a joiner waits for the same players. Absent is nobody.
    const deciding = optional(raw['deciding'], v => list(v, MAX_PEERS_IN_SNAPSHOT, entry => id(entry)));
    const restocking = optional(raw['restocking'], v => list(v, MAX_PEERS_IN_SNAPSHOT, entry => id(entry)));
    const leaving = optional(raw['partyLeave'], partyLeave);
    if (bad(deciding) || bad(restocking) || bad(leaving)) return null;
    const freeMoves = optional(raw['freeMoves'], v => int(v, 0, Number.MAX_SAFE_INTEGER));
    const enemies = optional(raw['enemies'], v => map(v, MAX_ENEMY_IDS, enemyState));
    const escorts = optional(raw['escorts'], v =>
        map(v, MAX_SHARED_MISSIONS, (entry, key) => escortState(entry, key)),
    );
    const carriedEscorts = optional(raw['carriedEscorts'], v =>
        map(v, MAX_SHARED_MISSIONS, (entry, key) => escortState(entry, key)),
    );
    // EXP participation (2026-09-21): a client that missed the ordered
    // `enemyDefeated` learns from the snapshot who that kill owed.
    const enemyParticipants = optional(raw['enemyParticipants'], v =>
        map(v, MAX_ENEMY_IDS, entry =>
            list(entry, MAX_PEERS_IN_SNAPSHOT, peer => id(peer)),
        ),
    );
    // Who landed each kill: a client that missed its own reads it here.
    const enemyDefeatedBy = optional(raw['enemyDefeatedBy'], v => map(v, MAX_ENEMY_IDS, peer => id(peer)));
    // The regular-only EXP ledger (2026-12-07): a migrated host carries on
    // from it, and a client that missed an `enemyDefeated` reads the frozen
    // verdict here. An HP, or 'mixed'.
    // Who an enemy is sniping from beyond the danger radius (Discord #bugs
    // 2026-12-10): a client that missed the `enemyActed` would let a round
    // close without the player the sniper is fighting.
    const rangedThreats = optional(raw['rangedThreats'], v => map(v, MAX_ENEMY_IDS, rangedThreat));
    const enemyRegularOnly = optional(raw['enemyRegularOnly'], v =>
        map(v, MAX_ENEMY_IDS, entry =>
            entry === 'mixed' ? ('mixed' as const) : int(entry, 0, Number.MAX_SAFE_INTEGER),
        ),
    );
    const teams = optional(raw['teams'], v => map(v, MAX_SEATS, entry => id(entry)));
    const match = optional(raw['match'], matchState);
    // Every co-op floor's stamp (doc 55 §4.11): hashed, and read by builds
    // before #6466. Absent on a spar and on a floor an older host stamped.
    const combat = optional(raw['combat'], v => oneOf(v, ['host'] as const));
    // The story scene's phase (owner report 2026-11-28): a client that
    // missed the host's `scenePhase` learns it here. Absent is no scene.
    const scene = optional(raw['scene'], sceneState);
    // The broken walls (`wallBroken`): a joiner generated the walls itself
    // from the seed, and what it cannot know is which ones are open since.
    // Absent is none. Stored sorted and once each, the reducer's own shape,
    // so a host that sent them in another order hashes the same.
    const brokenWalls = optional(raw['brokenWalls'], v => {
        const keys = list(v, MAX_TILE_KEYS, wallTileKey);
        return keys ? [...new Set(keys)].sort() : null;
    });
    // The floor's sky (`weatherSet`): absent until the host has settled it.
    const weather = optional(raw['weather'], sharedFloorWeather);

    if (floor === null || seq === null || hostId === null || !peers || round === null) return null;
    if (leaving && !landsBelow(leaving, floor)) return null;
    if (!items || !defeatedEnemies || !reinforcements) return null;
    if (bad(downed) || bad(freeMoves) || bad(enemies) || bad(escorts) || bad(carriedEscorts) || bad(teams) || bad(match)) return null;
    if (bad(missionIds) || bad(completedMissions) || bad(missionItemClaims)) return null;
    if (bad(atStairs) || bad(stairsTransitions) || bad(combat) || bad(scene) || bad(brokenWalls)) return null;
    const spawnedDrops = optional(raw['spawnedDrops'], v => int(v, 0, Number.MAX_SAFE_INTEGER));
    if (bad(weather) || bad(spawnedDrops)) return null;
    if (
        bad(enemyParticipants) ||
        bad(enemyDefeatedBy) ||
        bad(enemyRegularOnly) ||
        bad(rangedThreats) ||
        bad(traps) ||
        bad(trapReports) ||
        bad(shopHostile) ||
        bad(shopDebts) ||
        bad(shopTransactions) ||
        bad(intentSeen)
    ) {
        return null;
    }
    // `match` is only ever set alongside `teams` (FloorSimState) — a snapshot
    // claiming a match on a co-op floor is not a floor this build can reduce.
    if (match !== undefined && teams === undefined) return null;

    const state: FloorSimState = {
        floor,
        seq,
        hostId,
        peers,
        round,
        items,
        defeatedEnemies,
        reinforcements,
    };
    if (missionIds !== undefined) state.missionIds = missionIds;
    if (completedMissions !== undefined) state.completedMissions = completedMissions;
    if (missionItemClaims !== undefined) state.missionItemClaims = missionItemClaims;
    if (intentSeen !== undefined) state.intentSeen = intentSeen;
    if (traps !== undefined) state.traps = traps;
    if (trapReports !== undefined) state.trapReports = trapReports;
    if (downed !== undefined) state.downed = downed;
    if (atStairs !== undefined) state.atStairs = atStairs;
    if (stairsTransitions !== undefined) state.stairsTransitions = stairsTransitions;
    if (deciding !== undefined && deciding.length > 0) state.deciding = [...new Set(deciding)];
    if (restocking !== undefined) state.restocking = restocking;
    if (leaving !== undefined) state.partyLeave = leaving;
    if (freeMoves !== undefined) state.freeMoves = freeMoves;
    if (enemies !== undefined) state.enemies = enemies;
    if (escorts !== undefined) state.escorts = escorts;
    if (carriedEscorts !== undefined) state.carriedEscorts = carriedEscorts;
    if (enemyParticipants !== undefined) state.enemyParticipants = enemyParticipants;
    if (enemyDefeatedBy !== undefined) state.enemyDefeatedBy = enemyDefeatedBy;
    if (enemyRegularOnly !== undefined) state.enemyRegularOnly = enemyRegularOnly;
    if (rangedThreats !== undefined && Object.keys(rangedThreats).length > 0) state.rangedThreats = rangedThreats;
    if (teams !== undefined) state.teams = teams;
    if (match !== undefined) state.match = match;
    if (shopHostile !== undefined) state.shopHostile = shopHostile;
    if (shopDebts !== undefined) state.shopDebts = shopDebts;
    if (shopTransactions !== undefined) state.shopTransactions = shopTransactions;
    if (combat !== undefined) state.combat = combat;
    if (scene !== undefined) state.scene = scene;
    if (brokenWalls !== undefined) state.brokenWalls = brokenWalls;
    if (weather !== undefined) state.weather = weather;
    if (spawnedDrops !== undefined) state.spawnedDrops = spawnedDrops;
    return state;
}

// ─── runStart (starter → party) ───

function missionList(value: unknown): Mission[] | null {
    if (!Array.isArray(value) || value.length > MAX_SHARED_MISSIONS) return null;
    const out: Mission[] = [];
    for (const entry of value) {
        const parsed = MissionSchema.safeParse(entry);
        if (!parsed.success) return null;
        out.push(parsed.data);
    }
    return out;
}

function missionPlan(value: unknown): DungeonMissionPlan | null {
    if (!isRecord(value)) return null;
    const dungeonId = id(value['dungeonId']);
    if (!dungeonId || !Array.isArray(value['entries']) || value['entries'].length > MAX_SHARED_MISSIONS) {
        return null;
    }
    const entries: DungeonMissionPlan['entries'] = [];
    for (const rawEntry of value['entries']) {
        if (!isRecord(rawEntry)) return null;
        const missions = missionList([rawEntry['mission']]);
        const ownerPeerIds = list(rawEntry['ownerPeerIds'], MAX_PEERS_IN_SNAPSHOT, entry => id(entry));
        if (!missions || !ownerPeerIds || ownerPeerIds.length === 0) return null;
        entries.push({ mission: missions[0], ownerPeerIds: [...new Set(ownerPeerIds)].sort() });
    }
    return { dungeonId, entries };
}

export function parseMissionPlanRequest(raw: unknown): MissionPlanRequest | null {
    if (!isRecord(raw)) return null;
    const requestId = int(raw['requestId'], 1, Number.MAX_SAFE_INTEGER);
    const dungeonId = id(raw['dungeonId']);
    return requestId !== null && dungeonId ? { requestId, dungeonId } : null;
}

export function parseMissionPlanResponse(raw: unknown): MissionPlanResponse | null {
    const request = parseMissionPlanRequest(raw);
    if (!request || !isRecord(raw)) return null;
    const missions = missionList(raw['missions']);
    // Doc 55 §4.7: a real boolean, or absent (an older build, which the
    // starter counts as not cleared). Anything else refuses, per rule 1.
    const cleared = optional(raw['cleared'], flag);
    const floorOffer = optional(raw['floorOffer'], floorBoostOffer);
    if (!missions || bad(cleared) || bad(floorOffer)) return null;
    return {
        ...request,
        missions,
        ...(cleared === undefined ? {} : { cleared }),
        ...(floorOffer === undefined ? {} : { floorOffer }),
    };
}

/**
 * A member's word on the run's floor boosts (doc 88 §8, EX-6d): a leader's
 * species and item names, labels only. The starter asks the source table
 * what each name does, so a name it does not know raises nothing.
 */
function floorBoostOffer(raw: unknown): FloorBoostOffer | null {
    if (!isRecord(raw)) return null;
    const leader = id(raw['leader']);
    const items = list(raw['items'], MAX_EXCLUSIVE_BAG_ENTRIES, item => id(item));
    return leader === null || items === null ? null : { leader, items };
}

/** The run's floor boosts: each a real `true` or absent. A `false` reads as absent. */
function floorBoosts(raw: unknown): FloorBoosts | null {
    if (!isRecord(raw)) return null;
    const hiddenStairs = optional(raw['hiddenStairs'], flag);
    const kecleonShop = optional(raw['kecleonShop'], flag);
    if (bad(hiddenStairs) || bad(kecleonShop)) return null;
    return {
        ...(hiddenStairs === true ? { hiddenStairs } : {}),
        ...(kecleonShop === true ? { kecleonShop } : {}),
    };
}

/** What a resumed run took on its floor (`RunStartPayload.floorTaken`), every entry one this build can apply. */
function floorTaken(raw: unknown): FloorTaken | null {
    if (!isRecord(raw)) return null;
    const lootedTiles = list(raw['lootedTiles'], FLOOR_TAKEN_MAX, v => (typeof v === 'string' && isSharedEntry(v) ? v : null));
    const trapUses = map(raw['trapUses'], FLOOR_TAKEN_MAX, (uses, at) => (isTileKey(at) ? int(uses, 1, TRAP_USES_MAX) : null));
    return lootedTiles === null || trapUses === null ? null : { lootedTiles, trapUses };
}

/**
 * What the party works the run's shortcuts out from (`RunStartPayload.shortcuts`).
 * Skipped floors and a landing come together, and the first floor is always
 * walked, so a landing lies at least two past what was skipped.
 */
function runShortcuts(raw: unknown): RunShortcuts | null {
    if (!isRecord(raw)) return null;
    const rankTier = int(raw['rankTier'], 1, RANK_TIERS.length);
    const skipped = int(raw['skipped'], 0, MAX_FLOOR);
    const landing = int(raw['landing'], 0, MAX_FLOOR);
    if (rankTier === null || skipped === null || landing === null) return null;
    if (skipped === 0 ? landing !== 0 : landing < skipped + 2) return null;
    return { rankTier, skipped, landing };
}

/**
 * A shared-seed run start. `missions` is the starter's word about their OWN
 * job board, and `spawnMissionObjectives` honours `find-item` by placing the
 * named item key on the floor. The owner-aware plan path additionally seeds
 * that exact tile/objective into the floor claim ledger; the mixed-build
 * starter-list bridge retains `mayStageMissionItem`'s local-owner-only gate.
 *
 * `hostFirstClear` must be a real boolean when present; a payload without
 * it (a host on an older build) parses exactly as it always did.
 * `contentsSalt` is a positive int32 when present (`freshContentsSalt`);
 * anything else refuses the run start, because a follower that rolled
 * other contents than the party's would play a different floor. So is
 * `coatSalt` (the run's own coats), on the same rule, with the key of the
 * number it is (`numberKey`, a uuid when present) or the word that there is
 * none for want of an account (`noAccount`) or for another reason
 * (`noNumber`), and `lateNumber`, the number for its later floors. So are
 * `floorBoosts`
 * (doc 88 §8, EX-6d), which decide which floors have a shop or a hidden
 * staircase, `floorTaken`, which decides what still lies on the first,
 * `shortcuts` (doc 105 §7), which decides where the party is offered one, and
 * `pitDay` with `pitRule` (doc 106 §5.3), which decide the Pit's dungeons. A
 * rule newer than this build is passed on: the follow says it cannot go.
 *
 * `publicSeed` (an int32) and `layoutSource` (`LAYOUT_SOURCES`) travel as a
 * pair (doc 87 §9.2.3): one without the other, or an `'offline'` word whose
 * public seed is not `runSeed`, refuses the run start, since the follower
 * would share a seed whose floors are not the party's.
 */
export function parseRunStart(raw: unknown): RunStartPayload | null {
    if (!isRecord(raw)) return null;
    const dungeonId = id(raw['dungeonId']);
    const runSeed = num(raw['runSeed']);
    const runId = optional(raw['runId'], v => id(v));
    const partyVoteVersion = optional(raw['partyVoteVersion'], v => int(v, 0, 255));
    const floor = optional(raw['floor'], v => int(v, 1, Number.MAX_SAFE_INTEGER));
    const arena = optional(raw['arena'], flag);
    const contentsSalt = optional(raw['contentsSalt'], v => int(v, 1, 0x7fffffff));
    const coatSalt = optional(raw['coatSalt'], v => int(v, 1, 0x7fffffff));
    const numberKey = optional(raw['numberKey'], v => runNumberKeyOf(v) ?? null);
    const noAccount = optional(raw['noAccount'], flag);
    const noNumber = optional(raw['noNumber'], noRunNumberWordOf);
    const lateNumber = optional(raw['lateNumber'], v => lateNumberOf(v) ?? null);
    const boosts = optional(raw['floorBoosts'], floorBoosts);
    const taken = optional(raw['floorTaken'], floorTaken);
    const miniBossDown = optional(raw['miniBossDown'], flag);
    const shortcuts = optional(raw['shortcuts'], runShortcuts);
    const pitOrder = pitRunOrderOf(raw);
    const raidWeekKey = optional(raw['raidWeekKey'], v => id(v));
    const missions = optional(raw['missions'], missionList);
    const plan = optional(raw['missionPlan'], missionPlan);
    const hostFirstClear = optional(raw['hostFirstClear'], flag);
    const storyBeat = optional(raw['storyBeat'], v => text(v));
    const storyFloors = optional(raw['storyFloors'], v => list(v, MAX_STORY_FLOORS, entry => id(entry)));
    const publicSeed = optional(raw['publicSeed'], v => int(v, -0x80000000, 0x7fffffff));
    const layoutSource = optional(raw['layoutSource'], v => (isLayoutSource(v) ? v : null));
    if (dungeonId === null || runSeed === null) return null;
    if (bad(publicSeed) || bad(layoutSource) || (publicSeed === undefined) !== (layoutSource === undefined)) return null;
    if (layoutSource === 'offline' && publicSeed !== (runSeed | 0)) return null;
    if (bad(partyVoteVersion) || bad(runId) || bad(floor) || bad(arena) || bad(contentsSalt) || bad(coatSalt) || bad(numberKey) || bad(noAccount) || bad(noNumber) || bad(lateNumber) || bad(boosts) || bad(taken) || bad(miniBossDown) || bad(shortcuts) || pitOrder === null || bad(raidWeekKey) || bad(missions) || bad(plan) || bad(hostFirstClear) || bad(storyBeat) || bad(storyFloors)) return null;
    if (plan !== undefined && plan.dungeonId !== dungeonId) return null;
    const payload: RunStartPayload = { dungeonId, runSeed };
    if (runId !== undefined) payload.runId = runId;
    if (partyVoteVersion !== undefined) payload.partyVoteVersion = partyVoteVersion;
    if (floor !== undefined) payload.floor = floor;
    if (arena === true) payload.arena = true;
    if (contentsSalt !== undefined) payload.contentsSalt = contentsSalt;
    if (coatSalt !== undefined) payload.coatSalt = coatSalt;
    if (numberKey !== undefined) payload.numberKey = numberKey;
    if (noAccount === true) payload.noAccount = true;
    if (noNumber !== undefined) payload.noNumber = noNumber;
    if (lateNumber !== undefined) payload.lateNumber = lateNumber;
    // Only when to ask: one that does not read costs that, not the run
    const askDay = numberAskDayOf(raw['numberAskDay']);
    if (askDay !== undefined) payload.numberAskDay = askDay;
    if (boosts !== undefined) payload.floorBoosts = boosts;
    if (taken !== undefined) payload.floorTaken = taken;
    if (miniBossDown === true) payload.miniBossDown = true;
    if (shortcuts !== undefined) payload.shortcuts = shortcuts;
    Object.assign(payload, pitOrder);
    if (publicSeed !== undefined && layoutSource !== undefined) {
        payload.publicSeed = publicSeed;
        payload.layoutSource = layoutSource;
    }
    if (missions !== undefined) payload.missions = missions;
    if (plan !== undefined) payload.missionPlan = plan;
    if (raidWeekKey !== undefined) payload.raidWeekKey = raidWeekKey;
    // A `false` is the same word as no field at all, so it is not kept: the
    // payload then reads the same whichever way the host spelled "cleared".
    if (hostFirstClear === true) payload.hostFirstClear = true;
    if (storyBeat !== undefined) payload.storyBeat = storyBeat;
    if (storyFloors !== undefined) payload.storyFloors = storyFloors;
    return payload;
}

/** A step of the party's agreement on a number that came on the way (`lateNumber`). */
export function parseLateNumber(raw: unknown): LateNumberMessage | null {
    if (!isRecord(raw)) return null;
    const step = LATE_NUMBER_STEPS.find(known => known === raw['step']);
    const runId = id(raw['runId']);
    const number = lateNumberOf(raw);
    return step && runId && number ? { step, runId, ...number } : null;
}

/** A run start's mid-run story encounters: one dungeon holds a handful at most. */
const MAX_STORY_FLOORS = 16;

// ─── tables (doc 26 §2) ───

/**
 * `move` rides through untouched: contract rule 5 makes `def.legal()` the
 * sole judge of a move, and a shape check here would be a second validator
 * on one question. Everything the PROTOCOL reads is parsed.
 *
 * A proposal's `config` and a start's `setup` (doc 45 §3.8) ride through
 * the same way and for the same reason: they belong to the GAME, the host's
 * `acceptConfig` / `acceptSetup` judge them, and every reader re-parses them
 * with the game's own parser (`restaurant-lobby.ts`) before acting on one.
 */
function parseTableIntent(raw: unknown): TableIntent | null {
    if (!isRecord(raw)) return null;
    switch (raw['kind']) {
        case 'sit':
            return { kind: 'sit' };
        case 'stand':
            return { kind: 'stand' };
        case 'spectate':
            return { kind: 'spectate' };
        case 'resign':
            return { kind: 'resign' };
        case 'offerDraw':
            return { kind: 'offerDraw' };
        case 'acceptDraw':
            return { kind: 'acceptDraw' };
        case 'leave':
            return { kind: 'leave' };
        case 'ready': {
            const ready = flag(raw['ready']);
            if (ready === null) return null;
            return { kind: 'ready', ready };
        }
        case 'addNpc': {
            const personaId = id(raw['personaId']);
            if (!personaId) return null;
            return { kind: 'addNpc', personaId };
        }
        case 'removeNpc': {
            const personaId = id(raw['personaId']);
            if (!personaId) return null;
            return { kind: 'removeNpc', personaId };
        }
        case 'start': {
            const seed = int(raw['seed'], -0x80000000, 0x7fffffff);
            if (seed === null) return null;
            return raw['setup'] === undefined
                ? { kind: 'start', seed }
                : { kind: 'start', seed, setup: raw['setup'] };
        }
        case 'propose':
            if (raw['config'] === undefined) return null;
            return { kind: 'propose', config: raw['config'] };
        case 'veto':
            return { kind: 'veto' };
        case 'move':
            if (!('move' in raw)) return null;
            return { kind: 'move', move: raw['move'] };
        default:
            return null;
    }
}

export function parseTableIntentEnvelope(raw: unknown): TableIntentEnvelope | null {
    if (!isRecord(raw)) return null;
    const tableId = id(raw['tableId']);
    const from = text(raw['from']);
    const intent = parseTableIntent(raw['intent']);
    // Doc 39 §2.10: a positive integer, or absent (an older build — applied unsequenced).
    const seq = optional(raw['seq'], value => int(value, 1, Number.MAX_SAFE_INTEGER));
    if (!tableId || from === null || !intent || bad(seq)) return null;
    return seq === undefined ? { tableId, from, intent } : { tableId, from, intent, seq };
}

/** A table watermark map; `0` is only meaningful on the event (a goodbye). */
function tableWatermarks(value: unknown, min: 0 | 1): Record<string, number> | null {
    return map(value, MAX_PEERS_IN_SNAPSHOT, entry => int(entry, min, Number.MAX_SAFE_INTEGER));
}

function outcome(value: unknown): MinigameOutcome | null {
    if (!isRecord(value)) return null;
    const winner = nullable(value['winner'], v => int(v, 0, MAX_SEATS));
    const reasonKey = id(value['reasonKey']);
    const scores = optional(value['scores'], v => list(v, MAX_SEATS, entry => num(entry)));
    if (broken(winner) || !reasonKey || bad(scores)) return null;
    return { winner: winner ?? null, reasonKey, scores: scores ?? undefined };
}

function parseTableEventBody(raw: unknown): TableEventBody | null {
    if (!isRecord(raw)) return null;
    switch (raw['kind']) {
        case 'seated': {
            const seatId = id(raw['id']);
            const seatKind = oneOf(raw['seatKind'], ['peer', 'npc'] as const);
            if (!seatId || !seatKind) return null;
            return { kind: 'seated', id: seatId, seatKind };
        }
        case 'stood': {
            const seatId = id(raw['id']);
            if (!seatId) return null;
            return { kind: 'stood', id: seatId };
        }
        case 'spectating': {
            const seatId = id(raw['id']);
            if (!seatId) return null;
            return { kind: 'spectating', id: seatId };
        }
        case 'readySet': {
            const seatId = id(raw['id']);
            const ready = flag(raw['ready']);
            if (!seatId || ready === null) return null;
            return { kind: 'readySet', id: seatId, ready };
        }
        case 'started': {
            const seed = int(raw['seed'], -0x80000000, 0x7fffffff);
            if (seed === null) return null;
            return raw['setup'] === undefined
                ? { kind: 'started', seed }
                : { kind: 'started', seed, setup: raw['setup'] };
        }
        case 'configured':
            if (raw['config'] === undefined) return null;
            return { kind: 'configured', config: raw['config'] };
        case 'vetoed': {
            const seatId = id(raw['id']);
            if (!seatId) return null;
            return { kind: 'vetoed', id: seatId };
        }
        case 'moved': {
            const seat = int(raw['seat'], 0, MAX_SEATS);
            if (seat === null || !('move' in raw)) return null;
            return { kind: 'moved', seat, move: raw['move'] };
        }
        case 'drawOffered': {
            const seat = int(raw['seat'], 0, MAX_SEATS);
            if (seat === null) return null;
            return { kind: 'drawOffered', seat };
        }
        case 'drawCleared':
            return { kind: 'drawCleared' };
        case 'ended': {
            const result = outcome(raw['outcome']);
            if (!result) return null;
            return { kind: 'ended', outcome: result };
        }
        case 'hostChanged': {
            const hostId = id(raw['hostId']);
            if (!hostId) return null;
            return { kind: 'hostChanged', hostId };
        }
        case 'stateHash': {
            const hash = int(raw['hash'], 0, 0xffffffff);
            if (hash === null) return null;
            return { kind: 'stateHash', hash };
        }
        case 'intentsSeen': {
            const through = tableWatermarks(raw['through'], 0);
            if (!through || Object.keys(through).length === 0) return null;
            return { kind: 'intentsSeen', through };
        }
        default:
            return null;
    }
}

export function parseTableEvent(raw: unknown): TableEvent | null {
    if (!isRecord(raw)) return null;
    const tableId = id(raw['tableId']);
    const seq = int(raw['seq'], 0, Number.MAX_SAFE_INTEGER);
    const body = parseTableEventBody(raw['body']);
    if (!tableId || seq === null || !body) return null;
    return { tableId, seq, body };
}

function seat(value: unknown): TableSeat | null {
    if (!isRecord(value)) return null;
    const seatId = id(value['id']);
    const kind = oneOf(value['kind'], ['peer', 'npc'] as const);
    const ready = flag(value['ready']);
    if (!seatId || !kind || ready === null) return null;
    return { id: seatId, kind, ready };
}

/**
 * A table snapshot. `state.game` is the `MinigameDef`'s own state and is
 * opaque to the protocol (contract rule 3 says it is plain JSON; the def is
 * the only thing that reads it), so it rides through as-is — what makes
 * adopting a snapshot safe is the sender check in `TableSessionService`, not
 * a shape check the protocol cannot write.
 */
export function parseTableSnapshot(raw: unknown): TableSnapshot | null {
    if (!isRecord(raw)) return null;
    const tableId = id(raw['tableId']);
    const rawState = raw['state'];
    if (!tableId || !isRecord(rawState)) return null;
    const stateTableId = id(rawState['tableId']);
    const gameId = id(rawState['gameId']);
    const seq = int(rawState['seq'], 0, Number.MAX_SAFE_INTEGER);
    const hostId = text(rawState['hostId']);
    const seed = int(rawState['seed'], -0x80000000, 0x7fffffff);
    const seats = list(rawState['seats'], MAX_SEATS, seat);
    const spectators = list(rawState['spectators'], MAX_SEATS, entry => id(entry));
    const phase = oneOf(rawState['phase'], ['lobby', 'playing', 'over'] as const);
    const moveCount = int(rawState['moveCount'], 0, Number.MAX_SAFE_INTEGER);
    const drawOfferSeat = nullable(rawState['drawOfferSeat'], v => int(v, 0, MAX_SEATS));
    const result = nullable(rawState['outcome'], outcome);
    const vetoes = optional(rawState['vetoes'], v => list(v, MAX_SEATS, entry => id(entry)));
    const vetoSpent = optional(rawState['vetoSpent'], v => list(v, MAX_SEATS, entry => id(entry)));
    const intentSeen = optional(rawState['intentSeen'], v => tableWatermarks(v, 1));
    if (!stateTableId || !gameId || seq === null || hostId === null || seed === null) return null;
    if (!seats || !spectators || !phase || moveCount === null) return null;
    if (broken(drawOfferSeat) || broken(result) || bad(vetoes) || bad(vetoSpent) || bad(intentSeen)) return null;
    // A snapshot that names a different table than its envelope is not a
    // payload this build can place.
    if (stateTableId !== tableId) return null;

    const state: TableState = {
        tableId: stateTableId,
        gameId,
        seq,
        hostId,
        seed,
        seats,
        spectators,
        phase,
        game: rawState['game'] === undefined ? null : rawState['game'],
        moveCount,
        drawOfferSeat: drawOfferSeat ?? null,
        outcome: result ?? null,
    };
    // The lobby's proposal fields (doc 45 §3.8) — only where the table has them,
    // so a board game's snapshot adopts to the exact shape it always had.
    if (rawState['config'] !== undefined) state.config = rawState['config'];
    if (vetoes) state.vetoes = vetoes;
    if (vetoSpent) state.vetoSpent = vetoSpent;
    if (rawState['setup'] !== undefined) state.setup = rawState['setup'];
    if (intentSeen) state.intentSeen = intentSeen;
    return { tableId, state };
}

/**
 * A table's hello (doc 26 §2). `hostId` may be empty for the same reason it
 * may be in a snapshot: it is the sender's view before any election. `seq`
 * is compared against our own (`payload.seq < now.seq`), so it has to be a
 * real integer — a string or NaN there makes the comparison lie.
 */
export function parseTableHello(raw: unknown): TableHelloPayload | null {
    if (!isRecord(raw)) return null;
    const tableId = id(raw['tableId']);
    const gameId = id(raw['gameId']);
    const hostId = text(raw['hostId']);
    const seq = int(raw['seq'], 0, Number.MAX_SAFE_INTEGER);
    if (!tableId || !gameId || hostId === null || seq === null) return null;
    return { tableId, gameId, hostId, seq };
}

export function parseTableBye(raw: unknown): TableByePayload | null {
    if (!isRecord(raw)) return null;
    const tableId = id(raw['tableId']);
    return tableId ? { tableId } : null;
}

export function parseTableSnapReq(raw: unknown): TableSnapshotRequestPayload | null {
    if (!isRecord(raw)) return null;
    const tableId = id(raw['tableId']);
    return tableId ? { tableId } : null;
}

/** Hub-only cosmetic broadcast; deliberately outside the floor intent/event protocol. */
export function parseHubEmote(value: unknown): { move: string } | null {
    if (!isRecord(value)) return null;
    const move = id(value['move']);
    return move === null ? null : { move };
}

/**
 * A peer's answer to "where is the party?" (see `PartyWhereabouts`).
 *
 * The nested run rides the SAME gate a broadcast `runStart` goes through —
 * it ends up in `followPartyRun`, which starts a real run off it, so there
 * is no weaker reading of it available here just because it arrived as an
 * answer rather than an announcement.
 */
export function parseWhereabouts(value: unknown): PartyWhereabouts | null {
    if (!isRecord(value)) return null;
    const location = oneOf(value['location'], PRESENCE_LOCATIONS);
    if (location === null) return null;
    const run = optional(value['run'], parseRunStart);
    if (bad(run)) return null;
    return run !== undefined ? { location, run } : { location };
}

// ─── exclusive items (doc 88 §3, doc 91 §6) ───

/**
 * A player's exclusive set: the exclusive items in their bag, an egg item
 * with the roster id it is bound to (`exclusiveBagEntries`). Labels and a
 * bound only, like `CombatSheet.heldItem`: an entry never enters a bag, and
 * the bag hook ignores an item this build has no row for, so checking names
 * against the 910-row source table here would only put that table in the
 * party's chunk. Whether an entry's `rosterId` fits its item is the hook's
 * question (`eggItemHelps`), asked of the sender's own set.
 */
export function parseExclusiveBagSet(raw: unknown): ExclusiveBagEntry[] | null {
    return list(raw, MAX_EXCLUSIVE_BAG_ENTRIES, entry => {
        if (!isRecord(entry)) return null;
        const item = id(entry['item']);
        const rosterId = optional(entry['rosterId'], v => id(v));
        if (item === null || bad(rosterId)) return null;
        return rosterId === undefined ? { item } : { item, rosterId };
    });
}

/**
 * A peer's `exSet` message (EX-1e, `ExclusiveSetPayload`): its set, through
 * `parseExclusiveBagSet` and refused WHOLE when the set is (one bad entry
 * spends the message, never a part of it), and its leader's roster id, a
 * label. Anything else in the record is dropped.
 */
export function parseExclusiveSetMessage(raw: unknown): ExclusiveSetPayload | null {
    if (!isRecord(raw)) return null;
    const set = parseExclusiveBagSet(raw['set']);
    const leader = optional(raw['leader'], v => id(v));
    if (set === null || bad(leader)) return null;
    return leader === undefined ? { set } : { set, leader };
}

/**
 * A visitor's `gardenWater` request: a room id and an instance id, each a
 * bounded non-empty label, nothing else. The owner looks both up in its own
 * layout, so a forged id waters nothing.
 */
export function parseGardenWater(raw: unknown): GardenWaterPayload | null {
    if (!isRecord(raw)) return null;
    const roomId = id(raw['roomId']);
    const instanceId = id(raw['instanceId']);
    return roomId === null || instanceId === null ? null : { roomId, instanceId };
}

// ─── party invites (doc 50 §7a.2) ───

/**
 * A world peer's invite to its party. The code must be a share code exactly
 * as `generateShareCode` writes it — not merely one `normalizeShareCode`
 * could repair — because accepting hands it straight to `joinParty`, and a
 * peer has no business steering that through our leniency.
 */
export function parsePartyInvite(raw: unknown): PartyInvitePayload | null {
    if (!isRecord(raw) || raw['v'] !== 1) return null;
    const code = raw['c'];
    if (typeof code !== 'string' || normalizeShareCode(code) !== code) return null;
    return { c: code, v: 1 };
}

/** The answer to an invite we sent: one of `PARTY_INVITE_REPLIES`, nothing else. */
export function parsePartyInviteReply(raw: unknown): PartyInviteReplyPayload | null {
    if (!isRecord(raw)) return null;
    const r = oneOf(raw['r'], PARTY_INVITE_REPLIES);
    return r === null ? null : { r };
}

// ─── stairs vote (doc 10 §3) ───

/**
 * Floor-number ceiling on the party channels. Not a game rule — no dungeon
 * is within two orders of magnitude of it — just the bound that refuses
 * 1e99 and fractional floors before they are compared with ours.
 */
const MAX_FLOOR = 0xffff;

/**
 * A stair vote or readiness (`stairsVote` / `stairsRdy`). `secret` is a
 * KNOWN detour code or nothing: `detourFromWireCode` would read an unknown
 * one as the plain stairs, and a peer who voted for a room we cannot build
 * must not have that vote counted as a vote for somewhere else. Absent reads
 * as 0, which is what it always meant to the decoder.
 */
export function parseStairsVote(raw: unknown): StairsVotePayload | null {
    if (!isRecord(raw)) return null;
    const floor = int(raw['floor'], 1, MAX_FLOOR);
    const secret = optional(raw['secret'], detourCode);
    if (floor === null || bad(secret)) return null;
    return { floor, secret: secret ?? 0 };
}

/** An escape carry (`pEscape`, doc 10 §5): which floor, which run's dungeon. */
export function parsePartyEscape(raw: unknown): PartyEscapePayload | null {
    if (!isRecord(raw)) return null;
    const floor = int(raw['floor'], 1, MAX_FLOOR);
    const dungeon = presenceSlug(raw['dungeon']);
    if (floor === null || dungeon === null) return null;
    return { floor, dungeon };
}

// ─── presence ───

/** What a peer says about itself; the transport supplies `peerId` and we `lastSeen`. */
export type PresenceBody = Omit<PeerPresence, 'peerId' | 'lastSeen' | 'guildMark'> & ZonePresenceFields;

type OptionalPresenceKey = {
    [K in keyof PresenceBody]-?: undefined extends PresenceBody[K] ? K : never;
}[keyof PresenceBody];

/** Team names, plot owners (`async:<userId>`) and saved room ids. */
const MAX_PRESENCE_TEXT = 128;
/** A rank glyph is one emoji — a couple of UTF-16 units, never a sentence. */
const MAX_BADGE_CHARS = 16;
/** The comma-joined wire lists (`accessories`, `st`, `stg`). */
const MAX_PRESENCE_LIST_CHARS = 1024;
/**
 * Scene pixels on the largest map, or grid tiles in a dungeon. Fractional
 * values are allowed: town senders send 1/4-px floats (doc 73 §3), and a
 * dungeon's whole tiles are floats too. The bound is range only, never a step.
 */
const MAX_COORD = 100_000;
/** HP and the four live combat stats. A bound, not a balance number. */
const MAX_STAT = 1_000_000;

const stat = (value: unknown): number | null => {
    const n = num(value);
    return n === null || n < 0 || n > MAX_STAT ? null : n;
};
const coord = (value: unknown): number | null => {
    const n = num(value);
    return n === null || Math.abs(n) > MAX_COORD ? null : n;
};
const bit = (value: unknown): number | null => int(value, 0, 1);

/** A registry-style id or '' (none): lower-case words joined by '-'. */
const PRESENCE_SLUG = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/;
const MAX_PRESENCE_SLUG = 64;
const presenceSlug = (value: unknown): string | null => (isPresenceSlug(value) ? value : null);

/**
 * True for a value `dungeonId` / `placeKey` may carry. The SENDER checks it
 * too (`PartySessionService.updateLocalStatus`): a field this parser refuses
 * drops the whole heartbeat on every receiver, so it must never be sent.
 */
export function isPresenceSlug(value: unknown): value is string {
    return typeof value === 'string' && value.length <= MAX_PRESENCE_SLUG && PRESENCE_SLUG.test(value);
}

/**
 * One parser per OPTIONAL `PeerPresence` field. The mapped type is the
 * guard: a field added to `PeerPresence` without a row here fails to
 * compile, instead of being silently dropped at this boundary.
 */
const PRESENCE_OPTIONAL: {
    [K in OptionalPresenceKey]: (raw: unknown) => NonNullable<PresenceBody[K]> | null;
} = {
    partyVoteVersion: v => int(v, 0, 255),
    // Unknown catalogue ids are the RECEIVER's call (`parseAccessoryIds`
    // filters them, so a newer peer's hat still leaves the peer visible);
    // only the type and a length bound are checked here.
    accessories: v => text(v, MAX_PRESENCE_LIST_CHARS),
    rankTier: v => int(v, 1, RANK_TIERS.length),
    location: v => oneOf(v, PRESENCE_LOCATIONS),
    zoneId: v => text(v, MAX_PRESENCE_TEXT),
    // Doc 69 §8.1: '' or a slug ('tiny-woods', 'the-pit', a region id).
    dungeonId: presenceSlug,
    placeKey: presenceSlug,
    homeOwner: v => text(v, MAX_PRESENCE_TEXT),
    homeRoom: v => text(v, MAX_PRESENCE_TEXT),
    dir: v => oneOf(v, DIR_ORDER),
    // Doc 73 §2.2: degrees clockwise from facing down. Senders send whole
    // degrees in [0, 360); 360 is let through as the same facing as 0 rather
    // than costing the whole heartbeat, and so is a fraction (range only, §3).
    hd: v => {
        const n = num(v);
        return n === null || n < 0 || n > 360 ? null : n;
    },
    // Doc 73 §2.3: px above the ground, never terrain height; bounded like x/y.
    z: coord,
    mv: bit,
    inCutscene: bit,
    atStairs: bit,
    level: v => int(v, 1, MAX_LEVEL),
    st: v => text(v, MAX_PRESENCE_LIST_CHARS),
    stg: v => text(v, MAX_PRESENCE_LIST_CHARS),
    atk: stat,
    def: stat,
    spa: stat,
    spd: stat,
    mega: v => text(v),
    // The dungeon forme a move put the leader in (`PeerPresence.fm`): one
    // the battle-formes table names, in its spelling, or '' (base). An
    // unknown name reads as the base forme rather than costing the
    // heartbeat, as `wab` drops a verdict it does not know.
    fm: v => {
        const raw = text(v);
        return raw === null ? null : (battleFormeSpecies(raw) ?? '');
    },
    // Illusion's guise (`PeerPresence.il`, #6486 part 19): a species the
    // dex knows, in its spelling, or '' (none). An unknown name reads as no
    // guise rather than costing the heartbeat.
    il: v => {
        const raw = text(v);
        return raw === null ? null : (getPMDSpecies(raw)?.name ?? '');
    },
    // The ability an ability swap left the leader holding for the floor
    // (`PeerPresence.ab`, #6486 part 17): one the dex knows, in its
    // spelling, or '' (its own). An unknown name reads as its own rather
    // than costing the heartbeat, as `fm` does.
    ab: v => {
        const raw = text(v);
        return raw === null ? null : (knownAbilityName(raw) ?? '');
    },
    // The type a bag item turned the leader into (`PeerPresence.ty`, doc 88
    // §8 EX-6g): one of the 18, or '' (its own). An unknown one reads as its
    // own rather than costing the heartbeat, as `ab` does.
    ty: v => {
        const raw = text(v);
        return raw === null ? null : (pokemonType(raw) ?? '');
    },
    // The leader's held item id (`PeerPresence.hi`, doc 06 §3.12): one the
    // item registry knows, or '' (holds nothing). An unknown id reads as
    // nothing held rather than costing the heartbeat, as `ab` does.
    hi: v => {
        const raw = text(v);
        return raw === null ? null : getItemDef(raw) ? raw : '';
    },
    shiny: bit,
    // The body's look (`PeerPresence.lk`): alt n, 0 = usual colors. Whether
    // the species has that alt is the drawing's call (`peerSpriteVariant`).
    lk: v => int(v, 0, ALTCOLOR_LOOK_MAX),
    // The leader's Spinda spot seed (`PeerPresence.sp`, doc 94 §7): a 32-bit
    // word, 0 = none. Whether the body is a Spinda is the drawing's call
    // (`peerSpriteVariant`).
    sp: v => int(v, 0, SPOT_SEED_MAX),
    // The leader's gender (`PeerPresence.gd`): 0 none, 1 male, 2 female.
    gd: v => int(v, 0, PRESENCE_GENDER.F),
    // The town mega forme (`PeerPresence.tm`): the contract's closed set.
    tm: v => (typeof v === 'string' && WORLD_TOWN_MEGA_RE.test(v) ? v : null),
    // The town form of a held item (`PeerPresence.tf`, doc 109): one this
    // build knows, or ''. A later build's costs that word, never the heartbeat.
    tf: v => {
        const raw = text(v);
        return raw === null ? null : TOWN_FORMES.includes(raw) ? raw : '';
    },
    mvs: v => text(v, MAX_PRESENCE_LIST_CHARS),
    // The team's weather abilities (`PeerPresence.wab`): only the verdicts
    // this build knows are kept, so a later build's new one costs that one
    // word and never the whole heartbeat.
    wab: v => {
        const raw = text(v, MAX_PRESENCE_LIST_CHARS);
        if (raw === null) return null;
        return raw.split(',').filter(word => (WEATHER_ABILITY_VERDICTS as readonly string[]).includes(word)).join(',');
    },
    rc: bit,
    vf: bit,
    // Doc 62 §10.2a: the seal capability has exactly one version so far.
    dsv: v => int(v, 1, 1),
    // The ordered party scene (`scene-sync.ts`): one version so far.
    ssv: v => int(v, 1, 1),
    // A Hiding floor's `hiding` scene phase (`PeerPresence.hsv`): one version so far.
    hsv: v => int(v, 1, 1),
    // Shortcuts (`PeerPresence.scv`). A range, so that raising it later costs
    // this build nothing.
    scv: v => int(v, 0, 255),
    // The Pit's orders (`PeerPresence.pov`), a range for the same reason.
    pov: v => int(v, 0, 255),
    // A run number that came on the way (`PeerPresence.lnv`), a range too.
    lnv: v => int(v, 0, 255),
    // The Pit gate's move picker (`PeerPresence.md`, doc 97 §5.4).
    md: v => int(v, 0, 2),
    // Cut off from the stairs (`PeerPresence.cof`).
    cof: bit,
    mn: v => int(v, 0, 0xffff),
    ml: moveWaitNote,
    fs: v => int(v, 0, 2),
    // The lake (`PeerPresence.fl`, doc 108 §5). The held species is one the
    // dex knows, in its spelling; an unknown one reads as nothing held rather
    // than costing the heartbeat, as `il` does. Whether the pond holds it is
    // the pier's own check (`pierCatch`).
    fl: v => int(v, 0, 6),
    fc: v => {
        const raw = text(v);
        return raw === null ? null : (getPMDSpecies(raw)?.name ?? '');
    },
    fcs: bit,
    // The café song (`PeerPresence.cs`): a type and a length here; whether it
    // is a track this build's radio plays is the café's own check (`isRadioTrack`).
    cs: v => text(v, MAX_PRESENCE_TEXT),
    // The sender's world peer id (doc 50 §7.2): '' outside a world.
    wid: v => (v === '' || WorldPeerIdSchema.safeParse(v).success ? (v as string) : null),
    // The world the sender is seated in (doc 50 §7.2, §7a.2): '' outside one.
    wld: v => (v === '' || WorldIdSchema.safeParse(v).success ? (v as string) : null),
    // The party tag (§7a.3), which only WORLD presence carries.
    pt: v => (typeof v === 'string' && WORLD_PARTY_TAG_RE.test(v) ? v : null),
    // The Helper badge (#5812): owner-granted, but the sender announces it
    // itself, so a flag that is shown and never trusted.
    helper: bit,
};

/**
 * A peer's team name as this client shows it: Team Talk's word filter, then
 * `TEAM_NAME_MAX_LENGTH` UTF-16 units. `checkTeamName` holds an honest
 * sender's name to both already, so this changes nothing for one; it is for
 * a modified build, or a name saved before the rule, which would otherwise
 * reach the sidebar, a nameplate and the party screen as sent. The filter
 * runs first so it judges the words the sender wrote, not a fragment the
 * cut left behind, and a cut landing between the halves of a surrogate pair
 * drops the stranded half.
 */
export function presenceName(name: string): string {
    const bounded = filterChatText(name).slice(0, TEAM_NAME_MAX_LENGTH);
    return /[\uD800-\uDBFF]$/.test(bounded) ? bounded.slice(0, -1) : bounded;
}

/** The last answers of `parseWorldGuildMark`: one string a Guild, asked for again on every tick. */
const guildMarks = new Map<string, TownGuildMark | null>();
const MAX_GUILD_MARKS_KEPT = 256;

/**
 * The Guild mark on a WORLD presence record, which the relay stamps
 * (`WORLD_GUILD_MARK_KEY`). Read apart from `parsePresence`, which party-mates'
 * own records go through too: what a peer says of itself is never a mark.
 */
export function parseWorldGuildMark(raw: unknown): TownGuildMark | null {
    if (typeof raw !== 'string' || raw === '' || raw.length > MAX_PRESENCE_TEXT) return null;
    const known = guildMarks.get(raw);
    if (known !== undefined) return known;
    if (guildMarks.size >= MAX_GUILD_MARKS_KEPT) guildMarks.clear();
    const mark = decodeTownGuildMark(raw);
    guildMarks.set(raw, mark);
    return mark;
}

/**
 * A peer's presence heartbeat. Before this it was spread straight into
 * `PeerPresence`, so a peer could put a 10 MB name in our sidebar, NaN in a
 * mirror's HP, or any key at all into the record.
 *
 * The eight fields `PeerPresence` requires are required here — every build
 * has always sent them. Everything else is absent-or-valid, and a field this
 * build does not know is dropped. `peerId` is never read off the wire.
 */
export function parsePresence(raw: unknown): PresenceBody | null {
    if (!isRecord(raw)) return null;
    const name = text(raw['name'], MAX_PRESENCE_TEXT);
    const species = id(raw['species']);
    const badge = text(raw['badge'], MAX_BADGE_CHARS);
    const floor = int(raw['floor'], 0, MAX_FLOOR);
    const hp = stat(raw['hp']);
    const sentMaxHp = stat(raw['maxHp']);
    const x = coord(raw['x']);
    const y = coord(raw['y']);
    if (name === null || !species || badge === null || floor === null) return null;
    if (hp === null || sentMaxHp === null || x === null || y === null) return null;
    // No Pokémon has more, whatever a game from before the limit says.
    const maxHp = Math.min(sentMaxHp, BALANCE.boostLimits.maxHp);
    const out: PresenceBody = { name: presenceName(name), species, badge, floor, hp: Math.min(hp, maxHp), maxHp, x, y };
    for (const key of Object.keys(PRESENCE_OPTIONAL) as OptionalPresenceKey[]) {
        const parse: (raw: unknown) => unknown = PRESENCE_OPTIONAL[key];
        const value = optional(raw[key], parse);
        if (bad(value)) return null;
        if (value !== undefined) Object.assign(out, { [key]: value });
    }
    return out;
}

// ─── Stadium (client-only party channel) ───

function rhythmNumber(value: unknown, min: number, max: number): number | null {
    const n = num(value);
    return n !== null && n >= min && n <= max ? n : null;
}

function rhythmRun(raw: unknown): RhythmRunIdentity | null {
    if (!isRecord(raw)) return null;
    const runId = id(raw['runId'], RHYTHM_LIMITS.idChars);
    const chartId = id(raw['chartId'], RHYTHM_LIMITS.idChars);
    const gameplayFingerprint = id(raw['gameplayFingerprint'], RHYTHM_LIMITS.idChars);
    const rulesVersion = int(raw['rulesVersion'], 1, RHYTHM_LIMITS.rulesVersion);
    const durationMs = rhythmNumber(raw['durationMs'], 1, RHYTHM_LIMITS.durationMs);
    if (runId === null || chartId === null || gameplayFingerprint === null ||
        rulesVersion === null || durationMs === null) return null;
    return { runId, chartId, gameplayFingerprint, rulesVersion, durationMs };
}

function rhythmAuthority(raw: unknown): RhythmAuthority | null {
    if (!isRecord(raw)) return null;
    const coordinatorId = id(raw['coordinatorId'], RHYTHM_LIMITS.idChars);
    const generation = int(raw['generation'], 0, RHYTHM_LIMITS.sequence);
    const stateSeq = int(raw['stateSeq'], 0, RHYTHM_LIMITS.sequence);
    return coordinatorId === null || generation === null || stateSeq === null
        ? null : { coordinatorId, generation, stateSeq };
}

const RHYTHM_HIT = new RegExp(`^(0|[1-9a-z][0-9a-z]*)[${Object.values(RHYTHM_HIT_CODES).join('')}]$`);

/** `participant.hits`: canonical base36 indexes (no leading zeros) up to `count`, known codes, single spaces. */
function rhythmHits(value: unknown): string | null {
    if (typeof value !== 'string' || value.length === 0 || value.length > RHYTHM_LIMITS.hitsChars) return null;
    for (const hit of value.split(' ')) {
        const match = RHYTHM_HIT.exec(hit);
        if (!match || parseInt(match[1], 36) > RHYTHM_LIMITS.count) return null;
    }
    return value;
}

/** Total wire gate. Ordering, compatibility and sender authority belong to the consumer. */
export function parseRhythmMessage(raw: unknown): RhythmMessage | null {
    if (!isRecord(raw) || raw['version'] !== RHYTHM_VERSION) return null;
    const version = RHYTHM_VERSION;
    const kind = raw['kind'];
    if (kind === 'hello') {
        if (!('runId' in raw)) return { version, kind };
        const runId = id(raw['runId'], RHYTHM_LIMITS.idChars);
        return runId === null ? null : { version, kind, runId };
    }
    if (kind === 'proposal' || kind === 'state') {
        const run = rhythmRun(raw['run']);
        if (!run) return null;
        if (kind === 'proposal') return { version, kind, run };
        const authority = rhythmAuthority(raw['authority']);
        const phase = oneOf(raw['phase'], ['lobby', 'count-in', 'playing'] as const);
        const coordinatorTimeMs = rhythmNumber(raw['coordinatorTimeMs'], 0, RHYTHM_LIMITS.timestampMs);
        const songPositionMs = rhythmNumber(raw['songPositionMs'], -RHYTHM_LIMITS.countInMs, run.durationMs);
        const timeBase = optional(raw['timeBase'], v => oneOf(v, ['server', 'local'] as const));
        const capacity = optional(raw['capacity'], v => int(v, 1, RHYTHM_LIMITS.capacity));
        if (!authority || !phase || coordinatorTimeMs === null || songPositionMs === null ||
            bad(timeBase) || bad(capacity)) return null;
        // A lobby has no timeline yet: zero anchors, and it must say how many seats it has.
        if (phase === 'lobby' ? coordinatorTimeMs !== 0 || songPositionMs !== 0 || capacity === undefined
            : phase === 'count-in' ? songPositionMs >= 0 : songPositionMs < 0) return null;
        return {
            version, kind, run, authority, phase, coordinatorTimeMs, songPositionMs,
            ...(timeBase !== undefined && { timeBase }), ...(capacity !== undefined && { capacity }),
        };
    }
    const runId = id(raw['runId'], RHYTHM_LIMITS.idChars);
    if (runId === null) return null;
    switch (kind) {
        case 'reject': {
            const reason = oneOf(raw['reason'], ['chart', 'fingerprint', 'rules', 'duration', 'full'] as const);
            return reason ? { version, kind, runId, reason } : null;
        }
        case 'clock-request':
        case 'clock-reply': {
            const requestId = id(raw['requestId'], RHYTHM_LIMITS.idChars);
            if (requestId === null) return null;
            if (kind === 'clock-request') return { version, kind, runId, requestId };
            const coordinatorReceiveMs = rhythmNumber(raw['coordinatorReceiveMs'], 0, RHYTHM_LIMITS.timestampMs);
            const coordinatorSendMs = rhythmNumber(raw['coordinatorSendMs'], 0, RHYTHM_LIMITS.timestampMs);
            if (coordinatorReceiveMs === null || coordinatorSendMs === null ||
                coordinatorSendMs < coordinatorReceiveMs) return null;
            return { version, kind, runId, requestId, coordinatorReceiveMs, coordinatorSendMs };
        }
        case 'participant':
        case 'leave': {
            const seq = int(raw['seq'], 0, RHYTHM_LIMITS.sequence);
            if (seq === null) return null;
            if (kind === 'leave') return { version, kind, runId, seq };
            const joinPositionMs = rhythmNumber(raw['joinPositionMs'], -RHYTHM_LIMITS.countInMs, RHYTHM_LIMITS.durationMs);
            const status = oneOf(raw['status'], ['waiting', 'ready', 'playing', 'finished', 'failed'] as const);
            const score = int(raw['score'], 0, RHYTHM_LIMITS.score);
            const combo = int(raw['combo'], 0, RHYTHM_LIMITS.count);
            const maxCombo = int(raw['maxCombo'], 0, RHYTHM_LIMITS.count);
            const judged = int(raw['judged'], 0, RHYTHM_LIMITS.count);
            const accountable = int(raw['accountable'], 0, RHYTHM_LIMITS.count);
            const hits = optional(raw['hits'], rhythmHits);
            if (joinPositionMs === null || !status || score === null || combo === null ||
                maxCombo === null || judged === null || accountable === null || bad(hits) ||
                combo > maxCombo || maxCombo > judged || judged > accountable) return null;
            return {
                version, kind, runId, seq, joinPositionMs, status, score, combo, maxCombo, judged, accountable,
                ...(hits !== undefined && { hits }),
            };
        }
        case 'end': {
            const authority = rhythmAuthority(raw['authority']);
            const reason = oneOf(raw['reason'], ['completed', 'cancelled', 'coordinator-left'] as const);
            return authority && reason ? { version, kind, runId, authority, reason } : null;
        }
        case 'nudge': {
            const act = oneOf(raw['act'], ['shake', 'cheer'] as const);
            return act ? { version, kind, runId, act } : null;
        }
        default: return null;
    }
}

// ─── Player trade (client-only party channel, doc 54 §3.2) ───

const tradeId = (value: unknown): string | null =>
    isBase64Url(value, TRADE_LIMITS.idChars) ? value : null;

const tradeKey = (value: unknown): string | null =>
    isBase64Url(value, TRADE_LIMITS.keyChars) ? value : null;

/**
 * One `[itemId, qty]` row. The id must be an item THIS build knows and calls
 * tradeable (doc 54 §2: a newer peer's category we call `never` is refused
 * here, not credited). The qty bound is a whole table of full stacks.
 */
function tradeRow(value: unknown): TradeRow | null {
    if (!Array.isArray(value) || value.length !== 2) return null;
    const itemId = typeof value[0] === 'string' && wareOfRow(value[0]) !== null ? value[0] : itemKey(value[0]);
    if (itemId === null || !isTradeableRow(itemId)) return null;
    const qty = int(value[1], 1, tradeRowMost(itemId, BALANCE.trade.maxRows));
    return qty === null ? null : [itemId, qty];
}

/** A side's rows: at most `maxRows`, each id once. One bad row refuses the lot. */
function tradeRows(value: unknown): TradeRow[] | null {
    const rows = list(value, BALANCE.trade.maxRows, tradeRow);
    if (rows === null) return null;
    return new Set(rows.map(([itemId]) => itemId)).size === rows.length ? rows : null;
}

/** The sender's own room for goods today: for showing only, so a bad one is left out, never a refusal. */
function tradeRoom(raw: Record<string, unknown>): { room?: number } {
    const room = int(raw['room'], 0, BALANCE.partyGoods.itemsPerDay);
    return room === null ? {} : { room };
}

/** Whether the sender's game trades the packs' furniture. */
function tradesFurniture(raw: Record<string, unknown>): { pf?: 1 } {
    return raw['pf'] === 1 ? { pf: 1 } : {};
}

/**
 * Total wire gate for the `trade` action. Rebuilds the message from known
 * fields only. Who sent it, and whether a `take`/`void` key matches, are the
 * trade machine's to judge.
 */
export function parseTradeMessage(raw: unknown): TradeMessage | null {
    if (!isRecord(raw)) return null;
    const id = tradeId(raw['id']);
    if (id === null) return null;
    const k = raw['k'];
    switch (k) {
        case 'ask':
            return raw['v'] === TRADE_VERSION ? { k, id, v: TRADE_VERSION, ...tradeRoom(raw), ...tradesFurniture(raw) } : null;
        case 'ans': {
            const r = oneOf(raw['r'], TRADE_ANSWERS);
            return r === null ? null : { k, id, r, ...tradeRoom(raw), ...tradesFurniture(raw) };
        }
        case 'offer': {
            const rev = int(raw['rev'], 0, TRADE_LIMITS.rev);
            const rows = tradeRows(raw['rows']);
            return rev === null || rows === null ? null : { k, id, rev, rows, ...tradeRoom(raw) };
        }
        case 'ready':
        case 'take': {
            const h = int(raw['h'], 0, TRADE_LIMITS.hash);
            const rk = tradeKey(raw['rk']);
            return h === null || rk === null ? null : { k, id, h, rk };
        }
        case 'give': {
            const h = int(raw['h'], 0, TRADE_LIMITS.hash);
            return h === null ? null : { k, id, h };
        }
        case 'void': {
            const rk = tradeKey(raw['rk']);
            return rk === null ? null : { k, id, rk };
        }
        case 'unready':
        case 'cancel':
        case 'fin':
            return { k, id };
        default:
            return null;
    }
}

/** One reusable party channel; sender identity comes only from the transport. */
export function parsePartyVoteMessage(raw: unknown): PartyVoteMessage | null {
    if (!isRecord(raw)) return null;
    const text = (value: unknown): value is string =>
        typeof value === 'string' && value.length > 0 && value.length <= 128;
    if (raw['kind'] === 'ballot') {
        if (!text(raw['voteId']) || (raw['option'] !== null && !text(raw['option']))) return null;
        return { kind: 'ballot', voteId: raw['voteId'], option: raw['option'] };
    }
    if (raw['kind'] === 'ack') return text(raw['voteId']) ? { kind: 'ack', voteId: raw['voteId'] } : null;
    if (raw['kind'] !== 'result' || !isRecord(raw['result'])) return null;
    const result = raw['result'];
    if (!text(result['voteId']) || !text(result['option']) || !isRecord(result['tally'])) return null;
    const entries = Object.entries(result['tally']);
    if (!entries.length || entries.length > MAX_VOTE_OPTIONS ||
        entries.some(([key, count]) => !text(key) || int(count, 0, BALANCE.partyMaxPlayers) === null) ||
        !Object.prototype.hasOwnProperty.call(result['tally'], result['option'])) return null;
    const reason = result['reason'];
    if (reason !== 'all-in' && reason !== 'left' && reason !== 'timeout' && reason !== 'refused') return null;
    const message: PartyVoteMessage = { kind: 'result', result: {
        voteId: result['voteId'], option: result['option'],
        tally: Object.fromEntries(entries) as Record<string, number>, reason,
    } };
    // Optional and forward-compatible: an unknown source is dropped, never the
    // verdict (a message without one reads as before, host-only).
    const source = raw['source'];
    if (source === 'host' || source === 'stand-in') message.source = source;
    return message;
}

// ─── Dojo seat seal (doc 62 §10.2; the checks themselves are dojo-seal.ts's) ───

/** Canonical padded base64: whole quads, then at most one padded tail. */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const HEX_256 = /^[0-9a-f]{64}$/;
const ED25519_SIG_BYTES = 64;
/** The highest National Dex number this build knows (the contracts' bound too). */
const MAX_DEX_NO = 1025;

/**
 * base64 that decodes to exactly `bytes` bytes, in its one canonical
 * spelling — a second spelling of the same bytes is a second nonce.
 */
function base64Of(value: unknown, bytes: number): string | null {
    if (typeof value !== 'string' || value.length !== 4 * Math.ceil(bytes / 3) || !BASE64.test(value)) {
        return null;
    }
    try {
        const decoded = fromBase64(value);
        return decoded.length === bytes && toBase64(decoded) === value ? value : null;
    } catch {
        return null;
    }
}

/** A SHA-256 as `canonicalHash` writes it: 64 lowercase hex. */
const sha256Hex = (value: unknown): string | null =>
    typeof value === 'string' && HEX_256.test(value) ? value : null;

/** The lobby nonce on `seats`, `seal` and the start payload: 16 bytes, 24 chars. */
export function parseSparNonce(raw: unknown): string | null {
    return base64Of(raw, SPAR_NONCE_BYTES);
}

/**
 * The attestation a seal carries. Only bounded and shape-checked here: the
 * payload is not decoded, because `checkSeal` verifies the signature over
 * the exact bytes and re-parses the statement from them.
 */
function sealAttestation(value: unknown): AttestationResponse | null {
    if (!isRecord(value)) return null;
    const payload = value['payload'];
    if (typeof payload !== 'string' || payload.length === 0 ||
        payload.length > MAX_SEAL_ATTESTATION_B64 || !BASE64.test(payload)) return null;
    const sig = base64Of(value['sig'], ED25519_SIG_BYTES);
    return sig === null ? null : { payload, sig };
}

/**
 * `RegisterMirrorSchema`, with every label inside it held to `id()`'s
 * bound as well — the schema leaves a move or item string unbounded, and
 * `MAX_ATTESTED_ROW_JSON` was measured at that bound.
 */
function registerMirror(value: unknown): RegisterMirror | null {
    const parsed = RegisterMirrorSchema.safeParse(value);
    if (!parsed.success) return null;
    const mirror = parsed.data;
    if (!mirror.moves.every(move => id(move) !== null)) return null;
    if (mirror.heldItem !== null && id(mirror.heldItem) === null) return null;
    return mirror;
}

function sealDeclaration(value: unknown): SealDeclaration | null {
    if (!isRecord(value)) return null;
    const pokemonId = id(value['pokemonId']);
    const species = id(value['species']);
    const dexNo = int(value['dexNo'], 0, MAX_DEX_NO);
    const shiny = flag(value['shiny']);
    const mirror = registerMirror(value['mirror']);
    if (pokemonId === null || species === null || dexNo === null || shiny === null || mirror === null) {
        return null;
    }
    return { pokemonId, species, dexNo, shiny, mirror };
}

/**
 * A `seal` body (the non-null form; `seal: null` is the withdrawal and is
 * the decoder's to read). Rebuilt from known fields only, so the
 * declaration that gets digested is exactly what was parsed.
 */
export function parseSparSeal(raw: unknown): SparSeal | null {
    if (!isRecord(raw)) return null;
    const n = parseSparNonce(raw['n']);
    const attRef = sha256Hex(raw['attRef']);
    const att = optional(raw['att'], sealAttestation);
    const decl = sealDeclaration(raw['decl']);
    const proof = base64Of(raw['proof'], ED25519_SIG_BYTES);
    if (n === null || attRef === null || bad(att) || decl === null || proof === null) return null;
    return { n, attRef, ...(att !== undefined && { att }), decl, proof };
}

/** A seat's refusal of a start. `seed` matches `abort`'s rule. */
export function parseSparRefuse(raw: unknown): { seed: number; reason: SparRefuseReason } | null {
    if (!isRecord(raw)) return null;
    const seed = num(raw['seed']);
    const reason = oneOf(raw['reason'], SPAR_REFUSE_REASONS);
    return seed === null || reason === null ? null : { seed, reason };
}

/** The start payload's `seals`: at most a full arena, each a `declDigest`. */
export function parseSparSeals(raw: unknown): Record<string, string> | null {
    return map(raw, MAX_WIRE_SEATS, sha256Hex);
}

/**
 * The `diagTag` payload (`party-report-tag.ts`): `{ t }`, eight lowercase
 * hex digits, and nothing else read.
 */
export function parseDiagTag(raw: unknown): string | null {
    if (!isRecord(raw)) return null;
    return parseReportTag(raw['t']);
}

/** A relay mask (`MeshLinksPayload.r`): a bit per signaling relay, far more bits than relays. */
const MAX_RELAY_MASK = 0xffff;

/**
 * The `meshLinks` payload (`party-mesh.ts`): the members the sender is
 * linked to, at most a full party of them, and its own relay mask. A member
 * row that is malformed costs the whole message (a sender that sends one
 * bad row is not one to build a gap list from); a duplicate id keeps the
 * first. Names go through `presenceName`, as presence's do.
 */
export function parseMeshLinks(raw: unknown): { members: MeshMember[]; relays: number } | null {
    if (!isRecord(raw) || raw['v'] !== 1 || !Array.isArray(raw['m'])) return null;
    const list = raw['m'] as unknown[];
    const relays = int(raw['r'], 0, MAX_RELAY_MASK);
    if (relays === null || list.length > BALANCE.partyMaxPlayers) return null;
    const members: MeshMember[] = [];
    const seen = new Set<string>();
    for (const row of list) {
        if (!isRecord(row)) return null;
        const memberId = id(row['id']);
        const name = text(row['name'], MAX_PRESENCE_TEXT);
        const species = id(row['species']);
        const memberRelays = int(row['r'], 0, MAX_RELAY_MASK);
        if (memberId === null || name === null || species === null || memberRelays === null) return null;
        if (seen.has(memberId)) continue;
        seen.add(memberId);
        members.push({ id: memberId, name: presenceName(name), species, r: memberRelays });
    }
    return { members, relays };
}

// ─── Player stories shown to a party (doc 90 §9, PS-12; `story-share.ts`) ───

const STORY_HASH = /^[0-9a-f]{64}$/;
/** A story's hash: the SHA-256 of its canonical JSON, 64 lowercase hex. */
const storyHash = (value: unknown): string | null => (typeof value === 'string' && STORY_HASH.test(value) ? value : null);
/** A pack's id for a scene, choice or premise (`ScenePackIdSchema`). */
const storyId = (value: unknown): string | null => (ScenePackIdSchema.safeParse(value).success ? (value as string) : null);
/** The most scenes a pack holds: the contract's acts times scenes, which no honest offer nears. */
const MAX_STORY_SCENES = 10_000;
/** A party peer id in a `start` or `phase`'s watchers. */
const watcherList = (value: unknown): string[] | null => {
    if (!Array.isArray(value) || value.length > STORY_SHARE_MAX_WATCHERS) return null;
    const ids: string[] = [];
    for (const raw of value) {
        const peer = id(raw);
        if (peer === null) return null;
        if (!ids.includes(peer)) ids.push(peer);
    }
    return ids;
};

/**
 * An offer's title: one of our keys, or the player's own words, which go
 * through the chat word filter here, on receive (doc 90 §9), as every one
 * of a pack's own words does before it is shown.
 */
function storyTitle(value: unknown): StoryShareTitle | null {
    const parsed = ScenePackNameTextSchema.safeParse(value);
    if (!parsed.success) return null;
    const title = parsed.data;
    if ('key' in title) return { key: title.key };
    return { text: filterChatText(title.text), ...(title.lang ? { lang: title.lang } : {}) };
}

/** The host's ordered stream on `spPhase`: an offer, the start, a phase or the end. */
export function parseStorySharePhase(raw: unknown): StorySharePhase | null {
    if (!isRecord(raw)) return null;
    const hash = storyHash(raw['hash']);
    if (hash === null) return null;
    switch (raw['k']) {
        case 'offer': {
            const title = storyTitle(raw['title']);
            const scenes = int(raw['scenes'], 1, MAX_STORY_SCENES);
            return title === null || scenes === null ? null : { k: 'offer', hash, title, scenes };
        }
        case 'start': {
            const watchers = watcherList(raw['watchers']);
            const premisesRaw = raw['premises'];
            if (watchers === null || !isRecord(premisesRaw)) return null;
            const entries = Object.entries(premisesRaw);
            if (entries.length > STORY_SHARE_MAX_PREMISES) return null;
            const premises: Record<string, string> = Object.create(null) as Record<string, string>;
            for (const [premise, answer] of entries) {
                const premiseId = storyId(premise);
                const answerId = storyId(answer);
                if (premiseId === null || answerId === null) return null;
                premises[premiseId] = answerId;
            }
            return { k: 'start', hash, premises: { ...premises }, watchers };
        }
        case 'phase': {
            const scene = storyId(raw['scene']);
            const step = int(raw['step'], 0, Number.MAX_SAFE_INTEGER);
            const watchers = watcherList(raw['watchers']);
            return scene === null || step === null || watchers === null ? null : { k: 'phase', hash, scene, step, watchers };
        }
        case 'end': {
            const step = int(raw['step'], 0, Number.MAX_SAFE_INTEGER);
            return step === null ? null : { k: 'end', hash, step };
        }
        default:
            return null;
    }
}

const STORY_SHARE_ANSWERS: readonly StoryShareAnswer[] = ['watch', 'have', 'decline'];

/** A guest's answer to an offer on `spHave`. */
export function parseStoryShareHave(raw: unknown): StoryShareHave | null {
    if (!isRecord(raw)) return null;
    const hash = storyHash(raw['hash']);
    const answer = oneOf(raw['answer'], STORY_SHARE_ANSWERS);
    return hash === null || answer === null ? null : { hash, answer };
}

/**
 * A pack offer on `spPack`, read: the story, or why it was dropped.
 *
 * - `shape`: not `{ hash, pack }` with a 64-hex hash and a text pack;
 * - `tooLarge`: over `BALANCE.scenePackMaxBytes`, judged before the text is
 *   parsed at all;
 * - the contract reader's own refusals (`readScenePack`): not JSON, not a
 *   pack, newer, invalid;
 * - `hashMismatch`: the pack hashes to something other than the hash it
 *   came under, so it is not the story the guest was offered.
 */
export type ScenePackOfferRead =
    | ({ readonly ok: true } & StorySharePack)
    | { readonly ok: false; readonly reason: 'shape' | ScenePackRefusal };

/**
 * Read a pack offer (doc 90 §9). Async because the hash is WebCrypto's.
 * Never throws. What the pack MEANS (our keys, species, sounds, and the
 * party rule that nothing under a local choice may move a client off the
 * party's path) is the game's validator's to check after this, before
 * anything plays (`player-stories/lib/party-pack.ts`).
 */
export async function parseScenePackOffer(raw: unknown): Promise<ScenePackOfferRead> {
    if (!isRecord(raw)) return { ok: false, reason: 'shape' };
    const hash = storyHash(raw['hash']);
    const text = raw['pack'];
    if (hash === null || typeof text !== 'string') return { ok: false, reason: 'shape' };
    // UTF-8 never takes fewer bytes than UTF-16 code units, so an over-long
    // string is dropped before it is encoded.
    if (text.length > BALANCE.scenePackMaxBytes || new TextEncoder().encode(text).length > BALANCE.scenePackMaxBytes) {
        return { ok: false, reason: 'tooLarge' };
    }
    const read = await readScenePack(text);
    if (!read.ok) return { ok: false, reason: read.reason };
    // A party carries a bare pack; a pack file's envelope is an import's.
    if (read.source !== 'pack') return { ok: false, reason: 'notAPack' };
    if (read.hash !== hash) return { ok: false, reason: 'hashMismatch' };
    return { ok: true, hash, pack: read.pack };
}
