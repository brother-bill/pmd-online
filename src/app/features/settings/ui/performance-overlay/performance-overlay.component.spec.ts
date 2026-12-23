import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { PerformanceOverlayService } from '../../../../core/services/performance-overlay/performance-overlay.service';
import { ALL_INPUT_ACTIONS, DEFAULT_INPUT_BINDINGS, GLOBAL_ACTIONS, INPUT_ACTIONS, findBindingConflict } from '../../../../shared/config/input-bindings.config';
import { LIVE_RENDERERS, type LiveRenderer } from '../../../../shared/lib/graphics/graphics-settings';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { PerformanceOverlayComponent } from './performance-overlay.component';

const STORAGE_KEY = 'pmd:performance-overlay';

describe('the performance overlay (owner 2026-12-21)', () => {
    let fixture: ComponentFixture<PerformanceOverlayComponent>;
    let overlay: PerformanceOverlayService;
    let callbacks: Map<number, FrameRequestCallback>;
    let now: number;
    let request: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        callbacks = new Map();
        now = 0;
        let id = 0;
        request = vi.fn((callback: FrameRequestCallback) => {
            callbacks.set((id += 1), callback);
            return id;
        });
        vi.stubGlobal('requestAnimationFrame', request);
        vi.stubGlobal('cancelAnimationFrame', (handle: number) => callbacks.delete(handle));
        localStorage.removeItem(STORAGE_KEY);
        TestBed.configureTestingModule({
            imports: [PerformanceOverlayComponent],
            providers: [{ provide: TranslationService, useValue: enTranslation() }],
        });
        create();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        LIVE_RENDERERS.clear();
        localStorage.removeItem(STORAGE_KEY);
        vi.unstubAllGlobals();
    });

    function create(): void {
        fixture = TestBed.createComponent(PerformanceOverlayComponent);
        overlay = TestBed.inject(PerformanceOverlayService);
        fixture.detectChanges();
        request.mockClear();
    }

    const root = () => fixture.nativeElement as HTMLElement;
    const panel = () => root().querySelector<HTMLElement>('[data-testid="performance-overlay"]');
    const lines = () => [...panel()!.querySelectorAll('p')].map(line => line.textContent!.trim());
    const status = () => root().querySelector('[data-testid="performance-status"]')!.textContent!.trim();

    /** The panel's own frames asked for and not run: Angular's scheduler asks for some too. */
    const waiting = () => [...callbacks.values()].filter(callback => callback === fixture.componentInstance['frame']).length;

    function frames(count: number, ms = 20, draw?: () => void): void {
        for (let i = 0; i < count; i += 1) {
            draw?.();
            now += ms;
            const due = [...callbacks.values()];
            callbacks.clear();
            for (const callback of due) callback(now);
        }
        fixture.detectChanges();
    }

    function key(options: KeyboardEventInit, target: Element = document.body): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
    }

    const CHORD = { key: 'F', ctrlKey: true, shiftKey: true };

    function liveRenderer() {
        const render = { calls: 0, triangles: 0 };
        const renderer: LiveRenderer = {
            info: { autoReset: true, render, reset: () => void (render.calls = render.triangles = 0) },
            domElement: { width: 1600, height: 900 },
            getContext: () => ({ getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => 'Mali-G78' }) as unknown as WebGLRenderingContext,
        };
        LIVE_RENDERERS.add(renderer);
        const draw = () => {
            render.calls += 120;
            render.triangles += 345_678;
        };
        return { renderer, draw };
    }

    it('ships as Ctrl+Shift+F, a global action with no pad button, whose key no other action holds', () => {
        const action = INPUT_ACTIONS.PERFORMANCE_OVERLAY;
        expect(DEFAULT_INPUT_BINDINGS[action]).toEqual({ keys: ['ctrl+shift+f'], buttons: [] });
        expect(GLOBAL_ACTIONS).toContain(action);
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, action, { key: 'ctrl+shift+f' })).toBeNull();
        expect(ALL_INPUT_ACTIONS.filter(other => DEFAULT_INPUT_BINDINGS[other].keys.includes('ctrl+shift+f'))).toEqual([action]);
    });

    it('costs nothing while off: no animation frame, no panel, no renderer touched', () => {
        const { renderer } = liveRenderer();
        fixture.detectChanges();
        expect(overlay.shown()).toBe(false);
        expect(request).not.toHaveBeenCalled();
        expect(waiting()).toBe(0);
        expect(panel()).toBeNull();
        expect(renderer.info.autoReset).toBe(true);
    });

    it('turns on and off by the shortcut, says so once, and stops its loop', () => {
        const { renderer, draw } = liveRenderer();
        expect(key(CHORD).defaultPrevented).toBe(true);
        expect(overlay.shown()).toBe(true);
        expect(status()).toBe('Performance panel on');
        frames(40, 20, draw);
        expect(panel()).not.toBeNull();
        expect(renderer.info.autoReset).toBe(false);
        expect(waiting()).toBe(1);

        key(CHORD);
        expect(status()).toBe('Performance panel off');
        expect(panel()).toBeNull();
        expect(waiting()).toBe(0);
        expect(renderer.info.autoReset).toBe(true);
    });

    it('leaves F, Shift+F and Ctrl+F alone, and answers the chord in a text field', () => {
        for (const options of [{ key: 'f' }, { key: 'F', shiftKey: true }, { key: 'f', ctrlKey: true }, { ...CHORD, repeat: true }]) {
            expect(key(options).defaultPrevented).toBe(false);
        }
        expect(overlay.shown()).toBe(false);
        const field = document.createElement('input');
        document.body.append(field);
        key(CHORD, field);
        field.remove();
        expect(overlay.shown()).toBe(true);
    });

    it('follows a remap', () => {
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.PERFORMANCE_OVERLAY, { keys: ['f7'] });
        fixture.detectChanges();
        key(CHORD);
        expect(overlay.shown()).toBe(false);
        key({ key: 'F7' });
        expect(overlay.shown()).toBe(true);
        TestBed.inject(InputBindingsService).reset(INPUT_ACTIONS.PERFORMANCE_OVERLAY);
    });

    it('in a 2D scene shows the frame rate and says there is no 3D view, never a 0', () => {
        overlay.setShown(true);
        fixture.detectChanges();
        frames(60);
        expect(lines()).toEqual(['50 FPS (1% low: 50)', '20.0 ms per frame', 'No 3D view here']);
    });

    it("in a 3D view shows the whole frame's counts, the quality and who chose it, the size and the card", () => {
        const graphics = TestBed.inject(GraphicsSettingsService);
        graphics.setMode('low');
        const { draw } = liveRenderer();
        overlay.setShown(true);
        fixture.detectChanges();
        frames(60, 20, draw);
        expect(lines()).toEqual([
            '50 FPS (1% low: 50)', '20.0 ms per frame', '345,678 triangles', '120 draw calls',
            'Quality: Low', '1600 × 900 px', 'Mali-G78',
        ]);
        graphics.setMode('auto');
        fixture.detectChanges();
        expect(lines()[4]).toMatch(/^Quality: \w+ \(Auto\)$/);
    });

    it('moves its text about twice a second, not every frame', () => {
        overlay.setShown(true);
        fixture.detectChanges();
        frames(60);
        const before = lines();
        frames(5, 40);
        expect(lines()).toEqual(before);
        frames(20, 40);
        expect(lines()).not.toEqual(before);
    });

    it('takes no pointer, no focus and is hidden from assistive tech', () => {
        overlay.setShown(true);
        fixture.detectChanges();
        frames(60);
        expect(panel()!.getAttribute('aria-hidden')).toBe('true');
        expect(panel()!.querySelector('button, a, input, [tabindex]')).toBeNull();
        expect(getComputedStyle(panel()!).pointerEvents).toBe('none');
        // Turned on in Settings, the checkbox says it; the status line does not repeat it.
        expect(status()).toBe('');
    });

    it('is remembered on the device', () => {
        overlay.setShown(true);
        expect(localStorage.getItem(STORAGE_KEY)).toBe('1');
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [PerformanceOverlayComponent],
            providers: [{ provide: TranslationService, useValue: enTranslation() }],
        });
        create();
        expect(overlay.shown()).toBe(true);
        overlay.setShown(false);
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });
});
