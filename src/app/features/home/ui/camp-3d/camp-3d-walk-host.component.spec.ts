import { signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { ModelPrefetchService } from '../../../../core/services/graphics/model-prefetch.service';
import { Camp3dWalkService, type PlotFacts } from '../../services/camp-3d-walk.service';
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { Camp3dWalkHostComponent } from './camp-3d-walk-host.component';

/**
 * The camp's 3D host (ticket #3303, B3D-10): the view behind one @defer
 * while the camp is in 3D, the dock's toggle both ways, and the lost
 * context's alert. The view itself is `camp-3d-view.component.spec.ts`'s.
 */

async function render() {
    const open = signal(true);
    const offered = signal(true);
    const interrupted = signal(false);
    const binding = signal('J');
    const walk = {
        isOpen: open,
        offered,
        interrupted,
        to2d: vi.fn(),
        to3d: vi.fn(),
        contextLost: vi.fn(),
        dismissInterruption: vi.fn(),
        fail: vi.fn(),
        viewReady: vi.fn(),
        plotFacts: vi.fn((): PlotFacts | null => FACTS),
    };
    const prefetch = { prefetch: vi.fn(async () => undefined) };
    const boundPrompt = vi.fn((label: string) => (binding() ? `[${binding()}] ${label}` : label));
    TestBed.configureTestingModule({
        imports: [Camp3dWalkHostComponent],
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: Camp3dWalkService, useValue: walk },
            { provide: InputDeviceService, useValue: { boundPrompt } },
            { provide: InputBindingsService, useValue: { keysFor: () => ['j'], bindings: signal({}) } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: ModelPrefetchService, useValue: prefetch },
        ],
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(Camp3dWalkHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, open, offered, interrupted, binding, boundPrompt, walk, el, prefetch, hudPanel: TestBed.inject(View3dHudPanelService) };
}

/** A camp with a house and a bench in its yard: the two slots worth fetching ahead. */
const FACTS: PlotFacts = {
    terrainId: 'forest',
    painting: { key: 'forest-below', image: 'feature/district/forest.png', w: 320, h: 320 },
    yardOrigin: { x: 96, y: 96 },
    yard: { id: 'exterior', w: 6, h: 6, placed: [{ instanceId: 'b1', furnitureId: 'bench', x: 0, y: 0, rot: 0, layer: 'object' }] },
    house: { structure: 'house', sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } },
    sign: null,
};

/** The game's one HUD dock, beside the host as phaser-game.component.html mounts it. */
function renderDock() {
    const fixture = TestBed.createComponent(HudDockComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, buttons: () => Array.from(el.querySelectorAll<HTMLButtonElement>('button')) };
}

describe('Camp3dWalkHostComponent (ticket #3303, B3D-10)', () => {
    let restoreMetadata: () => void;
    beforeAll(() => { restoreMetadata = skipDeferredMetadata(Camp3dWalkHostComponent); });
    afterAll(() => restoreMetadata());
    afterEach(() => TestBed.resetTestingModule());

    it('fetches the camp\'s models ahead at the video preset\'s tier while 2D offers 3D, and again when the tier changes', async () => {
        const { fixture, open, offered, prefetch } = await render();
        // In 3D the view asks for its own.
        expect(prefetch.prefetch).not.toHaveBeenCalled();
        open.set(false);
        fixture.detectChanges();
        TestBed.tick();
        expect(prefetch.prefetch).toHaveBeenCalledTimes(1);
        expect(prefetch.prefetch).toHaveBeenLastCalledWith(['house_house', 'bench'], 'desktop');
        TestBed.inject(GraphicsSettingsService).setMode('low');
        TestBed.tick();
        expect(prefetch.prefetch).toHaveBeenLastCalledWith(['house_house', 'bench'], 'phone');
        // No offer, no prefetch.
        offered.set(false);
        TestBed.inject(GraphicsSettingsService).setMode('ultra');
        TestBed.tick();
        expect(prefetch.prefetch).toHaveBeenCalledTimes(2);
    });

    it('says the camp is building while the chunk loads, and falls back to 2D by itself if it never does', async () => {
        const { fixture, el, walk } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        expect(el.querySelector('[role="status"]')?.textContent).toContain('story.home.view3d.camp.loading');
        await block.render(DeferBlockState.Error);
        await fixture.whenStable();
        expect(walk.fail).toHaveBeenCalledExactlyOnceWith('chunk');
        // A failure is not a choice: nothing is stored.
        expect(walk.to2d).not.toHaveBeenCalled();
    });

    it('defers exactly one view, only while the camp is in 3D', async () => {
        const { fixture, open } = await render();
        expect(await fixture.getDeferBlocks()).toHaveLength(1);
        open.set(false);
        fixture.detectChanges();
        expect(await fixture.getDeferBlocks()).toHaveLength(0);
    });

    it('puts "2D view" in the HUD dock while in 3D, whatever the chunk is doing, named by its words', async () => {
        const { fixture, binding, boundPrompt, el, walk } = await render();
        const dock = renderDock();
        const [button] = dock.buttons();
        expect(dock.buttons()).toHaveLength(1);
        expect(el.querySelector('.walk-toggle'), 'drawn by the dock, not in the stage').toBeNull();
        expect(button.getAttribute('aria-label')).toBe('story.home.view3d.to-2d');
        expect(button.getAttribute('aria-keyshortcuts')).toBe('J');
        expect(boundPrompt).toHaveBeenCalledWith('story.home.view3d.to-2d', INPUT_ACTIONS.HOME_VIEW_3D);
        expect(button.textContent?.trim()).toBe('[J] story.home.view3d.to-2d');
        binding.set('');
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(button.textContent?.trim()).toBe('story.home.view3d.to-2d');
        button.click();
        expect(walk.to2d).toHaveBeenCalledOnce();
        expect(walk.to3d).not.toHaveBeenCalled();
    });

    it('drops "2D view" from the dock while the view\'s compact touch panel holds it (owner 2026-11-23), and puts it back after', async () => {
        const { fixture, hudPanel } = await render();
        const dock = renderDock();
        expect(dock.buttons()).toHaveLength(1);
        hudPanel.hold(true);
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(dock.buttons()).toHaveLength(0);
        hudPanel.hold(false);
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(dock.buttons().map(button => button.getAttribute('aria-label'))).toEqual(['story.home.view3d.to-2d']);
    });

    it('shows no "Press J … to return to 2D" hint once the view has mounted, at any size (owner 2026-11-23)', async () => {
        const { fixture, el, walk } = await render();
        const before = localStorage.length;
        fixture.componentInstance['mounted']();
        fixture.detectChanges();
        expect(walk.viewReady).toHaveBeenCalledOnce();
        expect(el.querySelector('.walk-hint, app-view-3d-hint')).toBeNull();
        expect(el.querySelector('[role="status"]')).toBeNull();
        expect(localStorage.length).toBe(before);
    });

    it('in 2D on a pilot camp, puts "3D view (preview)" in the dock instead: the touch way in', async () => {
        const { fixture, open, offered, walk } = await render();
        open.set(false);
        fixture.detectChanges();
        const dock = renderDock();
        const [button] = dock.buttons();
        expect(dock.buttons()).toHaveLength(1);
        expect(button.getAttribute('aria-label')).toBe('story.home.view3d.camp.to-3d');
        expect(button.getAttribute('aria-keyshortcuts')).toBe('J');
        expect(button.textContent?.trim()).toBe('[J] story.home.view3d.camp.to-3d');
        button.click();
        expect(walk.to3d).toHaveBeenCalledOnce();
        // Not offered (the editor open, say): no button at all.
        offered.set(false);
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(dock.buttons()).toHaveLength(0);
    });

    it("the fallback notice's button only dismisses it — it stores no 2D choice", async () => {
        const { fixture, open, interrupted, el, walk } = await render();
        open.set(false);
        interrupted.set(true);
        fixture.detectChanges();
        const alerts = el.querySelectorAll('[role="alert"]');
        expect(alerts).toHaveLength(1);
        expect(alerts[0].textContent).toContain('story.home.view3d.fallback');
        alerts[0].querySelector<HTMLButtonElement>('button')!.click();
        expect(walk.dismissInterruption).toHaveBeenCalledOnce();
        expect(walk.to2d).not.toHaveBeenCalled();
    });

    it('sets its own text colour and lets the 2D camp under it take the pointer', async () => {
        const { fixture, el } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        expect(getComputedStyle(el).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(el).pointerEvents).toBe('none');
    });
});
