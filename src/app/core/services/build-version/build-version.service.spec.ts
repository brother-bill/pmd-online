import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { BUILD_VERSION_URL, BuildVersionService, DEV_BUILD_VERSION, withBuildStamp } from './build-version.service';

/**
 * The build stamp, against a stubbed `fetch`.
 *
 * The file is written by the deploy and read by nothing else, so the spec
 * holds the two ends of the contract: a stamped file reads through exactly
 * (that is what a bug report quotes), and every way the file can be absent or
 * wrong reads as `'dev'` without the promise rejecting — the label is not
 * allowed to be the thing that breaks a boot.
 */

/** The shape `deploy-frontends.yml`'s "Stamp frontend builds" step writes. */
const stamped = {
    app: 'pmd-online',
    version: '2026.09.23+abc1234',
    revision: {
        singularity: 'abc1234def5678901234567890abcdef12345678',
        'pmd-online': '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c',
    },
    built_at: '2026-09-23T12:34:56Z',
    deps_digest: '0123456789ab',
};

function answer(body: () => unknown, status = 200): Response {
    return {
        ok: status < 400,
        status,
        json: async () => body(),
    } as Response;
}

function build(): { service: BuildVersionService; fetch: ReturnType<typeof vi.fn> } {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.resetTestingModule();
    return { service: TestBed.inject(BuildVersionService), fetch: fetchMock };
}

describe('BuildVersionService', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('reads "dev" before anything has loaded', () => {
        const { service, fetch } = build();
        expect(service.version()).toBe('dev');
        expect(service.label()).toBe('dev');
        expect(service.revision()).toBeNull();
        expect(service.builtAt()).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });

    it('reads a stamped file through, uncached', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValue(answer(() => stamped));
        await service.load();

        expect(fetch).toHaveBeenCalledWith(BUILD_VERSION_URL, { cache: 'no-store' });
        expect(service.version()).toBe('2026.09.23+abc1234');
        expect(service.label()).toBe('v2026.09.23+abc1234');
        expect(service.builtAt()).toBe('2026-09-23T12:34:56Z');
        expect(service.revision()).toEqual({
            singularity: stamped.revision.singularity,
            app: stamped.revision['pmd-online'],
        });
        expect(service.shortRevision()).toEqual({ singularity: 'abc1234', app: '0f1e2d3' });
    });

    it('fetches once however many times it is asked', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValue(answer(() => stamped));
        await Promise.all([service.load(), service.load()]);
        await service.load();
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('reads the local placeholder as "dev" with no revision', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValue(answer(() => ({ app: 'pmd-online', version: 'dev' })));
        await service.load();
        expect(service.label()).toBe('dev');
        expect(service.shortRevision()).toBeNull();
    });

    it('keeps a singularity-only revision (an app that is not a submodule)', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValue(
            answer(() => ({ ...stamped, revision: { singularity: stamped.revision.singularity } })),
        );
        await service.load();
        expect(service.shortRevision()).toEqual({ singularity: 'abc1234', app: null });
    });

    describe('the build the server serves now, by both its names (the update prompt)', () => {
        it('reads the stamp\'s main bundle beside its version, uncached, every time', async () => {
            const { service, fetch } = build();
            fetch.mockResolvedValue(
                answer(() => ({ ...stamped, build: { index_sha256: 'f'.repeat(64), main: 'main-5XQJZYP6.js' } })),
            );
            await expect(service.servedBuild()).resolves.toEqual({ version: '2026.09.23+abc1234', main: 'main-5XQJZYP6.js' });
            await expect(service.servedVersion()).resolves.toBe('2026.09.23+abc1234');
            expect(fetch).toHaveBeenCalledTimes(2);
            expect(fetch).toHaveBeenCalledWith(BUILD_VERSION_URL, { cache: 'no-store' });
        });

        it('names no bundle for a stamp from before `build`, or a `build.main` that is not one', async () => {
            const { service, fetch } = build();
            fetch.mockResolvedValueOnce(answer(() => stamped));
            await expect(service.servedBuild()).resolves.toEqual({ version: '2026.09.23+abc1234', main: null });
            fetch.mockResolvedValueOnce(answer(() => ({ ...stamped, build: { main: 'index.html' } })));
            await expect(service.servedBuild()).resolves.toEqual({ version: '2026.09.23+abc1234', main: null });
            fetch.mockResolvedValueOnce(answer(() => ({ ...stamped, build: 'main-5XQJZYP6.js' })));
            await expect(service.servedBuild()).resolves.toEqual({ version: '2026.09.23+abc1234', main: null });
        });

        it('cannot say for the dev placeholder or an unreachable server', async () => {
            const { service, fetch } = build();
            fetch.mockResolvedValueOnce(answer(() => ({ app: 'pmd-online', version: 'dev' })));
            await expect(service.servedBuild()).resolves.toBeNull();
            fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
            await expect(service.servedBuild()).resolves.toBeNull();
        });
    });

    describe('the build this tab runs', () => {
        afterEach(() => document.querySelectorAll('script[data-spec-main]').forEach(script => script.remove()));

        it('names the main bundle the page loaded, not the version the server answered', async () => {
            const script = document.createElement('script');
            script.type = 'module';
            script.setAttribute('src', 'main-OLD00000.js');
            script.dataset['specMain'] = '';
            document.head.append(script);

            const { service, fetch } = build();
            fetch.mockResolvedValue(answer(() => ({ ...stamped, build: { main: 'main-NEW11111.js' } })));
            await service.load();
            expect(service.runningMain()).toBe('main-OLD00000.js');
            expect(service.running()).toEqual({ version: '2026.09.23+abc1234', main: 'main-OLD00000.js' });
        });

        it('names none on a page without a hashed main bundle, and no version before the stamp', () => {
            const { service } = build();
            expect(service.runningMain()).toBeNull();
            expect(service.running()).toEqual({ version: null, main: null });
        });
    });

    describe('fails soft to "dev"', () => {
        const cases: [string, () => Promise<Response>][] = [
            ['a missing file (404)', async () => answer(() => '<!doctype html>', 404)],
            [
                'malformed JSON',
                async () =>
                    answer(() => {
                        throw new SyntaxError('Unexpected token < in JSON at position 0');
                    }),
            ],
            ['JSON that is not an object', async () => answer(() => ['2026.09.23+abc1234'])],
            ['an object with no version', async () => answer(() => ({ app: 'pmd-online' }))],
            ['a blank version', async () => answer(() => ({ ...stamped, version: '  ' }))],
            ['a non-string version', async () => answer(() => ({ ...stamped, version: 20260923 }))],
            [
                'a network error',
                async () => {
                    throw new TypeError('Failed to fetch');
                },
            ],
        ];

        for (const [name, respond] of cases) {
            it(name, async () => {
                const { service, fetch } = build();
                fetch.mockImplementation(respond);
                const errors = vi.spyOn(console, 'error');

                await expect(service.load()).resolves.toBeUndefined();

                expect(service.version()).toBe('dev');
                expect(service.label()).toBe('dev');
                expect(service.revision()).toBeNull();
                expect(service.builtAt()).toBeNull();
                expect(errors).not.toHaveBeenCalled();
                errors.mockRestore();
            });
        }
    });
});

describe('withBuildStamp', () => {
    it('stamps a path with the build, encoded, and leaves a dev build\'s bare', () => {
        expect(withBuildStamp('models/manifest.json', '2026.11.18+abc1234')).toBe('models/manifest.json?v=2026.11.18%2Babc1234');
        expect(withBuildStamp('a.json?x=1', '2026.11.18')).toBe('a.json?x=1&v=2026.11.18');
        expect(withBuildStamp('objects/manifest.json', DEV_BUILD_VERSION)).toBe('objects/manifest.json');
    });
});
