import {
    ACCESSORY_FIT_SLOTS,
    FRIEND_PLOT_CONFIG,
    FriendPlotSchema,
    HOME_LAYOUT_RULES_MAX,
    HOME_LIMITS,
    HomePackSchema,
    HomeYardSchema,
    formatAccessoryFitTokens,
    parseAccessoryFitTokens,
} from '@singularity/pmd-contracts';
import type { AccessoryFit, FriendPlot, HomePack, HomeYard } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { clampHomeTier } from '../../config/home.config';
import { getFurnitureDef } from '../../config/furniture-registry';
import type { FurnitureDef } from '../../config/furniture-registry';
import { sanitizeBaseTerrain } from '../../config/terrain-registry';
import type { BaseTerrainId } from '../../config/terrain-registry';
import { sanitizeHouseId } from '../../config/home/house-registry';
import type { HouseId } from '../../config/home/house-registry';
import { sanitizeSwatchRef } from '../../config/swatch-registry';
import type { SwatchRef } from '../../config/swatch-registry';
import { RANK_TIERS } from '../../config/rank.config';
import { formatAccessoryLook, parseAccessoryLook, selectAccessories, type AccessoryLook } from '../../config/accessories.config';
import { ACCESSORY_SLOTS } from '../sprites/accessory-pose';
import { sanitizeFlowerState } from '../garden/garden';
import { EXTERIOR_ID, PERCH_RULES, layerAllowed } from '../home-layout/placement';
import { headingPose, placementCoord } from './placement-pose';
import { DEFAULT_TEAM_NAME, TEAM_NAME_MAX_LENGTH } from '../team/team-name';
import type { PlacedItem, RoomLayout } from '../home-layout/placement';

/**
 * The home snapshot — what a VISITOR is shown (design doc 22 §6, T2c).
 *
 * A PURE module, and the single gate every layout from outside this device
 * passes through: a party peer's `homeSnap`, an async visit's
 * `GET /pmd/homes/:userId`, and the authored model homes all become a
 * `HomeSnapshot` here or they become nothing.
 *
 * **MP-1 lives in this file.** `sanitizeHomeSnapshot` returns a value that
 * is only ever *rendered* — it carries no roster ids, no items, no keys, no
 * money and no tokens, so there is nothing in the shape for a hostile peer
 * to write into a save even if a caller were careless. Unknown furniture is
 * dropped rather than trusted, coordinates outside the room are dropped, and
 * every list is truncated to the caps doc 22 §4 declares. A peer that sends
 * 4 MB of garbage costs us one failed parse.
 *
 * Residents travel as SPECIES, never as roster ids (doc 22 §6.2): a visitor
 * cannot resolve someone else's roster, and a species name, its coat and what
 * it wears are all the picture needs.
 */

/** Who may walk through the house (doc 22 §4). */
export type HomeVisibility = 'private' | 'friends' | 'public';

export const HOME_VISIBILITIES: readonly HomeVisibility[] = [
    'private',
    'friends',
    'public',
] as const;

/** A resident standing in a visited house — a picture, not a Pokémon. */
export interface HomeResidentSnap {
    species: string;
    shiny: boolean;
    /**
     * What it wears: catalog ids from `accessories.config.ts`, at most one a
     * slot, in catalog order. Absent on a bare resident and on every snapshot
     * from before the field, which therefore load as bare. Ids only, never
     * art or a URL (MP-1): the sanitiser drops anything this build's catalog
     * does not ship, as a peer's presence look is read (`parseAccessoryIds`).
     */
    accessories?: string[];
    /**
     * Its nudges (parent #7316): one pmd-contracts `accessory-fit.ts` token
     * per nudged slot it wears (`hat_2_-1_b_r15`), in slot order, beside
     * `accessories` as the look string keeps them beside the ids. Absent
     * when it wears nothing or nudges nothing, and on every snapshot from
     * before the field, which therefore draw every piece on its own seat.
     * Read through the contract's parser, so a junk token is dropped and a
     * value out of range is clamped, as a peer's presence look is read.
     */
    fit?: string[];
}

/**
 * The most ids a resident's look may name on the wire: one per slot the
 * catalog has. A longer list is cut here before it is read.
 */
export const MAX_RESIDENT_ACCESSORIES = ACCESSORY_SLOTS.length;

/** The most nudge tokens a resident's look may carry: one per slot a nudge is kept for. */
export const MAX_RESIDENT_FIT_TOKENS = ACCESSORY_FIT_SLOTS.length;

/**
 * A resident as a snapshot carries it: the species, its coat and its worn
 * look with its nudges (`AppearanceService.getLook(rosterId)`), normalised
 * the way the sanitiser reads it back: no `accessories` at all when it
 * wears nothing, no `fit` when it nudges nothing, and a nudge only for a
 * slot it wears (as `formatAccessoryLook` keeps them). For a host building
 * its own snapshot (`HomeService.buildMine`).
 */
export function homeResidentSnap(
    entry: { species: string; shiny?: boolean | null },
    accessories: readonly string[] = [],
    fit: AccessoryFit = {},
): HomeResidentSnap {
    const look = parseAccessoryLook(formatAccessoryLook(accessories, fit));
    const tokens = formatAccessoryFitTokens(look.fit);
    return {
        species: entry.species,
        shiny: !!entry.shiny,
        ...(look.ids.length > 0 ? { accessories: look.ids } : {}),
        ...(tokens.length > 0 ? { fit: tokens } : {}),
    };
}

/**
 * What a visited resident wears and how it is nudged, for the scene that
 * draws it (`PMDAnimationDriver.setAccessories(ids, fit)`). A bare or
 * pre-field resident wears nothing; a resident with ids and no `fit` wears
 * them on their own seats.
 */
export function residentLook(snap: HomeResidentSnap): AccessoryLook {
    const ids = selectAccessories(snap.accessories ?? []).map(def => def.id);
    if (ids.length === 0) return { ids, fit: {} };
    return parseAccessoryLook([...ids, ...(snap.fit ?? [])].join(','));
}

/**
 * The snapshot as `PUT /pmd/homes/mine` may carry it: residents without
 * their looks or their nudges. api-time's visitor home schema (`PmdHomeSchema` in
 * `@singularity/pmd-contracts`) holds a resident to exactly
 * `{ species, shiny }`, so a look would turn the whole upload away. A live
 * visit (`homeSnap` between peers) carries them; an async visit shows the
 * residents bare until that schema accepts the field.
 */
export function publishableHomeSnapshot(snapshot: HomeSnapshot): HomeSnapshot {
    if (!snapshot.residents.some(resident => resident.accessories || resident.fit)) return snapshot;
    return {
        ...snapshot,
        residents: snapshot.residents.map(({ species, shiny }) => ({ species, shiny })),
    };
}

/**
 * A live host's friend plots (doc 22 §6.4): its account id — the road the
 * slots are on, and the `:host` a deed holder saves to — and the three slots
 * as the host last read them from api-time. Only a live `homeSnap` carries
 * this; an async visit reads the slots from the server itself. A peer draws
 * these and nothing else: the `plotDirty` hint that made the host re-read
 * them is never drawn.
 */
export interface SnapshotPlots {
    host: number;
    plots: FriendPlot[];
}

/** Everything a visitor needs to draw somebody else's home. */
export interface HomeSnapshot {
    tier: number;
    /**
     * The camp this base stands on, and the structure standing on it
     * (doc 33 §3, W5a).
     *
     * Both are clamped to this build's registries by the sanitiser below, so
     * the worst a hostile peer can do with either is send you to the forest.
     * They are not optional on the shape even though older payloads omit
     * them: `sanitizeHomeSnapshot` fills the default, which means every
     * consumer reads a terrain that exists rather than branching on absence.
     *
     * Always one of the seven camps: a host whose save still names a home
     * zone (picked before 2026-11-05) is stood on the camp nearest it
     * (`sanitizeBaseTerrain`), never on the zone and never on nothing.
     */
    terrain: BaseTerrainId;
    house: HouseId;
    rooms: RoomLayout[];
    residents: HomeResidentSnap[];
    /** Player-card fields, denormalised so the directory needs no join. */
    teamName: string;
    leaderSpecies: string;
    /**
     * Rank badge glyph (doc 19 §4 player card) — the text/fallback form,
     * kept beside `rankTier` for cards published by older builds.
     */
    badge: string;
    /** Rank tier 1..10; 0 on a card published before the field existed. */
    rankTier: number;
    visibility: HomeVisibility;
    updatedAt: string;
    /** A signed-in live host's friend plots; absent everywhere else. */
    plots?: SnapshotPlots;
    /** The home built of the furniture packs, once there is something in it: shown in place of `rooms` where its art is. */
    pack?: HomePack;
    /** What stands in its yard from the packs: drawn in the camp where its art is. */
    yard?: HomeYard;
}

/**
 * Two rooms plus the yard (doc 22 §4: "≤ 2 rooms"). The yard is a room in
 * this codebase's shape — T2b's decision — so the wire cap is three.
 */
export const MAX_SNAPSHOT_ROOMS = 3;

/**
 * The largest cap any tier or bought yard size grants (#4606) — the wire
 * never allows more.
 */
export const MAX_PLACED_PER_ROOM = Math.max(
    ...BALANCE.homeSlotsByTier,
    ...BALANCE.homeExteriorSlotsByTier,
    ...Object.values(BALANCE.yardPlots).map(plot => plot.exteriorSlots),
);

export const MAX_SNAPSHOT_RESIDENTS = Math.max(...BALANCE.homeResidentsByTier);

/** Free-text bounds: a team name is a label, not a payload (doc 22 §4). */
export const MAX_NAME_LENGTH = TEAM_NAME_MAX_LENGTH;
export const MAX_TILESET_LENGTH = 32;
/**
 * The widest or tallest room the wire allows: the contract's
 * `HOME_LIMITS.maxRoomSide`. Indoor rooms are at most 12×8 (doc 22 §1.1); the
 * yard is what reaches past that, as a bought upgrade (#4606, #6142).
 */
const MAX_ROOM_SIDE = HOME_LIMITS.maxRoomSide;

/**
 * Legacy vocabulary. T2a's schema comment wrote `'party' | 'open'` before
 * doc 22 §4 settled on `'friends' | 'public'`; nothing ever wrote either
 * value, but reading both costs one map and means a save written by a
 * half-landed build is never rejected.
 */
const VISIBILITY_ALIASES: Record<string, HomeVisibility> = {
    party: 'friends',
    open: 'public',
    friends: 'friends',
    public: 'public',
    private: 'private',
};

/** Anything unrecognised is PRIVATE — the safe direction for a default. */
export function normalizeVisibility(value: unknown): HomeVisibility {
    return typeof value === 'string' ? (VISIBILITY_ALIASES[value] ?? 'private') : 'private';
}

// ─── sanitising ───

const str = (value: unknown, max: number, fallback = ''): string =>
    typeof value === 'string' ? value.slice(0, max) : fallback;

const int = (value: unknown, fallback = 0): number =>
    typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;

/**
 * A wallpaper or a floor, in either shape (doc 31 §2.2, D3).
 *
 * The animated shape rides the snapshot like the static one, because a
 * visitor has to see the room the owner sees — a wall that moves for the
 * owner and is flat for the guest is the same bug as a missing sofa. The
 * rules live in `sanitizeSwatchRef`: strings truncated, the rate clamped
 * into a band an animation can play at, and `sheet` bounded to a manifest
 * key (an unknown key is simply never requested, so a peer cannot name a
 * URL through it).
 */
function sanitizeSwatch(value: unknown): SwatchRef | undefined {
    return sanitizeSwatchRef(value, MAX_TILESET_LENGTH);
}

/**
 * One placed piece. A row survives only if the piece EXISTS in this build's
 * registry and sits inside the room: a peer cannot make us look up art we
 * do not have, and cannot park a sofa at (9e99, -4).
 *
 * Its pose is read by `placement-pose.ts` (doc 73 §5, H1): the anchor on the
 * 1/16-tile quantum (a garden piece on its cell), and a `heading`, when the
 * row has one, wrapped onto 1° with `rot` written from it. A row with no
 * heading keeps today's rule: `rot` is a whole quarter-turn the piece has,
 * or its authored front.
 */
export function sanitizePlaced(value: unknown, room: { w: number; h: number }): PlacedItem | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    const def = getFurnitureDef(str(raw['furnitureId'], 64));
    if (!def) return null;

    const x = coord(def, raw['x']);
    const y = coord(def, raw['y']);
    if (x < 0 || y < 0 || x >= room.w || y >= room.h) return null;

    const turned = headingPose(def, raw['heading']);
    const rot = int(raw['rot'], 0);
    // Per-instance state (doc 31 §2.1, D4). Clamped, never trusted: an
    // unparseable genotype, a stage outside the union or a day key that is
    // not a date are all dropped by `sanitizeFlowerState`, and state on
    // anything that is not a flower is dropped entirely. A visitor SEES the
    // owner's stages (doc 31 §2.1's "visitors see stages") because the state
    // rides the snapshot — they simply cannot write one back (MP-1).
    // `plantedAt` and `boostMs` (#4607) ride through to the visitor, so a
    // guest sees the stage the owner's bed has grown to; a `plantedAt` from
    // the future is pulled back to a few minutes past this device's now.
    const state = sanitizeFlowerState(raw['state'], def.id, Date.now());
    const perched = def.perch === true && raw['layer'] === 'surface' && layerAllowed(def, 'surface');
    return {
        instanceId: str(raw['instanceId'], 64) || `${def.id}-0`,
        furnitureId: def.id,
        x,
        y,
        rot: turned ? turned.rot : (rot >= 0 && rot < def.rotations ? rot : 0) as 0 | 1 | 2 | 3,
        ...(turned ? { heading: turned.heading } : {}),
        // The LAYER is the registry's, never the sender's: layer decides
        // depth and walkability, so letting a peer claim `layer: 'rug'` for
        // a bookshelf would let them draw a floor you can walk through. The
        // one choice a sender has is the one the rules give: a `perch` row
        // on a host's top (#4859). A perched piece blocks nothing of its
        // own, so a false claim buys a small ornament a walker passes
        // through, never a wall or a floor.
        ...(perched ? { layer: 'surface' as const, rules: perchedRules(raw['rules']) } : { layer: def.layer }),
        ...(state ? { state } : {}),
    };
}

/**
 * The `rules` stamp a perched row is read with (#4876).
 *
 * The stamp rides the wire since #4876 (`HomePlacementSchema.rules`), so a
 * sent one is the row's own: a whole number from `PERCH_RULES` (the rules
 * perching came in under) up to the contract's ceiling, kept as sent, which
 * is what lets a later build's stamp reach a later build's editor. Anything
 * else gets `PERCH_RULES`. That fallback is for the rows api-time stored
 * before #4876, when its schema stripped the field: a visited home or a
 * friend plot saved then still says `layer: 'surface'` and nothing more.
 *
 * A row that is not perched carries no stamp, whatever was sent: on the
 * floor it is today's rules, which is what an absent stamp says.
 */
function perchedRules(value: unknown): number {
    return typeof value === 'number' && Number.isInteger(value) && value >= PERCH_RULES && value <= HOME_LAYOUT_RULES_MAX
        ? value
        : PERCH_RULES;
}

/** A stored coordinate on the placement quantum, or -1 (outside every room) for junk. */
function coord(def: FurnitureDef, value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? placementCoord(def, value) : -1;
}

function sanitizeRoom(value: unknown, index: number): RoomLayout | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    const w = int(raw['w'], 0);
    const h = int(raw['h'], 0);
    if (w <= 0 || h <= 0 || w > MAX_ROOM_SIDE || h > MAX_ROOM_SIDE) return null;

    const id = str(raw['id'], 16) || (index === 0 ? 'main' : 'ext');
    const placedRaw = Array.isArray(raw['placed']) ? raw['placed'] : [];
    const placed: PlacedItem[] = [];
    for (const entry of placedRaw.slice(0, MAX_PLACED_PER_ROOM)) {
        const item = sanitizePlaced(entry, { w, h });
        if (item) placed.push(item);
    }

    return {
        id,
        w,
        h,
        wallpaper: sanitizeSwatch(raw['wallpaper']),
        floor: sanitizeSwatch(raw['floor']),
        placed,
    };
}

/**
 * A live host's plots, through the server's own schema (bounds on slots,
 * pieces and cells) and then with every free-text field cut to a label's
 * length — the schema bounds the shape, not how long a team name may be.
 * Pieces stay plot-local here; `friendLotRoom` clamps them to the lot and to
 * this build's registry when one is drawn, as it does for a server read.
 */
function sanitizePlots(value: unknown): SnapshotPlots | undefined {
    if (typeof value !== 'object' || value === null) return undefined;
    const raw = value as Record<string, unknown>;
    const host = int(raw['host'], 0);
    if (!Number.isSafeInteger(host) || host <= 0) return undefined;
    const rows = Array.isArray(raw['plots']) ? raw['plots'].slice(0, FRIEND_PLOT_CONFIG.maxPlotsPerHome) : [];
    const plots: FriendPlot[] = [];
    for (const row of rows) {
        const parsed = FriendPlotSchema.safeParse(row);
        if (!parsed.success || plots.some(plot => plot.slot === parsed.data.slot)) continue;
        const { owner } = parsed.data;
        plots.push({
            ...parsed.data,
            owner: owner && {
                ...owner,
                teamName: owner.teamName.slice(0, MAX_NAME_LENGTH),
                alias: owner.alias.slice(0, MAX_NAME_LENGTH),
                aliasAvatar: owner.aliasAvatar.slice(0, MAX_NAME_LENGTH),
                leaderSpecies: owner.leaderSpecies?.slice(0, MAX_NAME_LENGTH) ?? null,
            },
            updatedAt: parsed.data.updatedAt.slice(0, 32),
        });
    }
    if (plots.length === 0) return undefined;
    return { host, plots: plots.sort((a, b) => a.slot - b.slot) };
}

/**
 * A resident's look, read as a peer's presence look is: known catalog ids
 * only, deduplicated, one a slot. Anything that is not a short list of
 * strings is bare, never an error — a snapshot from before the field has
 * none, and loads exactly as it did.
 */
function sanitizeResidentAccessories(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const ids = value.slice(0, MAX_RESIDENT_ACCESSORIES).filter((id): id is string => typeof id === 'string');
    return selectAccessories(ids).map(def => def.id);
}

/**
 * A resident's nudges, read by the contract's own parser
 * (`parseAccessoryFitTokens`): at most one token a slot is read, anything
 * that is not a token is dropped, values are clamped and snapped. Anything
 * that is not a list is no nudge, never an error. `homeResidentSnap` then
 * keeps only the nudges of slots the resident wears.
 */
function sanitizeResidentFit(value: unknown): AccessoryFit {
    if (!Array.isArray(value)) return {};
    return parseAccessoryFitTokens(value.slice(0, MAX_RESIDENT_FIT_TOKENS));
}

function sanitizeResident(value: unknown): HomeResidentSnap | null {
    if (typeof value === 'string') {
        return value ? { species: value.slice(0, MAX_NAME_LENGTH), shiny: false } : null;
    }
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    const species = str(raw['species'], MAX_NAME_LENGTH);
    if (!species) return null;
    return homeResidentSnap(
        { species, shiny: raw['shiny'] === true },
        sanitizeResidentAccessories(raw['accessories']),
        sanitizeResidentFit(raw['fit']),
    );
}

/**
 * Turn anything at all into a snapshot we are willing to draw, or `null`.
 *
 * Never throws: this runs on a WebRTC message handler and on a `fetch`
 * response body, and neither of those is a place where an exception has
 * anywhere useful to go.
 */
export function sanitizeHomeSnapshot(input: unknown): HomeSnapshot | null {
    if (typeof input !== 'object' || input === null) return null;
    const raw = input as Record<string, unknown>;

    const roomsRaw = Array.isArray(raw['rooms']) ? raw['rooms'] : [];
    const rooms: RoomLayout[] = [];
    for (const [index, entry] of roomsRaw.slice(0, MAX_SNAPSHOT_ROOMS).entries()) {
        const room = sanitizeRoom(entry, index);
        if (room) rooms.push(room);
    }
    // A home with no drawable room is not a home. Refusing here is what
    // makes "nobody is home" a narrated state rather than an empty void.
    if (rooms.length === 0) return null;

    const residentsRaw = Array.isArray(raw['residents']) ? raw['residents'] : [];
    const residents: HomeResidentSnap[] = [];
    for (const entry of residentsRaw.slice(0, MAX_SNAPSHOT_RESIDENTS)) {
        const resident = sanitizeResident(entry);
        if (resident) residents.push(resident);
    }

    const tier = int(raw['tier'], 0);
    const plots = sanitizePlots(raw['plots']);
    // A pack home that is not one is left out, and the visitor sees the old rooms.
    const pack = HomePackSchema.safeParse(raw['pack']);
    const yard = HomeYardSchema.safeParse(raw['yard']);
    return {
        tier: clampHomeTier(tier),
        // Clamped to THIS build's registries (doc 33 §3, W5a): a peer naming
        // a camp or a structure we do not ship gets the defaults, because
        // both ids are only ever used to pick a row out of a table — never to
        // build a path, a URL or a texture key. A home zone (a base picked
        // before only camps were offered) is the camp nearest it.
        terrain: sanitizeBaseTerrain(raw['terrain']),
        house: sanitizeHouseId(raw['house']),
        rooms,
        residents,
        teamName: str(raw['teamName'], MAX_NAME_LENGTH, DEFAULT_TEAM_NAME),
        leaderSpecies: str(raw['leaderSpecies'], MAX_NAME_LENGTH, 'Unknown'),
        badge: str(raw['badge'], 4, RANK_TIERS[0].badge.glyph),
        // Not clamped to a default tier: 0 means "this card never said", and
        // `rankBadgeView` reads the tier back out of the glyph instead of
        // announcing a rank the team may not hold.
        rankTier: Math.max(0, Math.min(RANK_TIERS.length, int(raw['rankTier'], 0))),
        visibility: normalizeVisibility(raw['visibility']),
        updatedAt: str(raw['updatedAt'], 32),
        ...(plots ? { plots } : {}),
        ...(pack.success ? { pack: pack.data } : {}),
        ...(yard.success ? { yard: yard.data } : {}),
    };
}

// ─── size bounding ───

export function homeSnapshotBytes(snapshot: HomeSnapshot): number {
    // The wire is UTF-8; a team name in Japanese is three bytes a character,
    // so measuring JSON.stringify().length would under-count exactly the
    // payloads most likely to be near the cap.
    return new TextEncoder().encode(JSON.stringify(snapshot)).length;
}

/**
 * Trim a snapshot until it fits the party-layer budget (doc 22 §6.1: a home
 * "≤ 12 KB … no compression needed").
 *
 * A full home is comfortably under the cap, so this is a backstop rather
 * than a routine step — but it is the backstop that lets the send path be a
 * plain JSON action with no chunking protocol of its own. Furniture goes
 * first and the yard goes before the house, because a visitor came to see
 * the ROOM; the rooms themselves are never dropped, so the worst case is a
 * bare house rather than a failed visit.
 *
 * The home of the furniture packs and its yard have a budget of their own
 * (`HOME_LIMITS.packBytes` and `yardBytes`, held by their sender and by the
 * schema), and take nothing from the old rooms'. Trystero sends a message of any size in
 * frames of 16 KB, so a client from before it reads this and drops the key.
 */
export function boundHomeSnapshot({ pack, yard, ...rest }: HomeSnapshot): HomeSnapshot {
    return { ...boundRooms(rest), ...(pack && { pack }), ...(yard && { yard }) };
}

function boundRooms(snapshot: HomeSnapshot): HomeSnapshot {
    const cap = BALANCE.homeSnapshotMaxBytes;
    if (homeSnapshotBytes(snapshot) <= cap) return snapshot;

    let out: HomeSnapshot = { ...snapshot, residents: [] };
    if (homeSnapshotBytes(out) <= cap) return out;

    // A friend's pieces next, last slot first (doc 22 §6.4): the visitor
    // came for the house, and a deed holder edits from api-time's copy, so
    // a short lot here only shortens what the other guests see.
    if (out.plots) {
        const plots = out.plots.plots.map(plot => ({ ...plot, placed: [...plot.placed] }));
        out = { ...out, plots: { ...out.plots, plots } };
        for (const plot of [...plots].reverse()) {
            while (plot.placed.length > 0 && homeSnapshotBytes(out) > cap) plot.placed.pop();
            if (homeSnapshotBytes(out) <= cap) return out;
        }
    }

    // Drop furniture a piece at a time, yard first, then the last room in.
    const order = [...out.rooms]
        .map((room, index) => ({ room, index }))
        .sort((a, b) => {
            const aYard = a.room.id === EXTERIOR_ID ? 1 : 0;
            const bYard = b.room.id === EXTERIOR_ID ? 1 : 0;
            if (aYard !== bYard) return bYard - aYard;
            return b.index - a.index;
        });

    for (const { index } of order) {
        while (out.rooms[index].placed.length > 0 && homeSnapshotBytes(out) > cap) {
            const rooms = out.rooms.map((room, i) =>
                i === index ? { ...room, placed: room.placed.slice(0, -1) } : room,
            );
            out = { ...out, rooms };
        }
        if (homeSnapshotBytes(out) <= cap) break;
    }
    return out;
}
