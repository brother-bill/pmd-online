import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import {
    PartySessionService,
    type PeerPresence,
} from '../../../../core/services/party/party-session.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { FloorSyncService } from '../../../../core/services/party/floor-sync.service';
import { IssueReportDialogComponent } from '../issue-report-dialog/issue-report-dialog.component';
import type { PartyConnectionDiagnostics } from '../../../lib/multiplayer/connection-diagnostics';
import type { DepartedPeer, PeerConnectionView } from '../../../lib/multiplayer/party-status';
import {
    CONNECTION_CHIP_KEY,
    CONNECTION_TEXT,
    PartyStatusDialogComponent,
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

/** Only the floor host signal: null off a floor, as in town. */
class FakeFloorSync {
    readonly hostId = signal<string | null>(null);
}

function stubClipboard(writeText: (text: string) => Promise<void>): () => void {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    return () => {
        if (previous) Object.defineProperty(navigator, 'clipboard', previous);
        else Reflect.deleteProperty(navigator, 'clipboard');
    };
}

async function flushCopyTasks(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
}

function render(session: FakeSession, floorSync = new FakeFloorSync()) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: FloorSyncService, useValue: floorSync },
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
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

    it('offers the anonymised issue report beside the connection report, in a party or not', () => {
        for (const active of [true, false]) {
            const session = new FakeSession();
            session.isActive.set(active);
            const { root } = render(session);
            const open = vi.spyOn(TestBed.inject(DialogService), 'open').mockReturnValue({} as never);
            const button = root.querySelector<HTMLButtonElement>('.actions .issue-report')!;
            expect(button.textContent).toContain('Experiencing issues? Send a report');
            button.click();
            expect(open).toHaveBeenCalledWith(IssueReportDialogComponent);
        }
    });

    it('has every key it (and the HUD chip) uses in en, es and ja', () => {
        const sourcePaths = [
            '../../src/app/shared/components/dialog/party-status-dialog/party-status-dialog.component.ts',
            '../../src/app/shared/components/dialog/party-status-dialog/party-connection-report.ts',
        ];
        const sources = sourcePaths.map(path => readFileSync(join(PACK_DIR, path), 'utf-8'));
        const keys = new Set([
            ...sources.flatMap(source => [...source.matchAll(/'(story\.[a-z0-9.-]+)'/g)].map(m => m[1])),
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
