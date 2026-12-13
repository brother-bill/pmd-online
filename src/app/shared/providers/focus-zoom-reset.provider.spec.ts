import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import { installFocusZoomReset, provideFocusZoomReset } from './focus-zoom-reset.provider';

/**
 * A text field that zoomed the page in (iOS, a field under 16px) leaves it
 * zoomed, and the game blocks the pinch that would undo it (Discord #bugs,
 * 2026-12-10). The reset puts the viewport back when the field lets go, and
 * only for a zoom the field made.
 */
describe('installFocusZoomReset', () => {
    const CONTENT = 'width=device-width, initial-scale=1, viewport-fit=cover';
    let meta: HTMLMetaElement;
    let field: HTMLInputElement;
    let button: HTMLButtonElement;
    let viewport: { scale: number };
    let uninstall: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        meta = document.createElement('meta');
        meta.name = 'viewport';
        meta.content = CONTENT;
        document.head.append(meta);
        field = document.createElement('input');
        button = document.createElement('button');
        document.body.append(field, button);
        viewport = { scale: 1 };
        uninstall = installFocusZoomReset(document, viewport, 300);
    });

    afterEach(() => {
        uninstall();
        meta.remove();
        field.remove();
        button.remove();
        vi.useRealTimers();
    });

    it('caps the scale for a moment when a field leaves the page zoomed, then puts the meta back', () => {
        field.focus();
        viewport.scale = 1.6; // iOS zooming onto the field
        field.blur();
        expect(meta.content).toBe(`${CONTENT}, maximum-scale=1`);
        vi.advanceTimersByTime(299);
        expect(meta.content).toBe(`${CONTENT}, maximum-scale=1`);
        vi.advanceTimersByTime(1);
        expect(meta.content).toBe(CONTENT);
    });

    it('leaves the viewport alone when the field did not zoom', () => {
        field.focus();
        field.blur();
        expect(meta.content).toBe(CONTENT);
    });

    it('leaves a zoom the player pinched before tapping the field', () => {
        viewport.scale = 2;
        field.focus();
        field.blur();
        expect(meta.content).toBe(CONTENT);
    });

    it('ignores controls that take no typed text', () => {
        button.focus();
        viewport.scale = 1.6;
        button.blur();
        expect(meta.content).toBe(CONTENT);
    });

    it('never stacks a second cap while the first is up', () => {
        field.focus();
        viewport.scale = 1.6;
        field.blur();
        viewport.scale = 1;
        field.focus();
        viewport.scale = 1.6;
        field.blur();
        expect(meta.content).toBe(`${CONTENT}, maximum-scale=1`);
        vi.advanceTimersByTime(300);
        expect(meta.content).toBe(CONTENT);
    });

    it('puts the meta back and stops listening when uninstalled', () => {
        field.focus();
        viewport.scale = 1.6;
        field.blur();
        uninstall();
        expect(meta.content).toBe(CONTENT);
        viewport.scale = 1;
        field.focus();
        viewport.scale = 1.6;
        field.blur();
        expect(meta.content).toBe(CONTENT);
    });

    it('does nothing without a visual viewport or a viewport meta', () => {
        uninstall();
        uninstall = installFocusZoomReset(document, null, 300);
        field.focus();
        viewport.scale = 1.6;
        field.blur();
        expect(meta.content).toBe(CONTENT);
    });
});

describe('provideFocusZoomReset', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('installs on the app document without a visual viewport (jsdom) and tears down cleanly', () => {
        TestBed.configureTestingModule({ providers: [provideFocusZoomReset()] });
        // Injecting anything builds the environment injector and runs the initializer.
        expect(TestBed.inject(DOCUMENT)).toBe(document);
        expect(() => TestBed.resetTestingModule()).not.toThrow();
    });
});
