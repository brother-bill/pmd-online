import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { vi } from 'vitest';

/** A confirm input held down past its repeats, until it is let go. */
export interface HeldConfirm {
    readonly name: 'A' | 'Enter';
    /** Goes down and stays down for about a second and a half. */
    hold(): Promise<void>;
    letGo(): Promise<void>;
}

const STEP_MS = 50;
const STEPS = 30;

/** One step of fake time, with what it changed rendered. */
async function step(): Promise<void> {
    await vi.advanceTimersByTimeAsync(STEP_MS);
    TestBed.inject(ApplicationRef).tick();
}

/**
 * A on the real pad service, which repeats a held button, and Enter as a
 * browser repeats it: a keydown on whatever has focus by then, each one a
 * click unless it was canceled (jsdom clicks nothing by itself). Needs fake
 * timers, and the real `LibGamepadService` in the TestBed.
 */
export const HELD_CONFIRMS: readonly HeldConfirm[] = [
    {
        name: 'A',
        hold: async () => {
            TestBed.inject(LibGamepadService).setVirtualButton(LibGamepadButton.A, true);
            for (let i = 0; i < STEPS; i++) await step();
        },
        letGo: async () => {
            TestBed.inject(LibGamepadService).setVirtualButton(LibGamepadButton.A, false);
            await step();
        },
    },
    {
        name: 'Enter',
        hold: async () => {
            for (let i = 0; i < STEPS; i++) {
                const target = document.activeElement as HTMLElement;
                const down = new KeyboardEvent('keydown', { key: 'Enter', repeat: i > 0, bubbles: true, cancelable: true });
                target.dispatchEvent(down);
                if (!down.defaultPrevented && target instanceof HTMLButtonElement) target.click();
                await step();
            }
        },
        letGo: async () => {
            document.activeElement!.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
            await step();
        },
    },
];
