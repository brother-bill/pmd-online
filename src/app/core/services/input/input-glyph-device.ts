import { computed, inject, type Provider } from '@angular/core';
import { LIB_GAME_GLYPH_DEVICE, LibGamepadInputDevice } from '@singularity/ngx-ui';
import { InputDeviceService, type InputDevice } from './input-device.service';

/**
 * The device a `<lib-game-glyph>` draws for, from pmd-online's own device:
 * a key cap on keys and mouse, the pad's button on a pad, and nothing on
 * touch, where the control itself is the thing you press.
 */
export function inputGlyphDevice(device: InputDevice): LibGamepadInputDevice | null {
    switch (device) {
        case 'gamepad':
            return LibGamepadInputDevice.GAMEPAD;
        case 'keyboard':
            return LibGamepadInputDevice.KEYBOARD;
        case 'touch':
            return null;
    }
}

/**
 * Every input glyph follows `InputDeviceService` rather than
 * `LibGamepadService.lastDevice`: the on-screen touch pad looks like
 * hardware to the lib's service, which also never sees touch
 * (`InputDeviceService`'s header).
 *
 * Provided twice on purpose: in `app.config.ts`, so any glyph in the app
 * follows it, and in the `providers` of each component that draws one (the
 * page cue, the tab strip, the HUD toolbar, the evolution scene, the Set
 * Out detail), so that component is the same in a spec. Many specs stand in
 * a `LibGamepadService` fake with no `lastDevice`, which the lib's fallback
 * would read. A new glyph host adds it to its `providers` too.
 *
 * The family a pad glyph is printed in is the lib's (`deviceFamily`, the
 * pad last touched): per-pad glyphs, by the owner's call (2026-11-10).
 * The text prompts name the same family through `InputDeviceService.padFamily`
 * (`pad-glyphs.ts`), with an unknown pad read as Xbox where the glyph draws
 * a position diamond.
 */
export function provideInputGlyphDevice(): Provider {
    return {
        provide: LIB_GAME_GLYPH_DEVICE,
        useFactory: () => {
            const device = inject(InputDeviceService);
            return computed(() => inputGlyphDevice(device.device()));
        },
    };
}
