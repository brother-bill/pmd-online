import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../shared/enums/scenes';
import type { DevToolToggle } from '../dev-state/dev-tool-toggles';
import { DEV_TOOLS } from '../dev-state/dev-tools';
import { SceneService } from '../scene/scene.service';
import { TouchDeckService } from './touch-deck.service';
import { TouchDeviceService } from './touch-device.service';
import { UPRIGHT_ROW_ATTR, UprightLayoutService } from './upright-layout.service';

describe('UprightLayoutService', () => {
    const on = signal<DevToolToggle | null>(null);
    const portrait = signal(true);
    const scene = signal<string>(Scenes.Dungeon);
    const deck = signal(true);
    /** What `100svh` measures: the window with the browser's bars showing. */
    let small = 780;
    const row = () => document.documentElement.getAttribute(UPRIGHT_ROW_ATTR);

    beforeEach(() => {
        on.set(null);
        portrait.set(true);
        scene.set(Scenes.Dungeon);
        deck.set(true);
        small = 780;
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => small);
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(393);
        TestBed.configureTestingModule({
            providers: [
                { provide: DEV_TOOLS, useValue: { isOn: (id: DevToolToggle) => on() === id } },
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

    it('says nothing and marks nothing until a switch is on', () => {
        const service = start();
        expect([service.plan(), service.sideways(), service.stableScreen(), row()]).toEqual([null, null, null, null]);
    });

    it('marks where the low row stands, floor and town, and lets go when the phone is turned', () => {
        const service = start();
        on.set('uprightB');
        TestBed.tick();
        expect(service.plan()).toMatchObject({ option: 'b', rowLow: true });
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
        small = 700;
        const service = start();
        on.set('uprightA');
        TestBed.tick();
        const before = [service.plan(), service.stableScreen(), service.sideways()];
        expect(service.plan()?.rowLow).toBe(false);
        vi.stubGlobal('innerHeight', 760);
        window.dispatchEvent(new Event('resize'));
        TestBed.tick();
        expect([service.plan(), service.stableScreen(), service.sideways()]).toEqual(before);
        vi.unstubAllGlobals();
    });
});
