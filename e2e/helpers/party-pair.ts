import { chromium, test as base, webkit } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DUNGEON_ASSETS, assetsReachable, openApp, playFromMenu } from './boot';
import { routeTickets } from './world-relay';
import type { WorldRelay } from './world-relay';

/**
 * Two players on two ENGINES for the party-connectivity probe (#1406,
 * `e2e/probes/party-connectivity.spec.ts`, its own config
 * `e2e/party-connectivity.config.ts`). Not part of the ordinary suite.
 *
 * Each player is its own browser PROCESS, not a context of a shared one: two
 * Chromium contexts share one network service, and with it one mDNS
 * responder, which is a thing two devices never share. Every readout here is
 * reduced to enums, counts and millisecond offsets before it leaves the page
 * or reaches a results file: no share code, room id, peer id, relay URL,
 * candidate address or SDP.
 */

export type EngineName = 'chromium' | 'webkit';

export interface PairOption {
    a: EngineName;
    b: EngineName;
    /**
     * `required`: this pair must connect, or the probe itself is broken (the
     * Chromium baseline). `record`: whatever happens is the finding, and the
     * spec asserts only that the diagnostics NAME it.
     */
    expect: 'required' | 'record';
}

export const test = base.extend<object, { pair: PairOption }>({
    pair: [{ a: 'chromium', b: 'chromium', expect: 'required' }, { option: true, scope: 'worker' }],
});

/**
 * Launch one player's browser. WebKit honours `PMD_WEBKIT_EXECUTABLE`, a
 * launcher for a box whose host libraries Playwright's own check refuses
 * (a development container, which has no root to install them: the libraries are
 * extracted beside the browser instead). That launcher skips the check.
 */
export async function launchEngine(engine: EngineName): Promise<Browser> {
    if (engine === 'chromium') return chromium.launch();
    const executablePath = process.env['PMD_WEBKIT_EXECUTABLE'];
    if (executablePath) process.env['PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS'] = '1';
    return webkit.launch(executablePath ? { executablePath } : {});
}

export interface PlayerSpec {
    sub: string;
    alias: string;
    starter: { nature: string; species: string };
}

export interface Player extends PlayerSpec {
    engine: EngineName;
    browser: Browser;
    context: BrowserContext;
    page: Page;
}

const VIEWPORT = { width: 1280, height: 720 } as const;

/** A cold player standing in the square, pointed at the local world relay; null with no CDN. */
export async function bootPlayer(engine: EngineName, spec: PlayerSpec, relay: WorldRelay): Promise<Player | null> {
    const browser = await launchEngine(engine);
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await routeTickets(context, relay, spec);
    const page = await context.newPage();
    await openApp(page);
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await browser.close();
        return null;
    }
    await page.evaluate((url: string) => (window as any).__pmdTestApi.useWorldRelay(url), relay.url);
    await playFromMenu(page, { starter: spec.starter });
    return { ...spec, engine, browser, context, page };
}

/**
 * After a reload: back from the main menu to the square. The save is still
 * there, so no starter is stamped and no beat is spent again; the relay
 * address is in memory only, so it is set again before Play, which is when
 * `PartyRejoinService` reopens the remembered world and party.
 */
export async function replayAfterReload(player: Player, relay: WorldRelay): Promise<void> {
    await player.page.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 15_000 });
    await player.page.evaluate((url: string) => (window as any).__pmdTestApi.useWorldRelay(url), relay.url);
    await playFromMenu(player.page, { starter: null, beats: [] });
}

// ─── sanitized readouts ───

export interface PartyReadout {
    peers: number;
    /** Species each party peer's PRESENCE carried, which only the P2P room delivers. */
    presenceSpecies: string[];
    rejoin: string;
    connectivity: ConnectivityReadout;
}

export interface ConnectivityReadout {
    joinedBy: 'create' | 'join' | null;
    firstPeerAfterJoinMs: number | null;
    relays: string[];
    peers: {
        route: string;
        localCandidate: string | null;
        remoteCandidate: string | null;
        relayProtocol: string | null;
        pingRttMs: number | null;
        connectedAfterJoinMs: number | null;
    }[];
    /** Whether the party room holds TURN credentials (the log's connectivity line). */
    turn: boolean | null;
    attempt: AttemptReadout | null;
}

export interface AttemptReadout {
    ordinal: number;
    intent: string;
    turn: string | null;
    sockets: string[] | null;
    connectedPeers: number;
    failure: string | null;
    /** Connections never answered that never left `new`: Trystero's pooled offers, mostly. */
    idle: number;
    pairing: {
        ice: string;
        connection: string;
        local: Record<string, number>;
        remote: Record<string, number>;
        /** Remote candidates applied (`addIceCandidate`), mDNS hosts as `mdns`; needs no stats read. */
        remoteApplied: Record<string, number>;
        link: { route: string; localCandidate: string | null; remoteCandidate: string | null; relayProtocol: string | null };
        transitions: { t: number; kind: string; state: string }[];
    }[];
}

/** The latest attempt, every time as an offset from that attempt's start. */
export async function readParty(page: Page): Promise<PartyReadout> {
    return page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const state = api.partyState();
        const raw = await api.partyConnectivity();
        const attempt = raw.attempts[raw.attempts.length - 1] ?? null;
        const pick = (o: any) => ({ route: o.route, localCandidate: o.localCandidate, remoteCandidate: o.remoteCandidate, relayProtocol: o.relayProtocol });
        return {
            peers: state.peers,
            presenceSpecies: api.partyPeers().map((p: any) => String(p.species)),
            rejoin: String(state.rejoin.status),
            connectivity: {
                joinedBy: raw.joinedBy,
                firstPeerAfterJoinMs: raw.firstPeerAfterJoinMs,
                relays: raw.relays,
                peers: raw.peers.map((p: any) => ({ ...pick(p), pingRttMs: p.pingRttMs, connectedAfterJoinMs: p.connectedAfterJoinMs })),
                turn: raw.connectivity.turn,
                attempt: attempt && {
                    ordinal: attempt.ordinal,
                    intent: attempt.intent,
                    turn: attempt.turn,
                    sockets: attempt.sockets,
                    connectedPeers: attempt.connectedPeers,
                    failure: attempt.failure,
                    idle: attempt.connections.filter((c: any) => !c.pairing).length,
                    pairing: attempt.connections.filter((c: any) => c.pairing).slice(0, 6).map((c: any) => ({
                        ice: c.ice,
                        connection: c.connection,
                        local: c.local,
                        remote: c.remote,
                        remoteApplied: c.remoteApplied,
                        link: pick(c.link),
                        transitions: c.transitions
                            .filter((t: any) => t.kind !== 'signalling')
                            .slice(0, 12)
                            .map((t: any) => ({ t: t.at - attempt.startedAt, kind: t.kind, state: t.state })),
                    })),
                },
            },
        };
    });
}

export type Diagnosis = 'paired' | 'no-signalling' | 'no-pairing' | 'ice-failed' | 'pairing-incomplete';

/**
 * One side's verdict, the same ladder `docs/audit/probe-party-connect.mjs`
 * uses: a live peer that ANSWERED a ping and sent presence is paired; with
 * no relay socket ever open it is signalling; a post-SDP failure is ICE;
 * nothing ever pairing is a room nobody else is in.
 */
export function diagnose(readout: PartyReadout): Diagnosis {
    const pinged = readout.connectivity.peers.some(p => p.pingRttMs !== null);
    if (readout.peers > 0 && pinged && readout.presenceSpecies.length > 0) return 'paired';
    const attempt = readout.connectivity.attempt;
    if (!attempt) return 'no-pairing';
    if (attempt.sockets !== null && !attempt.sockets.includes('open')) return 'no-signalling';
    if (attempt.failure === 'pairing' || attempt.pairing.some(c => c.ice === 'failed' || c.connection === 'failed')) {
        return 'ice-failed';
    }
    if (attempt.pairing.length === 0) return 'no-pairing';
    return 'pairing-incomplete';
}

/** Party-room log entries about connectivity and the page lifecycle, details scrubbed of anything code-shaped. */
export async function readLifecycleLog(page: Page, sinceT: number): Promise<{ t: number; kind: string; detail: string }[]> {
    const kinds = ['page', 'relay-lock', 'rejoin', 'relay-sockets', 'turn-creds', 'ice-state', 'pc-state', 'ice-route', 'join', 'leave'];
    const entries: { t: number; room: string; kind: string; detail?: string }[] = await page.evaluate(() =>
        (window as any).__pmdTestApi.mpLog(),
    );
    return entries
        .filter(e => e.room === 'party' && e.t >= sinceT && kinds.includes(e.kind))
        .slice(0, 40)
        .map(e => ({ t: e.t - sinceT, kind: e.kind, detail: (e.detail ?? '').replace(/\b[A-Z2-9]{6}\b/g, '<code>') }));
}

/** The party log's clock now, for `readLifecycleLog`'s `sinceT`. */
export async function logClock(page: Page): Promise<number> {
    const entries: { t: number }[] = await page.evaluate(() => (window as any).__pmdTestApi.mpLog());
    return entries.length ? entries[entries.length - 1].t : 0;
}

/**
 * Append one sanitized step to this project's results file
 * (`PMD_PARTY_RESULTS_DIR`, or the test's own output folder).
 */
export function recordStep(project: string, results: Record<string, unknown>[], step: Record<string, unknown>): void {
    results.push({ at: new Date().toISOString(), ...step });
    const dir = process.env['PMD_PARTY_RESULTS_DIR'] ?? path.join(__dirname, '../test-results/party-connectivity');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${project}.json`), `${JSON.stringify(results, null, 2)}\n`);
}
