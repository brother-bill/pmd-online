import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { APP_ROOT } from '../../../../../testing/ui-font-metrics';
import { VIEW_3D_PHONE_CAROUSEL, VIEW_3D_PHONE_ROW, View3dCameraToolsComponent, view3dPhoneCarouselWidth, view3dPhoneRowSize, view3dToolSegments, type View3dCameraTool } from './view-3d-camera-tools.component';
import { tooltipText } from '../../../../../testing/tooltip-text';

const TOOLS: readonly View3dCameraTool[] = [
    { command: 'turnLeft', icon: 'rotate_left', name: 'Turn left', shortcut: ',' },
    { command: 'turnRight', icon: 'rotate_right', name: 'Turn right', shortcut: '.' },
];

@Component({
    imports: [View3dCameraToolsComponent],
    template: `<app-view-3d-camera-tools label="Camera" [tools]="tools" [collapsible]="collapsible()" toggleLabel="Camera buttons"
        [(collapsed)]="collapsed" (pressed)="pressed.push($event)" />`,
})
class HostComponent {
    readonly tools = TOOLS;
    readonly collapsible = signal(false);
    readonly collapsed = signal(false);
    readonly pressed: string[] = [];
}

function render(collapsible: boolean) {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.collapsible.set(collapsible);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const visible = () => [...el.querySelectorAll<HTMLButtonElement>('button')].filter(button => !button.closest('[hidden]'));
    const toggle = () => el.querySelector<HTMLButtonElement>('button.toggle');
    return { fixture, el, visible, toggle, host: fixture.componentInstance };
}

describe('View3dCameraToolsComponent', () => {
    // No pack loaded: every key comes back as itself, and the strip's arrows keep their own words.
    beforeEach(() => TestBed.configureTestingModule({ providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }] }));
    afterEach(() => {
        document.body.replaceChildren();
        TestBed.resetTestingModule();
    });

    it('draws a named group of icon buttons, each with its key, and no toggle by default', () => {
        const { el, visible, toggle, host } = render(false);
        const group = el.querySelector('app-view-3d-camera-tools')!;
        expect(group.getAttribute('role')).toBe('group');
        expect(group.getAttribute('aria-label')).toBe('Camera');
        expect(toggle()).toBeNull();
        expect(visible().map(button => button.getAttribute('aria-label'))).toEqual(['Turn left', 'Turn right']);
        expect(visible()[1].getAttribute('aria-keyshortcuts')).toBe('.');
        visible()[1].click();
        expect(host.pressed).toEqual(['turnRight']);
    });

    describe('compact (a touch device)', () => {
        it('leads with a disclosure toggle that folds the buttons away and back, keeping focus', () => {
            const { fixture, el, visible, toggle, host } = render(true);
            const button = toggle()!;
            const region = el.querySelector<HTMLElement>(`#${button.getAttribute('aria-controls')}`)!;
            expect(button.getAttribute('aria-label')).toBe('Camera buttons');
            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(region.hidden).toBe(false);
            expect(visible()).toHaveLength(3);
            button.focus();
            button.click();
            fixture.detectChanges();
            expect(host.collapsed()).toBe(true);
            expect(button.getAttribute('aria-expanded')).toBe('false');
            expect(region.hidden).toBe(true);
            expect(visible()).toEqual([button]);
            expect(document.activeElement).toBe(button);
            button.click();
            fixture.detectChanges();
            expect(host.collapsed()).toBe(false);
            expect(visible()).toHaveLength(3);
        });

        it('opens folded when its host says so, and Enter and Space both toggle it', () => {
            const fixture = TestBed.createComponent(HostComponent);
            fixture.componentInstance.collapsible.set(true);
            fixture.componentInstance.collapsed.set(true);
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;
            document.body.append(el);
            const button = el.querySelector<HTMLButtonElement>('button.toggle')!;
            expect(button.getAttribute('aria-expanded')).toBe('false');
            pressActivationKey(button, 'Enter');
            fixture.detectChanges();
            expect(fixture.componentInstance.collapsed()).toBe(false);
            pressActivationKey(button, ' ');
            fixture.detectChanges();
            expect(fixture.componentInstance.collapsed()).toBe(true);
        });
    });

    describe('the phone row (owner 2026-11-23, then 2026-11-30: icons only, ONE row that scrolls sideways)', () => {
        /** The camp's phone row as it builds it: the five camera icons (zoom one group), then Residents and Decorate (refused here). */
        const PANEL: readonly View3dCameraTool[] = [
            { command: 'turnLeft', icon: 'rotate_left', name: 'Turn left', shortcut: ',' },
            { command: 'turnRight', icon: 'rotate_right', name: 'Turn right', shortcut: '.' },
            { command: 'zoomIn', icon: 'zoom_in', name: 'Zoom in', shortcut: '=', group: 'Zoom' },
            { command: 'zoomOut', icon: 'zoom_out', name: 'Zoom out', shortcut: '-', group: 'Zoom' },
            { command: 'recentre', icon: 'recenter', name: 'Recenter camera', shortcut: 'C', labelled: false },
            { command: 'residents', icon: 'group', name: 'Residents', shortcut: 'G' },
            { command: 'decorate', icon: 'edit', name: 'Decorate', shortcut: 'F', refused: true, describedBy: 'why-not' },
        ];
        /** The house's walking row: zoom, recenter, Residents and Decorate. */
        const HOUSE: readonly View3dCameraTool[] = [
            { command: 'zoomIn', icon: 'zoom_in', name: 'Zoom in', group: 'Zoom' },
            { command: 'zoomOut', icon: 'zoom_out', name: 'Zoom out', group: 'Zoom' },
            { command: 'recentre', icon: 'recenter', name: 'Recenter camera' },
            { command: 'residents', icon: 'group', name: 'Residents' },
            { command: 'decorate', icon: 'edit', name: 'Decorate' },
        ];

        @Component({
            imports: [View3dCameraToolsComponent],
            template: `<app-view-3d-camera-tools label="Camera" [tools]="tools()" [panel]="panel()" scrollBackLabel="Back" scrollOnLabel="On" (pressed)="pressed.push($event)" />`,
        })
        class PanelHost {
            readonly tools = signal<readonly View3dCameraTool[]>(PANEL);
            readonly panel = signal(true);
            readonly pressed: string[] = [];
        }

        function renderPanel(tools: readonly View3dCameraTool[] = PANEL) {
            const fixture = TestBed.createComponent(PanelHost);
            fixture.componentInstance.tools.set(tools);
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;
            document.body.append(el);
            const group = el.querySelector<HTMLElement>('app-view-3d-camera-tools')!;
            const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('button[data-command]')];
            return { fixture, el, group, buttons, host: fixture.componentInstance };
        }

        it('draws every button as an icon alone, named by aria-label and titled, with its key only in aria-keyshortcuts', () => {
            const { group, buttons } = renderPanel();
            expect(group.getAttribute('role')).toBe('group');
            expect(group.getAttribute('aria-label')).toBe('Camera');
            expect(group.classList).toContain('touch-panel');
            expect(buttons().map(button => button.getAttribute('aria-label'))).toEqual(PANEL.map(tool => tool.name));
            for (const [i, button] of buttons().entries()) {
                expect(button.querySelector('lib-icon')).not.toBeNull();
                // No words, and no "[F]" / "[J]" key text: the icon is all that is drawn.
                expect(button.querySelector('.label')).toBeNull();
                expect(button.textContent?.trim()).toBe('');
                expect(button.classList).not.toContain('labelled');
                expect(tooltipText(button)).toBe(PANEL[i].name);
                expect(button.getAttribute('aria-keyshortcuts')).toBe(PANEL[i].shortcut);
                expect(button.hasAttribute('libgamebtn')).toBe(true);
            }
        });

        it('draws Recenter as an icon too, even where the camera table labels it for a wide screen', () => {
            const tools = PANEL.map(tool => (tool.command === 'recentre' ? { ...tool, labelled: true } : tool));
            const { buttons } = renderPanel(tools);
            const recentre = buttons().find(button => button.dataset['command'] === 'recentre')!;
            expect(recentre.getAttribute('aria-label')).toBe('Recenter camera');
            expect(tooltipText(recentre)).toBe('Recenter camera');
            expect(recentre.textContent?.trim()).toBe('');
        });

        it('is ngx-ui\'s scroll strip: one row, every button inside it, zoom in and out one named group', () => {
            const { el, buttons } = renderPanel();
            const strip = el.querySelector('lib-game-scroll-strip')!;
            expect(strip).not.toBeNull();
            expect(buttons().every(button => strip.contains(button))).toBe(true);
            const zoom = el.querySelector<HTMLElement>('.tool-group')!;
            expect(zoom.getAttribute('role')).toBe('group');
            expect(zoom.getAttribute('aria-label')).toBe('Zoom');
            expect([...zoom.querySelectorAll('button')].map(button => button.dataset['command'])).toEqual(['zoomIn', 'zoomOut']);
            // Only the zoom pair is grouped: every other button is a segment of its own.
            expect(el.querySelectorAll('.tool-group')).toHaveLength(1);
            expect(el.querySelectorAll('.segment')).toHaveLength(6);
            // The strip's arrows are a pointer's shortcut, out of the tab order and hidden from a reader.
            for (const arrow of el.querySelectorAll<HTMLButtonElement>('.lib-game-scroll-strip__arrow')) {
                expect(arrow.getAttribute('tabindex')).toBe('-1');
                expect(arrow.getAttribute('aria-hidden')).toBe('true');
            }
            expect(el.querySelector('.lib-game-scroll-strip__arrow--prev')?.getAttribute('title')).toBe('Back');
        });

        it('every button is its own tab stop, in reading order, so Tab and the pad\'s walk reach each one', () => {
            const { buttons } = renderPanel(HOUSE);
            expect(buttons().map(button => button.dataset['command'])).toEqual(HOUSE.map(tool => tool.command));
            for (const button of buttons()) {
                expect(button.tabIndex).toBe(0);
                button.focus();
                expect(document.activeElement).toBe(button);
            }
        });

        it('draws a refused button\'s reason itself, an sr-only line it is described by', () => {
            const tools = PANEL.map(tool => (tool.command === 'decorate' ? { ...tool, describedBy: null, reason: 'There is no room in a tent.' } : tool));
            const { buttons } = renderPanel(tools);
            const decorate = buttons().find(button => button.dataset['command'] === 'decorate')!;
            const line = document.getElementById(decorate.getAttribute('aria-describedby')!)!;
            expect(line.textContent).toBe('There is no room in a tent.');
            expect(line.classList).toContain('sr-only');
        });

        it('a refused button stays pressable and focusable: aria-disabled, described by its reason, and the press still reaches the host', () => {
            const { buttons, host } = renderPanel();
            const decorate = buttons().find(button => button.dataset['command'] === 'decorate')!;
            expect(decorate.disabled).toBe(false);
            expect(decorate.getAttribute('aria-disabled')).toBe('true');
            expect(decorate.getAttribute('aria-describedby')).toBe('why-not');
            decorate.focus();
            expect(document.activeElement).toBe(decorate);
            decorate.click();
            buttons().find(button => button.dataset['command'] === 'residents')!.click();
            expect(host.pressed).toEqual(['decorate', 'residents']);
            // Only a refused one says so.
            expect(buttons().filter(button => button.hasAttribute('aria-disabled'))).toEqual([decorate]);
        });

        it('Enter and Space both press a row button', () => {
            const { buttons, host } = renderPanel();
            const residents = buttons().find(button => button.dataset['command'] === 'residents')!;
            pressActivationKey(residents, 'Enter');
            pressActivationKey(residents, ' ');
            expect(host.pressed).toEqual(['residents', 'residents']);
        });

        it('publishes its count and runs, for its natural width (view3dPhoneRowSize)', () => {
            const { group } = renderPanel();
            expect(group.style.getPropertyValue('--view3d-row-tools')).toBe(String(PANEL.length));
            expect(group.style.getPropertyValue('--view3d-row-segments')).toBe('6');
            const css = readFileSync(join(APP_ROOT, 'src/app/features/home/ui/view-3d-hint/view-3d-camera-tools.component.ts'), 'utf8');
            // The box is the 44 px tap target, through the host's real px; the glyph keeps its 1.2em.
            expect(css).toMatch(/--view3d-row-tool:\s*calc\(44 \* var\(--view3d-px, 1px\)\)/);
            expect(css).toMatch(/:host\(\.touch-panel\)\s*\.tool\s*\{[^}]*min-height:\s*var\(--view3d-row-tool\)/);
            expect(css).toMatch(/\.tool\s+lib-icon\s*\{[^}]*font-size:\s*1\.2em/);
            // Its width is its buttons' arithmetic, capped by its box: a row too long scrolls, it never wraps.
            expect(css).toMatch(/:host\(\.touch-panel\)\s*\{[^}]*max-width:\s*100%[^}]*width:\s*calc\(var\(--view3d-row-tools/);
            expect(css).not.toMatch(/:host\(\.touch-panel\)[^}]*(display:\s*grid|flex-wrap:\s*wrap)/);
            // A scroll comes to rest on a segment.
            expect(css).toMatch(/\.segment\s*\{[^}]*scroll-snap-align:\s*start/);
        });

        it('off the row, nothing of it: the strip keeps Recenter\'s words, no scroll strip and no row sizes', () => {
            const fixture = TestBed.createComponent(PanelHost);
            fixture.componentInstance.panel.set(false);
            fixture.componentInstance.tools.set(PANEL.map(tool => (tool.command === 'recentre' ? { ...tool, labelled: true } : tool)));
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;
            const group = el.querySelector<HTMLElement>('app-view-3d-camera-tools')!;
            expect(group.classList).not.toContain('touch-panel');
            expect(group.style.getPropertyValue('--view3d-row-tools')).toBe('');
            expect(el.querySelector('lib-game-scroll-strip')).toBeNull();
            expect(el.querySelector('.tool-group')).toBeNull();
            const recentre = el.querySelector<HTMLButtonElement>('button[data-command="recentre"]')!;
            expect(recentre.querySelector('.label')?.textContent).toBe('Recenter camera');
            expect(recentre.getAttribute('aria-label')).toBeNull();
        });
    });

    describe('the phone row\'s layout rules (VIEW_3D_PHONE_ROW)', () => {
        it('groups neighbors with the same name and nothing else', () => {
            const segments = view3dToolSegments([
                { command: 'a', icon: 'zoom_in', name: 'A', group: 'Zoom' },
                { command: 'b', icon: 'zoom_out', name: 'B', group: 'Zoom' },
                { command: 'c', icon: 'recenter', name: 'C' },
                { command: 'd', icon: 'edit', name: 'D', group: 'Zoom' },
            ]);
            expect(segments.map(segment => [segment.group, segment.tools.map(tool => tool.command)])).toEqual([
                ['Zoom', ['a', 'b']], [null, ['c']], ['Zoom', ['d']],
            ]);
        });

        it('every button is a 44 px finger target (2.5.5), whatever the count', () => {
            expect(VIEW_3D_PHONE_ROW.toolPx).toBeGreaterThanOrEqual(44);
            for (const count of [1, 3, 6, 7, 12]) {
                // One row high: the button and the frame, never a second row.
                expect(view3dPhoneRowSize(count).h).toBe(VIEW_3D_PHONE_ROW.toolPx + 2 * (VIEW_3D_PHONE_ROW.padPx + VIEW_3D_PHONE_ROW.borderPx));
            }
            expect(view3dPhoneRowSize(7, 6)).toEqual({ w: 7 * 44 + 5 * 4 + 8, h: 52 });
        });

        /**
         * The three phone widths the ticket names, held upright: the row
         * stands at the view's inset off the top left (0.4em of the camp's
         * 12 px x 1.3 font floor each side, rounded up), and is ONE row at
         * each. Where its buttons are wider than the view it is the view's
         * width and scrolls; its height never changes.
         */
        it.each([320, 390, 430])('at %d px wide the camp\'s seven and the house\'s six are one 52 px row, scrolling only past the view', width => {
            const inset = Math.ceil(0.4 * 12 * 1.3);
            const room = width - 2 * inset;
            for (const [count, segments] of [[7, 6], [6, 5]] as const) {
                const natural = view3dPhoneRowSize(count, segments);
                const drawn = Math.min(natural.w, room);
                expect(natural.h, `${count} buttons at ${width}`).toBe(52);
                expect(drawn).toBeLessThanOrEqual(room);
                const scrolls = natural.w > room;
                // The house's six fit every width; the camp's seven scroll only at 320.
                expect(scrolls, `${count} buttons at ${width}`).toBe(count === 7 && width === 320);
            }
            // Under half of the camp's canvas, the 16:9 strip a phone held upright gives it (219 px tall at 390).
            expect(52 + inset).toBeLessThan((width * 9) / 16 / 2);
        });
    });

    /**
     * On a phone's screen the row is a carousel of two (owner 2026-12-01:
     * "showing 6 icons horizontally blocks a lot of the top of the screen,
     * maybe we should only allow 2 at a time with scrolling/arrows to slide
     * between"). The strip it is (ngx-ui's lib-game-scroll-strip) does the
     * swipe, the arrows, the focus reveal and the reduced-motion page; this
     * holds the numbers and the query. `camp-phone-layout.spec.ts` slides it
     * in a browser by touch and by Tab.
     */
    describe('the phone row as a carousel of two (owner 2026-12-01)', () => {
        const css = readFileSync(join(APP_ROOT, 'src/app/features/home/ui/view-3d-hint/view-3d-camera-tools.component.ts'), 'utf8');
        const block = css.slice(css.indexOf('@media (max-width: 600px), (orientation: landscape) and (max-height: 500px) {'));

        it('is two 44 px icons between two 44 px arrows, 196 px with its frame', () => {
            expect(VIEW_3D_PHONE_CAROUSEL).toBe(2);
            expect(view3dPhoneCarouselWidth()).toBe(2 * 44 + 4 + 2 * (44 + 4) + 2 * (3 + 1));
            expect(view3dPhoneCarouselWidth()).toBe(196);
            // A row of three (the decorating view's zoom pair and Recenter) fits in less: no arrows there.
            expect(view3dPhoneRowSize(3, 2).w).toBeLessThan(view3dPhoneCarouselWidth());
            // The camp's seven and the house's six do not: they slide.
            expect(view3dPhoneRowSize(7, 6).w).toBeGreaterThan(view3dPhoneCarouselWidth());
            expect(view3dPhoneRowSize(6, 5).w).toBeGreaterThan(view3dPhoneCarouselWidth());
        });

        it('caps the row at that width on a phone\'s screen only, its arrows a finger\'s, a slide resting on a segment', () => {
            expect(block.length, 'no phone-screen block').toBeGreaterThan(0);
            expect(block).toContain('--view3d-row-arrow: calc(44 * var(--view3d-px, 1px));');
            expect(block).toContain('max-width: min(100%, calc(2 * var(--view3d-row-tool) + 3 * var(--view3d-row-gap) + 2 * var(--view3d-row-arrow) + 2 * var(--view3d-row-pad) + 2px));');
            expect(block).toContain('.row { --lib-game-scroll-strip-arrow-width: var(--view3d-row-arrow); }');
            expect(block).toContain('scroll-snap-type: x mandatory;');
            // …resting on a segment's start or its end, so a focus reveal (by the end) stays put.
            expect(block).toContain('.segment > .tool:last-child { scroll-snap-align: end; }');
            // A tablet's or a desktop's screen keeps the whole row: the cap is inside the phone query only.
            expect(css.slice(0, css.indexOf('@media (max-width: 600px)'))).not.toContain('--view3d-row-arrow');
        });
    });
});

