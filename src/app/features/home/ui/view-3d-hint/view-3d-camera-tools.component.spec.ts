import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { afterEach, describe, expect, it } from 'vitest';

import { APP_ROOT } from '../../../../../testing/ui-font-metrics';
import { VIEW_3D_TOUCH_PANEL, View3dCameraToolsComponent, view3dTouchPanelSize, type View3dCameraTool } from './view-3d-camera-tools.component';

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

    describe('the touch panel (owner 2026-11-23: icons only, smaller boxes)', () => {
        /** The camp's touch panel as it builds it: the five camera icons, then Decorate (refused here) and "2D view". */
        const PANEL: readonly View3dCameraTool[] = [
            { command: 'turnLeft', icon: 'rotate_left', name: 'Turn left', shortcut: ',' },
            { command: 'turnRight', icon: 'rotate_right', name: 'Turn right', shortcut: '.' },
            { command: 'zoomIn', icon: 'zoom_in', name: 'Zoom in', shortcut: '=' },
            { command: 'zoomOut', icon: 'zoom_out', name: 'Zoom out', shortcut: '-' },
            { command: 'recentre', icon: 'recenter', name: 'Recenter camera', shortcut: 'C', labelled: false },
            { command: 'decorate', icon: 'edit', name: 'Decorate', shortcut: 'F', refused: true, describedBy: 'why-not' },
            { command: 'to2d', icon: '2d', name: '2D view', shortcut: 'J' },
        ];

        @Component({
            imports: [View3dCameraToolsComponent],
            template: `<app-view-3d-camera-tools label="Camera" [tools]="tools()" [panel]="panel()" (pressed)="pressed.push($event)" />`,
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
            const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('button')];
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
                expect(button.getAttribute('title')).toBe(PANEL[i].name);
                expect(button.getAttribute('aria-keyshortcuts')).toBe(PANEL[i].shortcut);
                expect(button.hasAttribute('libgamebtn')).toBe(true);
            }
        });

        it('draws Recenter as an icon too, even where the camera table labels it for a wide screen', () => {
            const tools = PANEL.map(tool => (tool.command === 'recentre' ? { ...tool, labelled: true } : tool));
            const { buttons } = renderPanel(tools);
            const recentre = buttons().find(button => button.dataset['command'] === 'recentre')!;
            expect(recentre.getAttribute('aria-label')).toBe('Recenter camera');
            expect(recentre.textContent?.trim()).toBe('');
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
            buttons().find(button => button.dataset['command'] === 'to2d')!.click();
            expect(host.pressed).toEqual(['decorate', 'to2d']);
            // Only a refused one says so.
            expect(buttons().filter(button => button.hasAttribute('aria-disabled'))).toEqual([decorate]);
        });

        it('Enter and Space both press a panel button', () => {
            const { buttons, host } = renderPanel();
            const to2d = buttons().find(button => button.dataset['command'] === 'to2d')!;
            pressActivationKey(to2d, 'Enter');
            pressActivationKey(to2d, ' ');
            expect(host.pressed).toEqual(['to2d', 'to2d']);
        });

        it('sizes its boxes from VIEW_3D_TOUCH_PANEL: 28px, over 2.5.8\'s 24px, two columns, 4px apart', () => {
            const { group } = renderPanel();
            expect(VIEW_3D_TOUCH_PANEL.toolPx).toBeGreaterThanOrEqual(24);
            expect(VIEW_3D_TOUCH_PANEL.toolPx).toBeLessThan(32);
            expect(VIEW_3D_TOUCH_PANEL.gapPx).toBeGreaterThanOrEqual(4);
            expect(group.style.getPropertyValue('--view3d-panel-tool')).toBe(`${VIEW_3D_TOUCH_PANEL.toolPx}px`);
            expect(group.style.getPropertyValue('--view3d-panel-gap')).toBe(`${VIEW_3D_TOUCH_PANEL.gapPx}px`);
            expect(group.style.getPropertyValue('--view3d-panel-pad')).toBe(`${VIEW_3D_TOUCH_PANEL.padPx}px`);
            expect(group.style.getPropertyValue('--view3d-panel-columns')).toBe(String(VIEW_3D_TOUCH_PANEL.columns));
            // The glyph keeps its size; the box is the floor, not glyph plus a fat padding.
            const css = readFileSync(join(APP_ROOT, 'src/app/features/home/ui/view-3d-hint/view-3d-camera-tools.component.ts'), 'utf8');
            expect(css).toMatch(/:host\(\.touch-panel\)[^}]*display:\s*grid/);
            expect(css).toMatch(/\.touch-panel\)\s*\.tool\s*\{[^}]*min-width:\s*max\(var\(--view3d-panel-tool,\s*28px\),\s*1\.5em\)/);
            expect(css).toMatch(/\.tool\s+lib-icon\s*\{[^}]*font-size:\s*1\.2em/);
        });

        it('off the panel, nothing of it: the strip keeps Recenter\'s words and no panel sizes', () => {
            const fixture = TestBed.createComponent(PanelHost);
            fixture.componentInstance.panel.set(false);
            fixture.componentInstance.tools.set(PANEL.map(tool => (tool.command === 'recentre' ? { ...tool, labelled: true } : tool)));
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;
            const group = el.querySelector<HTMLElement>('app-view-3d-camera-tools')!;
            expect(group.classList).not.toContain('touch-panel');
            expect(group.style.getPropertyValue('--view3d-panel-tool')).toBe('');
            const recentre = el.querySelector<HTMLButtonElement>('button[data-command="recentre"]')!;
            expect(recentre.querySelector('.label')?.textContent).toBe('Recenter camera');
            expect(recentre.getAttribute('aria-label')).toBeNull();
        });

        /**
         * The panel on the two phone shapes the owner checked, held upright
         * (390x844: the plot's canvas is the strip at the top, 390x180 as measured in the e2e build,
         * with the chat docked under it) and on its side (844x390: the canvas
         * fills the screen, the dock's row top right, the deck's stick bottom
         * left). It stands at the view's 0.4em inset off the top left. The
         * walker is the middle of the canvas, and the prompt and the chat
         * bubbles stand over it or what it faces, in the middle third.
         */
        it.each([
            { shape: '390x844', canvas: { w: 390, h: 180 }, dockInCanvas: false },
            { shape: '844x390', canvas: { w: 844, h: 390 }, dockInCanvas: true },
        ])('at $shape the seven-button panel fits the corner, clear of the walker, the prompt, the dock and the stick', ({ canvas, dockInCanvas }) => {
            const size = view3dTouchPanelSize(PANEL.length);
            // Two columns of four rows (the last row one): 2 x 28 + 4 + 2 x (3 + 1), 4 x 28 + 3 x 4 + 8.
            expect(size).toEqual({ w: 68, h: 132 });
            // The view's 0.4em inset at its 12px font floor times the 1.3 magnification floor, rounded up.
            const inset = Math.ceil(0.4 * 12 * 1.3);
            const panel = { left: inset, top: inset, right: inset + size.w, bottom: inset + size.h };
            expect(panel.bottom, 'inside the canvas').toBeLessThan(canvas.h);
            expect(panel.right, 'clear of the middle third: the walker, the prompt, the bubbles').toBeLessThan(canvas.w / 3);
            if (dockInCanvas) {
                // The landscape dock is a row along the top right; the deck's stick sits in the lower half, bottom left.
                expect(panel.right).toBeLessThan(canvas.w / 2);
                expect(panel.bottom).toBeLessThan(canvas.h / 2);
            }
        });
    });
});
