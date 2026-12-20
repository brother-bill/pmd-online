import { Injectable, inject } from '@angular/core';
import { ACQUISITION_CATALOG_VERSION } from '@singularity/pmd-contracts';
import { AppUpdateService } from '../app-update/app-update.service';
import type { BuildVerdict } from '../build-version/build-identity';
import { CATALOG_TAG_HEX, CrashReportService, type CatalogMismatchVerdict } from '../crash-report/crash-report.service';

/**
 * Where a device keeps the catalog pairs it has already reported
 * (localStorage, a JSON list of `<client>:<server>` pairs, each side cut to
 * {@link CATALOG_TAG_HEX}). A new deploy on either side is a new pair.
 */
export const CATALOG_MISMATCH_REPORTED_KEY = 'pmd-acquisition-catalog-mismatch-reported';

/** How many pairs the device remembers; the oldest falls off first. */
export const CATALOG_MISMATCH_REMEMBERED = 16;

/** The pair a report is deduplicated by. A server that named no catalog is `unknown`. */
export function catalogPair(client: string, server: string | null): string {
    return `${client.slice(0, CATALOG_TAG_HEX)}:${server?.slice(0, CATALOG_TAG_HEX) ?? 'unknown'}`;
}

/** The build comparison, in the report's words. */
export function catalogMismatchVerdict(verdict: BuildVerdict): CatalogMismatchVerdict {
    if (verdict === 'other') return 'stale-client';
    if (verdict === 'same') return 'same-build';
    return 'unknown';
}

/**
 * What the client does when the Register refuses its acquisition catalog
 * (`acquisition.catalog-mismatch`, doc 28 §3.1.5 check 1, #7062). Before
 * this, the refusal only put a line in the dungeon log, which promised that
 * a reload would fix it, and it did not when the reloaded bundle carried the
 * same catalog.
 *
 * 1. **Report it once per device per pair of catalogs**: a Sentry warning
 *    (`CrashReportService.reportCatalogMismatch`) with both catalogs, this
 *    tab's build and the served one, and whether a reload could help. The
 *    server's catalog comes from the refusal body and is null until api-time
 *    sends it.
 * 2. **Take the stale-build path** (`AppUpdateService.staleBuildSuspected`):
 *    when the server serves another build, this tab is the old one, so it
 *    saves and reloads once per build, or puts the update prompt up while a
 *    dungeon floor is held, which is where a run's refusal lands. The same
 *    build served changes nothing: no reload, and the log line says what is
 *    true (recruits join unsealed).
 *
 * Both happen at most once per pair per tab: a mismatch is the same answer
 * for every run of the session, and a prompt the player put off with Later
 * is not raised again by the next dungeon.
 */
@Injectable({ providedIn: 'root' })
export class AcquisitionCatalogMismatchService {
    private readonly appUpdate = inject(AppUpdateService);
    private readonly crashReports = inject(CrashReportService);
    /** Pairs this tab has handled: checked, reported if new, acted on. */
    private readonly handledHere = new Map<string, Promise<void>>();
    /** Pairs reported from this tab when there is no storage to remember them in. */
    private readonly reportedHere = new Set<string>();

    /**
     * The Register refused this build's catalog; `serverCatalog` is the one
     * it named, or null. Never rejects: a failure goes to the crash reporter,
     * and the refusal itself still reaches the caller as before.
     */
    noticed(serverCatalog: string | null): Promise<void> {
        const pair = catalogPair(ACQUISITION_CATALOG_VERSION, serverCatalog);
        let handled = this.handledHere.get(pair);
        if (!handled) {
            handled = this.handle(pair, serverCatalog).catch(this.crashReports.reportRejection('acquisition-catalog-mismatch'));
            this.handledHere.set(pair, handled);
        }
        return handled;
    }

    private async handle(pair: string, serverCatalog: string | null): Promise<void> {
        const check = await this.appUpdate.compareServedBuild();
        // Reported before anything reloads, so the report leaves with this page.
        if (this.claim(pair)) {
            this.crashReports.reportCatalogMismatch({
                clientCatalog: ACQUISITION_CATALOG_VERSION,
                serverCatalog,
                running: check.running,
                served: check.served,
                verdict: catalogMismatchVerdict(check.verdict),
            });
        }
        await this.appUpdate.staleBuildSuspected(check);
    }

    /**
     * Notes that this device reported `pair`. False when it already had,
     * here or in an earlier session. Without storage, once per tab.
     */
    private claim(pair: string): boolean {
        const storage = this.storage();
        if (!storage) return this.claimHere(pair);
        try {
            const seen = readPairs(storage.getItem(CATALOG_MISMATCH_REPORTED_KEY));
            if (seen.includes(pair)) return false;
            const next = [...seen, pair].slice(-CATALOG_MISMATCH_REMEMBERED);
            storage.setItem(CATALOG_MISMATCH_REPORTED_KEY, JSON.stringify(next));
            return true;
        } catch {
            return this.claimHere(pair);
        }
    }

    private claimHere(pair: string): boolean {
        if (this.reportedHere.has(pair)) return false;
        this.reportedHere.add(pair);
        return true;
    }

    private storage(): Storage | null {
        try {
            return typeof localStorage === 'undefined' ? null : localStorage;
        } catch {
            return null;
        }
    }
}

/** The stored list, or empty for anything that is not a list of strings. */
function readPairs(raw: string | null): string[] {
    if (!raw) return [];
    try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
    } catch {
        return [];
    }
}
