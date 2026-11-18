import type { DialogRef } from '@angular/cdk/dialog';

import type { InputActionGroupId } from '../../shared/config/input-bindings.config';
import { dialogKey } from '../services/dialog/dialog-key';
import type { DialogService } from '../services/dialog/dialog.service';

/** Where the dialog opens: at one surface's section, or (no data) at the top. */
export interface ControlsDialogData {
    readonly section?: InputActionGroupId;
}

/** Controls (`features/settings`, `ControlsDialogComponent`). */
export const CONTROLS_DIALOG = dialogKey<ControlsDialogData | undefined>('controls');

/**
 * Open the Controls dialog at a surface's section — the home editor's
 * "Controls" button and its `?` / START. CDK's own first-tabbable focus is
 * off because the dialog puts focus in that section itself; focus still
 * returns to the opener on close.
 */
export function openControlsDialog(dialogs: DialogService, section: InputActionGroupId): DialogRef<void, unknown> {
    return dialogs.openDialog(CONTROLS_DIALOG, { data: { section }, autoFocus: false });
}
