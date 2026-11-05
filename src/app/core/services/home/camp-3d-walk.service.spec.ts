import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CAMP_3D_TERRAINS, isCamp3dTerrain } from '../../../shared/config/camp-3d-pilot.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { CAMP_3D_PILOT_TERRAINS, Camp3dWalkService } from './camp-3d-walk.service';
import type { PlotFacts, PlotFrame, PlotSceneSource } from './camp-3d-walk.service';
import { CAMP_RENDERER_STORAGE_KEY, CampRendererPreferenceService } from './camp-renderer-preference.service';
import { HOME_3D_DEVICE, type Home3dDeviceBlock } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from './home-renderer-preference.service';

function facts(terrainId: TerrainId = 'forest'): PlotFacts {
    return {
        terrainId,
        painting: { key: 'plot-forest-below', image: 'feature/district/forest.png', w: 480, h: 336 },
        yardOrigin: { x: 200, y: 120 },
        yard: null,
        house: null,
        sign: { x: 300, y: 200 },
    };
}

function source(terrainId: TerrainId = 'forest', frame: PlotFrame | null = null): PlotSceneSource {
    return { facts: () => facts(terrainId), frame: () => frame };
}

function setup(opts: { block?: Home3dDeviceBlock | null; pilot?: readonly TerrainId[]; enabled?: boolean } = {}) {
    // The 3D switch is `BALANCE.home3dEnabled || forced`; the balance flag is
    // on in this build, so the switch is held true here and its off side is
    // the overlay's own spec's to prove.

    const editorOpen = signal(false);
    const device = vi.fn(() => opts.block ?? null);
    TestBed.configureTestingModule({ providers: [
        { provide: HomeEditorStore, useValue: { open: editorOpen } },
        { provide: HOME_3D_DEVICE, useValue: device },
        { provide: CAMP_3D_PILOT_TERRAINS, useValue: opts.pilot ?? ['forest'] },
    ] });
    const walk = TestBed.inject(Camp3dWalkService);
    const overlay = TestBed.inject(Home3dOverlayService);
    overlay.setForced(opts.enabled ?? true);
    const preference = TestBed.inject(CampRendererPreferenceService);
    const flush = () => TestBed.tick();
    return { walk, overlay, preference, editorOpen, device, flush };
}

describe('the camp pilot list (ticket #3303)', () => {
    it('ships Forest (B3D-10), Cave Stop and Spring (2026-11-04), Snow, Garden, Cliff and Canyon (2026-11-05): every camp', () => {
        expect(CAMP_3D_TERRAINS).toEqual(['forest', 'cavestop', 'spring', 'snow', 'garden', 'cliff', 'canyon']);
        expect(isCamp3dTerrain('forest')).toBe(true);
        expect(isCamp3dTerrain('cavestop')).toBe(true);
        expect(isCamp3dTerrain('spring')).toBe(true);
        expect(isCamp3dTerrain('snow')).toBe(true);
        expect(isCamp3dTerrain('garden')).toBe(true);
        expect(isCamp3dTerrain('cliff')).toBe(true);
        expect(isCamp3dTerrain('canyon')).toBe(true);
        expect(isCamp3dTerrain('sacred-field')).toBe(false);
        expect(isCamp3dTerrain('forest', [])).toBe(false);
        expect(isCamp3dTerrain('canyon', ['forest'])).toBe(false);
    });

    it('is what the service reads by default: Forest is offered, and still opens nothing until chosen', () => {
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        TestBed.configureTestingModule({ providers: [
            { provide: HomeEditorStore, useValue: { open: signal(false) } },
            { provide: HOME_3D_DEVICE, useValue: () => null },
        ] });
        const walk = TestBed.inject(Camp3dWalkService);
        expect(walk.pilots('forest')).toBe(true);
        expect(walk.pilots('sacred-field')).toBe(false);
        TestBed.inject(Home3dOverlayService).setForced(true);
        walk.attachSource(source('forest'));
        TestBed.tick();
        expect(walk.offered()).toBe(true);
        expect(walk.isOpen()).toBe(false);
        TestBed.inject(CampRendererPreferenceService).setRenderer('3d');
        TestBed.tick();
        expect(walk.isOpen()).toBe(true);
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        TestBed.resetTestingModule();
    });
});

describe('Camp3dWalkService (ticket #3303)', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
    });
    afterEach(() => {
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
    });

    it('stays 2D by default: a source on a pilot camp opens nothing until the player chooses 3D', () => {
        const { walk, preference, flush, device } = setup();
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(device).toHaveBeenCalledTimes(1);
        expect(preference.choice()).toBeNull();
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it('shows with every term true, and closes when any one of them goes', () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '3d');
        const { walk, preference, editorOpen, flush } = setup();
        const detach = walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);

        editorOpen.set(true);
        flush();
        expect(walk.isOpen()).toBe(false);
        editorOpen.set(false);
        flush();
        expect(walk.isOpen()).toBe(true);

        preference.setRenderer('2d');
        flush();
        expect(walk.isOpen()).toBe(false);
        preference.setRenderer('3d');
        flush();
        expect(walk.isOpen()).toBe(true);

        detach();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.plotFacts()).toBeNull();
    });

    it('never shows on a camp outside the pilot, and its toggle stores nothing there', () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '3d');
        const { walk, preference, flush } = setup({ pilot: ['forest'] });
        walk.attachSource(source('canyon'));
        flush();
        expect(walk.isOpen()).toBe(false);
        preference.setRenderer('2d');
        walk.toggle();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(preference.renderer()).toBe('2d');
        // The same device, a pilot camp: up.
        walk.attachSource(source('forest'));
        preference.setRenderer('3d');
        flush();
        expect(walk.isOpen()).toBe(true);
    });

    it.each(['save-data', 'no-webgl'] as const)('stays in 2D when the device says %s, and the toggle is inert', block => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '3d');
        const { walk, preference, flush } = setup({ block });
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(false);
        walk.toggle();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(preference.renderer()).toBe('3d');
    });

    it('stays closed with no source attached, whatever is stored', () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '3d');
        const { walk, preference, flush } = setup();
        flush();
        expect(walk.isOpen()).toBe(false);
        walk.toggle();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(preference.choice()).toBe('3d');
    });

    it("reads the camp's own choice, never the room's", () => {
        localStorage.setItem(HOME_RENDERER_STORAGE_KEY, '3d');
        const { walk, flush } = setup();
        expect(TestBed.inject(HomeRendererPreferenceService).renderer()).toBe('3d');
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it('remembers both toggle directions under pmd:camp-renderer', () => {
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        walk.toggle();
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBe('3d');
        walk.toggle();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBe('2d');
        expect(preference.choice()).toBe('2d');
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it('the toggle is inert while the editor owns the yard', () => {
        const { walk, preference, editorOpen, flush } = setup();
        walk.attachSource(source());
        editorOpen.set(true);
        flush();
        walk.toggle();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(preference.choice()).toBeNull();
    });

    it('the walk chip\'s "2D view" is stored and closes the view', () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '3d');
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
        walk.to2d();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBe('2d');
        expect(preference.choice()).toBe('2d');
    });

    it('a lost context closes the view for the visit with an alert, and stores nothing', () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '3d');
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        walk.contextLost();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.interrupted()).toBe(true);
        expect(preference.choice()).toBe('3d');
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBe('3d');
        walk.dismissInterruption();
        flush();
        expect(walk.interrupted()).toBe(false);
        expect(walk.isOpen()).toBe(false);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBe('3d');
    });

    it('a lost context with no stored choice stores none either, and the next plot visit may be 3D again', async () => {
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        walk.toggle();
        flush();
        expect(walk.isOpen()).toBe(true);
        preference.clearChoice();
        flush();
        expect(walk.isOpen()).toBe(false);
        // Choose 3D again without storing: not possible, so store it, then lose the context.
        preference.setRenderer('3d');
        flush();
        walk.contextLost();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBe('3d');
        await walk.leavePlot();
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
    });

    it('after a lost context the toggle leads to 3D, the view not on screen', () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '3d');
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        walk.contextLost();
        flush();
        walk.toggle();
        flush();
        expect(preference.choice()).toBe('3d');
        expect(walk.interrupted()).toBe(false);
        expect(walk.isOpen()).toBe(true);
    });

    it('leavePlot drops the source and waits for the mounted renderer to dispose', async () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '3d');
        const { walk, flush } = setup();
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
        const detach = walk.attach();
        const settled = vi.fn();
        const leaving = walk.leavePlot().then(settled);
        flush();
        await Promise.resolve();
        expect(walk.isOpen()).toBe(false);
        expect(walk.plotFacts()).toBeNull();
        expect(settled).not.toHaveBeenCalled();
        detach();
        await leaving;
        expect(settled).toHaveBeenCalledOnce();
    });

    it('leavePlot with nothing mounted resolves at once, and an old source cannot detach its replacement', async () => {
        const { walk, flush } = setup();
        const detachFirst = walk.attachSource(source('forest'));
        const second = source('forest');
        walk.attachSource(second);
        detachFirst();
        flush();
        expect(walk.plotFacts()?.terrainId).toBe('forest');
        await walk.leavePlot();
        expect(walk.plotFacts()).toBeNull();
        expect(walk.plotFrame()).toBeNull();
    });

    it('offers the camp in 3D exactly when the toggle would act: a pilot camp, a capable device, the switch on, the editor shut', () => {
        const { walk, overlay, editorOpen, flush } = setup();
        expect(walk.offered()).toBe(false);
        walk.attachSource(source('sacred-field'));
        flush();
        expect(walk.offered()).toBe(false);
        walk.attachSource(source('forest'));
        flush();
        expect(walk.offered()).toBe(true);
        editorOpen.set(true);
        expect(walk.offered()).toBe(false);
        editorOpen.set(false);
        overlay.setForced(false);
        // The balance flag ships on, so the switch stays on without the force.
        expect(walk.offered()).toBe(overlay.enabled());
        overlay.setForced(true);
        expect(walk.offered()).toBe(true);
    });

    it('is never offered on a device that cannot draw it', () => {
        const { walk, flush } = setup({ block: 'no-webgl' });
        walk.attachSource(source());
        flush();
        expect(walk.offered()).toBe(false);
    });

    it('the dock\'s "3D view (preview)" stores 3D and opens, and clears a lost context\'s hold', () => {
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        walk.to3d();
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBe('3d');
        walk.contextLost();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.interrupted()).toBe(true);
        walk.to3d();
        flush();
        expect(walk.interrupted()).toBe(false);
        expect(walk.isOpen()).toBe(true);
        expect(preference.choice()).toBe('3d');
    });

    it('the dock\'s "3D view (preview)" does nothing off the pilot or with the editor open', () => {
        const { walk, preference, editorOpen, flush } = setup();
        walk.attachSource(source('sacred-field'));
        flush();
        walk.to3d();
        flush();
        expect(preference.choice()).toBeNull();
        walk.attachSource(source('forest'));
        editorOpen.set(true);
        flush();
        walk.to3d();
        flush();
        expect(preference.choice()).toBeNull();
        expect(walk.isOpen()).toBe(false);
    });

    it('serves the facts and the frame the scene registered', () => {
        const frame: PlotFrame = {
            terrainId: 'forest',
            leader: { species: 'Pikachu', variant: {}, x: 1, y: 2, dir: 'down', moving: false, running: false, sitting: false },
            ghosts: [], residents: [], prompt: null, chat: [], pickups: [], stageActors: [],
            camera: { x: 0, y: 0, following: true },
        };
        const { walk } = setup();
        walk.attachSource(source('forest', frame));
        expect(walk.plotFacts()).toEqual(facts('forest'));
        expect(walk.plotFrame()).toBe(frame);
    });
});
