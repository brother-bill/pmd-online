import {
    ACQUISITION_CATALOG_VERSION,
    acquisitionSpecies,
    isAcquisitionPoolMember,
    type AcquisitionRunGrant,
    type AcquisitionSlotGrant,
} from '@singularity/pmd-contracts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EnvironmentInjector, createEnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { HttpRequest } from '@angular/common/http';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { DungeonScene } from './dungeon.scene';
import { RegistryService, REGISTRY_ATTESTATION_PUBLIC_KEY } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import {
    DEVICE_KEY_BACKEND,
    DeviceKeyStore,
    MemoryDeviceKeyBackend,
} from '../../../core/services/registry/device-key.store';
import { PendingGrantStore } from '../../../core/services/grant/pending-grant.store';
import { FurnitureTransferJournal } from '../../../shared/lib/save-repair/furniture-transfer.journal';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';
import { PmdReadService } from '../../../core/services/pmd-read/pmd-read.service';
import type { PmdProfile, PmdRosterEntry, PmdTownRecords } from '../../../core/services/database/database.service';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import type { CapRunKind } from '../lib/progression';
import { enNode } from '../../../../testing/en-pack';
import { campOwnedFlag, habitatOf } from '../../../shared/lib/camp-housing/camp-housing';

/**
 * The recruit slot's call site (doc 28 §3.1.9, ticket 7): `offerWildRecruit`,
 * which asks for the slot only once the player accepts (#6029), and the run
 * grant asked on a fresh entry, driven through the prototype over
 * a stand-in, as `boss-recruit-roll-wiring.spec.ts` does. Behind the stand-in
 * are the REAL `RegistryService` and `SaveService` over an in-memory save,
 * and a fake api-time that speaks the protocol's three routes, so what the
 * roster ends up holding is what the client and the server actually agreed.
 *
 * Each player is an ACCOUNT: its own save, its own session, its own
 * `RegistryService`, in its own injector. The session is cookies, which
 * the spec cannot see on a request, so each account's work runs inside its
 * own "browser" (`cookieJar`, an AsyncLocalStorage the fake api-time reads
 * behind HttpClient, `answerPmdApiAsSent`): a request sent `withCredentials`
 * carries the session of the account whose work sent it, and one without
 * carries none. The fake server
 * keys every run, slot and redemption on the session that asked, as
 * api-time does, so a
 * party run (§3.1.10) is two of them side by side on one server, with the
 * party link a stand-in that records anything said over it.
 */

const DUNGEON = 'tiny-woods';
const SPECIES = 'Whismur';
const HOUR = 60 * 60 * 1000;
const HERO = 'hero';
/** The party's shared run id: the starter's `crypto.randomUUID()`. */
const PARTY_RUN = '3f9c2a1e-7b4d-4c8e-9a01-5d6e7f809a1b';
/** The shared run seed, which no request may carry. */
const RUN_SEED = 918273645;
/** The first account, the one a solo case plays as. */
const ME = 42;

interface Call {
    path: string;
    /** The session the request was sent under: which ACCOUNT asked. */
    token: string | null;
    body: Record<string, unknown>;
}

const reply = (status: number, value: unknown): PmdApiReply => ({ status, body: value });

/** The fake api-time of the case running now, behind every account's HttpClient. */
let server: ((request: HttpRequest<unknown>) => Promise<PmdApiReply>) | null = null;

const tokenFor = (account: number) => `session-${account}`;

/**
 * Each account's browser: whose session cookie a request sent from that
 * account's work carries (null once it signed out).
 */
const cookieJar = new AsyncLocalStorage<() => number | null>();

function fakeServer() {
    const calls: Call[] = [];
    const state = {
        online: true,
        /** Accounts whose own connection is down (an offline party member). */
        offline: new Set<number>(),
        runRefusal: null as string | null,
        slotRefusal: null as string | null,
        redeemRefusal: null as string | null,
        /** Slot answers never arrive (the offer's wait runs out). */
        slotHangs: false,
        shiny: false,
        /** Accounts whose next slots roll a rare coat (the server's own dice). */
        shinyFor: new Set<number>(),
        gender: 'F' as 'M' | 'F' | null,
    };
    /** Every run and grant, with the session that holds it (§3.1.4). */
    const runs = new Map<string, { token: string; slots: number }>();
    const grants = new Map<string, { grant: AcquisitionSlotGrant; token: string }>();
    const now = () => new Date().toISOString();
    const refuse = (status: number, code: string) => reply(status, { statusCode: status, message: code });

    const handle = async (request: HttpRequest<unknown>): Promise<PmdApiReply> => {
        // No request carries a credential of its own; the cookies go only
        // with `withCredentials`.
        if (request.headers.has('Authorization')) throw new Error(`Authorization header on ${request.url}`);
        const account = request.withCredentials ? (cookieJar.getStore()?.() ?? null) : null;
        const token = account === null ? null : tokenFor(account);
        const offline = [...state.offline].some(account => tokenFor(account) === token);
        if (!state.online || offline) return 'offline';
        const path = request.url.replace(/^.*?\/pmd\//, '/pmd/');
        const body = (request.body ?? {}) as Record<string, unknown>;
        calls.push({ path, token, body });
        if (!token) return refuse(401, 'unauthorized');

        if (path === '/pmd/registry/acquisition/runs') {
            if (state.runRefusal) return refuse(409, state.runRefusal);
            const run: AcquisitionRunGrant = {
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                runKey: crypto.randomUUID(),
                dungeonId: String(body['dungeonId']),
                floors: 5,
                grantedAt: now(),
                slotsUntil: new Date(Date.now() + 12 * HOUR).toISOString(),
            };
            runs.set(run.runKey, { token, slots: 0 });
            return reply(201, run);
        }
        const slot = /^\/pmd\/registry\/acquisition\/runs\/([^/]+)\/slots$/.exec(path);
        if (slot) {
            if (state.slotHangs) return new Promise<PmdApiReply>(() => undefined);
            if (state.slotRefusal) return refuse(409, state.slotRefusal);
            const runKey = decodeURIComponent(slot[1]);
            // Check 2: the run is THIS account's. Check 8: three a run.
            const run = runs.get(runKey);
            if (!run || run.token !== token) return refuse(404, 'acquisition.run-unknown');
            if (run.slots >= 3) return refuse(409, 'acquisition.run-cap');
            run.slots++;
            const rare = state.shiny || [...state.shinyFor].some(account => tokenFor(account) === token);
            const grant: AcquisitionSlotGrant = {
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                runKey,
                slotKey: crypto.randomUUID(),
                acquisitionKey: crypto.randomUUID(),
                species: String(body['species']),
                dexNo: acquisitionSpecies(String(body['species']))!.dexNo,
                shiny: rare,
                gender: state.gender,
                floor: Number(body['floor']),
                grantedAt: now(),
                redeemBy: new Date(Date.now() + 48 * HOUR).toISOString(),
            };
            grants.set(grant.slotKey, { grant, token });
            return reply(201, grant);
        }
        if (path === '/pmd/registry/acquisition/redeem') {
            if (state.redeemRefusal) return refuse(410, state.redeemRefusal);
            // Check 1: the grant is this account's, and both keys pair.
            const held = grants.get(String(body['slotKey']));
            if (!held || held.token !== token || held.grant.acquisitionKey !== body['acquisitionKey']) {
                return refuse(404, 'acquisition.grant-unknown');
            }
            const grant = held.grant;
            return reply(201, {
                pokemon: {
                    id: grant.acquisitionKey,
                    holder: 'roster',
                    species: grant.species,
                    dexNo: grant.dexNo,
                    shiny: grant.shiny,
                    gender: grant.gender,
                    origin: 'recruit',
                    status: 'active',
                    mirror: null,
                    mirrorHash: null,
                    releasedAt: null,
                    createdAt: now(),
                },
                alreadyMinted: false,
            });
        }
        return reply(404, {});
    };
    server = handle;
    const on = (suffix: string, account?: number) =>
        calls.filter(c => c.path.endsWith(suffix) && (account === undefined || c.token === tokenFor(account)));
    return {
        state,
        calls,
        runCalls: (account?: number) => on('/acquisition/runs', account),
        slotCalls: (account?: number) => on('/slots', account),
        redeemCalls: (account?: number) => on('/redeem', account),
        /** The session that holds a run or a grant, as the server recorded it. */
        runHolder: (runKey: string) => runs.get(runKey)?.token,
        grantHolder: (slotKey: string) => grants.get(slotKey)?.token,
        slotsOf: (runKey: string) => runs.get(runKey)?.slots ?? 0,
    };
}

/** Child injectors to destroy after each case: one per account. */
const accounts: { destroy(): void }[] = [];

/**
 * One account's client: its own in-memory save and its own signed-in user,
 * with every service that holds per-account state built in its own
 * injector, so two of them never share a roster, a queue or a session.
 */
function services(account: number = ME) {
    const collections = {
        // The hero leads (slot 0), so a recruit takes a party slot behind it.
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>('id', [
            {
                id: HERO,
                species: 'Pikachu',
                dexNo: 25,
                level: 5,
                xp: 0,
                moves: [],
                heldItem: null,
                partySlot: 0,
                isBossRecruit: false,
                recruitedAt: '2026-10-01T00:00:00.000Z',
            } as PmdRosterEntry & Record<string, unknown>,
        ]),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            {
                id: 'main',
                teamName: 'Rescue Team',
                heroRosterId: HERO,
                money: 0,
                rankPoints: 0,
                // The recruit's Friend Area is owned (doc 65), so it may take
                // the open party slot: housing is not this spec's subject.
                storyFlags: { [campOwnedFlag(habitatOf(SPECIES))]: true },
                updatedAt: '2026-10-01T00:00:00.000Z',
            } as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    const user = signal<{ id: number } | null>({ id: account });
    const database = Object.assign(Object.create(DatabaseService.prototype) as DatabaseService, {
        collections: async () => collections,
        listRunStates: async () => [],
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    });
    const injector = createEnvironmentInjector(
        [
            { provide: DEVICE_KEY_BACKEND, useValue: new MemoryDeviceKeyBackend() },
            DeviceKeyStore,
            { provide: DatabaseService, useValue: database },
            {
                provide: PmdAuthService,
                useValue: {
                    user,
                    isSignedIn: () => user() !== null,
                    accountVersion: 0,
                    renewSession: async () => false,
                },
            },
            PendingGrantStore,
            FurnitureTransferJournal,
            RosterIdentityService,
            UnlockLedgerStore,
            PmdReadService,
            SaveService,
            RegistryService,
        ],
        TestBed.inject(EnvironmentInjector),
    );
    accounts.push(injector);
    return {
        save: injector.get(SaveService),
        registry: injector.get(RegistryService),
        signOut: () => user.set(null),
        /** This account's browser: its session cookie until it signs out. */
        cookie: () => (user() ? account : null),
    };
}

interface Recruit {
    species: string;
    level: number;
    moves: string[];
    position: { x: number; y: number };
    shiny?: boolean;
}

type Placement = 'party' | 'storage' | null;

interface SceneSeams {
    offerWildRecruit(recruit: Recruit): Promise<Placement>;
    openAcquisitionRun(): void;
    acquisitionRun: { runId: string; grant: AcquisitionRunGrant | null; missed?: unknown } | null;
}

/**
 * The party link, as the scene sees it: `session` and `floorSync` answer
 * the reads the scene's party door makes (`isActive`, `peers`, …) from
 * `link`, and record EVERY other member they are asked for in `said`. An
 * acquisition that put anything on the wire, or asked the floor host for
 * anything, shows up there.
 */
function partyLink(hosting: boolean) {
    const link = { up: true };
    const said: string[] = [];
    const answers: Record<string, () => unknown> = {
        isActive: () => link.up,
        peers: () => (link.up ? [{}] : []),
        hasCompany: () => link.up,
        isHosting: () => hosting,
        isSyncing: () => link.up,
    };
    const stub = (name: string) =>
        new Proxy({}, {
            get: (_target, prop) => {
                const key = String(prop);
                if (key in answers) return answers[key];
                said.push(`${name}.${key}`);
                return () => undefined;
            },
        });
    return { link, said, session: stub('session'), floorSync: stub('floorSync') };
}

function scene(
    opts: {
        kind?: CapRunKind;
        answer?: boolean;
        floor?: number;
        account?: number;
        /** A party run: this client is one member, the floor host or not. */
        party?: { hosting?: boolean; runId?: string };
<<<<<<< HEAD
        /** The run bag after the entry carried the home bag in (#6247). */
        bag?: { itemKey: string; count: number; sticky?: boolean }[];
=======
        /** The run bag once the home bag is carried in: what the entry's grant carries (#6247). */
        bag?: { itemKey: string; count: number }[];
>>>>>>> origin/main
    } = {},
) {
    let bag = opts.bag ?? [];
    let cookie: () => number | null = () => null;
    /** Runs `work` in this account's browser, so its requests carry its session. */
    const inBrowser = <T>(work: () => T): T => cookieJar.run(() => cookie(), work);
    const built = inBrowser(() => services(opts.account));
    const { save, registry, signOut } = built;
    cookie = built.cookie;
    const log: string[] = [];
    const prompts: ConfirmData[] = [];
    const reported: string[] = [];
    const party = partyLink(opts.party?.hosting ?? false);
    if (!opts.party) party.link.up = false;
    let runId = opts.party ? (opts.party.runId ?? PARTY_RUN) : 'run-1';
    let answer = opts.answer ?? true;
    /** Answers for the next offers, one each, before `answer` takes over. */
    const answers: boolean[] = [];
    const stage = Object.assign(Object.create(DungeonScene.prototype) as object, {
        saveService: save,
        guildRegistry: registry,
        dungeonTurnStore: {
            addMessage: (key: string) => log.push(key),
            floorNumber: () => opts.floor ?? 1,
<<<<<<< HEAD
            inventory: () => bag,
=======
            inventory: () => opts.bag ?? [],
>>>>>>> origin/main
        },
        dialogService: {
            confirm: async (data: ConfirmData) => {
                prompts.push(data);
                return answers.shift() ?? answer;
            },
        },
        trans: { instant: (key: string) => key },
        run: {
            isActive: () => true,
            capRunKind: () => opts.kind ?? 'expedition',
            runInstanceId: () => runId,
            dungeon: () => ({ id: DUNGEON }),
            // The run's latch: it holds through a link blip (coop-allies.ts).
            partyRun: () => opts.party !== undefined,
            runSeed: () => RUN_SEED,
        },
        session: party.session,
        floorSync: party.floorSync,
        crashReports: { reportRejection: (where: string) => () => reported.push(where) },
        // A shiny that joins plays the shiny sound (`cueShinyRecruit`;
        // `shiny-sighting-wiring.spec.ts` owns that cue)
        battleSfx: { play: async () => undefined },
        acquisitionRun: null,
        acquisitionRefusalsSaid: new Set<string>(),
    }) as unknown as SceneSeams;
    return {
        save,
        registry,
        signOut,
        log,
        prompts,
        reported,
        /** What this client put on the party link, or asked the floor host. */
        said: party.said,
        /** The P2P link drops (or comes back): presence empties, the latch holds. */
        setLink: (up: boolean) => {
            party.link.up = up;
        },
        /** The answer the next offers get: false is also a dialog closed by a run end. */
        answerWith: (yes: boolean) => {
            answer = yes;
        },
        /** One answer per coming offer, in order; then `answerWith`'s answer again. */
        answerEach: (...each: boolean[]) => {
            answers.push(...each);
        },
        /** The run's fresh entry: asks for the run grant and waits for its answer. */
        enter: () => inBrowser(async () => {
            stage.openAcquisitionRun();
            const open = stage.acquisitionRun;
            if (open) await vi.waitFor(() => expect(open.grant ?? open.missed).toBeTruthy());
        }),
        /** The run grant this client holds, if one landed. */
        runGrant: () => stage.acquisitionRun?.grant ?? null,
        offer: (recruit: Partial<Recruit> = {}) =>
            inBrowser(() => stage.offerWildRecruit({
                species: SPECIES,
                level: 4,
                moves: ['pound'],
                position: { x: 3, y: 3 },
                ...recruit,
            })),
        nextRun: () => {
            runId = 'run-2';
        },
        /** The run bag the next entry carries in. */
        setBag: (next: { itemKey: string; count: number }[]) => {
            bag = next;
        },
        /** The roster bar the hero: what the run recruited. */
        roster: () => inBrowser(async () => (await save.getRoster()).filter(entry => entry.id !== HERO)),
        queue: () => inBrowser(async () => ((await save.getTownRecords()) as PmdTownRecords).pendingAcquisitions ?? []),
    };
}

/** A local recruit's id is its species and Date.now(): two in one ms collide. */
function spreadLocalIds(): void {
    let clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
}

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [
            { provide: REGISTRY_ATTESTATION_PUBLIC_KEY, useValue: '' },
            answerPmdApiAsSent(request => (server ? server(request) : reply(404, {}))),
        ],
    });
});

afterEach(() => {
    for (const injector of accounts.splice(0)) injector.destroy();
    server = null;
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('wild recruit — server-authored identity in a solo run (doc 28 §3.1.9)', () => {
    beforeAll(() => {
        // The fixtures stand on the generated catalog; fail loudly if it moves.
        expect(isAcquisitionPoolMember(DUNGEON, 1, SPECIES)).toBe(true);
    });

    it('online: the offer is the local one, and the accepted recruit is the granted identity, redeemed and sealed', async () => {
        const server = fakeServer();
        server.state.gender = 'M';
        const s = scene();
        await s.enter();
        const addToRoster = vi.spyOn(s.save, 'addToRoster');

        expect(await s.offer()).toBe('party');

        expect(server.runCalls().map(c => c.body['dungeonId'])).toEqual([DUNGEON]);
        expect(server.slotCalls().map(c => c.body)).toEqual([
            { protocolVersion: 1, catalogVersion: ACQUISITION_CATALOG_VERSION, floor: 1, species: SPECIES },
        ]);
        expect(s.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body']);
        const [entry] = await s.roster();
        const [redeemed] = server.redeemCalls();
        expect(entry).toMatchObject({
            id: redeemed.body['acquisitionKey'],
            acquisitionKey: redeemed.body['acquisitionKey'],
            species: SPECIES,
            gender: 'M',
            origin: 'wild',
            registered: true,
        });
        expect(entry.shiny).not.toBe(true);
        // Written once, from the grant: no local roll of anything.
        expect(addToRoster).toHaveBeenCalledTimes(1);
        expect(addToRoster.mock.calls[0][2]).toMatchObject({ id: entry.id, gender: 'M' });
        expect(await s.queue()).toEqual([]);
    });

    it('a rare coat granted to a plain wild is revealed as it joins: a plain offer, a shiny entry, a log line', async () => {
        const server = fakeServer();
        server.state.shiny = true;
        const s = scene();
        await s.enter();

        await s.offer();

        // The offer came before the slot, so it is the floor's plain wild.
        expect(s.prompts[0]).toMatchObject({
            title: 'story.dungeon.recruit.title',
            body: 'story.dungeon.recruit.body',
        });
        expect((await s.roster())[0]).toMatchObject({ shiny: true, registered: true });
        // Said in words, not only by the sound and sparkle.
        expect(s.log).toEqual(['dungeon.log.recruit.sparkle']);
    });

    it('refusing three recruits spends no slot: a fourth, accepted, is granted at the run cap of 3 and sealed', async () => {
        const server = fakeServer();
        const s = scene();
        await s.enter();
        s.answerEach(false, false, false, true);

        for (let i = 0; i < 3; i++) expect(await s.offer()).toBeNull();
        expect(server.slotCalls()).toEqual([]);

        expect(await s.offer()).toBe('party');

        expect(s.prompts).toHaveLength(4);
        expect(server.slotCalls()).toHaveLength(1);
        expect(server.slotsOf(s.runGrant()!.runKey)).toBe(1);
        const [entry] = await s.roster();
        const [redeemed] = server.redeemCalls();
        expect(entry).toMatchObject({
            id: redeemed.body['acquisitionKey'],
            acquisitionKey: redeemed.body['acquisitionKey'],
            registered: true,
        });
        expect(s.log).toEqual(Array(3).fill('dungeon.log.recruit.declined'));
        expect(await s.queue()).toEqual([]);
    });

    it('a slot refused at the day cap falls back to the local roll, unsealed, and says so once', async () => {
        const server = fakeServer();
        server.state.slotRefusal = 'acquisition.day-cap';
        const s = scene();
        await s.enter();
        spreadLocalIds();

        await s.offer();
        await s.offer();

        expect(s.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body', 'story.dungeon.recruit.body']);
        const roster = await s.roster();
        expect(roster).toHaveLength(2);
        for (const entry of roster) {
            expect(entry.acquisitionKey).toBeUndefined();
            expect(entry.registered).not.toBe(true);
            expect(entry.origin).toBe('wild');
        }
        expect(s.log.filter(line => line === 'story.register.acquisition.day-cap')).toHaveLength(1);
        expect(server.redeemCalls()).toEqual([]);
        expect(await s.queue()).toEqual([]);
    });

    it('a refused run grant leaves every recruit of the run local, and the first offer says why', async () => {
        const server = fakeServer();
        server.state.runRefusal = 'acquisition.run-day-cap';
        const s = scene();
        await s.enter();

        await s.offer();

        expect(server.slotCalls()).toEqual([]);
        expect(s.log).toContain('story.register.acquisition.run-day-cap');
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
    });

    it('offline plays exactly as before: no slot, a local offer, nothing queued, nothing said', async () => {
        const server = fakeServer();
        server.state.online = false;
        const s = scene();
        await s.enter();

        expect(await s.offer()).toBe('party');

        expect(server.slotCalls()).toEqual([]);
        expect(s.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body']);
        const [entry] = await s.roster();
        expect(entry).toMatchObject({ species: SPECIES, origin: 'wild' });
        expect(entry.acquisitionKey).toBeUndefined();
        expect(entry.id).not.toMatch(/^[0-9a-f]{8}-/);
        expect(s.log).toEqual([]);
        expect(await s.queue()).toEqual([]);
    });

    it('the entry\'s run grant carries the bag the run took in (#6247)', async () => {
        const server = fakeServer();
        const s = scene({ bag: [{ itemKey: 'oran_berry', count: 6 }, { itemKey: 'power_band', count: 1 }] });
        await s.enter();

        expect(server.runCalls()).toHaveLength(1);
        expect(server.runCalls()[0].body['loadout']).toEqual([
            { itemId: 'oran_berry', qty: 6 },
            { itemId: 'power_band', qty: 1 },
        ]);
        expect(s.runGrant()).not.toBeNull();
    });

    it('signed out asks nothing at all', async () => {
        const server = fakeServer();
        const s = scene();
        s.signOut();
        await s.enter();

        await s.offer();

        expect(server.runCalls()).toEqual([]);
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
    });

    it('a slot that does not answer inside the wait is a local recruit, never swapped afterwards', async () => {
        const server = fakeServer();
        server.state.slotHangs = true;
        const s = scene();
        await s.enter();

        await s.offer();

        expect(server.slotCalls()).toHaveLength(1);
        expect(s.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body']);
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
        expect(await s.queue()).toEqual([]);
    });

    it('a wild shown shiny on the floor keeps its coat and is never asked about (C1)', async () => {
        const server = fakeServer();
        const s = scene();
        await s.enter();

        await s.offer({ shiny: true });

        expect(server.slotCalls()).toEqual([]);
        expect(s.prompts[0]).toMatchObject({
            title: 'story.dungeon.recruit.title-shiny',
            body: 'story.dungeon.recruit.body-shiny',
        });
        const [entry] = await s.roster();
        expect(entry.shiny).toBe(true);
        expect(entry.acquisitionKey).toBeUndefined();
    });

    it('a declined offer asks for no slot, writes nothing and queues nothing', async () => {
        const server = fakeServer();
        const s = scene({ answer: false });
        await s.enter();

        expect(await s.offer()).toBeNull();

        expect(server.slotCalls()).toEqual([]);
        expect(server.redeemCalls()).toEqual([]);
        expect(await s.roster()).toEqual([]);
        expect(await s.queue()).toEqual([]);
        expect(s.log).toEqual(['dungeon.log.recruit.declined']);
    });

    it('a full roster is refused before any slot is spent', async () => {
        const server = fakeServer();
        const s = scene();
        await s.enter();
        vi.spyOn(s.save, 'canAddToRoster').mockResolvedValue(false);

        expect(await s.offer()).toBeNull();

        expect(server.slotCalls()).toEqual([]);
        expect(s.prompts).toEqual([]);
        expect(s.log).toEqual(['story.register.cap.wild']);
    });

    it.each(['raid', 'pit', 'dojo', 'tutorial'] as const)('a %s run asks for no run grant', async kind => {
        const server = fakeServer();
        const s = scene({ kind });
        await s.enter();

        expect(server.runCalls()).toEqual([]);
    });

    it('a run grant from an earlier run instance is never used', async () => {
        const server = fakeServer();
        const s = scene();
        await s.enter();
        s.nextRun();

        await s.offer();

        expect(server.slotCalls()).toEqual([]);
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
    });

    describe('an already-caught recruit is preserved when redemption fails', () => {
        it('refused: stays on the roster as the granted identity, unsealed', async () => {
            const server = fakeServer();
            server.state.gender = 'F';
            server.state.redeemRefusal = 'acquisition.grant-expired';
            const s = scene();
            await s.enter();

            expect(await s.offer()).toBe('party');

            const [entry] = await s.roster();
            const [redeemed] = server.redeemCalls();
            expect(entry).toMatchObject({
                id: redeemed.body['acquisitionKey'],
                species: SPECIES,
                gender: 'F',
            });
            expect(entry.registered).not.toBe(true);
            expect(await s.queue()).toEqual([]);
        });

        it('offline: stays on the roster with its redemption queued', async () => {
            const server = fakeServer();
            const s = scene();
            await s.enter();
            // The connection drops between the grant and the redemption.
            const acceptGrant = s.registry.acceptGrant.bind(s.registry);
            vi.spyOn(s.registry, 'acceptGrant').mockImplementation(async (grant, recruit) => {
                server.state.online = false;
                return acceptGrant(grant, recruit);
            });

            expect(await s.offer()).toBe('party');

            const [entry] = await s.roster();
            expect(entry.registered).not.toBe(true);
            expect((await s.queue()).map(q => q.body.acquisitionKey)).toEqual([entry.id]);
        });

        it('the call throws after the roster write: the written entry still joins', async () => {
            fakeServer();
            const s = scene();
            await s.enter();
            vi.spyOn(s.registry, 'acceptGrant').mockImplementation(async grant => {
                await s.save.addToRoster(grant.species, 4, {
                    id: grant.acquisitionKey,
                    acquisitionKey: grant.acquisitionKey,
                    shiny: grant.shiny,
                    gender: grant.gender,
                    origin: 'wild',
                });
                throw new Error('redeem blew up');
            });

            expect(await s.offer()).toBe('party');

            const roster = await s.roster();
            expect(roster).toHaveLength(1);
            expect(roster[0].acquisitionKey).toBe(roster[0].id);
            expect(s.reported).toEqual(['dungeon/recruit-redeem']);
        });
    });

    it('every offer key has an English row with the name and level in its body', () => {
        for (const key of [
            'title',
            'title-shiny',
            'body',
            'body-shiny',
            'accept',
            'decline',
        ]) {
            const line = enNode(`story.dungeon.recruit.${key}`);
            expect(typeof line).toBe('string');
            if (key.startsWith('body')) {
                expect(String(line)).toContain('{{name}}');
                expect(String(line)).toContain('{{level}}');
            }
        }
        // The filing bodies went with the slot before the offer (#6029).
        expect(enNode('story.dungeon.recruit.body-filed')).toBeUndefined();
        expect(enNode('story.dungeon.recruit.body-filed-sparkle')).toBeUndefined();
        expect(String(enNode('dungeon.log.recruit.sparkle'))).toContain('{{name}}');
    });
});

describe('the run loadout rides the run grant (#6247)', () => {
    const BAG = [
        { itemKey: 'oran-berry', count: 99 },
        { itemKey: 'oran-berry', count: 3 },
        { itemKey: 'reviver-seed', count: 1, sticky: true },
    ];
    const LOADOUT = [
        { itemId: 'oran-berry', qty: 99 },
        { itemId: 'oran-berry', qty: 3 },
        { itemId: 'reviver-seed', qty: 1 },
    ];

    it('a fresh entry sends the bag it carried in and its save slot, on the one request it already makes', async () => {
        const server = fakeServer();
        const s = scene({ bag: BAG });
        await s.enter();

        expect(server.calls, 'no request of its own').toHaveLength(1);
        expect(server.runCalls()[0].body).toMatchObject({ dungeonId: DUNGEON, loadout: LOADOUT, saveSlot: 1 });
        expect(s.runGrant()).not.toBeNull();
    });

    it('an empty bag is sent as an empty loadout', async () => {
        const server = fakeServer();
        await scene({ bag: [] }).enter();
        expect(server.runCalls()[0].body['loadout']).toEqual([]);
    });

    it('a resume, a reload mid-run or a rejoin is a new run instance, and sends the bag it holds then', async () => {
        const server = fakeServer();
        const s = scene({ bag: BAG });
        await s.enter();
        // Rest and leave, then Resume: the parked bag plus what was carried on top.
        s.nextRun();
        s.setBag([...BAG, { itemKey: 'apple', count: 2 }]);
        await s.enter();

        expect(server.runCalls().map(call => call.body['loadout'])).toEqual([
            LOADOUT,
            [...LOADOUT, { itemId: 'apple', qty: 2 }],
        ]);
    });

    it('an entry asked again after no answer sends the same loadout, and never holds the floor up', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const server = fakeServer();
            server.state.online = false;
            const s = scene({ bag: BAG });
            await s.enter();
            expect(s.runGrant(), 'the floor builds with no grant').toBeNull();

            server.state.online = true;
            await vi.advanceTimersByTimeAsync(5_000);
            await vi.waitFor(() => expect(s.runGrant()).not.toBeNull());
            expect(server.runCalls().map(call => call.body['loadout'])).toEqual([LOADOUT]);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each<CapRunKind>(['story', 'tutorial', 'pit', 'raid', 'dojo'])(
        'a %s run asks for no run grant, so carries no loadout (its id is outside the catalog, or it takes no bag)',
        async kind => {
            const server = fakeServer();
            await scene({ kind, bag: BAG }).enter();
            expect(server.calls).toEqual([]);
        },
    );
});

describe('wild recruit — party runs, per account under the shared seed (doc 28 §3.1.10)', () => {
    const HOST = 42;
    const MEMBER = 77;

    /** Two members of one party run, each its own account; the host holds the floor. */
    async function party(server: ReturnType<typeof fakeServer>) {
        const host = scene({ account: HOST, party: { hosting: true } });
        const member = scene({ account: MEMBER, party: { hosting: false } });
        await host.enter();
        await member.enter();
        expect(server.runCalls()).toHaveLength(2);
        return { host, member };
    }

    it('two members on distinct accounts each open, spend and redeem their own run, and seal their own recruit', async () => {
        const server = fakeServer();
        const { host, member } = await party(server);

        expect(await host.offer()).toBe('party');
        expect(await member.offer()).toBe('party');

        // One run grant each, under each one's own session, linked by the
        // party's run id for the audit and by nothing else. Each carries its
        // own member's bag (#6247), empty here.
        expect(server.runCalls().map(c => [c.token, c.body])).toEqual(
            [HOST, MEMBER].map(account => [
                tokenFor(account),
                {
                    protocolVersion: 1,
                    catalogVersion: ACQUISITION_CATALOG_VERSION,
                    dungeonId: DUNGEON,
                    partyRunId: PARTY_RUN,
<<<<<<< HEAD
                    // Each member's own bag (#6247), empty here, and its save slot.
                    loadout: [],
                    saveSlot: 1,
=======
                    loadout: [],
>>>>>>> origin/main
                },
            ]),
        );
        const hostRun = host.runGrant()!.runKey;
        const memberRun = member.runGrant()!.runKey;
        expect(hostRun).not.toBe(memberRun);
        expect(server.runHolder(hostRun)).toBe(tokenFor(HOST));
        expect(server.runHolder(memberRun)).toBe(tokenFor(MEMBER));

        // Each slot was asked under the asker's own run, and each redemption
        // names a grant the redeemer holds: nobody touched a peer's keys.
        for (const account of [HOST, MEMBER]) {
            const [slot] = server.slotCalls(account);
            const ownRun = account === HOST ? hostRun : memberRun;
            expect(slot.path).toContain(`/runs/${ownRun}/slots`);
            const [redeem] = server.redeemCalls(account);
            expect(server.grantHolder(String(redeem.body['slotKey']))).toBe(tokenFor(account));
        }
        expect(server.calls.every(c => c.token !== null)).toBe(true);

        const [hostEntry] = await host.roster();
        const [memberEntry] = await member.roster();
        expect(hostEntry).toMatchObject({ registered: true, acquisitionKey: hostEntry.id });
        expect(memberEntry).toMatchObject({ registered: true, acquisitionKey: memberEntry.id });
        expect(hostEntry.id).not.toBe(memberEntry.id);
        expect(server.redeemCalls(HOST)[0].body['acquisitionKey']).toBe(hostEntry.id);
        expect(server.redeemCalls(MEMBER)[0].body['acquisitionKey']).toBe(memberEntry.id);

        // Nothing of it crossed the party link, or asked the floor host.
        expect(host.said).toEqual([]);
        expect(member.said).toEqual([]);
    });

    it('the floor host gains no extra caps: its fourth slot of the run is refused like anyone’s, and a member’s run is untouched', async () => {
        const server = fakeServer();
        const { host, member } = await party(server);
        spreadLocalIds();

        for (let i = 0; i < 4; i++) await host.offer();
        await member.offer();

        const hostRoster = await host.roster();
        expect(hostRoster.filter(entry => entry.registered === true)).toHaveLength(3);
        expect(hostRoster.filter(entry => entry.acquisitionKey === undefined)).toHaveLength(1);
        expect(host.log).toContain('story.register.acquisition.run-cap');
        expect(server.slotsOf(host.runGrant()!.runKey)).toBe(3);
        // The member's own run spent its own first slot, and sealed it.
        expect(server.slotsOf(member.runGrant()!.runKey)).toBe(1);
        expect((await member.roster())[0].registered).toBe(true);
        expect(member.log).toEqual([]);
        // The host's requests are a member's requests: the same fields, no more.
        const shape = (account: number) =>
            server.calls.filter(c => c.token === tokenFor(account)).map(c => Object.keys(c.body).sort());
        expect(new Set(shape(HOST).map(String))).toEqual(new Set(shape(MEMBER).map(String)));
    });

    it('a coat is the server’s per account: one member’s rare grant is theirs alone', async () => {
        const server = fakeServer();
        server.state.shinyFor.add(MEMBER);
        const { host, member } = await party(server);

        await host.offer();
        await member.offer();

        expect((await host.roster())[0]).toMatchObject({ registered: true });
        expect((await host.roster())[0].shiny).not.toBe(true);
        expect((await member.roster())[0]).toMatchObject({ registered: true, shiny: true });
        // Both offers were the plain local one; only the member's join says shiny.
        expect(member.prompts[0].body).toBe('story.dungeon.recruit.body');
        expect(host.prompts[0].body).toBe('story.dungeon.recruit.body');
        expect(member.log).toEqual(['dungeon.log.recruit.sparkle']);
        expect(host.log).toEqual([]);
    });

    it('a shiny asserted by a peer seals nothing: no slot is asked, the recruit is local and unsealed', async () => {
        const server = fakeServer();
        // The server would grant a rare coat, too; it is never asked.
        server.state.shiny = true;
        const { member } = await party(server);

        // The wild's coat came from the floor host (`enemyReinforced`), a
        // peer's word: it is the floor coat this screen showed (C1), never a
        // fact the register is told or seals.
        expect(await member.offer({ shiny: true })).toBe('party');

        expect(server.slotCalls()).toEqual([]);
        expect(server.redeemCalls()).toEqual([]);
        const [entry] = await member.roster();
        expect(entry.shiny).toBe(true);
        expect(entry.acquisitionKey).toBeUndefined();
        expect(entry.registered).not.toBe(true);
        expect(await member.queue()).toEqual([]);
        // No request this run made carries a coat, a seed or a gender.
        for (const call of server.calls) {
            expect(Object.keys(call.body)).not.toEqual(
                expect.arrayContaining([expect.stringMatching(/shiny|seed|gender|coat/i)]),
            );
        }
    });

    it('the shared run seed never reaches a request, not even inside a legacy party run id', async () => {
        const server = fakeServer();
        const legacy = scene({ account: MEMBER, party: { runId: `legacy-${RUN_SEED}` } });
        await legacy.enter();

        await legacy.offer();

        expect(server.runCalls()).toHaveLength(1);
        expect(server.runCalls()[0].body).not.toHaveProperty('partyRunId');
        for (const call of server.calls) {
            expect(`${call.path} ${JSON.stringify(call.body)}`).not.toContain(String(RUN_SEED));
        }
        // The run is still this account's own, and its recruit seals.
        expect((await legacy.roster())[0].registered).toBe(true);
    });

    describe('a member who disconnects mid-floor', () => {
        it('a dropped party link changes nothing: the next recruit is asked under the member’s own run', async () => {
            const server = fakeServer();
            const { member } = await party(server);
            const runKey = member.runGrant()!.runKey;

            member.setLink(false);
            expect(await member.offer()).toBe('party');

            expect(server.runCalls(MEMBER)).toHaveLength(1);
            expect(server.slotCalls(MEMBER).map(c => c.path)).toEqual([
                `/pmd/registry/acquisition/runs/${runKey}/slots`,
            ]);
            expect((await member.roster())[0].registered).toBe(true);
            expect(member.said).toEqual([]);
        });

        it('a run ended under the offer asks for no slot; a rejoin opens a new run, never the old one', async () => {
            const server = fakeServer();
            const { member } = await party(server);
            const firstRun = member.runGrant()!.runKey;

            // The link drops and the run ends with the offer open: the
            // dialog closes unanswered, which is a no.
            member.setLink(false);
            member.answerWith(false);
            expect(await member.offer()).toBeNull();

            expect(server.slotsOf(firstRun)).toBe(0);
            expect(server.slotCalls()).toEqual([]);
            expect(server.redeemCalls()).toEqual([]);
            expect(await member.roster()).toEqual([]);
            expect(await member.queue()).toEqual([]);

            // The rejoin enters the party's run afresh, so it asks again.
            member.setLink(true);
            member.answerWith(true);
            await member.enter();
            const secondRun = member.runGrant()!.runKey;
            expect(secondRun).not.toBe(firstRun);
            expect(server.runCalls(MEMBER).map(c => c.body['partyRunId'])).toEqual([PARTY_RUN, PARTY_RUN]);

            await member.offer();

            // The refusal spent nothing on the first run; the new recruit
            // is the new run's.
            expect(server.slotsOf(firstRun)).toBe(0);
            expect(server.slotsOf(secondRun)).toBe(1);
            const [entry] = await member.roster();
            const [redeem] = server.redeemCalls(MEMBER);
            expect(redeem.body['acquisitionKey']).toBe(entry.id);
            expect(entry.registered).toBe(true);
        });
    });

    it('an offline member stays unsealed beside a teammate who seals, and gets nothing retroactively', async () => {
        const server = fakeServer();
        server.state.offline.add(MEMBER);
        const host = scene({ account: HOST, party: { hosting: true } });
        const member = scene({ account: MEMBER, party: {} });
        await host.enter();
        await member.enter();
        spreadLocalIds();

        await host.offer();
        await member.offer();

        expect((await host.roster())[0].registered).toBe(true);
        const [local] = await member.roster();
        expect(local).toMatchObject({ species: SPECIES, origin: 'wild' });
        expect(local.acquisitionKey).toBeUndefined();
        expect(local.registered).not.toBe(true);
        expect(member.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body']);
        expect(await member.queue()).toEqual([]);
        expect(member.log).toEqual([]);

        // Back online mid-run: a run that started offline never gets slots
        // retroactively (§3.1.7), and a teammate's run is not borrowed.
        server.state.offline.delete(MEMBER);
        await member.offer();

        expect(server.calls.filter(c => c.token === tokenFor(MEMBER))).toEqual([]);
        const roster = await member.roster();
        expect(roster).toHaveLength(2);
        expect(roster.every(entry => entry.registered !== true)).toBe(true);
        expect(member.said).toEqual([]);
    });

    it('the party wire carries no authorization: no payload names a run, a slot or an acquisition key', () => {
        // Specs execute in Node from the app root (`coop-allies-wiring.spec.ts`).
        const root = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
        const multiplayer = join(root, 'src/app/features/multiplayer/lib');
        for (const file of ['protocol.ts', 'parse.ts']) {
            const source = readFileSync(join(multiplayer, file), 'utf8');
            expect(source).not.toMatch(/runKey|slotKey|acquisitionKey|redeemBy|Idempotency/);
        }
    });
});
