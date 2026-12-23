import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, pressActivationKey, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { logText } from '../../../../../testing/log-text';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { InventoryItem } from '../../lib/turn-system';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonHudOverlayComponent, HUD_FOCUS_PAD } from './dungeon-hud-overlay.component';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * The player's quick slots end to end (#6105, doc 69 D13): the real strip,
 * the real ground menu and the real slot store inside the real overlay, the
 * other HUD pieces stubbed. Shift+n presses every kind of cell, F6 reaches
 * the strip even with nothing assigned, and backing out of what a slot
 * opened hands focus back to that slot, by keyboard and by pad.
 */

const BERRY = 'oran_berry';
const SEED = 'reviver_seed';
const BAG: InventoryItem[] = [
    { itemKey: BERRY, count: 2 } as InventoryItem,
    { itemKey: 'iron_thorn', count: 5 } as InventoryItem,
];
const PROFILE = {
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-12-01T00:00:00.000Z',
};
const name = (itemKey: string) => getItemDef(itemKey)!.name;

afterEach(() => {
    TestBed.inject(DialogService).closeAll();
    TestBed.resetTestingModule();
    localStorage.removeItem('pmd:ui-settings');
    document.body.innerHTML = '';
});

async function setup(slots: (string | null)[] = []) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    TestBed.overrideComponent(DungeonHudOverlayComponent, {
        set: { imports: [LibToolTipDirective, DungeonQuickItemsComponent, DungeonGroundMenuComponent], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    TestBed.configureTestingModule({
        providers: [
            new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(),
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, string | number>) => logText(key, params) },
            },
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            // The slots are saved for real, in the profile's settings bag
            { provide: DatabaseService, useValue: fakeDatabaseService({ profile: [PROFILE] }).service },
            { provide: PARTY_ROSTER, useValue: { isActive: () => false, peers: () => [] } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    const quick = TestBed.inject(QuickSlotsService);
    // Saved before the floor starts, as a player's slots are: the HUD reads them on mounting
    for (const [slot, itemKey] of slots.entries()) {
        if (itemKey) await quick.assign(slot, itemKey);
    }
    const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
    document.body.append(fixture.nativeElement);
    store.startDungeon();
    store.resumeRunState(1, 100, BAG.map(stack => ({ ...stack })));
    store.setPhase('player');
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const game = document.createElement('canvas');
    game.tabIndex = 0;
    document.body.append(game);
    game.focus();
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    /** A key where the browser sends it: the focused element, or the document. */
    const key = async (k: string, init: KeyboardEventInit = {}) => {
        const e = new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true, ...init });
        (document.activeElement ?? document).dispatchEvent(e);
        await settle();
        return e;
    };
    /** Shift + digit n, the default quick-slot key, from the floor. */
    const shift = (n: number) =>
        key(String(n), { code: `Digit${n}`, shiftKey: true });
    /** One pad press: the overlay's mode and the ground menu both hear it, in one go. */
    const press = async (mode: string, menu: string) => {
        pad.next({ type: 'down', action: mode });
        pad.next({ type: 'down', action: menu });
        await settle();
    };
    const slot = (n: number) => host.querySelector<HTMLElement>(`[data-hud-group="items"] [data-quick-slot="${n}"]`)!;
    const menu = () => host.querySelector('app-dungeon-ground-menu .ground-menu');
    const title = () => host.querySelector('app-dungeon-ground-menu .menu-title')?.textContent?.trim();
    const toItems = async () => {
        let guard = 0;
        while (overlay.activeFocusGroup() !== 'items' && guard++ < 10) await key('F6');
    };
    const overlay = fixture.componentInstance;
    return { store, quick, fixture, host, game, key, shift, press, slot, menu, title, settle, toItems, submitAction, overlay };
}

describe('the quick strip in HUD focus mode', () => {
    it('is ONE stop of F6’s group order, reached even with every slot empty, and the next F6 leaves it', async () => {
        const view = await setup();
        await view.settle();
        await view.toItems();
        expect(view.overlay.activeFocusGroup()).toBe('items');
        expect(document.activeElement).toBe(view.slot(1));
        expect(view.slot(1).classList).toContain('empty');
        await view.key('F6');
        expect(view.overlay.activeFocusGroup()).not.toBe('items');
    });

    it('the d-pad walks the cells, Down a row, and Escape hands focus back to the game', async () => {
        // Every stack slotted: one page, so Left wraps round the eight
        const view = await setup([BERRY, 'iron_thorn']);
        await view.settle();
        await view.toItems();
        expect(document.activeElement).toBe(view.slot(1));
        view.overlay.onFocusPad(HUD_FOCUS_PAD.LEFT);
        expect(document.activeElement).toBe(view.slot(8));
        view.overlay.onFocusPad(HUD_FOCUS_PAD.RIGHT);
        view.overlay.onFocusPad(HUD_FOCUS_PAD.DOWN);
        expect(document.activeElement).toBe(view.slot(5));
        await view.key('Escape');
        expect(view.store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(view.game);
    });
});

describe('Shift + n presses every kind of cell (#6105)', () => {
    it('a filled slot opens its stack’s action list; Back closes to the floor, focus staying with the game', async () => {
        const view = await setup([BERRY]);
        await view.shift(1);
        expect(view.title()).toBe(name(BERRY));
        await view.key('Escape');
        expect(view.menu()).toBeNull();
        // Pressed from the floor, the slot never held focus: nothing is handed back to it
        expect(view.store.hudFocusActive()).toBe(false);
        expect(document.activeElement?.closest('[data-hud-group]')).toBeNull();
    });

    it('a slot with none left says so and opens nothing', async () => {
        const view = await setup([null, SEED]);
        await view.shift(2);
        expect(view.menu()).toBeNull();
        expect(TestBed.inject(HudAnnouncerService).message()).toBe(`No ${name(SEED)} left.`);
    });

    it('an empty slot opens the bag to choose its item, and the pick fills that slot and closes to the floor', async () => {
        const view = await setup();
        await view.shift(3);
        expect(view.title()).toContain('Choose for quick slot 3');
        // The second stack: the ammunition, which a slot may hold too
        await view.key('ArrowDown');
        // Enter is the open menu's own confirm, on the row under the cursor
        await view.key('Enter');
        expect(view.menu()).toBeNull();
        expect(view.quick.slots()[2]).toBe('iron_thorn');
        expect(TestBed.inject(HudAnnouncerService).message()).toBe(`${name('iron_thorn')} is in quick slot 3.`);
        expect(view.slot(3).getAttribute('aria-label')).toBe(`${name('iron_thorn')}, 5, Shift + 3`);
        expect(view.submitAction).not.toHaveBeenCalled();
    });
});

describe('focus goes back to the slot after Back, for every kind of cell (WCAG 2.4.3)', () => {
    it('an empty slot pressed with A: B closes the bag and the mode is back on THAT slot', async () => {
        const view = await setup();
        await view.settle();
        await view.toItems();
        view.overlay.onFocusPad(HUD_FOCUS_PAD.RIGHT);
        view.overlay.onFocusPad(HUD_FOCUS_PAD.RIGHT);
        expect(document.activeElement).toBe(view.slot(3));
        await view.press(HUD_FOCUS_PAD.CONFIRM, 'dungeonGroundMenuConfirm');
        // The A that pressed the slot chose nothing in the bag
        expect(view.title()).toContain('Choose for quick slot 3');
        expect(view.quick.slots()[2]).toBeNull();
        await view.press(HUD_FOCUS_PAD.BACK, 'dungeonGroundMenuBack');
        expect(view.menu()).toBeNull();
        expect(view.store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(view.slot(3));
    });

    it('…and choosing a stack there fills the slot and hands focus back to it, now filled', async () => {
        const view = await setup();
        await view.settle();
        await view.toItems();
        await view.press(HUD_FOCUS_PAD.CONFIRM, 'dungeonGroundMenuConfirm');
        expect(view.title()).toContain('Choose for quick slot 1');
        await view.press('none', 'dungeonGroundMenuConfirm');
        expect(view.menu()).toBeNull();
        expect(view.quick.slots()[0]).toBe(BERRY);
        expect(view.store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(view.slot(1));
        expect(view.slot(1).classList).not.toContain('empty');
    });

    it('a filled slot pressed with Enter: Escape closes its list and focus is back on it', async () => {
        const view = await setup([BERRY]);
        await view.settle();
        await view.toItems();
        expect(pressActivationKey(view.slot(1), 'Enter')).toBe(true);
        await view.settle();
        expect(view.title()).toBe(name(BERRY));
        await view.key('Escape');
        expect(view.menu()).toBeNull();
        expect(document.activeElement).toBe(view.slot(1));
    });

    it('a slot with none left opens nothing, so focus never leaves it', async () => {
        const view = await setup([SEED]);
        await view.settle();
        await view.toItems();
        // The spent cell is out of the roving order: F6 lands on the first empty one
        expect(document.activeElement).toBe(view.slot(2));
        view.slot(1).click();
        await view.settle();
        expect(view.menu()).toBeNull();
        expect(view.store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(view.slot(2));
    });
});

describe('the strip’s later pages: the rest of the bag (owner playtest 2026-12-10)', () => {
    /** The bag's cell for `itemKey` on the page on show. */
    const stackCell = (view: Awaited<ReturnType<typeof setup>>, bagIndex: number) =>
        view.host.querySelector<HTMLElement>(`[data-hud-group="items"] [data-bag-index="${bagIndex}"]`);

    it('PageDown shows the bag without the slotted berry; Enter on a stack opens ITS actions, Escape hands focus back to it', async () => {
        const view = await setup([BERRY]);
        await view.settle();
        await view.toItems();
        expect(document.activeElement).toBe(view.slot(1));
        await view.key('PageDown');
        expect(view.slot(1)).toBeNull();
        expect(stackCell(view, 0)).toBeNull();
        const thorn = stackCell(view, 1)!;
        expect(document.activeElement).toBe(thorn);
        expect(thorn.getAttribute('aria-label')).toBe(`${name('iron_thorn')}, 5`);
        expect(pressActivationKey(thorn, 'Enter')).toBe(true);
        await view.settle();
        expect(view.title()).toBe(name('iron_thorn'));
        await view.key('Escape');
        expect(view.menu()).toBeNull();
        expect(view.store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(stackCell(view, 1));
    });

    it('the same stack pressed with A by pad: B closes its list and focus is back on it', async () => {
        const view = await setup([BERRY]);
        await view.settle();
        await view.toItems();
        // Left off slot 1 wraps round to the strip's last cell, the bag's stack
        view.overlay.onFocusPad(HUD_FOCUS_PAD.LEFT);
        await view.settle();
        expect(document.activeElement).toBe(stackCell(view, 1));
        await view.press(HUD_FOCUS_PAD.CONFIRM, 'dungeonGroundMenuConfirm');
        expect(view.title()).toBe(name('iron_thorn'));
        // The A that pressed the stack did not also press its Use
        expect(view.submitAction).not.toHaveBeenCalled();
        await view.press(HUD_FOCUS_PAD.BACK, 'dungeonGroundMenuBack');
        expect(view.menu()).toBeNull();
        expect(document.activeElement).toBe(stackCell(view, 1));
    });

    it('Shift + 1 still presses quick slot 1 while the bag shows, and Back hands focus to the cell that held it', async () => {
        const view = await setup([BERRY]);
        await view.settle();
        await view.toItems();
        await view.key('PageDown');
        const held = stackCell(view, 1)!;
        expect(document.activeElement).toBe(held);
        await view.shift(1);
        expect(view.title()).toBe(name(BERRY));
        await view.key('Escape');
        expect(view.menu()).toBeNull();
        // Slot 1 is not drawn on this page, so the cell that held focus gets it
        expect(view.slot(1)).toBeNull();
        expect(document.activeElement).toBe(held);
    });
});
