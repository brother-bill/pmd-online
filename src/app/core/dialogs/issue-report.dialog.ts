import type { DialogRef } from '@angular/cdk/dialog';

import { dialogKey } from '../services/dialog/dialog-key';
import type { DialogService } from '../services/dialog/dialog.service';

/** The issue report (`features/settings`, `IssueReportDialogComponent`). */
export const ISSUE_REPORT_DIALOG = dialogKey('issue-report');

/**
 * The one way in: the Options dialog, Party Status and the report shortcut
 * all open it. The dialog says how the send ended itself; it is closed by
 * the frame's X, B or Escape, so `closed` emits nothing.
 */
export function openIssueReport(dialogs: DialogService): Pick<DialogRef<void>, 'closed'> {
    return dialogs.openDialog(ISSUE_REPORT_DIALOG);
}
