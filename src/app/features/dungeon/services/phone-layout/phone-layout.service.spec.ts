import { afterEach, describe, expect, it } from 'vitest';
import { FloorWaitService } from '../floor-wait/floor-wait.service';
import { LibToolTipDirective } from '@singularity/ngx-ui';
import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { DungeonTurnStore } from '../../lib/turn-system';
import { DungeonHudOverlayComponent } from '../../ui/hud/dungeon-hud-overlay.component';
import { UprightLayoutService } from '../../../../core/services/touch-device/upright-layout.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { PORTRAIT_QUERY, PhoneLayoutService } from './phone-layout.service';
import { TranslationService } from '@singularity/ngx-utils';

/**
 * Owner playtest 2026-10-07, a 480x320 phone on the Bidoof scene: the HUD's
 * corners covered half the canvas's height and the story box most of the
 * rest. A phone folds the corners while a scene is scripted; anywhere else
 * they stay, and they come back the moment the scene ends.
 */
describe('PhoneLayoutService', () => {
    function setup(phone: boolean) {
        const media = new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: phone });
        // The HUD overlay speaks through TranslationService (doc 69 §6.1)
        TestBed.configureTestingModule({
            providers: [media.provider(), { provide: TranslationService, useValue: { instant: (key: string) => key } }],
        });
        const store = TestBed.inject(DungeonTurnStore);
        return { media, store, layout: TestBed.inject(PhoneLayoutService) };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('is sideways only for a touch phone on its side: not upright, not a tablet, not a small desktop window', () => {
        const at = (phone: boolean, portrait: boolean, touch: boolean) => {
            TestBed.resetTestingModule();
            const media = new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: phone, [PORTRAIT_QUERY]: portrait });
            TestBed.configureTestingModule({
                providers: [media.provider(), { provide: TouchDeviceService, useValue: { isTouchDevice: signal(touch), isPortraitTouch: signal(touch && portrait) } }],
            });
            return TestBed.inject(PhoneLayoutService).sideways();
        };
        expect(at(true, false, true)).toBe(true);
        expect(at(true, true, true), 'upright').toBe(false);
        expect(at(false, false, true), 'tablet').toBe(false);
        expect(at(true, false, false), 'small window').toBe(false);
    });

    /** The layout on a floor, its picture `width` CSS px wide and its design box `box`. */
    function drawnAt(at: { width: number; box?: [number, number]; queries?: Record<string, boolean>; touch?: boolean; on?: string }) {
        TestBed.resetTestingModule();
        const queries = at.queries ?? {};
        const touch = at.touch ?? false;
        TestBed.configureTestingModule({
            providers: [
                new FakeMediaMatcher(queries).provider(),
                { provide: TouchDeviceService, useValue: { isTouchDevice: signal(touch), isPortraitTouch: signal(touch && (queries[PORTRAIT_QUERY] ?? false)) } },
                { provide: DEV_TOOLS, useValue: { isOn: (id: string) => id === at.on } },
            ],
        });
        TestBed.inject(DungeonTurnStore).startDungeon();
        const layout = TestBed.inject(PhoneLayoutService);
        const [width, height] = at.box ?? [1920, 1080];
        layout.setHudBox({ width, height }, at.width);
        return layout;
    }
    const UPRIGHT = { [UI_PHONE_LAYOUT_QUERY]: true, [PORTRAIT_QUERY]: true };

    it('shapes the bar by the room there is, not by the device (owner 2026-12-27)', () => {
        expect(drawnAt({ width: 1920 }).barShape()).toBe('roomy');
        expect(drawnAt({ width: 1920, box: [1280, 720] }).barShape(), 'larger text').toBe('cards');
        const phone = drawnAt({ width: 393, box: [1000, 562], queries: UPRIGHT, touch: true });
        const pc = drawnAt({ width: 700, box: [1615, 909] });
        expect([phone.barShape(), pc.barShape()]).toEqual(['row', 'row']);
        // The same window, made bigger again and dragged about the edge
        const shape = (width: number) => { pc.setHudBox({ width: 1920, height: 1080 }, width); return pc.barShape(); };
        expect([730, 743, 744, 730, 719].map(shape)).toEqual(['row', 'row', 'roomy', 'roomy', 'row']);
    });

    it('takes the player\'s layout of the HUD on a computer at normal text only (doc 116 §5)', () => {
        const settings = () => TestBed.inject(UiSettingsService);
        const computer = drawnAt({ width: 1920 });
        expect(computer.hudArrangeable()).toBe(true);
        settings().setScale(1.5);
        expect(computer.hudArrangeable(), 'text over normal').toBe(false);
        settings().setScale(0.75);
        expect(computer.hudArrangeable(), 'smaller text').toBe(true);
        settings().setScale(1);
        expect(drawnAt({ width: 700, box: [1615, 909] }).hudArrangeable(), 'the slim bar').toBe(false);
        expect(drawnAt({ width: 393, box: [1000, 562], queries: UPRIGHT, touch: true }).hudArrangeable(), 'a phone').toBe(false);
        expect(drawnAt({ width: 844, queries: { [UI_PHONE_LAYOUT_QUERY]: true }, touch: true }).hudArrangeable(), 'a phone on its side').toBe(false);
        // A tablet: with its touch buttons up, and with them hidden.
        const tablet = drawnAt({ width: 1180, touch: true });
        settings().setOnScreenControls('always');
        expect(tablet.hudArrangeable(), 'touch buttons up').toBe(false);
        settings().setTouchButtonsHidden(true);
        expect(tablet.hudArrangeable(), 'touch buttons hidden').toBe(true);
        settings().setTouchButtonsHidden(false);
        settings().setOnScreenControls('auto');
    });

    it('is a phone held upright until the HUD has measured itself', () => {
        expect(drawnAt({ width: 0, queries: UPRIGHT, touch: true }).barShape()).toBe('row');
        expect(drawnAt({ width: 0 }).barShape()).toBe('roomy');
    });

    it('stands a log the player put in the corner beside the bar while it fits there, and keeps what they chose', () => {
        const layout = drawnAt({ width: 1366, box: [1280, 720] });
        const settings = TestBed.inject(UiSettingsService);
        const place = () => [layout.logBesideBar(), layout.logOverBar(), layout.logSnug()];
        const chosen = { x: 0, y: 1, widthEm: 8, heightEm: 10 };
        layout.setLogRoom({ px: 260, emPx: 25 });
        settings.setChatLayout(chosen);
        expect(place(), 'moved somewhere else').toEqual([false, true, true]);
        settings.setChatLayout({ ...chosen, corner: true });
        expect(place()).toEqual([true, false, false]);
        layout.setLogRoom({ px: 190, emPx: 25 });
        expect(place(), 'the room is gone').toEqual([false, true, true]);
        layout.setLogRoom({ px: 260, emPx: 25 });
        expect(place(), 'and back').toEqual([true, false, false]);
        expect(settings.chatLayout()).toEqual({ ...chosen, corner: true });
        settings.resetChatLayout();
        expect(place()).toEqual([false, true, true]);
        localStorage.removeItem('pmd:ui-settings');
    });

    it('rests the log on the bar wherever that is short of room, but not where it has a band of its own', () => {
        expect(drawnAt({ width: 1366, box: [1280, 720] }).logOverBar()).toBe(true);
        expect(drawnAt({ width: 700, box: [1615, 909] }).logOverBar()).toBe(true);
        expect(drawnAt({ width: 1920 }).logOverBar()).toBe(false);
        const phone = drawnAt({ width: 393, box: [1000, 562], queries: UPRIGHT, touch: true });
        expect(phone.logOverBar(), 'under the picture').toBe(false);
        expect(phone.faceInMenu()).toBe(true);
    });

    it('leaves a touch phone on its side its own layout', () => {
        const sideways = { width: 844, box: [1948, 900] as [number, number], queries: { [UI_PHONE_LAYOUT_QUERY]: true }, touch: true };
        expect(drawnAt(sideways).barShape()).toBeNull();
    });

    it('folds the HUD on a phone, on a floor, while a scene is scripted — and only then', () => {
        const { media, store, layout } = setup(true);
        expect(layout.phone()).toBe(true);
        expect(layout.hudFolded()).toBe(false);

        store.startDungeon();
        expect(layout.hudFolded()).toBe(false);
        store.setCutsceneActive(true);
        expect(layout.hudFolded()).toBe(true);

        // A phone turned into a tablet's size mid-scene gets its HUD back.
        media.set(UI_PHONE_LAYOUT_QUERY, false);
        expect(layout.hudFolded()).toBe(false);
        media.set(UI_PHONE_LAYOUT_QUERY, true);

        store.setCutsceneActive(false);
        expect(layout.hudFolded()).toBe(false);
    });

    it('is snug on a floor whose HUD box is small, never on a phone or off a floor (#7763)', () => {
        const { media, store, layout } = setup(false);
        layout.setHudBox({ width: 960, height: 540 });
        expect(layout.snug(), 'off a floor').toBe(false);
        store.startDungeon();
        expect(layout.snug()).toBe(true);
        media.set(UI_PHONE_LAYOUT_QUERY, true);
        expect(layout.snug(), 'a phone').toBe(false);
        media.set(UI_PHONE_LAYOUT_QUERY, false);
        layout.setHudBox({ width: 1920, height: 1080 });
        expect(layout.snug(), 'the normal text size').toBe(false);
    });

    it('puts the log away for the item wheel only where the HUD is snug (#7763)', () => {
        const { store, layout } = setup(false);
        store.startDungeon();
        layout.setHudBox({ width: 1920, height: 1080 });
        layout.setItemWheelUp(true);
        expect(layout.logAway(), 'the normal text size').toBe(false);
        layout.setHudBox({ width: 960, height: 540 });
        expect(layout.logAway()).toBe(true);
        layout.setItemWheelUp(false);
        expect(layout.logAway()).toBe(false);
    });

    it('puts the resting log away for the waiting screen only at its last fold', () => {
        const { layout } = setup(true);
        const { fold } = TestBed.inject(FloorWaitService);
        expect(layout.logUnderWait()).toBe(false);
        fold.set(1);
        expect(layout.logUnderWait()).toBe(false);
        fold.set(2);
        expect(layout.logUnderWait()).toBe(true);
    });

    it('never folds it off a phone', () => {
        const { store, layout } = setup(false);
        store.startDungeon();
        store.setCutsceneActive(true);
        expect(layout.hudFolded()).toBe(false);
    });

    it('is what the HUD overlay folds its bottom bar (the leader), map and team rail on', () => {
        TestBed.overrideComponent(DungeonHudOverlayComponent, {
            set: { imports: [LibToolTipDirective], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        const { store } = setup(true);
        const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
        store.startDungeon();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const folded = () =>
            ['.bar-slot', '.map-slot', '.party-region'].map(sel =>
                host.querySelector(sel)!.classList.contains('folded'),
            );
        expect(folded()).toEqual([false, false, false]);

        store.setCutsceneActive(true);
        fixture.detectChanges();
        expect(folded()).toEqual([true, true, true]);

        store.setCutsceneActive(false);
        fixture.detectChanges();
        expect(folded()).toEqual([false, false, false]);
    });

    /**
     * Owner 2026-12-09: on a phone the log could end up over the minimap,
     * which made the screen look broken. Where it rests is this service's
     * one answer, and a phone never lets the player move it.
     */
    describe('chatLogPlacement', () => {
        function placementSetup(opts: { phone: boolean; touch: boolean; portrait: boolean }) {
            const touch = { isTouchDevice: signal(opts.touch), isPortraitTouch: signal(opts.touch && opts.portrait) };
            const media = new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: opts.phone });
            TestBed.configureTestingModule({
                providers: [media.provider(), { provide: TouchDeviceService, useValue: touch }],
            });
            // The touch buttons on screen, whatever the last input was.
            const settings = TestBed.inject(UiSettingsService);
            settings.setOnScreenControls('always');
            return { settings, touch, store: TestBed.inject(DungeonTurnStore), layout: TestBed.inject(PhoneLayoutService) };
        }

        it('rests in the desktop corner, in town and on a floor, where it may be moved', () => {
            const { store, layout } = placementSetup({ phone: false, touch: false, portrait: false });
            expect(layout.chatLogPlacement()).toBe('corner');
            expect(layout.chatLogMovable()).toBe(true);
            store.startDungeon();
            expect(layout.chatLogPlacement()).toBe('corner');
            expect(layout.chatLogMovable()).toBe(true);
        });

        it('stays under the canvas on a phone held upright (360x740, 390x844), on a floor too', () => {
            const { store, layout } = placementSetup({ phone: true, touch: true, portrait: true });
            expect(layout.chatLogPlacement()).toBe('under-canvas');
            store.startDungeon();
            expect(layout.chatLogPlacement()).toBe('under-canvas');
            expect(layout.chatLogMovable()).toBe(false);
        });

        it('rests on the picture on a floor of a phone held upright, never moved, and under the canvas in town (owner 2026-12-27)', () => {
            const plan = signal<{ place: string } | null>({ place: 'floor' });
            TestBed.overrideProvider(UprightLayoutService, { useValue: { plan } });
            const { layout } = placementSetup({ phone: true, touch: true, portrait: true });
            expect(layout.chatLogPlacement()).toBe('picture');
            expect(layout.chatLogMovable()).toBe(false);
            plan.set({ place: 'town' });
            expect(layout.chatLogPlacement()).toBe('under-canvas');
        });

        it('takes the top left on a phone on its side with its buttons up, in town and on a floor (owner 2026-12-23)', () => {
            const { store, layout } = placementSetup({ phone: true, touch: true, portrait: false });
            expect(layout.chatLogPlacement()).toBe('left');
            store.startDungeon();
            expect(layout.chatLogPlacement()).toBe('left');
            expect(layout.chatLogMovable()).toBe(false);
        });

        it('rests bottom left while the touch buttons are hidden, in town and on a floor, and moves on a tablet', () => {
            const { settings, touch, store, layout } = placementSetup({ phone: false, touch: true, portrait: false });
            expect(layout.chatLogMovable(), 'the buttons up').toBe(false);
            settings.setTouchButtonsHidden(true);
            expect(layout.chatLogPlacement()).toBe('corner');
            expect(layout.chatLogMovable()).toBe(true);
            store.startDungeon();
            expect(layout.chatLogPlacement()).toBe('corner');
            // Upright nothing changes: the deck had a band of its own.
            touch.isPortraitTouch.set(true);
            expect(layout.chatLogPlacement()).toBe('under-canvas');
            expect(layout.chatLogMovable()).toBe(false);
        });

        it('rests bottom left on a phone on its side too, where it is never moved', () => {
            const { settings, layout } = placementSetup({ phone: true, touch: true, portrait: false });
            settings.setTouchButtonsHidden(true);
            expect(layout.chatLogPlacement()).toBe('corner');
            expect(layout.chatLogMovable()).toBe(false);
        });

        it('follows a rotation: upright under the canvas, sideways on the left', () => {
            const { touch, store, layout } = placementSetup({ phone: true, touch: true, portrait: true });
            store.startDungeon();
            expect(layout.chatLogPlacement()).toBe('under-canvas');
            touch.isPortraitTouch.set(false);
            expect(layout.chatLogPlacement()).toBe('left');
            touch.isPortraitTouch.set(true);
            expect(layout.chatLogPlacement()).toBe('under-canvas');
        });

        it('never lets a phone-sized desktop window move the log either', () => {
            const { layout } = placementSetup({ phone: true, touch: false, portrait: false });
            expect(layout.chatLogPlacement()).toBe('corner');
            expect(layout.chatLogMovable()).toBe(false);
        });
    });
});
