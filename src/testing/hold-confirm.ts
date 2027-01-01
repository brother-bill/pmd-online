import { TestBed } from '@angular/core/testing';
import { LibGamepadService } from '@singularity/ngx-ui';
import { vi } from 'vitest';

/**
 * A key held down, as a browser plays it: one keydown, then repeats
 * (`event.repeat`) on whatever has focus BY THEN, and Chromium's own click of
 * a focused button for each Enter nobody canceled. jsdom does neither.
 * Every repeat waits for what the one before it started, renders included,
 * which is the slowest and so the worst repeat there can be.
 *
 * The spec's timers are faked (`vi.useFakeTimers()`), as the pad's repeat needs.
 */
export async function holdKey(key: 'Enter' | 'f', repeats = 40): Promise<void> {
    const send = (type: 'keydown' | 'keyup', repeat: boolean): void => {
        const target = document.activeElement ?? document.body;
        const event = new KeyboardEvent(type, { key, repeat, bubbles: true, cancelable: true });
        const canceled = !target.dispatchEvent(event);
        const clicks = type === 'keydown' && key === 'Enter' && !canceled;
        if (clicks && target instanceof HTMLButtonElement && !target.disabled) target.click();
    };
    for (let i = 0; i <= repeats; i++) {
        send('keydown', i > 0);
        await rendered();
    }
    send('keyup', false);
    await rendered();
}

/** A pad button held down on the real `LibGamepadService`, which repeats it by itself. */
export async function holdPad(button: number, forMs = 6_000): Promise<void> {
    const pad = TestBed.inject(LibGamepadService);
    pad.setVirtualButton(button, true);
    for (let passed = 0; passed < forMs; passed += 50) await rendered();
    pad.setVirtualButton(button, false);
    await rendered();
}

/** The awaits a press set off, then the render they asked for. */
export async function rendered(): Promise<void> {
    await vi.advanceTimersByTimeAsync(50);
    TestBed.tick();
}

/** One fresh Escape on whatever has focus, as the CDK's overlays read it (by its code). */
export async function pressEscape(): Promise<void> {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    Object.defineProperty(event, 'keyCode', { value: 27 });
    (document.activeElement ?? document.body).dispatchEvent(event);
    await rendered();
}
