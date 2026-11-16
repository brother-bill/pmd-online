import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { SaveService } from '../../../core/services/save/save.service';
import { UUID_V4 } from '../lib/presence/uuid-v4';
import { InstallIdService } from './install-id.service';

type Row = Record<string, unknown>;

interface Call {
    url: string;
    body: { installId?: string };
    credentials: RequestCredentials | undefined;
}

/** One "boot": a fresh service over the given save database, with fetch answering `ok`. */
function boot(opts: { db: ReturnType<typeof fakeDatabaseService>; ok?: boolean | (() => boolean); signedIn?: boolean }) {
    const calls: Call[] = [];
    const ok = opts.ok ?? true;
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            // The cookie session, signed in or not: never an Authorization header.
            expect(new Headers(init.headers).has('Authorization')).toBe(false);
            calls.push({ url, body: JSON.parse(String(init.body)), credentials: init.credentials });
            const answer = typeof ok === 'function' ? ok() : ok;
            if (answer === undefined) throw new TypeError('Failed to fetch');
            return new Response('{}', { status: answer ? 201 : 503 });
        }),
    );
    const signedIn = signal(opts.signedIn ?? false);
    const version = signal(1);
    const auth = {
        isSignedIn: signedIn,
        get accountVersion() {
            return version();
        },
        renewSession: async () => false,
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: opts.db.service },
            { provide: SaveService, useValue: { profileChanges: () => of({ id: 'main' }) } },
            { provide: PmdAuthService, useValue: auth },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const service = TestBed.inject(InstallIdService);
    return { service, calls, signedIn, version };
}

/** Let the first-save subscription's ensure() and any effect run to the end. */
async function settle(): Promise<void> {
    for (let i = 0; i < 5; i += 1) {
        TestBed.tick();
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

function installRow(db: ReturnType<typeof fakeDatabaseService>): Row | undefined {
    return db.collections.pmdInstall.rows[0];
}

describe('InstallIdService (#3524)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    it('mints an id on the first save, stores it, and posts it once', async () => {
        const db = fakeDatabaseService();
        const { service, calls } = boot({ db });
        service.start();
        await settle();

        const row = installRow(db);
        // The one id shape api-time's `/pmd/installs` takes.
        expect(row?.['installId']).toMatch(UUID_V4);
        expect(row?.['sentAt']).toEqual(expect.any(String));
        expect(service.installId()).toBe(row?.['installId']);
        expect(calls).toEqual([{ url: '/api/pmd/installs', body: { installId: row?.['installId'] }, credentials: 'include' }]);
    });

    it('never posts again once sent, boot after boot', async () => {
        const db = fakeDatabaseService();
        boot({ db }).service.start();
        await settle();
        const minted = installRow(db)?.['installId'];

        for (let n = 0; n < 3; n += 1) {
            const next = boot({ db });
            next.service.start();
            next.service.start();
            await settle();
            await next.service.ensure();
            expect(next.calls).toEqual([]);
            expect(next.service.installId()).toBe(minted);
        }
        expect(db.collections.pmdInstall.rows).toHaveLength(1);
    });

    it('keeps the id but not the sent flag when offline, and sends on the next boot', async () => {
        const db = fakeDatabaseService();
        const offline = boot({ db, ok: () => undefined as unknown as boolean });
        offline.service.start();
        await settle();
        const minted = installRow(db)?.['installId'];
        expect(minted).toEqual(expect.any(String));
        expect(installRow(db)?.['sentAt']).toBeNull();
        expect(offline.calls).toHaveLength(1);

        const refused = boot({ db, ok: false });
        refused.service.start();
        await settle();
        expect(installRow(db)?.['sentAt']).toBeNull();

        const online = boot({ db });
        online.service.start();
        await settle();
        expect(online.calls).toEqual([{ url: '/api/pmd/installs', body: { installId: minted }, credentials: 'include' }]);
        expect(installRow(db)?.['sentAt']).toEqual(expect.any(String));
        // The id itself never changed.
        expect(installRow(db)?.['installId']).toBe(minted);
    });

    it('two callers at once mint one id and post once', async () => {
        const db = fakeDatabaseService();
        const { service, calls } = boot({ db });
        const [a, b] = await Promise.all([service.ensure(), service.ensure()]);
        expect(a).toBe(b);
        expect(db.collections.pmdInstall.rows).toHaveLength(1);
        expect(calls).toHaveLength(1);
    });

    it('does nothing on a save that would not open', async () => {
        const db = fakeDatabaseService();
        Object.assign(db.service, { openFailure: () => ({ kind: 'migration' }) });
        const { service, calls } = boot({ db });
        expect(await service.ensure()).toBeNull();
        expect(db.collections.pmdInstall.rows).toEqual([]);
        expect(calls).toEqual([]);
    });

    it('links the install to the account once per sign-in, with the cookie session', async () => {
        const db = fakeDatabaseService({
            install: [{ id: 'main', installId: 'install-a', createdAt: '2026-11-01T00:00:00.000Z', sentAt: '2026-11-01T00:00:01.000Z' }],
        });
        const { service, calls, signedIn, version } = boot({ db });
        service.start();
        await settle();
        expect(calls).toEqual([]);

        signedIn.set(true);
        await settle();
        expect(calls).toEqual([{ url: '/api/pmd/installs', body: { installId: 'install-a' }, credentials: 'include' }]);

        // Nothing new for the same account…
        TestBed.tick();
        await settle();
        expect(calls).toHaveLength(1);

        // …and once more for the next one.
        version.set(2);
        await settle();
        expect(calls).toHaveLength(2);
    });

    it('a signed-in send counts as the install being sent', async () => {
        const db = fakeDatabaseService({
            install: [{ id: 'main', installId: 'install-b', createdAt: '2026-11-01T00:00:00.000Z', sentAt: null }],
        });
        let answered = 0;
        // The anonymous POST fails; the signed-in one is taken.
        const { service } = boot({ db, signedIn: true, ok: () => answered++ > 0 });
        service.start();
        await settle();
        expect(installRow(db)?.['sentAt']).toEqual(expect.any(String));
    });
});
