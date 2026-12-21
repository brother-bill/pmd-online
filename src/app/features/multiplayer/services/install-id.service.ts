import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, Injector, effect, inject, signal, untracked } from '@angular/core';
import { pmdPopulation } from '@singularity/pmd-contracts';
import type { InstallRequest } from '@singularity/pmd-contracts';
import { take } from 'rxjs';
import { BALANCE } from '../../../shared/config/balance.config';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { uuidV4 } from '../lib/presence/uuid-v4';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdInstall } from '../../../core/services/database/database.service';
import { localRows } from '../../../core/services/database/local-rows';
import { storedDocOnConflict } from '../../../core/services/database/stored-doc-on-conflict';
import { SaveService } from '../../../core/services/save/save.service';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';

const INSTALL_ROW = 'main';

/**
 * This install of the game, counted once (#3524): the "1,234 trainers" in
 * the population line is api-time's count of these.
 *
 * - **Minted on the first save.** The first time the profile exists (the
 *   first successful local save on a new browser, or the first boot of a
 *   save that predates this), a random id is written to the save database's
 *   install row (`pmdLocal` kind `install`, the `pmdInstall` collection
 *   until doc 74's switch). Local-only, and `resetSave` keeps it (see
 *   `pmdInstallSchema`).
 * - **Sent once.** `POST /api/pmd/installs { installId }` (`pmdRegisterInstall`), and `sentAt` is
 *   written only when api-time has answered 2xx. A first boot offline sends
 *   on the next boot instead; once sent, no boot sends it again.
 * - **Linked on sign-in.** Whenever a session is signed in (an interactive
 *   sign-in, or a stored session at boot, which is when the cloud save
 *   syncs), the same POST goes once more, and the player's session cookies
 *   it carries (as every api-time request does) are how api-time links the install to the account (once: a linked install
 *   never moves). Once per account per page load. The save PUT does not
 *   carry it: api-time stores that body's keys as the save.
 */
@Injectable({ providedIn: 'root' })
export class InstallIdService {
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly auth = inject(PmdAuthService);
    /** `POST /pmd/installs`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly online = inject(ONLINE_FEATURES);

    private readonly id = signal<string | null>(null);
    /** This install's id once it has been read or minted; null before. */
    readonly installId = this.id.asReadonly();

    private started = false;
    private ensuring: Promise<string | null> | null = null;
    /** The `accountVersion` this page load last linked the install to. */
    private linkedFor: number | null = null;
    private linking = false;

    start(): void {
        // The community build has no server to count installs on.
        if (this.started || !this.online) return;
        this.started = true;
        const firstSave = this.save
            .profileChanges()
            .pipe(take(1))
            .subscribe(() => void this.ensure().catch(this.crashReports.reportRejection('InstallIdService.ensure')));
        effect(
            () => {
                const id = this.id();
                if (!id || !this.auth.isSignedIn()) return;
                const version = this.auth.accountVersion;
                untracked(() => void this.link(id, version));
            },
            { injector: this.injector },
        );
        this.destroyRef.onDestroy(() => firstSave.unsubscribe());
    }

    /** Read or mint the id, and send it if it has never been acknowledged. One at a time. */
    ensure(): Promise<string | null> {
        this.ensuring ??= this.readOrMint().finally(() => (this.ensuring = null));
        return this.ensuring;
    }

    private async readOrMint(): Promise<string | null> {
        // A save that would not open, or one the recovery screen threw away,
        // is not a save anybody plays on.
        if (this.db.openFailure() || this.db.recreated()) return null;
        const collections = await this.db.collections();
        let row = (await localRows(collections.pmdLocal, 'install').findOne(INSTALL_ROW))?.toJSON() as PmdInstall | undefined;
        if (!row) {
            const fresh: PmdInstall = {
                id: INSTALL_ROW,
                installId: uuidV4(),
                createdAt: new Date().toISOString(),
                sentAt: null,
            };
            try {
                await localRows(collections.pmdLocal, 'install').insert(fresh);
                row = fresh;
            } catch (error) {
                // Another tab of the same browser minted it first: theirs is
                // ours. The CONFLICT names the stored row, which a re-read
                // through a stale collection cache would miss again
                // (`storedDocOnConflict`, PMD-ONLINE-4J).
                row = storedDocOnConflict<PmdInstall>(error, INSTALL_ROW)
                    ?? (await localRows(collections.pmdLocal, 'install').findOne(INSTALL_ROW))?.toJSON() as PmdInstall | undefined;
            }
        }
        if (!row) return null;
        this.id.set(row.installId);
        if (!row.sentAt && (await this.post(row.installId, false))) await this.markSent();
        return row.installId;
    }

    private async link(installId: string, version: number): Promise<void> {
        if (this.linking || this.linkedFor === version) return;
        this.linking = true;
        try {
            if (!this.auth.isSignedIn() || !(await this.post(installId, true))) return;
            this.linkedFor = version;
            // The signed-in POST counts the install as well.
            await this.markSent();
        } finally {
            this.linking = false;
        }
    }

    private async markSent(): Promise<void> {
        const collections = await this.db.collections();
        const doc = await localRows(collections.pmdLocal, 'install').findOne(INSTALL_ROW);
        if (doc && !doc.toJSON().sentAt) await doc.incrementalPatch({ sentAt: new Date().toISOString() });
    }

    /**
     * True when api-time took it: any 2xx, whatever its body. `signedIn`: the
     * link, which renews a lapsed session once on a 401.
     */
    private async post(installId: string, signedIn: boolean): Promise<boolean> {
        const body: InstallRequest = { installId };
        const answer = await pmdRoute(pmdPopulation.pmdRegisterInstall, { body }, {
            http: this.http,
            timeoutMs: BALANCE.presence.requestTimeoutMs,
            session: signedIn ? this.auth : undefined,
        });
        // `malformed` without a schema is a 2xx HttpClient could not read: taken all the same.
        return answer.ok || answer.refusal === 'malformed';
    }
}
