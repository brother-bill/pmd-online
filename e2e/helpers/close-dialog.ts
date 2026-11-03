import { expect } from '@playwright/test';
import type { Locator } from '@playwright/test';

/**
 * Close a game dialog the way a pointer player does: the frame's header X
 * (`PmdDialogFrameComponent`, "The X: the one Close", #3392).
 *
 * By its marker, not by its name. While the consumer sweeps are under way a
 * dialog can carry the X AND its own footer button named Close, and
 * Playwright's strict mode fails `getByRole('button', { name: 'Close' })`
 * on two matches. After the sweeps the X is the only Close, and this is
 * still the one way a spec asks for it.
 *
 * `dialog` is anything that contains the frame: the CDK container
 * (`getByRole('dialog', …)`) or the dialog component's own element.
 */
export async function closeDialog(dialog: Locator): Promise<void> {
    await dialog.locator('[data-pmd-frame-close]').click();
    await expect(dialog).toBeHidden();
}
