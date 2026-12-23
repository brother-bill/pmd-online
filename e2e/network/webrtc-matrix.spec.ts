import { chromium, expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { localSignalling, type LocalSignalling } from '../helpers/nostr-relay';
import {
    iceReadouts, recordPeerConnections, type CandidateReadout, type IceReadout, type SelectedPair,
} from '../helpers/turn-relay';
import { startCoturn, type CoturnRelay } from './coturn/coturn';
import { coturnRowsRunHere } from './coturn/gate';
import type { RelayConfig } from './coturn/render';
import { Timeline, log, recordConnectionStates, reportErrors, reportState, type RowDiagnostics } from './diagnostics';
import { startHttpBridge, type HttpBridge } from './http-bridge';
import {
    HTTP_PROXY_PORT, PUBLIC_SERVICES_IP, Topology, requireNetworkLab,
    type Impairment, type NetworkLab, type Peer, type PublicServices, type TopologyKind,
} from './topology';
import EN from '../../public/i18n/en.json';

/**
 * The WebRTC network matrix (@network): two real browsers form a party
 * over each of a set of real network topologies, and the test asserts both
 * WHICH candidate pair the session uses (from `getStats()`: the pair both
 * pages send on, `settledPairs`) and that the party then works: the two
 * players see each other and a Dojo seat taken on one screen appears on the
 * other, which crosses the data channel.
 *
 * Nothing in the app or the browser is mocked. The topologies are Linux
 * network namespaces with veths, bridges, nftables NAT and `tc netem`
 * (`topology.ts`, which needs no root); each browser runs inside its own
 * namespace; STUN and TURN are a real server on the topology's "internet"
 * (`helpers/turn-server.ts`, UDP and TCP). The app is pointed at those
 * servers the way production points it at its own (`__pmdTestApi
 * .useIceServers`: STUN plus TURN, `iceTransportPolicy: 'all'`), so ICE
 * chooses among host, srflx and relay itself. Two things are not part of the
 * topology: the party's Nostr signalling is the suite's in-process stand-in
 * (`helpers/nostr-relay.ts`, routed through Playwright), and the pages load
 * the app and the CDN through an HTTP proxy back to the host
 * (`http-bridge.ts`). Neither carries a WebRTC packet.
 *
 * Rows:
 *   same-lan        both peers on one bridge, STUN/TURN      host pair
 *                   100 ms away
 *   cone-nat        each behind its own port-preserving NAT  srflx pair
 *   symmetric-nat   A behind a fully-random NAT              a relay end
 *   udp-blocked     both NATs drop all UDP                   relay over TURN/TCP
 *   rtt-150         cone-nat, 75 ms each way, 10 ms jitter    srflx pair
 *   loss-2, loss-10 cone-nat, 2% / 10% loss each way          srflx pair
 *   link-drop       cone-nat, A's link down mid-session,     the party notices,
 *                   then back                                re-forms, seats agree
 *   link-drop-      the same, then: one live RTCPeerConnection per page.
 *   cleanup         A regression guard: until Trystero 0.26 the old
 *                   connection was never closed, and this row carried
 *                   `knownGap`. 0.26's shared peer destroys a peer it
 *                   clears on close, so it passes. No row carries
 *                   `knownGap` today; a new gap still takes one.
 *
 *   coturn-eu-,     symmetric-nat and udp-blocked over        the same, and the relay
 *   coturn-na-      production's coturn (`coturn/`)           is coturn
 *
 * `PMD_NETLAB_DEBUG=1` logs the pages' failed requests and the HTTP
 * bridge's upstream errors.
 *
 * Not the deploy gate: the deploy's two-browser spec pairs through the
 * loopback relay (`helpers/turn-relay.ts`). This runs in the nightly
 * workflow's `@network` job, on a runner that allows unprivileged user
 * namespaces and netem. Where it cannot build a topology, every row FAILS
 * with the reason (`requireNetworkLab`); it never skips.
 *
 *   cd e2e && npx playwright test --config=network.config.ts
 */

type CandidateType = 'host' | 'srflx' | 'prflx' | 'relay';

interface Row {
    name: string;
    kind: TopologyKind;
    needs: (keyof NetworkLab)[];
    /** What A's and B's selected pair may be, local end first, on each page. */
    expectPair: (a: SelectedPair, b: SelectedPair) => void;
    impair?: Impairment;
    /**
     * How far away the internet's STUN/TURN server is, as a round trip
     * (`TurnServerOptions.rttMs`). 0 when unset: the server on the same
     * wire as every router.
     */
    servicesRttMs?: number;
    /**
     * The internet's STUN/TURN is production's coturn on this config, in
     * place of `helpers/turn-server.ts`, and each player's credentials are
     * minted by api-time's code: A signed in, B a guest.
     */
    coturn?: RelayConfig;
    /**
     * A's link goes down mid-session and comes back. `recover`: the party
     * notices, re-forms and its seats agree. `cleanup`: afterwards each
     * page holds one connected RTCPeerConnection, not two.
     */
    linkDrop?: 'recover' | 'cleanup';
    /** A known product gap: the row must fail until it is fixed (`test.fail`). */
    knownGap?: string;
}

const DIRECT: CandidateType[] = ['srflx', 'prflx'];

/**
 * A STUN/TURN server a player's browser reaches across the internet, never
 * on their LAN: a round trip of 100 ms, the far end of what a player sees.
 * The same-lan row needs it, because there a relay pair races the LAN pair
 * (README, "Why same-lan could end on the relay"): Chromium gathers the
 * mDNS-named host candidate last, stops gathering once any pair is strongly
 * connected, and Trystero ignores a connected peer's later signals, so a
 * relay pair that connects first keeps the host candidates from ever
 * crossing. Measured 2026-11-08, ten rows each: at 0 ms the relay pair won 2
 * and 1; at 50 ms none, though one side's host candidate missed once; at
 * 100 ms none, both host candidates crossing every time.
 */
const SERVICES_ACROSS_THE_INTERNET_MS = 100;

/**
 * Over NAT both ends are the NATs' public mappings: srflx, or prflx when a
 * check beat the candidate. A page learns its OWN mapping as a local prflx
 * when its first check connects before its STUN answer is back (Chromium
 * stops gathering once a pair is strongly connected), and getStats withholds
 * a prflx candidate's address (it reads ''), so the address is held to the
 * NATs' only where the page reports one.
 */
const expectSrflx = (a: SelectedPair, b: SelectedPair) => {
    for (const pair of [a, b]) {
        expect(DIRECT, `local ${describe(pair)}`).toContain(pair.local.type);
        expect(DIRECT, `remote ${describe(pair)}`).toContain(pair.remote.type);
        if (pair.local.type !== 'prflx' || reported(pair.local.address)) {
            expect(pair.local.address, `local ${describe(pair)}`).toMatch(/^203\.0\.113\./);
        }
    }
};

/** One relay end is enough: the relay accepts the symmetric side's datagrams from any port once it has a permission for the address. */
const expectARelayEnd = (a: SelectedPair, b: SelectedPair) => {
    expect([a.local.type, a.remote.type], `A: ${describe(a)}`).toContain('relay');
    expect([b.local.type, b.remote.type], `B: ${describe(b)}`).toContain('relay');
};

const expectRelayOverTcp = (a: SelectedPair, b: SelectedPair) => {
    for (const pair of [a, b]) {
        expect(pair.local.type, describe(pair)).toBe('relay');
        expect(pair.local.relayProtocol, describe(pair)).toBe('tcp');
    }
};

/** The two topologies no pair crosses without a relay, over production's coturn on one of its configs. */
const coturnRows = (config: RelayConfig): Row[] => [
    {
        name: `coturn-${config}-symmetric-nat: no direct path, the pair goes through production's coturn (${config} config)`,
        kind: 'symmetric-nat',
        needs: ['userns', 'nft'],
        coturn: config,
        expectPair: expectARelayEnd,
    },
    {
        name: `coturn-${config}-udp-blocked: no UDP leaves either LAN, the pair is relayed over TCP by production's coturn (${config} config)`,
        kind: 'udp-blocked',
        needs: ['userns', 'nft'],
        coturn: config,
        expectPair: expectRelayOverTcp,
    },
];

const ROWS: Row[] = [
    {
        name: 'same-lan: both peers on one bridge pair directly on the LAN',
        kind: 'same-lan',
        needs: ['userns', 'nft'],
        servicesRttMs: SERVICES_ACROSS_THE_INTERNET_MS,
        // Direct on the LAN: never through a NAT mapping or the relay.
        // Chromium hides a host candidate behind an mDNS name, so a side
        // may learn the other's LAN address (or its own) from the checks
        // themselves, which getStats() calls prflx.
        expectPair: (a, b) => {
            for (const pair of [a, b]) {
                expect(['host', 'prflx'], `local ${describe(pair)}`).toContain(pair.local.type);
                expect(['host', 'prflx'], `remote ${describe(pair)}`).toContain(pair.remote.type);
            }
        },
    },
    {
        name: 'cone-nat: each behind its own NAT, the pair is server-reflexive',
        kind: 'cone-nat',
        needs: ['userns', 'nft'],
        expectPair: expectSrflx,
    },
    {
        name: 'symmetric-nat: A behind a symmetric NAT, B behind a restricted one, the pair goes through a relay',
        kind: 'symmetric-nat',
        needs: ['userns', 'nft'],
        expectPair: expectARelayEnd,
    },
    {
        name: 'udp-blocked: no UDP leaves either LAN, the pair is relayed over TURN/TCP',
        kind: 'udp-blocked',
        needs: ['userns', 'nft'],
        expectPair: expectRelayOverTcp,
    },
    {
        name: 'rtt-150: 150 ms round trip with 10 ms jitter on A\'s link',
        kind: 'cone-nat',
        needs: ['userns', 'nft', 'netem'],
        impair: { delayMs: 75, jitterMs: 10 },
        expectPair: expectSrflx,
    },
    {
        name: 'loss-2: 2% loss each way on A\'s link',
        kind: 'cone-nat',
        needs: ['userns', 'nft', 'netem'],
        impair: { lossPercent: 2 },
        expectPair: expectSrflx,
    },
    {
        name: 'loss-10: 10% loss each way on A\'s link',
        kind: 'cone-nat',
        needs: ['userns', 'nft', 'netem'],
        impair: { lossPercent: 10 },
        expectPair: expectSrflx,
    },
    {
        name: 'link-drop: A\'s link goes down mid-session; the party notices, re-forms when it is back, and its seats agree',
        kind: 'cone-nat',
        needs: ['userns', 'nft'],
        linkDrop: 'recover',
        expectPair: expectSrflx,
    },
    {
        name: 'link-drop-cleanup: after the party re-forms, each page holds one live connection to the other',
        kind: 'cone-nat',
        needs: ['userns', 'nft'],
        linkDrop: 'cleanup',
        expectPair: expectSrflx,
    },
    ...coturnRows('eu'),
    ...coturnRows('na'),
];

const VIEWPORT = { width: 1280, height: 720 } as const;
/** Pairing over a topology, signalling included; netem rows take longer. */
const LINK_BOUND_MS = 60_000;
const LOBBY = EN.story.dojo.lobby;
const WRAPPER = path.join(__dirname, 'chromium-in-netns.sh');

function describe(pair: SelectedPair): string {
    const side = (c: SelectedPair['local']) => `${c.type}${c.relayProtocol ? `/${c.relayProtocol}` : ''} ${c.address}`;
    return `${side(pair.local)} -> ${side(pair.remote)}`;
}

/** chrome-headless-shell, as Playwright would launch it headless, else the full build. */
function chromiumBinary(): string {
    const full = chromium.executablePath();
    const shell = full.replace(
        /chromium-(\d+)\/chrome-linux(64)?\/chrome$/,
        'chromium_headless_shell-$1/chrome-headless-shell-linux64/chrome-headless-shell',
    );
    return existsSync(shell) ? shell : full;
}

async function launchIn(peer: Peer, turnHost: string): Promise<Browser> {
    return chromium.launch({
        executablePath: WRAPPER,
        env: { ...process.env, PMD_NETNS_PID: String(peer.pid), PMD_NETNS_CHROMIUM: chromiumBinary() },
        args: [
            ...(process.env['CI'] ? ['--disable-gpu'] : []),
            `--proxy-server=http://${PUBLIC_SERVICES_IP}:${HTTP_PROXY_PORT}`,
            // localhost goes through the proxy too (it is the host's, not the
            // peer's), and TURN over TCP does not (it is in the topology).
            `--proxy-bypass-list=<-loopback>;${turnHost}`,
        ],
    });
}

interface Player {
    name: string;
    browser: Browser;
    context: BrowserContext;
    page: Page;
}

async function bootPlayer(name: string, peer: Peer, signalling: LocalSignalling, services: PublicServices): Promise<Player> {
    const browser = await launchIn(peer, services.host);
    const context = await browser.newContext({ viewport: { ...VIEWPORT }, baseURL: test.info().project.use.baseURL });
    await context.addInitScript(recordPeerConnections);
    await context.addInitScript(recordConnectionStates);
    await signalling.route(context);
    // A guest: nothing to sync with the API.
    await context.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    const page = await context.newPage();
    if (process.env['PMD_NETLAB_DEBUG']) {
        page.on('requestfailed', r => console.log(`[${name}] failed ${r.url()} ${r.failure()?.errorText}`));
        page.on('console', m => m.type() === 'error' && console.log(`[${name}] console ${m.text().slice(0, 200)}`));
    }
    await openApp(page);
    // A matrix that cannot reach the CDN through its own bridge is broken, not skipped.
    expect(await assetsReachable(page, DUNGEON_ASSETS), `${name}: the game's CDN is unreachable through the topology's HTTP bridge`).toBe(true);
    await playFromMenu(page, { starter: { nature: 'Docile', species: name === 'A' ? 'Charmander' : 'Bulbasaur' } });
    // Production's shape: STUN plus TURN (UDP and TCP), every candidate type allowed.
    await page.evaluate(config => (window as any).__pmdTestApi.useIceServers(config), {
        iceServers: [
            { urls: services.stun },
            { urls: [services.turnUdp, services.turnTcp], username: services.username, credential: services.credential },
        ],
        iceTransportPolicy: 'all' as const,
    });
    return { name, browser, context, page };
}

/** RTCPeerConnections on this page that are connected right now. */
const connectedPeerConnections = (page: Page) =>
    page.evaluate(() => ((window as any).__e2ePeerConnections as RTCPeerConnection[]).filter(pc => pc.connectionState === 'connected').length);

const partyPeers = (page: Page) => page.evaluate(() => (window as any).__pmdTestApi.partyPeers().length as number);

async function openPlayTogether(page: Page): Promise<Locator> {
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
    const dialog = page.locator('app-party-dialog');
    await expect(dialog).toBeVisible();
    return dialog;
}

function seats(dialog: Locator) {
    const root = dialog.locator('app-spar-lobby');
    return {
        taken: root.locator('ul.seat-list').first().locator('li.seat:not(.empty)'),
        take: root.getByRole('button', { name: LOBBY['take-seat'] }),
    };
}

async function linked(a: Player, b: Player, message: string, onLinked?: (player: Player) => void): Promise<void> {
    for (const player of [a, b]) {
        await expect.poll(() => partyPeers(player.page), { message: `${player.name}: ${message}`, timeout: LINK_BOUND_MS }).toBe(1);
        onLinked?.(player);
    }
}

async function readIce(player: Player): Promise<IceReadout> {
    let readouts: IceReadout[] = [];
    await expect.poll(async () => (readouts = await iceReadouts(player.page)).length, {
        message: `${player.name} has no selected candidate pair`,
    }).toBe(1);
    return readouts[0];
}

/**
 * Whether two pages' readouts name the same candidate. A relay candidate,
 * or a srflx one through a NAT that keeps its mapping, reads the same on
 * both pages. A host or srflx candidate is a prflx on the far page when the
 * far page learned it from a check, at whatever mapping its NAT gave that
 * destination (a symmetric NAT gives each its own port), so those cannot be
 * compared and match. Otherwise the port decides, and the address too when
 * both pages report it (an mDNS host's is withheld).
 */
function sameCandidate(x: CandidateReadout, y: CandidateReadout): boolean {
    const types = [x.type, y.type];
    if (types.includes('prflx') && (types.includes('host') || types.includes('srflx'))) return true;
    return x.port !== null && x.port === y.port && (!reported(x.address) || !reported(y.address) || x.address === y.address);
}

/** Whether a page reported a candidate's address: getStats withholds an mDNS host's and a prflx's. */
function reported(address: string): boolean {
    return address !== '' && address !== '(withheld)';
}

/** The same pair seen from the other page: its two ends swapped. */
const mirrors = (pair: SelectedPair, other: SelectedPair) =>
    sameCandidate(pair.local, other.remote) && sameCandidate(pair.remote, other.local);

/** The pages' selections, [A, B]. */
type Selections = [SelectedPair, SelectedPair];

const sameSelections = (x: Selections, y: Selections) =>
    describe(x[0]) === describe(y[0]) && describe(x[1]) === describe(y[1]);

/** Two reads of the pair in use, this far apart, before it counts as settled. */
const SETTLE_READ_MS = 1_000;

function pairTable(name: string, ice: IceReadout): string[] {
    const end = (c: CandidateReadout) => `${c.type}${c.relayProtocol ? `/${c.relayProtocol}` : ''} ${c.address}:${c.port ?? '?'}`;
    return [
        `${name} (${ice.role}) sends on ${describe(ice.selected)}; its candidate pairs:`,
        ...ice.pairs.map(pair => `${name}:   ${pair.selected ? '*' : ' '} ${end(pair.local)} -> ${end(pair.remote)} `
            + `${pair.state}${pair.nominated ? ', nominated' : ''}, sent ${pair.bytesSent} B, received ${pair.bytesReceived} B`),
    ];
}

/**
 * The pair the session uses, held to the row's expectation. Each page
 * sends on its transport's selected pair, and the row needs the two pages
 * on the SAME pair, seen from both ends (`mirrors`), on two reads
 * `SETTLE_READ_MS` apart, and that pair of the row's type, within the expect
 * timeout. Not a nominated pair: Chromium marks several pairs nominated, and
 * a relay pair that won the first race can be among them while the pages
 * send elsewhere (run 42391798804, after #1347 asserted on one). Not one
 * page's selection either: a page can send on a pair the other is not using
 * (rtt-150, run 42256351626: B on srflx -> srflx while A sent to B's relay).
 *
 * The first selection to pass its checks wins at once, and Chromium moves
 * to a better pair when that one's checks pass (a TURN/TCP pair can win the
 * first race on a busy host), so the expectation is read again until it
 * holds or the timeout ends. When it ends, both pages' whole pair tables
 * are logged: what each sent on, and what each pair's checks and bytes said.
 */
async function settledPairs(a: Player, b: Player, row: Row): Promise<Selections> {
    const rowName = test.info().title.split(':')[0];
    let first: Selections | null = null;
    let previous: Selections | null = null;
    let last: [IceReadout, IceReadout] | null = null;
    try {
        await expect(async () => {
            last = [await readIce(a), await readIce(b)];
            const now: Selections = [last[0].selected, last[1].selected];
            first ??= now;
            const before = previous;
            previous = now;
            expect(mirrors(now[0], now[1]), `A and B are not sending on one pair: A ${describe(now[0])}; B ${describe(now[1])}`).toBe(true);
            expect(before !== null && sameSelections(before, now), `A and B's pair has not held for ${SETTLE_READ_MS / 1000}s`).toBe(true);
            row.expectPair(...now);
        }).toPass({ timeout: 15_000, intervals: [SETTLE_READ_MS] });
    } catch (error) {
        if (last) for (const line of [...pairTable('A', last[0]), ...pairTable('B', last[1])]) log(rowName, line);
        throw error;
    }
    const line = (pairs: Selections) => `A ${describe(pairs[0])}; B ${describe(pairs[1])}`;
    const settled = previous!;
    const note = sameSelections(first!, settled) ? line(settled) : `${line(settled)} (first selected: ${line(first!)})`;
    log(rowName, note);
    test.info().annotations.push({ type: 'ice-pair', description: note });
    return settled;
}

test.describe('@network WebRTC network matrix', () => {
    /** The row running now, for `afterEach`: a row that times out never reaches its own `catch`. */
    let current: RowDiagnostics | null = null;

    // eslint-disable-next-line no-empty-pattern -- Playwright reads a hook's fixtures from this pattern
    test.afterEach(async ({}, testInfo) => {
        const diag = current;
        current = null;
        if (!diag || testInfo.status === testInfo.expectedStatus) return;
        reportErrors(diag, testInfo);
        if (!diag.reported) await reportState(diag, testInfo, testInfo.status ?? 'failed', true);
    });

    for (const row of ROWS) {
        test(row.name, async () => {
            test.fail(!!row.knownGap, row.knownGap);
            test.setTimeout(row.linkDrop ? 300_000 : 180_000);
            if (row.coturn) coturnRowsRunHere();
            await requireNetworkLab(...row.needs);
            const bridge: HttpBridge = await startHttpBridge();
            const topology = await Topology.create(row.kind);
            const players: Player[] = [];
            const rowName = test.info().title.split(':')[0];
            const timeline = new Timeline(rowName);
            const diag: RowDiagnostics = { row: rowName, timeline, players, reported: false };
            current = diag;
            let coturn: CoturnRelay | null = null;
            try {
                let servicesA: PublicServices;
                let servicesB: PublicServices;
                if (row.coturn) {
                    await topology.startHttpProxy(bridge.socket);
                    coturn = await startCoturn(topology, row.coturn);
                    timeline.mark(`coturn listening (${coturn.rendered.image})`);
                    servicesA = coturn.services(coturn.mint.player(1));
                    servicesB = coturn.services(coturn.mint.guest('203.0.113.22'));
                } else {
                    servicesA = servicesB = await topology.startPublicServices(bridge.socket, row.servicesRttMs);
                }
                const signalling = localSignalling();
                const [a, b] = await Promise.all([
                    bootPlayer('A', topology.peers.a, signalling, servicesA),
                    bootPlayer('B', topology.peers.b, signalling, servicesB),
                ]);
                players.push(a, b);
                timeline.mark('both players booted');
                if (row.impair) {
                    await topology.impair(topology.peers.a, row.impair);
                    timeline.mark(`A's link impaired: ${JSON.stringify(row.impair)}`);
                }

                // ─── one party, made the way a player makes one ───
                const aDialog = await openPlayTogether(a.page);
                await aDialog.getByRole('button', { name: /^create a party$/i }).click();
                await expect(aDialog.locator('.code')).toBeVisible();
                const code = await a.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string | null);
                expect(code).toMatch(/^[A-Z2-9]{6}$/);
                const bDialog = await openPlayTogether(b.page);
                await bDialog.getByRole('textbox', { name: 'Party code' }).fill(code!);
                await bDialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
                timeline.mark('party created, B joining');
                await linked(a, b, 'never met the other player', player => timeline.mark(`${player.name} linked`));
                const pairs = await settledPairs(a, b, row);
                if (coturn) {
                    for (const end of pairs.flatMap(pair => [pair.local, pair.remote]).filter(side => side.type === 'relay')) {
                        expect(end.address, 'a relay end that is not coturn').toBe(coturn.address);
                    }
                }
                timeline.mark('pair settled');

                // ─── the party works: a seat taken on one screen shows on the other ───
                await aDialog.getByRole('tab', { name: 'Spar' }).click();
                await bDialog.getByRole('tab', { name: 'Spar' }).click();
                const aSeats = seats(aDialog);
                const bSeats = seats(bDialog);
                await aSeats.take.click();
                await expect(bSeats.taken, 'B never saw A take a seat').toHaveCount(1);
                await bSeats.take.click();
                await expect(aSeats.taken, 'A never saw B take a seat').toHaveCount(2);
                await expect(bSeats.taken).toHaveCount(2);
                timeline.mark('seats agree (2)');

                if (row.linkDrop) {
                    // ─── A's only link goes down: both sides must notice ───
                    await topology.setLink(topology.peers.a, false);
                    timeline.mark('A\'s link down');
                    for (const player of [a, b]) {
                        await expect.poll(() => partyPeers(player.page), {
                            message: `${player.name} never noticed the other player was gone`,
                            timeout: LINK_BOUND_MS,
                        }).toBe(0);
                        timeline.mark(`${player.name} noticed (party peers 0)`);
                    }
                    await topology.setLink(topology.peers.a, true);
                    timeline.mark('A\'s link up');
                    // ─── the party re-forms by itself ───
                    await linked(a, b, 'the party never re-formed after the link came back', player => timeline.mark(`${player.name} re-formed`));
                    if (row.linkDrop === 'cleanup') {
                        // One live connection per peer: the one that dropped is closed.
                        for (const player of [a, b]) {
                            await expect.poll(() => connectedPeerConnections(player.page), {
                                message: `${player.name} still holds the connection the party gave up on`,
                            }).toBe(1);
                        }
                        timeline.mark('one live connection on each page');
                        return;
                    }
                    // The re-formed party holds one seat, the same one on both
                    // screens (which player keeps it varies from run to run),
                    // and the player without one can take it again.
                    await expect(aSeats.taken, 'A and B disagree on the seats after re-forming').toHaveCount(1);
                    await expect(bSeats.taken, 'A and B disagree on the seats after re-forming').toHaveCount(1);
                    const lobbies = async () => `A: ${JSON.stringify(await aDialog.locator('app-spar-lobby ul.seat-list').first().innerText())} `
                        + `(take ${await aSeats.take.isVisible()}); B: ${JSON.stringify(await bDialog.locator('app-spar-lobby ul.seat-list').first().innerText())} `
                        + `(take ${await bSeats.take.isVisible()})`;
                    await expect.poll(async () => (await aSeats.take.isVisible() ? 1 : 0) + (await bSeats.take.isVisible() ? 1 : 0), {
                        message: 'exactly one player should be without a seat',
                    }).toBe(1).catch(async error => {
                        console.log(`[webrtc-matrix] link-drop seats: ${await lobbies()}`);
                        throw error;
                    });
                    const unseated = await aSeats.take.isVisible() ? aSeats : bSeats;
                    await unseated.take.click();
                    await expect(aSeats.taken, 'the seat taken again never showed on both screens').toHaveCount(2);
                    await expect(bSeats.taken).toHaveCount(2);
                    timeline.mark('seats agree after re-forming (2)');
                }
            } catch (error) {
                // Before `finally` closes the browsers: what the pages held when it failed.
                // A known gap fails every night by design, so its party log stays in the attachment.
                diag.reported = true;
                await reportState(diag, test.info(), 'failed', !row.knownGap);
                if (coturn) log(rowName, `coturn's log:\n${coturn.log()}`);
                throw error;
            } finally {
                // A link drop that went green says what it left behind too: whether the
                // connection the party gave up on was closed is what link-drop-cleanup guards.
                if (row.linkDrop && !diag.reported) await reportState(diag, test.info(), 'end of row', false);
                await Promise.all(players.map(player => player.browser.close()));
                await coturn?.close();
                await topology.close();
                await bridge.close();
            }
        });
    }
});
