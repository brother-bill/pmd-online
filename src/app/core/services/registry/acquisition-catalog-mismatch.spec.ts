import { TestBed } from '@angular/core/testing';
import { ACQUISITION_CATALOG_VERSION } from '@singularity/pmd-contracts';
import { AppUpdateService, type StaleBuildCheck } from '../app-update/app-update.service';
import { CrashReportService, type CatalogMismatchReport } from '../crash-report/crash-report.service';
import {
    AcquisitionCatalogMismatchService,
    CATALOG_MISMATCH_REMEMBERED,
    CATALOG_MISMATCH_REPORTED_KEY,
    catalogMismatchVerdict,
    catalogPair,
} from './acquisition-catalog-mismatch';

/**
 * A Register catalog mismatch (#7062): reported once per device per pair of
 * catalogs, and handed to the stale-build reload path with the comparison
 * the report was tagged from. The reload itself is `AppUpdateService`'s,
 * pinned in its own spec.
 */

const SERVER_CATALOG = 'a'.repeat(64);
const OTHER_SERVER_CATALOG = 'b'.repeat(64);
const RUNNING = { version: '2026.12.19+1111111', main: 'main-RUN00000.js' };
const SERVED = { version: '2026.12.20+2222222', main: 'main-NEW00000.js' };

function setup(check: StaleBuildCheck = { running: RUNNING, served: SERVED, verdict: 'other' }) {
    const reports: CatalogMismatchReport[] = [];
    const appUpdate = {
        compareServedBuild: vi.fn(async () => check),
        staleBuildSuspected: vi.fn(async (_check?: StaleBuildCheck) => undefined),
    };
    const crashReports = {
        reportCatalogMismatch: vi.fn((report: CatalogMismatchReport) => reports.push(report)),
        reportRejection: vi.fn(() => vi.fn()),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: AppUpdateService, useValue: appUpdate },
            { provide: CrashReportService, useValue: crashReports },
        ],
    });
    return { service: TestBed.inject(AcquisitionCatalogMismatchService), appUpdate, crashReports, reports };
}

describe('AcquisitionCatalogMismatchService (#7062)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('reports both catalogs, both builds and the verdict, then takes the stale-build path with that comparison', async () => {
        const { service, appUpdate, reports } = setup();
        await service.noticed(SERVER_CATALOG);

        expect(reports).toEqual([
            {
                clientCatalog: ACQUISITION_CATALOG_VERSION,
                serverCatalog: SERVER_CATALOG,
                running: RUNNING,
                served: SERVED,
                verdict: 'stale-client',
            },
        ]);
        expect(appUpdate.staleBuildSuspected).toHaveBeenCalledExactlyOnceWith({ running: RUNNING, served: SERVED, verdict: 'other' });
        // The report is made before anything may reload the page.
        expect(appUpdate.compareServedBuild).toHaveBeenCalledOnce();
    });

    it('a server that named no catalog is reported as unknown', async () => {
        const { service, reports } = setup({ running: RUNNING, served: RUNNING, verdict: 'same' });
        await service.noticed(null);
        expect(reports).toHaveLength(1);
        expect(reports[0]).toMatchObject({ serverCatalog: null, verdict: 'same-build' });
        expect(JSON.parse(localStorage.getItem(CATALOG_MISMATCH_REPORTED_KEY) ?? '[]')).toEqual([
            catalogPair(ACQUISITION_CATALOG_VERSION, null),
        ]);
    });

    it('one report per pair per device: a later session on the same pair sends none, a new pair sends one', async () => {
        const first = setup();
        await first.service.noticed(SERVER_CATALOG);
        await first.service.noticed(SERVER_CATALOG);
        expect(first.reports).toHaveLength(1);
        // Once per pair per tab: no second build check or reload attempt either.
        expect(first.appUpdate.compareServedBuild).toHaveBeenCalledOnce();
        expect(first.appUpdate.staleBuildSuspected).toHaveBeenCalledOnce();

        TestBed.resetTestingModule();
        const later = setup();
        await later.service.noticed(SERVER_CATALOG);
        expect(later.reports).toHaveLength(0);
        // The stale-build path still runs: the report's dedupe is not the reload's.
        expect(later.appUpdate.staleBuildSuspected).toHaveBeenCalledOnce();

        await later.service.noticed(OTHER_SERVER_CATALOG);
        expect(later.reports).toHaveLength(1);
        expect(later.reports[0].serverCatalog).toBe(OTHER_SERVER_CATALOG);
    });

    it('a burst of refusals on one pair checks the server once', async () => {
        const { service, appUpdate, reports } = setup();
        await Promise.all([service.noticed(SERVER_CATALOG), service.noticed(SERVER_CATALOG)]);
        expect(appUpdate.compareServedBuild).toHaveBeenCalledOnce();
        expect(reports).toHaveLength(1);
    });

    it('remembers a bounded list of pairs, and reads a broken one as empty', async () => {
        const old = Array.from({ length: CATALOG_MISMATCH_REMEMBERED }, (_, i) => `old${i}:pair`);
        localStorage.setItem(CATALOG_MISMATCH_REPORTED_KEY, JSON.stringify(old));
        const { service } = setup();
        await service.noticed(SERVER_CATALOG);
        const kept = JSON.parse(localStorage.getItem(CATALOG_MISMATCH_REPORTED_KEY) ?? '[]') as string[];
        expect(kept).toHaveLength(CATALOG_MISMATCH_REMEMBERED);
        expect(kept.at(-1)).toBe(catalogPair(ACQUISITION_CATALOG_VERSION, SERVER_CATALOG));
        expect(kept[0]).toBe('old1:pair');

        TestBed.resetTestingModule();
        localStorage.setItem(CATALOG_MISMATCH_REPORTED_KEY, '{not json');
        const broken = setup();
        await broken.service.noticed(SERVER_CATALOG);
        expect(broken.reports).toHaveLength(1);
    });

    it('without storage, reports once per tab', async () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const { service, reports } = setup();
        await service.noticed(SERVER_CATALOG);
        await service.noticed(SERVER_CATALOG);
        expect(reports).toHaveLength(1);
        vi.restoreAllMocks();
    });

    it('a failing build check goes to the crash reporter and never rejects', async () => {
        const { service, appUpdate, crashReports } = setup();
        const sink = vi.fn();
        crashReports.reportRejection.mockReturnValue(sink);
        appUpdate.compareServedBuild.mockRejectedValueOnce(new Error('boom'));
        await expect(service.noticed(SERVER_CATALOG)).resolves.toBeUndefined();
        expect(crashReports.reportRejection).toHaveBeenCalledWith('acquisition-catalog-mismatch');
        expect(sink).toHaveBeenCalledOnce();
    });

    it('names each verdict and cuts each side of a pair to 12 hex', () => {
        expect(catalogMismatchVerdict('other')).toBe('stale-client');
        expect(catalogMismatchVerdict('same')).toBe('same-build');
        expect(catalogMismatchVerdict('unknown')).toBe('unknown');
        expect(catalogPair('0123456789abcdef', SERVER_CATALOG)).toBe('0123456789ab:aaaaaaaaaaaa');
    });
});
