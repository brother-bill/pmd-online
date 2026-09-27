import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateLoader, TranslateService } from '@ngx-translate/core';
import { provideTranslation } from '@singularity/ngx-utils';
import { BALANCE } from '../config/balance.config';
import { BUILD_VERSION_URL } from '../../core/services/build-version/build-version.service';
import {
    BuildStampedTranslateLoader,
    provideBuildStampedTranslations,
    translationUrl,
} from './build-stamped-translate-loader';

/**
 * The language packs are fetched under the deploy's build stamp.
 *
 * Owner playtest 2026-09-27 read `story.fishing.ui.lake.action.waiting` on the
 * lake's button: new JavaScript (content-hashed, so always fresh) running
 * against the previous deploy's en.json (one URL forever, no Cache-Control,
 * so reused heuristically). The fix is a per-deploy URL, and these hold the
 * three ways the stamp can arrive — stamped, local, never — plus the one
 * thing that makes any of it take effect: this loader, not ngx-utils' own,
 * is the one `provideTranslation()` ends up using.
 *
 * Wired the way `app.config.ts` wires it, so the bootstrap initializer is the
 * real one and the request it makes is the request a browser makes.
 */

const STAMP = '2026.09.27+abc1234';
const PACK = { title: { game: 'Pokémon Mystery Dungeon Online' } };

function stampAnswer(version: string): Response {
    return {
        ok: true,
        status: 200,
        json: async () => ({ app: 'pmd-online', version }),
    } as Response;
}

/** The controller of the module `boot()` built, verified after each test. */
let booted: HttpTestingController | null = null;

function boot(fetchImpl: () => Promise<Response>) {
    const fetchMock = vi.fn(fetchImpl);
    vi.stubGlobal('fetch', fetchMock);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            provideTranslation('en'),
            provideBuildStampedTranslations(),
        ],
    });
    // Injecting anything finalises the module, which starts the initializer
    // that asks for the default language.
    const translate = TestBed.inject(TranslateService);
    booted = TestBed.inject(HttpTestingController);
    return { http: booted, translate, fetch: fetchMock };
}

/** Let the stamp's promise chain reach the HTTP call. */
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('build-stamped translation loading', () => {
    afterEach(() => {
        booted?.verify();
        booted = null;
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('is the loader provideTranslation() ends up with', async () => {
        const { http } = boot(async () => stampAnswer(STAMP));
        expect(TestBed.inject(TranslateLoader)).toBeInstanceOf(BuildStampedTranslateLoader);
        await settle();
        http.expectOne(`i18n/en.json?v=${encodeURIComponent(STAMP)}`).flush(PACK);
    });

    it('asks for the pack under the stamp, and the strings it returns are the ones shown', async () => {
        const { http, translate, fetch } = boot(async () => stampAnswer(STAMP));
        await settle();

        expect(fetch).toHaveBeenCalledWith(BUILD_VERSION_URL, { cache: 'no-store' });
        http.expectOne(`i18n/en.json?v=${encodeURIComponent(STAMP)}`).flush(PACK);
        await settle();
        expect(translate.instant('title.game')).toBe(PACK.title.game);
    });

    it('holds bootstrap until the pack lands, so nothing renders a key before it', async () => {
        // The loading flash the owner saw on the lake's button was the stale
        // pack, not a race: every component renders after bootstrap, and
        // bootstrap waits for this request. This is what keeps it that way.
        const { http } = boot(async () => stampAnswer(STAMP));
        const init = TestBed.inject(ApplicationInitStatus);
        await settle();
        expect(init.done).toBe(false);

        http.expectOne(`i18n/en.json?v=${encodeURIComponent(STAMP)}`).flush(PACK);
        await init.donePromise;
        expect(init.done).toBe(true);
    });

    it('asks for the bare pack when the build is unstamped (ng serve, specs, e2e)', async () => {
        const { http } = boot(async () => stampAnswer('dev'));
        await settle();
        http.expectOne('i18n/en.json').flush(PACK);
    });

    it('waits for a stamp that never lands only as long as the cap, then asks for the bare pack', async () => {
        vi.useFakeTimers();
        const { http } = boot(() => new Promise<Response>(() => undefined));
        const cap = BALANCE.titleSequence.buildStampCapMs;

        await vi.advanceTimersByTimeAsync(cap - 1);
        http.expectNone(() => true);

        await vi.advanceTimersByTimeAsync(1);
        http.expectOne('i18n/en.json').flush(PACK);
    });

    it('asks for the bare pack when the stamp cannot be read', async () => {
        const { http } = boot(async () => {
            throw new TypeError('Failed to fetch');
        });
        await settle();
        http.expectOne('i18n/en.json').flush(PACK);
    });

    it('escapes the stamp, whose "+" a query string would otherwise read as a space', () => {
        expect(translationUrl('en', STAMP)).toBe('i18n/en.json?v=2026.09.27%2Babc1234');
        expect(translationUrl('ja', 'dev')).toBe('i18n/ja.json');
    });
});
