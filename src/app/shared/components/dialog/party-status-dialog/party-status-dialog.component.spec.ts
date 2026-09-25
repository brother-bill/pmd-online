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
    connectionFor(peerId: string): PeerConnectionView {
        return this.links.get(peerId) ?? { state: 'disconnected', rttMs: null };
    }
}

function render(session: FakeSession) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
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

    it('has every key it (and the HUD chip) uses in en, es and ja', () => {
        const source = readFileSync(
            join(PACK_DIR, '../../src/app/shared/components/dialog/party-status-dialog/party-status-dialog.component.ts'),
            'utf-8',
        );
        const keys = new Set([
            ...[...source.matchAll(/'(story\.[a-z0-9.-]+)'/g)].map(m => m[1]),
            ...Object.values(CONNECTION_TEXT).map(entry => entry.key),
            ...Object.values(CONNECTION_CHIP_KEY),
        ]);
        expect(keys.size).toBeGreaterThan(20);
        for (const [lang, tree] of Object.entries(PACKS)) {
            for (const key of keys) {
                expect(typeof lookup(tree, key), `${lang}: ${key}`).toBe('string');
            }
        }
    });
});
