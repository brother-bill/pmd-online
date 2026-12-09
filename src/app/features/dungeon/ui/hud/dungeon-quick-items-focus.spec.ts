import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { logText } from '../../../../../testing/log-text';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { InventoryItem } from '../../lib/turn-system';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { quickSlotsStub } from '../../services/quick-slots/quick-slots.testing';
import { DungeonHudOverlayComponent, HUD_FOCUS_PAD } from './dungeon-hud-overlay.component';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * The player's quick slots (#6105) inside the real overlay, with the real
 * strip and the real ground menu (the other HUD pieces stubbed): F6 lands
 * on the strip even when every slot is empty, Shift + n presses cell n
 * whatever it holds, and backing out of what a slot opened (or choosing an
 * item for an empty one) hands focus back to that slot in HUD focus mode.
 */

const BERRY = 'oran_berry';
const SEED = 'reviver_seed';
const THORN = 'iron_thorn';

afterEach(() => {
    TestBed.inject(DialogService).closeAll();
    TestBed.resetTestingModule();
    localStorage.removeItem('pmd:ui-settings');
    document.body.innerHTML = '';
});

function setup(bag: InventoryItem[], assigned: (string | null)[] = []) {
    const quickSlots = quickSlotsStub(assigned);
    const submitAction = vi.fn();
    TestBed.overrideComponent(DungeonHudOverlayComponent, {
        set: { imports: [DungeonQuickItemsComponent, DungeonGroundMenuComponent], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    TestBed.configureTestingModule({
        providers: [
            quickSlots.provider,
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(),
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, string | number>) => logText(key, params) },
            },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
    document.body.append(fixture.nativeElement);
    store.startDungeon();
    store.resumeRunState(1, 100, bag);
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
        await Promise.resolve();
        fixture.detectChanges();
    };
    const key = async (k: string, init: KeyboardEventInit = {}) => {
        const e = new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true, ...init });
        (document.activeElement ?? document).dispatchEvent(e);
        await settle();
        return e;
    };
    /** Shift + digit n from the floor: `dhud.item-n`, Shift+1-8 by default. */
    const shift = (n: number) => key('!', { code: `Digit${n}`, shiftKey: true });
    const slot = (n: number) => host.querySelector<HTMLElement>(`[data-hud-group="items"] [data-quick-slot="${n}"]`);
    const menu = () => (host.querySelector('app-dungeon-ground-menu') as HTMLElement | null);
    const overlay = fixture.componentInstance;
    const toItems = async () => {
        let guard = 0;
        while (overlay.activeFocusGroup() !== 'items' && guard++ < 10) await key('F6');
        expect(overlay.activeFocusGroup()).toBe('items');
    };
    return {
        store,
        fixture,
        host,
        game,
        key,
        shift,
        slot,
        settle,
        toItems,
        overlay,
        quickSlots,
        submitAction,
        menuTitle: () => menu()?.querySelector('.menu-title')?.textContent?.trim() ?? null,
        menuOpen: () => store.groundMenuOpen(),
        said: () => TestBed.inject(HudAnnouncerService).message(),
    };
}

const nameOf = (id: string) => getItemDef(id)!.name;
const stack = (itemKey: string, count = 1) => ({ itemKey, count }) as InventoryItem;

describe('the quick strip in HUD focus mode', () => {
    it('is ONE stop of F6’s group order, reached even when every slot is empty, and the next F6 leaves it', async () => {
        const view = setup([stack(BERRY)]);
        await view.fixture.whenStable();
        await view.toItems();
        expect(document.activeElement).toBe(view.slot(1));
        await view.key('F6');
        expect(view.overlay.activeFocusGroup()).not.toBe('items');
    });

    it('the d-pad walks the grid: Right along a row, Down to the row below', async () => {
        const view = setup([stack(BERRY)], [BERRY]);
        await view.fixture.whenStable();
        await view.toItems();
        view.overlay.onFocusPad(HUD_FOCUS_PAD.RIGHT);
        await view.settle();
        expect(document.activeElement).toBe(view.slot(2));
        view.overlay.onFocusPad(HUD_FOCUS_PAD.DOWN);
        await view.settle();
        expect(document.activeElement).toBe(view.slot(6));
        // Off the grid's bottom edge the pad stays in the strip
        view.overlay.onFocusPad(HUD_FOCUS_PAD.DOWN);
        await view.settle();
        expect(document.activeElement).toBe(view.slot(6));
        expect(view.overlay.activeFocusGroup()).toBe('items');
    });
});

describe('Shift + n presses cell n, whatever it holds', () => {
    it('a filled slot opens its stack’s action list', async () => {
        const view = setup([stack(THORN, 3), stack(BERRY, 2)], [BERRY]);
        await view.shift(1);
        expect(view.menuOpen()).toBe(true);
        expect(view.menuTitle()).toBe(nameOf(BERRY));
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('an empty slot opens the bag to choose an item for it', async () => {
        const view = setup([stack(BERRY, 2)], [BERRY]);
        await view.shift(3);
        expect(view.menuOpen()).toBe(true);
        expect(view.menuTitle()).toContain('Choose for quick slot 3');
    });

    it('a spent slot says “No … left.” and opens nothing', async () => {
        const view = setup([stack(BERRY, 2)], [SEED]);
        await view.shift(1);
        expect(view.menuOpen()).toBe(false);
        expect(view.said()).toBe(`No ${nameOf(SEED)} left.`);
    });

    it('a slot survives its item running out: the same key then says none are left', async () => {
        const view = setup([stack(BERRY, 1)], [BERRY]);
        view.store.removeFromInventory(BERRY);
        await view.settle();
        expect(view.slot(1)?.getAttribute('aria-disabled')).toBe('true');
        await view.shift(1);
        expect(view.menuOpen()).toBe(false);
        expect(view.said()).toBe(`No ${nameOf(BERRY)} left.`);
        expect(view.quickSlots.slots()[0]).toBe(BERRY);
    });
});

describe('focus comes back to the slot (WCAG 2.4.3)', () => {
    it('A on a filled slot, then B: the mode is back on that slot', async () => {
        const view = setup([stack(BERRY, 2)], [BERRY]);
        await view.fixture.whenStable();
        await view.toItems();
        view.overlay.onFocusPad(HUD_FOCUS_PAD.CONFIRM);
        await view.settle();
        expect(view.menuOpen()).toBe(true);
        expect(view.store.hudFocusActive()).toBe(false);
        await view.key('Escape');
        expect(view.menuOpen()).toBe(false);
        expect(view.store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(view.slot(1));
    });

    it('Enter on an empty slot, then Escape: the mode is back on that slot, nothing assigned', async () => {
        const view = setup([stack(BERRY, 2)]);
        await view.fixture.whenStable();
        await view.toItems();
        view.overlay.onFocusPad(HUD_FOCUS_PAD.RIGHT);
        await view.settle();
        expect(document.activeElement).toBe(view.slot(2));
        (document.activeElement as HTMLElement).click();
        await view.settle();
        expect(view.menuTitle()).toContain('Choose for quick slot 2');
        await view.key('Escape');
        expect(view.menuOpen()).toBe(false);
        expect(document.activeElement).toBe(view.slot(2));
        expect(view.store.hudFocusActive()).toBe(true);
        expect(view.quickSlots.slots().every(held => held === null)).toBe(true);
    });

    it('choosing a stack for an empty slot fills it, closes to the floor and puts focus on the filled slot', async () => {
        const view = setup([stack(BERRY, 2)]);
        await view.fixture.whenStable();
        await view.toItems();
        view.overlay.onFocusPad(HUD_FOCUS_PAD.CONFIRM);
        await view.settle();
        expect(view.menuTitle()).toContain('Choose for quick slot 1');
        await view.key('Enter');
        expect(view.quickSlots.slots()[0]).toBe(BERRY);
        expect(view.menuOpen()).toBe(false);
        expect(document.activeElement).toBe(view.slot(1));
        expect(view.slot(1)?.getAttribute('aria-label')).toBe(`${nameOf(BERRY)}, 2, Shift + 1`);
    });

    it('from the floor (Shift + n) nothing is handed back: focus stays with the game', async () => {
        const view = setup([stack(BERRY, 2)]);
        await view.shift(4);
        expect(view.menuOpen()).toBe(true);
        await view.key('Escape');
        expect(view.menuOpen()).toBe(false);
        expect(view.store.hudFocusActive()).toBe(false);
        expect(document.activeElement).not.toBe(view.slot(4));
    });
});
