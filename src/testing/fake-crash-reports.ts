import { vi } from 'vitest';

import type { CrashReportService } from '../app/core/services/crash-report/crash-report.service';

/**
 * `CrashReportService.reportRejection` as a spec reads it: every caught
 * failure, with the `where` it was filed under. Drop it in as a stand-in's
 * `crashReports` or provide it for `CrashReportService`; assert on
 * `reported` (or `wheres()`) instead of spying on `console.error`.
 */
export function fakeCrashReports() {
    const reported: { where: string; error: unknown }[] = [];
    const reportRejection = vi.fn((where: string) => (error: unknown) => {
        reported.push({ where, error });
    });
    const fake: Pick<CrashReportService, 'reportRejection'> = { reportRejection };
    return Object.assign(fake, {
        reportRejection,
        reported,
        wheres: () => reported.map(report => report.where),
    });
}
