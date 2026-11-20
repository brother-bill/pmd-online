import { signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { HOME_3D_WALK_HINT_KEY, Home3dWalkHintService } from '../../services/home-3d-walk-hint.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { Home3dWalkHostComponent } from './home-3d-walk-host.component';

async function render() {
    const open = signal(true);
    const binding = signal('Shift+H');
    const detach = vi.fn();
    const input = vi.fn(() => binding());
    const boundPrompt = vi.fn((label: string) => (binding() ? `[${binding()}] ${label}` : label));
    const walk = { isOpen: open, interrupted: signal(false), attach: () => detach, to2d: vi.fn(), contextLost: vi.fn(), dismissInterruption: vi.fn(),
        fail: vi.fn(), viewReady: vi.fn() };
    TestBed.configureTestingModule({
        imports: [Home3dWalkHostComponent],
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: Home3dWalkService, useValue: walk },
            { provide: InputDeviceService, useValue: { binding: input, boundPrompt } },
            { provide: InputBindingsService, useValue: { keysFor: () => ['j'] } },
            { provide: TranslationService, useValue: { instant: (key: string, params?: { binding: string }) => `${key}${params ? ` ${params.binding}` : ''}` } },
        ],
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(Home3dWalkHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const hint = TestBed.inject(Home3dWalkHintService);
    const el: HTMLElement = fixture.nativeElement;
    const mounted = () => {
        fixture.componentInstance['mounted']();
        fixture.detectChanges();
    };
    return { fixture, open, binding, input, boundPrompt, detach, hint, el, mounted, walk };
}

/** The game's one HUD dock, beside the host as phaser-game.component.html mounts it. */
function renderDock() {
    const fixture = TestBed.createComponent(HudDockComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, buttons: () => Array.from(el.querySelectorAll<HTMLButtonElement>('button')) };
}

describe('Home3dWalkHostComponent hint', () => {
    let restoreMetadata: () => void;
    beforeAll(() => { restoreMetadata = skipDeferredMetadata(Home3dWalkHostComponent); });
    afterAll(() => restoreMetadata());
    afterEach(() => TestBed.resetTestingModule());

    it('does not consume the hint while loading or after an unsuccessful entry', async () => {
        const { fixture, open, el, mounted, walk } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        expect(el.querySelector('.walk-hint')).toBeNull();
        expect(localStorage.getItem(HOME_3D_WALK_HINT_KEY)).toBeNull();
        await block.render(DeferBlockState.Error);
        await fixture.whenStable();
        // A chunk that will not load falls back by itself: no button to press, nothing stored.
        expect(walk.fail).toHaveBeenCalledExactlyOnceWith('chunk');
        expect(walk.to2d).not.toHaveBeenCalled();
        expect(localStorage.getItem(HOME_3D_WALK_HINT_KEY)).toBeNull();
        open.set(false);
        fixture.detectChanges();
        mounted();
        expect(localStorage.getItem(HOME_3D_WALK_HINT_KEY)).toBeNull();
    });

    it('offers on successful mount, names dismissal, and uses current bindings or chip-only wording', async () => {
        const { fixture, mounted, binding, input, el, hint } = await render();
        const focus = document.activeElement;
        mounted();
        expect(document.activeElement).toBe(focus);
        expect(input).toHaveBeenCalledWith(INPUT_ACTIONS.HOME_VIEW_3D);
        expect(el.querySelector('[role="status"]')?.textContent).toContain('Shift+H');
        binding.set('R3');
        fixture.detectChanges();
        expect(el.querySelector('[role="status"]')?.textContent).toContain('R3');
        binding.set('');
        fixture.detectChanges();
        expect(el.querySelector('[role="status"]')?.textContent).toBe('story.home.view3d.walk-hint-chip');
        const button = el.querySelector<HTMLButtonElement>('.walk-hint button')!;
        expect(button.getAttribute('aria-label')).toBe('story.home.view3d.walk-hint-dismiss');
        button.click();
        fixture.detectChanges();
        expect(hint.visible()).toBe(false);
        mounted();
        expect(el.querySelector('.walk-hint')).toBeNull();
    });

    it('dismisses at room exit or editor handover and stays dismissed on remount', async () => {
        const { fixture, open, hint, mounted } = await render();
        mounted();
        open.set(false);
        fixture.detectChanges();
        expect(hint.visible()).toBe(false);
        open.set(true);
        fixture.detectChanges();
        mounted();
        expect(hint.visible()).toBe(false);
    });

    it('sets its own text colour, since #game-container gives it none', async () => {
        const { fixture, open, el, walk } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        // Not the browser's black: nothing above the host sets a colour.
        expect(getComputedStyle(el).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(el.querySelector('[role="status"]')!).color).toBe('rgb(255, 255, 255)');
        open.set(false);
        walk.interrupted.set(true);
        fixture.detectChanges();
        expect(getComputedStyle(el.querySelector('[role="alert"]')!).color).toBe('rgb(255, 255, 255)');
    });

    it("the fallback notice says so once, and its button only dismisses it — it stores no 2D choice", async () => {
        const { fixture, open, el, walk } = await render();
        open.set(false);
        walk.interrupted.set(true);
        fixture.detectChanges();
        const alerts = el.querySelectorAll('[role="alert"]');
        expect(alerts).toHaveLength(1);
        expect(alerts[0].textContent).toContain('story.home.view3d.fallback');
        const button = alerts[0].querySelector<HTMLButtonElement>('button')!;
        expect(button.textContent?.trim()).toBe('story.home.view3d.fallback-dismiss');
        // Not a dialog: it takes no focus from the walker's keys.
        expect(el.contains(document.activeElement)).toBe(false);
        button.click();
        expect(walk.dismissInterruption).toHaveBeenCalledOnce();
        expect(walk.to2d).not.toHaveBeenCalled();
    });

    it('a successful mount meets the mount deadline; an unsuccessful one never does', async () => {
        const { mounted, walk, open, fixture } = await render();
        mounted();
        expect(walk.viewReady).toHaveBeenCalledOnce();
        open.set(false);
        fixture.detectChanges();
        mounted();
        expect(walk.viewReady).toHaveBeenCalledOnce();
    });

    it('puts "2D view" in the HUD dock while walk mode is open, whatever the view\'s chunk is doing', async () => {
        const { fixture, open, binding, boundPrompt, el, walk } = await render();
        const dock = renderDock();
        // Still loading three.js: the way back is already there.
        const [button] = dock.buttons();
        expect(dock.buttons()).toHaveLength(1);
        expect(el.querySelector('.walk-toggle'), 'drawn by the dock, not in the stage').toBeNull();
        expect(button.classList).toContain('walk-toggle');
        // Named by the words alone; the key in front of them is a hint.
        expect(button.getAttribute('aria-label')).toBe('story.home.view3d.to-2d');
        expect(button.getAttribute('aria-keyshortcuts')).toBe('J');
        expect(boundPrompt).toHaveBeenCalledWith('story.home.view3d.to-2d', INPUT_ACTIONS.HOME_VIEW_3D);
        expect(button.textContent?.trim()).toBe('[Shift+H] story.home.view3d.to-2d');
        binding.set('L3');
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(button.textContent?.trim()).toBe('[L3] story.home.view3d.to-2d');
        binding.set('');
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(button.textContent?.trim()).toBe('story.home.view3d.to-2d');
        button.click();
        expect(walk.to2d).toHaveBeenCalledOnce();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Error);
        dock.fixture.detectChanges();
        expect(dock.buttons()).toHaveLength(1);
        open.set(false);
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(dock.buttons()).toHaveLength(0);
    });

    it('dismisses and detaches when the host is destroyed', async () => {
        const { fixture, hint, detach, mounted } = await render();
        mounted();
        fixture.destroy();
        expect(hint.visible()).toBe(false);
        expect(detach).toHaveBeenCalledOnce();
    });
});
