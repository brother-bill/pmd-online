import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LIB_GAME_GLYPH_DEVICE, LibGameGlyphComponent, LibGamepadButton, LibGamepadInputDevice } from '@singularity/ngx-ui';
import { FACE_GLYPH_BUTTONS, FACE_GLYPH_KEYS } from '../../../shared/components/overlays/dungeon-hud-overlay/dungeon-hud-toolbar.component';
import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS } from '../../../shared/config/dungeon.config';
import { InputDeviceService } from './input-device.service';
import { inputGlyphDevice, provideInputGlyphDevice } from './input-glyph-device';

/**
 * The input hint beside a HUD control (owner 2026-11-03) is ngx-ui's
 * `lib-game-glyph` since audit LIB-04. What is pmd-online's own is which
 * device it draws for: `InputDeviceService`'s, which sees touch and tells
 * the on-screen pad from a real one, where the lib's own last device
 * sees neither.
 */
describe('inputGlyphDevice', () => {
    it('a key cap on keys and mouse, the pad on a pad, nothing on touch', () => {
        expect(inputGlyphDevice('keyboard')).toBe(LibGamepadInputDevice.KEYBOARD);
        expect(inputGlyphDevice('gamepad')).toBe(LibGamepadInputDevice.GAMEPAD);
        expect(inputGlyphDevice('touch')).toBeNull();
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

@Component({
    imports: [LibGameGlyphComponent],
    template: `<lib-game-glyph decorative [keys]="keys" [buttons]="buttons" />`,
})
class HostComponent {
    readonly keys = ['shift+p'];
    readonly buttons = [LibGamepadButton.Y];
}

describe('provideInputGlyphDevice', () => {
    function render() {
        TestBed.configureTestingModule({ imports: [HostComponent], providers: [provideInputGlyphDevice()] });
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        const glyph = () => {
            fixture.detectChanges();
            return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('lib-game-glyph')!;
        };
        return { glyph, device: TestBed.inject(InputDeviceService) };
    }

    it('is a signal of InputDeviceService', () => {
        TestBed.configureTestingModule({ providers: [provideInputGlyphDevice()] });
        const device = TestBed.inject(InputDeviceService);
        const glyphDevice = TestBed.inject(LIB_GAME_GLYPH_DEVICE);
        expect(glyphDevice()).toBe(LibGamepadInputDevice.KEYBOARD);
        device.use('touch');
        expect(glyphDevice()).toBeNull();
    });

    it('a glyph follows the device the player is on, and is decorative', () => {
        const { glyph, device } = render();
        expect(glyph().getAttribute('aria-hidden')).toBe('true');
        expect(glyph().getAttribute('data-kind')).toBe('key');
        expect(glyph().textContent?.trim()).toBe('Shift+P');

        device.use('gamepad');
        expect(glyph().getAttribute('data-kind')).toBe('face');
        // Y's slot, which styles.scss colours by the pad's family.
        expect(glyph().getAttribute('data-face')).toBe('north');

        device.use('touch');
        expect(glyph().hidden).toBe(true);
        expect(glyph().textContent?.trim()).toBe('');

        device.use('keyboard');
        expect(glyph().hidden).toBe(false);
        expect(glyph().textContent?.trim()).toBe('Shift+P');
    });
});
