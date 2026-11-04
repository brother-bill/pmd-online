import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { InputGlyphComponent, inputGlyphView } from './input-glyph.component';
import { InputDeviceService, type InputDevice } from '../../../core/services/input/input-device.service';
import { FACE_GLYPH_BUTTONS, FACE_GLYPH_KEYS } from '../overlays/dungeon-hud-overlay/dungeon-hud-toolbar.component';
import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS } from '../../config/dungeon.config';

/** The reusable input hint (owner 2026-11-03): a key cap or the pad's own button. */
describe('inputGlyphView', () => {
    it('a key cap on keyboard, upper-cased', () => {
        expect(inputGlyphView('keyboard', ['z'], [LibGamepadButton.Y])).toEqual({ kind: 'key', label: 'Z', shape: 'cap', tone: null });
    });

    it('a named key prints short, as prompt sentences spell it (PgUp, not PageUp)', () => {
        expect(inputGlyphView('keyboard', ['PageUp'], []).label).toBe('PgUp');
        expect(inputGlyphView('keyboard', ['PageDown'], []).label).toBe('PgDn');
        expect(inputGlyphView('keyboard', ['Enter'], []).label).toBe('Enter');
        expect(inputGlyphView('keyboard', ['ArrowUp'], []).label).toBe('↑');
    });

    it('the pad’s own face button, coloured, on a pad', () => {
        expect(inputGlyphView('gamepad', ['z'], [LibGamepadButton.Y])).toEqual({ kind: 'pad', label: 'Y', shape: 'face', tone: 'y' });
        expect(inputGlyphView('gamepad', [], [LibGamepadButton.A]).tone).toBe('a');
    });

    it('a shoulder or system button is a pill', () => {
        expect(inputGlyphView('gamepad', [], [LibGamepadButton.RB])).toMatchObject({ label: 'RB', shape: 'pill', tone: null });
    });

    it('nothing on touch, or with no binding for the device', () => {
        expect(inputGlyphView('touch', ['z'], [LibGamepadButton.Y]).kind).toBe('none');
        expect(inputGlyphView('gamepad', ['z'], []).kind).toBe('none');
    });
});

describe('the Face binding the toolbar draws', () => {
    it('is the binding Face in place really reads: Z on a keyboard, Y on a pad', () => {
        expect(FACE_GLYPH_KEYS).toEqual(['z']);
        expect(FACE_IN_PLACE_KEYS).toContain('Z');
        expect(FACE_GLYPH_BUTTONS).toEqual([FACE_IN_PLACE_BUTTON]);
        expect(FACE_IN_PLACE_BUTTON).toBe(LibGamepadButton.Y);
    });
});

describe('app-input-glyph', () => {
    function render(device: InputDevice) {
        const current = signal<InputDevice>(device);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [InputGlyphComponent],
            providers: [{ provide: InputDeviceService, useValue: { device: current } }],
        });
        const fixture = TestBed.createComponent(InputGlyphComponent);
        fixture.componentRef.setInput('keys', ['z']);
        fixture.componentRef.setInput('buttons', [LibGamepadButton.Y]);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        return { fixture, host, current };
    }

    it('follows the device the player is on, and is decorative', () => {
        const view = render('keyboard');
        expect(view.host.getAttribute('aria-hidden')).toBe('true');
        expect(view.host.textContent?.trim()).toBe('Z');
        view.current.set('gamepad');
        view.fixture.detectChanges();
        expect(view.host.querySelector('.glyph')?.getAttribute('data-tone')).toBe('y');
        view.current.set('touch');
        view.fixture.detectChanges();
        expect(view.host.classList.contains('empty')).toBe(true);
    });
});
