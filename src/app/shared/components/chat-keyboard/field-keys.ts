import { DestroyRef, effect, inject, signal } from '@angular/core';
import type { ElementRef, Signal } from '@angular/core';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';

/** The on-screen keys (`app-chat-keyboard`) under a field, or under one of several. */
export interface FieldKeys<F extends string> {
    /** The field they type into; null while they are away. */
    readonly open: Signal<F | null>;
    /** A on a field (the pad's click) brings them up; a mouse or a finger types as usual. */
    fieldClicked(field: F): void;
    /** The Keyboard button. */
    toggle(field: F): void;
    /** Put them away, with focus back on the field unless it is about to go elsewhere. */
    close(refocus?: boolean): void;
}

/**
 * The keys a pad types with, shown under a field inside a dialog. While they
 * are up they hold the input claim: B puts the keys away and not the dialog,
 * and the pad's walk stays on them.
 *
 * `box` is the element drawn round the keys while they are open.
 */
export function injectFieldKeys<F extends string>({ box, focus }: {
    readonly box: Signal<ElementRef<HTMLElement> | undefined>;
    readonly focus: (field: F) => void;
}): FieldKeys<F> {
    const dialogs = inject(DialogService);
    const inputDevice = inject(InputDeviceService);
    const open = signal<F | null>(null);
    let releaseClaim: (() => void) | null = null;

    const release = (): void => {
        releaseClaim?.();
        releaseClaim = null;
    };
    const close = (refocus = true): void => {
        const field = open();
        if (field === null) return;
        open.set(null);
        release();
        if (refocus) queueMicrotask(() => focus(field));
    };

    effect(() => {
        const element = box()?.nativeElement;
        if (!element) release();
        else releaseClaim ??= dialogs.claimInput({ element, cancel: () => close() });
    });
    inject(DestroyRef).onDestroy(release);

    return {
        open: open.asReadonly(),
        fieldClicked(field) {
            if (inputDevice.device() === 'gamepad') open.set(field);
        },
        toggle(field) {
            if (open() === field) close();
            else open.set(field);
        },
        close,
    };
}
