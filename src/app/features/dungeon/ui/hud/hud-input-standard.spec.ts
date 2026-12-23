import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import {
    LibGameButtonDirective,
    LibGamepadService,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective, LibToolTipDirective,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { logText } from '../../../../../testing/log-text';
import { AssetService } from '../../../../core/services/asset.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FloorSyncService } from '../../../multiplayer/services/floor-sync.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { InventoryItem } from '../../lib/turn-system';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { DungeonHudOverlayComponent, HUD_FOCUS_PAD } from './dungeon-hud-overlay.component';
import { DungeonMinimapComponent } from './dungeon-minimap.component';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';
import { PartySidebarComponent } from './party-sidebar.component';

/**
 * Doc 86 §6, walked by keyboard and pad on the real overlay: the party
 * panel (row 1) and Bag / Menu (row 2) are ONE stop each, with the keys of
 * §2.2, and the minimap's cursor is an opt-in (row 3, §2.3) for the pad's
 * A and B as well as the keyboard. The pieces each row is about are real
 * (the party panel's rail, its leader card and team column, the quick strip
 * with Bag and Menu, the map); the rest of the HUD is stubbed. The requests
 * card (row 4), the wheels (row 5) and the battle log (row 7) have theirs
 * beside their components.
 */

const PROFILE = {
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-12-01T00:00:00.000Z',
};

function entity(id: string, speciesName: string, isPlayer: boolean, x: number) {
    return {
        id,
        speciesName,
        pokemonId: '0004',
        isPlayer,
        isAlly: !isPlayer,
        position: { x, y: 1 },
        moves: [],
        moveSlots: [],
        statuses: [],
        heldItem: null,
        stats: createEntityStats(speciesName, 10),
    } as never;
}

afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('pmd:ui-settings');
    document.body.innerHTML = '';
});

async function setup({ bag = [{ itemKey: 'oran_berry', count: 2 } as InventoryItem] } = {}) {
    const pad = new Subject<{ type: string; action: string }>();
    TestBed.overrideComponent(DungeonHudOverlayComponent, {
        set: {
            imports: [
                LibGameButtonDirective,
                LibRovingToolbarDirective,
                LibRovingToolbarItemDirective,
                LibToolTipDirective,
                PartySidebarComponent,
                DungeonStatusPanelComponent,
                DungeonQuickItemsComponent,
                DungeonMinimapComponent,
            ],
            schemas: [CUSTOM_ELEMENTS_SCHEMA],
        },
    });
    TestBed.configureTestingModule({
        providers: [
            new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(),
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, string | number>) => logText(key, params) },
            },
            {
                provide: DungeonActionService,
                useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false, buffered: signal(null), cancelled: signal(null) },
            },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DatabaseService, useValue: fakeDatabaseService({ profile: [PROFILE] }).service },
            { provide: PARTY_ROSTER, useValue: { isActive: () => false, peers: () => [] } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
            // Solo: the rail's one panel, Status in it.
            {
                provide: PartySessionService,
                useValue: { selfId: 'me', isActive: signal(false), peers: signal([]), connectionFor: () => ({ state: 'connected', rttMs: 0 }) },
            },
            {
                provide: FloorSyncService,
                useValue: {
                    isSyncing: signal(false),
                    myTurn: signal(true),
                    round: signal(0),
                    hostId: signal(null),
                    match: signal(null),
                    roundPeers: signal([]),
                    turnClocks: signal(new Map()),
                    outboxPending: signal(false),
                    intentRecovering: signal(false),
                    isSpectator: () => false,
                    isEliminated: () => false,
                    isTeammate: () => true,
                    seats: () => [],
                },
            },
            { provide: ChatService, useValue: { chatEnabled: () => false, isMuted: () => false, toggleMute: vi.fn() } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
    document.body.append(fixture.nativeElement);
    store.startDungeon();
    store.syncEntities([entity('player', 'Charmander', true, 1), entity('ally-1', 'Bulbasaur', false, 2)]);
    store.resumeRunState(1, 100, bag.map(stack => ({ ...stack })));
    store.setPhase('player');
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    await settle();
    const host = fixture.nativeElement as HTMLElement;
    const game = document.createElement('canvas');
    game.tabIndex = 0;
    document.body.append(game);
    game.focus();
    const overlay = fixture.componentInstance;
    /** A key where the browser sends it: the focused element, or the document. */
    const key = async (k: string) => {
        const e = new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true });
        (document.activeElement ?? document).dispatchEvent(e);
        await settle();
        return e;
    };
    const toGroup = async (group: string) => {
        let guard = 0;
        while (overlay.activeFocusGroup() !== group && guard++ < 10) await key('F6');
        expect(overlay.activeFocusGroup()).toBe(group);
    };
    /** The controls Tab stops on inside `selector`: tabindex 0, enabled. */
    const stops = (selector: string) =>
        Array.from(host.querySelectorAll<HTMLElement>(`${selector} button`)).filter(
            el => el.tabIndex === 0 && !(el as HTMLButtonElement).disabled,
        );
    const pad1 = async (action: string) => {
        overlay.onFocusPad(action);
        await settle();
    };
    return { store, fixture, host, game, overlay, key, settle, toGroup, stops, pad: pad1 };
}

const PARTY = '[data-hud-group="party"]';
const SYSTEM = '[data-hud-group="system"]';

describe('doc 86 §6 row 1: the party panel is ONE stop, walked with Up and Down', () => {
    it('is one vertical toolbar over Status, the leader’s card, each teammate’s card and the collapse tab', async () => {
        const view = await setup();
        const box = view.host.querySelector<HTMLElement>(PARTY)!;
        expect(box.getAttribute('role')).toBe('toolbar');
        expect(box.getAttribute('aria-orientation')).toBe('vertical');
        expect(box.getAttribute('aria-label')).toBe('Party');
        const items = Array.from(box.querySelectorAll<HTMLElement>('[librovingtoolbaritem]'));
        expect(items.map(item => item.className.match(/status-btn|member-hit|side-collapse/)?.[0])).toEqual([
            'status-btn',
            'member-hit',
            'member-hit',
            'side-collapse',
        ]);
        // Every button in the panel is an item: nothing is a stop of its own.
        expect(box.querySelectorAll('button').length).toBe(items.length);
        expect(view.stops(PARTY)).toHaveLength(1);
        // The team column is a group inside it, not a toolbar of its own.
        expect(box.querySelector('#dhud-team-cards')!.getAttribute('role')).toBe('group');
    });

    it('F6 lands on it once; Down, Up, End and Home walk it, and it wraps at its ends', async () => {
        const view = await setup();
        await view.toGroup('party');
        const items = Array.from(view.host.querySelectorAll<HTMLElement>(`${PARTY} [librovingtoolbaritem]`));
        expect(document.activeElement).toBe(items[0]);
        expect((await view.key('ArrowDown')).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(items[1]);
        expect(view.stops(PARTY)).toEqual([items[1]]);
        await view.key('End');
        expect(document.activeElement).toBe(items[3]);
        await view.key('ArrowDown');
        expect(document.activeElement, 'past the end: round to Status').toBe(items[0]);
        await view.key('ArrowUp');
        expect(document.activeElement).toBe(items[3]);
        await view.key('Home');
        expect(document.activeElement).toBe(items[0]);
        // Left and Right are not the column's.
        expect((await view.key('ArrowRight')).defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(items[0]);
        // The next F6 leaves the group.
        await view.key('F6');
        expect(view.overlay.activeFocusGroup()).not.toBe('party');
    });

    it('the pad’s d-pad walks it as the arrows do, and A presses the control it is on', async () => {
        const view = await setup();
        await view.toGroup('party');
        const items = Array.from(view.host.querySelectorAll<HTMLElement>(`${PARTY} [librovingtoolbaritem]`));
        await view.pad(HUD_FOCUS_PAD.DOWN);
        await view.pad(HUD_FOCUS_PAD.DOWN);
        await view.pad(HUD_FOCUS_PAD.DOWN);
        expect(document.activeElement).toBe(items[3]);
        const collapse = items[3];
        const expanded = collapse.getAttribute('aria-expanded');
        await view.pad(HUD_FOCUS_PAD.CONFIRM);
        expect(collapse.getAttribute('aria-expanded'), 'A folded the panel').not.toBe(expanded);
        // The fold draws the cards again (faces and bars), so read them anew:
        // focus stays on the tab that was pressed, and the panel is still one
        // stop. WHICH item holds that stop is ngx-ui's: its toolbar takes the
        // first new card (a fresh button's native tabindex 0) over the focused
        // tab, a lib fix filed beside doc 86 §6 row 6, not patched here.
        const folded = Array.from(view.host.querySelectorAll<HTMLElement>(`${PARTY} [librovingtoolbaritem]`));
        expect(document.activeElement).toBe(collapse);
        expect(view.stops(PARTY)).toHaveLength(1);
        await view.pad(HUD_FOCUS_PAD.UP);
        expect(document.activeElement).toBe(folded[folded.indexOf(collapse) - 1]);
        expect(view.stops(PARTY)).toEqual([document.activeElement]);
        // B hands the game back.
        await view.pad(HUD_FOCUS_PAD.BACK);
        expect(view.store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(view.game);
    });
});

describe('doc 86 §6 row 2: Bag and Menu are ONE stop', () => {
    it('is a toolbar of two, one Tab stop, Left and Right between them by key and pad', async () => {
        const view = await setup();
        const box = view.host.querySelector<HTMLElement>(SYSTEM)!;
        expect(box.getAttribute('role')).toBe('toolbar');
        expect(box.getAttribute('aria-label')).toBe('Bag and menu');
        const bag = box.querySelector<HTMLButtonElement>('.sys.bag')!;
        const menu = box.querySelector<HTMLButtonElement>('.sys.menu')!;
        expect(view.stops(SYSTEM)).toEqual([bag]);

        await view.toGroup('system');
        expect(document.activeElement).toBe(bag);
        expect((await view.key('ArrowRight')).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(menu);
        expect(view.stops(SYSTEM)).toEqual([menu]);
        await view.pad(HUD_FOCUS_PAD.LEFT);
        expect(document.activeElement).toBe(bag);
        await view.key('End');
        expect(document.activeElement).toBe(menu);
        // The next F6 leaves it: one stop, not two.
        await view.key('F6');
        expect(view.overlay.activeFocusGroup()).not.toBe('system');
    });

    it('stays one stop when the bag empties and fills again', async () => {
        const view = await setup();
        const bag = view.host.querySelector<HTMLButtonElement>(`${SYSTEM} .sys.bag`)!;
        const menu = view.host.querySelector<HTMLButtonElement>(`${SYSTEM} .sys.menu`)!;
        expect(view.stops(SYSTEM)).toEqual([bag]);
        view.store.resumeRunState(1, 100, []);
        await view.settle();
        expect(bag.disabled).toBe(true);
        expect(view.stops(SYSTEM), 'Menu takes the stop from a disabled Bag').toEqual([menu]);
        view.store.resumeRunState(1, 100, [{ itemKey: 'oran_berry', count: 1 } as InventoryItem]);
        await view.settle();
        expect(bag.disabled).toBe(false);
        expect(view.stops(SYSTEM), 'a refilled Bag is no second stop').toEqual([menu]);
        // ...and F6 still reaches the group.
        await view.toGroup('system');
        expect(document.activeElement).toBe(menu);
    });
});

describe('doc 86 §6 row 3: the minimap’s cursor is an opt-in, by key and by pad', () => {
    const map = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-hud-group="map"] .map-button')!;
    const cursor = (view: Awaited<ReturnType<typeof setup>>) =>
        view.fixture.debugElement.query(el => el.componentInstance instanceof DungeonMinimapComponent)
            .componentInstance as DungeonMinimapComponent;

    it('F6 lands on the map with no cursor; A brings it up, the d-pad moves it, B puts it away and stays', async () => {
        const view = await setup();
        await view.toGroup('map');
        expect(document.activeElement).toBe(map(view.host));
        expect(cursor(view).cursor()).toBeNull();
        // The d-pad does nothing on the map before the opt-in.
        await view.pad(HUD_FOCUS_PAD.RIGHT);
        expect(cursor(view).cursor()).toBeNull();
        expect(document.activeElement).toBe(map(view.host));

        await view.pad(HUD_FOCUS_PAD.CONFIRM);
        expect(cursor(view).cursor()).toEqual({ x: 1, y: 1 });
        await view.pad(HUD_FOCUS_PAD.BACK);
        expect(cursor(view).cursor(), 'B opted out').toBeNull();
        expect(view.store.hudFocusActive(), 'and stayed in the mode').toBe(true);
        expect(document.activeElement).toBe(map(view.host));
        await view.pad(HUD_FOCUS_PAD.BACK);
        expect(view.store.hudFocusActive(), 'the next B leaves').toBe(false);
    });

    it('Escape on the cursor puts it away and keeps the mode; the next Escape leaves', async () => {
        const view = await setup();
        await view.toGroup('map');
        // Enter or Space on the focused map is its click, with no pointer.
        map(view.host).click();
        await view.settle();
        expect(cursor(view).cursor()).not.toBeNull();
        await view.key('Escape');
        expect(cursor(view).cursor()).toBeNull();
        expect(view.store.hudFocusActive()).toBe(true);
        await view.key('Escape');
        expect(view.store.hudFocusActive()).toBe(false);
    });

    it('Shift+M / L3, the walk key, lands with the cursor already up', async () => {
        const view = await setup();
        view.overlay.toggleMapFocus();
        await view.settle();
        expect(document.activeElement).toBe(map(view.host));
        expect(cursor(view).cursor()).toEqual({ x: 1, y: 1 });
    });
});

/**
 * Visible focus (doc 86 §2.7). jsdom computes no styles, so the ring itself
 * is held where it is drawn: `game-focus-ring()` in styles.scss on every
 * `:focus`, with `pmd/no-component-interaction-styles` failing a component
 * that takes it away, and the browser walk in `hud-keyboard-walk.spec.ts`
 * reading the outline. Here: every stop F6 lands on in rows 1 to 3 is a
 * `libGameBtn` (the ring's control), shown, and holds focus itself.
 */
describe('doc 86 §6 rows 1 to 3: each stop F6 lands on is a ringed, shown control', () => {
    it('the party panel, Bag and Menu, and the map', async () => {
        const view = await setup();
        for (const group of ['party', 'map', 'system']) {
            await view.toGroup(group);
            const at = document.activeElement as HTMLElement;
            expect(at.closest(`[data-hud-group="${group}"]`), group).not.toBeNull();
            expect(at.classList.contains('lib-game-btn'), `${group}: a libGameBtn`).toBe(true);
            expect(at.closest('[hidden]'), `${group}: shown`).toBeNull();
            expect(at.tabIndex, `${group}: the group's stop`).toBe(0);
        }
    });
});
