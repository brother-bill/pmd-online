import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { COLOSSEUM_RENDERER_STORAGE_KEY } from '../../../shared/config/colosseum-3d.config';
import { COLOSSEUM_3D_AVAILABLE, Colosseum3dViewService, type Colosseum3dSource } from './colosseum-3d-view.service';

const source = (): Colosseum3dSource => ({
    scene: {} as Colosseum3dSource['scene'],
    layout: () => null,
    fighter: () => null,
    aim: () => null,
    cheer: () => null,
    crowd: () => null,
});

function make(capable = true): Colosseum3dViewService {
    TestBed.configureTestingModule({ providers: [{ provide: COLOSSEUM_3D_AVAILABLE, useValue: () => capable }] });
    return TestBed.inject(Colosseum3dViewService);
}

describe('Colosseum3dViewService', () => {
    it('shows 2D until the player picks 3D, then remembers the pick', () => {
        const view = make();
        view.attachScene(source());
        TestBed.tick();
        expect(view.showing()).toBe('2d');
        view.toggle();
        TestBed.tick();
        expect(view.showing()).toBe('3d');
        expect(localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY)).toBe('3d');
        view.toggle();
        TestBed.tick();
        expect(view.showing()).toBe('2d');
        expect(localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY)).toBe('2d');
    });

    it('opens 3D on entering the arena when 3D was the last pick', () => {
        localStorage.setItem(COLOSSEUM_RENDERER_STORAGE_KEY, '3d');
        const view = make();
        expect(view.isOpen()).toBe(false);
        const detach = view.attachScene(source());
        TestBed.tick();
        expect(view.isOpen()).toBe(true);
        detach();
        TestBed.tick();
        expect(view.isOpen()).toBe(false);
        // Leaving is not a choice: the pick stays.
        expect(view.choice()).toBe('3d');
    });

    it('never opens on a device that cannot draw it, and the toggle does nothing', () => {
        localStorage.setItem(COLOSSEUM_RENDERER_STORAGE_KEY, '3d');
        const view = make(false);
        view.attachScene(source());
        TestBed.tick();
        expect(view.capable()).toBe(false);
        expect(view.isOpen()).toBe(false);
        view.toggle();
        expect(view.choice()).toBe('3d');
    });

    it('drops to 2D for the visit on a lost context, storing nothing, until toggled back', () => {
        const view = make();
        view.attachScene(source());
        view.setChoice('3d');
        TestBed.tick();
        expect(view.isOpen()).toBe(true);
        view.contextLost();
        TestBed.tick();
        expect(view.isOpen()).toBe(false);
        expect(view.interrupted()).toBe(true);
        expect(localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY)).toBe('3d');
        view.toggle();
        TestBed.tick();
        // On screen was 2D, so the toggle asks for 3D again.
        expect(view.isOpen()).toBe(true);
        expect(view.interrupted()).toBe(false);
    });

    it('a stale detach from an earlier visit does not close the new one', () => {
        localStorage.setItem(COLOSSEUM_RENDERER_STORAGE_KEY, '3d');
        const view = make();
        const first = view.attachScene(source());
        view.attachScene(source());
        first();
        TestBed.tick();
        expect(view.isOpen()).toBe(true);
    });
});
