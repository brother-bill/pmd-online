import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../shared/enums/scenes';
import { SceneService } from '../scene/scene.service';
import { TouchDeckService } from './touch-deck.service';
import { TouchDeviceService } from './touch-device.service';
import { NOTCH_SIDE_ATTR, UPRIGHT_ROW_ATTR, UprightLayoutService } from './upright-layout.service';

describe('UprightLayoutService', () => {
    const portrait = signal(true);
    const scene = signal<string>(Scenes.Dungeon);
    const deck = signal(true);
    /** What `100svh` measures: the window with the browser's bars showing. */
    let small = 780;
    const row = () => document.documentElement.getAttribute(UPRIGHT_ROW_ATTR);

    beforeEach(() => {
        portrait.set(true);
        scene.set(Scenes.Dungeon);
        deck.set(true);
        small = 780;
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => small);
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(393);
        TestBed.configureTestingModule({
            providers: [
                { provide: TouchDeviceService, useValue: { isPortraitTouch: portrait } },
                { provide: TouchDeckService, useValue: { shown: deck } },
                { provide: SceneService, useValue: { currentScene: () => ({ scene: { key: scene() } }) } },
            ],
        });
    });

    afterEach(() => vi.restoreAllMocks());

    const start = () => {
        const service = TestBed.inject(UprightLayoutService);
        service.start();
        TestBed.tick();
        return service;
    };

    it('says nothing and marks nothing on a screen that is not a phone held upright', () => {
        portrait.set(false);
        const service = start();
        expect([service.plan(), service.sideways(), service.stableScreen(), row()]).toEqual([null, null, null, null]);
    });

    it('marks where the low row stands, floor and town, and lets go when the phone is turned', () => {
        const service = start();
        expect(service.plan()).toMatchObject({ rowLow: true, grows: true });
        expect(row()).toBe('floor');
        scene.set(Scenes.HubWorld);
        TestBed.tick();
        expect(row()).toBe('town');
        deck.set(false);
        TestBed.tick();
        expect(row()).toBeNull();
        scene.set(Scenes.Dungeon);
        portrait.set(false);
        TestBed.tick();
        expect([service.plan(), row()]).toEqual([null, null]);
    });

    it('does not move when the address bar hides: the window grows, the small viewport does not', () => {
        scene.set(Scenes.HubWorld);
        small = 700;
        const service = start();
        const before = [service.plan(), service.stableScreen(), service.sideways()];
        expect(service.plan()?.rowLow).toBe(false);
        vi.stubGlobal('innerHeight', 760);
        window.dispatchEvent(new Event('resize'));
        TestBed.tick();
        expect([service.plan(), service.stableScreen(), service.sideways()]).toEqual(before);
        vi.unstubAllGlobals();
    });

    it('follows a small viewport that settles after the window has said it was resized', () => {
        const watched: { element: Element; settle: () => void }[] = [];
        vi.stubGlobal('ResizeObserver', class {
            constructor(private readonly callback: () => void) {}
            observe(element: Element) { watched.push({ element, settle: this.callback }); }
            disconnect() { watched.length = 0; }
        });
        small = 664;
        const service = start();
        window.dispatchEvent(new Event('resize'));
        TestBed.tick();
        expect(service.stableScreen()?.height).toBe(664);
        small = 760;
        for (const { settle } of watched) settle();
        TestBed.tick();
        expect(service.stableScreen()?.height).toBe(760);
        vi.unstubAllGlobals();
    });

    it('says which side the notch is on, and nothing upright', () => {
        const at = (orientation: number | undefined) => {
            Object.defineProperty(window, 'orientation', { configurable: true, value: orientation });
            window.dispatchEvent(new Event('orientationchange'));
            return document.documentElement.getAttribute(NOTCH_SIDE_ATTR);
        };
        TestBed.inject(UprightLayoutService).start();
        expect(at(90)).toBe('left');
        expect(at(-90)).toBe('right');
        expect(at(0)).toBeNull();
        expect(at(undefined)).toBeNull();
        at(90);
        TestBed.resetTestingModule();
        expect(document.documentElement.getAttribute(NOTCH_SIDE_ATTR)).toBeNull();
        Reflect.deleteProperty(window, 'orientation');
    });
});
