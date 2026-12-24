import { computed, inject, linkedSignal, type Provider } from '@angular/core';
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

/**
 * `provideInputGlyphDevice` for a prompt hung in the world
 * (`InputDeviceService.promptDevice`): with the touch buttons hidden by
 * their shortcut, a touch still draws the key.
 */
export function provideWorldPromptGlyphDevice(): Provider {
    return {
        provide: LIB_GAME_GLYPH_DEVICE,
        useFactory: () => {
            const device = inject(InputDeviceService);
            return computed(() => inputGlyphDevice(device.promptDevice()));
        },
    };
}

/**
 * `provideInputGlyphDevice`, except that a turn to touch does not take the
 * glyph away: it keeps drawing for the key or pad device it drew last, and
 * its host hides it in place (`visibility: hidden`). For a glyph whose
 * width the layout around it depends on. The device turns to touch on the
 * pointerdown of the very tap that is pressing a control, so a glyph that
 * went away then moved that control under the finger: the Trade Post's
 * tab strip lost its Q and E cues, its tabs rewrapped, and "Go to Your
 * stall" jumped 48 px between the touch and the click (deploy run
 * 46745527820). A host made while the device is already touch draws
 * nothing, as with `provideInputGlyphDevice`, so a phone keeps no room for
 * a glyph it never showed.
 */
export function provideHeldInputGlyphDevice(): Provider {
    return {
        provide: LIB_GAME_GLYPH_DEVICE,
        useFactory: () => {
            const device = inject(InputDeviceService);
            const held = linkedSignal<InputDevice, InputDevice>({
                source: device.device,
                computation: (now, previous) => (now === 'touch' && previous ? previous.value : now),
            });
            return computed(() => inputGlyphDevice(held()));
        },
    };
}
