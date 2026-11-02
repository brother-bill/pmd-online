import { signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { Camp3dWalkService } from '../../../../core/services/home/camp-3d-walk.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../config/input-bindings.config';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { HudDockComponent } from '../hud-dock/hud-dock.component';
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
    };
    const boundPrompt = vi.fn((label: string) => (binding() ? `[${binding()}] ${label}` : label));
    TestBed.configureTestingModule({
        imports: [Camp3dWalkHostComponent],
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: Camp3dWalkService, useValue: walk },
            { provide: InputDeviceService, useValue: { boundPrompt } },
            { provide: InputBindingsService, useValue: { keysFor: () => ['j'], bindings: signal({}) } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(Camp3dWalkHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, open, offered, interrupted, binding, boundPrompt, walk, el };
}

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

    it('says the camp is building while the chunk loads, and offers 2D if it never does', async () => {
        const { fixture, el, walk } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        expect(el.querySelector('[role="status"]')?.textContent).toContain('story.home.view3d.camp.loading');
        await block.render(DeferBlockState.Error);
        const alert = el.querySelector('[role="alert"]')!;
        expect(alert.textContent).toContain('story.home.view3d.load-failed');
        alert.querySelector<HTMLButtonElement>('button')!.click();
        expect(walk.to2d).toHaveBeenCalledOnce();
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

    it("the lost-context alert's button only dismisses it — it stores no 2D choice", async () => {
        const { fixture, open, interrupted, el, walk } = await render();
        open.set(false);
        interrupted.set(true);
        fixture.detectChanges();
        const alert = el.querySelector('.interrupted[role="alert"]')!;
        expect(alert.textContent).toContain('story.home.view3d.interrupted');
        alert.querySelector<HTMLButtonElement>('button')!.click();
        expect(walk.dismissInterruption).toHaveBeenCalledOnce();
        expect(walk.to2d).not.toHaveBeenCalled();
    });

    it('sets its own text colour and lets the 2D camp under it take the pointer', async () => {
        const { fixture, el } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Error);
        expect(getComputedStyle(el).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(el).pointerEvents).toBe('none');
    });
});
