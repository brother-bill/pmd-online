import { signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { ModelPrefetchService } from '../../../../core/services/graphics/model-prefetch.service';
import { Camp3dWalkService, type PlotFacts } from '../../services/camp-3d-walk.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS, PAD_STICK, type InputAction } from '../../../../shared/config/input-bindings.config';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { Camp3dWalkHostComponent } from './camp-3d-walk-host.component';

/**
 * The camp's 3D host (ticket #3303, B3D-10): the view behind one @defer
 * while the camp is in 3D, the dock's "3D view" while it is not, and the
 * lost context's alert. The view itself is `camp-3d-view.component.spec.ts`'s.
 */

async function render() {
    const open = signal(true);
    const offered = signal(true);
    const coming = signal(false);
    const interrupted = signal(false);
    const binding = signal('J');
    const walk = {
        isOpen: open,
        offered,
        coming,
        interrupted,
        to3d: vi.fn(),
        contextLost: vi.fn(),
        dismissInterruption: vi.fn(),
        fail: vi.fn(),
        viewReady: vi.fn(),
        plotFacts: vi.fn((): PlotFacts | null => FACTS),
        setHudFocus: vi.fn(),
    };
    const editor = { pressDecorate: vi.fn(() => true) };
    // Touch unless a spec says otherwise: there the dock carries no "[F6] On-screen buttons".
    const device = signal<'keyboard' | 'gamepad' | 'touch'>('touch');
    const prefetch = { prefetch: vi.fn(async () => undefined) };
    const boundPrompt = vi.fn((label: string) => (binding() ? `[${binding()}] ${label}` : label));
    TestBed.configureTestingModule({
        imports: [Camp3dWalkHostComponent],
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: Camp3dWalkService, useValue: walk },
            { provide: HomeEditorStore, useValue: editor },
            { provide: InputDeviceService, useValue: { boundPrompt, device } },
            {
                provide: InputBindingsService,
                useValue: {
                    keysFor: (action: InputAction) => (action === INPUT_ACTIONS.CAMP_HUD_FOCUS ? ['F6'] : ['j']),
                    buttonsFor: (action: InputAction) => (action === INPUT_ACTIONS.CAMP_HUD_FOCUS ? [PAD_STICK.RIGHT_UP] : action === INPUT_ACTIONS.HOME_EDITOR ? [LibGamepadButton.Y] : []),
                    actionFor: (event: KeyboardEvent, among: readonly InputAction[]) =>
                        among.find(action => action === ({ F6: INPUT_ACTIONS.CAMP_HUD_FOCUS, f: INPUT_ACTIONS.HOME_EDITOR } as Record<string, InputAction>)[event.key]) ?? null,
                    bindings: signal({}),
                },
            },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: ModelPrefetchService, useValue: prefetch },
        ],
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(Camp3dWalkHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, open, offered, interrupted, binding, boundPrompt, walk, el, prefetch, device, editor };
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
        // Auto on a desktop is Medium at most (owner, 2026-12-06): the phone tier.
        expect(prefetch.prefetch).toHaveBeenLastCalledWith(['house_house', 'bench'], 'phone');
        TestBed.inject(GraphicsSettingsService).setMode('high');
        TestBed.tick();
        expect(prefetch.prefetch).toHaveBeenLastCalledWith(['house_house', 'bench'], 'desktop');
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
    });

    it('defers exactly one view, only while the camp is in 3D', async () => {
        const { fixture, open } = await render();
        expect(await fixture.getDeferBlocks()).toHaveLength(1);
        open.set(false);
        fixture.detectChanges();
        expect(await fixture.getDeferBlocks()).toHaveLength(0);
    });

    it('puts nothing in the dock for the view while in 3D: no button leads to 2D', async () => {
        await render();
        expect(renderDock().buttons()).toHaveLength(0);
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

    it('in 2D on a pilot camp, puts "3D view" in the dock: the way back in, on touch too', async () => {
        const { fixture, open, offered, binding, boundPrompt, el, walk } = await render();
        open.set(false);
        fixture.detectChanges();
        const dock = renderDock();
        const [button] = dock.buttons();
        expect(dock.buttons()).toHaveLength(1);
        expect(el.querySelector('.walk-toggle'), 'drawn by the dock, not in the stage').toBeNull();
        expect(button.getAttribute('aria-label')).toBe('story.home.view3d.to-3d');
        expect(boundPrompt).toHaveBeenCalledWith('story.home.view3d.to-3d', INPUT_ACTIONS.HOME_VIEW_3D);
        expect(button.getAttribute('aria-keyshortcuts')).toBe('J');
        expect(button.textContent?.trim()).toBe('[J] story.home.view3d.to-3d');
        binding.set('');
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(button.textContent?.trim()).toBe('story.home.view3d.to-3d');
        button.click();
        expect(walk.to3d).toHaveBeenCalledOnce();
        // Not offered (the editor open, say): no button at all.
        offered.set(false);
        fixture.detectChanges();
        dock.fixture.detectChanges();
        expect(dock.buttons()).toHaveLength(0);
    });

    it("the 2D-only notice after a failure: the camp line, and buttons that try 3D again or only dismiss it (owner 2026-12-21)", async () => {
        const { fixture, open, interrupted, el, walk } = await render();
        open.set(false);
        interrupted.set(true);
        fixture.detectChanges();
        const alerts = el.querySelectorAll('[role="alert"]');
        expect(alerts).toHaveLength(1);
        expect(alerts[0].querySelector('p')?.textContent).toBe('story.home.view3d.only-2d.camp-failed');
        const retry = alerts[0].querySelector<HTMLButtonElement>('button[data-command="retry"]')!;
        const dismiss = alerts[0].querySelector<HTMLButtonElement>('button[data-command="dismiss"]')!;
        dismiss.click();
        expect(walk.dismissInterruption).toHaveBeenCalledOnce();
        expect(walk.to3d).not.toHaveBeenCalled();
        retry.click();
        expect(walk.to3d).toHaveBeenCalledOnce();
    });

    it('sets its own text colour and lets the 2D camp under it take the pointer', async () => {
        const { fixture, el } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        expect(getComputedStyle(el).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(el).pointerEvents).toBe('none');
    });
});

/**
 * The row's keyboard and pad path (ticket 5258): Tab is the browser's, so a
 * keyboard reaches the row by Tab as it reaches any control, and F6 (or the
 * right stick pushed up) takes focus straight there and holds the walk
 * until B, Escape or the same key hands it back.
 */
describe('Camp3dWalkHostComponent — the row\'s focus mode (ticket 5258)', () => {
    let restoreMetadata: () => void;
    beforeAll(() => { restoreMetadata = skipDeferredMetadata(Camp3dWalkHostComponent); });
    afterAll(() => restoreMetadata());
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.querySelectorAll('[data-spec-outside]').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    /** The view's row, as the mounted view draws it (the view itself is behind the @defer). */
    function plantRow(el: HTMLElement): HTMLElement {
        const row = document.createElement('app-view-3d-camera-tools');
        row.innerHTML = `
            <button type="button" class="lib-game-scroll-strip__arrow" tabindex="-1">‹</button>
            <button type="button" data-command="turnLeft">Turn camera left</button>
            <button type="button" data-command="turnRight">Turn camera right</button>`;
        el.appendChild(row);
        return row;
    }

    /** A control outside the row that had focus before (the dock's Decorate, say). */
    function outside(): HTMLButtonElement {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset['specOutside'] = '';
        document.body.appendChild(button);
        button.focus();
        return button;
    }

    function press(key: string): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        document.dispatchEvent(event);
        return event;
    }

    it('F6 takes focus to the row\'s first button and holds the walk; F6 again hands it back', async () => {
        const { fixture, el, walk } = await render();
        const row = plantRow(el);
        const before = outside();
        const event = press('F6');
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(row.querySelector('[data-command="turnLeft"]'));
        expect(walk.setHudFocus).toHaveBeenLastCalledWith(true);
        expect(fixture.componentInstance.focusHeld()).toBe(true);
        // The row takes the pad's walk and the arrows (the dev hub's claim).
        expect(TestBed.inject(DialogService).drivesInput(row.querySelector('button'))).toBe(true);
        // The arrows walk the row, wrapping at its ends.
        expect(press('ArrowRight').defaultPrevented).toBe(true);
        expect((document.activeElement as HTMLElement).dataset['command']).toBe('turnRight');
        press('ArrowRight');
        expect((document.activeElement as HTMLElement).dataset['command']).toBe('turnLeft');
        press('ArrowLeft');
        expect((document.activeElement as HTMLElement).dataset['command']).toBe('turnRight');
        press('F6');
        expect(document.activeElement).toBe(before);
        expect(walk.setHudFocus).toHaveBeenLastCalledWith(false);
        expect(TestBed.inject(DialogService).drivesInput(row.querySelector('button'))).toBe(false);
    });

    it('Escape leaves the mode, back where focus was, and opens nothing else on that press', async () => {
        const { fixture, el, walk } = await render();
        plantRow(el);
        const before = outside();
        press('F6');
        const escape = press('Escape');
        // Prevented, so the town menu's Escape (`escapeOpens`) stands down.
        expect(escape.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(before);
        expect(walk.setHudFocus).toHaveBeenLastCalledWith(false);
        expect(fixture.componentInstance.focusHeld()).toBe(false);
        // Outside the mode Escape and the arrows are not this host's.
        expect(press('Escape').defaultPrevented).toBe(false);
        expect(press('ArrowRight').defaultPrevented).toBe(false);
    });

    it('Decorate\'s key leaves the mode first, then opens Decorate, which the mode\'s hold on the walk would refuse', async () => {
        const { fixture, el, walk, editor } = await render();
        plantRow(el);
        const before = outside();
        // Outside the mode the key is the editor's own.
        expect(press('f').defaultPrevented).toBe(false);
        expect(editor.pressDecorate).not.toHaveBeenCalled();
        press('F6');
        editor.pressDecorate.mockImplementation(() => {
            expect(fixture.componentInstance.focusHeld()).toBe(false);
            expect(walk.setHudFocus).toHaveBeenLastCalledWith(false);
            return true;
        });
        expect(press('f').defaultPrevented).toBe(true);
        expect(editor.pressDecorate).toHaveBeenCalledOnce();
        expect(document.activeElement).toBe(before);
    });

    it('B is the claim\'s cancel: it hands focus back too', async () => {
        const { fixture, el } = await render();
        plantRow(el);
        const claim = vi.spyOn(TestBed.inject(DialogService), 'claimInput');
        const before = outside();
        press('F6');
        claim.mock.calls[0][0].cancel();
        expect(document.activeElement).toBe(before);
        expect(fixture.componentInstance.focusHeld()).toBe(false);
    });

    it('focus leaving the row any other way ends the mode without pulling focus back', async () => {
        const { fixture, el, walk } = await render();
        const row = plantRow(el);
        press('F6');
        // Inside the row is still the mode: the d-pad's walk moves between its buttons.
        row.querySelector<HTMLButtonElement>('[data-command="turnRight"]')!.focus();
        expect(fixture.componentInstance.focusHeld()).toBe(true);
        const elsewhere = outside();
        expect(fixture.componentInstance.focusHeld()).toBe(false);
        expect(walk.setHudFocus).toHaveBeenLastCalledWith(false);
        expect(document.activeElement).toBe(elsewhere);
    });

    it('ends with the view: the camp back in 2D leaves no hold on the walk', async () => {
        const { fixture, el, open, walk } = await render();
        plantRow(el);
        press('F6');
        open.set(false);
        fixture.detectChanges();
        TestBed.tick();
        expect(fixture.componentInstance.focusHeld()).toBe(false);
        expect(walk.setHudFocus).toHaveBeenLastCalledWith(false);
        // …and F6 is not taken in 2D.
        expect(press('F6').defaultPrevented).toBe(false);
    });

    it('leaves F6 alone in a text field and under an open dialog', async () => {
        const { el } = await render();
        plantRow(el);
        const field = document.createElement('input');
        field.dataset['specOutside'] = '';
        document.body.appendChild(field);
        field.focus();
        const typed = new KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true });
        field.dispatchEvent(typed);
        expect(typed.defaultPrevented).toBe(false);
        const release = TestBed.inject(DialogService).holdModal();
        expect(press('F6').defaultPrevented).toBe(false);
        release();
    });

    it('the right stick pushed up enters the mode once per push, and again leaves it', async () => {
        const frames: FrameRequestCallback[] = [];
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
            frames.push(callback);
            return frames.length;
        });
        let y = 0;
        let down = -1;
        const stick = () => ({
            axes: [0, 0, 0, y], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === down, touched: false, value: i === down ? 1 : 0 })), connected: true, id: 'pad', index: 0, mapping: 'standard', timestamp: 0,
        }) as unknown as Gamepad;
        const had = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [stick()] });
        try {
            const { fixture, el, editor } = await render();
            const row = plantRow(el);
            const tick = () => frames.splice(0).forEach(frame => frame(0));
            tick();
            expect(fixture.componentInstance.focusHeld()).toBe(false);
            y = -1;
            tick();
            expect(fixture.componentInstance.focusHeld()).toBe(true);
            expect(row.contains(document.activeElement)).toBe(true);
            // Held up: still one push.
            tick();
            tick();
            expect(fixture.componentInstance.focusHeld()).toBe(true);
            y = 0;
            tick();
            y = -1;
            tick();
            expect(fixture.componentInstance.focusHeld()).toBe(false);
            // The pad's Decorate from inside the mode: out, and Decorate, once.
            y = 0;
            tick();
            y = -1;
            tick();
            y = 0;
            down = LibGamepadButton.Y;
            tick();
            tick();
            expect(fixture.componentInstance.focusHeld()).toBe(false);
            expect(editor.pressDecorate).toHaveBeenCalledOnce();
        } finally {
            if (had) Object.defineProperty(navigator, 'getGamepads', had);
            else delete (navigator as { getGamepads?: unknown }).getGamepads;
        }
    });

    it('off touch the dock names the way there with its key, "[F6] On-screen buttons", and a press of it enters too', async () => {
        const { fixture, el, device, boundPrompt } = await render();
        const row = plantRow(el);
        const dock = renderDock();
        // A second root fixture takes the first one's place in the document; the game mounts both.
        if (!el.isConnected) document.body.appendChild(el);
        expect(dock.buttons()).toHaveLength(0);
        device.set('keyboard');
        fixture.detectChanges();
        dock.fixture.detectChanges();
        const named = dock.buttons().find(button => button.getAttribute('aria-label') === 'story.home.view3d.camp.hud-focus');
        expect(named, 'the dock carries the way to the row').toBeDefined();
        expect(boundPrompt).toHaveBeenCalledWith('story.home.view3d.camp.hud-focus', INPUT_ACTIONS.CAMP_HUD_FOCUS);
        expect(named!.getAttribute('aria-keyshortcuts')).toBe('F6');
        named!.focus();
        named!.click();
        expect(document.activeElement).toBe(row.querySelector('[data-command="turnLeft"]'));
        expect(fixture.componentInstance.focusHeld()).toBe(true);
    });
});
