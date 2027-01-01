import { afterRenderEffect, inject } from '@angular/core';
import type { LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { DialogService } from './dialog.service';

/**
 * The one rule for a panel that hears `LibGamepadService.buttonEvents()`
 * itself while a dialog may stand over it: a press made on the dialog is the
 * dialog's until it is let go. Not the press that closes it, which reaches
 * the panel with no dialog open any more, and not the repeats of a button
 * (or a key) still held after that.
 *
 * Call it from an injection context, and give the function it returns EVERY
 * event, the releases too, ahead of the panel's own conditions: true means
 * this one is not the panel's.
 *
 *     const isDialogs = dialogPresses();
 *     pad.buttonEvents().subscribe(event => {
 *         if (isDialogs(event) || event.type !== 'down') return;
 *         …
 *     });
 *
 * A panel that is driven through `DialogService.claimInput` needs none of
 * this: the service keeps the same rule for a claim's B.
 */
export function dialogPresses(): (event: Pick<LibGamepadButtonEvent, 'action' | 'type'>) => boolean {
    const dialogs = inject(DialogService);
    /** The actions whose press went to a dialog and is still down. */
    const held = new Set<string>();
    // Nothing stood over the panel when last drawn. A dialog closes inside
    // the press that closes it, so "none is open" comes too early to ask.
    let uncovered = false;
    afterRenderEffect(() => {
        uncovered = !dialogs.hasOpenDialogs();
    });
    return ({ action, type }) => {
        if (type === 'up') {
            held.delete(action);
            return false;
        }
        if (!uncovered || dialogs.hasOpenDialogs()) held.add(action);
        return held.has(action);
    };
}
