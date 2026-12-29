import { BALANCE } from '../../../shared/config/balance.config';
import type { PresenceLocation } from '../../../shared/config/scene-registry';
import { STATUS_META } from '../../dungeon/lib/turn-system/status-engine';
import type { StatusType } from '../../../shared/types/status';
import { bodyFaceSpecies, megaFormeByName } from '../../../shared/lib/pokemon-data';
import { portraitLooksOf, type PortraitLooks } from '../../../shared/lib/portraits/species-portrait';

/**
 * The co-op party status screen's model: who is in the party, how healthy
 * they are and how good the link to them is — as plain data, so the whole
 * lifecycle (measuring → connected → stale → disconnected → dropped) is
 * testable on a fixed clock without a transport or a DOM.
 *
 * Connection quality is a ROUND TRIP measured by this client: an `rttProbe`
 * sent to one peer and its echoed id timed on our own clock. Nothing here
 * divides it by two or claims a one-way latency — the two clocks involved
 * are never compared.
 */

export type PeerConnectionState =
    /** A probe answered within `partyPingStaleMs`; `rttMs` is that answer. */
    | 'connected'
    /** As `connected`, but that answer took `partyPingPoorMs` or longer. */
    | 'poor'
    /** Connected, first probe still in flight. */
    | 'measuring'
    /** Connected for a whole stale window and never answered a probe (an
     *  older build), or signaling itself is down. No number to show. */
    | 'unavailable'
    /** Connected, but the last answer is older than `partyPingStaleMs`.
     *  `rttMs` is that OLD answer and must be labelled as such. */
    | 'stale'
    /** The transport reported the peer gone. */
    | 'disconnected';

export interface PeerConnectionView {
    state: PeerConnectionState;
    /** Last measured round trip. `null` = never measured, which is NOT 0 ms. */
    rttMs: number | null;
}

/** What the service remembers per peer between probes. */
export interface PeerConnectionMetric {
    connected: boolean;
    /** When this connection (re)opened — the "never answered" clock. */
    connectedAt: number;
    measuredAt: number | null;
    rttMs: number | null;
}

/**
 * Derive the state a player sees from the raw metric at `now`. Pure: the
 * service calls it with `Date.now()` on its probe tick, a spec with a
 * fixed number.
 */
export function deriveConnection(
    metric: PeerConnectionMetric | undefined,
    now: number,
    signalingUnavailable = false,
): PeerConnectionView {
    if (signalingUnavailable) return { state: 'unavailable', rttMs: null };
    if (!metric?.connected) return { state: 'disconnected', rttMs: metric?.rttMs ?? null };
    if (metric.measuredAt === null || metric.rttMs === null) {
        return {
            state:
                now - metric.connectedAt >= BALANCE.partyPingStaleMs ? 'unavailable' : 'measuring',
            rttMs: null,
        };
    }
    if (now - metric.measuredAt >= BALANCE.partyPingStaleMs) {
        return { state: 'stale', rttMs: metric.rttMs };
    }
    return {
        state: metric.rttMs >= BALANCE.partyPingPoorMs ? 'poor' : 'connected',
        rttMs: metric.rttMs,
    };
}

/** The presence fields the screen reads — a structural slice of `PeerPresence`. */
export interface PartyStatusPresence {
    peerId: string;
    name: string;
    species: string;
    /** 1 for a shiny leader (`PeerPresence.shiny`): the row's portrait is its recolor. */
    shiny?: number;
    /** The leader's look, a Spinda's spot seed and its gender (`PeerPresence.lk`, `sp`, `gd`), for the portrait. */
    lk?: number;
    sp?: number;
    gd?: number;
    badge: string;
    rankTier?: number;
    location?: PresenceLocation;
    /** Party-only detail for the location line (doc 69 §8.1). */
    dungeonId?: string;
    placeKey?: string;
    floor: number;
    hp: number;
    maxHp: number;
    level?: number;
    st?: string;
    inCutscene?: number;
    vf?: number;
    /** The forme a move put their leader in on a floor (`PeerPresence.fm`). */
    fm?: string;
    lastSeen: number;
}

/**
 * The forme a member's body is in by their presence: `fm` (Relic Song's
 * 'Meloetta-Pirouette') while they are in a dungeon, else none. Presence
 * keeps the last `fm` after a run, so off a floor it reads as their base
 * forme, as their town ghost does (`peerSpriteVariant(peer, 'town')`). A
 * missing `location` is a dungeon (`PresenceLocation`'s rule for older
 * builds). The faces hand it to `bodyFaceSpecies`.
 */
export function presenceBattleForme(presence: {
    readonly fm?: string;
    readonly location?: PresenceLocation;
}): string | undefined {
    return (presence.location ?? 'dungeon') === 'dungeon' && presence.fm ? presence.fm : undefined;
}

/**
 * The Mega or Primal suffix a member's leader is in by their presence:
 * `mega` while they are in a dungeon, else undefined, by
 * `presenceBattleForme`'s rule.
 */
export function presenceMegaForme(presence: {
    readonly mega?: string;
    readonly location?: PresenceLocation;
}): string | undefined {
    return (presence.location ?? 'dungeon') === 'dungeon' && presence.mega ? presence.mega : undefined;
}

/**
 * The name of the Mega a member's leader is by their presence ("Mega
 * Charizard X"): `mega` while they are in a dungeon, else undefined, by
 * `presenceBattleForme`'s rule (presence keeps the last `mega` after a run).
 * A suffix this build does not know for their species reads as no Mega,
 * as the ghost's art and the mirror read it.
 */
export function presenceMegaName(presence: {
    readonly species: string;
    readonly mega?: string;
    readonly location?: PresenceLocation;
}): string | undefined {
    const forme = presenceMegaForme(presence);
    return forme && megaFormeByName(presence.species, forme)?.displayName;
}

/** A peer the transport reported gone, kept briefly so the row can say so. */
export interface DepartedPeer<P extends PartyStatusPresence = PartyStatusPresence> {
    presence: P;
    leftAt: number;
}

/**
 * - `live`: presence arrived within `partyPresenceStaleMs` (or it is us).
 * - `stale`: the numbers are the last ones we heard — say so.
 * - `unknown`: the peer never sent a max HP (an older build in town).
 */
export type HpFreshness = 'live' | 'stale' | 'unknown';

export interface PartyStatusRow {
    peerId: string;
    isSelf: boolean;
    name: string;
    species: string;
    /**
     * The species the row's face is drawn as: the forme their body is in
     * on a floor (`presenceBattleForme`, Relic Song's Pirouette), else
     * `species`.
     */
    face: string;
    /** The leader wears its shiny coat, so the row's portrait is the shiny one. */
    shiny: boolean;
    /** The leader's look and spots, as its presence carries them; the arrived form does not travel. */
    looks?: PortraitLooks;
    badge: string;
    rankTier: number;
    level: number | null;
    /** Absent on an older peer's presence — the row falls back to the floor label. */
    location: PresenceLocation | undefined;
    /** '' or absent on an older peer: `locationLabelFor` falls back to the floor. */
    dungeonId?: string;
    placeKey?: string;
    floor: number;
    inCutscene: boolean;
    registered: boolean;
    hp: number;
    maxHp: number;
    hpFreshness: HpFreshness;
    /** Known status conditions only — an unknown id from a newer build is dropped. */
    statuses: StatusType[];
    /** `null` for our own row: there is no link to ourselves to measure. */
    connection: PeerConnectionView | null;
    /**
     * This member's game referees the floor we are on (doc 51 §5). Never
     * true in town — the town is a full mesh with no host — nor on a
     * departed row, which can no longer referee anything.
     */
    isHost: boolean;
}

export interface PartyStatusInput<P extends PartyStatusPresence = PartyStatusPresence> {
    self: P;
    peers: readonly P[];
    departed: readonly DepartedPeer<P>[];
    connectionFor: (peerId: string) => PeerConnectionView;
    now: number;
    /** `FloorSyncService.hostId`: the floor host, or null off a floor. */
    floorHostId?: string | null;
}

/** Parse the comma-joined `st` wire field, keeping only statuses we know. */
export function parsePresenceStatuses(raw: unknown): StatusType[] {
    if (typeof raw !== 'string' || raw === '') return [];
    const seen = new Set<StatusType>();
    for (const part of raw.split(',')) {
        const id = part.trim();
        if (Object.prototype.hasOwnProperty.call(STATUS_META, id)) seen.add(id as StatusType);
    }
    return [...seen];
}

/** Code-unit order: the same on every machine, whatever its locale. */
function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function finite(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function toRow(
    presence: PartyStatusPresence,
    isSelf: boolean,
    connection: PeerConnectionView | null,
    now: number,
    isHost = false,
): PartyStatusRow {
    const maxHp = Math.max(0, Math.round(finite(presence.maxHp)));
    const hp = Math.min(maxHp, Math.max(0, Math.round(finite(presence.hp))));
    const presenceStale =
        !isSelf &&
        (connection?.state === 'disconnected' ||
            now - presence.lastSeen >= BALANCE.partyPresenceStaleMs);
    const level = finite(presence.level);
    const looks = portraitLooksOf({ species: presence.species, lk: presence.lk, sp: presence.sp, gd: presence.gd });
    return {
        peerId: presence.peerId,
        isSelf,
        name: presence.name,
        species: presence.species,
        face: bodyFaceSpecies(presence.species, presenceBattleForme(presence), presenceMegaForme(presence)),
        shiny: presence.shiny === 1,
        ...(looks ? { looks } : {}),
        badge: presence.badge,
        rankTier: finite(presence.rankTier),
        level: level > 0 ? level : null,
        location: presence.location,
        ...(presence.dungeonId ? { dungeonId: presence.dungeonId } : {}),
        ...(presence.placeKey ? { placeKey: presence.placeKey } : {}),
        floor: finite(presence.floor),
        inCutscene: presence.inCutscene === 1,
        registered: presence.vf === 1,
        hp,
        maxHp,
        hpFreshness: maxHp <= 0 ? 'unknown' : presenceStale ? 'stale' : 'live',
        statuses: parsePresenceStatuses(presence.st),
        connection,
        isHost,
    };
}

/**
 * Rows in a stable order: us first, then connected peers by name, then the
 * recently departed (newest departure first). A departed peer that is back
 * in `peers` (same id) is shown once, as present; one gone longer than
 * `partyDepartedVisibleMs` is dropped.
 */
export function buildPartyStatusRows<P extends PartyStatusPresence>(
    input: PartyStatusInput<P>,
): PartyStatusRow[] {
    const { self, peers, departed, connectionFor, now } = input;
    const hostId = input.floorHostId ?? null;
    const present = new Set(peers.map(peer => peer.peerId));
    const byName = (a: PartyStatusRow, b: PartyStatusRow) =>
        compareText(a.name, b.name) || compareText(a.peerId, b.peerId);
    const live = peers
        .filter(peer => peer.peerId !== self.peerId)
        .map(peer => toRow(peer, false, connectionFor(peer.peerId), now, peer.peerId === hostId))
        .sort(byName);
    const gone = departed
        .filter(
            entry =>
                !present.has(entry.presence.peerId) &&
                entry.presence.peerId !== self.peerId &&
                now - entry.leftAt < BALANCE.partyDepartedVisibleMs,
        )
        .sort((a, b) => b.leftAt - a.leftAt || compareText(a.presence.peerId, b.presence.peerId))
        .map(entry => toRow(entry.presence, false, connectionFor(entry.presence.peerId), now));
    return [toRow(self, true, null, now, self.peerId === hostId), ...live, ...gone];
}
