import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { BALANCE } from '../../../shared/config/balance.config';
import { PAD_STICK, type InputAction } from '../../../shared/config/input-bindings.config';
import { InputBindingsService } from './input-bindings.service';

export type InputDevice = 'keyboard' | 'gamepad' | 'touch';

/**
 * Standard-layout glyphs, shared by canvas prompts and Angular hints.
 *
 * Xbox names only, for now. The drawn glyphs (`lib-game-glyph`, audit
 * LIB-04) print the pad in hand: PlayStation ✕○□△ and L2/R2, Nintendo
 * B/A/Y/X, a position diamond on an unknown pad. The owner kept that
 * (2026-11-10), so the text and screen-reader prompts built here
 * (`shortcut`, `prompt`, a pager's or tab strip's sr-only hint) are to
 * name the same family, through `libGameGlyphForButton` and
 * `LibGamepadService.deviceFamily`. Until that follow-up lands, a
 * PlayStation player sees ✕ beside a hint that says "A".
 */
export function padGlyph(button: number): string {
    const glyphs: Record<number, string> = {
        [LibGamepadButton.A]: 'Ⓐ', [LibGamepadButton.B]: 'Ⓑ',
        [LibGamepadButton.X]: 'Ⓧ', [LibGamepadButton.Y]: 'Ⓨ',
        [LibGamepadButton.LB]: 'LB', [LibGamepadButton.RB]: 'RB',
        [LibGamepadButton.LT]: 'LT', [LibGamepadButton.RT]: 'RT',
        [LibGamepadButton.SELECT]: 'SELECT', [LibGamepadButton.START]: 'START',
        [LibGamepadButton.L3]: 'L3', [LibGamepadButton.R3]: 'R3',
        [LibGamepadButton.DPAD_UP]: '↑', [LibGamepadButton.DPAD_DOWN]: '↓',
        [LibGamepadButton.DPAD_LEFT]: '←', [LibGamepadButton.DPAD_RIGHT]: '→',
        [PAD_STICK.RIGHT_LEFT]: 'R←', [PAD_STICK.RIGHT_RIGHT]: 'R→',
    };
    return glyphs[button] ?? `#${button + 1}`;
}

/**
 * Presentation only: never dispatches actions or captures/default-prevents input.
 * LibGamepadService still owns menus; gamepad-poll still owns gameplay. Their
 * virtual pad intentionally looks like hardware, so neither one's connection /
 * lastDevice flag can tell prompts which device the player actually used.
 * Observe raw hardware edges (including unregistered buttons and sticks), plus
 * DOM input, once app-wide. Touch-generated mouse events and the synthetic
 * keydowns used by pad-driven Aria menus must not switch prompts to keyboard.
 */
@Injectable({ providedIn: 'root' })
export class InputDeviceService {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly bindings = inject(InputBindingsService);
    private readonly current = signal<InputDevice>('keyboard');
    readonly device = this.current.asReadonly();
    readonly isTouch = computed(() => this.device() === 'touch');
    private frames = new Map<number, { id: string; buttons: boolean[]; axes: number[] }>();
    private started = false;

    /** Mounted by the app, including before Phaser/menu startup. */
    start(): void {
        const win = this.document.defaultView;
        if (this.started || !win) return;
        this.started = true;
        const key = (event: KeyboardEvent) => {
            if (event.isTrusted) this.use('keyboard');
        };
        const pointer = (event: PointerEvent) => {
            if (event.pointerType === 'touch' || event.pointerType === 'pen') this.use('touch');
            else if (event.pointerType === 'mouse') this.use('keyboard');
        };
        const wheel = (event: WheelEvent) => {
            if (event.isTrusted) this.use('keyboard');
        };
        // Capture sees input even when an editor/dialog stops propagation.
        win.addEventListener('keydown', key, true);
        win.addEventListener('pointerdown', pointer, true);
        win.addEventListener('pointermove', pointer, true);
        win.addEventListener('wheel', wheel, { capture: true, passive: true });
        let frame = 0;
        const poll = () => {
            this.observeGamepads(win.navigator.getGamepads?.() ?? []);
            frame = win.requestAnimationFrame(poll);
        };
        poll();
        this.destroyRef.onDestroy(() => {
            win.cancelAnimationFrame(frame);
            win.removeEventListener('keydown', key, true);
            win.removeEventListener('pointerdown', pointer, true);
            win.removeEventListener('pointermove', pointer, true);
            win.removeEventListener('wheel', wheel, true);
        });
    }

    use(device: InputDevice): void {
        this.current.set(device);
    }

    /** Releases, idle connected pads and stick drift are not new input. */
    observeGamepads(pads: readonly (Gamepad | null)[]): void {
        const next = new Map<number, { id: string; buttons: boolean[]; axes: number[] }>();
        for (const pad of pads) {
            if (!pad?.connected) continue;
            const previous = this.frames.get(pad.index);
            const prev = previous?.id === pad.id ? previous : undefined;
            const buttons = pad.buttons.map(button => button.pressed);
            // Keep the last meaningful stick position, rather than the last
            // frame: a slow deliberate movement must count too. A held stick
            // or small jitter must not steal the device back after a key/tap.
            const axes: number[] = [];
            let stickInput = false;
            for (let i = 0; i < pad.axes.length; i += 2) {
                const x = pad.axes[i] ?? 0;
                const y = pad.axes[i + 1] ?? 0;
                const px = prev?.axes[i] ?? 0;
                const py = prev?.axes[i + 1] ?? 0;
                const active = Math.hypot(x, y) >= BALANCE.inputDeviceDeadzone;
                const moved = active && ((px === 0 && py === 0) ||
                    Math.hypot(x - px, y - py) >= BALANCE.inputDeviceDeadzone);
                stickInput ||= moved;
                axes.push(active ? (moved ? x : px) : 0, active ? (moved ? y : py) : 0);
            }
            if (buttons.some((pressed, i) => pressed && !prev?.buttons[i]) || stickInput) {
                this.use('gamepad');
            }
            next.set(pad.index, { id: pad.id, buttons, axes });
        }
        this.frames = next;
        if (next.size === 0 && this.device() === 'gamepad') this.use('keyboard');
    }

    choose(keyboard: string, gamepad: string, touch = ''): string {
        return this.device() === 'touch' ? touch : this.device() === 'gamepad' ? gamepad : keyboard;
    }

    shortcut(keys: readonly string[], buttons: readonly number[]): string {
        const names: Record<string, string> = {
            arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→',
            enter: 'Enter', escape: 'Esc', backspace: 'Backspace', space: 'Space',
            pageup: 'PgUp', pagedown: 'PgDn', delete: 'Del',
        };
        const key = keys[0]?.split('+').map(part => names[part] ?? part.toUpperCase()).join('+') ?? '';
        return this.choose(key, buttons.map(padGlyph).join('/'));
    }

    binding(action: InputAction): string {
        return this.shortcut(this.bindings.keysFor(action), this.bindings.buttonsFor(action));
    }

    prompt(label: string, keys: readonly string[], buttons: readonly number[]): string {
        const shortcut = this.shortcut(keys, buttons);
        return shortcut ? `[${shortcut}] ${label}` : label;
    }

    boundPrompt(label: string, action: InputAction): string {
        const shortcut = this.binding(action);
        return shortcut ? `[${shortcut}] ${label}` : label;
    }
}
