import { boundIceGathering } from '../lib/bounded-ice-gathering';
import { probeRoundTrip, restartIceNow, upkeepPeerLinks } from '../lib/peer-link-upkeep';
import {
    MeshGapTracker,
    findMeshGaps,
    relayCount,
    relayMask,
    type MeshGap,
    type MeshGapStep,
    type MeshLinksPayload,
    type MeshMember,
    type MeshReport,
} from '../lib/party-mesh';
import { VOTE_ACTIONS } from '../lib/party-vote';
import type { PartyVoteMessage } from '../lib/party-vote';
import {
    isPresenceSlug,
    parseDiagTag,
    parseMeshLinks,
    parsePartyVoteMessage,
    parseScenePackOffer,
    parseStoryShareHave,
    parseStorySharePhase,
} from '../lib/parse';
import { STORY_SHARE_ACTIONS } from '../lib/story-share';
import type { StoryShareHave, StorySharePack, StorySharePackWire, StorySharePhase } from '../lib/story-share';
import { ROOM_SYNC_ACTION, packRoomSync, parseRoomSync } from '../lib/room-sync';
import type { RoomSyncMessage, RoomSyncWire } from '../lib/room-sync';
import { RHYTHM_ACTIONS } from '../lib/rhythm-protocol';
import type { RhythmMessage } from '../lib/rhythm-protocol';
import { decodeRhythmFromWorld, encodeRhythmForWorld } from '../lib/rhythm-world-codec';
import { TRADE_ACTIONS } from '../lib/trade-protocol';
import type { TradeMessage } from '../lib/trade-protocol';
import { connectTimeMs, joinFailureCategory } from '../lib/connection-diagnostics';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';
import { PlayerAliasService } from '../../../core/services/alias/player-alias.service';
import { ONLINE_PLAY_GATE } from '../../../core/services/online/online-play-gate';
import { clockSettled } from './nostr-clock';
import { normalizeAccessoryLook } from '../../../shared/config/accessories.config';
import { DestroyRef, Injectable, InjectionToken, computed, effect, inject, isDevMode, signal, untracked, type Provider } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { environment } from '../../../../environments/environment';
import { distinctUntilChanged, map } from 'rxjs';
import { CAFE_ROOM, WORLD_PRESENCE_KEYS, WORLD_GUILD_MARK_KEY, type TownGuildMark } from '@singularity/pmd-contracts';
import type {
    Mission,
    TurnCredentials,
    WorldCafeClientFrame,
    WorldCafeServerFrame,
    WorldRefuseReason,
    WorldPayload,
    WorldRosterEntry,
    WorldGuildMate,
} from '@singularity/pmd-contracts';
import { getRelaySockets, type TurnServerConfig } from 'trystero';
import { joinRoom, type DataPayload, type JoinRoomConfig, type MessageAction, type Room } from '../lib/room-transport';
import { OlderPageWatch, olderRoomTopic } from '../lib/older-page-watch';
import { PARTY_APP_ID, PartySelfService } from './party-self.service';
import {
    WorldRoom,
    worldRoomKeyFor,
    type WorldCloseReason,
    type WorldLinkFacts,
    type WorldRoomStatus,
} from '../lib/world-room';
import type { WorldSessionState } from '../lib/world-session-state';
import { partyTag } from '../lib/party-tag';
import { BuildVersionService } from '../../../core/services/build-version/build-version.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { WorldTicketService } from './world-ticket.service';
import { WorldConfigService } from './world-config.service';
import { WorldDirectoryService } from './world-directory.service';
import { partyWorld } from '../lib/party-world';
import { forgetWorld, rememberWorld } from '../../../shared/lib/net/remembered-world';
import { MpEventLogService, type JoinUnanswered } from './mp-event-log.service';
import { payloadBytes } from '../../../shared/lib/net/mp-event-log';
import { ReceiveBudgets } from '../../../shared/lib/net/receive-budget';
import { TurnCredentialsService } from './turn-credentials.service';

/**
 * Thrown by the default `JOIN_ROOM` in a browser with no WebRTC: no
 * `RTCPeerConnection` at all, which is what a browser with WebRTC switched off
 * looks like (Firefox's `media.peerconnection.enabled`, some privacy
 * extensions and embedded web views).
 */
export class WebRtcUnavailableError extends Error {
    constructor() {
        super('WebRTC is not available in this browser');
        this.name = 'WebRtcUnavailableError';
    }
}

/** Does this browser have WebRTC (an `RTCPeerConnection` class to build links from)? */
export function hasWebRtc(scope: { RTCPeerConnection?: unknown } = globalThis): boolean {
    return typeof scope.RTCPeerConnection === 'function';
}

/**
 * `joinRoom`, refusing at once where there is no WebRTC. Trystero's
 * `joinRoom` returns without building a connection; it calls
 * `new RTCPeerConnection` later, from a relay's message handler, the first
 * time a peer answers. Without the class that is an uncaught
 * `ReferenceError: RTCPeerConnection is not defined` outside every catch
 * (PMD-ONLINE-AF, 2026-12-06), and a party that never forms. Thrown here,
 * the join's own catch sees it, and the party dialog says multiplayer is
 * unavailable in this browser instead.
 */
export const joinRoomWhereWebRtcIs: typeof joinRoom = (...args) => {
    if (!hasWebRtc()) throw new WebRtcUnavailableError();
    return joinRoom(...args);
};

/**
 * How this service opens a room, as an injectable rather than a direct import.
 *
 * The default is `joinRoom` behind the WebRTC check above
 * (`joinRoomWhereWebRtcIs`). What the token adds is that a test can supply a
 * fake transport by providing it, instead of module-mocking `trystero`.
 *
 * That distinction is worth a token because module mocking is not reliable
 * here. `@angular/build:unit-test` runs vitest with `isolate: false` and
 * bundles specs into shared chunks, so a `vi.fn()` is ONE object for every spec
 * in the same worker — and eleven specs in this repository call
 * `vi.restoreAllMocks()`, which strips its implementation. Which specs share a
 * worker depends on the host's core count, so the result is a test that passes
 * alone and fails about two runs in three inside the suite. That is exactly
 * what `party-session-emote.spec.ts` did on the day it landed.
 *
 * A seam removes the nondeterminism rather than tolerating it: no shared
 * mutable mock, nothing for another spec to clobber, and the fake is scoped to
 * the injector that asked for it.
 */
export const JOIN_ROOM = new InjectionToken<typeof joinRoom>('trystero joinRoom', {
    providedIn: 'root',
    factory: () => joinRoomWhereWebRtcIs,
});

/**
 * Trystero's live relay sockets (url to WebSocket), read only by
 * `connectionDiagnostics`. It is a token for the same reason `JOIN_ROOM` is:
 * a spec supplies a fake instead of module-mocking `trystero`.
 */
export const RELAY_SOCKETS = new InjectionToken<() => Record<string, { readyState: number }>>(
    'trystero getRelaySockets',
    { providedIn: 'root', factory: () => () => getRelaySockets() },
);

/**
 * How this service opens a Zosma world room (doc 50 §7), shaped like
 * `JOIN_ROOM`: given `'auto'` or a world id, a connecting `WorldRoom`. A spec
 * provides a factory that hands `WorldRoom` a fake socket and plays the relay.
 *
 * The app provides the real one (`provideWorldRoom()` in `app.config.ts`).
 * Without it there is no world to open, and asking for one throws.
 */
export const WORLD_ROOM = new InjectionToken<(world: string) => WorldRoom>('zosma world room', {
    providedIn: 'root',
    factory: () => () => {
        throw new Error('WORLD_ROOM: no world room is provided');
    },
});

/**
 * Zosma world rooms over the relay. Provided once, in `app.config.ts`. The
 * room it returns throws when no world is configured
 * (`WorldConfigService.url()` is empty).
 */
export function provideWorldRoom(): Provider {
    return {
        provide: WORLD_ROOM,
        useFactory: () => {
            const config = inject(WorldConfigService);
            const tickets = inject(WorldTicketService);
            const build = inject(BuildVersionService);
            return (world: string) => {
                const url = config.url();
                if (!url) throw new Error('WORLD_ROOM: no world is configured');
                return new WorldRoom({ url, getTicket: () => tickets.ticket(), build: build.version(), world });
            };
        },
    };
}

/** Where the world side stands; its own file so `world-availability.ts` reads it without importing this one. */
export type { WorldSessionState } from '../lib/world-session-state';

/**
 * Where the last `moveWorld` stands (doc 50 §4, "Moving between worlds"):
 * `moving` while the new world's room is connecting beside the one held,
 * `full` when that world refused us as full, `failed` for any other refusal
 * or a room lost before its `welcome`. Either way the world we were in is
 * kept as it was. A move that lands clears it, as does the next move, join
 * or leave. `to` is the world asked for (`'auto'` or an id).
 */
export interface WorldMove {
    to: string;
    state: 'moving' | 'full' | 'failed';
}

/**
 * One change of `worldState` (owner 2026-12-02): what it became and when
 * (epoch ms). The last `BALANCE.worldAvailability.transitionCap` of them go
 * into the player's issue report, so "unavailable for a while" has a story.
 */
export interface WorldStateTransition {
    at: number;
    state: WorldSessionState['state'];
    /** The refusal's or the loss's reason, `restarting` for a relay restart; null for the states that have none. */
    reason: string | null;
}

/** Which room a chat line or an emote arrived by (doc 50 §7a.4). */
export type ArrivedVia = 'world' | 'party';

/**
 * One line of the world room's recent chat (`onWorldRecentChat`): the payload
 * still unparsed, who said it (their world peer id) and the pseudonym the
 * relay knew them by, for a sender who has left since.
 */
export interface WorldRecentChatLine {
    payload: unknown;
    fromPeerId: string;
    alias: string;
}

/** How a join the player started is looked after (`PartySessionService.joinParty`). */
export interface JoinPartyOptions {
    /**
     * Open the join again by itself, once, if it gets stuck in a way that
     * can be transient (`retryStuckJoin`). The party dialog asks for it; the
     * rejoin window does not, since it holds its own room and has Try again.
     */
    retryOnce?: boolean;
}

const WORLD_REFUSALS: readonly WorldCloseReason[] = ['auth', 'full', 'closed', 'version', 'banned'];
const isRefusal = (reason: WorldCloseReason): reason is WorldRefuseReason =>
    WORLD_REFUSALS.includes(reason);
import { PARTY_SIGNALING_RELAYS } from '../config/signaling.config';
import {
    UNKNOWN_LINK,
    pingSpread,
    relaySocketState,
    summarizeLinkStats,
    type PartyConnectionDiagnostics,
    type PeerDiagnostics,
} from '../lib/connection-diagnostics';
import { SaveService } from '../../../core/services/save/save.service';
import { townLookIdOf } from '../../../core/services/save/town-look';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import type { KitchenMessage } from '../../restaurant/services/kitchen-transport';
import { parseKitchenMessage } from '../../restaurant/services/kitchen-transport';
import { KITCHEN_ACTIONS } from '../../restaurant/lib/kitchen/kitchen-protocol';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { townFormeOf } from '../../../shared/lib/pokemon-data/held-formes';
import { megaFormeFor, presenceGenderOf } from '../../../shared/lib/sprites/sprite-variant';
import { spotSeedOf } from '../../../shared/lib/sprites/spot-seed';
import { dir8ToHeading, headingToDir8, isDirection8, quantizeHeading } from '../../../shared/lib/grid/heading';
import { createRosterStats } from '../../dungeon/lib/turn-system/entity-stats-factory';
import {
    deriveConnection,
    type DepartedPeer,
    type PeerConnectionMetric,
    type PeerConnectionState,
    type PeerConnectionView,
} from '../lib/party-status';
import { BALANCE } from '../../../shared/config/balance.config';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { generateShareCode, normalizeShareCode } from '../../../shared/lib/net/share-code';
import { forgetParty, notePartyPeerId, recallParty, rememberParty, touchParty } from '../../../shared/lib/net/remembered-party';
import { decodeSparLobby, encodeSparLobby, parseSparAck } from './spar-lobby-link';
import type { SparAck, SparLinkStamp, SparLobbyMessage } from './spar-lobby-link';
import type {
    FloorEvent,
    FloorPlaceField,
    FloorHistoryRequest,
    FloorHistoryPage,
    IntentEnvelope,
    MissionPlanRequest,
    MissionPlanResponse,
    PartyInvitePayload,
    PartyInviteReply,
    PartyInviteReplyPayload,
    PartyWhereabouts,
    GardenWaterPayload,
    RunStartPayload,
    ExclusiveSetPayload,
} from '../lib/protocol';
import type { LateNumberMessage } from '../lib/protocol';
import { EXCLUSIVE_SET_ACTION, GARDEN_WATER_ACTION, LATE_NUMBER_ACTION, PIT_ORDER_VERSION, PLOT_DIRTY_ACTION } from '../lib/protocol';
import { PartyExclusiveSets, exclusiveSetKey, type PlayerExclusiveSet } from '../lib/party-exclusive-set';
import type { ExclusiveBagEntry } from '../../../shared/lib/items/exclusive-bag-set';
import type { FloorBoostOffer } from '../../../shared/lib/items/exclusive-floor-boosts';
import {
    parseFloorEvent,
    parseFloorPlace,
    parseFloorHistoryRequest,
    parseFloorHistoryPage,
    parseHubEmote,
    parseFloorSnapshot,
    parseIntentEnvelope,
    parseMissionPlanRequest,
    parseMissionPlanResponse,
    parsePartyInvite,
    parsePartyInviteReply,
    parseGardenWater,
    parseExclusiveSetMessage,
    parsePresence,
    parseWorldGuildMark,
    parseRunStart,
    parseRhythmMessage,
    parsePartyEscape,
    parseLateNumber,
    parseStairsVote,
    parseTradeMessage,
    parseTableBye,
    parseTableEvent,
    parseTableHello,
    parseTableIntentEnvelope,
    parseTableSnapReq,
    parseTableSnapshot,
    parseWhereabouts,
} from '../lib/parse';
import type { FloorSimState } from '../lib/floor-state';
import type {
    TableEvent,
    TableIntentEnvelope,
    TableSnapshot,
} from '../lib/seq-table';
import type { SparBetMessage } from '../lib/spar-betting';
import { parseSparBetMessage } from '../lib/spar-betting';
import type { ChatPayload } from '../lib/chat/chat-protocol';
import { worldCarriesChatKind } from '../lib/chat/chat-protocol';
import type { DungeonMissionOffer } from '../../../shared/lib/mission-ledger/run-missions';
import { everyMemberCleared } from '../../dungeon/lib/progression/first-clear-cap';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { MISSION_PLAN_ANSWERS } from './mission-plan-answer';
import { leaveLegacyCutscene, localCutsceneForLegacyPeer } from '../lib/cutscene-barrier';
import type { SharedCutsceneSignal, SharedCutsceneState } from '../lib/cutscene-barrier';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import { channelSend, classifySendFailure, settledPartySend, type PartyChannel } from './party-channel';
import { PresencePacer, peersWithRoom } from '../lib/presence-pacer';
import { HelperBadgeService } from './helper-badge.service';
import { mplog, sid } from '../lib/mp-debug';
import { sendBacklogBytes } from '../lib/observed-peer-connection';

/**
 * What a starter's mission-plan request gathered (`collectMissionOffers`):
 * every member's accepted missions, and whether every member asked has
 * cleared the dungeon — the starter's own record is not in it.
 */
export interface MissionOfferCollection {
    offers: DungeonMissionOffer[];
    /** False when any member has not cleared it, did not answer, or answered without `cleared`. */
    membersCleared: boolean;
    /** Each other member's word on the run's floor boosts (doc 88 §8, EX-6d); one that said nothing is not here. */
    floorOffers?: FloorBoostOffer[];
}

/**
 * Where a peer's x/y live: 'dungeon' positions are grid tiles on `floor`,
 * every other location is scene pixels on that map. Missing (older payloads)
 * reads as 'dungeon' to keep floor-ghost behavior.
 *
 * The union itself now comes from the SCENE REGISTRY (doc 32 §6): adding an
 * outdoor map used to mean editing this union, the chat widget's
 * `WORLD_SCENES` and the party sidebar's label switch separately, and missing
 * one of them was silent. Re-exported here because every presence field and
 * filter below is typed on it.
 */
import type { PresenceLocation } from '../../../shared/config/scene-registry';
export type { PresenceLocation };

export interface PeerPresence {
    /** Party-choice protocol version; absent on builds without the vote channel. */
    partyVoteVersion?: number;
    /** Validated catalogue ids, comma-joined; absent on older peers = bare. */
    accessories?: string;
    peerId: string;
    name: string;
    /**
     * The body to draw: the leader's species in a dungeon, and in town the
     * peer's Town look (picked at Chansey, the leader unless set). Cosmetic
     * on the town side; `level`, `vf` and HP always describe the leader.
     */
    species: string;
    /**
     * Rank badge glyph. Kept beside `rankTier` because it is all a peer on a
     * pre-2026-09-21 build sends — `rankBadgeView()` reads their tier back
     * out of it, so an older teammate still gets a named badge.
     */
    badge: string;
    /** Rank tier 1..10; absent on older peers (see `badge`). */
    rankTier?: number;
    location?: PresenceLocation;
    /**
     * Which zone map this peer stands on; absent on older peers and outside
     * zones. Party only, except a region map's (`region:<id>`, doc 68 §5),
     * which is that region's Zosma room and so reaches the world too.
     */
    zoneId?: string;
    /**
     * Which dungeon this peer is in (doc 69 §8.1, R1): a registry id, or the
     * Pit's or the raid's run id. '' or absent outside a dungeon, and on
     * older peers, whose location line keeps reading `B{floor}F`.
     * PARTY ONLY: never a `WORLD_PRESENCE_KEYS` entry, so a stranger in the
     * Zosma world never learns where a player is underground.
     */
    dungeonId?: string;
    /**
     * Which named place this peer stands in (doc 69 §8.1): a region map's
     * region id (doc 68 §5), or a town place such as the guild hall. '' or
     * absent elsewhere, where `location` already says which district. Party
     * only, as above, except a region map's, which strangers in that
     * region's room see too (the world projection sends '' anywhere else).
     */
    placeKey?: string;
    /**
     * Which plot this peer is standing on (doc 22 §6.1) — the OWNER's peer
     * id, so a player at home reports their own `selfId` and a visitor
     * reports whose home they walked into. Async and model visits use the
     * `async:<userId>` / `model:<id>` forms so a rendered copy never
     * collides with a live plot.
     *
     * Absent or '' means "not on a plot"; every plot-side filter treats it
     * that way, which is what keeps older peers from ghosting into a house
     * they were never in.
     */
    homeOwner?: string;
    /** Saved room id indoors; empty or absent means the yard. */
    homeRoom?: string;
    floor: number;
    hp: number;
    maxHp: number;
    /** Scene px in town (1/4-px floats since doc 73), whole tiles in a dungeon. */
    x: number;
    y: number;
    /**
     * Px above the ground the receiving scene stands this peer on (doc 73
     * §2.3), never terrain height. Absent = on the ground; nothing sends it yet.
     */
    z?: number;
    /** 8-way facing (Direction8) so ghosts mirror the real rotation. */
    dir?: string;
    /**
     * Heading in degrees clockwise from facing down, 0..360 (doc 73 §2.2). A
     * ghost faces by it when present and by `dir` otherwise (`peerFacing`);
     * absent on builds from before it.
     */
    hd?: number;
    /** 1 while the peer is actively walking — drives the ghost walk anim. */
    mv?: number;
    /** 1 while the peer is watching a scripted cutscene (0 otherwise). */
    inCutscene?: number;
    /** 1 while the peer is standing on the stairs waiting for the party —
     *  they're done with the floor, so mirrors drop off the combat grid. */
    atStairs?: number;
    /** Leader level — remote-peer grid mirrors derive plausible stats from it. */
    level?: number;
    /** Active status conditions, comma-joined StatusType names ('' = none).
     *  Owner-authoritative (doc 10 §2.1 bucket 2): mirrors + ghost glyphs
     *  read it so every screen shows a teammate's burn/sleep/poison. */
    st?: string;
    /** Non-neutral PMD stat stages, 'key:value' comma-joined ('' = none) —
     *  the host resolves enemy hits against the mirror's REAL stages. */
    stg?: string;
    /**
     * Live combat stats (2026-07-27). Owner-authoritative like hp/statuses:
     * the host resolves enemy attacks against our mirror, so the mirror must
     * carry the numbers we ACTUALLY fight with — species base stats at our
     * level miss vitamins, held bands, IQ boosts and mega formes entirely.
     * Absent on older peers: the mirror keeps its level-derived estimate.
     */
    atk?: number;
    def?: number;
    spa?: number;
    spd?: number;
    /**
     * Mega forme suffix while mega-evolved ('' / absent = base forme).
     * Dungeon ghosts only: it keeps the last forme fought in after the run,
     * so town never reads it (`peerSpriteVariant(peer, 'town')` reads `tm`).
     */
    mega?: string;
    /**
     * The forme species a move switched the leader into on this run (Relic
     * Song: 'Meloetta-Pirouette'; '' / absent = its base forme). Dungeon
     * only, like `mega`: the teammate's ghost draws in that forme's art
     * (`peerSpriteVariant(peer, 'dungeon')`) and the host's mirror takes its
     * types (`applyPeerPresenceToMirror`). Party-only, never a world key.
     */
    fm?: string;
    /**
     * Illusion (#6486, part 19): the species the leader appears as to its
     * teammates while its guise lasts ('' / absent = itself). Dungeon only,
     * like `fm`: the teammate's ghost is drawn as that species and the
     * host's mirror is named by it in the log (`applyPeerPresenceToMirror`);
     * its stats, types and identity stay the leader's own. Party-only,
     * never a world key.
     */
    il?: string;
    /**
     * The one ability an ability swap left the leader holding for the rest
     * of this floor (#6486, part 17: Mummy, Trace and the rest;
     * `EntityStats.abilityOverride`; '' / absent = its own). Dungeon only:
     * the host's mirror holds it (`applyPeerPresenceToMirror`), so an enemy
     * hit on the leader meets the ability it really holds. Party-only,
     * never a world key.
     */
    ab?: string;
    /**
     * The type a bag item turned the leader into on this floor (AI Brooch,
     * doc 88 §8 EX-6g; `EntityStats.typeShift`; '' / absent = its own types).
     * Dungeon only: the host's mirror takes it (`applyPeerPresenceToMirror`),
     * so an enemy hit on the leader meets the type it really has. Party-only,
     * never a world key.
     */
    ty?: string;
    /**
     * The leader's held item id in a dungeon ('' = holds nothing; absent on
     * older peers, which keeps whatever the host's mirror already holds).
     * The id only, never a count or a bag slot. Dungeon only: the floor
     * host's mirror holds it (`applyPeerPresenceToMirror`), so Gaggle Specs
     * draw enemy attacks from the first turn rather than after the peer's
     * first strike's `CombatSheet` (doc 06 §3.12). Party-only, never a world
     * key.
     */
    hi?: string;
    /**
     * Town mega: the forme suffix the leader's held stone shows in town
     * ('Mega', 'Mega-X', 'Mega-Y'; '' / absent = base forme). Purely visual
     * (owner, 2026-12-04). IDENTITY, like `shiny`: read off the roster by
     * `loadLocalIdentity` (`megaFormeFor(leader, 'held-stone')`), never
     * patched by a scene, and re-announced when the leader's held item moves.
     */
    tm?: string;
    /**
     * The Primal or Origin forme the leader's held item shows in town
     * ('Primal', 'Origin'; '' / absent = none; doc 109), or the form it is
     * fused in ('Black', 'Dusk-Mane'; doc 113). A key of its own
     * beside `tm`, whose closed set never widens: a game from before this one
     * refuses a whole record with a `tm` it does not know, and drops a key it
     * does not know. IDENTITY and purely visual, as `tm` is. In Zosma it
     * travels once `WORLD_PRESENCE_KEYS` lists it.
     */
    tf?: string;
    /**
     * 1 while the leader is shiny (owner report 2026-09-30). IDENTITY, like
     * `vf`: read off the roster by `loadLocalIdentity`, never patched by a
     * scene. Every ghost — dungeon, town, Zosma — reads the coat through
     * `peerSpriteVariant`, and a change rebuilds the ghost. Absent = normal.
     */
    shiny?: number;
    /**
     * The body's look (altcolor-look.ts): alt n of SpriteCollab's alternate
     * colors for `species`, picked at Chansey; 0 / absent = usual colors.
     * IDENTITY, like `shiny`: read off the roster by `loadLocalIdentity`
     * (the Town look's in town, the leader's in a dungeon), never patched by
     * a scene. Every ghost reads it through `peerSpriteVariant`, on the
     * peer's species and coat, so a look its species has no art for draws
     * the usual colors. A `WORLD_PRESENCE_KEYS` entry too (pmd-contracts):
     * a stranger's look is as public as its coat, so Zosma strangers see it
     * once pmd-world runs that contract (until then the relay drops the key).
     */
    lk?: number;
    /**
     * The leader's Spinda spot seed (doc 94 §7, `spot-seed.ts`): the 32-bit
     * number its own spot pattern is painted from; 0 / absent = not a Spinda
     * (or stock art). IDENTITY, like `shiny`: read off the roster by
     * `loadLocalIdentity` (`spotSeedOf`), never patched by a scene. Every
     * ghost reads it through `peerSpriteVariant`, which draws it only on a
     * Spinda, and a change rebuilds the ghost (`peerSpriteIdentity`).
     * A `WORLD_PRESENCE_KEYS` entry too (pmd-contracts): a stranger's
     * pattern is as public as its coat, so Zosma strangers see it once
     * pmd-world runs that contract (until then the relay drops the key).
     */
    sp?: number;
    /**
     * The leader's gender (`presenceGenderOf`): 1 male, 2 female, 0 / absent
     * = none, or not known. IDENTITY, like `shiny`: read off the roster by
     * `loadLocalIdentity`, never patched by a scene. Every ghost reads it
     * through `peerSpriteVariant`, which draws a female from her own sheets
     * where her species has any. A `WORLD_PRESENCE_KEYS` entry too
     * (pmd-contracts), so Zosma strangers see it once pmd-world runs that
     * contract (until then the relay drops the key).
     */
    gd?: number;
    /**
     * The leader's moveset, comma-joined move names ('' = none/unknown).
     * Party-only (never a `WORLD_PRESENCE_KEYS` entry): teammates preload
     * its particle sheets when the ghost spawns, so the first cast of a move
     * on their screen does not wait on a CDN fetch (doc 51 §2).
     */
    mvs?: string;
    /**
     * The weather abilities of this peer's team on its floor (leader and its
     * own allies): comma-joined `WeatherAbilityVerdict`s, one per ability that
     * sets or cancels weather ('' = none). Party-only. The floor host reads
     * every teammate's when it settles the floor's sky (`PartyFloorWeather`),
     * because no screen but this one knows this team's abilities. Absent on
     * older peers, which reads as none.
     */
    wab?: string;
    /**
     * 1 once this peer has claimed the live weekly raid's legendary this
     * session. Nothing in this build reads it: everyone who clears the raid
     * claims their own (#7153, `raid-config.ts`). It stays on the wire
     * because older clients still read it. Never decide a reward from it.
     */
    rc?: number;
    /**
     * 1 while this peer's leader carries the Guild Register seal (doc 28 §2).
     * Flat 0/1 like every other presence field — presence is a fixed-shape
     * JSON record, and a nested object here would break older peers' parsing.
     *
     * Cosmetic ONLY on this side of the wire: it drives the seal shown in the
     * party sidebar and on hub ghost labels. A peer asserting vf=1 proves
     * nothing (MP-1) — the sparring lobby that T5b builds gates on the SIGNED
     * attestation (`RegistryService.verifyPeerAttestation`), never on this.
     * Absent (older peers) reads as unsealed.
     */
    vf?: number;
    /**
     * 1 = this build speaks doc 62 §10 (the Dojo seat seal). A CAPABILITY,
     * not eligibility: it is sent whether or not we hold a seal, and it says
     * only that `seal` and `refuse` lobby messages are safe to send us. A
     * peer whose presence lacks it is legacy — its seat fails closed and it
     * is never sent a kind its decoder would drop. Party-only.
     */
    dsv?: number;
    /**
     * 1 = this build speaks the ordered party scene (`scene-sync.ts`, owner
     * report 2026-11-28): it parses `scenePhase` and hashes the floor's
     * `scene` record. A CAPABILITY, sent whatever we are doing. A floor
     * host orders the scene only while every member advertises it, because
     * an older build drops a kind it does not know, reads the gap as lost
     * events, and desyncs. Party-only.
     */
    ssv?: number;
    /**
     * 1 = this build speaks a Hiding floor's `hiding` scene phase (doc 71
     * §15 item 7, `scene-sync.ts`): the boss floor walked before its boss
     * is on it. A CAPABILITY, sent whatever we are doing. The floor plays
     * only while every member advertises it: an older build's parser does
     * not know the phase, so it would drop the host's `scenePhase` and
     * refuse every snapshot that carries it. Without it the party plays the
     * ordinary floor, and the intro says the peeks. Party-only.
     */
    hsv?: number;
    /**
     * 1 = this build can take a shortcut with its party (doc 105 §7): it
     * asks the everybody-or-no question and lands on `PartyExit.landing`. A
     * CAPABILITY, sent whatever we are doing, with the shortcuts' switch off
     * too: such a build answers no at once. One member without it and
     * nothing is offered (`supportsShortcuts`). 0 = it reads the messages,
     * but its dungeon scene does not act on them: it would go down one floor
     * while the others jump. A number of its own because older builds test
     * `partyVoteVersion` for exactly 1. Party-only.
     */
    scv?: number;
    /**
     * Which orders of the Pit's dungeons this build lays, and how strong it
     * makes their floors (doc 106 §5.3): its `PIT_ORDER_VERSION`. A
     * CAPABILITY, sent whatever we are doing and whether or not the order of
     * the day is on here. Only the very same number lays the same floors: one
     * member with another, or with none, and a new run is on the main quest's
     * order for the whole party (`supportsPitOrder`). Party-only.
     */
    pov?: number;
    /**
     * 1 = this build can take a run number that comes on the way, on the same
     * floor as its party (doc 28 §3.1.4, `LateNumberMessage`). A CAPABILITY,
     * sent whatever we are doing. One member without it and none is asked for
     * (`supportsLateNumber`): it would roll other coats than the rest. Party-only.
     */
    lnv?: number;
    /**
     * The Pit's move picker at the gate (doc 97 §5.4): 0 nothing, 1 "I have
     * the picker open", 2 "I set out for the Pit and am waiting for the ones
     * who do". Sent whatever we are doing, so its PRESENCE is also the
     * capability: a floor host whose record has none is a build from before
     * the party's wait, and will never give the word to leave
     * (`FloorSyncService.partyLeavesTogether`). Party-only.
     */
    md?: number;
    /**
     * 1 = on this floor, from the tile in this same sample, nothing this
     * player can do gets it to the stairs: not its walk, its moves, or
     * anything in its bag (`TurnEngine.teamWay`). Unstuck sets somebody down
     * only while everybody on the floor says so, since a bag is known to its
     * owner alone. 0 or absent (an older build, which could not follow the
     * order) is "there is a way", so nobody is moved. A claim like the rest:
     * a false one gets a teammate one walk to the stairs. Party-only.
     */
    cof?: number;
    /**
     * The picker's word to a party waiting at the gate (`MoveWaitNote` in
     * `protocol.ts`), and its number: a new `mn` is a new note, whatever
     * `ml` says. 0 and 0 before any. Party-only.
     */
    mn?: number;
    ml?: number;

    /**
     * Fishing pose (doc 27, T3): 0/absent = not fishing, 1 = line in the
     * water (cast/wait/reel), 2 = splash (bite or landing). Purely cosmetic
     * — party ghosts show the pose; nothing a peer asserts here writes any
     * local state (MP-1). Absent on older peers reads as not fishing.
     * Never give it more values: an older build refuses the whole record.
     */
    fs?: number;
    /**
     * The angler's phase at the pond's lake (doc 108 §5): 0 or absent = not
     * at the lake, then 1 to 6 (`lake-phase.ts`: at rest, line out, bite,
     * reeling, landed, missed). Sent beside `fs`. With `fc` and `fcs` it is
     * a claim, drawn and never trusted: no reward reads any of the three.
     */
    fl?: number;
    /** The species held up after a catch, only while `fl` is 5; '' for an item, or nothing. */
    fc?: string;
    /** 1 while the Pokémon in `fc` is shiny. */
    fcs?: number;
    /**
     * The sender's world peer id (doc 50 §7.2), '' or absent outside a world.
     * Party presence only: it is how `townPeersIn` knows a stranger in the
     * world room is really this party member, and shows them once.
     */
    wid?: string;
    /**
     * The world the sender is seated in (doc 50 §7.2, §7a.2): the id from
     * their `welcome` (`'zosma'`), '' or absent outside a world. A member
     * away in a dungeon keeps it, since they keep their seat (§5.1). Party
     * presence only, never a `WORLD_PRESENCE_KEYS` entry: it is how the party
     * agrees which world it is in (`partyWorld`), and a stranger in the world
     * has no business claiming one.
     */
    wld?: string;
    /**
     * The song this peer hears Spinda's Café playing as somebody's pick (a
     * music registry track id; '' for none, or outside the café). Read only
     * off the café's HEAD CHEF (`features/restaurant/scenes/radio/cafe-song.ts`),
     * and only a track the receiver's radio knows is ever played. Party only,
     * never a `WORLD_PRESENCE_KEYS` entry; absent on older peers, whose café
     * plays its own theme.
     */
    cs?: string;
    /**
     * The party tag (doc 50 §7a.3). WORLD presence only — a stranger's party,
     * three hex digits, cosmetic; never read for membership.
     */
    pt?: string;
    /**
     * 1 while the peer wears the Helper badge (#5812, `HelperBadgeService`):
     * owner-granted, announced by a client whose own `/pmd/players/me` said
     * `helper: true`. 0 or absent otherwise, and on older peers. A
     * `WORLD_PRESENCE_KEYS` entry, so strangers in Zosma see it. The peer
     * announces it itself and nothing here can check it, so it is shown,
     * never trusted for anything.
     */
    helper?: number;
    /**
     * The Guild they wear by their name (doc 102 §4 idea 5), as the RELAY
     * stamped it on a world record. Never read off a party record: ask
     * `guildMarkOf`, which finds a party-mate's on their world copy.
     */
    guildMark?: TownGuildMark;
    lastSeen: number;
}

export type { PeerConnectionState, PeerConnectionView };

/**
 * One ping (`rttProbe`) or its echo (`rttReply`). The id is the prober's own
 * counter and the only field: the reply carries no timestamp of the
 * responder's, because the round trip is timed entirely on the prober's
 * clock — two clocks are never compared, so no one-way latency is claimed.
 */
interface RttProbePayload {
    [key: string]: number;
    id: number;
}

interface PresencePayload {
    [key: string]: string | number;
    name: string;
    species: string;
    /** Glyph form of `rankTier` — see `PeerPresence.badge` for why both ride. */
    badge: string;
    rankTier: number;
    accessories: string;
    location: PresenceLocation;
    zoneId: string;
    /** '' outside a dungeon — see PeerPresence.dungeonId. */
    dungeonId: string;
    /** '' outside a named place — see PeerPresence.placeKey. */
    placeKey: string;
    /** Whose plot this peer is on ('' = none) — see PeerPresence.homeOwner. */
    homeOwner: string;
    homeRoom: string;
    floor: number;
    hp: number;
    maxHp: number;
    x: number;
    y: number;
    /** 8-way facing (Direction8) so ghosts mirror the real player's rotation. */
    dir: string;
    /**
     * Heading, whole degrees clockwise from facing down (doc 73 §2.2).
     * `updateLocalStatus` keeps it and `dir` naming the same facing.
     */
    hd: number;
    /** 1 while the peer is actively walking — drives the ghost walk anim. */
    mv: number;
    inCutscene: number;
    /** 1 while the peer waits on the stairs (done with the floor). */
    atStairs: number;
    /** Leader level — remote-peer grid mirrors derive plausible stats from it. */
    level: number;
    /** Active statuses (comma-joined StatusType names, '' = none). */
    st: string;
    /** Non-neutral stat stages ('key:value' comma-joined, '' = none). */
    stg: string;
    /** Live combat stats — the host's mirror fights with these (see PeerPresence). */
    atk: number;
    def: number;
    spa: number;
    spd: number;
    /** Mega forme suffix while mega-evolved ('' = base forme). */
    mega: string;
    /** A move's forme species in a dungeon ('' = base) — see PeerPresence.fm. */
    fm: string;
    /** Illusion's guise in a dungeon ('' = none) — see PeerPresence.il. */
    il: string;
    /** An ability swap's ability on this floor ('' = its own) — see PeerPresence.ab. */
    ab: string;
    /** The type a bag item gave it on this floor ('' = its own) — see PeerPresence.ty. */
    ty: string;
    /** The leader's held item id in a dungeon ('' = none) — see PeerPresence.hi. */
    hi: string;
    /** 1 = the leader is shiny (identity — see PeerPresence.shiny). */
    shiny: number;
    /** The body's look, alt n (0 = usual colors; identity — see PeerPresence.lk). */
    lk: number;
    /** The leader's Spinda spot seed (0 = none; identity — see PeerPresence.sp). */
    sp: number;
    /** The leader's gender (0 = none; identity — see PeerPresence.gd). */
    gd: number;
    /** The leader's held-stone forme in town ('' = base; see PeerPresence.tm). */
    tm: string;
    /** The leader's Primal or Origin forme in town ('' = none; see PeerPresence.tf). */
    tf: string;
    /** The leader's moves, comma-joined ('' = none) — see PeerPresence.mvs. */
    mvs: string;
    /** The team's weather abilities ('' = none) — see PeerPresence.wab. */
    wab: string;
    /** 1 = already claimed this week's raid legendary (see PeerPresence). */
    rc: number;
    /** 1 = leader carries the Guild Register seal (see PeerPresence). */
    vf: number;
    /** 1 = this build speaks the Dojo seat seal (see PeerPresence.dsv). */
    dsv: number;
    /** 1 = this build speaks the ordered party scene (see PeerPresence.ssv). */
    ssv: number;
    /** 1 = this build speaks a Hiding floor's `hiding` phase (see PeerPresence.hsv). */
    hsv: number;
    /** 1 = this build can take a shortcut with its party (see PeerPresence.scv). */
    scv: number;
    /** The Pit orders this build lays (see PeerPresence.pov). */
    pov: number;
    /** 1 = this build can take a run number on the way (see PeerPresence.lnv). */
    lnv: number;
    /** The Pit gate's picker: 0 none, 1 open, 2 waiting to set out (see PeerPresence.md). */
    md: number;
    /** 1 = no way to the stairs from our tile (see PeerPresence.cof). */
    cof: number;
    /** The number of the picker's latest note, and the note (see PeerPresence.mn). */
    mn: number;
    ml: number;
    /** Fishing pose: 0 none, 1 line in the water, 2 splash (see PeerPresence). */
    fs: number;
    /** The phase at the lake, 0 = not there (see PeerPresence.fl). */
    fl: number;
    /** The species held up after a catch ('' = none) — see PeerPresence.fc. */
    fc: string;
    /** 1 = the held Pokémon is shiny (see PeerPresence.fcs). */
    fcs: number;
    /** Our world peer id ('' = not in a world) — see PeerPresence.wid. Never sent to the world. */
    wid: string;
    /** The world we are seated in ('' = none) — see PeerPresence.wld. Never sent to the world. */
    wld: string;
    /** The café song we hear as a pick ('' = none) — see PeerPresence.cs. */
    cs: string;
    /** 1 = the server says the owner granted us Helper — see PeerPresence.helper. */
    helper: number;
}

/**
 * Play Yard table channel payloads (doc 26 §2). Trystero action names are
 * capped at 12 bytes, which is why every one of them is `tbl*`.
 */
export interface TableHelloPayload {
    [key: string]: string | number;
    tableId: string;
    gameId: string;
    /** The sender's view of who hosts — lowest peer id wins on disagreement. */
    hostId: string;
    /** Last seq the sender has applied (a late joiner sends 0). */
    seq: number;
}

export interface TableByePayload {
    [key: string]: string;
    tableId: string;
}

export interface TableSnapshotRequestPayload {
    [key: string]: string;
    tableId: string;
}

/**
 * Stair vote messages (doc 10 §3): which floor's stairs opened the window,
 * and WHERE they lead (doc 30 §1.3) — the party has to agree on the
 * destination, not just on leaving, or one peer walks into a secret room the
 * others never built.
 */
export interface StairsVotePayload {
    [key: string]: number;
    floor: number;
    /**
     * `DETOUR_WIRE_CODE` — 0 = the floor's own exit, otherwise which
     * one-floor detour (treasure room / Secret Bazaar / sealed chamber).
     *
     * A code and not a flag since doc 30 §1.3.2 gave the hidden staircase a
     * second destination: the name stays `secret` because it is the same
     * field on the same wire, and the scene decodes it through
     * `detourFromWireCode`. Always 0 on readiness.
     */
    secret: number;
}

/**
 * "I escaped, and I carried our fallen out with me" (doc 10 §5). An Escape
 * Orb (or a bazaar walk-out) ends the user's run; a teammate lying DOWN on
 * that floor leaves with them as an escape instead of being stranded there
 * with nobody left to revive them (Discord report 2026-12-04). `dungeon` is
 * the presence `dungeonId` ('' when none), so a stale message cannot carry
 * anybody out of a different run that happens to share the floor number.
 */
export interface PartyEscapePayload {
    [key: string]: string | number;
    floor: number;
    dungeon: string;
}

/** One `iceServers` entry from api-time's set: the contract's time fields stay behind. */
function turnServerOf(credentials: TurnCredentials): TurnServerConfig {
    return { urls: [...credentials.urls], username: credentials.username, credential: credentials.credential };
}

/** A TURN entry, as opposed to the STUN servers Trystero adds on its own. */
function isTurnServer(server: RTCIceServer): boolean {
    const urls = typeof server.urls === 'string' ? [server.urls] : server.urls;
    return urls.some(url => /^turns?:/i.test(url));
}

/**
 * A refreshed set for a room that is already open (doc 52 §2.4).
 *
 * Its `config` is the object `joinRoom` was given, and Trystero reads its
 * `turnConfig` again every time it builds a peer connection (a teammate
 * arriving, an offer it answers), so replacing it keeps the NEXT links on
 * live credentials. The open links get the new set through
 * `setConfiguration`, which is what an ICE restart or a network change
 * gathers with. Their STUN entries are kept: `setConfiguration` replaces
 * `iceServers` whole.
 *
 * Out of reach: the offers Trystero keeps pooled are connections it built
 * earlier, and they keep the set they were built with (`getPeers` lists only
 * connected peers). A pair still meets, because the side that ANSWERS such an
 * offer builds a new connection with the live set, and one relay candidate
 * on either side is enough.
 */
function applyTurnCredentials(room: Room, config: JoinRoomConfig, credentials: TurnCredentials): void {
    const server = turnServerOf(credentials);
    config.turnConfig = [server];
    let connections: RTCPeerConnection[];
    try {
        connections = Object.values(room.getPeers());
    } catch {
        // A fake transport in a spec need not have `getPeers`.
        return;
    }
    for (const connection of connections) {
        try {
            const current = connection.getConfiguration();
            connection.setConfiguration({
                ...current,
                iceServers: [...(current.iceServers ?? []).filter(entry => !isTurnServer(entry)), server],
            });
        } catch {
            // A connection closing under us refuses new configuration; it
            // will never gather again, so there is nothing to keep live.
        }
    }
}
/**
 * How long a chat line waits for the mesh, and how many may wait (see
 * `sendChat`).
 *
 * `joinRoom` returns instantly; the WebRTC connections behind it take seconds
 * — a relay round trip, an offer/answer, ICE. A Trystero action sends to the
 * peers connected AT THAT MOMENT, so anything said in that window is
 * delivered to nobody and reports nothing: `send` resolves, the sender's own
 * log line appears, and the message is simply gone. That is the owner's "I am
 * not seeing my party member's chat messages" (2026-09-21) — the first thing
 * you say is the thing you say straight after joining, which is exactly the
 * window, and it is one-sided because the player who has been in the room a
 * while has a mesh already.
 *
 * Only CHAT gets this. Every other channel here is state that re-asserts
 * itself (presence heartbeats, floor events replay from the journal, a
 * snapshot can be re-requested); a sentence is said once and, unsent, is
 * lost. The window is short because a held line must still read as live when
 * it lands, and the queue is small because `ChatSendThrottle` caps a sender
 * at one line per second anyway.
 */
const CHAT_HOLD_MS = 15_000;
const CHAT_HOLD_MAX = 10;
/** App-level ping samples kept per peer for `connectionDiagnostics` (one minute at 5s). */
const RTT_SAMPLES_KEPT = 12;
/**
 * Up to `BALANCE.partyMaxPlayers` players per session including self (the
 * one party cap, doc 50 §7a.7). Trystero is a full WebRTC mesh, so
 * connection count grows quadratically.
 *
 * Enforced at the session's own join handshake (`onPeerJoin`), not at the
 * transport. A settled member (see `arriving`) who already has this many
 * admitted peers REFUSES the next arrival: it never admits them (no presence,
 * no join callbacks, and nothing they send reaches a handler — see
 * `admittedOnly`) and sends them a targeted `partyFull`. The newcomer leaves
 * on that and shows `story.party.full`. A leave frees the slot for the next
 * arrival.
 *
 * Why not Trystero 0.27's own `maxUsers`: every member applies it by its own
 * count, an arrival included, so newcomers who meet each other before the
 * settled members can shut each other out (what `arriving` is for here), and
 * its `room-full` closes one link without the arrival leaving the room, so
 * it could stay with half a party. Two newcomers racing for
 * the last seat can both be refused (each member counts its own arrivals);
 * that errs toward a clean room over a half-admitted player. A peer on an
 * older build neither refuses nor leaves, so a mixed party behaves as before.
 */
const MAX_PEERS = BALANCE.partyMaxPlayers - 1;

/** The share code `stagePeer` marks a roomless session with (see there). */
const STAGED_PARTY_CODE = 'STAGED';

/**
 * What a world presence record is filled out with before `parsePresence` sees
 * it (doc 50 §6). The world carries only `WORLD_PRESENCE_KEYS`, and these are
 * the fields `parsePresence` requires that it leaves out: a stranger has no
 * floor or HP to tell us, and reads as a town walker with neither.
 */
const WORLD_PRESENCE_DEFAULTS: Readonly<Record<string, string | number>> = {
    name: '',
    species: 'Unknown',
    badge: RANK_TIERS[0].badge.glyph,
    floor: 0,
    hp: 0,
    maxHp: 0,
    x: 0,
    y: 0,
};

/**
 * A world peer's record, cut to `WORLD_PRESENCE_KEYS` and filled with
 * `WORLD_PRESENCE_DEFAULTS`. The relay already drops every other key; this
 * drops them again on receive, so a stranger can never claim a `wid`, a plot
 * or a floor on our screen whatever the relay did.
 */
function fromWorldPresence(raw: unknown): Record<string, unknown> | null {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    const out: Record<string, unknown> = { ...WORLD_PRESENCE_DEFAULTS };
    for (const key of WORLD_PRESENCE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(record, key)) out[key] = record[key];
    }
    return out;
}

/** The prefix of a region map's room key (`region:<id>`). */
const REGION_ROOM_PREFIX = 'region:';

/**
 * Where we stand, as the world may see it (doc 68 §5): a region map's room
 * key and region id when presence stands on one, else null. Read through
 * `worldRoomKeyFor`, so the projection and the room the relay puts us in
 * never disagree.
 */
function worldRegionPlace(status: PresencePayload): { zoneId: string; placeKey: string } | null {
    const room = worldRoomKeyFor(status.location, status.zoneId);
    if (room === null || !room.startsWith(REGION_ROOM_PREFIX)) return null;
    return { zoneId: room, placeKey: room.slice(REGION_ROOM_PREFIX.length) };
}

/**
 * Trystero party session (design doc 10 §2): serverless WebRTC rooms keyed
 * by a short share code. This layer covers create/join, presence, position
 * broadcast, and shared-seed run starts; floor-host arbitration and the
 * room combat lock build on top of it.
 */
/**
 * What `PartySessionService.useTestIntentLoss` is doing to this client's
 * floor intents (doc 39 §4 step 9): the share it drops, and how many it was
 * handed and dropped since the page loaded (or the last `resetTestIntentLoss`).
 */
export interface TestIntentLoss {
    /** Whole or fractional percent, 0 to 100. */
    percent: number;
    /** Floor intents handed to an open room's transport. */
    sent: number;
    /** Of those, the ones dropped instead of sent. */
    dropped: number;
}

/** ICE servers for `PartySessionService.useTestIceServers` (e2e only). */
export interface TestIceServers {
    iceServers: { urls: string | string[]; username?: string; credential?: string }[];
    /** `'relay'` gathers relay candidates only; the default is `'all'`. */
    iceTransportPolicy?: 'all' | 'relay';
}

/**
 * A room opening beside the held world room (`worldMovePending`): a
 * `moveWorld` to `to`, or with `renew` a fresh session on the world already
 * held (`renewWorldName`).
 */
interface WorldMovePending {
    room: WorldRoom;
    to: string;
    renew?: boolean;
}

@Injectable({ providedIn: 'root' })
export class PartySessionService {
    private readonly save = inject(SaveService);
    private readonly helperBadge = inject(HelperBadgeService);
    /** The account's own card: a new display name renews the Zosma session (`renewWorldName`). */
    private readonly aliases = inject(PlayerAliasService);
    private readonly rosterIdentity = inject(RosterIdentityService);
    /** See `JOIN_ROOM`: the real `joinRoom` in production, a fake under test. */
    private diagnosticRoomId: string | null = null;
    private readonly joinRoom = inject(JOIN_ROOM);
    private readonly relaySockets = inject(RELAY_SOCKETS);
    private readonly self = inject(PartySelfService);
    /** May this player go online (a notice to acknowledge, a ban)? Open without the player-notices feature. */
    private readonly onlineGate = inject(ONLINE_PLAY_GATE);
    /** See `WORLD_ROOM`: a Zosma room over the relay, or a scripted one under test. */
    private readonly openWorldRoom = inject(WORLD_ROOM);
    /** The world list, read only for its fill order (`partyWorld`'s tie-break); never loaded from here. */
    private readonly worldDirectory = inject(WorldDirectoryService);
    /** The run: told when a party appears or empties, read for the dungeon we are away in. */
    private readonly run = inject(DungeonRunService);
    /** Answers a teammate asking which missions this save can take (doc 55). */
    private readonly missionPlans = inject(MISSION_PLAN_ANSWERS);
    private readonly crashReports = inject(CrashReportService);
    /** The multiplayer event log (doc 51 §5): both rooms record into it. */
    private readonly eventLog = inject(MpEventLogService);
    /** api-time's TURN credentials (doc 52 §2.4); null means STUN-only. */
    private readonly turnCredentials = inject(TurnCredentialsService);
    /** What Trystero's signaling timestamps read (`provideNostrClock`, doc 52 §8). */
    private readonly clock = inject(GAME_CLOCK);
    /** Stops the open room following refreshed TURN credentials. */
    private stopTurnWatch?: () => void;
    /** Stops the open room listening for pages that cannot link to it (`watchForOlderPages`). */
    private stopOlderPageWatch?: () => void;
    /**
     * ICE servers an e2e spec handed over (`useTestIceServers`): every room
     * opened after that uses them and nothing else.
     */
    private testIceServers: RTCConfiguration | null = null;
    /** `useTestIntentLoss`'s rate and tallies; 0% (nothing dropped) until a probe sets one. */
    private testIntentLoss: TestIntentLoss = { percent: 0, sent: 0, dropped: 0 };

    private room: Room | null = null;
    private sendPresenceAction?: (payload: PresencePayload) => void;
    /** Party presence on change, the latest record at most once per `partyPresenceMinGapMs`. */
    private readonly presencePacer = new PresencePacer(BALANCE.partyPresenceMinGapMs, () => this.broadcastPartyPresence());
    /**
     * World presence on change, at most once per `worldPresenceMinGapMs`
     * (the relay's own tick). Its own pacer because the world is not the
     * party's ordered data channel: the relay coalesces onto a 100 ms tick
     * anyway, and a 200 ms gap there left every stranger's ghost a report
     * short every other tick (owner 2026-12-03, 30+ players in Zosma).
     */
    private readonly worldPresencePacer = new PresencePacer(BALANCE.worldPresenceMinGapMs, () => this.sendWorldPresence());
    /** Presence sends withheld from a backed-up peer (`partyPresenceBacklogBytes`), this session. */
    private presenceSkips = 0;
    private sendRttProbeAction?: (payload: RttProbePayload, to: string) => void;
    private sendRttReplyAction?: (payload: RttProbePayload, to: string) => void;
    /** The party's report tag to one teammate (`diagTag`, `party-report-tag.ts`). */
    private sendDiagTagAction?: (to: string) => void;
    private sendRunStartAction?: (payload: RunStartPayload, to?: string) => void;
    private heartbeat?: ReturnType<typeof setInterval>;
    /** The ping tick (`BALANCE.partyPingProbeMs`): one probe per connected peer. */
    private rttTimer?: ReturnType<typeof setInterval>;
    private rttProbeId = 0;
    /** The one outstanding probe per peer; a newer probe supersedes it. */
    private readonly pendingRtt = new Map<string, { id: number; sentAt: number }>();
    /**
     * Ping ticks each linked peer has let pass without a word of any kind
     * (`letSilentPeerGo`). Ticks of OURS, not a time: a page that slept counts
     * one on waking, before what was queued for it is delivered.
     */
    private readonly silentTicks = new Map<string, number>();
    /** When we last echoed each peer — a peer cannot make us reply faster than this. */
    private readonly lastRttReply = new Map<string, number>();
    /** Recent round trips per peer, as the player sees them (`recordRtt`), oldest first (`connectionDiagnostics`). */
    private readonly rttSamples = new Map<string, number[]>();
    /**
     * The last round trip through Trystero's ordered channel (`rttProbe`),
     * per peer: what the game ping read before the probe channel, kept for
     * the diagnostics because its gap to the probe IS the queue.
     */
    private readonly queuedRtt = new Map<string, number>();
    /** When each peer's probe channel last answered (`peer-link-upkeep.ts`). */
    private readonly probeAnsweredAt = new Map<string, number>();
    /** Our `meshLinks` to every linked teammate (`party-mesh.ts`). */
    private sendMeshLinksAction?: (payload: MeshLinksPayload) => void;
    /** What each linked teammate last said it is linked to (`meshLinks`). */
    private readonly meshReports = new Map<string, MeshReport>();
    /** The retry ladder for each gap in the mesh. */
    private readonly meshTracker = new MeshGapTracker({
        retryAfterMs: BALANCE.partyMeshRetryAfterMs,
        retryLimit: BALANCE.partyMeshRetryLimit,
    });
    /** The last `meshLinks` we sent: when, and what it listed. */
    private meshSentAt = 0;
    private meshSentKey = '';
    /** When the current room was opened, and by which path (`connectionDiagnostics`). */
    private joinedAt: number | null = null;
    private joinedBy: 'create' | 'join' | null = null;
    /** Full-HP numbers for the leader off the roster — what town presence carries. */
    private townHp: { hp: number; maxHp: number } | null = null;
    /**
     * The body presence draws us as, per side of the dungeon door: the
     * leader's underground, the Town look's (Chansey, owner 2026-12-06)
     * everywhere else. Null until the identity is first read off the save.
     */
    private presenceLooks: PresenceLooks | null = null;
    /** The body a run fields when its leader is not the town's (`setRunLeader`), or null. */
    private runLook: PresenceLook | null = null;
    private localStatus: PresencePayload = {
        partyVoteVersion: 1,
        accessories: '',
        name: 'Rescue Team',
        species: 'Unknown',
        badge: RANK_TIERS[0].badge.glyph,
        rankTier: RANK_TIERS[0].tier,
        location: 'hub',
        zoneId: '',
        dungeonId: '',
        placeKey: '',
        homeOwner: '',
        homeRoom: '',
        floor: 0,
        hp: 0,
        maxHp: 0,
        x: 0,
        y: 0,
        dir: 'down',
        hd: 0,
        mv: 0,
        inCutscene: 0,
        atStairs: 0,
        level: 1,
        st: '',
        stg: '',
        atk: 0,
        def: 0,
        spa: 0,
        spd: 0,
        mega: '',
        fm: '',
        il: '',
        ab: '',
        ty: '',
        hi: '',
        shiny: 0,
        lk: 0,
        sp: 0,
        gd: 0,
        tm: '',
        tf: '',
        mvs: '',
        wab: '',
        rc: 0,
        vf: 0,
        dsv: 1,
        ssv: 1,
        hsv: 1,
        scv: 1,
        pov: PIT_ORDER_VERSION,
        lnv: 1,
        md: 0,
        cof: 0,
        mn: 0,
        ml: 0,
        fs: 0,
        fl: 0,
        fc: '',
        fcs: 0,
        wid: '',
        wld: '',
        cs: '',
        helper: this.helperBadge.on() ? 1 : 0,
    };

    constructor() {
        const destroyRef = inject(DestroyRef);
        this.eventLog.onJoinStuck = why => this.retryStuckJoin(why);
        destroyRef.onDestroy(() => {
            this.roomEpoch += 1;
            this.eventLog.onJoinStuck = undefined;
            this.eventLog.endAttempt();
        });
        // The name and rank badge are identity too, and the profile that
        // carries them can change under a live session: a rename, a cloud
        // save imported after the join read it (owner, 2026-10-20), a
        // rank-up, another tab. Only those two fields re-announce — the
        // profile is written for money and story flags far more often than
        // a teammate needs a presence push.
        this.save
            .profileChanges()
            .pipe(
                map(profile => `${rankForRp(profile.rankPoints).tier}:${profile.teamName}`),
                distinctUntilChanged(),
                takeUntilDestroyed(destroyRef),
            )
            .subscribe(() => void this.reannounceIdentity());
        // Evolution mutates the leader in place, so no party-slot change can
        // otherwise tell presence that its identity is stale. Read the save
        // again after the committed row and push immediately. A nonleader's
        // evolution is deliberately quiet: presence describes only slot 0.
        this.rosterIdentity.changes.subscribe(({ after }) => {
            if (after.partySlot === 0) void this.reannounceIdentity();
        });
        // The display name other players see in Zosma is the world ticket's
        // `alias`, fixed for the session the ticket opened: a new one is
        // live only on a session opened after it (`renewWorldName`).
        this.aliases.nameChanged$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => this.renewWorldName());
        // The Helper badge (#5812) is identity too, granted by the owner and
        // learned from the account's own card (`HelperBadgeService`), which
        // answers some time after the join: a change (the card arriving, a
        // sign-out) is announced at once rather than on the next heartbeat,
        // to the party and the world alike.
        effect(() => {
            const helper = this.helperBadge.on() ? 1 : 0;
            untracked(() => {
                if (this.localStatus.helper === helper) return;
                this.localStatus = { ...this.localStatus, helper };
                this.localPresenceRevision.update(value => value + 1);
                this.broadcastPresence();
            });
        });
        // A team name other players are not to see is learned from the card
        // too, some time after the join: the party is told the stand-in then.
        let unfitTeamName: string | null = null;
        effect(() => {
            const unfit = this.aliases.unfitName('team');
            untracked(() => {
                if (unfit === unfitTeamName) return;
                unfitTeamName = unfit;
                void this.reannounceIdentity();
            });
        });
        // The run's party latch (`DungeonRunService.partyRun`, doc 51 §3 E)
        // hears every time a party with peers appears or empties; the run
        // service decides what a report means for the run in progress.
        effect(() => {
            const present = this.isActive() && this.peers().length > 0;
            untracked(() => this.run.notePartyPresence(present));
        });
    }

    private readonly _shareCode = signal<string | null>(null);
    private readonly _peers = signal<ReadonlyMap<string, PeerPresence>>(new Map());
    /**
     * Last presence of peers the transport reported gone, for the party status
     * screen's "disconnected" row. Display only — never membership: nothing
     * that decides who is in a round, a vote or a floor reads it.
     */
    private readonly _departedPeers = signal<ReadonlyMap<string, DepartedPeer<PeerPresence>>>(
        new Map(),
    );
    private readonly _peerConnections = signal<ReadonlyMap<string, PeerConnectionMetric>>(new Map());
    /** Local presence is a plain object; this makes its public projection reactive. */
    private readonly localPresenceRevision = signal(0);
    /**
     * Bumped on every ping tick, so time-derived states (stale ping, stale HP,
     * a departed row expiring) re-render even when no packet arrives.
     */
    private readonly _statusClock = signal(0);
    private readonly _unavailable = signal(false);
    private readonly _noWebRtc = signal(false);
    /** Makes `hasLivePeers()` reactive without treating presence as connectivity. */
    private readonly peerConnectionRevision = signal(0);
    /**
     * Changes whenever the owned room changes. A reconnect timer keeps the
     * value it joined with so it cannot close a newer room, even one using the
     * same share code.
     */
    private roomEpoch = 0;
    /** All replacement joins wait for earlier rooms to leave Trystero’s cache. */
    private roomLeave: Promise<void> = Promise.resolve();
    /**
     * Peers this room refused because it was full (`MAX_PEERS`): connected at
     * the transport, never admitted by us. Per room — cleared on leave.
     */
    private readonly refusedPeers = new Set<string>();
    /**
     * Each sender's receive budget per channel (`BALANCE.partyReceiveBudgets`,
     * charged in `admittedOnly`). Per room like `refusedPeers`: a peer's
     * books go with its link, and all of them with the room.
     */
    private readonly receiveBudgets = new ReceiveBudgets(
        BALANCE.partyReceiveBudgets,
        BALANCE.partyReceiveStrikeLimit,
        BALANCE.partyReceiveStrikeWindowMs,
    );
    /** The code of the party that refused US as full, until the next join. */
    private readonly _refusedFull = signal<string | null>(null);

    readonly shareCode = this._shareCode.asReadonly();
    readonly isActive = computed(() => this._shareCode() !== null);
    /**
     * Our party's tag (doc 50 §7a.3), as world presence carries it, or null
     * outside a party. A staged session (`stagePeer`) has no code to hash.
     */
    readonly partyTag = computed(() => {
        const code = this._shareCode();
        return code === null || code === STAGED_PARTY_CODE ? null : partyTag(code);
    });
    /** Signaling infra unreachable → MP degrades gracefully (doc 10 §4). */
    readonly unavailable = this._unavailable.asReadonly();
    /**
     * The last join was refused because this browser has no WebRTC
     * (`WebRtcUnavailableError`), so `unavailable` will not clear by retrying:
     * the dialogs say so rather than "right now".
     */
    readonly noWebRtc = this._noWebRtc.asReadonly();
    /**
     * Join attempts begun this session (`MpEventLogService`), kept after the
     * party ends, so Play Together can offer the diagnostics of one that failed.
     */
    readonly connectionAttemptsRecorded = computed(() => this.eventLog.attemptsRecorded());
    /**
     * A join that has had nobody answer for `BALANCE.partyJoinNoPeerMs`, and
     * why (`JoinUnanswered`): the join notice says what to do instead of
     * waiting for ever (PMD-ONLINE-Y). Null while waiting, once a peer
     * arrived, and off a join. `no-signaling` is also a created party's.
     */
    readonly joinUnanswered = computed(() => this.eventLog.joinUnanswered());
    private readonly _olderPageHere = signal(false);
    /** A page from before Trystero 0.27 is trying this party and cannot link to it (`watchForOlderPages`). */
    readonly olderPageHere = this._olderPageHere.asReadonly();
    /** Whether the party room holds TURN credentials (`MpEventLogService.turnInRoom`); null before any join. */
    readonly turnInRoom = computed(() => this.eventLog.turnInRoom());
    readonly peers = computed(() => [...this._peers().values()]);
    /** Recently departed peers (see `_departedPeers`) — the status screen's only reader. */
    readonly departedPeers = computed(() =>
        [...this._departedPeers().values()].filter(entry => !this._peers().has(entry.presence.peerId)),
    );
    private readonly _meshGaps = signal<readonly MeshGap[]>([]);
    /**
     * Party members a teammate is linked to and this device is not
     * (`party-mesh.ts`): a pair in the mesh that never connected, or whose
     * link carries nothing. Never in `peers()` (nothing is sent to them or
     * waited on); the status screen lists them as not connected to us.
     */
    readonly meshGaps = this._meshGaps.asReadonly();
    /** Whether the mesh ladder ran out for this gap (it is still shown). */
    meshGapGaveUp(peerId: string): boolean {
        return this.meshTracker.gaveUp(peerId);
    }
    /** Our own presence as teammates receive it, for our row on the status screen. */
    readonly localPresence = computed<PeerPresence>(() => {
        this.localPresenceRevision();
        return { ...this.localStatus, peerId: this.selfId, lastSeen: Date.now() };
    });
    readonly statusClock = this._statusClock.asReadonly();
    /** This page's peer id, the same from its start to its reload (`PartySelfService`). */
    get selfId(): string {
        return this.self.id();
    }
    /**
     * Set when the party we tried to join was already full (`MAX_PEERS`) —
     * the session has left it by then. The join dialog and the rejoin banner
     * read it; the next `joinParty` clears it.
     */
    readonly refusedFull = this._refusedFull.asReadonly();
    /** Players a party holds, self included — what `story.party.full` quotes. */
    readonly maxPlayers = MAX_PEERS + 1;

    // ─── the world room (doc 50 §7), held beside the party room ───

    /**
     * The Zosma room, when we hold one. It is ADDITIVE: `leaveParty` never
     * touches it and `leaveWorld` never touches the party, and every name
     * above this block keeps meaning the party (§7.1). It carries only the
     * `WORLD_ACTIONS` allow-list — presence (projected), Quick Chat and
     * emotes, and the targeted invite pair.
     */
    private worldRoom: WorldRoom | null = null;
    /** The world's own epoch; `connectionEpoch()` stays the party's. */
    private worldEpoch = 0;
    /** A relay round-trip read is in flight (`sampleWorldRtt`). */
    private worldRttSampling = false;
    private readonly _worldState = signal<WorldSessionState>({ state: 'off' });
    private readonly _worldTransitions = signal<readonly WorldStateTransition[]>([]);
    private readonly _worldLinkFacts = signal<WorldLinkFacts>({ attempts: 0, lastCloseCode: null });
    private readonly _worldRequested = signal('auto');
    private readonly _worldHeld = signal(false);
    private readonly _worldSelfId = signal<string | null>(null);
    private readonly _worldId = signal<string | null>(null);
    /** World-room peers, keyed by world peer id, as parsed full presence. */
    private readonly _worldPeers = signal<ReadonlyMap<string, PeerPresence>>(new Map());
    private readonly _worldRoster = signal<readonly WorldRosterEntry[]>([]);
    private readonly _worldCafe = signal<WorldCafeServerFrame | null>(null);
    private readonly _worldFriendsOnline = signal<readonly string[]>([]);
    private readonly _worldGuildAround = signal<readonly WorldGuildMate[] | null>(null);
    private sendWorldPresenceAction?: (payload: Record<string, string | number>) => void;
    private sendWorldChatAction?: (payload: ChatPayload) => void;
    private sendWorldEmoteAction?: (payload: { move: string }) => void;
    private sendPartyInviteAction?: (payload: PartyInvitePayload, to: string) => void;
    private sendPartyInviteReplyAction?: (payload: PartyInviteReplyPayload, to: string) => void;
    private sendWorldRhythmAction?: (message: RhythmMessage, target?: string) => void;
    /**
     * The room a `moveWorld` is opening beside `worldRoom`, until it welcomes
     * (then it becomes `worldRoom`) or fails (then it is closed, and the held
     * world never knew). Its only listener is `worldMoveStatus`.
     */
    private worldMovePending: WorldMovePending | null = null;
    /**
     * The display name changed while a world was held, and the session that
     * carries it (its ticket's `alias`) is not renewed yet: set by
     * `renewWorldName`, cleared when a room opens whose ticket is asked for
     * after the change (a join, a move, the renewal itself).
     */
    private worldNameStale = false;
    private readonly _worldMove = signal<WorldMove | null>(null);
    /** Keeps `pmd.world.rejoin` fresh while the world is held (the party heartbeat's `touchParty`). */
    private worldTouch?: ReturnType<typeof setInterval>;
    /** A rejoin's dungeon answer, held as away until presence reaches the dungeon (§7a.6). */
    private worldAwayPin: { dungeonId: string; timer: ReturnType<typeof setTimeout> } | null = null;

    /** Where the world side stands — see `WorldSessionState`. */
    readonly worldState = this._worldState.asReadonly();
    /** The last few `worldState` changes, oldest first (`WorldStateTransition`). */
    readonly worldTransitions = this._worldTransitions.asReadonly();
    /**
     * The world socket's facts as of its last status change: the current
     * (or last) room's connection attempts, and the last close code any room
     * heard. What a "Town world unavailable" report carries.
     */
    readonly worldLinkFacts = this._worldLinkFacts.asReadonly();
    /**
     * What the last `joinWorld` asked for (`'auto'` or a world id), or the
     * world a `moveWorld` landed in, so a recovery asks again for the world
     * the player is actually in.
     */
    readonly worldRequested = this._worldRequested.asReadonly();
    /** The last `moveWorld`'s outcome (`WorldMove`), or null: none pending, or it landed. */
    readonly worldMove = this._worldMove.asReadonly();
    /**
     * We hold a world room: connecting, in, or regaining our seat. True from
     * `joinWorld` so a town scene's presence reaches the room before `welcome`
     * (which then announces it); false again after `leaveWorld` or a
     * refusal/loss.
     */
    readonly inWorld = this._worldHeld.asReadonly();
    /** The world `welcome` put us in (`'zosma'`), or null. */
    readonly worldId = this._worldId.asReadonly();
    /**
     * The party's world (doc 50 §7a.2): where most of the party is seated,
     * ourselves included, from each admitted member's presence `wld`; a tie
     * goes to the directory's fill order (Zosma first), so both sides of a
     * split agree. Null when no party-mate is in a world. See `partyWorld`.
     */
    readonly partyWorld = computed(() =>
        partyWorld({
            self: this._worldId(),
            mates: this.peers().map(peer => peer.wld),
            order: (this.worldDirectory.worlds() ?? []).map(world => world.id),
        }),
    );
    /** Our peer id in the world (from `welcome`), or null. Not `selfId`, which is the party's. */
    readonly worldSelfId = this._worldSelfId.asReadonly();
    /** Anyone to be seen by: a party, a world, or both (the town scenes' presence gate). */
    readonly hasCompany = computed(() => this.isActive() || this.inWorld());
    /**
     * The world roster (§13 `roster`): everyone in this world, in any room or
     * away, ourselves included (`worldSelfId`). Aliases only, never team names.
     */
    readonly worldRoster = this._worldRoster.asReadonly();
    /**
     * The Zosma café's latest state (doc 75 §2.1, `WorldRoom.cafe`): only
     * while we stand in its room in a world, behind `BALANCE.worldCafe`;
     * `null` otherwise, and always `null` in a party-only session.
     * `ZosmaCafeService` is its reader.
     */
    readonly worldCafe = this._worldCafe.asReadonly();
    /**
     * Called with each café state as it lands (after `worldCafe` has moved),
     * and with `null` when the café is forgotten. One listener, as with
     * `onPartyInvite`: `ZosmaCafeService`, which reads the transitions.
     */
    onWorldCafe?: (cafe: WorldCafeServerFrame | null) => void;
    /**
     * Friends chat (doc 84 §4, `WorldRoom.friendsOnline`): the friends a
     * direct message would reach right now, by account id as the wire
     * carries it (a string). Empty with no world, after every drop of its
     * socket, and until the relay has answered a `sendWorldFriends`.
     * `FriendMessagesService` is its reader.
     */
    readonly worldFriendsOnline = this._worldFriendsOnline.asReadonly();
    /**
     * Raised once per `welcome` of the world held: a join, every reconnect,
     * and a move or a name renewal that lands (a new session on the relay,
     * which hands the seat over from the old one). The relay holds a
     * `friends` frame only for the session that sent it, so the listener
     * sends its token again on each. One listener: `FriendMessagesService`.
     */
    onWorldWelcome?: () => void;
    /**
     * A friend's direct message (the relay's `dm`): their account id and the
     * payload still unparsed. Parsing it, and dropping one from anyone not
     * on the friends list, is the listener's: `FriendMessagesService`.
     */
    onWorldDm?: (fromUserId: string, payload: unknown) => void;
    /** A direct message to `toUserId` was not delivered (the relay's `dmRe`). One listener, as above. */
    onWorldDmUnreachable?: (toUserId: string) => void;
    /**
     * The guildmates a Guild line would reach right now and the word for
     * where each is (doc 102 §4, idea 3, `WorldRoom.guildAround`), by account
     * id as the wire carries it. `null` with no world, after every drop of
     * its socket, and until the relay has said: only then may a line be sent.
     * `GuildMessagesService` is its reader.
     */
    readonly worldGuildAround = this._worldGuildAround.asReadonly();
    /** A guildmate's line in the Guild channel, still unparsed. One listener: `GuildMessagesService`. */
    onWorldGuild?: (fromUserId: string, payload: unknown) => void;
    /** The last Guild line we sent reached nobody (the relay's `guildRe`). One listener, as above. */
    onWorldGuildUnheard?: () => void;
    /**
     * The relay restarts in `ms` (its restart notice, `WorldRoom.onNotice`),
     * heard only while we stand in town: in a public room, not away in a
     * dungeon or at home, where the world draws nothing and nothing is said.
     * `world` is the world's name ("Zosma"). One listener:
     * `WorldRestartNoticeService`, which says it on screen.
     */
    onWorldRestartNotice?: (notice: { ms: number; world: string | null }) => void;

    /**
     * A world peer sent us their party's code (§7a.2). The payload is parsed;
     * whether to prompt, answer `busy` or decline silently is the caller's.
     */
    onPartyInvite?: (invite: PartyInvitePayload, fromWorldPeerId: string) => void;
    /** The answer to an invite we sent. */
    onPartyInviteReply?: (reply: PartyInviteReplyPayload, fromWorldPeerId: string) => void;

    /** Hub registers this to react to a party member starting a run. */
    onRunStart?: (payload: RunStartPayload) => void;
    /**
     * Floor host handler: validate incoming intents (doc 10 §2).
     *
     * `fromPeerId` is Trystero's transport identity and is the ONLY honest
     * answer to "who sent this" — `envelope.from` is the sender's own claim
     * and stays on the wire purely so older peers keep parsing (F2).
     */
    onFloorIntent?: (envelope: IntentEnvelope, fromPeerId: string, place?: number) => void;
    /** Everyone applies ordered floor events through the pure reducer.
     *  `fromPeerId` lets the consumer check the sender is the host (F3). */
    onFloorEvent?: (event: FloorEvent, fromPeerId: string, place?: number) => void;
    onFloorHistoryRequest?: (request: FloorHistoryRequest, fromPeerId: string) => void;
    onFloorHistoryPage?: (page: FloorHistoryPage, fromPeerId: string) => void;
    /** Host answers snapshot requests (seq-gap / desync resync, doc 10 §4). */
    onSnapshotRequest?: (fromPeerId: string) => void;
    /** Requester applies the host's authoritative snapshot — after checking
     *  `fromPeerId` really is the host (a snapshot replaces everything). */
    onSnapshot?: (state: FloorSimState, fromPeerId: string, place?: number) => void;
    /**
     * Which part of the floor number we stand on: 0 the floor itself, else
     * the detour room (`FloorSyncService` sets it per floor). A detour keeps
     * the floor's number, so an intent, an event and a snapshot each say this
     * beside it, or one from the floor being left lands in the room. An extra
     * field: a build that does not know it reads the rest as before.
     */
    floorPlace = 0;
    /** Reusable co-op voting; ballots are broadcast for host handover. */
    onVoteMessage?: (message: PartyVoteMessage, fromPeerId: string) => void;
    onVotePeerLeave?: (peerId: string) => void;
    onVoteSessionLeave?: () => void;
    private sendVoteAction?: (message: PartyVoteMessage, target?: string) => void;

    /** Broadcast, or to one peer (a replayed verdict, an ack). */
    sendVote(message: PartyVoteMessage, target?: string): void { this.sendVoteAction?.(message, target); }

    /** A party member stepped on stairs — the 30s wait window opened (doc 10 §3). */
    onStairsVote?: (payload: StairsVotePayload, fromPeerId: string) => void;
    /** A party member reached the stairs during the window. */
    onStairsReady?: (payload: StairsVotePayload, fromPeerId: string) => void;
    /** A teammate's step in agreeing on a run number that came on the way. */
    onLateNumber?: (message: LateNumberMessage, fromPeerId: string) => void;
    /** A party member escaped the dungeon (Escape Orb), carrying the fallen. */
    onPartyEscape?: (payload: PartyEscapePayload, fromPeerId: string) => void;
    /**
     * A party member (or, in the world, anyone in our room) flourished a move
     * in town — animate their ghost. `via` is `'world'` for the world room and
     * absent for the party room: absent is how every call looked before the
     * world, so a party consumer reads exactly as it did.
     */
    onEmote?: (moveName: string, fromPeerId: string, via?: ArrivedVia) => void;
    /**
     * Spar lobby traffic (doc 25 §6, doc 39 §2.11): ready toggles, seat
     * requests, the host's seat list, `dojoStart` and its abort — parsed at
     * this boundary by `decodeSparLobby`. `stamp` is null for an older
     * peer's unsequenced message, which is applied and never acked.
     */
    onSparLobby?: (message: SparLobbyMessage, stamp: SparLinkStamp | null, fromPeerId: string) => void;
    /** A peer's `sparAck`: its contiguous watermark on our link to it. */
    onSparAck?: (ack: SparAck, fromPeerId: string) => void;
    /** A peer joined (true) or left (false) — the lobby resends and forgets. */
    onSparLobbyPeer?: (peerId: string, joined: boolean) => void;
    onSparBetMessage?: (message: SparBetMessage, fromPeerId: string) => void;
    onSparDisconnect?: (peerId: string) => void;
    onSparArenaState?: (poolId: string, state: FloorSimState | null) => void;
    private sendSparBetAction?: (message: SparBetMessage) => void;

    sendSparBet(message: SparBetMessage): void {
        this.sendSparBetAction?.(message);
    }

    /**
     * An owner sent us their house to walk through (doc 22 §6.1). The
     * payload is UNTRUSTED: it goes through `sanitizeHomeSnapshot` before
     * anything draws it, and it never reaches a save (MP-1).
     */
    onHomeSnap?: (payload: unknown, fromPeerId: string) => void;
    /**
     * A visitor watered a flower on my plot (v2, doc 31 §2.4). Parsed before
     * it gets here; it is a request the owner may grant, never a write.
     */
    onGardenWater?: (payload: GardenWaterPayload, fromPeerId: string) => void;
    /**
     * Someone in a furnished room of the packs (`roomSync`, room-sync.ts).
     * Parsed before it gets here; for the visit only, never a write.
     * `RoomSyncService` owns this slot.
     */
    onRoomSync?: (message: RoomSyncMessage, fromPeerId: string) => void;
    /**
     * A party member sent chat (doc 23) — ChatService validates + logs it.
     * `via` is `'world'` for a line the world room carried (never Team Talk:
     * a `k: 't'` from the world is dropped here) and absent for the party
     * room, as with `onEmote`.
     */
    onChat?: (payload: ChatPayload, fromPeerId: string, via?: ArrivedVia) => void;
    /**
     * The world room's recent chat, replayed by the relay as we enter a room
     * (a join, a reconnect, a walk into another room; owner 2026-12-10):
     * earlier lines, oldest first, each with its sender's world peer id and
     * pseudonym. Only the kinds the world carries reach here; ChatService
     * validates each payload as it does a live line.
     */
    onWorldRecentChat?: (lines: readonly WorldRecentChatLine[]) => void;
    /**
     * Someone joined and asked where the party is. Answered by
     * `PartyRejoinService` from our own location + run, targeted back at
     * the asker — everyone else in the room already knows.
     */
    onWhereRequest?: (fromPeerId: string) => void;
    /** A peer told us where they are; the rejoiner follows it (doc 10 §2). */
    onWhereabouts?: (payload: PartyWhereabouts, fromPeerId: string) => void;

    // ─── Play Yard tables (doc 26 §2) ───
    /** Table host: validate an incoming table intent. */
    onTableIntent?: (envelope: TableIntentEnvelope, fromPeerId: string) => void;
    /** Everyone applies ordered table events through the pure reducer. */
    onTableEvent?: (event: TableEvent, fromPeerId: string) => void;
    /** Someone sat down at (or is still sitting at) a table. */
    onTableHello?: (payload: TableHelloPayload, fromPeerId: string) => void;
    /** Someone left a table (explicit goodbye; a disconnect uses presence). */
    onTableBye?: (payload: TableByePayload, fromPeerId: string) => void;
    /** Host answers a snapshot request (seq gap / late join). */
    onTableSnapshotRequest?: (tableId: string, fromPeerId: string) => void;
    /** Requester applies the host's authoritative table snapshot — `fromPeerId`
     *  so it can refuse one that did not come from the host (F3). */
    onTableSnapshot?: (snapshot: TableSnapshot, fromPeerId: string) => void;

    /** Stadium messages carry the transport sender, never a payload player id. */
    onRhythmMessage?: (message: RhythmMessage, fromPeerId: string) => void;
    onRhythmPeerJoin?: (peerId: string) => void;
    onRhythmPeerLeave?: (peerId: string) => void;
    onRhythmSessionLeave?: () => void;
    private sendRhythmAction?: (message: RhythmMessage, target?: string) => void;
    /**
     * The same four for the world room (doc 50 §7.1): its `rhythm` action,
     * and the world peers on the Stadium floor with us — a join is a peer's
     * first presence in the `club` room, a leave its last. Ids are WORLD
     * ids. `RHYTHM_TRANSPORT` folds both rooms into one.
     */
    onWorldRhythmMessage?: (message: RhythmMessage, fromWorldPeerId: string) => void;
    onWorldRhythmPeerJoin?: (worldPeerId: string) => void;
    onWorldRhythmPeerLeave?: (worldPeerId: string) => void;
    /** The world room itself went away (left, lost, refused or replaced). */
    onWorldRhythmSessionLeave?: () => void;

    // ─── player trade (doc 54 §1.1, §3) — the party room only, never the world ───
    /** Every parsed `trade` message, with the transport sender. `TradeSessionService` owns this slot. */
    onTradeMessage?: (message: TradeMessage, fromPeerId: string) => void;
    /** Someone joined: a reloaded partner has a new peer id, so an orphaned `give` is rebroadcast. */
    onTradePeerJoin?: (peerId: string) => void;
    /** A peer's link went: a trade with them that has not escrowed is cancelled. */
    onTradePeerLeave?: (peerId: string) => void;
    /** We left the party: every counterparty is gone at once. */
    onTradeSessionLeave?: () => void;
    private sendTradeAction?: (message: TradeMessage, to?: string) => void;

    // ─── a player's story shown to the party (doc 90 §9) — the party room only ───
    /** The host's stream (`spPhase`), parsed. `PartyStorySessionService` owns these slots. */
    onStoryPhase?: (message: StorySharePhase, fromPeerId: string) => void;
    /** A guest's answer to an offer (`spHave`), parsed. */
    onStoryHave?: (message: StoryShareHave, fromPeerId: string) => void;
    /** A story sent to us (`spPack`), read and its hash checked (`parseScenePackOffer`). */
    onStoryPack?: (message: StorySharePack, fromPeerId: string) => void;
    /** A peer's link went: a sitting it hosts is over, and it watches no more. */
    onStoryPeerLeave?: (peerId: string) => void;
    /** We left the party: every sitting is over. */
    onStorySessionLeave?: () => void;
    private sendStoryPhaseAction?: (message: StorySharePhase, to?: string) => void;
    private sendStoryHaveAction?: (message: StoryShareHave, to: string) => void;
    private sendStoryPackAction?: (message: StorySharePackWire, to: string) => void;

    // ─── the café (doc 45 §3.3) ───
    /** Every parsed `ck*` message. `RestaurantSessionService` owns this slot. */
    onKitchenMessage?: (message: KitchenMessage, fromPeerId: string) => void;
    /** A peer's connection went — the café parks their chef (§3.6). */
    onKitchenPeerLeave?: (peerId: string) => void;
    /** A peer connected — the café says hello, which unparks a returning chef. */
    onKitchenPeerJoin?: (peerId: string) => void;

    private sendIntentAction?: (payload: IntentEnvelope) => void;
    private sendEventAction?: (payload: FloorEvent) => void;
    private sendMissionPlanRequestAction?: (payload: MissionPlanRequest) => void;
    private sendMissionPlanResponseAction?: (payload: MissionPlanResponse, to: string) => void;
    private missionPlanRequestSeq = 0;
    private readonly missionPlanCollectors = new Map<
        number,
        {
            dungeonId: string;
            expected: Set<string>;
            offers: Map<string, { missions: Mission[]; cleared?: boolean; floorOffer?: FloorBoostOffer }>;
            finish: () => void;
        }
    >();
    private sendFloorHistoryRequestAction?: (payload: FloorHistoryRequest, to: string) => void;
    private sendFloorHistoryPageAction?: (payload: FloorHistoryPage, to: string) => void;
    private sendStairsVoteAction?: (payload: StairsVotePayload) => void;
    private sendStairsReadyAction?: (payload: StairsVotePayload) => void;
    private sendLateNumberAction?: (message: LateNumberMessage, to: string) => void;
    private sendPartyEscapeAction?: (payload: PartyEscapePayload) => void;
    private sendSnapshotRequestAction?: (payload: { floor: number }) => void;
    private sendSnapshotAction?: (payload: FloorSimState, to: string) => void;
    private sendEmoteAction?: (payload: { move: string }) => void;
    private sendSparLobbyAction?: (message: SparLobbyMessage, stamp: SparLinkStamp | null, to?: string) => void;
    private sendSparAckAction?: (ack: SparAck, to: string) => void;
    private sendTableIntentAction?: (payload: TableIntentEnvelope) => void;
    private sendTableEventAction?: (payload: TableEvent) => void;
    private sendTableHelloAction?: (payload: TableHelloPayload) => void;
    private sendTableByeAction?: (payload: TableByePayload) => void;
    private sendTableSnapReqAction?: (payload: TableSnapshotRequestPayload) => void;
    private sendTableSnapAction?: (payload: TableSnapshot, to: string) => void;
    private sendKitchenAction?: (message: KitchenMessage, to?: string) => void;
    private sendHomeSnapAction?: (payload: HomeSnapshot, to: string) => void;
    private sendGardenWaterAction?: (payload: GardenWaterPayload, to: string) => void;
    private sendRoomSyncAction?: (payload: RoomSyncWire, to?: string) => void;
    private sendExclusiveSetAction?: (payload: ExclusiveSetPayload, to?: string) => void;
    /** Each peer's last exclusive set (EX-1e), per room: dropped as the peer leaves. */
    private readonly exclusiveSets = new PartyExclusiveSets();
    /**
     * This player's own exclusive set as the dungeon last published it
     * (`publishExclusiveSet`), and its key. Kept across rooms: it is this
     * player's bag, and a peer who joins later is sent it.
     */
    private ownExclusiveSet: ExclusiveSetPayload = { set: [] };
    private ownExclusiveKey = '';
    private sendChatAction?: (payload: ChatPayload) => void;
    private sendWhereRequestAction?: () => void;
    private sendWhereaboutsAction?: (payload: PartyWhereabouts, to: string) => void;
    /** Chat said before anyone was reachable — see `sendChat`. */
    private pendingChat: { payload: ChatPayload; at: number }[] = [];

    async createParty(options: JoinPartyOptions = {}): Promise<string | null> {
        const code = generateShareCode();
        return (await this.joinParty(code, 'create', options)) ? code : null;
    }

    /**
     * The join the player started and is watching, armed for ONE automatic
     * retry (`JoinPartyOptions.retryOnce`); null once spent, or for a join
     * nobody asked to retry (the rejoin window has its own).
     */
    private joinRetry: { code: string; joinedBy: 'create' | 'join' } | null = null;

    /**
     * The event log says the join is stuck (`MpEventLogService.onJoinStuck`):
     * a teammate answered and no path connected (`no-route`, the `pairing`
     * failure). It can be transient: a TURN set that had not arrived when
     * the offers were built. So the join is opened afresh once (new offers,
     * a new TURN fetch, the announce schedule from its quick start), after
     * the callback that reported it has returned. A second failure is the
     * player's: the dialog's Retry.
     *
     * Relays that cannot be reached (`no-signaling`) are not retried here.
     * Trystero keeps one socket per relay for the page's life, reconnects it
     * by itself and announces again when it opens, so a new room would wait
     * on the same sockets, and would take the notice off the screen to do it.
     */
    private retryStuckJoin(why: JoinUnanswered): void {
        const retry = this.joinRetry;
        if (!retry || this.shareCode() !== retry.code || this.hasLivePeers()) return;
        this.joinRetry = null;
        const epoch = this.roomEpoch;
        this.eventLog.system('party', 'join-retry', { detail: why });
        queueMicrotask(() => {
            if (this.roomEpoch !== epoch || this.shareCode() !== retry.code || this.hasLivePeers()) return;
            void this.joinParty(retry.code, retry.joinedBy);
        });
    }

    /**
     * Open the room we are in afresh, as the player asked (Retry on a party
     * service that could not be reached): the same code, created or joined as
     * it was. False with no room to reopen, or when it did not open.
     */
    async reopenParty(options: JoinPartyOptions = {}): Promise<boolean> {
        const code = this.shareCode();
        return code === null ? false : this.joinParty(code, this.joinedBy ?? 'join', options);
    }

    async joinParty(code: string, joinedBy: 'create' | 'join' = 'join', options: JoinPartyOptions = {}): Promise<boolean> {
        // A notice the player has not acknowledged, or a ban: no room is
        // opened, and the player is shown why (`ONLINE_PLAY_GATE`).
        if (this.onlineGate.blocked()) {
            this.onlineGate.explain();
            return false;
        }
        // Armed before anything awaits: a retry opened from it passes no
        // options, so it disarms itself, and so does any other join.
        this.joinRetry = options.retryOnce ? { code, joinedBy } : null;
        // Carried across our own leave→join: `leaveParty` forgets the party
        // (that is how a proven-dead code stops being retried), but a REJOIN
        // of the SAME party still wants the tile it left from, and the ids
        // the party knew us by.
        const carried = recallParty();
        // Asked for first, so the request overlaps the goodbye below. It
        // answers within `turnCredentialsTimeoutMs` and never rejects: no
        // credentials is a STUN-only room, exactly as before TURN existed.
        // Fetch after the diagnostic attempt starts below.
        // Trystero retains a room in its namespace cache until `leave()` has
        // finished (currently at least 99 ms). Rejoining the same code before
        // that resolves returns the room that is already shutting down.
        const leaving = this.leaveParty();
        const joiningEpoch = this.roomEpoch;
        this.eventLog.beginAttempt(joinedBy);
        this.diagnosticRoomId = `party-${code}`;
        const credentials = this.turnCredentials.current();
        // The room's subscriptions take their `since` from the clock when
        // they are made, so the server's answer is waited for (bounded) when
        // it has not come yet: a reload's rejoin can get here first.
        const clockReady = clockSettled(this.clock, BALANCE.partyClockSyncWaitMs);
        // Our own peer id is in long before this; a page whose keys came late
        // must not tell the party an id it is about to change.
        const [turn] = await Promise.all([credentials, leaving, clockReady, this.self.settled()]);
        // Another join/leave won while the asynchronous Trystero goodbye (or
        // the credential request) was pending. It owns the next room; this
        // superseded call opens nothing.
        if (this.roomEpoch !== joiningEpoch) return false;
        this._refusedFull.set(null);
        // The relay list is pinned, not Trystero's derived default. See
        // `PARTY_SIGNALING_RELAYS` for why, and for the mixed-version rule.
        // TURN goes in `turnConfig`, which Trystero APPENDS to its STUN list;
        // `rtcConfig.iceServers` would replace it. Never `iceTransportPolicy:
        // 'relay'` either: ICE takes a direct route whenever one exists.
        // `rtcPolyfill` is the browser's own class, watched into the event
        // log (doc 52 §4): the only way to see a pairing that FAILS. Around
        // that, the cap on how long an offer or answer waits for its
        // candidates, and an answerer that checks no pair until its own
        // wait is over (`boundIceGathering`, see `trickleIce` below).
        const watched = this.eventLog.peerConnectionClass();
        // Outermost, the link's own upkeep: a ping that skips the game's
        // queue, one ICE restart for a relayed link, and one for a link that
        // drops, before Trystero closes it (`upkeepPeerLinks`).
        const bounded = watched && boundIceGathering(watched, {
            capMs: BALANCE.partyIceGatherCapMs,
            extendedCapMs: BALANCE.partyIceGatherExtendedCapMs,
            backstopMs: BALANCE.partyIceGatherBackstopMs,
        });
        const observed = bounded && upkeepPeerLinks(bounded, {
            restartAfterMs: BALANCE.partyIceRestartAfterMs,
            restartTimeoutMs: BALANCE.partyIceRestartTimeoutMs,
            dropRestartTimeoutMs: BALANCE.partyIceDropRestartTimeoutMs,
            dropRestartHoldMs: BALANCE.partyIceDropRestartHoldMs,
            sink: this.eventLog.linkUpkeepSink,
        });
        const testIce = this.testIceServers;
        const config: JoinRoomConfig = {
            appId: PARTY_APP_ID,
            relayConfig: { urls: [...PARTY_SIGNALING_RELAYS] },
            ...(turn && !testIce ? { turnConfig: [turnServerOf(turn)] } : {}),
            // Trystero spreads `rtcConfig` over its own, so these iceServers
            // REPLACE its STUN list: the spec's servers and nothing else.
            ...(testIce ? { rtcConfig: testIce } : {}),
            ...(observed ? { rtcPolyfill: observed } : {}),
            // The inbound size bound (audit 2026-11-01 F1). Trystero refuses an
            // offer past it from the size the sender declares, before it
            // allocates or takes a chunk, and also caps all half-received
            // transfers at once to it. `admittedOnly` is the second line.
            maxReceiveBytes: BALANCE.partyMaxInboundBytes,
            // Each offer and answer carries its candidates (it waits for
            // gathering to end, at most `BALANCE.partyIceGatherCapMs`: the
            // `boundIceGathering` in `observed`) rather than trickling them
            // after. A trickled candidate can
            // arrive after the far page's checks have connected it, and
            // Trystero drops a connected peer's signals, so that page knows
            // this one's addresses only from its checks: as peer-reflexive
            // candidates, where Chromium ranks a TURN-relayed check ABOVE a
            // direct one and then prunes the direct pair for good. The two
            // pages then send on different pairs, one of them through TURN
            // (the network matrix's rtt-150 row, e2e/network/README.md).
            trickleIce: false,
        };
        let room: Room;
        try {
            room = this.joinRoom(config, `party-${code}`, {
                onJoinError: details => {
                    if (this.roomEpoch !== joiningEpoch) return;
                    this.eventLog.pairingFailure(joinFailureCategory(details.code));
                    // No key pair, no room: Trystero has already left it.
                    if (details.code === 'identity-failed') {
                        void this.leaveParty();
                        this._unavailable.set(true);
                    }
                },
            });
        } catch (error) {
            this.eventLog.pairingFailure('unavailable');
            this.eventLog.endAttempt();
            this._unavailable.set(true);
            this._noWebRtc.set(error instanceof WebRtcUnavailableError);
            return false;
        }
        this.room = room;
        this.stopTurnWatch = this.turnCredentials.watch(fresh => {
            if (this.room !== room || testIce) return;
            applyTurnCredentials(room, config, fresh);
            this.eventLog.noteTurn(true);
        });
        this.joinedAt = Date.now();
        this.joinedBy = joinedBy;
        this.eventLog.noteSelf(this.selfId);
        this.eventLog.system('party', 'join', { detail: joinedBy });
        this.eventLog.noteTurn(turn !== null);
        this.eventLog.relaySockets(this.relaySockets);
        this.eventLog.watchRelaySockets(this.relaySockets);
        this.watchForOlderPages(`party-${code}`);
        const isCurrentRoom = (): boolean => this.room === room;
        // Every channel goes through this, so a refused peer (`MAX_PEERS`)
        // reaches no handler — including a channel added after this line.
        // `Out` is what this client sends on the channel (`PartyChannel`).
        // It is never inferred: a channel that does not declare it is
        // `never`, and nothing can be sent on it.
        const makeAction = <Out = never, In extends DataPayload = DataPayload>(name: string): PartyChannel<Out, In> =>
            this.admittedOnly<Out, In>(room, room.makeAction<In>(name), name);

        const presence = makeAction<PresencePayload>('presence');
        const rttProbe = makeAction<RttProbePayload>('rttProbe');
        const rttReply = makeAction<RttProbePayload>('rttReply');
        const runStart = makeAction<RunStartPayload>('runStart');
        // Presence is replaceable: a peer whose channel is already backed up
        // is skipped (the pacer sends the latest record again after the
        // gap), so it never queues in front of an intent or a snapshot.
        this.sendPresenceAction = payload => {
            let connections: Record<string, unknown> | null = null;
            try {
                connections = room.getPeers();
            } catch {
                connections = null;
            }
            const admitted = connections
                ? Object.fromEntries(Object.entries(connections).filter(([id]) => !this.refusedPeers.has(id)))
                : null;
            const route = admitted
                ? peersWithRoom(admitted, sendBacklogBytes, BALANCE.partyPresenceBacklogBytes)
                : null;
            if (!route || route.skipped.length === 0) {
                void presence.send(payload);
                return;
            }
            this.presenceSkips += route.skipped.length;
            mplog('presence', `held back from ${route.skipped.map(sid).join(',')}: send backlog over ${BALANCE.partyPresenceBacklogBytes} bytes`);
            this.presencePacer.retry();
            for (const target of route.clear) void presence.send(payload, { target });
        };
        this.sendRttProbeAction = (payload, to) =>
            void rttProbe.send(payload, { target: to });
        this.sendRttReplyAction = (payload, to) =>
            void rttReply.send(payload, { target: to });
        this.sendRunStartAction = (payload, to) => void (to === undefined ? runStart.send(payload) : runStart.send(payload, { target: to }));

        // The party's report tag (owner 2026-12-02): sent once to each
        // teammate as it is admitted, by whoever holds one, so two players'
        // reports of this party can be matched. Never periodic.
        const diagTag = makeAction<{ t: string }>('diagTag');
        this.sendDiagTagAction = to => {
            const tag = this.eventLog.reportTag();
            if (tag !== null) void diagTag.send({ t: tag }, { target: to });
        };
        diagTag.onMessage = payload => {
            if (!isCurrentRoom()) return;
            const tag = parseDiagTag(payload);
            if (tag !== null) this.eventLog.hearReportTag(tag);
        };

        // The party mesh (`party-mesh.ts`): which members each teammate is
        // linked to, so a pair that never connected is seen from both ends.
        const meshLinks = makeAction<MeshLinksPayload>('meshLinks');
        this.sendMeshLinksAction = payload => void meshLinks.send(payload);
        meshLinks.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const parsed = parseMeshLinks(payload);
            if (!parsed) return;
            this.meshReports.set(context.peerId, { at: Date.now(), members: parsed.members, relays: parsed.relays });
            this.refreshMeshGaps(Date.now());
        };

        // The party cap (`MAX_PEERS`): a settled member at capacity tells the
        // one arriving, and the arrival leaves. Honoured only while WE are
        // arriving — later it could only be a teammate trying to kick us.
        // The payload is empty and is never read.
        const partyFull = makeAction<Record<string, never>>('partyFull');
        partyFull.onMessage = () => {
            if (!isCurrentRoom() || !this.arriving()) return;
            this._refusedFull.set(code);
            void this.leaveParty();
        };
        /**
         * Refuse `peerId` if it is a new arrival and we are settled and full:
         * it is never admitted (no presence entry, no join callbacks, and
         * `admittedOnly` drops what it sends) and is told why. Asked by BOTH
         * ways a peer gets admitted — its `onPeerJoin` and its presence —
         * because the two ends of a link activate independently, so the
         * arrival's first heartbeat can land before our join event for it.
         */
        const refuses = (peerId: string): boolean => {
            if (this.refusedPeers.has(peerId)) return true;
            if (this.arriving() || this._peerConnections().get(peerId)?.connected) return false;
            if (!this.isFull()) return false;
            this.refusedPeers.add(peerId);
            void partyFull.send({}, { target: peerId });
            return true;
        };

        presence.onMessage = (payload, context) => {
            if (!isCurrentRoom() || refuses(context.peerId)) return;
            const parsed = parsePresence(payload);
            if (!parsed) return;
            const next = new Map(this._peers());
            next.set(context.peerId, {
                ...parsed,
                accessories: normalizeAccessoryLook(parsed.accessories),
                peerId: context.peerId, lastSeen: Date.now(),
            });
            this._peers.set(next);
            const departed = new Map(this._departedPeers());
            if (departed.delete(context.peerId)) this._departedPeers.set(departed);
            this.markPeerConnected(context.peerId);
        };

        rttProbe.onMessage = (payload, context) => {
            if (!isCurrentRoom() || !this.validRttProbe(payload)) return;
            // Echo at most once per gap per peer — a probe costs us a send,
            // and nothing obliges us to answer a flood.
            const now = Date.now();
            const last = this.lastRttReply.get(context.peerId);
            if (last !== undefined && now - last < BALANCE.partyPingReplyMinGapMs) return;
            this.lastRttReply.set(context.peerId, now);
            this.sendRttReplyAction?.({ id: payload.id }, context.peerId);
        };
        rttReply.onMessage = (payload, context) => {
            if (!isCurrentRoom() || !this.validRttProbe(payload)) return;
            const pending = this.pendingRtt.get(context.peerId);
            if (!pending || pending.id !== payload.id) return;
            this.pendingRtt.delete(context.peerId);
            const rttMs = Math.max(0, Math.round(Date.now() - pending.sentAt));
            this.queuedRtt.set(context.peerId, rttMs);
            // The probe channel is the game ping wherever it answers; this
            // one stands in only for a link without it.
            const probedAt = this.probeAnsweredAt.get(context.peerId);
            if (probedAt !== undefined && Date.now() - probedAt < BALANCE.partyPingStaleMs) return;
            this.recordRtt(context.peerId, rttMs);
        };

        runStart.onMessage = payload => {
            if (!isCurrentRoom()) return;
            const parsed = parseRunStart(payload);
            if (parsed) this.onRunStart?.(parsed);
        };

        // Co-op missions are negotiated before runStart: the starter asks
        // every connected member, then broadcasts one owner-aware union.
        const missionRequests = makeAction<MissionPlanRequest>('missionReq');
        const missionResponses = makeAction<MissionPlanResponse>('missionRsp');
        this.sendMissionPlanRequestAction = payload => void missionRequests.send(payload);
        this.sendMissionPlanResponseAction = (payload, to) =>
            void missionResponses.send(payload, { target: to });
        missionRequests.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const request = parseMissionPlanRequest(payload);
            if (!request) return;
            // Answered here, not by a scene (doc 55 ticket 4): a member in a
            // district, the café or a home answers exactly as one in the
            // square, because a silence caps the whole party (§5.1).
            void this.missionPlans
                .answer(request.dungeonId)
                .then(({ missions, cleared, floorOffer }) => {
                    if (!isCurrentRoom()) return;
                    this.sendMissionPlanResponseAction?.(
                        { ...request, missions, cleared, ...(floorOffer ? { floorOffer } : {}) },
                        context.peerId,
                    );
                })
                .catch(error =>
                    this.crashReports
                        .reportRejection('PartySessionService.missionPlanAnswer')(error),
                );
        };
        missionResponses.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const response = parseMissionPlanResponse(payload);
            if (!response) return;
            const collector = this.missionPlanCollectors.get(response.requestId);
            if (
                !collector ||
                collector.dungeonId !== response.dungeonId ||
                !collector.expected.has(context.peerId)
            ) {
                return;
            }
            collector.offers.set(context.peerId, {
                missions: response.missions,
                cleared: response.cleared,
                floorOffer: response.floorOffer,
            });
            if (collector.offers.size === collector.expected.size) collector.finish();
        };

        // Floor-host arbitration channels (doc 10 §2): intents up, events down.
        // Envelopes are plain JSON and UNTRUSTED: every one of them becomes a
        // typed value through `parse.ts` or it becomes nothing (MP-1), and
        // every one of them is delivered with the TRANSPORT's sender id.
        const intents = makeAction<IntentEnvelope & FloorPlaceField>('intent');
        const events = makeAction<FloorEvent & FloorPlaceField>('event');
        this.sendIntentAction = payload => void intents.send({ ...payload, place: this.floorPlace });
        this.sendEventAction = payload => void events.send({ ...payload, place: this.floorPlace });
        intents.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const envelope = parseIntentEnvelope(payload);
            if (envelope) this.onFloorIntent?.(envelope, context.peerId, parseFloorPlace(payload));
        };
        events.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const event = parseFloorEvent(payload);
            if (event) this.onFloorEvent?.(event, context.peerId, parseFloorPlace(payload));
        };

        // Retired presentation channels: no incoming state touches this
        // client's scene. Older builds still need a reply to avoid waiting
        // forever: an old guest hosts its own script, an old host drops us.
        const cutsceneStates = makeAction<SharedCutsceneState>('cutState');
        const cutsceneSignals = makeAction<SharedCutsceneSignal>('cutSignal');
        const cutsceneRequests = makeAction<never>('cutReq'); // heard, never sent
        cutsceneStates.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const leave = leaveLegacyCutscene(payload, context.peerId, this.selfId);
            if (leave) void cutsceneSignals.send(leave, { target: context.peerId });
        };
        cutsceneRequests.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const local = localCutsceneForLegacyPeer(payload, context.peerId);
            if (local) void cutsceneStates.send(local, { target: context.peerId });
        };
        // Unknown/retired dismissals are ignored, never applied to gameplay.
        cutsceneSignals.onMessage = () => undefined;

        // Reusable party votes: every ballot is broadcast for host handover.
        const vote = makeAction<PartyVoteMessage>(VOTE_ACTIONS.message);
        this.sendVoteAction = (message, target) => {
            if (isCurrentRoom()) void (target === undefined ? vote.send(message) : vote.send(message, { target }));
        };
        vote.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parsePartyVoteMessage(payload);
            if (message) this.onVoteMessage?.(message, context.peerId);
        };
        // Stair vote (doc 10 §3): stepping stairs opens a wait-for-party window
        const stairsVote = makeAction<StairsVotePayload>('stairsVote');
        const stairsReady = makeAction<StairsVotePayload>('stairsRdy');
        this.sendStairsVoteAction = payload => void stairsVote.send(payload);
        this.sendStairsReadyAction = payload => void stairsReady.send(payload);
        stairsVote.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const vote = parseStairsVote(payload);
            if (vote) this.onStairsVote?.(vote, context.peerId);
        };
        stairsReady.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const ready = parseStairsVote(payload);
            if (ready) this.onStairsReady?.(ready, context.peerId);
        };
        // A run number that came on the way (doc 28 §3.1.4)
        const lateNumber = makeAction<LateNumberMessage>(LATE_NUMBER_ACTION);
        this.sendLateNumberAction = (message, to) => {
            if (isCurrentRoom()) void lateNumber.send(message, { target: to });
        };
        lateNumber.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parseLateNumber(payload);
            if (message) this.onLateNumber?.(message, context.peerId);
        };
        // Escape carry (doc 10 §5): the escaper takes the floor's fallen out
        const partyEscape = makeAction<PartyEscapePayload>('pEscape');
        this.sendPartyEscapeAction = payload => {
            if (isCurrentRoom()) void partyEscape.send(payload);
        };
        partyEscape.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const escape = parsePartyEscape(payload);
            if (escape) this.onPartyEscape?.(escape, context.peerId);
        };

        // Hub move flourish (doc 08): cosmetic, fire-and-forget
        const emote = makeAction<{ move: string }>('emote');
        this.sendEmoteAction = payload => void emote.send(payload);
        emote.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const parsed = parseHubEmote(payload);
            if (parsed) this.onEmote?.(parsed.move, context.peerId);
        };

        // Sparring lobby (doc 25 §6): ready toggles up, dojoStart down
        const sparBets = makeAction<SparBetMessage>('sparBets');
        this.sendSparBetAction = message => void sparBets.send(message);
        sparBets.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parseSparBetMessage(payload);
            if (message) this.onSparBetMessage?.(message, context.peerId);
        };
        // Every lobby message is targeted and stamped `{ ep, seq }` (doc 39
        // §2.11); `rdy` and `start` keep their original channels so an older
        // peer still hears them, and the rest share `sparLobby`.
        const sparChannels = new Map(
            (['sparRdy', 'dojoStart', 'sparLobby'] as const).map(action => {
                const channel = makeAction<ReturnType<typeof encodeSparLobby>['payload']>(action);
                channel.onMessage = (payload, context) => {
                    if (!isCurrentRoom()) return;
                    const decoded = decodeSparLobby(action, payload);
                    if (decoded) this.onSparLobby?.(decoded.message, decoded.stamp, context.peerId);
                };
                return [action, channel] as const;
            }),
        );
        this.sendSparLobbyAction = (message, stamp, to) => {
            const { action, payload } = encodeSparLobby(message, stamp);
            const channel = sparChannels.get(action)!;
            if (to) void channel.send(payload, { target: to });
            else void channel.send(payload);
        };
        const sparAck = makeAction<SparAck>('sparAck');
        this.sendSparAckAction = (ack, to) =>
            void sparAck.send(ack, { target: to });
        sparAck.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const ack = parseSparAck(payload);
            if (ack) this.onSparAck?.(ack, context.peerId);
        };
        // Play Yard tables (doc 26 §2): the SAME intent-up / ordered-events-down
        // shape as the floor, on its own six channels so a table can never
        // stall behind a combat round — and named `tbl*` because Trystero
        // action ids are hard-capped at 12 bytes.
        const tableIntents = makeAction<TableIntentEnvelope>('tblIntent');
        const tableEvents = makeAction<TableEvent>('tblEvent');
        const tableHello = makeAction<TableHelloPayload>('tblHello');
        const tableBye = makeAction<TableByePayload>('tblBye');
        const tableSnapReq = makeAction<TableSnapshotRequestPayload>('tblSnapReq');
        const tableSnap = makeAction<TableSnapshot>('tblSnap');
        this.sendTableIntentAction = payload => void tableIntents.send(payload);
        this.sendTableEventAction = payload => void tableEvents.send(payload);
        this.sendTableHelloAction = payload => void tableHello.send(payload);
        this.sendTableByeAction = payload => void tableBye.send(payload);
        this.sendTableSnapReqAction = payload => void tableSnapReq.send(payload);
        this.sendTableSnapAction = (payload, to) =>
            void tableSnap.send(payload, { target: to });
        tableIntents.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const envelope = parseTableIntentEnvelope(payload);
            if (envelope) this.onTableIntent?.(envelope, context.peerId);
        };
        tableEvents.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const event = parseTableEvent(payload);
            if (event) this.onTableEvent?.(event, context.peerId);
        };
        tableHello.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const hello = parseTableHello(payload);
            if (hello) this.onTableHello?.(hello, context.peerId);
        };
        tableBye.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const bye = parseTableBye(payload);
            if (bye) this.onTableBye?.(bye, context.peerId);
        };
        tableSnapReq.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const request = parseTableSnapReq(payload);
            if (request) this.onTableSnapshotRequest?.(request.tableId, context.peerId);
        };
        tableSnap.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const snapshot = parseTableSnapshot(payload);
            if (snapshot) this.onTableSnapshot?.(snapshot, context.peerId);
        };
        // The café (doc 45 §3.3): eight `ck*` actions, beside the `tbl*` family
        // and for the same reason — a 20 Hz service must never queue behind a
        // combat round or a table move. Every payload goes through
        // `kitchen-parse.ts` (via `parseKitchenMessage`) or goes nowhere; the
        // floor's `protocol.ts` / `parse.ts` are not touched.
        const kitchenSenders = new Map<string, (payload: KitchenMessage['p'], to?: string) => void>();
        for (const action of Object.values(KITCHEN_ACTIONS)) {
            const channel = makeAction<KitchenMessage['p']>(action);
            kitchenSenders.set(action, (payload, to) =>
                to
                    ? void channel.send(payload, { target: to })
                    : void channel.send(payload),
            );
            channel.onMessage = (payload, context) => {
                if (!isCurrentRoom()) return;
                const message = parseKitchenMessage(action, payload);
                if (message) this.onKitchenMessage?.(message, context.peerId);
            };
        }
        this.sendKitchenAction = (message, to) => kitchenSenders.get(message.a)?.(message.p, to);
        const rhythm = makeAction<RhythmMessage>(RHYTHM_ACTIONS.message);
        this.sendRhythmAction = (message, target) => {
            if (!isCurrentRoom()) return;
            if (target === undefined) void rhythm.send(message);
            else void rhythm.send(message, { target });
        };
        rhythm.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parseRhythmMessage(payload);
            if (message) this.onRhythmMessage?.(message, context.peerId);
        };
        // Player trade (doc 54 §3): one action, every message targeted but
        // the post-reload `give` (see `sendTrade`). Never a world action: the
        // relay carries no trade message, by decision (§1.2).
        const trade = makeAction<TradeMessage>(TRADE_ACTIONS.message);
        this.sendTradeAction = (message, to) => {
            if (!isCurrentRoom()) return;
            if (to === undefined) void trade.send(message);
            else void trade.send(message, { target: to });
        };
        trade.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parseTradeMessage(payload);
            if (message) this.onTradeMessage?.(message, context.peerId);
        };
        // A player's story shown to the party (doc 90 §9): the host's
        // ordered stream, a guest's answer, and the story itself, once, to a
        // guest who asked for it. Party room only, never a world action.
        const storyPhase = makeAction<StorySharePhase>(STORY_SHARE_ACTIONS.phase);
        const storyHave = makeAction<StoryShareHave>(STORY_SHARE_ACTIONS.have);
        const storyPack = makeAction<StorySharePackWire>(STORY_SHARE_ACTIONS.pack);
        this.sendStoryPhaseAction = (message, to) => {
            if (!isCurrentRoom()) return;
            if (to === undefined) void storyPhase.send(message);
            else void storyPhase.send(message, { target: to });
        };
        this.sendStoryHaveAction = (message, to) => {
            if (isCurrentRoom()) void storyHave.send(message, { target: to });
        };
        this.sendStoryPackAction = (message, to) => {
            if (isCurrentRoom()) void storyPack.send(message, { target: to });
        };
        storyPhase.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parseStorySharePhase(payload);
            if (message) this.onStoryPhase?.(message, context.peerId);
        };
        storyHave.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parseStoryShareHave(payload);
            if (message) this.onStoryHave?.(message, context.peerId);
        };
        storyPack.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            // Read in full (the contract's reader and a WebCrypto hash)
            // before anything holds it; a room left meanwhile drops it.
            void parseScenePackOffer(payload).then(read => {
                if (read.ok && isCurrentRoom()) this.onStoryPack?.({ hash: read.hash, pack: read.pack }, context.peerId);
            });
        };
        // Home visiting (doc 22 §6.1): the owner sends their layout to the
        // ONE peer who walked onto their plot. Targeted like `snap`, and for
        // the same reason — a full house is tens of KB and only the visitor wants it.
        const homeSnap = makeAction<HomeSnapshot>('homeSnap');
        this.sendHomeSnapAction = (payload, to) =>
            void homeSnap.send(payload, { target: to });
        homeSnap.onMessage = (payload, context) => {
            if (isCurrentRoom()) this.onHomeSnap?.(payload, context.peerId);
        };
        // An older client's friend plot (`PLOT_DIRTY_ACTION`): dropped unread.
        makeAction<never>(PLOT_DIRTY_ACTION).onMessage = () => undefined;
        // A friend's water (v2): a visitor's request to the ONE owner whose
        // plot they stand on. Party room only.
        const gardenWater = makeAction<GardenWaterPayload>(GARDEN_WATER_ACTION);
        this.sendGardenWaterAction = (payload, to) => void gardenWater.send(payload, { target: to });
        gardenWater.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const request = parseGardenWater(payload);
            if (request) this.onGardenWater?.(request, context.peerId);
        };
        // Whoever is in the same furnished room of the packs (room-sync.ts).
        const roomSync = makeAction<RoomSyncWire>(ROOM_SYNC_ACTION);
        this.sendRoomSyncAction = (payload, to) => {
            if (!isCurrentRoom()) return;
            if (to === undefined) void roomSync.send(payload);
            else void roomSync.send(payload, { target: to });
        };
        roomSync.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parseRoomSync(payload);
            if (message) this.onRoomSync?.(message, context.peerId);
        };
        // The exclusive set (EX-1e, doc 88 §3 Co-op): broadcast on change,
        // targeted to a peer as it joins (`onPeerJoin`). Party room only:
        // the world room never makes this action.
        const exclusiveSet = makeAction<ExclusiveSetPayload>(EXCLUSIVE_SET_ACTION);
        this.sendExclusiveSetAction = (payload, to) =>
            void (to === undefined ? exclusiveSet.send(payload) : exclusiveSet.send(payload, { target: to }));
        exclusiveSet.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const message = parseExclusiveSetMessage(payload);
            if (message) this.exclusiveSets.receive(context.peerId, { set: message.set, leader: message.leader ?? null });
        };
        // Party chat (doc 23): Quick Chat phrase ids + opt-in Team Talk on
        // one action. Payloads are UNTRUSTED — ChatService's receive path
        // validates, filters and rate-shapes; this layer only transports.
        const chat = makeAction<ChatPayload, ChatPayload>('chat');
        this.sendChatAction = payload => void chat.send(payload);
        chat.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            this.onChat?.(payload, context.peerId);
        };

        // "Where is the party?" (doc 10 §2 session lifecycle). The request is
        // a broadcast because a joiner does not know who to ask; the answer
        // is targeted because only the asker is lost. Both names are inside
        // Trystero's 12-byte action-id cap.
        const whereRequests = makeAction<Record<string, never>>('whereReq');
        const whereabouts = makeAction<PartyWhereabouts>('whereAt');
        this.sendWhereRequestAction = () => void whereRequests.send({});
        this.sendWhereaboutsAction = (payload, to) =>
            void whereabouts.send(payload, { target: to });
        whereRequests.onMessage = (_payload, context) => {
            if (isCurrentRoom()) this.onWhereRequest?.(context.peerId);
        };
        whereabouts.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const parsed = parseWhereabouts(payload);
            if (parsed) this.onWhereabouts?.(parsed, context.peerId);
        };

        const historyRequests = makeAction<FloorHistoryRequest>('floorHistReq');
        const historyPages = makeAction<FloorHistoryPage>('floorHist');
        this.sendFloorHistoryRequestAction = (payload, to) =>
            void historyRequests.send(payload, { target: to });
        this.sendFloorHistoryPageAction = (payload, to) =>
            void historyPages.send(payload, { target: to });
        historyRequests.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const request = parseFloorHistoryRequest(payload);
            if (request) this.onFloorHistoryRequest?.(request, context.peerId);
        };
        historyPages.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const page = parseFloorHistoryPage(payload);
            if (page) this.onFloorHistoryPage?.(page, context.peerId);
        };

        const snapshotRequests = makeAction<{ floor: number }>('snapReq');
        const snapshots = makeAction<FloorSimState & FloorPlaceField>('snap');
        this.sendSnapshotRequestAction = payload => void snapshotRequests.send(payload);
        this.sendSnapshotAction = (payload, to) =>
            void snapshots.send({ ...payload, place: this.floorPlace }, { target: to });
        snapshotRequests.onMessage = (_payload, context) => {
            if (isCurrentRoom()) this.onSnapshotRequest?.(context.peerId);
        };
        snapshots.onMessage = (payload, context) => {
            if (!isCurrentRoom()) return;
            const snapshot = parseFloorSnapshot(payload);
            if (snapshot) this.onSnapshot?.(snapshot, context.peerId, parseFloorPlace(payload));
        };

        room.onPeerJoin = peerId => {
            if (!isCurrentRoom()) return;
            // Before the refusal: a refused link is still a link, and its
            // ICE entries so far are under a counter until named here.
            this.bindPeerConnection(room, peerId);
            if (refuses(peerId)) return;
            this.eventLog.system('party', 'peerJoin', { peer: peerId });
            this.peerConnectionRevision.update(value => value + 1);
            this.markPeerConnected(peerId);
            this.probePeer(peerId);
            this.sendDiagTagAction?.(peerId);
            // A newcomer needs our state immediately, not on the next beat
            this.broadcastPresence();
            // …and so does everyone else's mesh picture, on the next tick.
            this.meshSentKey = '';
            this.onKitchenPeerJoin?.(peerId);
            this.onRhythmPeerJoin?.(peerId);
            this.onTradePeerJoin?.(peerId);
            this.onSparLobbyPeer?.(peerId, true);
            // …and our exclusive set, which a newcomer (or a peer back from a
            // drop, whose record of it went as it left) has not heard.
            if (this.ownExclusiveSet.set.length > 0) this.sendExclusiveSetAction?.(this.ownExclusiveSet, peerId);
            // …and anything we said into an empty room now has an ear. Sent
            // AFTER presence so the receiver already knows whose line it is
            // (ChatService parks a line from an unknown peer; this keeps that
            // from being the common case rather than the fallback).
            this.flushPendingChat();
        };

        room.onPeerLeave = peerId => {
            if (!isCurrentRoom()) return;
            this.eventLog.noteConnectedPeerCount(Object.keys(room.getPeers()).filter(id => id !== peerId).length);
            this.receiveBudgets.forget(peerId);
            // A refused peer was never admitted, or was let go when it was
            // refused (`admittedOnly`), so there is nothing left to undo.
            if (this.refusedPeers.delete(peerId)) return;
            this.eventLog.system('party', 'peerLeave', { peer: peerId });
            this.forgetPeer(peerId);
        };

        this._shareCode.set(code);
        this._unavailable.set(false);
        this._noWebRtc.set(false);
        // Survive a reload (owner, 2026-09-21). Written on every join, not
        // only on a rejoin: the code a refresh needs is the one from the
        // party you were in, whichever way you got into it.
        rememberParty(code);
        const again = carried?.code === normalizeShareCode(code) ? carried : null;
        if (again?.spot) touchParty(again.spot);
        notePartyPeerId(this.selfId, again?.peerIds);
        void this.loadLocalIdentity();
        this.heartbeat = setInterval(() => {
            this.broadcastPresence();
            // Same beat, same facts: keep the remembered party alive while
            // we are playing in it, and keep the tile a dungeon rejoin aims
            // for roughly current. See `touchParty` for why it rides this
            // timer rather than every presence push.
            touchParty(
                this.localStatus.location === 'dungeon' && this.localStatus.floor >= 1
                    ? {
                          floor: this.localStatus.floor,
                          x: Math.round(this.localStatus.x),
                          y: Math.round(this.localStatus.y),
                      }
                    : null,
            );
        }, BALANCE.partyPresenceIntervalMs);
        this.rttTimer = setInterval(() => this.pingTick(), BALANCE.partyPingProbeMs);
        return true;
    }

    /**
     * Listen, for as long as this room is open, for a page of the build
     * before Trystero 0.27 announcing in it (`OlderPageWatch`): it and we can
     * never link, so `olderPageHere` is the only sign either side gets.
     */
    private watchForOlderPages(roomId: string): void {
        let watch: OlderPageWatch | null = null;
        let stopped = false;
        let forget: ReturnType<typeof setTimeout> | undefined;
        const look = (): void => {
            try {
                watch?.watch(Object.values(this.relaySockets()));
            } catch {
                // No list to read (a fake transport in a spec): nothing to hear on.
            }
        };
        const heard = (): void => {
            if (!this._olderPageHere()) this.eventLog.system('party', 'older-page');
            this._olderPageHere.set(true);
            clearTimeout(forget);
            forget = setTimeout(() => this._olderPageHere.set(false), BALANCE.partyOlderPageStaleMs);
        };
        // Trystero opens a new socket for every reconnect, so keep looking.
        const timer = setInterval(look, BALANCE.mpDiagnosticSocketPollMs);
        this.stopOlderPageWatch = () => {
            stopped = true;
            clearInterval(timer);
            clearTimeout(forget);
            watch?.stop();
            this._olderPageHere.set(false);
        };
        olderRoomTopic(PARTY_APP_ID, roomId).then(
            topic => {
                if (stopped) return;
                watch = new OlderPageWatch(topic, heard, () => this.clock.now().getTime());
                look();
            },
            // No WebCrypto: there is no topic to name, and the party goes on without.
            () => undefined,
        );
    }

    /**
     * Leave the room and forget it.
     *
     * Forgetting here (rather than only in the dialog's Leave button) is what
     * keeps a code that has been proven dead from being retried on the next
     * boot: `PartyRejoinService` gives up by calling this. `joinParty` calls
     * it first and then re-remembers, so a join never loses its own code.
     */
    async leaveParty(): Promise<void> {
        this.eventLog.endAttempt();
        forgetParty();
        const room = this.room;
        this.room = null;
        this.onVoteSessionLeave?.();
        if (room) this.eventLog.system('party', 'leave');
        this.roomEpoch += 1;
        this.stopTurnWatch?.();
        this.stopTurnWatch = undefined;
        this.stopOlderPageWatch?.();
        this.stopOlderPageWatch = undefined;
        this.peerConnectionRevision.update(value => value + 1);
        this.onSparDisconnect?.(this.selfId);
        this.onSparLobbyPeer?.(this.selfId, false);
        this.sendSparBetAction = undefined;
        if (this.heartbeat) {
            clearInterval(this.heartbeat);
            this.heartbeat = undefined;
        }
        if (this.rttTimer) {
            clearInterval(this.rttTimer);
            this.rttTimer = undefined;
        }
        this.sendPresenceAction = undefined;
        this.presencePacer.stop();
        this.sendRttProbeAction = undefined;
        this.sendRttReplyAction = undefined;
        this.sendDiagTagAction = undefined;
        this.sendMeshLinksAction = undefined;
        this.meshReports.clear();
        this.meshTracker.clear();
        this.meshSentAt = 0;
        this.meshSentKey = '';
        this._meshGaps.set([]);
        this.sendRunStartAction = undefined;
        this.sendIntentAction = undefined;
        this.sendEventAction = undefined;
        this.sendMissionPlanRequestAction = undefined;
        this.sendMissionPlanResponseAction = undefined;
        for (const collector of this.missionPlanCollectors.values()) collector.finish();
        this.missionPlanCollectors.clear();
        this.sendVoteAction = undefined;
        this.sendStairsVoteAction = undefined;
        this.sendStairsReadyAction = undefined;
        this.sendLateNumberAction = undefined;
        this.sendPartyEscapeAction = undefined;
        this.sendFloorHistoryRequestAction = undefined;
        this.sendFloorHistoryPageAction = undefined;
        this.sendSnapshotRequestAction = undefined;
        this.sendSnapshotAction = undefined;
        this.sendEmoteAction = undefined;
        this.sendSparLobbyAction = undefined;
        this.sendSparAckAction = undefined;
        this.sendTableIntentAction = undefined;
        this.sendTableEventAction = undefined;
        this.sendTableHelloAction = undefined;
        this.sendTableByeAction = undefined;
        this.sendTableSnapReqAction = undefined;
        this.sendTableSnapAction = undefined;
        this.sendKitchenAction = undefined;
        this.sendRhythmAction = undefined;
        if (room) this.onRhythmSessionLeave?.();
        this.sendTradeAction = undefined;
        if (room) this.onTradeSessionLeave?.();
        this.sendStoryPhaseAction = undefined;
        this.sendStoryHaveAction = undefined;
        this.sendStoryPackAction = undefined;
        if (room) this.onStorySessionLeave?.();
        this.sendHomeSnapAction = undefined;
        this.sendGardenWaterAction = undefined;
        this.sendRoomSyncAction = undefined;
        this.sendExclusiveSetAction = undefined;
        this.exclusiveSets.clear();
        this.sendChatAction = undefined;
        this.sendWhereRequestAction = undefined;
        this.sendWhereaboutsAction = undefined;
        // Nothing held for one party may reach the next one (doc 23's session
        // rule is the same reason ChatService wipes its log here).
        this.pendingChat = [];
        this.refusedPeers.clear();
        this.receiveBudgets.clear();
        this.pendingRtt.clear();
        this.silentTicks.clear();
        this.lastRttReply.clear();
        this.rttSamples.clear();
        this.queuedRtt.clear();
        this.probeAnsweredAt.clear();
        this.joinedAt = null;
        this.joinedBy = null;
        this._shareCode.set(null);
        this._peers.set(new Map());
        this._departedPeers.set(new Map());
        this._peerConnections.set(new Map());
        // The world stays; it just stops wearing this party's tag.
        this.sendWorldPresence();
        const previousLeave = this.roomLeave;
        this.roomLeave = (async () => {
            await previousLeave;
            try {
                await room?.leave();
            } catch {
                // Local state is already closed. A failed best-effort goodbye must
                // not prevent the replacement room from opening.
            }
        })();
        await this.roomLeave;
    }

    /**
     * Undo an admitted peer's admission: every system that seated it lets it
     * go, its presence moves to the departed list and its link reads as down.
     * Run when its link leaves, and when `admittedOnly` refuses it mid-session.
     */
    private forgetPeer(peerId: string): void {
        this.peerConnectionRevision.update(value => value + 1);
        this.onSparDisconnect?.(peerId);
        this.onSparLobbyPeer?.(peerId, false);
        this.onKitchenPeerLeave?.(peerId);
        this.onRhythmPeerLeave?.(peerId);
        this.onTradePeerLeave?.(peerId);
        this.onStoryPeerLeave?.(peerId);
        this.exclusiveSets.drop(peerId);
        const next = new Map(this._peers());
        const departed = next.get(peerId);
        if (departed) {
            const remembered = new Map(this._departedPeers());
            remembered.set(peerId, { presence: departed, leftAt: Date.now() });
            this._departedPeers.set(remembered);
        }
        next.delete(peerId);
        this._peers.set(next);
        this.onVotePeerLeave?.(peerId);
        this.pendingRtt.delete(peerId);
        this.silentTicks.delete(peerId);
        this.lastRttReply.delete(peerId);
        this.rttSamples.delete(peerId);
        this.queuedRtt.delete(peerId);
        this.probeAnsweredAt.delete(peerId);
        this.meshReports.delete(peerId);
        this.meshSentKey = '';
        const connections = new Map(this._peerConnections());
        const metric = connections.get(peerId);
        connections.set(peerId, {
            connected: false,
            connectedAt: metric?.connectedAt ?? Date.now(),
            measuredAt: metric?.measuredAt ?? null,
            rttMs: metric?.rttMs ?? null,
        });
        this._peerConnections.set(connections);
    }

    /**
     * True when the session is full: self + `MAX_PEERS` admitted, connected
     * peers. Counted off the LINKS rather than presence — an arrival whose
     * first heartbeat has not landed yet still holds its seat.
     */
    isFull(): boolean {
        let admitted = 0;
        for (const [peerId, link] of this._peerConnections()) {
            if (link.connected && !this.refusedPeers.has(peerId)) admitted += 1;
        }
        return admitted >= MAX_PEERS;
    }

    /**
     * Are WE the one arriving? A joiner, inside `partyFullRefusalWindowMs` of
     * opening the room. An arrival is the only side a `partyFull` can be true
     * of, so it is the only side that honours one — and it refuses nobody:
     * its links come up one by one, so its own count cannot tell a member who
     * got in ten seconds earlier from a ninth player, and two arrivals
     * refusing each other would both leave. A creator is never arriving; its
     * code is fresh, so it is the member who holds the cap in a new party.
     */
    private arriving(): boolean {
        return (
            this.joinedBy === 'join' &&
            this.joinedAt !== null &&
            Date.now() - this.joinedAt < BALANCE.partyFullRefusalWindowMs
        );
    }

    /**
     * Gate one action's inbound messages on admission: a peer this room
     * refused (`MAX_PEERS`) is connected at the transport but reaches no
     * handler. A Proxy over the action rather than a check in each handler,
     * so a channel added later cannot forget it.
     *
     * It is also the size gate (audit 2026-11-01 F1): a message heavier than
     * `BALANCE.partyMaxInboundBytes` reaches no handler, and its sender is
     * refused for the rest of the session, an admitted one let go as if its
     * link had left. No honest build sends one. Trystero itself refuses such
     * a transmission before it is assembled (`maxReceiveBytes` in
     * `joinParty`'s config, Trystero 0.26 and later), so over the real transport this
     * is the second line: it measures the decoded payload's JSON length, and
     * it still holds if that option is ever dropped.
     *
     * And it is the rate gate: each sender has a token bucket per channel
     * (`BALANCE.partyReceiveBudgets`, `receive-budget.ts`). A message past
     * its bucket reaches no handler and counts a strike, and
     * `partyReceiveStrikeLimit` strikes inside a minute refuse the sender the
     * same way. So a teammate flooding `snapReq` gets a few floors back, not
     * one per message, and then nothing.
     *
     * The same Proxy is where the event log hears the party room (doc 51
     * §5): every `send`, and every admitted message before its handler runs.
     * The log keeps the channel name and the payload's size, never the
     * payload.
     */
    private admittedOnly<Out, In extends DataPayload>(
        room: Room,
        action: MessageAction<In>,
        name: string,
    ): PartyChannel<Out, In> {
        const refused = this.refusedPeers;
        const budgets = this.receiveBudgets;
        const silentTicks = this.silentTicks;
        const log = this.eventLog;
        const refuse = (peerId: string, kind: 'oversize' | 'flood', detail: string): void => {
            const admitted = this._peerConnections().get(peerId)?.connected === true;
            refused.add(peerId);
            budgets.forget(peerId);
            log.system('party', kind, { peer: peerId, detail });
            if (admitted) this.forgetPeer(peerId);
        };
        const send = settledPartySend<Out, In>(action, {
            beforeSend: (payload, target) => log.send('party', name, payload, target),
            // A fake transport in a spec need not have `getPeers`.
            peers: () => (typeof room.getPeers === 'function' ? Object.keys(room.getPeers()) : null),
            onPeerFailure: (peerId, error) => this.peerSendFailed(room, name, peerId, error),
        });
        return new Proxy(action as unknown as PartyChannel<Out, In>, {
            get(target, key, receiver) {
                return key === 'send' ? send : Reflect.get(target, key, receiver);
            },
            set(target, key, value: MessageAction<In>['onMessage']) {
                if (key !== 'onMessage' || !value) return Reflect.set(target, key, value);
                const handler = value;
                const gated: MessageAction<In>['onMessage'] = (data, context) => {
                    if (refused.has(context.peerId)) return undefined;
                    silentTicks.delete(context.peerId);
                    const bytes = payloadBytes(data);
                    if (bytes !== undefined && bytes > BALANCE.partyMaxInboundBytes) {
                        refuse(context.peerId, 'oversize', `${name} bytes=${bytes}`);
                        return undefined;
                    }
                    // A drop is not logged (a flood would wash the log out);
                    // the refusal that ends one is.
                    const verdict = budgets.admit(context.peerId, name, Date.now());
                    if (verdict === 'refuse') {
                        refuse(context.peerId, 'flood', `${name} strikes=${BALANCE.partyReceiveStrikeLimit}`);
                    }
                    if (verdict !== 'deliver') return undefined;
                    log.recv('party', name, data, context.peerId, bytes);
                    return handler(data, context);
                };
                return Reflect.set(target, key, gated);
            },
        });
    }

    /**
     * One peer's party send failed (`settledPartySend`). Nothing here throws
     * back into the caller, which fired and forgot.
     *
     * A STALLED peer (PMD-ONLINE-1K: its buffer never drained, so nothing we
     * send reaches it while its link reads as up) is let go the way a lost
     * link is: its connection is closed and Trystero's own close runs, which
     * is `room.onPeerLeave` and so `forgetPeer` and the event log's link drop.
     * The party plays on without it, its row reads as disconnected, and the
     * pair can find each other again over signaling, as after any drop. One
     * stalled peer costs the others nothing: their sends settled on their own.
     *
     * A peer that already went (`gone`) is Trystero's to clean up, and a
     * refused transfer is logged; neither is an error. Anything else is a
     * fault in what we sent and is reported as one.
     */
    private peerSendFailed(room: Room, channel: string, peerId: string | null, error: unknown): void {
        const failure = classifySendFailure(error);
        if (failure === 'gone') return;
        if (failure === 'error') {
            this.crashReports.reportRejection(`party/send/${channel}`)(error);
            return;
        }
        if (failure === 'refused' || peerId === null) {
            this.eventLog.system('party', 'send-fail', { ...(peerId ? { peer: peerId } : {}), detail: `${channel} ${failure}` });
            return;
        }
        if (this.room === room) this.dropStalledPeer(room, peerId, channel);
    }

    /**
     * Close a stalled peer's connection so Trystero runs its own leave for it.
     * `RTCPeerConnection.close()` fires no state change by itself, so one is
     * dispatched: Trystero's handler reads `connectionState === 'closed'` and
     * exits the peer (`room.onPeerLeave`). If the peer is somehow still
     * listed after that, the session's own leave runs for it directly, so the
     * party is never left waiting on a peer nothing reaches.
     */
    private dropStalledPeer(room: Room, peerId: string, channel: string): void {
        const connection = (typeof room.getPeers === 'function' ? room.getPeers() : {})[peerId] as
            | (Partial<Pick<RTCPeerConnection, 'close' | 'dispatchEvent'>>)
            | undefined;
        // Already gone: an earlier send's stall, or Trystero, let it go.
        if (!connection) return;
        this.eventLog.noteSendStall(peerId, channel);
        this.closeListedPeer(room, peerId);
    }

    /**
     * The other half of a stalled peer, once a ping tick: its link reads as up
     * and NOTHING comes over it, for longer than three of its pings go
     * unanswered (`partyPingStaleMs`). Its page is frozen, or an ICE restart
     * left the link one way. Nothing we send has to back up for that, so
     * `peerSendFailed` never heard of it, and in a party of two no teammate
     * reports the gap either (`party-mesh.ts`): its last presence kept it on
     * the floor for good. The host's rounds each ran out a whole turn clock
     * for it, and a friend who ordered the floor ordered nothing more
     * (player report on the build of 2026-12-31).
     *
     * It is let go the same way: the party plays on without it, and the two
     * pages pair again over signaling once both are there. True when it went.
     *
     * A message of any kind is a word, and so is an echo on the link's own
     * probe channel, which does not wait behind a long transfer. A link a
     * teammate still reports is the mesh ladder's, which restarts it first.
     */
    private letSilentPeerGo(room: Room, peerId: string): boolean {
        const silent = (this.silentTicks.get(peerId) ?? 0) + 1;
        this.silentTicks.set(peerId, silent);
        if (silent * BALANCE.partyPingProbeMs <= BALANCE.partyPingStaleMs) return false;
        if (this._meshGaps().some(gap => gap.peerId === peerId)) return false;
        this.eventLog.noteLinkSilent(peerId);
        this.closeListedPeer(room, peerId);
        return true;
    }

    /**
     * Close the connection Trystero lists for `peerId` and run its leave (a
     * stalled peer and a silent one, above, and a half-open link in the mesh
     * check).
     */
    private closeListedPeer(room: Room, peerId: string): void {
        const connection = (typeof room.getPeers === 'function' ? room.getPeers() : {})[peerId] as
            | (Partial<Pick<RTCPeerConnection, 'close' | 'dispatchEvent'>>)
            | undefined;
        if (!connection) return;
        try {
            connection.close?.();
            connection.dispatchEvent?.(new Event('connectionstatechange'));
        }
        catch {
            // A connection that will not close is dropped below all the same.
        }
        if (this.room !== room || !(peerId in room.getPeers())) return;
        room.onPeerLeave?.(peerId);
    }

    /**
     * The world room's twin of `admittedOnly`'s logging (the world has no
     * admission of its own: the relay seats whoever it seats). Every world
     * action is made through this, so the log interleaves both rooms.
     */
    private worldLogged<Out, In extends DataPayload>(action: MessageAction<In>, name: string): PartyChannel<Out, In> {
        const log = this.eventLog;
        const send = channelSend<Out, In>(action, (payload, target) => log.send('world', name, payload, target));
        return new Proxy(action as unknown as PartyChannel<Out, In>, {
            get(target, key, receiver) {
                return key === 'send' ? send : Reflect.get(target, key, receiver);
            },
            set(target, key, value: MessageAction<In>['onMessage']) {
                if (key !== 'onMessage' || !value) return Reflect.set(target, key, value);
                const handler = value;
                const logged: MessageAction<In>['onMessage'] = (data, context) => {
                    log.recv('world', name, data, context.peerId);
                    return handler(data, context);
                };
                return Reflect.set(target, key, logged);
            },
        });
    }

    // ─── the world room (doc 50 §7, §7.1, §7.2, §7a) ───

    /**
     * Open a Zosma world room, `'auto'` (the fullest world with room) or a
     * world id, beside whatever party we are in. Replaces a world we already
     * hold. Returns false when no room could be opened at all (no world is
     * configured); a refusal or a lost socket arrives later, on `worldState`.
     *
     * Synchronous on purpose: the room is open before this returns, so a
     * rejoin that calls it before `joinParty` has the world first (§7a.6).
     */
    joinWorld(world = 'auto'): boolean {
        // As `joinParty`: closed to a player with a notice to acknowledge or a ban.
        if (this.onlineGate.blocked()) {
            this.onlineGate.explain();
            return false;
        }
        this.endWorldMove(null);
        this.closeWorld();
        // This room's ticket is asked for from here on, so it carries the name as it is now.
        this.worldNameStale = false;
        this._worldRequested.set(world);
        // The attempts are this room's; the last close code is kept until a new one is heard.
        this._worldLinkFacts.update(facts => ({ ...facts, attempts: 0 }));
        let room: WorldRoom;
        try {
            room = this.openWorldRoom(world);
        } catch {
            this.setWorldState({ state: 'lost', reason: 'unavailable' });
            return false;
        }
        this.setWorldState({ state: 'connecting' });
        this.holdWorldRoom(room, world);
        return true;
    }

    /**
     * Move to another world without giving up the seat in this one (doc 50
     * §4, "Moving between worlds"). The relay answers a second `hello` from
     * an account it already holds by choosing the new world first: a full one
     * is refused with the old connection untouched, and only a seat taken
     * ends the old one with `bye{moved}`. So the new room is opened BESIDE
     * the held one, which stays live (peers, roster, presence) until the new
     * room welcomes; then it takes the held room's place through the same
     * path a join takes. Refused or lost before `welcome`, it is closed and
     * the held world is exactly as it was; `worldMove()` says why.
     * `worldState()` stays `in` throughout, so a move never reads as an
     * outage.
     *
     * Outside a world (or before its `welcome`) there is no seat to keep, and
     * this is `joinWorld`. Opens a room, so a caller asks
     * `OnlineConsentService` first.
     */
    moveWorld(world: string): boolean {
        if (!this.worldRoom || this._worldState().state !== 'in') return this.joinWorld(world);
        if (this.onlineGate.blocked()) {
            this.onlineGate.explain();
            return false;
        }
        this.endWorldMove(null);
        if (world === this._worldId()) return true;
        let room: WorldRoom;
        try {
            room = this.openWorldRoom(world);
        } catch {
            this._worldMove.set({ to: world, state: 'failed' });
            return false;
        }
        const move = { room, to: world };
        this.worldMovePending = move;
        this.worldNameStale = false;
        this._worldMove.set({ to: world, state: 'moving' });
        this.eventLog.system('world', 'move', { detail: world });
        room.onStatus = status => {
            if (this.worldMovePending === move) this.worldMoveStatus(move, status);
        };
        // Into the same public room. Our presence follows when it lands
        // (`holdWorldRoom`), whole, since the new room has sent none yet.
        this.pointWorldRoom(room);
        return true;
    }

    /** The pending move's room spoke. Only `welcome` lands it; anything but connecting gives it up. */
    private worldMoveStatus(move: WorldMovePending, status: WorldRoomStatus): void {
        this.eventLog.system('world', 'moveStatus', {
            detail: status.state === 'closed' ? `closed ${status.reason}` : status.state,
        });
        switch (status.state) {
            case 'connecting':
                return;
            case 'open':
                this.landWorldMove(move);
                return;
            case 'closed':
                this.giveUpWorldMove(move, status.reason === 'full' ? 'full' : 'failed');
                return;
            default:
                // Lost before `welcome` (reconnecting, restarting, parked):
                // the held seat is worth more than waiting on its retries.
                this.giveUpWorldMove(move, 'failed');
        }
    }

    /**
     * A pending move that will not land. A renewal (`renewWorldName`) says
     * nothing about it: the player asked for no move, and the held world,
     * old name and all, is exactly as it was. The new name shows from the
     * next session a ticket opens (a rejoin, a move). It is not tried again
     * here, so a relay that refuses it is not asked in a loop.
     */
    private giveUpWorldMove(move: WorldMovePending, state: 'full' | 'failed'): void {
        if (move.renew) {
            this.eventLog.system('world', 'renewFailed', { detail: state });
            this.endWorldMove(this._worldMove());
            return;
        }
        this.endWorldMove({ to: move.to, state });
        // A name changed while this move was out waited for it.
        this.renewWorldNameIfSafe();
    }

    /**
     * The new world welcomed us: it takes the held room's place. The old room
     * is detached first, so its `bye{moved}` (on its way, if the relay's
     * answer to the new hello was not ahead of it) is never heard.
     */
    private landWorldMove(move: WorldMovePending): void {
        this.worldMovePending = null;
        move.room.onStatus = null;
        this.closeWorld();
        this.takeMovedRoom(move);
        this.worldStatusChanged(move.room, { state: 'open' });
    }

    /** Hold a moving room as the world, as `joinWorld` would, without a `connecting` in between. */
    private takeMovedRoom(move: WorldMovePending): void {
        // A renewal is the world already held: what the player asked for stands.
        if (!move.renew) this._worldRequested.set(move.to);
        this._worldLinkFacts.update(facts => ({ ...facts, attempts: 0 }));
        this.holdWorldRoom(move.room, move.to);
    }

    /**
     * Give up a pending move: its room closed and forgotten, the held world
     * untouched. `outcome` is what `worldMove()` reads after (null on a join
     * or a leave, which clear it).
     */
    private endWorldMove(outcome: WorldMove | null): void {
        const move = this.worldMovePending;
        this.worldMovePending = null;
        this._worldMove.set(outcome);
        if (!move) return;
        move.room.onStatus = null;
        void move.room.leave();
    }

    /**
     * Wire `room` up as THE world room (`joinWorld`, and a move that lands):
     * every action, every listener behind the epoch guard, the rejoin touch,
     * the room for our location and our presence.
     */
    private holdWorldRoom(room: WorldRoom, world: string): void {
        const epoch = ++this.worldEpoch;
        this.worldRoom = room;
        this._worldHeld.set(true);
        rememberWorld(world);
        const isCurrentWorld = (): boolean => this.worldRoom === room && this.worldEpoch === epoch;

        this.eventLog.system('world', 'join');
        // Not behind `admittedOnly` (the world has no party cap), but logged
        // the same way.
        const makeAction = <Out = never, In extends DataPayload = DataPayload>(name: string): PartyChannel<Out, In> =>
            this.worldLogged<Out, In>(room.makeAction<In>(name), name);
        const presence = makeAction<Record<string, string | number>>('presence');
        const chat = makeAction<ChatPayload, ChatPayload>('chat');
        const emote = makeAction<{ move: string }>('emote');
        const invite = makeAction<PartyInvitePayload>('pInvite');
        const inviteReply = makeAction<PartyInviteReplyPayload>('pInviteRe');
        // The Stadium (§7.1): the party's `rhythm`, flattened for the relay.
        const rhythm = makeAction<WorldPayload, WorldPayload>(RHYTHM_ACTIONS.message);
        this.sendWorldPresenceAction = payload => void presence.send(payload);
        this.sendWorldChatAction = payload => void chat.send(payload);
        this.sendWorldEmoteAction = payload => void emote.send(payload);
        this.sendPartyInviteAction = (payload, to) => void invite.send(payload, { target: to });
        this.sendPartyInviteReplyAction = (payload, to) => void inviteReply.send(payload, { target: to });
        this.sendWorldRhythmAction = (message, target) => {
            if (!isCurrentWorld()) return;
            const payload = encodeRhythmForWorld(message);
            if (target === undefined) void rhythm.send(payload);
            else void rhythm.send(payload, { target });
        };

        // A frame's presence records land together (a tick, a join): parsed
        // one by one, then ONE map copy and one signal write for the lot.
        // Per record it was a copy of the whole map per peer per tick, 30
        // copies of 30 entries ten times a second at 30 players (owner
        // 2026-12-03). Each record still goes through `parsePresence`.
        room.onPresenceBatch = (batch, at) => {
            if (!isCurrentWorld()) return;
            const current = this._worldPeers();
            let next: Map<string, PeerPresence> | null = null;
            const moves: { peerId: string; before: string | undefined; after: string | undefined }[] = [];
            for (const { peerId, record } of batch) {
                this.eventLog.recv('world', 'presence', record, peerId);
                const parsed = parsePresence(fromWorldPresence(record));
                if (!parsed) continue;
                const guildMark = parseWorldGuildMark(record[WORLD_GUILD_MARK_KEY]);
                const before = (next ?? current).get(peerId)?.location;
                next ??= new Map(current);
                next.set(peerId, {
                    ...parsed,
                    accessories: normalizeAccessoryLook(parsed.accessories),
                    ...(guildMark ? { guildMark } : {}),
                    peerId,
                    // The relay tick's place on its grid, not our receive time.
                    lastSeen: at,
                });
                if (parsed.location !== before) moves.push({ peerId, before, after: parsed.location });
            }
            if (!next) return;
            this._worldPeers.set(next);
            // On the Stadium floor from their first presence there, so the
            // join already has a name to check against the mute list.
            for (const { peerId, before, after } of moves) {
                if (after === 'club' && before !== 'club') this.onWorldRhythmPeerJoin?.(peerId);
                else if (before === 'club' && after !== 'club') this.onWorldRhythmPeerLeave?.(peerId);
            }
        };
        chat.onMessage = (payload, context) => {
            if (!isCurrentWorld()) return;
            // Only what the world carries (`worldChatKinds`): free text from
            // strangers only while the world-talk flag is on (§10.4 B), even
            // if a relay let it through.
            const kind: unknown = (payload as { k?: unknown }).k;
            if (!worldCarriesChatKind(kind)) return;
            this.onChat?.(payload, context.peerId, 'world');
        };
        emote.onMessage = (payload, context) => {
            if (!isCurrentWorld()) return;
            const parsed = parseHubEmote(payload);
            if (parsed) this.onEmote?.(parsed.move, context.peerId, 'world');
        };
        invite.onMessage = (payload, context) => {
            if (!isCurrentWorld()) return;
            const parsed = parsePartyInvite(payload);
            if (parsed) this.onPartyInvite?.(parsed, context.peerId);
        };
        inviteReply.onMessage = (payload, context) => {
            if (!isCurrentWorld()) return;
            const parsed = parsePartyInviteReply(payload);
            if (parsed) this.onPartyInviteReply?.(parsed, context.peerId);
        };
        rhythm.onMessage = (payload, context) => {
            if (!isCurrentWorld()) return;
            const message = parseRhythmMessage(decodeRhythmFromWorld(payload));
            if (message) this.onWorldRhythmMessage?.(message, context.peerId);
        };
        room.onPeerJoin = peerId => {
            if (!isCurrentWorld()) return;
            this.eventLog.system('world', 'peerJoin', { peer: peerId });
            this.sampleWorldRtt(room, peerId);
        };
        room.onPeerLeave = peerId => {
            if (!isCurrentWorld()) return;
            this.eventLog.system('world', 'peerLeave', { peer: peerId });
            const next = new Map(this._worldPeers());
            const departed = next.get(peerId);
            if (next.delete(peerId)) this._worldPeers.set(next);
            if (departed?.location === 'club') this.onWorldRhythmPeerLeave?.(peerId);
        };
        room.onRoster = roster => {
            if (isCurrentWorld()) this._worldRoster.set(roster);
        };
        room.onCafe = cafe => {
            if (isCurrentWorld()) this.setWorldCafe(cafe);
        };
        // Friends chat (doc 84 §4): routed by account, so never logged with
        // its words, and never filtered by room. A room new to us holds no
        // `friends` frame of ours yet, so nobody is online through it.
        this._worldFriendsOnline.set([]);
        room.onFriendsOnline = ids => {
            if (isCurrentWorld()) this._worldFriendsOnline.set(ids);
        };
        room.onDm = (from, payload) => {
            if (isCurrentWorld()) this.onWorldDm?.(from, payload);
        };
        room.onDmUnreachable = to => {
            if (isCurrentWorld()) this.onWorldDmUnreachable?.(to);
        };
        // The Guild channel (doc 102): the same, by Guild.
        this._worldGuildAround.set(null);
        room.onGuildAround = mates => {
            if (isCurrentWorld()) this._worldGuildAround.set(mates);
        };
        room.onGuild = (from, payload) => {
            if (isCurrentWorld()) this.onWorldGuild?.(from, payload);
        };
        room.onGuildUnheard = () => {
            if (isCurrentWorld()) this.onWorldGuildUnheard?.();
        };
        room.onRecent = lines => {
            if (!isCurrentWorld()) return;
            const carried = lines.filter(line => worldCarriesChatKind((line.d as { k?: unknown }).k));
            if (carried.length === 0) return;
            this.eventLog.system('world', 'recent', { detail: String(carried.length) });
            this.onWorldRecentChat?.(
                carried.map(line => ({ payload: line.d, fromPeerId: line.from, alias: line.alias })),
            );
        };
        room.onNotice = notice => {
            if (!isCurrentWorld()) return;
            this.eventLog.system('world', 'notice', { detail: `${notice.kind} ${notice.ms}` });
            if (notice.kind === 'restart' && this.inTownRoom()) {
                this.onWorldRestartNotice?.({ ms: notice.ms, world: room.world?.name ?? null });
            }
        };
        room.onStatus = status => {
            if (isCurrentWorld()) this.worldStatusChanged(room, status);
        };

        this.worldTouch = setInterval(
            () => rememberWorld(this._worldId() ?? world),
            BALANCE.partyPresenceIntervalMs,
        );
        this.syncWorldRoom();
        // Outside a party the identity was never read (only `joinParty` did).
        void this.loadLocalIdentity();
        this.sendWorldPresence();
    }

    /**
     * Leave the world and forget it (`pmd.world.rejoin`). The party, if any,
     * is untouched: its room, its epoch, its peers.
     */
    leaveWorld(): void {
        this.endWorldMove(null);
        forgetWorld();
        this.closeWorld();
        this.setWorldState({ state: 'off' });
    }

    /**
     * The display name changed (`PlayerAliasService.nameChanged$`), or the
     * Guild mark did (`GuildMarkService`), which the same ticket carries: open
     * a new session on the world we are in, so everyone in Zosma sees it.
     *
     * The name others see (the roster, chat, a ghost's nameplate) is the
     * relay's: it writes the world ticket's `alias` claim over every presence
     * record a session sends, and a reconnect's `resume` token carries the
     * same claim on, so it is fixed for the session. Only a session opened on
     * a NEW ticket, minted after the change, carries the new name. Until
     * this, nothing opened one, and everyone (friends included) kept seeing
     * the old name until the player happened to rejoin (Discord, 2026-12-19).
     *
     * The renewal is a world move to the world we are in (`moveWorld`'s
     * machinery, no pmd-world change): a second room opens beside the held
     * one and asks for its own ticket. The relay seats the account's newer
     * connection and ends the older one with `bye{moved}` (a full world
     * counts us once), and the new room takes the held one's place through
     * the path a move lands by. `worldState` stays `in` throughout, the
     * party is never touched, and the chat log is the service's, not the
     * room's. Others see our old peer id leave and the new one arrive under
     * the new name; the relay replays the room's recent chat to the new
     * session as it does on any join. `worldMove()` never shows it.
     *
     * Only at a safe point (`worldRenewSafe`): in a public town room, not
     * away in a dungeon, at home, on the Stadium floor (a rhythm session
     * rides the world room) or in the café (whose state the relay keys on
     * the room). Anywhere else, or while the world is connecting or a move
     * is out, it waits, and goes as soon as we stand somewhere safe. No
     * world held: nothing to do, since the next join asks for a new ticket.
     */
    renewWorldName(): void {
        if (!this.worldRoom) return;
        this.worldNameStale = true;
        this.renewWorldNameIfSafe();
    }

    /** `renewWorldName`'s renewal, if one is owed and this is a safe point; otherwise it keeps waiting. */
    private renewWorldNameIfSafe(): void {
        if (!this.worldNameStale) return;
        const world = this._worldId();
        if (!this.worldRoom || world === null || this.worldMovePending) return;
        if (this._worldState().state !== 'in' || !this.worldRenewSafe()) return;
        if (this.onlineGate.blocked()) return;
        let room: WorldRoom;
        try {
            room = this.openWorldRoom(world);
        } catch {
            this.worldNameStale = false;
            return;
        }
        this.worldNameStale = false;
        const move: WorldMovePending = { room, to: world, renew: true };
        this.worldMovePending = move;
        this.eventLog.system('world', 'renew', { detail: world });
        room.onStatus = status => {
            if (this.worldMovePending === move) this.worldMoveStatus(move, status);
        };
        this.pointWorldRoom(room);
    }

    /**
     * Where a renewal may swap the world room: a public room we stand in,
     * other than the Stadium floor and the café, whose sessions ride it.
     */
    private worldRenewSafe(): boolean {
        if (!this.inTownRoom()) return false;
        const key = worldRoomKeyFor(this.localStatus.location, this.localStatus.zoneId);
        return key !== 'club' && key !== CAFE_ROOM;
    }

    /**
     * The people to draw in one town location (§7.2): the party's `peersIn`,
     * plus every world peer there whose id is no party member's `wid`, minus
     * ourselves. The party copy wins — it is P2P, so it arrives sooner, and it
     * carries the team name a party-mate is entitled to (§9).
     */
    /**
     * What `townPeersIn` reads, as identities: while every entry is the same
     * object, its answer for any location is the same too. A town scene asks
     * for the people standing in it every frame, and keeps the last answer
     * while this holds (`DistrictScene.visiblePeersIn`).
     */
    townPeersKey(): readonly unknown[] {
        return [this._peers(), this._worldPeers(), this._worldSelfId()];
    }

    townPeersIn(location: PresenceLocation): PeerPresence[] {
        const party = this.peersIn(location);
        const worldPeers = this._worldPeers();
        if (worldPeers.size === 0) return party;
        const members = new Set(this.peers().map(peer => peer.wid).filter(wid => !!wid));
        const self = this._worldSelfId();
        const strangers = [...worldPeers.values()].filter(
            peer => peer.location === location && peer.peerId !== self && !members.has(peer.peerId),
        );
        return [...party, ...strangers];
    }

    /**
     * Is this peer id a member of our party — a party-room id, not a world
     * one? It is how a town scene tells a party-mate (never hidden, marked as
     * ours) from a stranger in `townPeersIn`'s union: membership comes from
     * the party room itself, never from a matching `pt` (§7a.3).
     */
    isPartyPeer(peerId: string): boolean {
        return this._peers().has(peerId);
    }

    /**
     * The Guild this peer wears by their name, on the relay's word: a
     * stranger's off their own record, a party-mate's off their world copy.
     * Null with no world between us.
     */
    guildMarkOf(peer: PeerPresence): TownGuildMark | null {
        const world = this.isPartyPeer(peer.peerId) ? this._worldPeers().get(peer.wid ?? '') : peer;
        return world?.guildMark ?? null;
    }

    /**
     * The world peers on the Stadium floor with us (§7.1), by world id: every
     * world peer whose presence stands in `club`, never ourselves. Null unless
     * WE stand there in a world that has welcomed us — which is also when our
     * world id is the one the Stadium knows us by (`RHYTHM_TRANSPORT`).
     */
    worldRhythmPeers(): string[] | null {
        const self = this._worldSelfId();
        if (!this.worldRoom || self === null || this.worldAwayPin || this.localStatus.location !== 'club') return null;
        return [...this._worldPeers().values()]
            .filter(peer => peer.location === 'club' && peer.peerId !== self)
            .map(peer => peer.peerId);
    }

    /**
     * Everybody else in our room of the world, by world id: the relay's own
     * record of each, a party-mate's included. Empty outside a world.
     */
    worldPeersHere(): PeerPresence[] {
        const self = this._worldSelfId();
        return [...this._worldPeers().values()].filter(peer => peer.peerId !== self);
    }

    /** A world peer's leader species, from their world presence; null when they have none here. */
    worldPeerSpecies(worldPeerId: string): string | null {
        const species = this._worldPeers().get(worldPeerId)?.species;
        return species && species !== 'Unknown' ? species : null;
    }

    /**
     * A world peer's name as this player sees it (§9): a party-mate's team
     * name, through their presence `wid` (owner, 2026-12-04: party members
     * see team names), else the pseudonym, from their world presence or
     * failing that the roster.
     */
    worldPeerName(worldPeerId: string): string | null {
        const teamName = this.peers().find(peer => peer.wid === worldPeerId)?.name.trim();
        return (
            teamName ||
            this._worldPeers().get(worldPeerId)?.name ||
            this._worldRoster().find(entry => entry.id === worldPeerId)?.alias ||
            null
        );
    }

    /**
     * Report a free-text line a world peer said to the relay (audit WORLD-03,
     * doc 50 §10.4). False when there is no world to report through, or the
     * frame did not leave (see `WorldRoom.report`). Never answered.
     */
    reportWorldLine(worldPeerId: string, line: string): boolean {
        return this.worldRoom?.report(worldPeerId, line) ?? false;
    }

    /**
     * The relay's card token for a world peer's player card (#4541, doc 50
     * §8, `WorldRoom.requestCard`): opaque, live for at most
     * `WORLD_CARD_TOKEN_TTL_S`, and the only way this client reaches a
     * stranger's account. Null when there is no world to ask through, or the
     * relay gave none (the peer is not in our room) or did not answer in time.
     */
    requestWorldCard(worldPeerId: string): Promise<string | null> {
        return this.worldRoom?.requestCard(worldPeerId) ?? Promise.resolve(null);
    }

    /**
     * Send one café request through the world room (doc 75 §2,
     * `WorldRoom.sendCafe`). False when there is no world, or the frame did
     * not leave. The relay answers with the café's next state, never a reply.
     */
    sendWorldCafe(frame: WorldCafeClientFrame): boolean {
        return this.worldRoom?.sendCafe(frame) ?? false;
    }

    /**
     * Hand the world relay the player's friends token, their "Friends can
     * message me" switch (doc 84 §4.1) and their Guild channel switch (doc
     * 102), `WorldRoom.sendFriends`. False when
     * there is no world, or the frame did not leave (not welcomed yet: the
     * next `onWorldWelcome` is the moment to send it).
     */
    sendWorldFriends(token: string, open: boolean, guild: boolean): boolean {
        return this.worldRoom?.sendFriends(token, open, guild) ?? false;
    }

    /**
     * A direct message to the friend whose account id is `toUserId` (doc 84
     * §4.1, `WorldRoom.sendDm`). False when there is no world or the frame
     * did not leave; a line the relay could not deliver comes back through
     * `onWorldDmUnreachable`.
     */
    sendWorldDm(toUserId: string, payload: ChatPayload): boolean {
        return this.worldRoom?.sendDm(toUserId, payload) ?? false;
    }

    /**
     * A line to the player's Guild (doc 102 §4, idea 3, `WorldRoom.sendGuild`).
     * False when there is no world, before its relay's first `guildAround`, or
     * when the frame did not leave; one nobody heard comes back through
     * `onWorldGuildUnheard`.
     */
    sendWorldGuild(payload: ChatPayload): boolean {
        return this.worldRoom?.sendGuild(payload) ?? false;
    }

    /**
     * Report a free-text line a friend sent in a direct message (doc 84 §4.2,
     * `report { from }`) or a guildmate said in the Guild channel (doc 102):
     * `fromUserId` is the account id their `dm` or `guild` carried. False as
     * `reportWorldLine`.
     */
    reportWorldAccount(fromUserId: string, line: string): boolean {
        return this.worldRoom?.report({ from: fromUserId }, line) ?? false;
    }

    /** The party member a world peer id belongs to (their presence `wid`), or null — chat dedupe (§7a.4). */
    partyPeerForWorldId(worldPeerId: string): string | null {
        return this.peers().find(peer => peer.wid === worldPeerId)?.peerId ?? null;
    }

    /**
     * Invite one world peer into our CURRENT party (§7a.2): the code rides a
     * targeted `pInvite` and is never broadcast. False when there is nothing
     * to invite into (no party, or only a staged one) or no world to send it
     * through; creating a party first is the caller's (`createParty()`).
     */
    sendPartyInvite(toWorldPeerId: string): boolean {
        const code = this._shareCode();
        if (code === null || code === STAGED_PARTY_CODE || !this.sendPartyInviteAction) return false;
        this.sendPartyInviteAction({ c: code, v: 1 }, toWorldPeerId);
        return true;
    }

    /** Answer one world peer's invite (§7a.2). */
    sendPartyInviteReply(toWorldPeerId: string, reply: PartyInviteReply): void {
        this.sendPartyInviteReplyAction?.({ r: reply }, toWorldPeerId);
    }

    /**
     * Put the world side away in `dungeonId` now, ahead of the scene (§7a.6):
     * a rejoin whose party is in a run follows it, and strangers should see us
     * leave for it rather than stand in the square while the follow starts.
     * Held until presence reaches the dungeon, or `BALANCE.worldAwayPinMs`.
     */
    holdWorldAway(dungeonId: string): void {
        if (!this.worldRoom) return;
        this.releaseWorldAwayPin();
        const timer = setTimeout(() => {
            if (this.worldAwayPin?.timer !== timer) return;
            this.worldAwayPin = null;
            this.syncWorldRoom();
        }, BALANCE.worldAwayPinMs);
        this.worldAwayPin = { dungeonId, timer };
        this.syncWorldRoom();
    }

    private worldStatusChanged(room: WorldRoom, status: WorldRoomStatus): void {
        this.eventLog.noteSelf(room.selfId);
        this.eventLog.system('world', 'status', {
            detail:
                status.state === 'closed' ? `closed ${status.reason}`
                : status.state === 'reconnecting' ? `reconnecting ${status.attempt}`
                : status.state,
        });
        this.noteWorldLinkFacts(room);
        switch (status.state) {
            case 'open': {
                const world = room.world;
                this._worldSelfId.set(room.selfId);
                this._worldId.set(world?.id ?? null);
                if (world) rememberWorld(world.id);
                // A move that landed: a recovery reopens the world we are in, not `'auto'`.
                if (this._worldMove()?.state === 'moving') {
                    this._worldMove.set(null);
                    if (world) this._worldRequested.set(world.id);
                }
                this.setWorldState({ state: 'in' });
                this.setWorldInPresence(room.selfId ?? '', world?.id ?? '');
                // A name changed while connecting, or while a move was out.
                this.renewWorldNameIfSafe();
                // A new relay session: it holds no `friends` frame yet.
                this.onWorldWelcome?.();
                return;
            }
            case 'connecting':
            case 'reconnecting':
            case 'parked':
                this.setWorldState({ state: 'connecting' });
                return;
            case 'restarting':
                this.setWorldState({ state: 'connecting', restarting: true });
                return;
            case 'closed': {
                const reason = status.reason;
                if (reason === 'left') return;
                const move = this.worldMovePending;
                if (move && reason === 'moved') {
                    // Our own move's `bye{moved}`, heard ahead of the new
                    // room's `welcome`: the relay only sends it once the new
                    // seat is taken, so that room is the world now. It is
                    // held at once, still connecting, and `worldState` stays
                    // `in` until it says otherwise.
                    this.worldMovePending = null;
                    move.room.onStatus = null;
                    this.closeWorld();
                    this.takeMovedRoom(move);
                    return;
                }
                // The held world is gone for another reason: the move goes with it.
                const moving = this._worldMove();
                if (moving?.state === 'moving') this.endWorldMove({ to: moving.to, state: 'failed' });
                // So does a renewal: there is no session left to renew.
                else if (this.worldMovePending?.renew) this.endWorldMove(moving);
                // The player declined the online-play notice: they chose to
                // stay offline, so the world is left and forgotten, as Leave
                // does, rather than shown as a failure.
                if (reason === 'declined') {
                    this.leaveWorld();
                    return;
                }
                this.closeWorld();
                this.setWorldState(
                    isRefusal(reason) ? { state: 'refused', reason } : { state: 'lost', reason },
                );
                return;
            }
        }
    }

    /**
     * Every `worldState` change goes through here, so the issue report's
     * transitions (`worldTransitions`) cannot miss one. A repeat of the same
     * state and reason (each reconnect attempt is `connecting` again) is not
     * a transition.
     */
    private setWorldState(next: WorldSessionState): void {
        this._worldState.set(next);
        const reason = 'reason' in next ? next.reason : next.state === 'connecting' && next.restarting ? 'restarting' : null;
        const last = this._worldTransitions().at(-1);
        if (last && last.state === next.state && last.reason === reason) return;
        const cap = BALANCE.worldAvailability.transitionCap;
        this._worldTransitions.update(list => [...list, { at: Date.now(), state: next.state, reason }].slice(-cap));
    }

    /** The room's attempts and last close code, read before a close drops the room. */
    private noteWorldLinkFacts(room: WorldRoom): void {
        const facts = room.linkFacts;
        this._worldLinkFacts.update(before => ({
            attempts: facts.attempts,
            lastCloseCode: facts.lastCloseCode ?? before.lastCloseCode,
        }));
    }

    /** Drop the world room and everything that rode it. Neither forgets it nor touches the party. */
    private closeWorld(): void {
        const room = this.worldRoom;
        if (!room) {
            this.unstageWorld();
            return;
        }
        this.worldRoom = null;
        this.worldEpoch += 1;
        this.eventLog.system('world', 'leave');
        room.onStatus = room.onRoster = room.onPeerJoin = room.onPeerLeave = null;
        room.onCafe = room.onNotice = room.onPresenceBatch = room.onRecent = null;
        room.onFriendsOnline = room.onDm = room.onDmUnreachable = null;
        room.onGuildAround = room.onGuild = room.onGuildUnheard = null;
        if (this.worldTouch) clearInterval(this.worldTouch);
        this.worldTouch = undefined;
        this.releaseWorldAwayPin();
        this.sendWorldPresenceAction = undefined;
        this.worldPresencePacer.stop();
        this.sendWorldChatAction = undefined;
        this.sendWorldEmoteAction = undefined;
        this.sendPartyInviteAction = undefined;
        this.sendPartyInviteReplyAction = undefined;
        this.sendWorldRhythmAction = undefined;
        this.dropWorldSignals();
        // After the signals: whoever hears this reads a world that is gone.
        this.onWorldRhythmSessionLeave?.();
        void room.leave();
    }

    private dropWorldSignals(): void {
        this._worldHeld.set(false);
        this._worldSelfId.set(null);
        this._worldId.set(null);
        this._worldPeers.set(new Map());
        this._worldRoster.set([]);
        this.setWorldCafe(null);
        this._worldFriendsOnline.set([]);
        this._worldGuildAround.set(null);
        this.setWorldInPresence('', '');
    }

    private setWorldCafe(cafe: WorldCafeServerFrame | null): void {
        if (cafe === null && this._worldCafe() === null) return;
        this._worldCafe.set(cafe);
        this.onWorldCafe?.(cafe);
    }

    private releaseWorldAwayPin(): void {
        if (this.worldAwayPin) clearTimeout(this.worldAwayPin.timer);
        this.worldAwayPin = null;
    }

    /**
     * Tell the party our world peer id and which world we are in (§7.2 `wid`,
     * `wld`) — at once, so the dedupe converges in one beat and the party
     * agrees on its world (`partyWorld`) as soon as we land.
     */
    private setWorldInPresence(wid: string, wld: string): void {
        if (this.localStatus.wid === wid && this.localStatus.wld === wld) return;
        this.localStatus = { ...this.localStatus, wid, wld };
        this.localPresenceRevision.update(value => value + 1);
        this.sendPresenceAction?.(this.localStatus);
    }

    /**
     * Standing in one of the world's public rooms (town, or a region map),
     * not away in a
     * dungeon nor at home. A snapshot: a caller that must hear it change
     * reads `localPresence()` too (`PartyWorldOfferService`).
     */
    inTownRoom(): boolean {
        return this.worldAwayPin === null && worldRoomKeyFor(this.localStatus.location, this.localStatus.zoneId) !== null;
    }

    /**
     * Point the world room at our presence location (§5.1): a public room by
     * name, or a region map's room by its `zoneId` (`region:<id>`); `dungeon`
     * is no room and away in the run's dungeon; `plot` and any other zone are
     * no room and no away ("at home").
     */
    private syncWorldRoom(): void {
        // The scene has caught up with a rejoin's pinned away: the run governs now.
        if (this.worldRoom && this.localStatus.location === 'dungeon') this.releaseWorldAwayPin();
        if (this.worldRoom) this.pointWorldRoom(this.worldRoom);
        // A move still connecting stands where we stand, so its `welcome` puts us there.
        if (this.worldMovePending) this.pointWorldRoom(this.worldMovePending.room);
        // A name changed away from town (a dungeon, home, the Stadium) waited for here.
        this.renewWorldNameIfSafe();
    }

    /** `syncWorldRoom` for one room: the held one, or a move's. */
    private pointWorldRoom(room: WorldRoom): void {
        const location = this.localStatus.location;
        if (location === 'dungeon') {
            room.setRoom(null, this.awayDungeonId());
        } else if (this.worldAwayPin) {
            room.setRoom(null, this.worldAwayPin.dungeonId);
        } else {
            room.setRoom(worldRoomKeyFor(location, this.localStatus.zoneId));
        }
    }

    /**
     * The dungeon we are away in, read (only read) from the run: presence
     * carries just `'dungeon'`. The pit and the raid go by their run ids; a
     * dojo bout by its arena's. `WorldRoom` drops an id the contract refuses.
     */
    private awayDungeonId(): string | undefined {
        return this.run.describeForParty(1)?.dungeonId ?? this.run.dungeon()?.id;
    }

    /**
     * Our presence as the world may see it (§6): `WORLD_PRESENCE_KEYS` only,
     * plus the party tag while we are in a party. Never `floor`, HP, stats,
     * statuses, the raid claim, a plot or `wid`, and never a Guild mark: only
     * the relay puts one on anybody.
     */
    private worldPresence(): Record<string, string | number> {
        const out: Record<string, string | number> = {};
        for (const key of WORLD_PRESENCE_KEYS) {
            if (key === WORLD_GUILD_MARK_KEY) continue;
            const value = this.localStatus[key];
            if (value !== undefined) out[key] = value;
        }
        // A region map's room and region (doc 68 §5) are public there and
        // nowhere else: a friend area's or the guild hall's `zoneId`, and a
        // town place's `placeKey`, stay with the party. Always sent, as ''
        // outside a region, because the relay merges and never deletes.
        const region = worldRegionPlace(this.localStatus);
        out['zoneId'] = region?.zoneId ?? '';
        out['placeKey'] = region?.placeKey ?? '';
        const tag = this.partyTag();
        if (tag !== null) out['pt'] = tag;
        return out;
    }

    private sendWorldPresence(): void {
        this.worldPresencePacer.noteSent();
        this.sendWorldPresenceAction?.(this.worldPresence());
    }

    /** Scene pushes live status (location/floor/HP/position); heartbeat carries it. */
    updateLocalStatus(
        patch: Partial<
            Pick<
                PresencePayload,
                | 'accessories'
                | 'location'
                | 'zoneId'
                | 'dungeonId'
                | 'placeKey'
                | 'homeOwner'
                | 'homeRoom'
                | 'floor'
                | 'hp'
                | 'maxHp'
                | 'x'
                | 'y'
                | 'dir'
                | 'hd'
                | 'mv'
                | 'inCutscene'
                | 'atk'
                | 'def'
                | 'spa'
                | 'spd'
                | 'mega'
                | 'fm'
                | 'il'
                | 'ab'
                | 'ty'
                | 'hi'
                | 'mvs'
                | 'wab'
                | 'atStairs'
                | 'level'
                | 'st'
                | 'stg'
                | 'rc'
                | 'vf'
                | 'fs'
                | 'fl'
                | 'fc'
                | 'fcs'
                | 'cs'
                | 'md'
                | 'cof'
                | 'mn'
                | 'ml'
            >
        >,
    ): void {
        const next: PresencePayload = { ...this.localStatus };
        for (const [key, value] of Object.entries(patch)) {
            if (value !== undefined) next[key] = value;
        }
        // Doc 73 §4: `hd` and `dir` always name one facing. The relay merges
        // and never deletes, so a `dir`-only patch (the dungeon's, a spawn
        // facing) must move `hd` too, or a stale heading would outrank it.
        if (patch.hd !== undefined) {
            next.hd = quantizeHeading(patch.hd);
            if (patch.dir === undefined) next.dir = headingToDir8(next.hd);
        } else if (patch.dir !== undefined && isDirection8(patch.dir)) {
            next.hd = dir8ToHeading(patch.dir);
        }
        next.accessories = normalizeAccessoryLook(next.accessories);
        if (next.location !== 'zone') next.zoneId = '';
        // Doc 69 §8.1: a dungeon id only underground, a place key only above.
        if (next.location !== 'dungeon' || !isPresenceSlug(next.dungeonId)) next.dungeonId = '';
        if (next.location === 'dungeon' || !isPresenceSlug(next.placeKey)) next.placeKey = '';
        // Leaving a run: the dungeon's last HP beat (possibly 0 after a
        // faint) and its statuses do not follow us into town, where the
        // leader is whole again — the same numbers the identity carries.
        if (this.localStatus.location === 'dungeon' && next.location !== 'dungeon') {
            this.applyTownVitals(next);
        }
        // Crossing the dungeon door swaps the body too: a Town look is
        // cosmetic, and a run shows the leader that actually fights.
        applyPresenceLook(next, this.presenceLooks, this.runLook);
        // The scenes push every tick; only a CHANGE is news, and the pacer
        // sends the latest change at most once per gap. The heartbeat keeps
        // an unchanged record alive.
        if (samePresence(this.localStatus, next)) return;
        this.localStatus = next;
        this.localPresenceRevision.update(value => value + 1);
        this.presencePacer.request();
        if (this.sendWorldPresenceAction) this.worldPresencePacer.request();
        // After the record, so arriving in a room announces where we now are
        // rather than the last record from wherever we came from.
        this.syncWorldRoom();
    }

    /**
     * Current link state to one peer (see `deriveConnection`). A measured
     * 0 ms stays distinct from "no measurement": the latter is `rttMs: null`.
     */
    connectionFor(peerId: string): PeerConnectionView {
        this._statusClock();
        return deriveConnection(this._peerConnections().get(peerId), Date.now(), this._unavailable());
    }

    /**
     * Who leads the run being entered, when it is not the save's leader: a
     * resumed Pit run plays its paused team, whoever leads in town now, and
     * teammates have to see that body. Null for every other run. The dungeon
     * says one or the other on each entry, and it is only ever drawn
     * underground, so town needs no reset.
     */
    setRunLeader(entry: PmdRosterEntry | null): void {
        this.runLook = entry ? presenceLookOf(entry) : null;
        // Through the usual path, which sends only what changed.
        this.updateLocalStatus({});
    }

    /**
     * Re-derive the IDENTITY half of presence from the save and push it now:
     * team name, leader species and coat (the Town look's outside a
     * dungeon), rank badge/tier, level, seal.
     *
     * `updateLocalStatus` deliberately cannot carry any of those — they are
     * read off the save, never patched by a caller — and `loadLocalIdentity`
     * runs at join. The name and rank re-announce themselves (the constructor
     * follows `SaveService.profileChanges`), but every later change to WHO
     * leads (the team desk's Make leader, the in-dungeon switch) has to say so
     * through here,
     * or teammates keep dressing our ghost as the species we joined with.
     * Receivers already rebuild a ghost when `species` changes
     * (`reconcileHubGhosts` and the dungeon mirror), so the re-announce is
     * the whole fix.
     *
     * A no-op outside a session. Awaiting it is optional — the next heartbeat
     * would carry the change anyway; the push here just makes it immediate.
     */
    reannounceIdentity(): Promise<void> {
        if (!this.room && !this.worldRoom) return Promise.resolve();
        return this.loadLocalIdentity();
    }

    /**
     * Stair-stepper → everyone: open the 30s wait-for-party window (doc 10
     * §3). `detour` is a `DETOUR_WIRE_CODE` — 0 for the floor's own exit.
     */
    proposeStairsVote(floor: number, detour = 0): void {
        this.sendStairsVoteAction?.({ floor, secret: detour });
    }

    /** Peer → everyone: I reached the stairs too — count me ready. */
    signalStairsReady(floor: number): void {
        this.sendStairsReadyAction?.({ floor, secret: 0 });
    }

    /** One step in agreeing on a run number that came on the way, to one member. */
    sendLateNumber(message: LateNumberMessage, toPeerId: string): void {
        this.sendLateNumberAction?.(message, toPeerId);
    }

    /** Escaper → everyone: I left floor `floor` by escape; my fallen come with me. */
    announcePartyEscape(payload: PartyEscapePayload): void {
        this.sendPartyEscapeAction?.(payload);
    }

    /** Hub flourish: my leader played a move animation — mirror it on my ghost. */
    sendEmote(moveName: string): void {
        this.sendEmoteAction?.({ move: moveName });
        this.sendWorldEmoteAction?.({ move: moveName });
    }

    /**
     * Spar lobby: one message to one peer (`to`), or to everyone. The stamp
     * comes from `SparLobbyLinks`; null sends it the way an older build did.
     */
    sendSparLobby(message: SparLobbyMessage, stamp: SparLinkStamp | null, to?: string): void {
        this.sendSparLobbyAction?.(message, stamp, to);
    }

    /** Spar lobby: tell `to` how far we have applied its link. */
    sendSparAck(ack: SparAck, to: string): void {
        this.sendSparAckAction?.(ack, to);
    }

    /**
     * Owner → one visitor: the house they walked into (doc 22 §6.1).
     * Targeted, so a party of eight does not carry seven copies of a home
     * nobody is standing in.
     */
    sendHomeSnap(snapshot: HomeSnapshot, toPeerId: string): void {
        this.sendHomeSnapAction?.(snapshot, toPeerId);
    }

    /**
     * This player's exclusive set changed (EX-1e, doc 88 §3 Co-op): the
     * dungeon's bag hook tells it here each time it works the set out, and
     * the party hears it only when it differs from the last one (so a
     * recompute that finds the same bag sends nothing). Kept when no room is
     * open, and sent to each peer as it joins.
     */
    publishExclusiveSet(set: readonly ExclusiveBagEntry[], leader: string | null): void {
        const key = `${leader ?? ''}\u0002${exclusiveSetKey(set)}`;
        if (key === this.ownExclusiveKey) return;
        this.ownExclusiveKey = key;
        this.ownExclusiveSet = leader === null ? { set: [...set] } : { set: [...set], leader };
        this.sendExclusiveSetAction?.(this.ownExclusiveSet);
    }

    /**
     * The exclusive sets of the other players on this player's run (EX-1e):
     * each peer whose presence stands in a dungeon (an absent location is an
     * older peer on a floor, `peersOnFloor`'s rule), in the same dungeon when
     * both say which, with the set it last sent. A peer in town, or one that
     * sent nothing (an older build), is not here: an empty set.
     */
    runExclusiveSets(): (PlayerExclusiveSet & { readonly peerId: string })[] {
        const sets = this.exclusiveSets.snapshot();
        if (sets.size === 0) return [];
        const mine = this.localStatus.location === 'dungeon' ? this.localStatus.dungeonId : '';
        const out: (PlayerExclusiveSet & { readonly peerId: string })[] = [];
        for (const peer of this._peers().values()) {
            const set = sets.get(peer.peerId);
            if (!set || (peer.location ?? 'dungeon') !== 'dungeon') continue;
            if (mine && peer.dungeonId && peer.dungeonId !== mine) continue;
            out.push({ peerId: peer.peerId, ...set });
        }
        return out;
    }

    /**
     * The furthest a thrown item can land from its thrower on this run: Long
     * Toss's range while any player's bag has such an item (doc 88 §8 EX-6f),
     * since a bag helps the whole party, else a throw's own.
     */
    throwReach(): number {
        const sets = [this.ownExclusiveSet.set, ...this.runExclusiveSets().map(player => player.set)];
        const longToss = sets.some(set => set.some(entry => ITEM_REGISTRY[entry.item]?.exclusive?.effect.kind === 'longToss'));
        return longToss ? BALANCE.exclusiveItems.longTossRange : BALANCE.throwRange;
    }

    /** Visitor → the live owner: I watered this flower of yours (v2). False when no party room is open. */
    sendGardenWater(payload: GardenWaterPayload, toPeerId: string): boolean {
        if (!this.sendGardenWaterAction) return false;
        this.sendGardenWaterAction(payload, toPeerId);
        return true;
    }

    /** To one peer in the same furnished room, or to the whole party. */
    sendRoomSync(message: RoomSyncMessage, toPeerId?: string): void {
        this.sendRoomSyncAction?.(packRoomSync(message), toPeerId);
    }

    /**
     * Party chat broadcast (doc 23) — ChatService owns validation/throttle.
     *
     * Held rather than dropped while the mesh is still coming up (see
     * `CHAT_HOLD_MS`). `isActive()` is true the instant `joinParty` returns,
     * but nobody is reachable yet, and a send into that gap is silent loss.
     */
    sendChat(payload: ChatPayload): void {
        // Strangers standing here hear what the world carries — Quick Chat,
        // emotes and, with the world-talk flag on, Team Talk (§10.4 B) —
        // unless the line was said to the party only (`c: 'p'`, the Team
        // channel, doc 84 §3), which never goes on the world room.
        if (payload.c !== 'p' && worldCarriesChatKind(payload.k)) {
            this.sendWorldChatAction?.(payload);
        }
        if (!this.sendChatAction) return;
        if (this.connectedPeerCount() === 0) {
            this.pendingChat.push({ payload, at: Date.now() });
            if (this.pendingChat.length > CHAT_HOLD_MAX) this.pendingChat.shift();
            return;
        }
        this.sendChatAction(payload);
    }

    /**
     * Joiner → everyone: "what are you doing?" (doc 10 §2). Answered by
     * `PartyRejoinService` on every peer that hears it.
     */
    requestWhereabouts(): void {
        this.sendWhereRequestAction?.();
    }

    /** Us → one asker: where we are, and the run to follow if we are in one. */
    sendWhereabouts(payload: PartyWhereabouts, toPeerId: string): void {
        this.sendWhereaboutsAction?.(payload, toPeerId);
    }

    /**
     * Where WE are, as presence reports it — the local half of a whereabouts
     * answer. Read rather than recomputed so the answer cannot disagree with
     * the ghost the asker is already looking at.
     */
    localWhereabouts(): { location: PresenceLocation; floor: number } {
        return { location: this.localStatus.location, floor: this.localStatus.floor };
    }

    /**
     * Is anybody actually reachable in this room right now?
     *
     * The rejoin check, and the reason it exists: a Trystero room is ad-hoc,
     * so joining a room nobody is in SUCCEEDS. `isActive()` would report a
     * dead code as a live party forever.
     */
    hasLivePeers(): boolean {
        this.peerConnectionRevision();
        return this.connectedPeerCount() > 0;
    }

    /** Who is reachable in this room right now, whether or not their presence has come. */
    livePeerIds(): string[] {
        try {
            return Object.keys(this.room?.getPeers() ?? {}).filter(id => !this.refusedPeers.has(id));
        } catch { return []; }
    }

    /** Every admitted live peer must advertise the actual party-choice protocol. */
    supportsPartyVotes(): boolean {
        return this.everyLivePeer(peer => peer?.partyVoteVersion === 1);
    }

    /**
     * Can the whole party take a shortcut (doc 105 §7)? Every admitted live
     * peer must say so (`PeerPresence.scv`): one that does not would go down
     * one floor while the others jump. A later version still counts.
     */
    supportsShortcuts(): boolean {
        return this.everyLivePeer(peer => (peer?.scv ?? 0) >= 1);
    }

    /** Can the whole party take a run number that comes on the way (`PeerPresence.lnv`)? */
    supportsLateNumber(): boolean {
        return this.everyLivePeer(peer => (peer?.lnv ?? 0) >= 1);
    }

    /**
     * Would the whole party lay the same floors in the Pit's order of the day
     * (doc 106 §5.3)? One member who would not, or whose presence has not
     * come yet, and a new run is on the main quest's order for everybody.
     */
    supportsPitOrder(): boolean {
        return this.everyLivePeer(laysOurPitOrder);
    }

    /** The same of one member, who may be told of a run that names an order. */
    peerLaysPitOrder(peerId: string): boolean {
        return laysOurPitOrder(this._peers().get(peerId));
    }

    /**
     * The members here whose game would lay other floors for a run that names
     * an order, by name. One whose presence has not come yet has no name.
     */
    namesOnOtherPitFloors(): string[] {
        return this.peers().filter(peer => !laysOurPitOrder(peer) && !this.refusedPeers.has(peer.peerId)).map(peer => peer.name);
    }

    /** Does it hold for every admitted live peer, one whose presence has not come yet included? True alone. */
    private everyLivePeer(holds: (peer: PeerPresence | undefined) => boolean): boolean {
        if (!this.isActive()) return true;
        try {
            return Object.keys(this.room?.getPeers() ?? {}).filter(id => !this.refusedPeers.has(id))
                .every(id => holds(this._peers().get(id)));
        } catch { return false; }
    }

    /** Identity of the currently owned room, for cancellable reconnect work. */
    connectionEpoch(): number {
        return this.roomEpoch;
    }

    /** Peers with a live connection — NOT `peers()`, which needs presence too. */
    private connectedPeerCount(): number {
        try {
            return Object.keys(this.room?.getPeers() ?? {}).filter(id => !this.refusedPeers.has(id))
                .length;
        } catch {
            // getPeers is Trystero's, and a fake transport in a spec need not
            // have it — treat "cannot tell" as connected so a test double
            // sees sends rather than a queue that never drains.
            return 1;
        }
    }

    /**
     * Send what was held while the room had nobody in it. Anything that has
     * been waiting longer than the window is dropped instead: a line that
     * arrives a minute late reads as a ghost of a conversation, and the
     * sender has long since seen it in their own log.
     */
    private flushPendingChat(): void {
        if (this.pendingChat.length === 0) return;
        const queue = this.pendingChat;
        this.pendingChat = [];
        const cutoff = Date.now() - CHAT_HOLD_MS;
        for (const { payload, at } of queue) {
            if (at >= cutoff) this.sendChatAction?.(payload);
        }
    }

    /** Non-host → host: submit an intent for validation (doc 10 §2). */
    sendFloorIntent(envelope: IntentEnvelope): boolean {
        if (!this.sendIntentAction) return false;
        const loss = this.testIntentLoss;
        loss.sent++;
        // A lost packet, not a refused send: the transport took it, so the
        // caller is told it went (the outbox spends a try on it, as on a real
        // loss) and the host never hears of it. `Math.random`, never the
        // gameplay stream: a drop must not move the seeded draws (`rng.ts`).
        if (loss.percent > 0 && Math.random() * 100 < loss.percent) {
            loss.dropped++;
            return true;
        }
        this.sendIntentAction(envelope);
        return true;
    }

    /** Host → everyone: broadcast validated, ordered events. */
    broadcastFloorEvents(events: FloorEvent[]): void {
        for (const event of events) {
            this.sendEventAction?.(event);
        }
    }

    requestFloorHistory(request: FloorHistoryRequest, hostId: string): void {
        this.sendFloorHistoryRequestAction?.(request, hostId);
    }

    sendFloorHistoryPage(page: FloorHistoryPage, toPeerId: string): void {
        this.sendFloorHistoryPageAction?.(page, toPeerId);
    }

    /** Ask the current floor host for an authoritative snapshot (doc 10 §4). */
    requestSnapshot(floor: number): void {
        this.sendSnapshotRequestAction?.({ floor });
    }

    /** Host → one requester: the authoritative floor state. */
    sendSnapshot(state: FloorSimState, toPeerId: string): void {
        this.sendSnapshotAction?.(state, toPeerId);
    }

    // ─── Play Yard tables (doc 26 §2) ───

    /** Anyone → table host: submit an intent for `legal()` validation. */
    sendTableIntent(envelope: TableIntentEnvelope): void {
        this.sendTableIntentAction?.(envelope);
    }

    /** Table host → everyone: broadcast validated, ordered events. */
    broadcastTableEvents(events: readonly TableEvent[]): void {
        for (const event of events) {
            this.sendTableEventAction?.(event);
        }
    }

    /** Announce presence at a table (opener, joiner, and periodic re-assert). */
    announceTable(tableId: string, gameId: string, hostId: string, seq: number): void {
        this.sendTableHelloAction?.({ tableId, gameId, hostId, seq });
    }

    /** Explicit goodbye — beats waiting out the leave grace. */
    leaveTable(tableId: string): void {
        this.sendTableByeAction?.({ tableId });
    }

    /** Ask the table host for an authoritative snapshot (seq gap / late join). */
    requestTableSnapshot(tableId: string): void {
        this.sendTableSnapReqAction?.({ tableId });
    }

    /** Table host → one requester: the authoritative table state. */
    sendTableSnapshot(snapshot: TableSnapshot, toPeerId: string): void {
        this.sendTableSnapAction?.(snapshot, toPeerId);
    }

    /** Stadium broadcast, or a targeted discovery/clock reply. */
    sendRhythm(message: RhythmMessage, target?: string): void {
        this.sendRhythmAction?.(message, target);
    }

    /** The same over the world room (§7.1); `target` is a world peer id in our room. */
    sendWorldRhythm(message: RhythmMessage, target?: string): void {
        this.sendWorldRhythmAction?.(message, target);
    }

    /**
     * One `trade` message (doc 54 §3.4): targeted at `toPeerId`. The one
     * broadcast is a `give` whose partner's peer id is gone (either side
     * reloaded), because only the holder of that trade's row can answer it;
     * any other kind without a target is refused here, so a negotiation can
     * never leak to the rest of the party. False when nothing was sent.
     */
    sendTrade(message: TradeMessage, toPeerId?: string): boolean {
        if (!this.sendTradeAction || (toPeerId === undefined && message.k !== 'give')) return false;
        this.sendTradeAction(message, toPeerId);
        return true;
    }

    /**
     * The host's stream for a story shown to the party (doc 90 §9): an
     * offer, the start, a phase or the end, to the whole party, or to one
     * peer (a phase resent to a guest that has just got the story). False
     * when there is no party room to send on.
     */
    sendStoryPhase(message: StorySharePhase, toPeerId?: string): boolean {
        if (!this.sendStoryPhaseAction) return false;
        this.sendStoryPhaseAction(message, toPeerId);
        return true;
    }

    /** A guest's answer to a story offer, to its host alone. */
    sendStoryHave(message: StoryShareHave, toPeerId: string): boolean {
        if (!this.sendStoryHaveAction) return false;
        this.sendStoryHaveAction(message, toPeerId);
        return true;
    }

    /** The story itself, its canonical JSON under its hash, to one guest who asked for it. */
    sendStoryPack(message: StorySharePackWire, toPeerId: string): boolean {
        if (!this.sendStoryPackAction) return false;
        this.sendStoryPackAction(message, toPeerId);
        return true;
    }

    /** One `ck*` message (doc 45 §3.3): broadcast, or targeted when `toPeerId` is given. */
    sendKitchen(message: KitchenMessage, toPeerId?: string): void {
        this.sendKitchenAction?.(message, toPeerId);
    }

    /** The run whose start we announced last (`broadcastRunStart`). */
    private announcedRunId: string | null = null;

    /** Has the party been told of this run's start by us? Until then it is still being put together. */
    announcedRun(runId: string | undefined): boolean {
        return runId !== undefined && runId === this.announcedRunId;
    }

    /**
     * Broadcast a shared-seed run start so the party generates identical floors.
     *
     * A resumed Pit run keeps its order whoever is in the party now (doc 106
     * §5.3). A member whose game would lay other floors for it is not told:
     * it stays in town rather than stand in another dungeon on our seed.
     */
    broadcastRunStart(
        dungeonId: string,
        runSeed: number,
        extras?: Omit<RunStartPayload, 'dungeonId' | 'runSeed'>,
    ): void {
        const payload: RunStartPayload = { dungeonId, runSeed, ...extras };
        this.announcedRunId = payload.runId ?? null;
        if (payload.pitRule === undefined || this.supportsPitOrder()) {
            this.sendRunStartAction?.(payload);
            return;
        }
        for (const peerId of this._peers().keys()) {
            if (this.peerLaysPitOrder(peerId)) this.sendRunStartAction?.(payload, peerId);
        }
    }

    /**
     * Gather each currently connected member's accepted missions and clear
     * record for one dungeon. A peer that does not answer within the bounded
     * negotiation window contributes no missions and counts as NOT having
     * cleared it (doc 55 §5.1), as does an older build's answer without
     * `cleared`; it still follows the resulting authoritative plan.
     */
    collectMissionOffers(
        dungeonId: string,
        ownMissions: Mission[],
        timeoutMs = BALANCE.partyMissionPlanWaitMs,
    ): Promise<MissionOfferCollection> {
        const expected = new Set(Object.keys(this.room?.getPeers() ?? {}));
        if (!this.sendMissionPlanRequestAction || expected.size === 0) {
            return Promise.resolve({
                offers: [{ peerId: this.selfId, missions: ownMissions }],
                membersCleared: true,
            });
        }
        const requestId = ++this.missionPlanRequestSeq;
        return new Promise(resolve => {
            const offers = new Map<string, { missions: Mission[]; cleared?: boolean; floorOffer?: FloorBoostOffer }>();
            const finish = () => {
                if (!this.missionPlanCollectors.delete(requestId)) return;
                clearTimeout(timer);
                const floorOffers = [...offers.values()].flatMap(offer => offer.floorOffer ?? []);
                resolve({
                    offers: [
                        { peerId: this.selfId, missions: ownMissions },
                        ...[...offers.entries()].map(([peerId, offer]) => ({
                            peerId,
                            missions: offer.missions,
                        })),
                    ],
                    membersCleared: everyMemberCleared(
                        expected,
                        new Map([...offers].map(([peerId, offer]) => [peerId, offer.cleared])),
                    ),
                    ...(floorOffers.length > 0 ? { floorOffers } : {}),
                });
            };
            this.missionPlanCollectors.set(requestId, { dungeonId, expected, offers, finish });
            const timer = setTimeout(finish, timeoutMs);
            this.sendMissionPlanRequestAction?.({ requestId, dungeonId });
        });
    }

    /** Peers currently on the given dungeon floor (ghost rendering). */
    peersOnFloor(floor: number): PeerPresence[] {
        return this.peers().filter(
            p => (p.location ?? 'dungeon') === 'dungeon' && p.floor === floor,
        );
    }

    /**
     * Peers standing on one outdoor map (doc 32 §6) — the general form every
     * district's ghost pass uses; x/y are scene pixels.
     *
     * 'dungeon' is deliberately answerable here too, and reads the same way
     * `peersOnFloor` does (an absent location is an older peer on a floor),
     * so no caller has to special-case the one location that predates the tag.
     */
    peersIn(location: PresenceLocation): PeerPresence[] {
        if (location === 'dungeon') {
            return this.peers().filter(p => (p.location ?? 'dungeon') === 'dungeon');
        }
        return this.peers().filter(p => p.location === location);
    }

    /**
     * Open every room from now on with these ICE servers in place of
     * Trystero's public STUN list and the account's TURN credentials, for the
     * e2e suite's two-browser specs: the loopback TURN relay with
     * `iceTransportPolicy: 'relay'` (`e2e/helpers/turn-relay.ts`), so two
     * pages on a CI runner depend on nothing about the host's network, or a
     * network-matrix topology's own STUN and TURN servers. Through
     * `__pmdTestApi.useIceServers`. Refused outside a dev build or the e2e
     * build's `environment.debugHooks`: `?debug` installs the test hooks on a
     * production build too, and a player's party must never be pointed at
     * somebody else's relay.
     */
    useTestIceServers(config: TestIceServers): void {
        if (!isDevMode() && !environment.debugHooks) {
            throw new Error('PartySessionService.useTestIceServers: debug hooks only');
        }
        this.testIceServers = {
            iceServers: config.iceServers.map(({ urls, username, credential }) => ({ urls, username, credential })),
            iceTransportPolicy: config.iceTransportPolicy ?? 'all',
        };
    }

    /**
     * Drop `percent`% of the floor intents this client sends from now on,
     * at random, after the floor sync has handed them over (doc 39 §4
     * step 9): the lossy upstream hop the outbox's resends exist for, on a
     * real party. Only the peer-to-host hop loses anything — a host applies
     * its own intents without the wire — so a client that is (or becomes)
     * the floor host drops nothing while it hosts. Through
     * `__pmdTestApi.setIntentLoss`, for `mp-two-clients.mjs --intent-loss`.
     * The tallies keep counting across rate changes, so a probe can lift
     * the loss and still read what it did. A rate above 0 is refused outside
     * a dev build or the e2e build's `environment.debugHooks` (`?debug`
     * installs the test hooks on a production build too); 0 is always
     * allowed, since it only turns the loss off.
     */
    useTestIntentLoss(percent: number): TestIntentLoss {
        if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
            throw new RangeError(`PartySessionService.useTestIntentLoss: ${percent} is not a percent from 0 to 100`);
        }
        if (percent > 0 && !isDevMode() && !environment.debugHooks) {
            throw new Error('PartySessionService.useTestIntentLoss: debug hooks only');
        }
        this.testIntentLoss.percent = percent;
        return this.testIntentLossStats();
    }

    /** What `useTestIntentLoss` is set to, and what it has dropped (a copy). */
    testIntentLossStats(): TestIntentLoss {
        return { ...this.testIntentLoss };
    }

    /** No loss and zero tallies: `__pmdTestApi.resetGame`'s clean slate. */
    resetTestIntentLoss(): void {
        this.testIntentLoss = { percent: 0, sent: 0, dropped: 0 };
    }

    /**
     * Put a peer in the room with no connection behind it — for
     * `__pmdTestApi.stagePeer` and nothing else. The Phaser parity frames
     * (doc 47 P4-1) need a teammate's name label over a ghost, and a second
     * real client would put public signalling relays in the middle of a
     * pixel diff. The presence lands in the same map a received one does, so
     * every ghost layer draws it exactly as it would a real teammate; the
     * next `leaveParty` drops it like any other, and so does `unstageParty`
     * (every `__pmdTestApi.resetGame`).
     *
     * Ghost layers only draw while a party is active, so outside one this
     * also marks the session active under `STAGED_PARTY_CODE` WITHOUT
     * joining a room: nothing is sent (every send is an unset action), and
     * nothing is remembered for a reload. A real code would put two parity
     * runs on one box into the same room — the code generator draws from
     * `Math.random`, which the capture seeds.
     */
    stagePeer(presence: PeerPresence): void {
        if (this._shareCode() === null) this._shareCode.set(STAGED_PARTY_CODE);
        const next = new Map(this._peers());
        next.set(presence.peerId, presence);
        this._peers.set(next);
    }

    /**
     * Drop a staged party (`stagePeer`) and its teammates; a real room, or a
     * real code without one yet, is left alone. `__pmdTestApi.resetGame`
     * calls it: a staged party is `isActive()`, so one left over put the next
     * test on that page in company, and the square deferred the lost child's
     * plea ("come find me when you're on your own") instead of sending the
     * save to the beach (nightly e2e run 39732264164).
     */
    unstageParty(): void {
        if (this.room || this._shareCode() !== STAGED_PARTY_CODE) return;
        this._peers.set(new Map());
        this._shareCode.set(null);
    }

    /**
     * `stagePeer`'s world twin: a STRANGER standing in a public room, with no
     * relay behind them — for `__pmdTestApi.stageWorldPeer` and nothing else.
     * The presence lands in the world-peer map a received one does, so every
     * town scene draws it through `townPeersIn` exactly as it would a real
     * one: under its pseudonym, its party tag (`pt`), and mute & hide.
     *
     * Town ghosts draw while `hasCompany()`, so outside a world this also
     * marks the world held WITHOUT opening a room: nothing is sent, nothing is
     * remembered for a reload, and `worldState()` stays as it was. The next
     * `leaveWorld` drops it like any other world peer.
     */
    stageWorldPeer(presence: PeerPresence): void {
        if (!this.worldRoom) this._worldHeld.set(true);
        const next = new Map(this._worldPeers());
        next.set(presence.peerId, presence);
        this._worldPeers.set(next);
    }

    /**
     * Drop a staged world (`stageWorldPeer`) and its strangers; a real world
     * room is left alone. `__pmdTestApi.resetGame` calls it, so a staged
     * stranger never stands in the next test's square.
     */
    unstageWorld(): void {
        if (!this.worldRoom && this._worldHeld()) this.dropWorldSignals();
    }

    /**
     * Peers standing on ONE plot (doc 22 §6.1 ghost rule): two teammates
     * visiting two different homes do not see each other, because the plot
     * they are on is part of their presence, not an assumption.
     */
    peersOnPlot(homeOwner: string): PeerPresence[] {
        return this.peers().filter(
            p => p.location === 'plot' && (p.homeOwner ?? '') === homeOwner,
        );
    }

    /**
     * Party members who have walked onto MY plot — the owner's cue to send
     * a `homeSnap` (doc 22 §6.1).
     */
    visitorsOnMyPlot(): PeerPresence[] {
        return this.peersOnPlot(this.selfId);
    }

    /** Our record to the party AND the world: the heartbeat, a newcomer's welcome, a new identity. */
    private broadcastPresence(): void {
        this.broadcastPartyPresence();
        this.sendWorldPresence();
    }

    /** Our record to the party alone (its pacer's send; the world has its own). */
    private broadcastPartyPresence(): void {
        this.presencePacer.noteSent();
        this.sendPresenceAction?.(this.localStatus);
    }

    /** Presence sends withheld from a backed-up peer this session (the connection report). */
    presenceSendsHeldBack(): number {
        return this.presenceSkips;
    }

    /**
     * The ping tick: re-derive time-based states, drop long-departed rows,
     * and send each connected peer one probe. A reply slower than the tick is
     * superseded and never counted — it reads as stale instead.
     */
    private pingTick(): void {
        const now = Date.now();
        const departed = this._departedPeers();
        if ([...departed.values()].some(entry => now - entry.leftAt >= BALANCE.partyDepartedVisibleMs)) {
            const kept = new Map(departed);
            const connections = new Map(this._peerConnections());
            for (const [peerId, entry] of departed) {
                if (now - entry.leftAt < BALANCE.partyDepartedVisibleMs) continue;
                kept.delete(peerId);
                if (!connections.get(peerId)?.connected) connections.delete(peerId);
            }
            this._departedPeers.set(kept);
            this._peerConnections.set(connections);
        }
        this._statusClock.update(value => value + 1);
        const room = this.room;
        for (const peerId of room ? Object.keys(room.getPeers()) : []) {
            if (!room || this.refusedPeers.has(peerId) || this.letSilentPeerGo(room, peerId)) continue;
            this.markPeerConnected(peerId);
            this.probePeer(peerId);
        }
        this.meshTick(now);
    }

    /**
     * The members we have a live link to: Trystero lists a connection AND
     * presence came through it inside `partyPresenceStaleMs`. A listed
     * connection that carries no presence is not a link a teammate can be
     * seen over, and is the half-open case the ladder closes.
     */
    private meshLinkedIds(now = Date.now()): Set<string> {
        let listed: string[];
        try {
            listed = Object.keys(this.room?.getPeers() ?? {});
        } catch {
            // A fake transport in a spec need not have `getPeers`.
            listed = [];
        }
        const present = this._peers();
        return new Set(listed.filter(id => {
            const presence = present.get(id);
            return !this.refusedPeers.has(id) && presence !== undefined && now - presence.lastSeen < BALANCE.partyPresenceStaleMs;
        }));
    }

    /** Our open signaling relays, as `MeshLinksPayload.r`. */
    private ownRelayMask(): number {
        try {
            return relayMask(this.relaySockets() ?? {}, PARTY_SIGNALING_RELAYS);
        } catch {
            return 0;
        }
    }

    /**
     * One mesh beat, on the ping tick (`party-mesh.ts`): tell our links who
     * we are linked to when that changed or `partyMeshAnnounceMs` passed,
     * then re-read the gaps and take the retry ladder's steps.
     */
    private meshTick(now: number): void {
        if (!this.room) return;
        const linked = this.meshLinkedIds(now);
        const present = this._peers();
        const members: MeshMember[] = [...linked].sort().map(id => {
            const presence = present.get(id);
            return { id, name: presence?.name ?? '', species: presence?.species ?? '', r: this.meshReports.get(id)?.relays ?? 0 };
        }).filter(member => member.species !== '');
        const relays = this.ownRelayMask();
        const key = `${members.map(member => `${member.id}:${member.r}`).join(',')}|${relays}`;
        if (linked.size > 0 && (key !== this.meshSentKey || now - this.meshSentAt >= BALANCE.partyMeshAnnounceMs)) {
            this.meshSentKey = key;
            this.meshSentAt = now;
            this.sendMeshLinksAction?.({ v: 1, m: members, r: relays });
        }
        const gaps = this.refreshMeshGaps(now, linked);
        const steps = this.meshTracker.update(
            now,
            gaps,
            peerId => this.listedConnection(peerId) !== undefined,
            peerId => this.selfId < peerId,
        );
        for (const step of steps) this.takeMeshStep(step, gaps, relays);
    }

    /** Re-read the gaps from the reports we hold, and publish them when they changed. */
    private refreshMeshGaps(now: number, linked = this.meshLinkedIds(now)): MeshGap[] {
        const gaps = findMeshGaps(this.selfId, linked, this.meshReports, now, BALANCE.partyMeshReportTtlMs);
        const before = this._meshGaps();
        const same = before.length === gaps.length && before.every((gap, i) => {
            const next = gaps[i];
            return gap.peerId === next.peerId && gap.name === next.name && gap.species === next.species
                && gap.via.join(',') === next.via.join(',') && gap.relays === next.relays;
        });
        if (!same) this._meshGaps.set(gaps);
        return gaps;
    }

    /** The connection Trystero lists for `peerId`, if any. */
    private listedConnection(peerId: string): RTCPeerConnection | undefined {
        try {
            return this.room?.getPeers()[peerId];
        } catch {
            return undefined;
        }
    }

    /** Carry out one step of the mesh ladder, and log it. */
    private takeMeshStep(step: MeshGapStep, gaps: readonly MeshGap[], ownRelays: number): void {
        const gap = gaps.find(entry => entry.peerId === step.peerId);
        const via = gap ? `via=${gap.via.length}` : '';
        switch (step.kind) {
            case 'open': {
                const shared = gap && gap.relays !== 0 ? ` shared-relays=${relayCount(gap.relays & ownRelays)}` : '';
                const listed = this.listedConnection(step.peerId) ? ' listed' : '';
                this.eventLog.system('party', 'mesh-gap', { peer: step.peerId, detail: `open ${via}${shared}${listed}` });
                return;
            }
            case 'wait':
                this.eventLog.system('party', 'mesh-gap', { peer: step.peerId, detail: `wait ${step.attempt} ${via}` });
                return;
            case 'restart-ice': {
                const connection = this.listedConnection(step.peerId);
                this.eventLog.system('party', 'mesh-gap', { peer: step.peerId, detail: `restart-ice ${step.attempt}` });
                void restartIceNow(connection).then(started => {
                    if (!started) this.eventLog.system('party', 'mesh-gap', { peer: step.peerId, detail: 'restart-ice unavailable' });
                });
                return;
            }
            case 'reset-link': {
                const room = this.room;
                this.eventLog.system('party', 'mesh-gap', { peer: step.peerId, detail: `reset-link ${step.attempt}` });
                if (room) this.closeListedPeer(room, step.peerId);
                return;
            }
            case 'gave-up':
                this.eventLog.system('party', 'mesh-gap', {
                    peer: step.peerId, detail: `gave-up open=${Math.round(step.openMs / 1000)}s`,
                });
                return;
            case 'healed':
                this.eventLog.system('party', 'mesh-gap', {
                    peer: step.peerId, detail: `healed open=${Math.round(step.openMs / 1000)}s attempts=${step.attempts}`,
                });
                return;
        }
    }

    private validRttProbe(payload: unknown): payload is RttProbePayload {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
        const id = (payload as { id?: unknown }).id;
        return typeof id === 'number' && Number.isSafeInteger(id) && id >= 0;
    }

    /**
     * Open (or re-open) the link record for a peer. A reconnect starts from
     * "measuring": a round trip measured on the old connection says nothing
     * about the new one.
     */
    private markPeerConnected(peerId: string): void {
        if (this._peerConnections().get(peerId)?.connected) return;
        const next = new Map(this._peerConnections());
        next.set(peerId, { connected: true, connectedAt: Date.now(), measuredAt: null, rttMs: null });
        this._peerConnections.set(next);
    }

    /**
     * What this party's links actually ride on (design doc 49 §3): the ICE
     * route per peer, the round trip at both the ICE and the app layer, how
     * long joining took and which signaling relays are open.
     *
     * Sanitized: no address, port or TURN URL leaves the stats reducer, so a
     * player can paste the result into a report as it is. A peer whose stats
     * cannot be read (a fake transport, a connection closing mid-read) reads
     * as `unknown` rather than failing the whole snapshot.
     */
    /** The connection Trystero holds for `peerId`, named in the event log (see `bindPeerConnection` there). */
    private bindPeerConnection(room: Room, peerId: string): void {
        let connection: RTCPeerConnection | undefined;
        try {
            connection = room.getPeers()[peerId];
        } catch {
            // A fake transport in a spec need not have `getPeers`.
            return;
        }
        if (connection) this.eventLog.bindPeerConnection(peerId, connection);
        this.eventLog.noteConnectedPeerCount(Object.keys(this.room?.getPeers() ?? {}).length);
    }

    async connectionDiagnostics(): Promise<PartyConnectionDiagnostics> {
        const room = this.room;
        const joinedAt = this.joinedAt;
        const epoch = this.roomEpoch;
        const connections = this._peerConnections();
        const peers: PeerDiagnostics[] = [];
        for (const [peerId, connection] of Object.entries(room?.getPeers() ?? {})) {
            let link = UNKNOWN_LINK;
            try {
                let timer: ReturnType<typeof setTimeout> | undefined;
                try {
                    const stats = await Promise.race([
                        connection.getStats(),
                        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), BALANCE.mpDiagnosticStatsTimeoutMs); }),
                    ]);
                    if (stats) link = summarizeLinkStats(stats);
                } finally { clearTimeout(timer); }
            } catch {
                // Kept as unknown (see above).
            }
            const metric = connections.get(peerId);
            peers.push({
                peerId,
                ...link,
                pingRttMs: metric?.rttMs ?? null,
                queuedPingRttMs: this.queuedRtt.get(peerId) ?? null,
                pingPath: this.probeAnsweredAt.has(peerId) ? 'probe' : this.queuedRtt.has(peerId) ? 'channel' : null,
                pingSpread: pingSpread(this.rttSamples.get(peerId) ?? []),
                connectedAfterJoinMs:
                    metric?.connected && joinedAt !== null
                        ? connectTimeMs(metric.connectedAt, joinedAt, this.eventLog.pairingStartedAt(connection))
                        : null,
            });
        }
        if (epoch !== this.roomEpoch) return this.connectionDiagnostics();
        this.eventLog.noteConnectedPeerCount(Object.keys(room?.getPeers() ?? {}).length);
        const connectedAfterJoin = peers
            .map(peer => peer.connectedAfterJoinMs)
            .filter((ms): ms is number => ms !== null);
        let sockets: Record<string, { readyState: number }> = {};
        try {
            sockets = this.relaySockets() ?? {};
        } catch {
            // Diagnostics must not throw because a relay map could not be read.
        }
        return {
            roomId: this.diagnosticRoomId,
            attempts: this.eventLog.attemptSnapshots(),
            measuredAt: new Date().toISOString(),
            joinedBy: this.joinedBy,
            firstPeerAfterJoinMs: connectedAfterJoin.length ? Math.min(...connectedAfterJoin) : null,
            relays: Object.entries(sockets).map(([url, socket]) => ({
                url,
                state: relaySocketState(socket?.readyState),
            })),
            peers,
        };
    }

    /**
     * The relay's own round trip (`WorldRoom.ping`) into the event log. The
     * world has one link, so every peer reports the same figure, and a new
     * one exists only after a request/answer pair (a `peers` frame is the
     * answer to `room`). The joins one frame seats arrive synchronously, so
     * the first asks and the rest are the same sample.
     */
    private sampleWorldRtt(room: WorldRoom, peerId: string): void {
        if (this.worldRttSampling) return;
        this.worldRttSampling = true;
        room.ping(peerId).then(
            ms => {
                this.worldRttSampling = false;
                if (this.worldRoom === room) this.eventLog.rtt('world', null, ms);
            },
            () => {
                this.worldRttSampling = false;
            },
        );
    }

    /**
     * One targeted request; the echoed id is timed locally as a full RTT.
     * Beside it, one probe on the link's own probe channel
     * (`peer-link-upkeep.ts`), which no bulk send queues in front of: when
     * it answers, it is the game ping, and the `rttProbe` echo is kept as
     * the queued figure (ticket 5337 follow-up: a 44 ms ICE round trip read
     * as a 385 ms ping, because the ping waited behind snapshots).
     */
    private probePeer(peerId: string): void {
        if (!this.sendRttProbeAction) return;
        const probe = { id: ++this.rttProbeId };
        this.pendingRtt.set(peerId, { id: probe.id, sentAt: Date.now() });
        this.sendRttProbeAction(probe, peerId);
        const room = this.room;
        let connection: unknown;
        try {
            connection = room?.getPeers()[peerId];
        } catch {
            return;
        }
        void probeRoundTrip(connection, BALANCE.partyPingProbeMs).then(ms => {
            if (ms === null || this.room !== room) return;
            this.probeAnsweredAt.set(peerId, Date.now());
            this.silentTicks.delete(peerId);
            this.recordRtt(peerId, ms);
        });
    }

    /** A round trip the player sees as the game ping: the probe's, or the queued one where there is no probe. */
    private recordRtt(peerId: string, rttMs: number): void {
        const metric = this._peerConnections().get(peerId);
        if (!metric?.connected) return;
        const samples = [...(this.rttSamples.get(peerId) ?? []), rttMs];
        this.rttSamples.set(peerId, samples.slice(-RTT_SAMPLES_KEPT));
        const next = new Map(this._peerConnections());
        next.set(peerId, { ...metric, rttMs, measuredAt: Date.now() });
        this._peerConnections.set(next);
        this.eventLog.rtt('party', peerId, rttMs);
    }

    /**
     * Town HP: the leader at full health (the roster keeps no damage between
     * runs). Separate from the identity read so a roster row this cannot
     * derive stats for still announces a name — HP just reads as unknown.
     */
    private rosterVitals(
        leader: Parameters<typeof createRosterStats>[0] | null | undefined,
    ): { hp: number; maxHp: number } | null {
        if (!leader) return null;
        try {
            const stats = createRosterStats(leader);
            return Number.isFinite(stats.maxHp) && stats.maxHp > 0
                ? { hp: stats.maxHp, maxHp: stats.maxHp }
                : null;
        } catch {
            return null;
        }
    }

    private applyTownVitals(status: PresencePayload): void {
        status.hp = this.townHp?.hp ?? 0;
        status.maxHp = this.townHp?.maxHp ?? 0;
        status.st = '';
        status.stg = '';
    }

    /** The identity fields, read off the save. `reannounceIdentity` re-runs it. */
    private async loadLocalIdentity(): Promise<void> {
        try {
            const [profile, leader] = await Promise.all([
                this.save.getProfile(),
                this.save.getLeader(),
            ]);
            // Only a save that names a Town look pays for the second read.
            const look = townLookIdOf(profile) ? (await this.save.getTownLook()).look ?? leader : leader;
            const rank = rankForRp(profile.rankPoints);
            this.townHp = this.rosterVitals(leader);
            this.presenceLooks = { dungeon: presenceLookOf(leader), town: presenceLookOf(look) };
            this.localStatus = {
                ...this.localStatus,
                name: this.aliases.teamNameForOthers(profile.teamName),
                badge: rank.badge.glyph,
                rankTier: rank.tier,
                // The leader's own level. Only the dungeon pushes this on the
                // live status beat, so outside a run it is the identity that
                // keeps a teammate's sidebar off "Lv 1".
                level: leader?.level ?? this.localStatus.level,
                // Seal state travels with the identity (doc 28 §2); the team
                // desk re-pushes it whenever the leader or its seal changes.
                vf: leader?.registered === true ? 1 : 0,
            };
            // The body: species, coat (a shiny made leader re-dresses every
            // teammate's ghost of us through the same re-push) and the forme
            // its own held stone shows in town. The Town look's in town, the
            // leader's in a dungeon; level, seal and HP stay the leader's.
            applyPresenceLook(this.localStatus, this.presenceLooks, this.runLook);
            // In a run the dungeon's own beat owns HP and statuses; a leader
            // switch re-announcing mid-floor must not heal us on their screens.
            if (this.localStatus.location !== 'dungeon') this.applyTownVitals(this.localStatus);
            this.localPresenceRevision.update(value => value + 1);
            this.broadcastPresence();
        } catch {
            /* identity stays default */
        }
    }
}

/** The presence fields that draw a body: who, and in which coat. */
type PresenceLook = Pick<PresencePayload, 'species' | 'shiny' | 'lk' | 'sp' | 'gd' | 'tm' | 'tf'>;

/** Does this member's game lay the Pit's orders as ours does (`PeerPresence.pov`)? */
function laysOurPitOrder(peer: PeerPresence | undefined): boolean {
    return peer?.pov === PIT_ORDER_VERSION;
}

/** The body for each side of the dungeon door. */
interface PresenceLooks {
    readonly dungeon: PresenceLook;
    readonly town: PresenceLook;
}

/**
 * Write the species and coat fields `status.location` calls for. A no-op
 * until the identity has been read off the save (`looks` null). `run` is the
 * run's own leader when it is not the save's (`setRunLeader`).
 */
function applyPresenceLook(
    status: PresencePayload,
    looks: PresenceLooks | null | undefined,
    run: PresenceLook | null,
): void {
    if (!looks) return;
    Object.assign(status, status.location === 'dungeon' ? (run ?? looks.dungeon) : looks.town);
}

function presenceLookOf(entry: PmdRosterEntry | undefined): PresenceLook {
    const tf = entry ? townFormeOf(entry) : '';
    return {
        species: entry?.species ?? 'Unknown',
        shiny: entry?.shiny === true ? 1 : 0,
        lk: entry?.look ?? 0,
        sp: (entry ? spotSeedOf(entry) : null) ?? 0,
        gd: presenceGenderOf(entry?.gender),
        // A Primal goes in `tf`: `tm` holds the Megas alone.
        tm: tf ? '' : (megaFormeFor(entry, 'held-stone')?.forme ?? ''),
        tf,
    };
}

/** Two presence records that would read the same on every screen. */
function samePresence(a: PresencePayload, b: PresencePayload): boolean {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
        const left = (a as unknown as Record<string, unknown>)[key];
        const right = (b as unknown as Record<string, unknown>)[key];
        if (left === right) continue;
        if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false;
        if (JSON.stringify(left) !== JSON.stringify(right)) return false;
    }
    return true;
}
