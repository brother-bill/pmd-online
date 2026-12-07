import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslationService } from '@singularity/ngx-utils';
import {
    PartySessionService,
    type PeerPresence,
} from '../../../services/party-session.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { FloorSyncService } from '../../../services/floor-sync.service';
import { MpEventLogService, type PartyLinkHint } from '../../../services/mp-event-log.service';
import { IssueSummaryService } from '../../../services/issue-summary.service';
import type { IssueReportSummary } from '../../../lib/issue-report';
import type { FloorRoundDiagnostics } from '../../../lib/connection-diagnostics';
import type { MpLogEntry } from '../../../../../shared/lib/net/mp-event-log';
import { ISSUE_REPORT_DIALOG } from '../../../../../core/dialogs/issue-report.dialog';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import {
    UNKNOWN_LINK,
    type JoinAttemptDiagnostics,
    type ObservedConnectionDiagnostics,
    type PartyConnectionDiagnostics,
} from '../../../lib/connection-diagnostics';
import type { DepartedPeer, PeerConnectionView } from '../../../lib/party-status';
import type { MeshGap } from '../../../lib/party-mesh';
import {
    CONNECTION_CHIP_KEY,
    CONNECTION_TEXT,
    PartyStatusDialogComponent,
    type PartyStatusData,
} from './party-status-dialog.component';

/**
 * The co-op status screen, rendered against the REAL language packs: every
 * link state reads as words (so "measuring" can never pass for 0 ms), stale
 * HP says so, and the screen outside a party explains itself.
 */

const PACK_DIR = ['public/i18n', 'apps/pmd-online/public/i18n']
    .map(path => join(process.cwd(), path))
    .find(existsSync)!;
const pack = (lang: string) =>
    JSON.parse(readFileSync(join(PACK_DIR, `${lang}.json`), 'utf-8')) as Record<string, unknown>;
const PACKS = { en: pack('en'), es: pack('es'), ja: pack('ja') };

function lookup(tree: Record<string, unknown>, key: string): unknown {
    let node: unknown = tree;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    return node;
}

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        const text = lookup(PACKS.en, key);
        if (typeof text !== 'string') throw new Error(`missing en.json key: ${key}`);
        return text.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? ''));
    },
};

const NOW = 5_000_000;

function peer(peerId: string, patch: Partial<PeerPresence> = {}): PeerPresence {
    return {
        peerId,
        name: peerId,
        species: 'Eevee',
        badge: '',
        rankTier: 0,
        location: 'dungeon',
        floor: 4,
        hp: 18,
        maxHp: 30,
        x: 0,
        y: 0,
        level: 9,
        st: '',
        lastSeen: NOW,
        ...patch,
    };
}

class FakeSession {
    readonly isActive = signal(true);
    readonly shareCode = signal<string | null>('QK7PW3');
    readonly statusClock = signal(0);
    readonly peers = signal<PeerPresence[]>([]);
    readonly departedPeers = signal<DepartedPeer<PeerPresence>[]>([]);
    readonly meshGaps = signal<MeshGap[]>([]);
    readonly gaveUp = new Set<string>();
    meshGapGaveUp(peerId: string): boolean {
        return this.gaveUp.has(peerId);
    }
    readonly localPresence = signal<PeerPresence>(
        peer('me', { name: 'Team Me', species: 'Pikachu', location: 'hub', hp: 35, maxHp: 35 }),
    );
    readonly links = new Map<string, PeerConnectionView>();
    readonly connectionDiagnostics = vi.fn(async (): Promise<PartyConnectionDiagnostics> => ({
        measuredAt: '2026-09-25T12:34:56.000Z',
        joinedBy: 'join',
        firstPeerAfterJoinMs: 430,
        relays: [{ url: 'wss://relay.example.test/?token=SECRET', state: 'open' }],
        peers: [],
    }));
    connectionFor(peerId: string): PeerConnectionView {
        return this.links.get(peerId) ?? { state: 'disconnected', rttMs: null };
    }
}

/** The floor host signal and the report's game half: null off a floor, as in town. */
class FakeFloorSync {
    readonly hostId = signal<string | null>(null);
    roundDiagnostics: () => FloorRoundDiagnostics | null = () => null;
}

/** The event log's reads the dialog makes: the report's recent entries, peer aliases and the link hint. */
class FakeEventLog {
    entries: MpLogEntry[] = [];
    hint: PartyLinkHint = { kinds: [], relayedOverTcp: false };
    snapshot = () => [...this.entries];
    alias = (peerId: string) => `alias:${peerId}`;
    linkHint = () => this.hint;
}

/** The anonymised summary's parts the copied report carries (`ConnectionReportHealth`). */
const HEALTH_SUMMARY = {
    reportTag: '3fa9c2e1',
    links: [{
        room: 'party', peer: 'P1', samples: 6, medianMs: 410, jitterMs: 30, route: 'relayed', relayProtocol: 'tcp',
        session: { samples: 118, minMs: 40, medianMs: 405, maxMs: 1210 },
    }],
    turnClock: { round: 41, waitingOn: 1, waitedMs: 7_000 },
    attempts: [],
    health: {
        rates: [{ room: 'party', kind: 'presence', sendPerS: 0.33, recvPerS: 0.67 }],
        buffered: [{ peer: 'P1', currentBytes: 0, maxBytes: 70_123 }],
        drops: { graceful: 0, 'ice-disconnected': 1, 'ice-failed': 0, unbound: 0, stalled: 0 },
        rejoins: { rejoining: 1, rejoined: 1, empty: 0, offline: 0, full: 0 },
        rejoinHistory: [{ t: 12_300, state: 'rejoining' }, { t: 15_000, state: 'rejoined' }],
        degraded: { tripped: ['ping'], active: ['ping'] },
    },
} as unknown as IssueReportSummary;

function stubClipboard(writeText: (text: string) => Promise<void>): () => void {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    return () => {
        if (previous) Object.defineProperty(navigator, 'clipboard', previous);
        else Reflect.deleteProperty(navigator, 'clipboard');
    };
}

async function flushCopyTasks(): Promise<void> {
    for (let i = 0; i < 12; i++) await Promise.resolve();
}

/**
 * No CDN in a unit spec: every species resolves to one Normal face whose URL
 * names it, except those listed as missing, which have no manifest.
 */
function fakePortraits(missing: readonly string[] = []) {
    return {
        getManifest: vi.fn(async (id: string) =>
            missing.includes(id)
                ? null
                : { id, default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } } },
        ),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn((id: string) => `blob:portrait-${id}`),
    };
}

function render(
    session: FakeSession,
    floorSync = new FakeFloorSync(),
    data?: PartyStatusData,
    portraits = fakePortraits(),
    eventLog = new FakeEventLog(),
) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            ...(data ? [{ provide: DIALOG_DATA, useValue: data }] : []),
            { provide: PartySessionService, useValue: session },
            { provide: FloorSyncService, useValue: floorSync },
            { provide: MpEventLogService, useValue: eventLog },
            { provide: IssueSummaryService, useValue: { summary: vi.fn(async () => HEALTH_SUMMARY) } },
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
            { provide: PortraitLoaderService, useValue: portraits },
        ],
    });
    const fixture = TestBed.createComponent(PartyStatusDialogComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const card = (name: string) =>
        [...root.querySelectorAll<HTMLElement>('.member')].find(li =>
            li.querySelector('.name')?.textContent?.includes(name),
        );
    return { fixture, root, card };
}

describe('party status dialog', () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
    });
    afterEach(() => vi.useRealTimers());

    it('outside a party, explains how to form one instead of showing an empty list', () => {
        const session = new FakeSession();
        session.isActive.set(false);
        const { root } = render(session);
        expect(root.textContent).toContain('You are not in a co-op party');
        expect(root.querySelector('.members')).toBeNull();
        expect(root.querySelector('.copy-report')).toBeNull();
        expect(session.connectionDiagnostics).not.toHaveBeenCalled();
    });

    it('shows every member with identity, HP, conditions and the link in words', () => {
        const session = new FakeSession();
        session.peers.set([
            peer('Ash', { st: 'burn,sleep' }),
            peer('Bea', { hp: 0 }),
            peer('Cy'),
            peer('Dot'),
        ]);
        session.links.set('Ash', { state: 'connected', rttMs: 84 });
        session.links.set('Bea', { state: 'connected', rttMs: 0 });
        session.links.set('Cy', { state: 'measuring', rttMs: null });
        session.links.set('Dot', { state: 'stale', rttMs: 120 });
        const { root, card } = render(session);

        expect(root.textContent).toContain('Party code QK7PW3');
        expect(root.querySelector('[role="status"]')?.textContent).toContain('Players connected: 5');

        const self = card('Team Me')!;
        expect(self.textContent).toContain('(you)');
        expect(self.textContent).toContain('35 of 35 HP');
        expect(self.textContent).toContain('This device');

        const ash = card('Ash')!;
        expect(ash.querySelector('h3')).not.toBeNull();
        expect(ash.textContent).toContain('Eevee · Lv 9 · B4F');
        expect(ash.textContent).toContain('18 of 30 HP');
        expect(ash.textContent).toContain('Conditions:');
        expect(ash.textContent).toContain('Burn');
        expect(ash.textContent).toContain('Sleep');
        expect(ash.textContent).toContain('ping 84 ms round trip');

        // 0 ms is a measurement; "measuring" is not a number at all
        expect(card('Bea')!.textContent).toContain('ping 0 ms round trip');
        expect(card('Bea')!.textContent).toContain('0 of 30 HP');
        expect(card('Cy')!.textContent).toContain('measuring ping');
        expect(card('Cy')!.textContent).not.toMatch(/\d+ ms/);
        expect(card('Dot')!.textContent).toContain('No recent reply · last ping 120 ms');
        expect(card('Cy')!.textContent).toContain('No status conditions');
    });

    it("puts the region's icon beside a member's location, decorative, and none in town (doc 69 R4)", () => {
        const session = new FakeSession();
        session.peers.set([peer('Ash', { dungeonId: 'tiny-woods' }), peer('Bea', { location: 'hub', floor: 0 })]);
        const { card } = render(session);
        const icon = card('Ash')!.querySelector('.detail app-region-icon svg')!;
        expect(icon.getAttribute('data-icon')).toBe('the-hometown-wilds');
        expect(icon.getAttribute('aria-hidden')).toBe('true');
        expect(card('Ash')!.textContent).toContain('Tiny Woods B4F');
        expect(card('Bea')!.querySelector('.detail app-region-icon')).toBeNull();
    });

    it("names each member's row by its heading, so a screen reader hears who it is", () => {
        const session = new FakeSession();
        session.peers.set([peer('Ash'), peer('Bea')]);
        const { root } = render(session);
        const rows = [...root.querySelectorAll<HTMLElement>('.members > li')];
        expect(rows).toHaveLength(3);
        const ids = rows.map(row => row.getAttribute('aria-labelledby'));
        expect(new Set(ids).size).toBe(3);
        rows.forEach((row, i) => {
            const heading = row.querySelector('h3')!;
            expect(heading.id).toBe(ids[i]);
            expect(root.querySelectorAll(`[id="${heading.id}"]`)).toHaveLength(1);
        });
        expect(rows[1].querySelector('h3')!.textContent).toContain('Ash');
    });

    it("shows each species' portrait as decoration, once per species, with a placeholder when it has none", async () => {
        const session = new FakeSession();
        // Pikachu (us) has art; Eevee's manifest is missing.
        session.peers.set([peer('Ash'), peer('Bea')]);
        const portraits = fakePortraits(['0133']);
        const { fixture, card } = render(session, new FakeFloorSync(), undefined, portraits);
        await flushCopyTasks();
        fixture.detectChanges();

        const mine = card('Team Me')!.querySelector('.portrait')!;
        expect(mine.getAttribute('aria-hidden')).toBe('true');
        const img = mine.querySelector('img')!;
        expect(img.getAttribute('src')).toBe('blob:portrait-0025');
        expect(img.getAttribute('alt')).toBe('');

        const ash = card('Ash')!.querySelector('.portrait')!;
        expect(ash.querySelector('img')).toBeNull();
        expect(ash.textContent).toContain('?');

        // Two Eevees and a Pikachu are two lookups, and the ping tick asks again for neither
        session.statusClock.set(1);
        fixture.detectChanges();
        await flushCopyTasks();
        expect(portraits.getManifest).toHaveBeenCalledTimes(2);
    });

    it('says "poor" in words, not just colour, from the warn-state link line', () => {
        const session = new FakeSession();
        session.peers.set([peer('Slow')]);
        session.links.set('Slow', { state: 'poor', rttMs: 420 });
        const { card } = render(session);
        const link = card('Slow')!.querySelector<HTMLElement>('.link')!;
        expect(link.dataset['state']).toBe('poor');
        expect(link.textContent).toContain('Poor connection · ping 420 ms round trip');
    });

    it('crowns the floor host alone, with the word "Host", and explains what a host is', () => {
        const session = new FakeSession();
        session.peers.set([peer('Ash'), peer('Bea')]);
        session.links.set('Ash', { state: 'connected', rttMs: 40 });
        session.links.set('Bea', { state: 'connected', rttMs: 50 });
        const floorSync = new FakeFloorSync();
        floorSync.hostId.set('Bea');
        const { fixture, root, card } = render(session, floorSync);

        const crowned = () =>
            [...root.querySelectorAll('.member')]
                .filter(li => li.querySelector('.host'))
                .map(li => li.querySelector('.name')?.textContent);
        expect(crowned()).toEqual(['Bea']);
        const host = card('Bea')!.querySelector('.host')!;
        expect(host.textContent).toContain('Host');
        expect(host.querySelector('.crown')?.getAttribute('aria-hidden')).toBe('true');
        // The label rides the member's heading, so it is spoken with the name.
        expect(card('Bea')!.querySelector('h3 .host')).not.toBeNull();
        expect(root.querySelector('.host-note')?.textContent).toContain(
            'the teammate whose game referees this floor',
        );

        floorSync.hostId.set('me');
        fixture.detectChanges();
        expect(crowned()).toEqual(['Team Me']);
    });

    it('crowns nobody in town, where there is no floor host', () => {
        const session = new FakeSession();
        session.peers.set([peer('Ash', { location: 'hub' })]);
        session.links.set('Ash', { state: 'connected', rttMs: 40 });
        const { root } = render(session);
        expect(root.querySelector('.host')).toBeNull();
        expect(root.querySelector('.host-note')).toBeNull();
        expect(root.textContent).not.toContain('👑');
    });

    it('labels a departed member as disconnected with last-known HP, on a dashed card', () => {
        const session = new FakeSession();
        session.departedPeers.set([{ presence: peer('Gone', { hp: 7 }), leftAt: NOW - 1_000 }]);
        const { card } = render(session);
        const gone = card('Gone')!;
        expect(gone.classList).toContain('gone');
        expect(gone.textContent).toContain('Disconnected');
        expect(gone.textContent).toContain('7 of 30 HP (last known)');
    });

    it('lists a member only a teammate reaches apart, through whom, and never as one of ours (3-player report 2026-12-04)', () => {
        const session = new FakeSession();
        session.peers.set([peer('Ash', { location: 'hub' })]);
        session.links.set('Ash', { state: 'connected', rttMs: 40 });
        session.meshGaps.set([
            { peerId: 'cid', name: 'Team Cy', species: 'Squirtle', via: ['Ash'], relays: 0 },
            // Already a row above (a teammate gone quiet): not repeated.
            { peerId: 'Ash', name: 'Ash', species: 'Eevee', via: ['x'], relays: 0 },
        ]);
        const { fixture, root, card } = render(session);
        const heading = root.querySelector<HTMLElement>('.gaps-heading')!;
        expect(heading.textContent).toContain('Not connected to this device');
        const list = root.querySelector<HTMLElement>('ul.gaps')!;
        expect(list.getAttribute('aria-labelledby')).toBe(heading.id);
        expect(list.querySelectorAll('li')).toHaveLength(1);
        const cy = card('Team Cy')!;
        expect(cy.classList).toContain('unlinked');
        expect(cy.textContent).toContain('In the party through Ash, but not linked to you yet. Trying again…');
        // The head count is who this device is connected to.
        expect(root.querySelector('.count')!.textContent).toContain('2');
        session.gaveUp.add('cid');
        session.statusClock.set(1);
        fixture.detectChanges();
        expect(card('Team Cy')!.textContent).toContain('this device cannot reach them');
    });

    it('re-renders on the session clock alone, so a silent peer turns stale', () => {
        const session = new FakeSession();
        session.peers.set([peer('Ash')]);
        session.links.set('Ash', { state: 'connected', rttMs: 30 });
        const { fixture, card } = render(session);
        expect(card('Ash')!.textContent).not.toContain('last known');
        vi.setSystemTime(NOW + 60_000);
        session.statusClock.set(1);
        fixture.detectChanges();
        expect(card('Ash')!.textContent).toContain('last known');
    });

    it('says "HP not shared" for a peer that never sent a max HP', () => {
        const session = new FakeSession();
        session.peers.set([peer('Old', { hp: 0, maxHp: 0 })]);
        session.links.set('Old', { state: 'unavailable', rttMs: null });
        const { card } = render(session);
        expect(card('Old')!.textContent).toContain('HP not shared');
        expect(card('Old')!.textContent).toContain('Ping unavailable');
        expect(card('Old')!.querySelector('.hp-bar')).toBeNull();
    });

    it('collects diagnostics and copies only after the player activates the report button', async () => {
        const session = new FakeSession();
        const writeText = vi.fn(async (_text: string) => undefined);
        const restoreClipboard = stubClipboard(writeText);
        try {
            const { fixture, root } = render(session);
            expect(session.connectionDiagnostics).not.toHaveBeenCalled();
            expect(writeText).not.toHaveBeenCalled();
            expect(root.querySelector('textarea')).toBeNull();

            root.querySelector<HTMLButtonElement>('.copy-report')!.click();
            await flushCopyTasks();
            fixture.detectChanges();

            expect(session.connectionDiagnostics).toHaveBeenCalledTimes(1);
            expect(writeText).toHaveBeenCalledTimes(1);
            const copied = writeText.mock.calls[0][0];
            expect(copied).toContain('Co-op connection report');
            expect(copied).not.toContain('QK7PW3');
            expect(copied).not.toContain('relay.example.test');
            expect(copied).not.toContain('SECRET');
            expect(root.querySelector('[role="status"].report-status')?.textContent).toContain(
                'Connection report copied.',
            );
            expect(root.querySelector('textarea')).toBeNull();
        } finally {
            restoreClipboard();
        }
    });

    it('puts the floor game state and the recent event log in the report, ids as aliases (owner playtest 2026-10-06)', async () => {
        const session = new FakeSession();
        const floorSync = new FakeFloorSync();
        floorSync.roundDiagnostics = () => ({
            floor: 2,
            hostId: 'RAW_HOST_ID',
            hosting: false,
            seq: 17,
            round: 9,
            engine: { state: 'running', lastProcessedRound: 8, activeRound: null, pendingRounds: [], roundGap: null },
            desync: 'World round gap: expected 9, received 10',
            lastDesync: 'World round gap: expected 9, received 10',
            lastUnstuck: null,
            resyncing: true,
            recovering: false,
            handover: false,
            turn: {
                open: false, engaged: true, spent: 0, allowance: 1, pendingSpends: 0,
                catchingUp: true, pendingEffects: 0, pendingWork: 0, waitingOn: ['RAW_HOST_ID'],
            },
        });
        const eventLog = new FakeEventLog();
        eventLog.entries = Array.from({ length: 40 }, (_, i) => ({
            t: i * 1000, room: 'party' as const, dir: 'recv' as const, kind: `event${i}`, peer: 'p1',
        }));
        const writeText = vi.fn(async (_text: string) => undefined);
        const restoreClipboard = stubClipboard(writeText);
        try {
            const { root } = render(session, floorSync, undefined, fakePortraits(), eventLog);
            root.querySelector<HTMLButtonElement>('.copy-report')!.click();
            await flushCopyTasks();

            const copied = writeText.mock.calls[0][0];
            expect(copied).toContain('Floor 2, round 9, event seq 17');
            expect(copied).toContain('Floor host: alias:RAW_HOST_ID');
            expect(copied).toContain('waiting on alias:RAW_HOST_ID');
            expect(copied).not.toMatch(/(?<!alias:)RAW_HOST_ID/);
            expect(copied).toContain('Desync: World round gap: expected 9, received 10');
            expect(copied).toContain('Resync in progress: yes');
            expect(copied).toContain('Recent multiplayer events (last 30)');
            expect(copied).not.toContain('event9 ');
            expect(copied).toContain('+10.0s party recv event10 p1');
            expect(copied).toContain('+39.0s party recv event39 p1');
        } finally {
            restoreClipboard();
        }
    });

    it('exposes labelled selectable report text and an alert when clipboard writing fails', async () => {
        const session = new FakeSession();
        session.peers.set([peer('live-peer', { name: 'Ash', species: 'Eevee' })]);
        session.connectionDiagnostics.mockResolvedValue({
            measuredAt: '2026-09-25T12:34:56.000Z',
            joinedBy: 'join',
            firstPeerAfterJoinMs: 430,
            relays: [],
            peers: [
                {
                    peerId: 'live-peer',
                    route: 'direct-lan',
                    localCandidate: 'host',
                    remoteCandidate: 'host',
                    protocol: 'udp',
                    relayProtocol: null,
                    iceRttMs: 18,
                    consentChecks: { sent: 3, answered: 3 },
                    pingRttMs: 35,
                    pingSpread: { samples: 3, medianMs: 34, jitterMs: 2 },
                    connectedAfterJoinMs: 430,
                },
            ],
        });
        const writeText = vi.fn(async (_text: string) => {
            throw new Error('permission denied');
        });
        const restoreClipboard = stubClipboard(writeText);
        try {
            const { fixture, root } = render(session);
            root.querySelector<HTMLButtonElement>('.copy-report')!.click();
            await flushCopyTasks();
            fixture.detectChanges();

            const field = root.querySelector<HTMLTextAreaElement>('#party-connection-report')!;
            expect(field.readOnly).toBe(true);
            expect(root.querySelector('label[for="party-connection-report"]')?.textContent).toContain(
                'Connection report text',
            );
            expect(root.querySelector('[role="alert"].report-status')?.textContent).toContain(
                'Clipboard access failed',
            );
            expect(field.value).toContain('Current teammate: Ash (Eevee)');
            expect(field.value).toContain('Loss proxy (ICE consent checks)');
            expect(root.querySelector('.select-report')).not.toBeNull();
        } finally {
            restoreClipboard();
        }
    });

    it('carries the link health numbers and the party report tag in the copied report (owner 2026-12-02)', async () => {
        const session = new FakeSession();
        const writeText = vi.fn(async (_text: string) => undefined);
        const restoreClipboard = stubClipboard(writeText);
        try {
            const { root } = render(session);
            root.querySelector<HTMLButtonElement>('.copy-report')!.click();
            await flushCopyTasks();
            const copied = writeText.mock.calls[0][0];
            expect(copied).toContain('Link health (numbers for the developers)');
            expect(copied).toContain('report tag: 3fa9c2e1');
            expect(copied).toContain('party P1: ping min 40 / median 405 / max 1210 ms over 118 · relayed tcp');
            expect(copied).toContain('messages/s, last 30s: presence 0.33↑ 0.67↓');
            expect(copied).toContain('send buffer: P1 now 0 B, max 70123 B');
            expect(copied).toContain('link drops: ice-disconnected 1');
            expect(copied).toContain('rejoin history: +12.3s rejoining, +15.0s rejoined');
            expect(copied).toContain('turn clock: round 41, waiting on 1, 7.0s waited');
            expect(copied).toContain('degraded: ping now, ping this session');
        } finally {
            restoreClipboard();
        }
    });

    describe('the degraded-link hint (owner 2026-12-02)', () => {
        it('says nothing while every link is fine', () => {
            const { root } = render(new FakeSession());
            expect(root.querySelector('.link-hint')).toBeNull();
        });

        it('names a firewall or VPN for a link relayed over TCP, with Send a report beside it', () => {
            const eventLog = new FakeEventLog();
            eventLog.hint = { kinds: ['ping'], relayedOverTcp: true };
            const { root } = render(new FakeSession(), undefined, undefined, undefined, eventLog);
            const hint = root.querySelector<HTMLElement>('.link-hint')!;
            expect(hint.querySelector('[role="status"]')?.textContent).toContain(
                'Relayed over TCP: a firewall or VPN is slowing this connection.',
            );
            const open = vi.spyOn(TestBed.inject(DialogService), 'openDialog').mockReturnValue({} as never);
            const button = hint.querySelector<HTMLButtonElement>('button.hint-report')!;
            expect(button.textContent).toContain('Experiencing issues? Send a report');
            button.click();
            expect(open).toHaveBeenCalledWith(ISSUE_REPORT_DIALOG);
        });

        it('otherwise says what is wrong, in plain words', () => {
            const words: [PartyLinkHint['kinds'][number], string][] = [
                ['ping', 'High ping to a teammate'],
                ['buffer', 'Messages are backing up'],
                ['rejoins', 'keeps dropping and rejoining'],
                ['hash', 'fell out of step with the host'],
            ];
            for (const [kind, text] of words) {
                const eventLog = new FakeEventLog();
                eventLog.hint = { kinds: [kind], relayedOverTcp: false };
                const { root } = render(new FakeSession(), undefined, undefined, undefined, eventLog);
                expect(root.querySelector('.link-hint')?.textContent).toContain(text);
            }
        });

        it('is not shown outside a party', () => {
            const session = new FakeSession();
            session.isActive.set(false);
            const eventLog = new FakeEventLog();
            eventLog.hint = { kinds: ['rejoins'], relayedOverTcp: false };
            const { root } = render(session, undefined, undefined, undefined, eventLog);
            expect(root.querySelector('.link-hint')).toBeNull();
        });
    });

    it('offers the anonymised issue report beside the connection report, in a party or not', () => {
        for (const active of [true, false]) {
            const session = new FakeSession();
            session.isActive.set(active);
            const { root } = render(session);
            const open = vi.spyOn(TestBed.inject(DialogService), 'openDialog').mockReturnValue({} as never);
            const button = root.querySelector<HTMLButtonElement>('.actions .issue-report')!;
            expect(button.textContent).toContain('Experiencing issues? Send a report');
            button.click();
            expect(open).toHaveBeenCalledWith(ISSUE_REPORT_DIALOG);
        }
    });

    it('has every key it (and the HUD chip) uses in en, es and ja', () => {
        const sourcePaths = [
            '../../src/app/features/multiplayer/ui/dialog/party-status-dialog/party-status-dialog.component.ts',
            '../../src/app/features/multiplayer/ui/dialog/party-status-dialog/party-connection-report.ts',
            '../../src/app/features/multiplayer/ui/dialog/party-status-dialog/party-diagnostics-view.ts',
            '../../src/app/features/multiplayer/ui/dialog/party-status-dialog/party-diagnostics-panel.component.ts',
            '../../src/app/features/multiplayer/ui/dialog/party-dialog/party-dialog.component.ts',
        ];
        const sources = sourcePaths.map(path => readFileSync(join(PACK_DIR, path), 'utf-8'));
        const keys = new Set([
            // Play Together's own chrome (story.party.dialog.*) is English-first
            // like every other dialog's lines; i18n-keys.spec holds it to en.json.
            ...sources
                .flatMap(source => [...source.matchAll(/'(story\.[a-z0-9.-]+)'/g)].map(m => m[1]))
                .filter(key => !key.startsWith('story.party.dialog.')),
            ...Object.values(CONNECTION_TEXT).map(entry => entry.key),
            ...Object.values(CONNECTION_CHIP_KEY),
            ...['connecting', 'open', 'closing', 'closed'].map(state => `story.party.status.report.relay-state.${state}`),
            ...['direct-lan', 'direct-nat', 'relayed', 'unknown'].map(route => `story.party.status.report.route.${route}`),
            ...['host', 'srflx', 'prflx', 'relay'].map(candidate => `story.party.status.report.candidate.${candidate}`),
            ...['udp', 'tcp'].map(protocol => `story.party.status.report.protocol.${protocol}`),
            ...['udp', 'tcp', 'tls'].map(protocol => `story.party.status.report.relay-protocol.${protocol}`),
        ]);
        expect(keys.size).toBeGreaterThan(20);
        for (const [lang, tree] of Object.entries(PACKS)) {
            for (const key of keys) {
                expect(typeof lookup(tree, key), `${lang}: ${key}`).toBe('string');
            }
        }
    });
});

const ROOM_ID = 'party-QK7PW3';
const T0 = Date.parse('2026-10-04T12:00:00.000Z');

function observed(patch: Partial<ObservedConnectionDiagnostics> = {}): ObservedConnectionDiagnostics {
    return {
        pc: 'pc1',
        pairing: false,
        measuredAt: T0 + 500,
        signalling: 'have-local-offer',
        gathering: 'complete',
        ice: 'new',
        connection: 'new',
        transitions: [],
        local: { host: 2, srflx: 1, prflx: 0, relay: 0 },
        remote: { host: 0, srflx: 0, prflx: 0, relay: 0 },
        remoteApplied: { host: 0, mdns: 0, srflx: 0, prflx: 0, relay: 0 },
        stats: 'not-requested',
        link: { ...UNKNOWN_LINK },
        ...patch,
    };
}

/** A join that failed to pair: one pooled offer, one attempt that never found its peer. */
function failedAttempt(): JoinAttemptDiagnostics {
    return {
        ordinal: 1,
        intent: 'join',
        startedAt: T0,
        endedAt: T0 + 30_000,
        measuredAt: T0 + 30_000,
        sockets: ['open', 'closed'],
        turn: 'timeout',
        connectedPeers: 0,
        failure: 'pairing',
        observerAvailable: true,
        connections: [
            observed({ pc: 'pc1' }),
            observed({ pc: 'pc2', pairing: true, ice: 'failed', connection: 'failed', stats: 'unavailable' }),
        ],
    };
}

function currentAttempt(): JoinAttemptDiagnostics {
    return {
        ordinal: 2,
        intent: 'create',
        startedAt: T0 + 60_000,
        endedAt: null,
        measuredAt: T0 + 61_000,
        sockets: null,
        turn: null,
        connectedPeers: 1,
        failure: null,
        observerAvailable: true,
        connections: [
            observed({
                pc: 'pc3',
                peer: 'P1',
                pairing: true,
                signalling: 'stable',
                ice: 'connected',
                connection: 'connected',
                stats: 'available',
                remote: { host: 1, srflx: 0, prflx: 0, relay: 0 },
                link: { ...UNKNOWN_LINK, route: 'direct-lan', localCandidate: 'host', remoteCandidate: 'host' },
            }),
        ],
    };
}

function snapshot(attempts: JoinAttemptDiagnostics[], patch: Partial<PartyConnectionDiagnostics> = {}): PartyConnectionDiagnostics {
    return {
        roomId: ROOM_ID,
        attempts,
        measuredAt: new Date(T0 + 62_000).toISOString(),
        joinedBy: null,
        firstPeerAfterJoinMs: null,
        relays: [{ url: 'wss://relay.example.test/?token=SECRET', state: 'open' }],
        peers: [],
        ...patch,
    };
}

describe('party status dialog — connection diagnostics', () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: T0 + 62_000 });
    });
    afterEach(() => vi.useRealTimers());

    async function openDiagnostics(session: FakeSession, data?: PartyStatusData) {
        const ui = render(session, new FakeFloorSync(), data);
        if (!data) ui.root.querySelector<HTMLButtonElement>('.actions .diagnostics-toggle')!.click();
        ui.fixture.detectChanges();
        await flushCopyTasks();
        ui.fixture.detectChanges();
        return ui;
    }

    it('is offered outside a party, after a failed join, and reads only when the player opens it', async () => {
        const session = new FakeSession();
        session.isActive.set(false);
        session.shareCode.set(null);
        session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt()]));
        const ui = render(session);
        const toggle = ui.root.querySelector<HTMLButtonElement>('.actions .diagnostics-toggle')!;
        expect(toggle.textContent).toContain('Connection diagnostics');
        expect(session.connectionDiagnostics).not.toHaveBeenCalled();

        toggle.click();
        ui.fixture.detectChanges();
        await flushCopyTasks();
        ui.fixture.detectChanges();

        expect(session.connectionDiagnostics).toHaveBeenCalledTimes(1);
        // The same button, so focus stays on it: now it goes back.
        expect(toggle.textContent).toContain('Back to party');
        const text = ui.root.textContent ?? '';
        expect(text).toContain('Historical snapshot');
        expect(text).toContain('No party member is connected right now.');
        expect(text).toContain('Attempt 1 · joined with a code · ended');
        expect(text).toContain('Started: 2026-10-04T12:00:00.000Z');
        expect(text).toContain('Ended: 2026-10-04T12:00:30.000Z');
        expect(text).toContain('Signaling sockets: open, closed');
        expect(text).toContain('TURN credentials: timed out');
        expect(text).toContain('Failure reported: a peer connection failed to pair');
        expect(text).toContain('Peer connections observed: 2');
        expect(ui.root.querySelector('.copy-report')).toBeNull();

        toggle.click();
        ui.fixture.detectChanges();
        expect(ui.root.textContent).toContain('You are not in a co-op party');
    });

    it('is called Reports & Connection in en, es and ja, and every control stays in the tab order (owner 2026-12-02)', async () => {
        // The Escape menu's row, the row that opens the screen, its title and
        // its accessible name: one name, chosen over "Bug Reports" because
        // the connection view stays here.
        const NAMES = { en: 'Reports & Connection', es: 'Informes y conexión', ja: 'ほうこくと つうしん' };
        const ARIA = { en: 'Reports and connection', es: 'Informes y conexión', ja: 'ほうこくと つうしん' };
        for (const lang of ['en', 'es', 'ja'] as const) {
            for (const key of ['story.hub_menu.online', 'story.party.status.open', 'story.party.status.title']) {
                expect(lookup(PACKS[lang], key), `${lang}: ${key}`).toBe(NAMES[lang]);
            }
            expect(lookup(PACKS[lang], 'story.party.status.aria'), `${lang}: aria`).toBe(ARIA[lang]);
        }

        /** Every control a keyboard needs: enabled, in the tab order, not hidden from it. */
        const unreachable = (root: HTMLElement) =>
            [...root.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href]')].filter(
                control =>
                    (control as HTMLButtonElement).disabled ||
                    control.tabIndex < 0 ||
                    control.closest('[inert], [hidden], [aria-hidden="true"]') !== null,
            );
        const footer = (root: HTMLElement) =>
            [...root.querySelectorAll<HTMLButtonElement>('.actions button')].map(button =>
                ['diagnostics-toggle', 'copy-report', 'issue-report'].find(name => button.classList.contains(name)),
            );

        for (const active of [true, false]) {
            const session = new FakeSession();
            session.isActive.set(active);
            session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt()]));
            const ui = render(session);
            expect(ui.root.querySelector('.frame-title')?.textContent?.trim()).toBe('Reports & Connection');
            expect(ui.root.textContent).not.toMatch(/Co-op Party|Co-op Status|Multiplayer/);
            expect(footer(ui.root)).toEqual(
                active ? ['diagnostics-toggle', 'copy-report', 'issue-report'] : ['diagnostics-toggle', 'issue-report'],
            );
            expect(unreachable(ui.root)).toEqual([]);

            // The diagnostics view: its own controls, and the way back.
            ui.root.querySelector<HTMLButtonElement>('.actions .diagnostics-toggle')!.click();
            ui.fixture.detectChanges();
            await flushCopyTasks();
            ui.fixture.detectChanges();
            expect(ui.root.querySelector('.frame-title')?.textContent?.trim()).toBe('Reports & Connection');
            expect(ui.root.querySelectorAll('app-party-diagnostics-panel button').length).toBeGreaterThan(0);
            expect(footer(ui.root)).toEqual(['diagnostics-toggle', 'issue-report']);
            expect(unreachable(ui.root)).toEqual([]);
        }
    });

    it('shows the exact room identifier locally, in a labelled read-only field', async () => {
        const session = new FakeSession();
        session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt()]));
        const { root } = await openDiagnostics(session);
        const field = root.querySelector<HTMLInputElement>('#party-diagnostics-room')!;
        expect(field.readOnly).toBe(true);
        expect(field.value).toBe(ROOM_ID);
        expect(root.querySelector('label[for="party-diagnostics-room"]')?.textContent).toContain(
            'contains your private party code',
        );
        expect(field.getAttribute('aria-describedby')).toBe('party-diagnostics-room-note');
        expect(root.querySelector('#party-diagnostics-room-note')?.textContent).toContain('left out of copied diagnostics');
    });

    it('says when no room has been opened and no attempt recorded', async () => {
        const session = new FakeSession();
        session.isActive.set(false);
        session.connectionDiagnostics.mockResolvedValue(snapshot([], { roomId: null }));
        const { root } = await openDiagnostics(session);
        expect(root.querySelector('#party-diagnostics-room')).toBeNull();
        expect(root.textContent).toContain('No party room has been opened since the game started.');
        expect(root.textContent).toContain('No party connection attempt has been recorded');
    });

    it('keeps member connections, anonymous attempts and pooled offers apart, newest attempt first', async () => {
        const session = new FakeSession();
        session.peers.set([peer('live-peer', { name: 'Ash', species: 'Eevee' })]);
        session.connectionDiagnostics.mockResolvedValue(
            snapshot([failedAttempt(), currentAttempt()], {
                peers: [
                    {
                        peerId: 'live-peer',
                        ...UNKNOWN_LINK,
                        route: 'direct-lan',
                        localCandidate: 'host',
                        remoteCandidate: 'host',
                        pingRttMs: 30,
                        pingSpread: { samples: 0, medianMs: null, jitterMs: null },
                        connectedAfterJoinMs: 300,
                    },
                ],
            }),
        );
        const { root } = await openDiagnostics(session);
        expect(root.querySelector('.snapshot')?.getAttribute('data-snapshot')).toBe('current');
        expect(root.querySelector('.members-now')?.textContent).toContain('Ash (Eevee)');

        const sections = [...root.querySelectorAll<HTMLElement>('.attempt')];
        expect(sections.map(section => section.dataset['state'])).toEqual(['current', 'ended']);
        const [current, ended] = sections;
        expect(current.querySelector('[data-role="member"]')?.textContent).toContain('Connection pc3 · teammate P1');
        expect(current.querySelector('[data-role="member"]')?.textContent).toContain(
            'Selected pair: host → host (direct LAN)',
        );
        expect(current.textContent).toContain('Ended: not yet');
        expect(current.textContent).toContain('Signaling sockets: unknown');
        expect(current.textContent).toContain('TURN credentials: unknown');
        expect(ended.querySelector('ul[data-role="attempt"]')?.textContent).toContain('Connection pc2');
        expect(ended.querySelector('ul[data-role="pooled"]')?.textContent).toContain('Connection pc1');
        expect(ended.querySelector('p[data-role="member"]')?.textContent).toContain('None observed.');
    });

    it('never reads unknown statistics as zero or as a success', async () => {
        const session = new FakeSession();
        session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt()]));
        const { root } = await openDiagnostics(session);
        const attempt = root.querySelector<HTMLElement>('ul[data-role="attempt"]')!.textContent ?? '';
        expect(attempt).toContain('Remote candidates: unknown (statistics unavailable)');
        expect(attempt).toContain('Selected pair: unknown (statistics unavailable)');
        expect(attempt).not.toMatch(/Remote candidates: (none|host 0)/);
        const pooled = root.querySelector<HTMLElement>('ul[data-role="pooled"]')!.textContent ?? '';
        expect(pooled).toContain('Selected pair: unknown (statistics not requested)');
        expect(pooled).toContain('Local candidates gathered: host 2, server-reflexive 1');
    });

    it('shows the remote candidates a peer sent and we applied, mDNS hosts apart, even when the statistics saw none', async () => {
        const session = new FakeSession();
        const attempt = failedAttempt();
        attempt.connections[1] = {
            ...attempt.connections[1],
            stats: 'available',
            remoteApplied: { host: 0, mdns: 2, srflx: 4, prflx: 0, relay: 0 },
        };
        session.connectionDiagnostics.mockResolvedValue(snapshot([attempt]));
        const { root } = await openDiagnostics(session);
        const text = root.querySelector<HTMLElement>('ul[data-role="attempt"]')!.textContent ?? '';
        expect(text).toContain('Remote candidates: none yet');
        expect(text).toContain('Remote candidates applied: mDNS host 2, server-reflexive 4');
        const pooled = root.querySelector<HTMLElement>('ul[data-role="pooled"]')!.textContent ?? '';
        expect(pooled).toContain('Remote candidates applied: none yet');
    });

    it('opens straight onto the diagnostics when asked to', async () => {
        const session = new FakeSession();
        session.isActive.set(false);
        session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt()]));
        const { root } = await openDiagnostics(session, { view: 'diagnostics' });
        expect(session.connectionDiagnostics).toHaveBeenCalledTimes(1);
        expect(root.querySelector('.diag-heading')?.textContent).toContain('Connection diagnostics');
    });

    it('refreshes only on request, and a failed refresh keeps the last snapshot and says so', async () => {
        const session = new FakeSession();
        session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt()]));
        const { fixture, root } = await openDiagnostics(session);
        expect(root.querySelector('.diag-status')).toBeNull();

        session.connectionDiagnostics.mockRejectedValueOnce(new Error('relay map unreadable'));
        root.querySelector<HTMLButtonElement>('.refresh-diagnostics')!.click();
        fixture.detectChanges();
        expect(root.querySelector<HTMLButtonElement>('.refresh-diagnostics')!.disabled).toBe(true);
        await flushCopyTasks();
        fixture.detectChanges();

        expect(session.connectionDiagnostics).toHaveBeenCalledTimes(2);
        const alert = root.querySelector('[role="alert"].diag-status');
        expect(alert?.textContent).toContain('Could not refresh the diagnostics');
        expect(alert?.textContent).toContain('2026-10-04T12:01:02.000Z');
        expect(root.textContent).toContain('Attempt 1 · joined with a code · ended');

        session.connectionDiagnostics.mockResolvedValueOnce(snapshot([failedAttempt(), currentAttempt()]));
        root.querySelector<HTMLButtonElement>('.refresh-diagnostics')!.click();
        fixture.detectChanges();
        await flushCopyTasks();
        fixture.detectChanges();
        expect(root.querySelector('[role="status"].diag-status')?.textContent).toContain('Diagnostics refreshed.');
        expect(root.textContent).toContain('Current snapshot');
    });

    it('a first read that fails says so, with nothing stale to show', async () => {
        const session = new FakeSession();
        session.connectionDiagnostics.mockRejectedValue(new Error('nope'));
        const { root } = await openDiagnostics(session);
        expect(root.querySelector('[role="alert"].diag-status')?.textContent).toContain(
            'Could not collect the connection diagnostics',
        );
        expect(root.querySelector<HTMLButtonElement>('.copy-diagnostics')!.disabled).toBe(true);
    });

    it('copies the exported attempts without the room identifier, and says so once', async () => {
        const session = new FakeSession();
        session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt(), currentAttempt()]));
        const writeText = vi.fn(async (_text: string) => undefined);
        const restoreClipboard = stubClipboard(writeText);
        try {
            const { fixture, root } = await openDiagnostics(session);
            const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();
            root.querySelector<HTMLButtonElement>('.copy-diagnostics')!.click();
            await flushCopyTasks();
            fixture.detectChanges();
            const copied = writeText.mock.calls[0][0];
            expect(JSON.parse(copied).attempts.map((a: { ordinal: number }) => a.ordinal)).toEqual([1, 2]);
            for (const secret of [ROOM_ID, 'QK7PW3', 'relay.example.test', 'SECRET', 'Ash']) {
                expect(copied).not.toContain(secret);
            }
            const line = root.querySelector('.copy-status')!;
            expect(line.textContent).toContain('Diagnostics copied');
            // Announced through LiveAnnouncer, so the line is not a live region of its own.
            expect(line.hasAttribute('role')).toBe(false);
            expect(line.hasAttribute('aria-live')).toBe(false);
            expect(announce).toHaveBeenCalledExactlyOnceWith(line.textContent!.trim(), 'polite');
            expect(root.querySelector('#party-diagnostics-text')).toBeNull();
        } finally {
            restoreClipboard();
        }
    });

    it('when the clipboard refuses, offers the same text in a labelled read-only box', async () => {
        const session = new FakeSession();
        session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt()]));
        const restoreClipboard = stubClipboard(async () => {
            throw new Error('permission denied');
        });
        try {
            const { fixture, root } = await openDiagnostics(session);
            root.querySelector<HTMLButtonElement>('.copy-diagnostics')!.click();
            await flushCopyTasks();
            fixture.detectChanges();
            const field = root.querySelector<HTMLTextAreaElement>('#party-diagnostics-text')!;
            expect(field.readOnly).toBe(true);
            expect(root.querySelector('label[for="party-diagnostics-text"]')?.textContent).toContain(
                'Diagnostics text (no room identifier)',
            );
            const line = root.querySelector('.copy-status')!;
            expect(line.textContent).toContain('Clipboard access failed');
            expect(line.hasAttribute('role')).toBe(false);
            expect(JSON.parse(field.value).attempts[0].failure).toBe('pairing');
            expect(field.value).not.toContain(ROOM_ID);
            expect(root.querySelector('.select-diagnostics')).not.toBeNull();
        } finally {
            restoreClipboard();
        }
    });

    it('has no live region on the snapshot itself, so a transport change never speaks', async () => {
        const session = new FakeSession();
        session.connectionDiagnostics.mockResolvedValue(snapshot([failedAttempt(), currentAttempt()]));
        const { root } = await openDiagnostics(session);
        const panel = root.querySelector('app-party-diagnostics-panel')!;
        const live = [...panel.querySelectorAll('[role="status"], [role="alert"], [aria-live]')];
        expect(live).toEqual([]);
    });
    it('names the dungeon or place a member is in, through locationLabelFor (doc 69 §8.1)', () => {
        const session = new FakeSession();
        session.peers.set([
            peer('Ash', { dungeonId: 'tiny-woods', floor: 3 }),
            peer('Bea', { dungeonId: 'the-pit', floor: 7 }),
            peer('Cy', { location: 'north', floor: 0, placeKey: 'the-sealed-coast' }),
            peer('Dot', { floor: 2 }),
        ]);
        const { card } = render(session);
        expect(card('Ash')!.textContent).toContain('Eevee · Lv 9 · Tiny Woods B3F');
        expect(card('Bea')!.textContent).toContain('Pit of 104 Trials B7F');
        expect(card('Cy')!.textContent).toContain('The Sealed Coast');
        // An older build sends no dungeon id: the line keeps its floor label.
        expect(card('Dot')!.textContent).toContain('Eevee · Lv 9 · B2F');
        // The words are in the heading's group, so a screen reader reads them with the name.
        expect(card('Ash')!.getAttribute('aria-labelledby')).toBeTruthy();
    });
});
