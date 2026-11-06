import type { Browser, Page, TestInfo } from '@playwright/test';

/**
 * What a matrix row says about itself, so a red night can be read from the
 * run rather than reproduced (e2e network nightly, 2026-10-24 to 10-26: three
 * link-drop rows went red with nothing to say why). It asserts nothing.
 *
 * - A timeline: each step of the row as it happens, seconds since the row
 *   began (link down, each page noticing, link up, each page re-forming).
 * - Every RTCPeerConnection's state changes and `close()` calls, recorded in
 *   the page on the same wall clock (`recordConnectionStates`), so the
 *   timeline and the connections line up: whether the connection the party
 *   gave up on was ever closed is what `link-drop-cleanup` guards (a known
 *   gap until Trystero 0.26's shared peer began destroying a peer it clears
 *   on close; no row carries `knownGap` today).
 * - When a row fails or times out: each page's connections and selected
 *   pairs, the party's event log (`__pmdTestApi.mpLog()`, its system
 *   entries), and the full error text. The whole of it is also attached to
 *   the report as JSON.
 *
 * Every line starts with `[webrtc-matrix]`: the nightly
 * (`e2e-network-nightly.yml`, "Selected pairs") copies those lines into the
 * run's summary.
 */

export const LOG_PREFIX = '[webrtc-matrix]';

/** The party log's system entries a failure prints, newest last (the attachment has all of it). */
const PARTY_LOG_LINES = 40;
/** A page that does not answer within this is reported as such, not waited on. */
const PAGE_READ_MS = 10_000;

export function log(row: string, text: string): void {
    for (const line of text.split('\n')) console.log(`${LOG_PREFIX} ${row}: ${line}`);
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
// eslint-disable-next-line no-control-regex
const stripAnsi = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '');

export class Timeline {
    readonly startedAt = Date.now();
    readonly marks: { label: string; at: number }[] = [];

    constructor(private readonly row: string) {}

    mark(label: string): void {
        const at = Date.now();
        this.marks.push({ label, at });
        log(this.row, `+${this.since(at)} ${label}`);
    }

    since(at: number): string {
        return seconds(at - this.startedAt);
    }
}

/**
 * An init script: give every RTCPeerConnection an id on its first local
 * description and record each change of its connection, ICE, gathering and
 * signalling state, and each `close()`, with `Date.now()`. Chained over
 * `recordPeerConnections`; it changes nothing the page does.
 */
export function recordConnectionStates(): void {
    interface Entry { pc: number; at: number; event: string; connection: string; ice: string; gathering: string; signaling: string }
    const HISTORY_MAX = 2000;
    const history: Entry[] = ((window as any).__e2ePcStates = []);
    let next = 1;
    const note = (pc: RTCPeerConnection, event: string) => {
        if (history.length >= HISTORY_MAX) history.shift();
        history.push({
            pc: (pc as any).__e2eId, at: Date.now(), event,
            connection: pc.connectionState, ice: pc.iceConnectionState,
            gathering: pc.iceGatheringState, signaling: pc.signalingState,
        });
    };
    const setLocal = RTCPeerConnection.prototype.setLocalDescription;
    RTCPeerConnection.prototype.setLocalDescription = function (this: RTCPeerConnection, ...args: unknown[]) {
        if (!(this as any).__e2eId) {
            (this as any).__e2eId = next++;
            note(this, 'first local description');
            for (const event of ['connectionstatechange', 'iceconnectionstatechange', 'icegatheringstatechange']) {
                this.addEventListener(event, () => note(this, event.replace('statechange', '')));
            }
        }
        return (setLocal as (...a: unknown[]) => Promise<void>).apply(this, args);
    } as typeof setLocal;
    const close = RTCPeerConnection.prototype.close;
    RTCPeerConnection.prototype.close = function (this: RTCPeerConnection) {
        if ((this as any).__e2eId) note(this, 'close() called');
        return close.apply(this);
    };
}

interface Side { type: string; address: string; relayProtocol: string | null }

interface PageState {
    partyPeers: number | string;
    connections: { pc: number | null; connection: string; ice: string; closeCalled: boolean; pair: { local: Side; remote: Side } | null }[];
    history: { pc: number; at: number; event: string; connection: string; ice: string; gathering: string; signaling: string }[];
    partyLog: { t: number; room: string; dir: string; kind: string; peer?: string; detail?: string }[] | string;
}

async function readPage(page: Page): Promise<PageState> {
    return page.evaluate(async () => {
        const w = window as any;
        let partyPeers: number | string;
        try {
            partyPeers = w.__pmdTestApi.partyPeers().length;
        } catch (error) {
            partyPeers = `unreadable: ${String(error)}`;
        }
        const history = (w.__e2ePcStates ?? []) as PageState['history'];
        const connections: PageState['connections'] = [];
        for (const pc of (w.__e2ePeerConnections ?? []) as RTCPeerConnection[]) {
            let pair: PageState['connections'][number]['pair'] = null;
            try {
                const stats = [...(await pc.getStats()).values()] as any[];
                const byId = new Map(stats.map(entry => [entry.id, entry]));
                const transport = stats.find(entry => entry.type === 'transport' && entry.selectedCandidatePairId);
                const selected = transport && byId.get(transport.selectedCandidatePairId);
                const side = (id: string) => ({
                    type: String(byId.get(id)?.candidateType),
                    address: String(byId.get(id)?.address ?? '(withheld)'),
                    relayProtocol: byId.get(id)?.relayProtocol ?? null,
                });
                if (selected) pair = { local: side(selected.localCandidateId), remote: side(selected.remoteCandidateId) };
            } catch {
                // a closed connection has no stats to give
            }
            const id = (pc as any).__e2eId ?? null;
            connections.push({
                pc: id,
                connection: pc.connectionState,
                ice: pc.iceConnectionState,
                closeCalled: history.some(entry => entry.pc === id && entry.event === 'close() called'),
                pair,
            });
        }
        let partyLog: PageState['partyLog'];
        try {
            partyLog = w.__pmdTestApi.mpLog();
        } catch (error) {
            partyLog = `unreadable: ${String(error)}`;
        }
        return { partyPeers, connections, history, partyLog };
    });
}

function withinPageRead<T>(read: Promise<T>): Promise<T | string> {
    return Promise.race([
        read.catch(error => `unreadable: ${String(error).split('\n')[0]}`),
        new Promise<string>(resolve => setTimeout(() => resolve(`no answer within ${PAGE_READ_MS / 1000}s`), PAGE_READ_MS)),
    ]);
}

const describeSide = (side: Side) => `${side.type}${side.relayProtocol ? `/${side.relayProtocol}` : ''} ${side.address}`;

export interface RowDiagnostics {
    row: string;
    timeline: Timeline;
    players: { name: string; page: Page; browser: Browser }[];
    /** The full report was printed already (a failure is printed once). */
    reported: boolean;
}

/**
 * Print each page's connections and their state history; with `partyLog`,
 * the party's system log too. `why` heads the block.
 */
export async function reportState(diag: RowDiagnostics, testInfo: TestInfo, why: string, partyLog: boolean): Promise<void> {
    const { row, timeline } = diag;
    log(row, `state (${why}) at +${timeline.since(Date.now())}`);
    for (const player of diag.players) {
        const state = player.browser.isConnected() ? await withinPageRead(readPage(player.page)) : 'browser already closed';
        if (typeof state === 'string') {
            log(row, `${player.name}: ${state}`);
            continue;
        }
        log(row, `${player.name}: party peers ${state.partyPeers}; ${state.connections.length} recorded connection(s)`);
        for (const c of state.connections) {
            const pair = c.pair ? `${describeSide(c.pair.local)} -> ${describeSide(c.pair.remote)}` : 'no selected pair';
            log(row, `${player.name}:   #${c.pc ?? '?'} ${c.connection} (ice ${c.ice})${c.closeCalled ? ', close() called' : ', never closed'}; ${pair}`);
        }
        const byPc = new Map<number, string[]>();
        for (const entry of state.history) {
            const steps = byPc.get(entry.pc) ?? [];
            const text = entry.event === 'close() called' ? 'close()' : `${entry.connection}/${entry.ice}`;
            if (steps.at(-1)?.endsWith(` ${text}`) !== true) steps.push(`+${timeline.since(entry.at)} ${text}`);
            byPc.set(entry.pc, steps);
        }
        for (const [pc, steps] of byPc) log(row, `${player.name}:   #${pc} history (connection/ice): ${steps.join(', ')}`);
        if (partyLog) {
            if (typeof state.partyLog === 'string') {
                log(row, `${player.name}: party log ${state.partyLog}`);
            } else {
                const system = state.partyLog.filter(entry => entry.dir === 'sys');
                log(row, `${player.name}: party log, last ${Math.min(PARTY_LOG_LINES, system.length)} of ${system.length} system entries (t = ms on the page's log clock):`);
                for (const entry of system.slice(-PARTY_LOG_LINES)) {
                    log(row, `${player.name}:   t=${entry.t} ${entry.room} ${entry.kind}${entry.peer ? ` peer=${entry.peer}` : ''}${entry.detail ? ` ${entry.detail}` : ''}`);
                }
            }
        }
        await testInfo.attach(`diagnostics-${player.name}-${why.replace(/\W+/g, '-')}.json`, {
            body: JSON.stringify({ timeline: timeline.marks.map(m => ({ ...m, since: timeline.since(m.at) })), ...state }, null, 2),
            contentType: 'application/json',
        });
    }
}

/** The failing row's error text, every line, as the run summary should carry it. */
export function reportErrors(diag: RowDiagnostics, testInfo: TestInfo): void {
    log(diag.row, `${testInfo.status} (expected ${testInfo.expectedStatus}) at +${diag.timeline.since(Date.now())}`);
    for (const error of testInfo.errors) {
        log(diag.row, `error: ${stripAnsi(error.message ?? error.value ?? String(error))}`);
    }
}
