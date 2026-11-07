import { chromium, expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { localSignalling, type LocalSignalling } from '../helpers/nostr-relay';
import {
    iceReadouts, recordPeerConnections, type CandidateReadout, type IceReadout, type SelectedPair,
} from '../helpers/turn-relay';
import { Timeline, recordConnectionStates, reportErrors, reportState, type RowDiagnostics } from './diagnostics';
import { startHttpBridge, type HttpBridge } from './http-bridge';
import {
    HTTP_PROXY_PORT, PUBLIC_SERVICES_IP, Topology, requireNetworkLab,
    type Impairment, type NetworkLab, type Peer, type PublicServices, type TopologyKind,
} from './topology';
import EN from '../../public/i18n/en.json';

/**
 * The WebRTC network matrix (@network): two real browsers form a party
 * over each of a set of real network topologies, and the test asserts both
 * WHICH candidate pair ICE nominated (from `getStats()`, as both pages hold
 * it: `settledPairs`) and that the party then works: the two players see
 * each other and a Dojo seat taken on one screen appears on the other,
 * which crosses the data channel.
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
 *   same-lan        both peers on one bridge                 host pair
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
     * A's link goes down mid-session and comes back. `recover`: the party
     * notices, re-forms and its seats agree. `cleanup`: afterwards each
     * page holds one connected RTCPeerConnection, not two.
     */
    linkDrop?: 'recover' | 'cleanup';
    /** A known product gap: the row must fail until it is fixed (`test.fail`). */
    knownGap?: string;
}

const DIRECT: CandidateType[] = ['srflx', 'prflx'];

/** Over NAT both ends are the NATs' public mappings: srflx, or prflx when a check beat the trickle. */
const expectSrflx = (a: SelectedPair, b: SelectedPair) => {
    for (const pair of [a, b]) {
        expect(DIRECT, `local ${describe(pair)}`).toContain(pair.local.type);
        expect(DIRECT, `remote ${describe(pair)}`).toContain(pair.remote.type);
        expect(pair.local.address).toMatch(/^203\.0\.113\./);
    }
};

const ROWS: Row[] = [
    {
        name: 'same-lan: both peers on one bridge pair directly on the LAN',
        kind: 'same-lan',
        needs: ['userns', 'nft'],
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
        // One relay end is enough: the relay accepts the symmetric side's
        // datagrams from any port once it has a permission for the address.
        expectPair: (a, b) => {
            expect([a.local.type, a.remote.type], `A: ${describe(a)}`).toContain('relay');
            expect([b.local.type, b.remote.type], `B: ${describe(b)}`).toContain('relay');
        },
    },
    {
        name: 'udp-blocked: no UDP leaves either LAN, the pair is relayed over TURN/TCP',
        kind: 'udp-blocked',
        needs: ['userns', 'nft'],
        expectPair: (a, b) => {
            for (const pair of [a, b]) {
                expect(pair.local.type, describe(pair)).toBe('relay');
                expect(pair.local.relayProtocol, describe(pair)).toBe('tcp');
            }
        },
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

async function launchIn(peer: Peer): Promise<Browser> {
    return chromium.launch({
        executablePath: WRAPPER,
        env: { ...process.env, PMD_NETNS_PID: String(peer.pid), PMD_NETNS_CHROMIUM: chromiumBinary() },
        args: [
            ...(process.env['CI'] ? ['--disable-gpu'] : []),
            `--proxy-server=http://${PUBLIC_SERVICES_IP}:${HTTP_PROXY_PORT}`,
            // localhost goes through the proxy too (it is the host's, not the
            // peer's), and TURN over TCP does not (it is in the topology).
            `--proxy-bypass-list=<-loopback>;${PUBLIC_SERVICES_IP}`,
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
    const browser = await launchIn(peer);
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
 * Whether two pages' readouts name the same candidate. A srflx or relay
 * candidate reads the same on both pages. A host candidate is a prflx on the
 * far page, at its NAT's mapping when there is one, so the two cannot be
 * compared and match. Otherwise the port decides, and the address too when
 * both pages report it (an mDNS host's is withheld).
 */
function sameCandidate(x: CandidateReadout, y: CandidateReadout): boolean {
    const types = [x.type, y.type];
    if (types.includes('host') && types.includes('prflx')) return true;
    const known = (address: string) => address !== '' && address !== '(withheld)';
    return x.port !== null && x.port === y.port && (!known(x.address) || !known(y.address) || x.address === y.address);
}

const samePair = (pair: SelectedPair, other: SelectedPair) =>
    sameCandidate(pair.local, other.local) && sameCandidate(pair.remote, other.remote);

/** The same pair seen from the other page: its two ends swapped. */
const mirrors = (pair: SelectedPair, other: SelectedPair) => samePair(pair, { local: other.remote, remote: other.local });

interface Agreement {
    /** The pair ICE nominated, as A and as B hold it. */
    agreed: [SelectedPair, SelectedPair];
    /** What each page is sending on right now. */
    selected: [SelectedPair, SelectedPair];
}

/**
 * The pair both pages agree on. The controlling side nominates its selected
 * pair; the controlled side holds that same pair among its nominated ones
 * once its own checks on it pass. Until it switches to it, the controlled
 * side may go on sending on another pair that passed its checks, so its own
 * selection is not what ICE chose: rtt-150 in run 42256351626 went red with
 * B on srflx -> srflx (A's mapping) while A still sent to B's relay, both
 * pages connected, when its expectation was held to each page's selection.
 */
async function agreedPairs(a: Player, b: Player): Promise<Agreement> {
    const sides = [{ player: a, ice: await readIce(a) }, { player: b, ice: await readIce(b) }];
    const selected: [SelectedPair, SelectedPair] = [sides[0].ice.selected, sides[1].ice.selected];
    const roles = `A ${sides[0].ice.role}, B ${sides[1].ice.role}`;
    const controlling = sides.filter(side => side.ice.role === 'controlling');
    expect(controlling, `exactly one page is ICE-controlling (${roles})`).toHaveLength(1);
    const lead = controlling[0];
    const follower = sides.find(side => side !== lead)!;
    const nominated = lead.ice.selected;
    expect(lead.ice.nominated.some(pair => samePair(pair, nominated)),
        `${lead.player.name} (controlling) has not nominated its selected pair ${describe(nominated)}`).toBe(true);
    const held = follower.ice.nominated.find(pair => mirrors(pair, nominated));
    expect(held, `${follower.player.name} holds no nominated pair matching ${lead.player.name}'s ${describe(nominated)} `
        + `(nominated there: ${follower.ice.nominated.map(describe).join('; ') || 'none'})`).toBeDefined();
    return { agreed: lead === sides[0] ? [nominated, held!] : [held!, nominated], selected };
}

/**
 * The pair ICE settles on. The first pair to pass its checks is selected
 * at once, and Chromium switches to a better one when that one's checks
 * pass (a TURN/TCP pair can win the first race on a busy host while the
 * srflx checks are still in flight), so the row's expectation is held to
 * the nominated pair as both pages hold it (`agreedPairs`) within the
 * expect timeout. The settled pair is logged, and each page's own
 * selection when it is not that pair.
 */
async function settledPairs(a: Player, b: Player, row: Row): Promise<void> {
    let settled: Agreement | null = null;
    await expect(async () => {
        settled = await agreedPairs(a, b);
        row.expectPair(...settled.agreed);
    }).toPass({ timeout: 15_000 });
    const { agreed, selected } = settled!;
    const line = (pairs: SelectedPair[]) => `A ${describe(pairs[0])}; B ${describe(pairs[1])}`;
    const note = line(agreed) === line(selected) ? line(agreed) : `${line(agreed)} (sending on: ${line(selected)})`;
    console.log(`[webrtc-matrix] ${test.info().title.split(':')[0]}: ${note}`);
    test.info().annotations.push({ type: 'ice-pair', description: note });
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
            await requireNetworkLab(...row.needs);
            const bridge: HttpBridge = await startHttpBridge();
            const topology = await Topology.create(row.kind);
            const players: Player[] = [];
            const rowName = test.info().title.split(':')[0];
            const timeline = new Timeline(rowName);
            const diag: RowDiagnostics = { row: rowName, timeline, players, reported: false };
            current = diag;
            try {
                const services = await topology.startPublicServices(bridge.socket);
                const signalling = localSignalling();
                const [a, b] = await Promise.all([
                    bootPlayer('A', topology.peers.a, signalling, services),
                    bootPlayer('B', topology.peers.b, signalling, services),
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
                await settledPairs(a, b, row);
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
                throw error;
            } finally {
                // A link drop that went green says what it left behind too: whether the
                // connection the party gave up on was closed is what link-drop-cleanup guards.
                if (row.linkDrop && !diag.reported) await reportState(diag, test.info(), 'end of row', false);
                await Promise.all(players.map(player => player.browser.close()));
                await topology.close();
                await bridge.close();
            }
        });
    }
});
