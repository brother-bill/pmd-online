import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { Home3dWalkHintService } from '../../services/home-3d-walk-hint.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { HudDockService, type HudDockSide } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { VIEW_3D_HINT_DOCK_GAP_PX, View3dHintComponent, view3dHintPlacement } from './view-3d-hint.component';

/**
 * The 3D views' one-time "Press J or choose “2D view” to return to 2D."
 * sat on the bottom-left corner's line, where the desktop docks the Quick
 * Chat log, and the chat bar covered all of it but its top ~10px, close
 * button included (owner look 2026-11-22, the West Road in 3D at
 * 2560x1440: the hint's top edge at y 1305-1340, the chat bar at 1345-1420).
 *
 * jsdom lays nothing out, so each viewport hands the real dock the boxes
 * its parts take there, and the real dock publishes its clearance from them
 * as it does in the game; the hint's own box is then its anchored edge,
 * read off its inline style, and a height that is a generous bound for its
 * text at that size (three lines and the 44px close button).
 */

interface Rect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

interface Viewport {
    readonly name: string;
    /** The canvas box, `#game-container`. */
    readonly box: Rect;
    /** Where the chat docks there (chat-widget's `dockSide`: start on a desktop, end on touch). */
    readonly chatSide: HudDockSide;
    /** The dock's host box: the end row (and, on touch, the start lane in its flow). */
    readonly dock: Rect;
    /** The desktop start lane, out of the host's flow: the chat's resting log. */
    readonly lane: Rect | null;
    /** The hint's font size there: max(12px, 12px x --ui-magnification). */
    readonly fontPx: number;
    /** An upper bound on the hint's box. */
    readonly hint: { width: number; height: number };
}

const VIEWPORTS: readonly Viewport[] = [
    {
        // The owner's frame: the chat's log bottom-left at y 1345-1420, the
        // "2D view" bottom-right, both 12px off the bottom.
        name: '2560x1440 desktop',
        box: { left: 0, top: 0, right: 2560, bottom: 1440 },
        chatSide: 'start',
        dock: { left: 12, top: 1360, right: 2548, bottom: 1428 },
        lane: { left: 12, top: 1345, right: 667, bottom: 1428 },
        fontPx: 48,
        hint: { width: 1680, height: 260 },
    },
    {
        // Touch landscape: the dock is the row top-right, chat pill and "2D
        // view", 12px in; nothing docked at the bottom (the deck's stick and
        // diamond are there).
        name: '844x390 touch landscape',
        box: { left: 0, top: 0, right: 844, bottom: 390 },
        chatSide: 'end',
        dock: { left: 12, top: 12, right: 832, bottom: 64 },
        lane: null,
        fontPx: 16,
        hint: { width: 464, height: 90 },
    },
    {
        // Portrait: the canvas is the 390x219 strip, and the dock hangs
        // under it and the deck's shoulder row (top: 100% + 64px + 8px).
        name: '390x844 touch portrait',
        box: { left: 0, top: 0, right: 390, bottom: 219 },
        chatSide: 'end',
        dock: { left: 8, top: 291, right: 382, bottom: 343 },
        lane: null,
        fontPx: 16,
        hint: { width: 358, height: 90 },
    },
];

@Component({
    imports: [HudDockComponent, HudDockItemDirective, View3dHintComponent],
    template: `
        <div class="box">
            <app-hud-dock />
            <ng-template appHudDockItem [dockOrder]="0" [dockSide]="chatSide()"><span class="chat">Quick Chat</span></ng-template>
            <ng-template appHudDockItem [dockOrder]="10"><span class="to-2d">2D view</span></ng-template>
            <app-view-3d-hint />
        </div>
    `,
})
class StageHost {
    readonly chatSide = signal<HudDockSide>('start');
}

const asRect = (rect: Rect) => ({ ...rect, x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top }) as DOMRect;
const intersects = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function stage(viewport: Viewport) {
    TestBed.configureTestingModule({
        imports: [StageHost],
        providers: [
            { provide: InputDeviceService, useValue: { binding: () => 'J' } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(StageHost);
    fixture.componentInstance.chatSide.set(viewport.chatSide);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const box = el.querySelector<HTMLElement>('.box')!;
    const dock = el.querySelector<HTMLElement>('app-hud-dock')!;
    box.getBoundingClientRect = () => asRect(viewport.box);
    dock.getBoundingClientRect = () => asRect(viewport.dock);
    const lane = dock.querySelector<HTMLElement>('.hud-dock-start');
    expect(!!lane, 'the start lane is drawn exactly when the chat docks there').toBe(viewport.lane !== null);
    if (lane && viewport.lane) lane.getBoundingClientRect = () => asRect(viewport.lane!);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    const hint = el.querySelector<HTMLElement>('app-view-3d-hint')!;
    return { fixture, el, hint, dock: TestBed.inject(HudDockService) };
}

/** The hint's box: its anchored edge from the inline style (the stylesheet's 1em without one), its size the viewport's bound. */
function hintBox(hint: HTMLElement, viewport: Viewport): Rect {
    const { box, fontPx } = viewport;
    const { width, height } = viewport.hint;
    if (hint.classList.contains('under-dock')) {
        const top = box.top + parseFloat(hint.style.top);
        const right = box.right - 12;
        return { left: right - width, top, right, bottom: top + height };
    }
    expect(hint.style.top).toBe('');
    const bottom = box.bottom - (hint.style.bottom ? parseFloat(hint.style.bottom) : fontPx);
    const left = box.left + fontPx;
    return { left, top: bottom - height, right: left + width, bottom };
}

describe('View3dHintComponent — clear of the HUD dock at every viewport', () => {
    afterEach(() => TestBed.resetTestingModule());

    for (const viewport of VIEWPORTS) {
        it(`at ${viewport.name}: its box meets no docked part, stays in the canvas, and its close button closes it`, async () => {
            const { fixture, el, hint, dock } = await stage(viewport);
            const own = hintBox(hint, viewport);
            const parts = [viewport.dock, ...(viewport.lane ? [viewport.lane] : [])];
            for (const part of parts) {
                expect(intersects(own, part), `hint ${JSON.stringify(own)} against the dock's ${JSON.stringify(part)}`).toBe(false);
            }
            expect(own.top, 'inside the canvas box').toBeGreaterThanOrEqual(viewport.box.top);
            expect(own.bottom, 'inside the canvas box').toBeLessThanOrEqual(viewport.box.bottom);

            // Clear of every docked control, nothing in the dock is over the
            // button (the dock's own box lets every pointer through), so a
            // click reaches it.
            expect(dock.items().length).toBe(2);
            const words = hint.querySelector('[role="status"]')!;
            expect(words.textContent).toBe('story.home.view3d.walk-hint-binding');
            const service = TestBed.inject(Home3dWalkHintService);
            service.offer();
            expect(service.visible()).toBe(true);
            const close = hint.querySelector<HTMLButtonElement>('button.dismiss')!;
            expect(close.getAttribute('aria-label')).toBe('story.home.view3d.walk-hint-dismiss');
            close.click();
            fixture.detectChanges();
            expect(service.visible()).toBe(false);
            expect(el.querySelector('.box app-hud-dock')).not.toBeNull();
        });
    }

    it('stands above the taller bottom corner on a desktop: the chat log, not the "2D view"', async () => {
        const [desktop] = VIEWPORTS;
        const { hint, dock } = await stage(desktop);
        // The log's top at 1345 is the taller reach: 1440 - 1345 = 95.
        expect(dock.clearance()).toEqual({ bottom: 95, top: 0 });
        expect(hint.style.bottom).toBe(`${95 + VIEW_3D_HINT_DOCK_GAP_PX}px`);
        expect(hint.classList.contains('under-dock')).toBe(false);
    });

    it('hangs under the touch landscape row, off the bottom-left stick', async () => {
        const { hint, dock } = await stage(VIEWPORTS[1]);
        expect(dock.clearance()).toEqual({ bottom: 0, top: 64 });
        expect(hint.classList.contains('under-dock')).toBe(true);
        expect(hint.style.top).toBe(`${64 + VIEW_3D_HINT_DOCK_GAP_PX}px`);
        expect(hint.style.bottom).toBe('');
    });

    it('keeps its own 1em off the bottom when nothing docked is in the canvas (a portrait phone)', async () => {
        const { hint, dock } = await stage(VIEWPORTS[2]);
        expect(dock.clearance()).toEqual({ bottom: 0, top: 0 });
        expect(hint.style.bottom).toBe('');
        expect(hint.style.top).toBe('');
        expect(hint.classList.contains('under-dock')).toBe(false);
    });
});

describe('view3dHintPlacement', () => {
    it('prefers the bottom whenever anything is docked there', () => {
        expect(view3dHintPlacement({ bottom: 40, top: 70 })).toEqual({ edge: 'bottom', offset: 40 + VIEW_3D_HINT_DOCK_GAP_PX });
    });

    it('goes under the dock only when the dock holds the top alone', () => {
        expect(view3dHintPlacement({ bottom: 0, top: 70 })).toEqual({ edge: 'top', offset: 70 + VIEW_3D_HINT_DOCK_GAP_PX });
    });

    it('leaves the stylesheet its 1em with nothing docked in the box', () => {
        expect(view3dHintPlacement({ bottom: 0, top: 0 })).toEqual({ edge: 'bottom', offset: null });
    });
});
