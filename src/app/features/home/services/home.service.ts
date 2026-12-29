import { growHomeRooms } from '../../../shared/lib/home-layout/home-growth';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { BALANCE } from '../../../shared/config/balance.config';
import { isConvertedPiece } from '../../../shared/config/furniture-old.config';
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
import {
    closesToSomebody,
    isNarrower,
    markVisitorSetting,
    noteVisitorSetting,
    readVisitorSetting,
    savedHomeOwner,
    widenVisitorSetting,
} from '../lib/visitor-setting';
import type { VisitorSettingNote } from '../lib/visitor-setting';
import { activeSaveSlot } from '../../../core/services/save-slots/save-slot-pointer';
import { HomeResidentsService } from './home-residents.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { PlayerAliasService } from '../../../core/services/alias/player-alias.service';
import { SaveService } from '../../../core/services/save/save.service';
import { AppearanceService } from '../../../core/services/appearance/appearance.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { HomeDirectoryPageSchema, VisitHomeResponseSchema, pmdHome } from '@singularity/pmd-contracts';
import type { PmdHomeUpload } from '@singularity/pmd-contracts';
import type { z } from 'zod';
import type { PlayerCard, HomeDirectoryEntry as CanonicalHomeDirectoryEntry } from '@singularity/pmd-contracts';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestResult } from '../../../shared/lib/http/pmd-request';
import { packsOn, yardPiecesOn } from '../../../shared/config/pack-assets';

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

/**
 * How a write to the server's copy of my home ended.
 *
 * - `landed`: the server has it.
 * - `failed`: no answer, or one worth asking again for (a 5xx, a 429).
 * - `refused`: the server said no (a 4xx, a session it no longer accepts);
 *   the same request would be refused again.
 * - `held`: not sent, or not settled, because the save on this device is not
 *   (yet) the one to go by.
 */
export type HomeWrite = 'landed' | 'failed' | 'refused' | 'held';

/** One change of who may visit, of one account. */
export interface VisitorSettingRef {
    readonly account: number;
    readonly id: string;
}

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
    private readonly aliases = inject(PlayerAliasService);
    private readonly save = inject(SaveService);
    private readonly residentsService = inject(HomeResidentsService);
    private readonly appearance = inject(AppearanceService);
    private readonly story = inject(StoryStateService);
    private readonly crashReports = inject(CrashReportService);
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
        const packs = packsOn() && (await import('../view-3d/rooms/pack-home-visit')).savedHomeForVisitors(home.placed, BALANCE.packHomeRoomsByTier[tier], sanitizeBaseTerrain(home.terrain));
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
            teamName: this.aliases.teamNameForOthers(profile.teamName),
            leaderSpecies: leader?.species ?? 'Unknown',
            badge: rank.badge.glyph,
            rankTier: rank.tier,
            visibility: normalizeVisibility(home.visibility),
            updatedAt: home.updatedAt ?? '',
            ...(packs && packs.pack && { pack: packs.pack }),
            ...(packs && packs.yard && yardPiecesOn() && { yard: packs.yard }),
            ...(packs && packs.spots && yardPiecesOn() && { spots: packs.spots }),
        };
        // Through the same gate a peer's payload goes through: one shape
        // check, one set of caps, and the send path stays a plain JSON write.
        //
        // A refusal returns null rather than falling back to the raw draft.
        // This is OUR house, so it is not a trust boundary — but it is the
        // payload other people receive, and "a corrupt local doc could ship
        // junk to a peer" is not a sentence worth being true to save a line.
        const clean = sanitizeHomeSnapshot(draft);
        if (!clean) return null;
        const sent = boundHomeSnapshot(clean);
        // No home the game writes is over the limit; one that is must not lose pieces in silence.
        if (sent !== clean) this.crashReports.reportRejection('HomeService.buildMine')(new Error('A home is too large to send whole'));
        return sent;
    }

    async visibility(): Promise<HomeVisibility> {
        return normalizeVisibility((await this.save.getHome()).visibility);
    }

    // ─── who may visit ───

    /**
     * A change of who may visit that the server has not confirmed: sent and
     * not answered, or not sendable yet. `HomeVisitorRetryService` listens.
     */
    readonly visitorSettingUnsent$ = new Subject<HomeWrite>();

    /** The server answered for the account's setting, or a newer change took its place. */
    readonly visitorSettingMoved$ = new Subject<void>();

    /**
     * Change who may walk through. Going private also asks the server to
     * forget the copy it holds — "private" that leaves a public row behind
     * is not private.
     *
     * The change is noted for the account before anything is sent
     * (`visitor-setting.ts`) and stays noted until the server confirms it.
     * It is the save's owner's change: an account whose session expired still
     * owns the home on screen, and its change is sent when it signs in again.
     */
    async setVisibility(visibility: HomeVisibility): Promise<void> {
        const account = savedHomeOwner() ?? this.sessionAccount();
        // The first change here has no note to say what the server holds: the
        // home as it stood does. Queued ahead of the update, so it reads that.
        const stood = account !== null && !readVisitorSetting(account) ? this.save.getHome() : null;
        const noted = account !== null && noteVisitorSetting(account, visibility) !== null;
        // Queued in the same tick as the note, so whoever reads the home
        // after reading the note finds this setting in it (`agreedSetting`).
        const [before] = await Promise.all([stood, this.save.updateHome({ visibility })]);
        if (account !== null && before) widenVisitorSetting(account, normalizeVisibility(before.visibility));
        if (!noted) {
            // Nobody to note it for, or nowhere to keep it: one try.
            await (visibility === 'private' ? this.goPrivate() : this.publishNow());
            return;
        }
        this.visitorSettingMoved$.next();
        const sent = await this.sendVisitorSetting();
        if (sent !== 'idle' && sent !== 'landed') this.visitorSettingUnsent$.next(sent);
    }

    /** The signed-in account's note: is there a change to confirm, none, or no note at all? */
    visitorSettingState(): 'pending' | 'confirmed' | 'unknown' {
        const account = this.sessionAccount();
        const note = account === null ? null : readVisitorSetting(account);
        if (!note) return 'unknown';
        return note.pending ? 'pending' : 'confirmed';
    }

    /**
     * The signed-in account's change to warn the player about: it closes the
     * home to somebody, more than `tries` sends of it got no answer on this
     * page, and it was not warned about before. Null when there is none.
     */
    visitorSettingToWarnOf(tries: number): VisitorSettingRef | null {
        const account = this.sessionAccount();
        const note = account === null ? null : readVisitorSetting(account);
        if (account === null || !note?.pending || note.warned || !closesToSomebody(note)) return null;
        return this.failed?.id === note.id && this.failed.tries > tries ? { account, id: note.id } : null;
    }

    /** The player is being warned about this change. Never again, in any tab, after any reload. */
    markVisitorSettingWarned(change: VisitorSettingRef): void {
        markVisitorSetting(change.account, change.id, { warned: true });
    }

    /** Is the warning about this change still true, and its account the one signed in? */
    visitorSettingWarningStands(change: VisitorSettingRef): boolean {
        const note = readVisitorSetting(change.account);
        return this.auth.user()?.id === change.account && note?.id === change.id && note.pending && closesToSomebody(note);
    }

    /**
     * Send the signed-in account's visitor setting if the server has not
     * confirmed it. `idle` when there is nothing to send. Never sent for
     * another account, or for a guest.
     *
     * An account with no note yet, whose own save says private, gets its
     * server copy taken down once: the confirmed note is what keeps the next
     * start from asking again.
     *
     * `saveStands` is false while the save on this device may still be
     * replaced (its reconcile has no answer, or a question about it is open).
     * A home is then not published from it. Going private needs no save, so
     * it is sent all the same, and stays noted until the save agrees.
     * `serverSilent` says the reconcile got no answer: a home that waits for
     * it has then `failed` to be sent, like a request with no answer.
     */
    async sendVisitorSetting(saveStands = true, serverSilent = false): Promise<HomeWrite | 'idle'> {
        const account = this.sessionAccount();
        if (account === null) return 'idle';
        const failures = this.settingFailures;
        return this.inTurn(async () => {
            if (this.sessionAccount() !== account) return 'idle';
            const ours = saveStands && savedHomeOwner() === account;
            if (!readVisitorSetting(account)) {
                if (!ours) return 'held';
                // The stored word, not the default: a home whose door was never set was never published.
                if ((await this.save.getHome()).visibility !== 'private') return 'idle';
                // A change made during that read has its own note by now.
                if (!readVisitorSetting(account) && !noteVisitorSetting(account, 'private')) return 'idle';
            }
            let note = readVisitorSetting(account);
            if (!note?.pending) return 'idle';
            const here = note.slot === activeSaveSlot();
            if (ours && here) note = await this.agreedSetting(account);
            if (!note?.pending) return 'idle';
            // The same change failed while this call waited its turn: whoever sent it waits and asks again.
            if (this.settingFailures !== failures && this.failed?.id === note.id) return 'idle';
            const waits = here && serverSilent ? 'failed' : 'held';
            const sent = note.setting === 'private' ? await this.takeDown() : ours && here ? await this.putMine() : waits;
            if (sent === 'failed') this.countFailure(note.id);
            if (sent !== 'landed' || note.setting !== 'private') return sent;
            if (!ours && here) {
                // Still owed, until the save agrees; but nobody can visit.
                markVisitorSetting(account, note.id, { atServer: 'private' });
                this.visitorSettingMoved$.next();
                return 'held';
            }
            this.noteLanded(account, note, 'private');
            return 'landed';
        });
    }

    /**
     * The account's note, once the note and its save say the same. They part
     * when another save took this one's place before the change was sent (the
     * cloud save chosen over this device's, played on elsewhere). Which of
     * the two is newer cannot be told across devices, so the one that lets in
     * fewer people stands, in both.
     */
    private async agreedSetting(account: number): Promise<VisitorSettingNote | null> {
        for (;;) {
            const note = readVisitorSetting(account);
            if (!note) return null;
            const saved = normalizeVisibility((await this.save.getHome()).visibility);
            // Changed while the home was read: the two are not a pair.
            if (readVisitorSetting(account)?.id !== note.id) continue;
            if (saved === note.setting) return note;
            if (isNarrower(saved, note.setting)) {
                const agreed = noteVisitorSetting(account, saved);
                this.visitorSettingMoved$.next();
                return agreed;
            }
            await this.save.changeHomeIfOwned(() =>
                readVisitorSetting(account)?.id === note.id ? { visibility: note.setting } : null);
            return readVisitorSetting(account);
        }
    }

    /**
     * The server now holds `setting`, sent while `sent` was the account's
     * note. A note that changed since is a newer setting, which this answer
     * says nothing about. If that one was confirmed first (another tab's, its
     * request overtaking ours), ours may have landed on top of it: owed again.
     */
    private noteLanded(account: number, sent: VisitorSettingNote | null, setting: HomeVisibility): void {
        const now = readVisitorSetting(account);
        if (!now) return;
        if (now.id !== sent?.id) {
            if (now.pending) {
                // Its own send is on the way, and will find this.
                markVisitorSetting(account, now.id, { atServer: setting });
                return;
            }
            markVisitorSetting(account, now.id, { pending: true, atServer: setting });
            this.countFailure(now.id);
            this.visitorSettingUnsent$.next('failed');
            return;
        }
        // Another slot's home landing replaced the copy the note was about.
        if (now.setting === setting || now.slot !== activeSaveSlot()) {
            markVisitorSetting(account, now.id, { pending: false, atServer: setting });
            this.visitorSettingMoved$.next();
        }
    }

    private countFailure(id: string): void {
        this.settingFailures++;
        this.failed = { id, tries: this.failed?.id === id ? this.failed.tries + 1 : 1 };
    }

    /** The account the server has named for this session, or null: signed out, or not known (yet, or right now). */
    private sessionAccount(): number | null {
        if (!this.auth.isSignedIn() || this.auth.resolving()) return null;
        return this.auth.user()?.id ?? null;
    }

    /** How many sends of a visitor setting failed on this page, and how many in a row were of the last one's change. */
    private settingFailures = 0;
    private failed: { readonly id: string; readonly tries: number } | null = null;

    private writes: Promise<unknown> = Promise.resolve();

    /**
     * One write to the server's copy at a time, in the order asked: a publish
     * still out must not land after the take-down that followed it.
     */
    private inTurn<T>(run: () => Promise<T>): Promise<T> {
        const turn = this.writes.then(run);
        this.writes = turn.catch(() => undefined);
        return turn;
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
        const owns = this.sessionHeld();
        return this.inTurn(async () => owns() && (await this.putMine()) === 'landed');
    }

    /** `DELETE /pmd/homes/mine` — take the copy down. One try. */
    async goPrivate(): Promise<boolean> {
        const owns = this.sessionHeld();
        return this.inTurn(async () => owns() && (await this.takeDown()) === 'landed');
    }

    /** Is the session the one that stood when this was called, and signed in? */
    private sessionHeld(): () => boolean {
        const accountVersion = this.auth.accountVersion;
        const signedIn = this.auth.isSignedIn();
        return () => signedIn && accountVersion === this.auth.accountVersion && this.auth.isSignedIn();
    }

    /** The PUT itself. Only inside `inTurn`. */
    private async putMine(): Promise<HomeWrite> {
        const owns = this.sessionHeld();
        if (!owns()) return 'held';
        const account = this.sessionAccount();
        // Read before the snapshot: a change made while it is built then has another id.
        const note = account === null ? null : readVisitorSetting(account);
        const snapshot = await this.buildMine();
        if (!snapshot || snapshot.visibility === 'private' || !owns()) return 'held';
        // A save that disagrees with the change still owed is not published:
        // `sendVisitorSetting` settles which of the two stands first.
        if (note?.pending && note.slot === activeSaveSlot() && note.setting !== snapshot.visibility) return 'held';
        // The route's body is the contract's union of the visitor and legacy
        // layouts, whose room ids are the contract's literals; the snapshot,
        // which is the visitor layout `sanitizeHomeSnapshot` just checked,
        // types its room ids as plain strings, so it is not assignable to it.
        // api-time validates the body against the real union.
        // Residents go up without their looks: api-time's visitor resident is
        // exactly `{ species, shiny }` (`publishableHomeSnapshot`).
        const upload = publishableHomeSnapshot(snapshot) as unknown as z.input<typeof PmdHomeUpload>;
        // Offline is not a failure state for a house that lives locally: any
        // refusal is a quiet one (pmdRoute never throws).
        const answer = await pmdRoute(pmdHome.pmdPutMyHome, { body: upload }, {
            http: this.http,
            timeoutMs: BALANCE.homeApiTimeoutMs,
            session: this.auth,
        });
        if (!owns()) return 'failed';
        if (!answer.ok) return unanswered(answer);
        this.lastPublishAt = Date.now();
        if (account !== null && this.sessionAccount() === account) this.noteLanded(account, note, snapshot.visibility);
        return 'landed';
    }

    /** The DELETE itself. Only inside `inTurn`. An answer another session may have got is no answer. */
    private async takeDown(): Promise<HomeWrite> {
        const owns = this.sessionHeld();
        if (!owns()) return 'held';
        const account = this.sessionAccount();
        const answer = await pmdRoute(pmdHome.pmdDeleteMyHome, {}, {
            http: this.http,
            timeoutMs: BALANCE.homeApiTimeoutMs,
            session: this.auth,
        });
        if (!owns() || this.sessionAccount() !== account) return 'failed';
        return answer.ok ? 'landed' : unanswered(answer);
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

/** A write that did not land: worth asking again (`failed`), or not (`refused`). */
function unanswered(answer: Extract<PmdRequestResult<unknown>, { ok: false }>): HomeWrite {
    return answer.refusal === 'refused' || answer.refusal === 'signed-out' ? 'refused' : 'failed';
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
