import { TestBed } from '@angular/core/testing';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import type { FloatingPanelId } from '../../../../core/services/ui-settings/panel-prefs';
import { cafeSlipPlace, OrdersPanel } from './orders-panel';

/**
 * The café's order slips as a panel the player moves, sizes and folds
 * (owner, 2026-12-25), on the chat's geometry, placement and drag.
 */
describe('OrdersPanel', () => {
    const VIEW = { width: 390, height: 844 };
    let settings: UiSettingsService;
    let made: HTMLElement[] = [];
    const said: string[] = [];

    function box(rect: { left: number; top: number; width: number; height: number }, own = { width: rect.width, height: rect.height }): HTMLElement {
        const el = document.body.appendChild(document.createElement('div'));
        el.style.fontSize = '10px';
        el.getBoundingClientRect = () => new DOMRect(rect.left, rect.top, rect.width, rect.height);
        for (const [key, value] of Object.entries({ offsetWidth: own.width, offsetHeight: own.height, clientHeight: own.height })) {
            Object.defineProperty(el, key, { value });
        }
        made.push(el);
        return el;
    }

    beforeEach(() => {
        localStorage.removeItem('pmd:ui-settings');
        vi.stubGlobal('innerWidth', VIEW.width);
        vi.stubGlobal('innerHeight', VIEW.height);
        settings = TestBed.inject(UiSettingsService);
        said.length = 0;
    });
    afterEach(() => {
        for (const el of made) el.remove();
        made = [];
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:ui-settings');
    });

    /** An open slip on an upright phone: the room is the canvas's 390x600, under a 104px bar. */
    function slip(id: () => FloatingPanelId = () => 'cafe-upright') {
        const room = box({ left: 0, top: 0, width: 390, height: 600 });
        const panel = box({ left: 6, top: 474, width: 220, height: 120 });
        const content = box({ left: 6, top: 474, width: 220, height: 120 });
        return new OrdersPanel({
            settings,
            document,
            id,
            panel: () => panel,
            content: () => content,
            room: () => room,
            clearTop: () => 104,
            min: { widthEm: 12, heightEm: 2 },
            margin: 4,
            place: (bounds, height, emPx) => cafeSlipPlace(bounds, height, emPx, true),
            say: key => said.push(key),
        });
    }

    it('opens at the foot of the room, over the floor', () => {
        const panel = slip();
        panel.solve();
        expect(panel.style()).toEqual({ left: '6px', top: '474px', width: '220px', 'min-height': '120px' });
        panel.destroy();
    });

    it('a drag moves it, is saved for this place only, and never goes under the bar or off the room', () => {
        const panel = slip();
        panel.solve();
        panel.dragStart('move');
        panel.dragMove({ dx: 60, dy: -100 }, true);
        expect(panel.style()).toMatchObject({ left: '66px', top: '374px' });
        panel.dragMove({ dx: 900, dy: -900 }, true);
        panel.dragEnd({ committed: true });
        expect(panel.style()).toMatchObject({ left: '170px', top: '104px' });
        expect(said).toEqual(['story.restaurant.hud.slips.moved']);
        expect(settings.panel('cafe-upright').layout).toBeDefined();
        expect(settings.panel('cafe-sideways').layout).toBeUndefined();
        panel.destroy();
    });

    it('folds and unfolds in place once it has been moved, and a folded one keeps the height it opens to', () => {
        const room = box({ left: 0, top: 0, width: 390, height: 780 }, { width: 390, height: 780 });
        const at = { left: 8, top: 160, width: 184, height: 400 };
        const column = box(at);
        const lines = box({ left: 8, top: 160, width: 184, height: 150 });
        const draw = (panel: OrdersPanel) => {
            const style = panel.style()!;
            at.left = Number.parseFloat(style['left']);
            at.top = Number.parseFloat(style['top']);
            column.getBoundingClientRect = () => new DOMRect(at.left, at.top, 184, style['height'] ? Number.parseFloat(style['height']) : 150);
        };
        const panel: OrdersPanel = new OrdersPanel({
            settings,
            document,
            id: () => 'cafe-rail',
            panel: () => column,
            content: () => (panel.folded() ? lines : null),
            room: () => room,
            clearTop: () => 152,
            fullHeightEm: () => 40,
            min: { widthEm: 11.5, heightEm: 14 },
            margin: 4,
            say: key => said.push(key),
        });
        panel.dragStart('move');
        panel.dragMove({ dx: 100, dy: 60 }, true);
        panel.dragEnd({ committed: true });
        expect(panel.style()).toEqual({ left: '108px', top: '220px', width: '184px', height: '400px' });
        draw(panel);
        panel.toggleFold();
        panel.solve();
        expect(panel.style()).toEqual({ left: '108px', top: '220px', width: '184px' });
        draw(panel);
        // Folded it goes where the whole column would not fit.
        panel.dragStart('move');
        panel.dragMove({ dx: 0, dy: 400 }, true);
        panel.dragEnd({ committed: true });
        expect(panel.style()).toMatchObject({ top: '620px' });
        expect(settings.panel('cafe-rail').layout?.heightEm).toBe(40);
        draw(panel);
        panel.toggleFold();
        panel.solve();
        expect(panel.style()).toMatchObject({ height: '400px', top: '380px' });
        panel.destroy();
    });

    it('counts every arrow press that comes before the last one is drawn', () => {
        // The panel's box stays where it was drawn first: nothing renders between the presses.
        const panel = slip();
        panel.solve();
        const press = (kind: 'move' | 'resize', dx: number, dy: number) => {
            panel.dragStart(kind);
            panel.dragMove({ dx, dy }, false);
            panel.dragEnd({ committed: true });
        };
        press('move', 16, 0);
        press('move', 16, 0);
        press('move', 0, -64);
        press('resize', 32, 0);
        press('resize', 0, -16);
        expect(panel.style()).toEqual({ left: '38px', top: '394px', width: '252px', 'min-height': '136px' });
        panel.destroy();
    });

    it('a drag taken back leaves it where it was', () => {
        const panel = slip();
        panel.solve();
        panel.dragStart('move');
        panel.dragMove({ dx: 60, dy: -100 }, false);
        panel.dragEnd({ committed: false });
        expect(panel.style()).toMatchObject({ left: '6px', top: '474px' });
        expect(said).toEqual(['story.restaurant.hud.slips.restored']);
        expect(settings.panelsChosen()).toBe(false);
        panel.destroy();
    });

    it('is never sized smaller than what it holds, or wider than the room', () => {
        const panel = slip();
        panel.solve();
        panel.dragStart('resize');
        panel.dragMove({ dx: -900, dy: 900 }, true);
        expect(panel.style()).toMatchObject({ width: '120px', 'min-height': '120px' });
        panel.dragMove({ dx: 900, dy: 0 }, true);
        expect(panel.style()).toMatchObject({ width: '384px' });
        panel.dragEnd({ committed: true });
        expect(said).toEqual(['story.restaurant.hud.slips.resized']);
        panel.destroy();
    });

    it('stands clear of a marked HUD piece, and returns when it goes', () => {
        const stick = box({ left: 0, top: 440, width: 130, height: 160 });
        stick.setAttribute('data-hud-obstacle', '');
        const panel = slip();
        panel.solve();
        const at = panel.style()!;
        const left = Number.parseFloat(at['left']);
        const top = Number.parseFloat(at['top']);
        expect(left >= 134 || top + 120 <= 436, JSON.stringify(at)).toBe(true);
        stick.remove();
        panel.solve();
        expect(panel.style()).toMatchObject({ left: '6px', top: '474px' });
        panel.destroy();
    });

    it('on a computer writes the design box’s own px, whatever it is scaled by', () => {
        const room = box({ left: 0, top: 0, width: 390, height: 780 }, { width: 780, height: 1560 });
        const column = box({ left: 4, top: 78, width: 92, height: 300 }, { width: 184, height: 600 });
        const panel = new OrdersPanel({
            settings,
            document,
            id: () => 'cafe-rail',
            panel: () => column,
            room: () => room,
            clearTop: () => 152,
            min: { widthEm: 11.5, heightEm: 14 },
            margin: 4,
            say: key => said.push(key),
        });
        panel.solve();
        expect(panel.style(), 'its stylesheet places it until it is moved').toBeNull();
        panel.dragStart('move');
        panel.dragMove({ dx: 100, dy: 50 }, true);
        panel.dragEnd({ committed: true });
        expect(panel.style()).toEqual({ left: '208px', top: '256px', width: '184px', height: '600px' });
        settings.resetPanels();
        panel.solve();
        expect(panel.style()).toBeNull();
        panel.destroy();
    });
});

describe('cafeSlipPlace: over floor, not over the crates and the stoves', () => {
    it('upright, along the foot of the room, under the chef in its middle', () => {
        const at = cafeSlipPlace({ left: 0, top: 104, right: 390, bottom: 600 }, 150, 12, true);
        expect(at).toEqual({ left: 6, right: 270, top: 444, bottom: 594 });
        expect(at.top).toBeGreaterThan(300 + 40);
    });

    it('on its side, right of the stick, left of the chef and above START', () => {
        const at = cafeSlipPlace({ left: 0, top: 56, right: 844, bottom: 390 }, 150, 12, false);
        expect(at.left).toBeGreaterThan(140);
        expect(at.right).toBeLessThan(422 - 20);
        expect(at.bottom).toBe(328);
    });
});
