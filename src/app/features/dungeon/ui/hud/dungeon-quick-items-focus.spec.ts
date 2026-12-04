import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { logText } from '../../../../../testing/log-text';
import { pullPageTrigger } from '../../../../../testing/fake-gamepad';
import { DialogPageInputService } from '../../../../core/services/input/dialog-page-input.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { getItemDef, isThrowOnlyItem, ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { InventoryItem } from '../../lib/turn-system';
import { DungeonHudOverlayComponent, HUD_FOCUS_PAD } from './dungeon-hud-overlay.component';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * The quick strip inside HUD focus mode (doc 86 §2-§3): the real strip in
 * the real overlay, the other pieces stubbed. F6 lands on it once, the pad
 * pages it, and Escape hands focus back to where it came from.
 */

const STACKS = Object.keys(ITEM_REGISTRY)
    .filter(id => {
        const def = getItemDef(id);
        return def && !isThrowOnlyItem(def) && !['berry', 'seed', 'orb'].includes(def.category);
    })
    .slice(0, 12)
    .map(itemKey => ({ itemKey, count: 1 }) as InventoryItem);

afterEach(() => {
    TestBed.inject(DialogService).closeAll();
    TestBed.resetTestingModule();
    localStorage.removeItem('pmd:ui-settings');
    document.body.innerHTML = '';
});

function setup() {
    TestBed.overrideComponent(DungeonHudOverlayComponent, {
        set: { imports: [DungeonQuickItemsComponent], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    TestBed.configureTestingModule({
        providers: [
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
    store.resumeRunState(1, 100, STACKS);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const game = document.createElement('canvas');
    game.tabIndex = 0;
    document.body.append(game);
    game.focus();
    const key = (k: string) => {
        const e = new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true });
        (document.activeElement ?? document).dispatchEvent(e);
        fixture.detectChanges();
        return e;
    };
    const count = () => host.querySelector('.page-count')?.textContent?.trim();
    const slot = (n: number) => host.querySelector<HTMLElement>(`[data-hud-group="items"] [data-quick-slot="${n}"]`);
    return { store, fixture, host, game, key, count, slot, overlay: fixture.componentInstance };
}

describe('the quick strip in HUD focus mode', () => {
    it('is ONE stop of F6’s group order: it lands on the strip’s current slot, and the next F6 leaves it', async () => {
        const view = setup();
        await view.fixture.whenStable();
        let guard = 0;
        while (view.overlay.activeFocusGroup() !== 'items' && guard++ < 10) view.key('F6');
        expect(view.overlay.activeFocusGroup()).toBe('items');
        expect(document.activeElement).toBe(view.slot(1));
        view.key('F6');
        expect(view.overlay.activeFocusGroup()).not.toBe('items');
    });

    it('the d-pad crosses pages, LT / RT page it, and Escape hands focus back to the game', async () => {
        const view = setup();
        await view.fixture.whenStable();
        let guard = 0;
        while (view.overlay.activeFocusGroup() !== 'items' && guard++ < 10) view.key('F6');
        expect(view.count()).toBe('1/2');
        // The d-pad is the arrows: Left off page 1's first slot wraps round to the strip's last item
        view.overlay.onFocusPad(HUD_FOCUS_PAD.LEFT);
        view.fixture.detectChanges();
        expect(view.count()).toBe('2/2');
        expect(document.activeElement).toBe(view.slot(4));
        // Right off it wraps back to the first page
        view.overlay.onFocusPad(HUD_FOCUS_PAD.RIGHT);
        view.fixture.detectChanges();
        expect(view.count()).toBe('1/2');
        expect(document.activeElement).toBe(view.slot(1));
        // RT through the one page source: the strip holds focus, so it is spoken to
        TestBed.inject(DialogService);
        pullPageTrigger(TestBed.inject(DialogPageInputService), 1);
        view.fixture.detectChanges();
        expect(view.count()).toBe('2/2');
        expect(TestBed.inject(HudAnnouncerService).message()).toBe('Items page 2 of 2');
        expect(view.store.hudFocusActive()).toBe(true);
        expect(view.overlay.activeFocusGroup()).toBe('items');
        // Escape leaves the mode and puts focus back where it came from
        view.key('Escape');
        expect(view.store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(view.game);
        // Shift+1 from the floor presses page 2's first cell: the ninth stack, not the first
        const pressed = vi.spyOn(view.overlay as unknown as { onQuickSlot(slot: number, bagIndex: number): void }, 'onQuickSlot');
        pressed.mockImplementation(() => undefined);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '!', code: 'Digit1', shiftKey: true, bubbles: true, cancelable: true }));
        expect(pressed).toHaveBeenCalledWith(0, 8);
    });
});
