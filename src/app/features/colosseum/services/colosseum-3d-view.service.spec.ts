import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COLOSSEUM_RENDERER_STORAGE_KEY } from '../config/colosseum-3d.config';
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
    it('opens 3D for a player who never chose, storing nothing until the toggle', () => {
        const view = make();
        expect(view.choice()).toBe('3d');
        view.attachScene(source());
        TestBed.tick();
        expect(view.showing()).toBe('3d');
        // The default is not a choice: nothing is written until a press.
        expect(localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY)).toBeNull();
        view.toggle();
        TestBed.tick();
        expect(view.showing()).toBe('2d');
        expect(localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY)).toBe('2d');
        view.toggle();
        TestBed.tick();
        expect(view.showing()).toBe('3d');
        expect(localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY)).toBe('3d');
    });

    it('a saved 2D pick wins over the default', () => {
        localStorage.setItem(COLOSSEUM_RENDERER_STORAGE_KEY, '2d');
        const view = make();
        expect(view.choice()).toBe('2d');
        view.attachScene(source());
        TestBed.tick();
        expect(view.isOpen()).toBe(false);
        expect(view.showing()).toBe('2d');
    });

    it('reads anything unrecognised in storage as the default', () => {
        localStorage.setItem(COLOSSEUM_RENDERER_STORAGE_KEY, 'webgpu');
        const view = make();
        expect(view.choice()).toBe('3d');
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

    it('clearing the choice is a device that never chose: 3D again, nothing stored', () => {
        localStorage.setItem(COLOSSEUM_RENDERER_STORAGE_KEY, '2d');
        const view = make();
        view.attachScene(source());
        TestBed.tick();
        expect(view.isOpen()).toBe(false);
        view.clearChoice();
        TestBed.tick();
        expect(view.choice()).toBe('3d');
        expect(view.isOpen()).toBe(true);
        expect(localStorage.getItem(COLOSSEUM_RENDERER_STORAGE_KEY)).toBeNull();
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

    describe('the device gate', () => {
        afterEach(() => {
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
        });

        it('stays off under save-data on a capable device: the Colosseum is an optional view', () => {
            const gl = { MAX_TEXTURE_SIZE: 0x0d33, getParameter: () => 4096, getExtension: () => null };
            vi.stubGlobal('WebGL2RenderingContext', class {});
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
            const available = TestBed.inject(COLOSSEUM_3D_AVAILABLE);
            expect(available()).toBe(true);
            vi.stubGlobal('navigator', { ...navigator, connection: { saveData: true } });
            expect(available()).toBe(false);
        });
    });
});
