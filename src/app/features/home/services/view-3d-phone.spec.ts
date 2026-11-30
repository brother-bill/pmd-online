import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BreakpointObserver, type BreakpointState } from '@angular/cdk/layout';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { VIEW_3D_PHONE_MAX_WIDTH_PX, VIEW_3D_PHONE_WIDTH_QUERY, View3dPhoneService } from './view-3d-phone.service';

/** The service over a touch screen or not, and a window as narrow as a phone or not. */
function phone(options: { touch: boolean; narrow: boolean }) {
    const narrow = new BehaviorSubject<BreakpointState>({ matches: options.narrow, breakpoints: {} });
    const asked: unknown[] = [];
    TestBed.configureTestingModule({
        providers: [
            { provide: TouchDeviceService, useValue: { isTouchDevice: signal(options.touch) } },
            { provide: BreakpointObserver, useValue: { observe: (query: unknown) => { asked.push(query); return narrow; } } },
        ],
    });
    return { service: TestBed.inject(View3dPhoneService), narrow, asked };
}

describe('View3dPhoneService — when the 3D camp and house draw their phone HUD (owner 2026-11-30)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it.each([
        { touch: true, narrow: false, phone: true, why: 'a touch screen, phone or tablet' },
        { touch: false, narrow: true, phone: true, why: 'a window as narrow as a phone' },
        { touch: true, narrow: true, phone: true, why: 'a phone' },
        { touch: false, narrow: false, phone: false, why: 'a desktop window' },
    ])('$why: $phone', ({ touch, narrow, phone: expected }) => {
        const { service, asked } = phone({ touch, narrow });
        expect(service.isPhone()).toBe(expected);
        expect(asked).toEqual([VIEW_3D_PHONE_WIDTH_QUERY]);
    });

    it('follows the window live: narrowed, then widened again', () => {
        const { service, narrow } = phone({ touch: false, narrow: false });
        expect(service.isPhone()).toBe(false);
        narrow.next({ matches: true, breakpoints: {} });
        expect(service.isPhone()).toBe(true);
        narrow.next({ matches: false, breakpoints: {} });
        expect(service.isPhone()).toBe(false);
    });

    it('is the width the docked editor turns into a bottom sheet at, in both stylesheets', () => {
        expect(VIEW_3D_PHONE_WIDTH_QUERY).toBe(`(max-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX}px)`);
        const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
        for (const path of ['src/app/features/home/ui/home-3d/home-3d-overlay.component.ts', 'src/app/features/home/ui/home-editor/home-editor.component.ts']) {
            const widths = [...read(path).matchAll(/@media \(max-width: (\d+)px\)/g)].map(match => Number(match[1]));
            expect(widths, path).toContain(VIEW_3D_PHONE_MAX_WIDTH_PX);
        }
    });
});
