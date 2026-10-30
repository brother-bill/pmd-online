import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import {
    PartySessionService,
    type PeerPresence,
} from '../../../../core/services/party/party-session.service';
import { FloorSyncService } from '../../../../core/services/party/floor-sync.service';
import { ChatService } from '../../../../core/services/chat/chat.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { BALANCE } from '../../../config/balance.config';
import type { PeerConnectionView } from '../../../lib/multiplayer/party-status';
import { PartySidebarComponent } from './party-sidebar.component';
import { enText } from '../../../../../testing/en-pack';

/**
 * The party rail holds still while a turn clock comes, ticks and goes (owner
 * report 2026-10-05: "the right side UI is getting clunky. Lots of shifting
 * UI, I think because of the timer"), and a screen reader hears that clock
 * twice, not once a second.
 *
 * jsdom does no layout, so "holds still" is asserted as structure: the
 * rail's children are the same elements in the same order with and without
 * a clock, and the clock's slot is only ever made invisible. The CSS that
 * gives the slot its fixed one-line height is pinned at the bottom.
 */

const PACK_DIR = ['public/i18n', 'apps/pmd-online/public/i18n']
    .map(path => join(process.cwd(), path))
    .find(existsSync)!;

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? '')),
};

const NOW = 7_000_000;
const SELF = 'me';
const BO = 'bo';
const T = BALANCE.coopTurnTimeoutMs;
const G = BALANCE.coopTurnClockGraceMs;

function peer(peerId: string, name: string): PeerPresence {
    return {
        peerId,
        name,
        species: 'Eevee',
        badge: '',
        rankTier: 0,
        location: 'dungeon',
        floor: 3,
        hp: 20,
        maxHp: 30,
        x: 0,
        y: 0,
        level: 9,
        st: '',
        lastSeen: NOW,
    };
}

class FakeSession {
    readonly selfId = SELF;
    readonly isActive = signal(true);
    readonly peers = signal<PeerPresence[]>([peer(BO, 'Bo')]);
    connectionFor(): PeerConnectionView {
        return { state: 'connected', rttMs: 48 };
    }
}

interface RoundPeer {
    peerId: string;
    spent: number;
    allowance: number;
    lastAction: string | null;
    inDanger: boolean;
    engaged: boolean;
    downed: boolean;
}

/** A two-player co-op floor, in a fight, round 0. */
class FakeFloorSync {
    readonly isSyncing = signal(true);
    readonly myTurn = signal(true);
    readonly round = signal(0);
    readonly hostId = signal<string | null>(BO);
    readonly match = signal(null);
    readonly turnClocks = signal<ReadonlyMap<string, number>>(new Map());
    readonly outboxPending = signal(false);
    readonly intentRecovering = signal(false);
    readonly roundPeers = signal<RoundPeer[]>([
        { peerId: SELF, spent: 0, allowance: 1, lastAction: null, inDanger: true, engaged: true, downed: false },
        { peerId: BO, spent: 0, allowance: 1, lastAction: null, inDanger: true, engaged: true, downed: false },
    ]);
    isSpectator = () => false;
    isEliminated = () => false;
    isTeammate = () => true;
    seats = () => [];
}

/** Just enough of a leader for the rail: the solo banner reads its tile. */
const LEADER = { isPlayer: true, position: { x: 4, y: 4 }, stats: { hp: 30 } };

/** Chat on, with `muted` muted: the mute toggle's two states. */
function chatStub(muted: readonly string[] = []) {
    return { chatEnabled: () => true, isMuted: (name: string) => muted.includes(name), toggleMute: vi.fn() };
}

function render(
    session = new FakeSession(),
    leader: object | null = null,
    chat: object = { chatEnabled: () => false, isMuted: () => false, toggleMute: vi.fn() },
) {
    const floorSync = new FakeFloorSync();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: FloorSyncService, useValue: floorSync },
            { provide: TranslationService, useValue: transStub },
            { provide: DialogService, useValue: {} },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: ChatService, useValue: chat },
            {
                provide: DungeonTurnStore,
                useValue: {
                    dungeonActive: signal(true),
                    playerEntity: signal(leader),
                    entities: signal([]),
                },
            },
        ],
    });
    const fixture: ComponentFixture<PartySidebarComponent> =
        TestBed.createComponent(PartySidebarComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const slot = () => root.querySelector<HTMLElement>('.wait-line')!;
    const live = () =>
        root.querySelector<HTMLElement>('.sr-only[role="status"]')!.textContent!.trim();
    /** The rail's own children, by class: what a reflow would reorder. */
    const shape = () =>
        [...root.querySelector('aside')!.children].map(el => `${el.tagName}.${el.classList[0]}`);
    /** Let `seconds` of wall clock pass, one heartbeat at a time. */
    const tick = (seconds = 1) => {
        for (let i = 0; i < seconds; i++) {
            vi.advanceTimersByTime(1000);
            fixture.detectChanges();
        }
    };
    return { fixture, session, floorSync, chat, root, slot, live, shape, tick };
}

describe('party sidebar turn clock (owner report 2026-10-05)', () => {
    beforeEach(() => vi.useFakeTimers({ now: NOW }));
    afterEach(() => vi.useRealTimers());

    it('reserves the clock slot while the floor syncs: present, empty and invisible', () => {
        const { slot, live } = render();
        expect(slot()).not.toBeNull();
        expect(slot().classList).toContain('idle');
        expect(slot().textContent!.trim()).toBe('');
        expect(slot().getAttribute('aria-hidden')).toBe('true');
        expect(live()).toBe('');
    });

    it('our clock fills the slot after the grace without adding, removing or moving anything', () => {
        const { fixture, floorSync, slot, shape, tick } = render();
        floorSync.turnClocks.set(new Map([[SELF, NOW + T]]));
        fixture.detectChanges();
        const before = shape();

        // Inside the grace: an ordinary turn shows nothing.
        tick(G / 1000 - 1);
        expect(slot().classList).toContain('idle');

        tick();
        expect(slot().classList).not.toContain('idle');
        expect(slot().querySelector('.wait-label')!.textContent!.trim()).toBe('⏳ Your move');
        expect(slot().querySelector('.wait-secs')!.textContent!.trim()).toBe(`${(T - G) / 1000}s`);
        expect(shape()).toEqual(before);

        tick(3);
        expect(slot().querySelector('.wait-secs')!.textContent!.trim()).toBe(
            `${(T - G) / 1000 - 3}s`,
        );
        expect(shape()).toEqual(before);

        // We act: the clock goes, the slot stays.
        floorSync.myTurn.set(false);
        floorSync.turnClocks.set(new Map());
        fixture.detectChanges();
        expect(slot().classList).toContain('idle');
        expect(shape()).toEqual(before);
    });

    it('a screen reader hears the countdown twice — at the start and the final warning', () => {
        const { fixture, floorSync, live, tick } = render();
        floorSync.turnClocks.set(new Map([[SELF, NOW + T]]));
        fixture.detectChanges();
        const heard: string[] = [];
        let last = live();
        for (let s = 0; s < T / 1000 + 2; s++) {
            tick();
            if (live() !== last) heard.push(live());
            last = live();
        }
        const warn = BALANCE.coopTurnClockWarnMs / 1000;
        expect(heard).toEqual([
            `⏳ Your move · ${(T - G) / 1000}s left`,
            `⏳ Your move · ${warn}s left`,
        ]);
    });

    it('waiting on a teammate also waits out the grace, then names them in the same slot', () => {
        const { fixture, floorSync, slot, live, shape, tick } = render();
        const before = shape();
        floorSync.myTurn.set(false);
        floorSync.roundPeers.update(peers =>
            peers.map(p => (p.peerId === SELF ? { ...p, spent: 1, lastAction: 'Wait' } : p)),
        );
        floorSync.turnClocks.set(new Map([[BO, NOW + T]]));
        fixture.detectChanges();
        expect(slot().classList).toContain('idle');
        expect(live()).toBe('');

        tick(G / 1000);
        expect(slot().querySelector('.wait-label')!.textContent!.trim()).toBe('⏳ Waiting for Bo');
        expect(live()).toBe(`⏳ Waiting for Bo · ${(T - G) / 1000}s`);
        expect(shape()).toEqual(before);
    });
});

describe('party sidebar sync chip (doc 39 §2.12)', () => {
    beforeEach(() => vi.useFakeTimers({ now: NOW }));
    afterEach(() => vi.useRealTimers());

    const HOLD = BALANCE.syncChipHoldMs;
    const chip = (root: HTMLElement) => root.querySelector<HTMLElement>('.sync-chip');
    /** Let `ms` pass, then let the zoneless effects and the view catch up. */
    const advance = (fixture: ComponentFixture<PartySidebarComponent>, ms: number) => {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
    };

    it('stays hidden while an intent is acknowledged inside the hold', () => {
        const { fixture, floorSync, root } = render();
        floorSync.outboxPending.set(true);
        fixture.detectChanges();
        advance(fixture, HOLD - 1);
        expect(chip(root)).toBeNull();

        floorSync.outboxPending.set(false);
        fixture.detectChanges();
        advance(fixture, HOLD);
        expect(chip(root)).toBeNull();
    });

    it('says Syncing once the outbox has stayed non-empty past the hold, in the turn banner', () => {
        const { fixture, floorSync, root } = render();
        floorSync.outboxPending.set(true);
        fixture.detectChanges();
        advance(fixture, HOLD);
        const shown = chip(root)!;
        expect(shown).not.toBeNull();
        expect(shown.closest('.turn-banner')).not.toBeNull();
        expect(shown.textContent!.replace(/\s+/g, ' ').trim()).toBe('↻ Syncing…');
        expect(shown.getAttribute('role')).toBe('status');
        expect(shown.getAttribute('aria-live')).toBe('polite');
        expect(shown.getAttribute('aria-label')).toBe('Sync with your party');
        expect(shown.querySelector('[aria-hidden="true"]')!.textContent).toBe('↻');
        // It reports; the turn gate is the service's and nothing here reads it.
        expect(floorSync.myTurn()).toBe(true);
    });

    it('restarts the hold after a drain rather than counting across it', () => {
        const { fixture, floorSync, root } = render();
        floorSync.outboxPending.set(true);
        fixture.detectChanges();
        advance(fixture, HOLD - 500);
        floorSync.outboxPending.set(false);
        fixture.detectChanges();
        floorSync.outboxPending.set(true);
        fixture.detectChanges();
        advance(fixture, 1000);
        expect(chip(root)).toBeNull();
        advance(fixture, HOLD);
        expect(chip(root)).not.toBeNull();
    });

    it('switches to Reconnecting at a give-up, then hides when delivery drains', () => {
        const { fixture, floorSync, root } = render();
        floorSync.outboxPending.set(true);
        fixture.detectChanges();
        advance(fixture, HOLD);
        floorSync.intentRecovering.set(true);
        fixture.detectChanges();
        expect(chip(root)!.classList).toContain('reconnecting');
        expect(chip(root)!.textContent!.replace(/\s+/g, ' ').trim()).toBe('⚠ Reconnecting…');

        // The snapshot ends the recovery; the payload is still owed.
        floorSync.intentRecovering.set(false);
        fixture.detectChanges();
        expect(chip(root)!.textContent).toContain('Syncing…');

        floorSync.outboxPending.set(false);
        fixture.detectChanges();
        expect(chip(root)).toBeNull();
    });

    it('never shows solo or in a party of one', () => {
        const alone = new FakeSession();
        alone.isActive.set(false);
        const partyOfOne = new FakeSession();
        partyOfOne.peers.set([]);
        for (const session of [alone, partyOfOne]) {
            const { fixture, floorSync, root } = render(session);
            floorSync.outboxPending.set(true);
            floorSync.intentRecovering.set(true);
            fixture.detectChanges();
            advance(fixture, HOLD);
            expect(root.querySelector('.turn-banner')).not.toBeNull();
            expect(chip(root)).toBeNull();
        }
    });
});

describe('party sidebar actions panel (owner playtest 2026-10-27)', () => {
    /*
     * The secondary button is white text on a translucent white wash, legible
     * only over a dark backdrop. Loose in the rail it sat straight on the map,
     * white on near-white over a bright floor; every rail button now sits on
     * the .rail-actions panel, which is the HUD panel.
     */
    const button = (root: HTMLElement, label: string) =>
        [...root.querySelectorAll<HTMLButtonElement>('button')].find(
            b => b.textContent!.trim() === label,
        );
    const STATUS = enText('story.status.open');
    const COOP = enText('story.party.status.open');

    it('solo: the Status button is on the panel, beside the live banner, never in it', () => {
        const alone = new FakeSession();
        alone.isActive.set(false);
        const { root } = render(alone, LEADER);
        const status = button(root, STATUS)!;
        expect(status).toBeDefined();
        expect(status.hasAttribute('libgamebtn')).toBe(true);
        expect(status.getAttribute('variant')).toBe('secondary');
        expect(status.closest('.rail-actions')).not.toBeNull();
        expect(status.closest('[role="status"]')).toBeNull();
    });

    it('solo with no leader yet: no Status button and no empty panel', () => {
        const alone = new FakeSession();
        alone.isActive.set(false);
        const { root } = render(alone, null);
        expect(button(root, STATUS)).toBeUndefined();
        expect(root.querySelector('.rail-actions')).toBeNull();
    });

    it('party: Status and Co-op Status share the one panel, outside the banner', () => {
        const { root } = render(new FakeSession(), LEADER);
        const panels = root.querySelectorAll('.rail-actions');
        expect(panels).toHaveLength(1);
        for (const label of [STATUS, COOP]) {
            const el = button(root, label)!;
            expect(el, label).toBeDefined();
            expect(el.closest('.rail-actions')).toBe(panels[0]);
            expect(el.closest('[role="status"]')).toBeNull();
        }
        expect(panels[0].querySelectorAll('button')).toHaveLength(2);
    });
});

describe('party sidebar layout CSS (owner report 2026-10-05)', () => {
    const SOURCE = readFileSync(
        join(
            PACK_DIR,
            '../../src/app/shared/components/overlays/dungeon-hud-overlay/party-sidebar.component.ts',
        ),
        'utf8',
    );
    const rule = (selector: string) => {
        const at = SOURCE.indexOf(`\n            ${selector} {`);
        expect(at, selector).toBeGreaterThan(-1);
        return SOURCE.slice(at, SOURCE.indexOf('}', at));
    };

    it('the clock slot is one fixed line, hidden rather than removed', () => {
        const slot = rule('.wait-line');
        expect(slot).toMatch(/\bheight: calc\(/);
        expect(slot).toContain('white-space: nowrap');
        expect(rule('.wait-line.idle')).toContain('visibility: hidden');
        expect(rule('.wait-line.idle')).not.toContain('display: none');
        expect(rule('.wait-secs')).toContain('font-variant-numeric: tabular-nums');
    });

    it('nothing that changes each round or each ping can wrap a line taller', () => {
        expect(rule('.banner-line')).toContain('white-space: nowrap');
        expect(rule('.turn-banner')).toMatch(/min-height: calc\(2 \*/);
        expect(rule('.peer-name')).toContain('white-space: nowrap');
        expect(rule('.ping-chip')).toContain('font-variant-numeric: tabular-nums');
        expect(rule('.ping-chip')).toMatch(/min-width: \d+ch/);
    });

    it('the sync chip rides the banner edge, out of the flow, in design-space units', () => {
        expect(rule('.turn-banner')).toContain('position: relative');
        const chip = rule('.sync-chip');
        expect(chip).toContain('position: absolute');
        expect(chip).toContain('white-space: nowrap');
        expect(chip).toMatch(/font-size: calc\(\d+px \* var\(--ui-font-scale, 1\)\)/);
        expect(chip).not.toMatch(/--ui-scale\b|\dv[hw]\b/);
        expect(chip).not.toContain('pointer-events: auto');
    });

    it('the actions panel is a panel of the HUD family and takes no clicks; its buttons do', () => {
        const panel = rule('.rail-actions');
        expect(panel).toContain('@include chrome.panel-frame;');
        expect(panel).not.toContain('pointer-events');
        expect(rule('.status-btn')).toContain('pointer-events: auto');
        expect(rule('.forfeit')).toContain('pointer-events: auto');
        expect(rule('.mute-btn')).toContain('pointer-events: auto');
    });

    it('every box in the rail is drawn from the chrome partial (#3114)', () => {
        expect(SOURCE).toContain("@use './dungeon-hud-chrome' as chrome;");
        for (const selector of ['.turn-banner', '.wait-line', '.peer', '.host-self', '.rail-actions']) {
            expect(rule(selector), selector).toContain('@include chrome.panel-frame;');
        }
        // The banner and the wait slot are sized by their CONTENT, so the
        // panel's border-box is put back after the mixin
        for (const selector of ['.turn-banner', '.wait-line']) {
            const body = rule(selector);
            expect(body.indexOf('box-sizing: content-box'), selector).toBeGreaterThan(
                body.indexOf('@include chrome.panel-frame;'),
            );
        }
    });

    it('speaks in the shell tokens: no colour literal, no old HUD panel, no .active toggle style', () => {
        const from = SOURCE.indexOf('styles: [');
        const styles = SOURCE.slice(from, SOURCE.indexOf('\n    ],\n})', from)).replace(/\/\*[\s\S]*?\*\//g, '');
        expect(styles).not.toMatch(/#[0-9a-f]{3,8}\b/i);
        expect(styles).not.toMatch(/rgba?\(/);
        expect(styles).not.toContain('--hud-panel-');
        expect(styles).not.toContain('.active');
        expect(rule('.turn-banner.roam')).toContain('var(--pmd-ok)');
        expect(rule('.round-chip.done')).toContain('var(--pmd-ok)');
        expect(rule('.danger-chip')).toContain('var(--pmd-warn)');
        expect(rule('.down-chip')).toContain('var(--dhud-hp-low)');
    });

    it('keeps the sparring cues: a dashed edge on an opponent card', () => {
        expect(rule('.peer.opponent')).toContain('border-style: dashed');
    });
});

describe('party sidebar teammate card (#3114)', () => {
    const card = (root: HTMLElement) => root.querySelector<HTMLElement>('.peer')!;

    it('the mute control is a ghost libGameBtn toggle with aria-pressed, on the card', () => {
        const { fixture, root, chat } = render(new FakeSession(), null, chatStub());
        const mute = card(root).querySelector<HTMLButtonElement>('button.mute-btn')!;
        expect(mute).not.toBeNull();
        expect(mute.hasAttribute('libgamebtn')).toBe(true);
        expect(mute.classList).toContain('lib-game-btn');
        expect(mute.getAttribute('variant')).toBe('ghost');
        expect(mute.getAttribute('type')).toBe('button');
        expect(mute.getAttribute('aria-pressed')).toBe('false');
        expect(mute.getAttribute('aria-label')).toBe('Mute Bo in chat');
        expect(mute.classList).not.toContain('active');

        mute.click();
        expect((chat as ReturnType<typeof chatStub>).toggleMute).toHaveBeenCalledWith('Bo');
        fixture.destroy();

        const muted = render(new FakeSession(), null, chatStub(['Bo']));
        const pressed = card(muted.root).querySelector<HTMLButtonElement>('button.mute-btn')!;
        expect(pressed.getAttribute('aria-pressed')).toBe('true');
        expect(pressed.classList).not.toContain('active');
    });

    it('HP is the leader panel\'s meter: the number beside the bar, one spoken label', () => {
        const { root } = render();
        const meter = card(root).querySelector<HTMLElement>('app-dungeon-hud-meter')!;
        expect(meter).not.toBeNull();
        expect(meter.getAttribute('role')).toBe('img');
        expect(meter.getAttribute('aria-label')).toBe('20 of 30 HP');
        expect(meter.querySelector('.value')!.textContent!.trim()).toBe('20/30');
        expect(meter.querySelector('.fill')!.contains(meter.querySelector('.value'))).toBe(false);
        expect(card(root).querySelector('.hp-bar, .hp-fill')).toBeNull();
    });

    it('a low teammate reads low by the fill\'s shape as well as its colour', () => {
        const session = new FakeSession();
        session.peers.set([{ ...peer(BO, 'Bo'), hp: 6, maxHp: 30 }]);
        const { root } = render(session);
        const meter = card(root).querySelector<HTMLElement>('app-dungeon-hud-meter')!;
        expect(meter.getAttribute('data-tone')).toBe('low');
        expect(meter.querySelector('.fill')!.classList).toContain('tone-low');
    });
});
