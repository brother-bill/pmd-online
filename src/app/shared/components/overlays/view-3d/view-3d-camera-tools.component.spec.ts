import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { afterEach, describe, expect, it } from 'vitest';

import { View3dCameraToolsComponent, type View3dCameraTool } from './view-3d-camera-tools.component';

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
});
