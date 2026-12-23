import { growHomeRooms } from '../../../shared/lib/home-layout/home-growth';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { isConvertedPiece } from '../../../shared/config/furniture-swaps.config';
import { MODEL_HOMES } from '../config/model-homes';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { rankForRp } from '../../dungeon/lib/progression';
import {
    boundHomeSnapshot,
    homeResidentSnap,
    normalizeVisibility,
    publishableHomeSnapshot,
    sanitizeHomeSnapshot,
} from '../../../shared/lib/home-snapshot/home-snapshot';
import type { HomeSnapshot, HomeVisibility } from '../../../shared/lib/home-snapshot/home-snapshot';
import { EXTERIOR_ID, roomsForTier, savedSize, tentRoom, yardShape } from '../../../shared/lib/home-layout/placement';
import { sanitizeBaseTerrain } from '../../../shared/config/terrain-registry';
import { homeStructureFor, sanitizeHouseId } from '../../../shared/config/home/house-registry';
import { starterHomeTheme } from '../../../shared/config/home/starter-home.config';
import type { StarterHomeTheme } from '../../../shared/config/home/starter-home.config';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { HomeResidentsService } from './home-residents.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { AppearanceService } from '../../../core/services/appearance/appearance.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { HomeDirectoryPageSchema, VisitHomeResponseSchema, pmdHome } from '@singularity/pmd-contracts';
import type { PmdHomeUpload } from '@singularity/pmd-contracts';
import type { z } from 'zod';
import type { PlayerCard, HomeDirectoryEntry as CanonicalHomeDirectoryEntry } from '@singularity/pmd-contracts';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { packsOn } from '../../../shared/config/pack-assets';

/**
 * Async home visiting — the account layer (design doc 22 §6.2, T2c).
 *
 * The server half (`pmd_home_snapshot` + the four routes) is its own
 * api-time ticket; **this client is written against it and works without
 * it**. Every read follows `RaidScheduleService`: server-preferred, local
 * fallback, `source` carried through, never throws (doc 19 §7). With the API
 * absent the directory is the three model homes and a line about a quiet
 * road — never an error dialog, never a spinner.
 *
 * Writes are gated exactly like `RescueService.request`: no session, no call.
 * A guest loses nothing they had — live visits (doc 22 §6.1) do not come
 * through here at all.
 */

/** One row of the directory — doc 19 §4's player card, plus where it came from. */
export interface HomeDirectoryEntry {
    /**
     * Visit target key: `async:<userId>` for a real player's home,
     * `model:<id>` for an authored neighbour. The prefix is what keeps a
     * rendered copy from colliding with a live peer id in presence.
     */
    key: string;
    kind: 'account' | 'model';
    /** Validated account metadata; authored neighbours have no account. */
    owner?: Readonly<PlayerCard>;
    teamName: string;
    leaderSpecies: string;
    /** Rank badge glyph — never the only carrier of meaning (WCAG 1.4.1). */
    badge: string;
    /** Rank tier 1..10, or 0 on a row published before the field existed. */
    rankTier: number;
    /** HOME tier (doc 22 §4) — the plot's size band, not the team's rank. */
    tier: number;
    updatedAt: string;
    /** Model homes only: the authored flavour line. */
    blurbKey?: string;
}

export interface HomeDirectoryPage {
    entries: HomeDirectoryEntry[];
    /** Next page token, or null at the end. Model rows are never paged. */
    cursor: string | null;
    source: 'server' | 'local';
    hasMore?: boolean;
}

export interface HomeVisitResult {
    snapshot: HomeSnapshot;
    owner: Readonly<PlayerCard>;
}

/**
 * The road sign's Friends tab and the Add friend actions (doc 19 §4) are on.
 * Accepted friends come from FriendsService, never from the public home
 * directory; a friends-only home is reached by the friend's account id.
 */
export const HOME_FRIENDS_AVAILABLE = true;

/** The authored rows, projected as directory cards. Always available. */
export function modelHomeEntries(): HomeDirectoryEntry[] {
    return MODEL_HOMES.map(home => ({
        key: `model:${home.id}`,
        kind: 'model' as const,
        teamName: home.snapshot.teamName,
        leaderSpecies: home.snapshot.leaderSpecies,
        badge: home.snapshot.badge,
        rankTier: home.snapshot.rankTier,
        tier: home.snapshot.tier,
        updatedAt: home.snapshot.updatedAt,
        blurbKey: home.blurbKey,
    }));
}

/**
 * The ORIGINAL hero's starter line (ticket #1583, part 4; #2474) — the quiz
 * starter's roster entry, followed through evolution — not whoever leads the
 * party today: the tent and the house are the body the player woke up in,
 * and a leader swap does not move house. Undefined for a hero on no starter
 * line, and for a cast that cannot be read yet (pre-quiz, a solo roster) or
 * at all: that is the plain tent and the plain house, never a failed read,
 * because the camp still has to stand.
 *
 * One reader for the plot (`HomeTerrainService`) and the snapshot builder
 * below, so the structure a visitor walks up to is the one the host stands in.
 */
export async function heroStarterTheme(story: Pick<StoryStateService, 'cast'>): Promise<StarterHomeTheme | undefined> {
    try {
        return starterHomeTheme((await story.cast())?.original.hero.species);
    } catch {
        return undefined;
    }
}

@Injectable({ providedIn: 'root' })
export class HomeService {
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly residentsService = inject(HomeResidentsService);
    private readonly appearance = inject(AppearanceService);
    private readonly story = inject(StoryStateService);
    /** The home routes, through their route definitions (`pmdRoute`). */
    private readonly http = inject(HttpClient);

    /** Last directory result, so re-opening the sign does not re-fetch. */
    readonly lastDirectory = signal<HomeDirectoryPage | null>(null);

    private lastPublishAt = 0;
    private publishTimer: ReturnType<typeof setTimeout> | null = null;

    readonly friendsAvailable = HOME_FRIENDS_AVAILABLE;

    // ─── the local house, as a snapshot ───

    /**
     * Build MY house as a visitor would see it. A pure local read: the save,
     * the roster and the profile, with no network on the path — which is why
     * a guest can host a live visit (doc 22 §6.1) and why publishing is the
     * only thing sign-in gates.
     *
     * Tier 0 is the campsite (doc 22 §3.3): no editable room, so its one
     * room is the transient `tentRoom()` — the shape the canonical contract
     * accepts for a tier-0 home, sent as it is rather than dressed up as a
     * saved `main` — and its structure is the hero's starter tent.
     */
    async buildMine(): Promise<HomeSnapshot | null> {
        const [home, profile, leader, residents] = await Promise.all([
            this.save.getHome(),
            this.save.getProfile(),
            this.save.getLeader(),
            this.residentsService.residents(),
        ]);
        const tier = home.tier ?? 0;
        const shapes = roomsForTier(tier);
        const campsite = shapes.length === 0;
        // The hero's line themes the tent at tier 0 and the house from the
        // deed on (`homeStructureFor`), so it is read at every tier.
        const heroTheme = await heroStarterTheme(this.story);
        // Each resident's saved look and its nudges (parent #7316), so a
        // live visitor sees them dressed as they stand here. The upload
        // strips them (`publishableHomeSnapshot`).
        const looks = await Promise.all(residents.map(entry => this.appearance.getLook(entry.id)));

        const saved = new Map<string, Record<string, unknown>>();
        for (const raw of growHomeRooms(tier, home.rooms)) {
            if (typeof raw?.['id'] === 'string') saved.set(raw['id'] as string, raw);
        }
        // The yard as it stands: the tier's, or the size it was bought up to (#4606).
        const yard = yardShape(tier, savedSize(saved.get(EXTERIOR_ID)));
        const rooms: RoomLayout[] = campsite ? [tentRoom()] : [
            ...shapes.map((shape, index) => {
                const id = index === 0 ? 'main' : 'ext';
                return roomFrom(saved.get(id), id, shape.w, shape.h);
            }),
            roomFrom(saved.get(EXTERIOR_ID), EXTERIOR_ID, yard.w, yard.h),
        ];

        const rank = rankForRp(profile.rankPoints);
        // Fetched here: this service is part of start-up, and the rooms' planner is not.
        const pack = packsOn() && (await import('../view-3d/rooms/pack-home-visit')).savedHomeForVisitors(home.placed, BALANCE.packHomeRoomsByTier[tier]);
        const draft: HomeSnapshot = {
            tier,
            // The ground and the structure ride the snapshot (doc 33 §3, W5a):
            // a visitor walks into the camp the owner picked, not into
            // whichever one this client happens to be standing on.
            //
            // The structure is the one STANDING, resolved for the tier, not the
            // raw pick — so a tent-family id (ticket #1583, part 4) is what a
            // visitor's `houseForTier` reads back at tier 0, and a hero
            // house's id (#2474) from tier 1. It picks the 3D model; 2D draws
            // the plain tent and house for everyone (`drawableHouse`). It is
            // the HOST's hero that picks it; the visitor's client only ever
            // reads this id back, and an older one clamps it to the house.
            terrain: sanitizeBaseTerrain(home.terrain),
            house: homeStructureFor(sanitizeHouseId(home.house), tier, heroTheme).id,
            rooms,
            residents: residents.map((entry, index) => homeResidentSnap(entry, looks[index].ids, looks[index].fit)),
            teamName: profile.teamName,
            leaderSpecies: leader?.species ?? 'Unknown',
            badge: rank.badge.glyph,
            rankTier: rank.tier,
            visibility: normalizeVisibility(home.visibility),
            updatedAt: home.updatedAt ?? '',
            ...(pack && { pack }),
        };
        // Through the same gate a peer's payload goes through: one shape
        // check, one set of caps, and the send path stays a plain JSON write.
        //
        // A refusal returns null rather than falling back to the raw draft.
        // This is OUR house, so it is not a trust boundary — but it is the
        // payload other people receive, and "a corrupt local doc could ship
        // junk to a peer" is not a sentence worth being true to save a line.
        const clean = sanitizeHomeSnapshot(draft);
        return clean ? boundHomeSnapshot(clean) : null;
    }

    async visibility(): Promise<HomeVisibility> {
        return normalizeVisibility((await this.save.getHome()).visibility);
    }

    /**
     * Change who may walk through. Going private also asks the server to
     * forget the copy it holds — "private" that leaves a public row behind
     * is not private.
     */
    async setVisibility(visibility: HomeVisibility): Promise<void> {
        await this.save.updateHome({ visibility });
        if (visibility === 'private') {
            await this.goPrivate();
            return;
        }
        await this.publishNow();
    }

    // ─── publishing (doc 22 §6.2) ───

    /**
     * The editor's Done (doc 22 §6.2: "called from the editor's Done through
     * the sync throttle, never per-placement"). Bursts of commits coalesce
     * into one PUT per window, mirroring `SyncService.markDirty`.
     */
    markDirty(): void {
        if (this.publishTimer) return;
        const wait = Math.max(
            0,
            this.lastPublishAt + BALANCE.homePublishThrottleMs - Date.now(),
        );
        this.publishTimer = setTimeout(() => {
            this.publishTimer = null;
            void this.publishNow();
        }, wait);
    }

    /**
     * `PUT /pmd/homes/mine`. Signed out, offline, or private → a quiet
     * false; a tier-0 campsite publishes its tent like any other home. A private home is simply never uploaded (doc 22 §6.2).
     */
    async publishNow(): Promise<boolean> {
        const accountVersion = this.auth.accountVersion;
        const signedIn = this.auth.isSignedIn();
        const ownsSession = () => accountVersion === this.auth.accountVersion && signedIn === this.auth.isSignedIn();
        if (!signedIn) return false;
        const snapshot = await this.buildMine();
        if (!snapshot || snapshot.visibility === 'private' || !ownsSession()) return false;
        // The route's body is the contract's union of the visitor and legacy
        // layouts, whose room ids are the contract's literals; the snapshot,
        // which is the visitor layout `sanitizeHomeSnapshot` just checked,
        // types its room ids as plain strings, so it is not assignable to it.
        // api-time validates the body against the real union.
        // Residents go up without their looks: api-time's visitor resident is
        // exactly `{ species, shiny }` (`publishableHomeSnapshot`).
        const upload = publishableHomeSnapshot(snapshot) as unknown as z.input<typeof PmdHomeUpload>;
        // Offline is not a failure state for a house that lives locally: any
        // refusal is a quiet false (pmdRoute never throws).
        const answer = await pmdRoute(pmdHome.pmdPutMyHome, { body: upload }, {
            http: this.http,
            timeoutMs: BALANCE.homeApiTimeoutMs,
            session: this.auth,
        });
        if (!ownsSession()) return false;
        if (answer.ok) this.lastPublishAt = Date.now();
        return answer.ok;
    }

    /** `DELETE /pmd/homes/mine` — take the copy down. Best-effort. */
    async goPrivate(): Promise<boolean> {
        const accountVersion = this.auth.accountVersion;
        const signedIn = this.auth.isSignedIn();
        const ownsSession = () => accountVersion === this.auth.accountVersion && signedIn === this.auth.isSignedIn();
        if (!signedIn) return false;
        const answer = await pmdRoute(pmdHome.pmdDeleteMyHome, {}, {
            http: this.http,
            timeoutMs: BALANCE.homeApiTimeoutMs,
            session: this.auth,
        });
        return ownsSession() && answer.ok;
    }

    // ─── reading (doc 22 §6.2 — @Public, so guests browse) ───

    /**
     * `GET /pmd/homes?cursor&limit`. Public homes, newest first.
     *
     * The model homes are ALWAYS in the list, at the end of the first page:
     * they are part of the road, not a fallback that disappears when the
     * server answers. What the network changes is how many neighbours stand
     * beside them — and `source` says which happened.
     */
    async directory(cursor?: string): Promise<HomeDirectoryPage> {
        const models = cursor ? [] : modelHomeEntries();
        const offline: HomeDirectoryPage = {
            entries: models,
            cursor: null,
            hasMore: false,
            source: 'local',
        };
        // @Public: no session, so a guest's browse never renews anything.
        const answer = await pmdRoute(
            pmdHome.pmdListHomes,
            { query: { limit: String(BALANCE.homeDirectoryPageSize), ...(cursor ? { cursor } : {}) } },
            { http: this.http, schema: HomeDirectoryPageSchema, timeoutMs: BALANCE.homeApiTimeoutMs },
        );
        if (!answer.ok) {
            this.lastDirectory.set(offline);
            return offline;
        }
        const body = answer.data;
        const page: HomeDirectoryPage = {
            entries: [...body.items.map(toDirectoryEntry), ...models],
            cursor: body.nextCursor,
            hasMore: body.hasMore,
            source: 'server',
        };
        this.lastDirectory.set(page);
        return page;
    }

    /**
     * `GET /pmd/homes/:userId` — a rendered copy to walk through. Null for
     * offline, 404 (which is also what a private or non-friend home returns:
     * never 403, doc 22 §6.2 — do not confirm a home exists), and for any
     * payload that does not survive sanitising.
     */
    async fetchHome(userId: string): Promise<HomeSnapshot | null> {
        return (await this.fetchVisitHome(userId))?.snapshot ?? null;
    }

    /** Keep account identity outside the sanitised, render-only layout. */
    async fetchVisitHome(userId: string): Promise<HomeVisitResult | null> {
        const accountVersion = this.auth.accountVersion;
        const signedIn = this.auth.isSignedIn();
        const ownsSession = () => accountVersion === this.auth.accountVersion && signedIn === this.auth.isSignedIn();
        // @Public, but the session (when there is one) is who the server
        // checks a friends-only home against. A guest asks as a guest: no
        // session, so no renewal on a 401.
        //
        // The id goes through as the string it arrived as (the route's
        // parameter is its wire form, a string), encoded into the path. An
        // id that is not a number is api-time's 404 to give, not a request
        // to drop here.
        const answer = await pmdRoute(pmdHome.pmdVisitHome, { params: { userId } }, {
            http: this.http,
            timeoutMs: BALANCE.homeApiTimeoutMs,
            session: signedIn ? this.auth : undefined,
        });
        if (!answer.ok || !ownsSession()) return null;
        const body = answer.data as { owner?: unknown; layout?: unknown } | null;
        // Parse the canonical owner separately: the layout must retain its
        // client-authored room dimensions until the snapshot sanitiser reads it.
        const owner = VisitHomeResponseSchema.shape.owner.safeParse(body?.owner);
        const snapshot = sanitizeHomeSnapshot(body?.layout);
        if (!owner.success || String(owner.data.userId) !== userId || !snapshot) return null;
        return { snapshot, owner: Object.freeze(owner.data) };
    }
}

/** One validated canonical server row → the current directory render fields. */
function toDirectoryEntry(row: CanonicalHomeDirectoryEntry): HomeDirectoryEntry {
    const owner = Object.freeze(row.owner);
    return {
        key: `async:${owner.userId}`,
        kind: 'account',
        owner,
        teamName: owner.teamName || owner.alias,
        leaderSpecies: owner.leaderSpecies ?? owner.aliasAvatar,
        badge: (RANK_TIERS.find(rank => rank.tier === owner.rankTier) ?? RANK_TIERS[0]).badge.glyph,
        rankTier: owner.rankTier,
        tier: row.tier,
        updatedAt: row.updatedAt,
    };
}

/**
 * Read one saved room into a layout. Deliberately tolerant in the same way
 * `HomeEditorStore.roomFrom` is: a save that names a piece this build does
 * not know loses the row, never the room. `sanitizeHomeSnapshot` does the
 * real enforcement downstream.
 */
function roomFrom(
    raw: Record<string, unknown> | undefined,
    id: string,
    w: number,
    h: number,
): RoomLayout {
    return {
        id,
        w: typeof raw?.['w'] === 'number' ? raw['w'] : w,
        h: typeof raw?.['h'] === 'number' ? raw['h'] : h,
        wallpaper: raw?.['wallpaper'] as RoomLayout['wallpaper'],
        floor: raw?.['floor'] as RoomLayout['floor'],
        placed: (Array.isArray(raw?.['placed'])
            ? (raw['placed'] as Record<string, unknown>[]).filter(piece => !isConvertedPiece(piece)) as unknown as RoomLayout['placed']
            : []) as RoomLayout['placed'],
    };
}
