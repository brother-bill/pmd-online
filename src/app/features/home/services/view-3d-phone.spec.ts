import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BreakpointObserver, type BreakpointState } from '@angular/cdk/layout';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { UI_PHONE_MAX_SHORT_SIDE_PX } from '../../../shared/config/ui-scale.config';
import { VIEW_3D_PHONE_MAX_WIDTH_PX, VIEW_3D_PHONE_SIDE_QUERY, VIEW_3D_PHONE_SIDE_SHARE, VIEW_3D_PHONE_WIDTH_QUERY, VIEW_3D_SHEET_FULL_QUERY, VIEW_3D_SHEET_NEED_PX, View3dPhoneService } from './view-3d-phone.service';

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
        expect(asked).toEqual([VIEW_3D_PHONE_WIDTH_QUERY, VIEW_3D_PHONE_SIDE_QUERY]);
    });

    it('follows the window live: narrowed, then widened again', () => {
        const { service, narrow } = phone({ touch: false, narrow: false });
        expect(service.isPhone()).toBe(false);
        narrow.next({ matches: true, breakpoints: {} });
        expect(service.isPhone()).toBe(true);
        narrow.next({ matches: false, breakpoints: {} });
        expect(service.isPhone()).toBe(false);
    });

    it('is the width the docked editor turns into a bottom sheet at, in every stylesheet', () => {
        expect(VIEW_3D_PHONE_WIDTH_QUERY).toBe(`(max-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX}px)`);
        const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
        for (const path of ['src/app/features/home/ui/home-3d/home-3d-overlay.component.ts', 'src/app/features/home/ui/home-editor/home-editor.component.ts', 'src/app/features/home/ui/home-editor/_finger-sheet.scss']) {
            const widths = [...read(path).matchAll(/@media \(max-width: (\d+)px\)/g)].map(match => Number(match[1]));
            expect(widths, path).toContain(VIEW_3D_PHONE_MAX_WIDTH_PX);
        }
    });
    it('is the shape the docked editor turns into a side sheet at, in every stylesheet (the landscape pass)', () => {
        // A phone on its side: as short as a phone, wider than the bottom sheet's width.
        expect(VIEW_3D_PHONE_SIDE_QUERY).toBe(`(orientation: landscape) and (max-height: ${UI_PHONE_MAX_SHORT_SIDE_PX}px) and (min-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX + 1}px)`);
        expect(VIEW_3D_PHONE_SIDE_SHARE).toBe(0.4);
        const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
        for (const path of ['src/app/features/home/ui/home-3d/home-3d-overlay.component.ts', 'src/app/features/home/ui/home-editor/home-editor.component.ts', 'src/app/features/home/ui/home-editor/_finger-sheet.scss']) {
            expect(read(path), path).toContain(`@media ${VIEW_3D_PHONE_SIDE_QUERY} {`);
        }
        // The three phone shapes the browser spec walks are each one of the two sheets, never both.
        const matches = (query: string, w: number, h: number) => {
            const width = /max-width: (\d+)px/.exec(query);
            if (!query.includes('orientation')) return w <= Number(width![1]);
            return w > h && h <= UI_PHONE_MAX_SHORT_SIDE_PX && w > VIEW_3D_PHONE_MAX_WIDTH_PX;
        };
        for (const [w, h, side] of [[390, 844, false], [844, 390, true], [844, 300, true], [932, 430, true], [1280, 720, false]] as const) {
            expect(matches(VIEW_3D_PHONE_SIDE_QUERY, w, h), `${w}x${h} side`).toBe(side);
            expect(matches(VIEW_3D_PHONE_WIDTH_QUERY, w, h), `${w}x${h} bottom`).toBe(w <= VIEW_3D_PHONE_MAX_WIDTH_PX);
        }
    });

    it('is the shape the open Bag goes full screen at, in both stylesheets (owner 2026-12-01)', () => {
        // Upright: half the height under what a sheet needs; on its side: every phone.
        expect(VIEW_3D_SHEET_FULL_QUERY).toBe(
            `(max-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX}px) and (max-height: ${2 * VIEW_3D_SHEET_NEED_PX - 1}px), ` +
            `(orientation: landscape) and (max-height: 430px) and (min-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX + 1}px)`,
        );
        const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
        for (const path of ['src/app/features/home/ui/home-3d/home-3d-overlay.component.ts', 'src/app/features/home/ui/home-editor/home-editor.component.ts']) {
            expect(read(path), path).toContain(`@media ${VIEW_3D_SHEET_FULL_QUERY} {`);
        }
        // The shapes the browser specs walk: Safari's upright iPhone and both sideways ones go full screen.
        const full = (w: number, h: number) =>
            (w <= VIEW_3D_PHONE_MAX_WIDTH_PX && h < 2 * VIEW_3D_SHEET_NEED_PX) || (w > h && h <= 430 && w > VIEW_3D_PHONE_MAX_WIDTH_PX);
        for (const [w, h, expected] of [[390, 844, false], [390, 664, true], [844, 390, true], [844, 300, true], [932, 430, true], [1000, 480, false], [1280, 720, false]] as const) {
            expect(full(w, h), `${w}x${h}`).toBe(expected);
        }
    });

    it('a phone sheet is either sheet: the 3D surface draws no bar there', () => {
        const { service, narrow } = phone({ touch: true, narrow: false });
        expect(service.sheet()).toBe(false);
        narrow.next({ matches: true, breakpoints: {} });
        expect(service.sheet()).toBe(true);
    });
});
