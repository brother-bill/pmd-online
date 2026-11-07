import type { Page } from '@playwright/test';
import { test as base } from './fixtures';
import { startTurnServer } from './turn-server';

/**
 * A TURN relay on 127.0.0.1 for the suite's two-browser WebRTC specs, so a
 * pair never depends on the host's network: not its interfaces, its
 * firewall, mDNS, NAT hairpinning or public STUN.
 *
 * Why: brobot-mc1's e2e runner is walled off every private range by an
 * nftables egress table (the superproject's
 * `deploy/runners/register-mc1-e2e-runner.sh`), and its only routes between
 * two pages are mc1's LAN and Docker-bridge addresses, which that table
 * rejects. `dojo-seal` failed there three ways in a row (mDNS names nobody
 * resolved, then the LAN address, then 127.0.0.1 host candidates that ICE
 * never completed). With `useTurnRelay` (`__pmdTestApi.useIceServers`)
 * the page gathers relay candidates only (`iceTransportPolicy: 'relay'`)
 * through this server, so both ends of every pair are a port on 127.0.0.1
 * that this process owns, and the bytes cross loopback here.
 *
 * The server is `helpers/turn-server.ts` (RFC 5766 reduced to what
 * libwebrtc sends, no npm dependency; its header says why).
 *
 * One relay per worker (the `turnRelay` fixture of this file's `test`), on an
 * ephemeral port the OS picks, so parallel workers never collide. Its
 * credentials are random per start and never leave the run.
 */

export interface TurnRelay {
    /** `turn:127.0.0.1:<port>?transport=udp` */
    readonly urls: string;
    readonly username: string;
    readonly credential: string;
    /** Allocations made so far, for a spec's diagnostics. */
    allocations(): number;
    close(): Promise<void>;
}

/** Start a relay on 127.0.0.1. `close()` it; the `turnRelay` fixture does. */
export async function startTurnRelay(): Promise<TurnRelay> {
    const server = await startTurnServer({ host: '127.0.0.1' });
    return {
        urls: `turn:127.0.0.1:${server.port}?transport=udp`,
        username: server.username,
        credential: server.credential,
        allocations: () => server.allocations().udp,
        close: () => server.close(),
    };
}

/**
 * The suite's `test` (`helpers/fixtures.ts`) plus a worker-scoped
 * `turnRelay`, for a spec that pairs browsers: import `test` from here, call
 * `useTurnRelay(page, turnRelay)` on each page before its party forms, and
 * assert the pair with `selectedPairs` (`recordPeerConnections` as the
 * context's init script).
 */
export const test = base.extend<object, { turnRelay: TurnRelay }>({
    turnRelay: [
        // eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern
        async ({}, use) => {
            const relay = await startTurnRelay();
            await use(relay);
            await relay.close();
        },
        { scope: 'worker' },
    ],
});

/** Point this page's next party rooms at the relay, relay candidates only. */
export async function useTurnRelay(page: Page, relay: TurnRelay): Promise<void> {
    await page.evaluate(
        config => (window as any).__pmdTestApi.useIceServers(config),
        {
            iceServers: [{ urls: relay.urls, username: relay.username, credential: relay.credential }],
            iceTransportPolicy: 'relay' as const,
        },
    );
}

/** One end of a candidate pair, read from `getStats()`. */
export interface CandidateReadout {
    /** host, srflx, prflx or relay */
    type: string;
    address: string;
    /** Withheld with the address on an mDNS host candidate. */
    port: number | null;
    /** For a relay candidate, how the page reaches its TURN server: udp, tcp or tls. */
    relayProtocol: string | null;
}

export interface SelectedPair {
    local: CandidateReadout;
    remote: CandidateReadout;
}

/** One candidate pair of a connection, with what its checks and traffic say. */
export interface PairReadout extends SelectedPair {
    /** `frozen`, `waiting`, `in-progress`, `succeeded` or `failed`. */
    state: string;
    nominated: boolean;
    /** The pair the transport sends on now (`selectedCandidatePairId`). */
    selected: boolean;
    bytesSent: number;
    bytesReceived: number;
}

/** One connected peer connection's ICE, as `getStats()` reports it. */
export interface IceReadout {
    /** `controlling` or `controlled`: which page nominates. For the record only. */
    role: string;
    /** The pair this page sends on now. */
    selected: SelectedPair;
    /** Every candidate pair of the transport, for a failure's report. */
    pairs: PairReadout[];
}

/** An init script: remember every RTCPeerConnection that sets a local description. */
export function recordPeerConnections(): void {
    const seen: RTCPeerConnection[] = ((window as any).__e2ePeerConnections = []);
    const setLocal = RTCPeerConnection.prototype.setLocalDescription;
    RTCPeerConnection.prototype.setLocalDescription = function (this: RTCPeerConnection, ...args: unknown[]) {
        if (!seen.includes(this)) seen.push(this);
        return (setLocal as (...a: unknown[]) => Promise<void>).apply(this, args);
    } as typeof setLocal;
}

/**
 * Each connected peer connection's ICE role, selected pair and candidate
 * pairs on this page. Needs `recordPeerConnections` in the page.
 */
export const iceReadouts = (page: Page): Promise<IceReadout[]> =>
    page.evaluate(async () => {
        interface Side { type: string; address: string; port: number | null; relayProtocol: string | null }
        interface Pair { local: Side; remote: Side }
        interface Row extends Pair { state: string; nominated: boolean; selected: boolean; bytesSent: number; bytesReceived: number }
        const out: { role: string; selected: Pair; pairs: Row[] }[] = [];
        for (const pc of ((window as any).__e2ePeerConnections ?? []) as RTCPeerConnection[]) {
            if (pc.connectionState !== 'connected') continue;
            const stats = [...(await pc.getStats()).values()] as any[];
            const byId = new Map(stats.map(entry => [entry.id, entry]));
            const transport = stats.find(entry => entry.type === 'transport' && entry.selectedCandidatePairId);
            const selected = transport && byId.get(transport.selectedCandidatePairId);
            if (!selected) continue;
            const side = (id: string): Side => ({
                type: String(byId.get(id)?.candidateType),
                address: String(byId.get(id)?.address ?? '(withheld)'),
                port: byId.get(id)?.port ?? null,
                relayProtocol: byId.get(id)?.relayProtocol ?? null,
            });
            const pair = (entry: any): Pair => ({ local: side(entry.localCandidateId), remote: side(entry.remoteCandidateId) });
            out.push({
                role: String(transport.iceRole),
                selected: pair(selected),
                pairs: stats
                    .filter(entry => entry.type === 'candidate-pair' && entry.transportId === transport.id)
                    .map(entry => ({
                        ...pair(entry),
                        state: String(entry.state),
                        nominated: entry.nominated === true,
                        selected: entry.id === selected.id,
                        bytesSent: Number(entry.bytesSent ?? 0),
                        bytesReceived: Number(entry.bytesReceived ?? 0),
                    })),
            });
        }
        return out;
    });

/** The candidate pair ICE selected on each connected peer connection of this page. */
export const selectedPairs = async (page: Page): Promise<SelectedPair[]> =>
    (await iceReadouts(page)).map(readout => readout.selected);
