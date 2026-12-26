import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import {
    PartySessionService,
    type PeerPresence,
} from '../../../multiplayer/services/party-session.service';
import { FloorSyncService } from '../../../multiplayer/services/floor-sync.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonTurnStore } from '../../lib/turn-system';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PeerConnectionView } from '../../../multiplayer/lib/party-status';
import { By } from '@angular/platform-browser';
import { PartySidebarComponent } from './party-sidebar.component';
import { PARTY_FITS } from './party-fit';
import { DungeonHudPortraitComponent } from './leader-panel/hud-portrait.component';
import { HUD_ICON_PATHS } from '../../../../shared/components/hud-icon/hud-icon.component';
import { WEATHER_ICONS } from './leader-panel/weather-name';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { enText } from '../../../../../testing/en-pack';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { tooltipText } from '../../../../../testing/tooltip-text';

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
    readonly localPresence = signal({ dungeonId: 'tiny-woods' });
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
    allies: object[] = [],
    part: 'rail' | 'team' = 'rail',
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
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            {
                provide: DungeonTurnStore,
                useValue: {
                    dungeonActive: signal(true),
                    cutsceneActive: signal(false),
                    playerEntity: signal(leader),
                    entities: signal([]),
                    allyEntities: signal(allies),
                    floorNumber: signal(3),
                    currentWeather: signal<string | null>(null),
                },
            },
        ],
    });
    const fixture: ComponentFixture<PartySidebarComponent> =
        TestBed.createComponent(PartySidebarComponent);
    fixture.componentRef.setInput('part', part);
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
        expect(shown.textContent!.replace(/\s+/g, ' ').trim()).toBe('Syncing…');
        expect(shown.getAttribute('role')).toBe('status');
        expect(shown.getAttribute('aria-live')).toBe('polite');
        expect(shown.getAttribute('aria-label')).toBe('Sync with your party');
        // A drawn icon, not an emoji (owner 2026-11-03), and decorative.
        expect(shown.querySelector('app-hud-icon')!.getAttribute('aria-hidden')).toBe('true');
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
        expect(chip(root)!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Reconnecting…');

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
    const COOP = enText('dungeon.hud.menu.coop');

    it('solo: the Status button is on the one status panel, beside the live banner, never in it', () => {
        const alone = new FakeSession();
        alone.isActive.set(false);
        const { root } = render(alone, LEADER);
        const status = button(root, STATUS)!;
        expect(status).toBeDefined();
        expect(status.hasAttribute('libgamebtn')).toBe(true);
        expect(status.getAttribute('variant')).toBe('secondary');
        expect(status.closest('.status-panel')).not.toBeNull();
        expect(status.closest('[role="status"]')).toBeNull();
    });

    it('solo with no leader yet: no Status button', () => {
        const alone = new FakeSession();
        alone.isActive.set(false);
        const { root } = render(alone, null);
        expect(button(root, STATUS)).toBeUndefined();
    });

    it('solo: the state, the weather and the conditions are ONE panel, with no emoji (owner 2026-11-03)', () => {
        const alone = new FakeSession();
        alone.isActive.set(false);
        const { root } = render(alone, { ...LEADER, statuses: [{ type: 'poison', turnsLeft: -1 }] });
        const panels = root.querySelectorAll('.status-panel');
        expect(panels).toHaveLength(1);
        expect(panels[0].querySelector('.turn-banner')!.textContent).toContain(enText('dungeon.hud.state.exploring'));
        expect(panels[0].querySelector('.conditions .chip')!.textContent).toMatch(/poison/i);
        expect(panels[0].textContent).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2694}\u{2600}-\u{26FF}]/u);
    });

    it('a party off this floor (no floor sync) still says what is going on here, on one line', () => {
        // Integration pass 2026-11-06: with the teammates in town or on
        // another floor the panel had no state line at all.
        const session = new FakeSession();
        const view = render(session, LEADER);
        view.floorSync.isSyncing.set(false);
        view.fixture.detectChanges();
        const banner = view.root.querySelector<HTMLElement>('.mp .turn-banner')!;
        expect(banner).not.toBeNull();
        expect(banner.classList).toContain('local');
        expect(banner.getAttribute('role')).toBe('status');
        expect(banner.textContent).toContain(enText('dungeon.hud.state.exploring'));
        // No round, so no clock slot either
        expect(view.root.querySelector('.wait-line')).toBeNull();
        expect(button(view.root, STATUS)!.closest('.rail-actions')).not.toBeNull();
    });

    it('party: Status and Co-op share the one panel, outside the banner', () => {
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
            '../../src/app/features/dungeon/ui/hud/party-sidebar.component.ts',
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
        expect(rule('.mp .turn-banner')).toMatch(/min-height: calc\(2 \*/);
        expect(rule('.peer-name')).toContain('white-space: nowrap');
        expect(rule('.ping-chip')).toContain('font-variant-numeric: tabular-nums');
        expect(rule('.ping-chip')).toMatch(/min-width: \d+ch/);
    });

    it('the sync chip rides the panel edge, out of the flow, in design-space units', () => {
        expect(rule('.status-panel')).toContain('position: relative');
        const chip = rule('.sync-chip');
        expect(chip).toContain('position: absolute');
        expect(chip).toContain('white-space: nowrap');
        expect(chip).toMatch(/font-size: calc\(\d+px \* var\(--ui-font-scale, 1\)\)/);
        expect(chip).not.toMatch(/--ui-scale\b|\dv[hw]\b/);
        expect(chip).not.toContain('pointer-events: auto');
    });

    it('the actions sit on the status panel and take no clicks; their buttons do', () => {
        expect(rule('.rail-actions')).not.toContain('pointer-events');
        expect(rule('.status-btn')).toContain('pointer-events: auto');
        expect(rule('.forfeit')).toContain('pointer-events: auto');
        expect(rule('.mute-btn')).toContain('pointer-events: auto');
    });

    it('draws no panel of its own: the HUD overlay’s party panel frames the rail and the team (2026-11-04)', () => {
        expect(SOURCE).toContain("@use './dungeon-hud-chrome' as chrome;");
        // Inside the one panel the pieces are unframed rows, not panels of their own.
        for (const selector of ['.status-panel', '.cards', '.turn-banner', '.wait-line', '.host-self', '.rail-actions']) {
            expect(rule(selector), selector).not.toContain('@include chrome.panel-frame;');
        }
        // The banner and the wait slot are sized by their CONTENT.
        for (const selector of ['.turn-banner', '.wait-line']) {
            expect(rule(selector), selector).toContain('box-sizing: content-box');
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
        // Text on the gradient: the log's danger pink, which holds 4.5:1 on
        // its light end where the hp red does not.
        expect(rule('.down-chip')).toContain('var(--dhud-log-danger)');
    });

    it('keeps the sparring cues: a dashed edge on an opponent card', () => {
        expect(rule('.peer.opponent')).toContain('border-style: dashed');
    });
});

describe('party sidebar teammate card (#3114)', () => {
    const card = (root: HTMLElement) => root.querySelector<HTMLElement>('.peer')!;

    it('the mute control is a ghost libGameBtn toggle with aria-pressed, on the card', () => {
        const { fixture, root, chat } = render(new FakeSession(), null, chatStub(), [], 'team');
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

        const muted = render(new FakeSession(), null, chatStub(['Bo']), [], 'team');
        const pressed = card(muted.root).querySelector<HTMLButtonElement>('button.mute-btn')!;
        expect(pressed.getAttribute('aria-pressed')).toBe('true');
        expect(pressed.classList).not.toContain('active');
    });

    it('the guild seal is a shape on the name row, its word for a screen reader (no row of its own)', () => {
        const session = new FakeSession();
        session.peers.set([{ ...peer(BO, 'Bo'), vf: 1 }, peer('cy', 'Cy')]);
        const { root } = render(session, null, undefined, [], 'team');
        const [bo, cy] = [...root.querySelectorAll<HTMLElement>('.peer')];
        const seal = bo.querySelector<HTMLElement>('.peer-name app-registered-seal')!;
        expect(seal).not.toBeNull();
        expect(seal.querySelector('.label')).toBeNull();
        expect(tooltipText(seal)).toBe(enText('story.register.seal.registered'));
        expect(bo.querySelector('.peer-name .sr-only')!.textContent).toContain(enText('story.register.seal.registered'));
        expect(cy.querySelector('.peer-name .sr-only')!.textContent).toContain(enText('story.register.seal.unregistered'));
        expect(bo.querySelector('.peer-detail app-registered-seal')).toBeNull();
    });

    it('HP is the leader panel\'s meter: the number beside the bar, one spoken label', () => {
        const { root } = render(new FakeSession(), null, undefined, [], 'team');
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
        const { root } = render(session, null, undefined, [], 'team');
        const meter = card(root).querySelector<HTMLElement>('app-dungeon-hud-meter')!;
        expect(meter.getAttribute('data-tone')).toBe('low');
        expect(meter.querySelector('.fill')!.classList).toContain('tone-low');
    });
});

/**
 * The team cards (doc 69 §3 [A], ticket H5): one card per teammate, AI
 * allies first, then the peers in a party, each a group named by its own
 * name; folded (P, or the party panel's tab) to a strip of faces whose bars still
 * speak their reading.
 */
describe('the team cards (doc 69 §3 [A])', () => {
    afterEach(() => {
        // test:dir shares one realm: a fold left in storage would leak.
        localStorage.removeItem('pmd:ui-settings');
    });

    const ALLY = {
        id: 'ally-1',
        speciesName: 'Bulbasaur',
        statuses: [{ type: 'poison', turnsLeft: -1 }],
        stats: { hp: 13, maxHp: 22, level: 7 },
    };
    const DOWN = { id: 'ally-2', speciesName: 'Pidgey', statuses: [], stats: { hp: 0, maxHp: 18, level: 6 } };

    function solo(allies: object[]) {
        const session = new FakeSession();
        session.isActive.set(false);
        session.peers.set([]);
        return render(session, LEADER, undefined, allies, 'team');
    }

    it('draws no team at all with nobody to draw', () => {
        expect(solo([]).root.querySelector('.team')).toBeNull();
    });

    it('puts the AI allies first, then the peers, each a group named by its name', () => {
        const { root } = render(new FakeSession(), LEADER, undefined, [ALLY], 'team');
        const team = root.querySelector('.team')!;
        expect(team.tagName).toBe('SECTION');
        expect(team.getAttribute('aria-label')).toBe(enText('dungeon.hud.team.aria'));
        const cards = [...team.querySelectorAll<HTMLElement>('.card')];
        expect(cards.map(card => (card.classList.contains('ally') ? 'ally' : 'peer'))).toEqual(['ally', 'peer']);
        for (const card of cards) {
            expect(card.getAttribute('role')).toBe('group');
            const name = root.querySelector(`#${card.getAttribute('aria-labelledby')}`);
            expect(name, card.className).not.toBeNull();
            expect(card.querySelector('app-dungeon-hud-portrait')).not.toBeNull();
        }
        expect(root.querySelector(`#${cards[0].getAttribute('aria-labelledby')}`)?.textContent).toContain('Bulbasaur');
        expect(root.querySelector(`#${cards[1].getAttribute('aria-labelledby')}`)?.textContent).toContain('Bo');
    });

    it('says an ally’s HP and conditions in words, and a fainted one is Down', () => {
        const { root } = solo([ALLY, DOWN]);
        const [bulba, pidgey] = [...root.querySelectorAll<HTMLElement>('.ally.card')];
        expect(bulba.querySelector('[aria-label*="13"]')).not.toBeNull();
        const chips = (card: HTMLElement) => [...card.querySelectorAll('.chip')].map(c => c.textContent?.trim());
        expect(chips(bulba)).toHaveLength(1);
        expect(chips(bulba)[0]).toMatch(/poison/i);
        expect(chips(pidgey)).toEqual([enText('dungeon.hud.team.down')]);
        expect(pidgey.querySelector('.chip.down')).not.toBeNull();
    });

    it('names where a peer is only when it is not our floor', () => {
        const session = new FakeSession();
        const here = render(session, LEADER, undefined, [], 'team');
        const where = (root: HTMLElement) => root.querySelector('.peer.card .peer-where')!.textContent!.replace(/\s+/g, ' ').trim();
        expect(where(here.root)).toBe('Eevee');

        const away = new FakeSession();
        away.peers.set([{ ...peer(BO, 'Bo'), floor: 5 }]);
        const there = render(away, LEADER, undefined, [], 'team');
        expect(where(there.root)).toMatch(/^Eevee · \S/);
    });

    it('collapsed (the party panel’s tab), folds each teammate to a face over a bar, still spoken', () => {
        const { root, fixture } = solo([ALLY, DOWN]);
        expect(root.querySelector('.team button.fold')).toBeNull();
        expect(root.querySelectorAll('.card')).toHaveLength(2);

        TestBed.inject(UiSettingsService).toggleDungeonHudFold('partyCards', false);
        fixture.detectChanges();
        expect(root.querySelectorAll('.card')).toHaveLength(0);
        const minis = [...root.querySelectorAll<HTMLElement>('.mini')];
        expect(minis).toHaveLength(2);
        const bars = minis.map(mini => mini.querySelector('.mini-track')!);
        expect(bars.every(bar => bar.getAttribute('role') === 'img')).toBe(true);
        expect(bars.map(bar => bar.getAttribute('aria-label'))).toEqual([
            enText('dungeon.hud.team.card_aria').replace('{{name}}', 'Bulbasaur').replace('{{hp}}', '13').replace('{{max}}', '22'),
            enText('dungeon.hud.team.down_aria').replace('{{name}}', 'Pidgey'),
        ]);
        expect(bars[0].querySelector('.mini-fill')?.getAttribute('data-tone')).toBe('ok');

        TestBed.inject(UiSettingsService).toggleDungeonHudFold('partyCards', false);
        fixture.detectChanges();
        expect(root.querySelectorAll('.card')).toHaveLength(2);
    });

    /**
     * Owner playtest 2026-12-10: Relic Song switched Meloetta's body and its
     * face stayed. Each face is handed the forme the body is in, and the
     * portrait resolves it (`currentFormeSpecies`,
     * dungeon-status-panel.component.spec draws it): an ally's
     * `formeSpecies`, a teammate's presence `fm` while they are on a floor.
     */
    describe('faces in the forme each body is in', () => {
        const MELOETTA = { id: 'ally-m', speciesName: 'Meloetta', formeSpecies: 'Meloetta-Pirouette', statuses: [], stats: { hp: 20, maxHp: 30, level: 30 } };

        function faces(fixture: ComponentFixture<PartySidebarComponent>) {
            return fixture.debugElement
                .queryAll(By.directive(DungeonHudPortraitComponent))
                .map(el => el.componentInstance as DungeonHudPortraitComponent)
                .map(face => ({ species: face.species(), forme: face.forme() }));
        }

        it('an ally’s card, and its folded face, carry its forme', () => {
            const { fixture } = solo([MELOETTA, ALLY]);
            expect(faces(fixture)).toEqual([
                { species: 'Meloetta', forme: 'Meloetta-Pirouette' },
                { species: 'Bulbasaur', forme: undefined },
            ]);
            TestBed.inject(UiSettingsService).toggleDungeonHudFold('partyCards', false);
            fixture.detectChanges();
            expect(faces(fixture)[0]).toEqual({ species: 'Meloetta', forme: 'Meloetta-Pirouette' });
            TestBed.inject(UiSettingsService).toggleDungeonHudFold('partyCards', false);
        });

        it('an ally’s carries its looks, and a teammate’s their presence row, which asks for no new face on a tick', () => {
            const looksOf = (fixture: ComponentFixture<PartySidebarComponent>) =>
                fixture.debugElement
                    .queryAll(By.directive(DungeonHudPortraitComponent))
                    .map(el => (el.componentInstance as DungeonHudPortraitComponent).looks());
            const looks = { arrivedAs: { name: 'Unown-B' } };
            expect(looksOf(solo([{ ...ALLY, id: 'ally-u', speciesName: 'Unown', looks }]).fixture)).toEqual([looks]);

            const session = new FakeSession();
            const row = { ...peer(BO, 'Bo'), species: 'Bulbasaur', lk: 1 };
            session.peers.set([row]);
            const { fixture } = render(session, LEADER, undefined, [], 'team');
            expect(looksOf(fixture)[0]).toMatchObject({ lk: 1 });
            const getManifest = vi.spyOn(TestBed.inject(PortraitLoaderService), 'getManifest');
            session.peers.set([{ ...row, hp: 3 }]);
            fixture.detectChanges();
            expect(looksOf(fixture)[0]).toMatchObject({ lk: 1 });
            expect(getManifest).not.toHaveBeenCalled();
        });

        it('a teammate’s carries their presence fm on a floor, and none once they are back in town', () => {
            const session = new FakeSession();
            session.peers.set([{ ...peer(BO, 'Bo'), species: 'Meloetta', fm: 'Meloetta-Pirouette' }]);
            const onFloor = render(session, LEADER, undefined, [], 'team');
            expect(faces(onFloor.fixture)).toEqual([{ species: 'Meloetta', forme: 'Meloetta-Pirouette' }]);

            // Presence keeps the last fm after a run; in town it is no forme.
            session.peers.set([{ ...peer(BO, 'Bo'), species: 'Meloetta', fm: 'Meloetta-Pirouette', location: 'hub' }]);
            onFloor.fixture.detectChanges();
            expect(faces(onFloor.fixture)).toEqual([{ species: 'Meloetta', forme: undefined }]);
        });
    });
});

/**
 * The leader's conditions, on the one top-left panel since the owner's
 * 2026-11-03 playtest (they were the bottom bar's leader block's chips):
 * each status its word plus an alt="" icon from the badge strip, and the
 * weather chip, in a list named for what it holds.
 */
describe('the status panel’s conditions (doc 30 §3.1, moved 2026-11-03)', () => {
    function soloWith(statuses: object[], weather: string | null = null) {
        const alone = new FakeSession();
        alone.isActive.set(false);
        const view = render(alone, { ...LEADER, statuses });
        const store = TestBed.inject(DungeonTurnStore) as unknown as { currentWeather: { set(v: string | null): void } };
        store.currentWeather.set(weather);
        view.fixture.detectChanges();
        return view;
    }
    const chips = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.conditions .status-chip')];

    it('draws no list for a leader with nothing wrong on a clear floor', () => {
        expect(soloWith([]).root.querySelector('.conditions')).toBeNull();
    });

    it('gives every status its word and an alt="" icon from the badge strip', () => {
        const { root } = soloWith([
            { type: 'poison', turnsLeft: -1 },
            { type: 'sleep', turnsLeft: 4 },
        ]);
        expect(chips(root).map(chip => chip.textContent!.trim())).toEqual(['Poison', 'Sleep']);
        const img = chips(root)[1].querySelector('img')!;
        expect(img.getAttribute('src')).toMatch(/icon\/Sleep\.None\.png$/);
        expect(img.getAttribute('alt')).toBe('');
    });

    it('draws each sky its own glyph beside the word: the sun only for sunny', () => {
        for (const [sky, icon] of [
            ['sunny', 'weather'],
            ['hail', 'weather-hail'],
            ['sandstorm', 'weather-sand'],
            ['rain', 'weather-rain'],
        ] as const) {
            const { root, fixture } = soloWith([], sky);
            const path = root.querySelector('.weather-chip app-hud-icon path')!.getAttribute('d');
            expect(path, sky).toBe(HUD_ICON_PATHS[icon]);
            fixture.destroy();
        }
        const sunny = Object.entries(WEATHER_ICONS).filter(([, icon]) => icon === 'weather');
        expect(sunny.map(([sky]) => sky)).toEqual(['sunny']);
    });

    it('puts the weather first, in words, on a list named for what it holds', () => {
        const { root } = soloWith([], 'sandstorm');
        const list = root.querySelector('.conditions')!;
        expect(list.getAttribute('aria-label')).toBe(enText('dungeon.hud.conditions'));
        expect(list.querySelector('.weather-chip')!.textContent!.trim()).toBe(enText('dungeon.hud.weather.sandstorm'));
    });
});

/**
 * Each of our own partners wears the leader's EXP ring, open or folded
 * (owner 2026-12-24). Its value is the leader's approved line, for a screen
 * reader only: the number is printed on the leader's row alone. Lv 5 is 125
 * to 216 on the level³ curve, so 170 is 45 of 91 in and 46 to go.
 */
describe('a partner’s EXP ring (owner 2026-12-24)', () => {
    afterEach(() => localStorage.removeItem('pmd:ui-settings'));

    const partner = (id: string, stats: object) => ({
        id, speciesName: 'Bulbasaur', isRosterMember: true, statuses: [], stats: { hp: 13, maxHp: 22, level: 5, ...stats },
    });
    const rings = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('app-dungeon-hud-exp-ring')];
    const filled = (ring: HTMLElement) => 100 - Number(ring.querySelector<SVGElement>('.fill')!.style.strokeDashoffset);

    function team(allies: object[], peers: PeerPresence[] = [], folded = false) {
        const session = new FakeSession();
        session.isActive.set(peers.length > 0);
        session.peers.set(peers);
        const view = render(session, LEADER, undefined, allies, 'team');
        if (folded) {
            TestBed.inject(UiSettingsService).toggleDungeonHudFold('partyCards', false);
            view.fixture.detectChanges();
        }
        return view;
    }

    for (const folded of [false, true]) {
        const row = folded ? '.mini' : '.card';
        it(`fills round each partner’s own face, named by the leader’s line${folded ? ' (folded)' : ''}`, () => {
            const { root } = team([partner('a', { xp: 170 }), partner('b', { xp: 125 })], [], folded);
            expect(root.querySelectorAll(row)).toHaveLength(2);
            expect(rings(root).map(filled)[0]).toBeCloseTo((45 / 91) * 100, 3);
            expect(rings(root).map(filled)[1]).toBe(0);
            expect(rings(root).map(ring => ring.getAttribute('aria-label'))).toEqual([
                'EXP: 46 more to Lv 6',
                'EXP: 91 more to Lv 6',
            ]);
            for (const ring of rings(root)) {
                // In the partner's own group, which says whose it is, and read with its button.
                const card = ring.closest(row)!;
                expect(card.querySelector('app-dungeon-hud-portrait')!.parentElement).toBe(ring.parentElement);
                expect(card.querySelector('.member-hit')!.getAttribute('aria-describedby')).toBe(ring.id);
            }
            expect(new Set(rings(root).map(ring => ring.id)).size).toBe(2);
        });

        it(`prints no EXP text on a partner’s row${folded ? ' (folded)' : ''}`, () => {
            const { root } = team([partner('a', { xp: 170 })], [], folded);
            expect(root.textContent).not.toMatch(/EXP|46/);
        });

        it(`is full for a partner at the top level${folded ? ' (folded)' : ''}`, () => {
            const { root } = team([partner('a', { level: 100, xp: 1_000_000 })], [], folded);
            expect(filled(rings(root)[0])).toBe(100);
            expect(rings(root)[0].getAttribute('aria-label')).toBe('EXP: full, at the max level');
        });

        it(`rings only whose EXP is known: not a co-op teammate, an escort or a guest${folded ? ' (folded)' : ''}`, () => {
            // An escort picks up an EXP total in a fight, and nobody keeps it.
            const escort = { ...partner('escort-1', { xp: 170 }), isRosterMember: undefined };
            const teammates = ['Bo', 'Cy', 'Di', 'Ed', 'Flo'].map(name => peer(name.toLowerCase(), name));
            const { root } = team([partner('a', { xp: 170 }), escort], teammates, folded);
            expect(root.querySelectorAll(row)).toHaveLength(7);
            expect(rings(root).map(ring => ring.id)).toEqual(['dhud-exp-a']);
            const described = [...root.querySelectorAll('.member-hit')].filter(hit => hit.hasAttribute('aria-describedby'));
            expect(described).toHaveLength(1);
        });
    }

    it('follows a partner’s REAL level under a first-clear cap', () => {
        const { root } = team([partner('a', { levelCap: 5, xp: 1165 })]);
        expect(rings(root)[0].getAttribute('aria-label')).toBe('EXP: 166 more to Lv 11');
    });

    it('is not drawn where nothing pays EXP (a dojo bout)', () => {
        const { root, fixture } = team([partner('a', { xp: 170 })]);
        fixture.componentRef.setInput('earnsExp', false);
        fixture.detectChanges();
        expect(rings(root)).toEqual([]);
        expect(root.querySelector('.member-hit')!.hasAttribute('aria-describedby')).toBe(false);
        expect(root.querySelector('app-dungeon-hud-portrait')).not.toBeNull();
    });
});

/**
 * Each teammate's card is a button (owner 2026-12-06): pressing it asks the
 * overlay for that member's page of the ground menu, by the id the menu's
 * Party pages use (an ally's entity id, `peer:` + a teammate's peer id).
 * Folded or not; a peer's mute toggle stays its own control.
 */
describe('a team card opens that member’s menu (owner 2026-12-06)', () => {
    afterEach(() => {
        localStorage.removeItem('pmd:ui-settings');
    });

    const ALLY = { id: 'ally-1', speciesName: 'Bulbasaur', statuses: [], stats: { hp: 13, maxHp: 22, level: 7 } };

    function team(chat?: object) {
        const view = render(new FakeSession(), LEADER, chat, [ALLY], 'team');
        const opened: string[] = [];
        view.fixture.componentInstance.openMember.subscribe(id => opened.push(id));
        const hits = () => [...view.root.querySelectorAll<HTMLButtonElement>('button.member-hit')];
        return { ...view, opened, hits };
    }

    it('gives every card one named button that emits its menu id', () => {
        const view = team();
        const hits = view.hits();
        expect(hits.map(hit => hit.dataset['memberId'])).toEqual(['ally-1', 'peer:bo']);
        expect(hits.map(hit => hit.getAttribute('aria-label'))).toEqual(["Open Bulbasaur's menu", "Open Bo's menu"]);
        for (const hit of hits) {
            expect(hit.classList).toContain('lib-game-btn');
            // Inside its card, so the card's group still names whose it is
            expect(hit.closest('.card')).not.toBeNull();
        }
        hits[0].click();
        hits[1].click();
        expect(view.opened).toEqual(['ally-1', 'peer:bo']);
    });

    it('folded, each face is still the member’s button', () => {
        const view = team();
        TestBed.inject(UiSettingsService).toggleDungeonHudFold('partyCards', false);
        view.fixture.detectChanges();
        const hits = view.hits();
        expect(hits.map(hit => hit.closest('.mini') !== null)).toEqual([true, true]);
        hits[1].click();
        expect(view.opened).toEqual(['peer:bo']);
    });

    it('a peer’s mute toggle is its own press, not the card’s', () => {
        const chat = chatStub();
        const view = team(chat);
        view.root.querySelector<HTMLButtonElement>('.peer.card .mute-btn')!.click();
        expect(chat.toggleMute).toHaveBeenCalledWith('Bo');
        expect(view.opened).toEqual([]);
    });

    /**
     * Owner 2026-12-09: a list is ONE tab stop, walked with the arrows. Since
     * doc 86 §6 row 1 the stop is the whole party panel's (the overlay's
     * `.side-wrap`, a vertical roving toolbar), so the column is a named
     * group inside it and each card's button and a peer's mute toggle is an
     * item of that toolbar, in document order. A toolbar of the column's own
     * would answer the same arrow twice. The walk itself, by key and pad, is
     * `hud-input-standard.spec.ts`'s, on the real overlay.
     */
    it('is a group of the party panel’s toolbar: every card and mute toggle an item of it, no toolbar of its own', async () => {
        const view = team(chatStub());
        TestBed.tick();
        await view.fixture.whenStable();
        const column = view.root.querySelector<HTMLElement>('#dhud-team-cards')!;
        expect(column.getAttribute('role')).toBe('group');
        expect(column.getAttribute('aria-label')).toBe('Team');
        expect(view.root.querySelector('[role="toolbar"]')).toBeNull();
        const buttons = [...column.querySelectorAll<HTMLButtonElement>('button')];
        expect(buttons.map(item => item.getAttribute('aria-label'))).toEqual([
            "Open Bulbasaur's menu",
            "Open Bo's menu",
            expect.stringContaining('Bo'),
        ]);
        for (const button of buttons) expect(button.hasAttribute('librovingtoolbaritem')).toBe(true);
    });
});

/**
 * A big party (owner 2026-12-24: "how does it look when doing a coop party
 * with 8 players?"). The overlay measures the room and hands down the step
 * (`party-fit.ts`); this is what each step draws. The walk by key and pad is
 * `hud-input-standard.spec.ts`'s; the layout `capture-party-panel.cjs`'s.
 */
describe('a party too big for full cards (party-fit.ts)', () => {
    afterEach(() => localStorage.removeItem('pmd:ui-settings'));

    const [FULL, SMALL, SHORT, LINE] = PARTY_FITS;
    const SEVEN = ['Mika', 'Jo', 'Robin', 'Alexandria', 'Sam', 'Marguerite', 'Lee'];

    function party(fit: (typeof PARTY_FITS)[number], part: 'rail' | 'team', change: Partial<PeerPresence> = {}) {
        const session = new FakeSession();
        session.peers.set(SEVEN.map((name, i) => ({ ...peer(`p${i}`, name), ...(i === 0 ? change : {}) })));
        const view = render(session, LEADER, chatStub(), [], part);
        view.floorSync.hostId.set(SELF);
        view.fixture.componentRef.setInput('fit', fit);
        view.fixture.detectChanges();
        return view;
    }
    const spoken = (card: HTMLElement) => card.querySelector('app-dungeon-hud-meter')!.getAttribute('aria-label');

    it('draws every teammate small: face, name, HP bar, and the same button', () => {
        const { root } = party(SMALL, 'team');
        const cards = [...root.querySelectorAll<HTMLElement>('.card')];
        expect(cards).toHaveLength(7);
        for (const [i, card] of cards.entries()) {
            expect(card.classList).toContain('small');
            expect(card.querySelector('app-dungeon-hud-portrait')).not.toBeNull();
            expect(root.querySelector(`#${card.getAttribute('aria-labelledby')}`)!.textContent).toBe(SEVEN[i]);
            expect(card.querySelector('.member-hit')!.getAttribute('data-member-id')).toBe(`peer:p${i}`);
            expect(spoken(card)).toBe(`${SEVEN[i]}, 20 of 30 HP`);
            expect(card.querySelector('.small-hp')!.textContent).toBe('20/30');
        }
        expect(root.querySelector('.peer-detail, .mute-btn')).toBeNull();
    });

    it('says a small card’s conditions in words under their icons, and counts past three', () => {
        const { root } = party(SMALL, 'team', { st: 'poison,burn,sleep,confusion' });
        const [mika, jo] = [...root.querySelectorAll<HTMLElement>('.card')];
        const icons = mika.querySelector('.card-icons')!;
        expect(icons.getAttribute('aria-label')).toBe(enText('dungeon.hud.conditions'));
        expect([...icons.querySelectorAll('li')].map(li => li.textContent!.trim())).toHaveLength(4);
        expect(icons.textContent).toMatch(/Poison[\s\S]*Burn[\s\S]*Sleep[\s\S]*Confus/);
        expect([...icons.querySelectorAll('img')].every(img => img.getAttribute('alt') === '')).toBe(true);
        expect(icons.querySelectorAll('img')).toHaveLength(3);
        expect(mika.querySelector('.more-icons')!.textContent).toBe('+1');
        expect(jo.querySelector('.card-icons')).toBeNull();
    });

    it('says Down on a fainted teammate’s small card, not 0 HP', () => {
        const { root } = party(SMALL, 'team', { hp: 0 });
        const mika = root.querySelector<HTMLElement>('.card')!;
        expect(mika.querySelector('.down-chip')!.textContent).toBe(enText('dungeon.hud.team.down'));
        expect(mika.querySelector('.small-hp')).toBeNull();
        expect(spoken(mika)).toBe(enText('dungeon.hud.team.down_aria').replace('{{name}}', 'Mika'));
    });

    it('says where a teammate is on their small card only when that is not here', () => {
        const placeOf = (change: Partial<PeerPresence>) => {
            const { root } = party(SMALL, 'team', { location: 'dungeon', floor: 3, dungeonId: 'tiny-woods', ...change });
            const [mika, jo] = [...root.querySelectorAll<HTMLElement>('.card')];
            expect(jo.querySelector('.small-place')).toBeNull();
            return mika.querySelector('.small-place')?.textContent ?? null;
        };
        expect(placeOf({})).toBeNull();
        // Another floor of ours is its number: the dungeon's name would be cut
        expect(placeOf({ floor: 2 })).toBe('B2F');
        // The same floor number of another dungeon is not here
        expect(placeOf({ dungeonId: 'thunderwave-cave' })).toBe('Thunderwave Cave B3F');
        expect(placeOf({ location: 'hub', floor: 0, dungeonId: '' })).toBe('Square');
    });

    it('keeps a small card one line and a bar with the place on it: it shares the name’s line', () => {
        const { root } = party(SMALL, 'team', { location: 'hub', floor: 0 });
        const line = root.querySelector('.card .small-line')!;
        expect(line.querySelector('.small-who > .small-place')).not.toBeNull();
        expect(line.parentElement!.children).toHaveLength(2);
    });

    it('an ally’s card is small the same way', () => {
        const ally = { id: 'ally-1', speciesName: 'Bulbasaur', statuses: [{ type: 'poison', turnsLeft: -1 }], stats: { hp: 13, maxHp: 22, level: 7 } };
        const alone = new FakeSession();
        alone.isActive.set(false);
        const { root, fixture } = render(alone, LEADER, undefined, [ally], 'team');
        fixture.componentRef.setInput('fit', SMALL);
        fixture.detectChanges();
        const card = root.querySelector<HTMLElement>('.ally.card.small')!;
        expect(spoken(card)).toBe('Bulbasaur, 13 of 22 HP');
        expect(card.querySelector('.card-icons')!.textContent).toMatch(/Poison/);
    });

    it('keeps a card’s button, and the focus on it, when the cards turn small', () => {
        const view = party(FULL, 'team');
        document.body.append(view.root);
        const hit = view.root.querySelectorAll<HTMLElement>('.member-hit')[2];
        hit.focus();
        view.fixture.componentRef.setInput('fit', SMALL);
        view.fixture.detectChanges();
        expect(view.root.querySelectorAll('.member-hit')[2]).toBe(hit);
        expect(document.activeElement).toBe(hit);
        view.root.remove();
    });

    it('scrolls the teammates alone, named as the team, with a drawn bar that is no stop', () => {
        const { root } = party(SMALL, 'team');
        const list = root.querySelector<HTMLElement>('app-pmd-scroll-shell > .team-scroll')!;
        expect(list.querySelector('#dhud-team-cards')).not.toBeNull();
        expect(root.querySelector(`#${list.getAttribute('aria-labelledby')}`)!.textContent).toBe(enText('dungeon.hud.team.aria'));
        expect(readFileSync(join(process.cwd(), 'src/app/features/dungeon/ui/hud/party-sidebar.component.ts'), 'utf8')).toContain(
            '<app-pmd-scroll-shell thin fill [barStop]="false">',
        );
    });

    it('a short head hands the host line and the buttons to the end of the list, and nothing is lost or doubled', () => {
        const pieces = (root: HTMLElement) => [
            root.querySelectorAll('.host-self').length,
            [...root.querySelectorAll('.rail-actions button')].map(b => b.textContent!.trim()),
        ];
        const all = [1, [enText('story.status.open'), enText('dungeon.hud.menu.coop')]];
        const none = [0, []];
        for (const fit of [FULL, SMALL]) {
            expect(pieces(party(fit, 'rail').root), fit.head).toEqual(all);
            expect(pieces(party(fit, 'team').root), fit.head).toEqual(none);
        }
        for (const fit of [SHORT, LINE]) {
            const head = party(fit, 'rail').root;
            expect(pieces(head), fit.head).toEqual(none);
            expect(head.querySelector('.turn-banner')!.textContent).toContain('your move');
            const team = party(fit, 'team').root;
            expect(pieces(team), fit.head).toEqual(all);
            const order = [...team.querySelectorAll('.card, .rail-actions')].map(el => el.classList.contains('card'));
            expect(order).toEqual([...SEVEN.map(() => true), false]);
        }
    });

    it('marks who has moved this round with a glyph', () => {
        const view = party(SMALL, 'team');
        view.floorSync.roundPeers.set([
            { peerId: 'p0', spent: 1, allowance: 1, lastAction: 'Attack', inDanger: true, engaged: true, downed: false },
            { peerId: 'p1', spent: 0, allowance: 1, lastAction: null, inDanger: true, engaged: true, downed: false },
        ]);
        view.fixture.detectChanges();
        expect([...view.root.querySelectorAll('.round-chip')].map(chip => chip.textContent)).toEqual(['✓', '…']);
    });
});
