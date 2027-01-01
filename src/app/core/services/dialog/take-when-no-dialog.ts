import { DestroyRef, afterRenderEffect, inject, untracked } from '@angular/core';
import { DialogService } from './dialog.service';

/**
 * The one rule for a panel that takes the focus or the input by itself as it
 * appears, while a dialog (a party invite, a notice) may be up: it takes them
 * ONCE, when no dialog is open.
 *
 * `asks` says what the panel wants now, as a list. It is read after every
 * render that changes what it reads, and two lists with the same parts are
 * the same ask.
 *
 * - A new ask is handed to `take`, with the ask taken before it (null for
 *   none). Under an open dialog it waits for the last one to close.
 * - The same ask is never taken twice, so a dialog opened from the panel
 *   leaves the focus on the button that asked.
 * - `null`: nothing is wanted. What was taken is let go at once, dialog or
 *   not, and the next ask is new.
 * - `undefined`: something is, but it is not drawn yet. Nothing changes.
 *
 * `take` may return how to give back what it took (`claimInput`'s release):
 * it is called on `null`, before the next ask is taken, and as the panel is
 * destroyed. Call this from an injection context.
 *
 *     takeWhenNoDialog(
 *         () => {
 *             const button = this.button()?.nativeElement;
 *             return button ? [button] : null;
 *         },
 *         ([button]) => button.focus(),
 *     );
 */
export function takeWhenNoDialog<const T extends readonly unknown[]>(
    asks: () => T | null | undefined,
    take: (ask: T, was: T | null) => (() => void) | void,
): void {
    const dialogs = inject(DialogService);
    let taken: T | null = null;
    let release: (() => void) | void;
    const letGo = (): void => {
        release?.();
        release = undefined;
        taken = null;
    };
    afterRenderEffect(() => {
        const ask = asks();
        if (ask === undefined) return;
        if (ask === null) {
            letGo();
            return;
        }
        if ((taken && sameParts(ask, taken)) || dialogs.hasOpenDialogs()) return;
        const was = taken;
        letGo();
        taken = ask;
        release = untracked(() => take(ask, was));
    });
    inject(DestroyRef).onDestroy(letGo);
}

function sameParts(a: readonly unknown[], b: readonly unknown[]): boolean {
    return a.length === b.length && a.every((part, i) => Object.is(part, b[i]));
}
