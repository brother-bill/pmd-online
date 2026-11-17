import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import { openIssueReport } from '../../ui/dialog/issue-report-dialog/issue-report-dialog.component';

/** Shared by the touch button and the global keyboard/pad shortcut. */
@Injectable({ providedIn: 'root' })
export class IssueReportInputService {
    private readonly document = inject(DOCUMENT);
    private readonly dialogs = inject(DialogService);

    /** A report never replaces an existing modal or interrupts typing. */
    open(): boolean {
        if (this.dialogs.hasOpenDialogs() || acceptsTypedText(this.document.activeElement)) return false;
        openIssueReport(this.dialogs);
        return true;
    }
}
