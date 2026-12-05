import { describe, expect, it } from 'vitest';
import { compareBuilds, mainBundleName, runningMainBundle, type BuildIdentity } from './build-identity';

/**
 * The update prompt's comparison (Discord report 2026-12-02: "Reload" kept
 * coming back on a tab already on the newest build). The main bundle is the
 * code; the version string is only what the server said at boot, which a
 * tab the service worker answered from its cache reads as the newest too.
 */

const OLD_MAIN = 'main-5XQJZYP6.js';
const NEW_MAIN = 'main-QW3RTY12.js';

function build(version: string | null, main: string | null): BuildIdentity {
    return { version, main };
}

describe('mainBundleName', () => {
    it('reads the file name out of a src, an absolute URL or the stamp', () => {
        expect(mainBundleName('main-5XQJZYP6.js')).toBe(OLD_MAIN);
        expect(mainBundleName('/main-5XQJZYP6.js')).toBe(OLD_MAIN);
        expect(mainBundleName('https://pmd-online.com/main-5XQJZYP6.js?ngsw-cache-bust=0.4#x')).toBe(OLD_MAIN);
        expect(mainBundleName('  main-5XQJZYP6.js ')).toBe(OLD_MAIN);
    });

    it('is null for anything that is not a hashed main bundle', () => {
        expect(mainBundleName('main.js')).toBeNull(); // the dev server's: says nothing about its content
        expect(mainBundleName('chunk-WSYI3WMH.js')).toBeNull();
        expect(mainBundleName('polyfills-ABC.js')).toBeNull();
        expect(mainBundleName('domain-main-ABC.js')).toBeNull();
        expect(mainBundleName('main-ABC.js/')).toBeNull();
        expect(mainBundleName('')).toBeNull();
        expect(mainBundleName(null)).toBeNull();
        expect(mainBundleName(undefined)).toBeNull();
    });
});

describe('runningMainBundle', () => {
    function page(html: string): Document {
        return new DOMParser().parseFromString(`<!doctype html><html><head>${html}</head><body></body></html>`, 'text/html');
    }

    it('names the main bundle the page loaded, past inline and data scripts', () => {
        const doc = page(
            '<script type="application/ld+json">{}</script><script>window.__pmdBoot = 1</script>' +
                '<link rel="modulepreload" href="chunk-WSYI3WMH.js"><script src="polyfills-ABC.js" type="module"></script>' +
                '<script src="main-5XQJZYP6.js" type="module"></script>',
        );
        expect(runningMainBundle(doc)).toBe(OLD_MAIN);
    });

    it('is null for a page with no hashed main bundle, or no document', () => {
        expect(runningMainBundle(page('<script src="main.js" type="module"></script>'))).toBeNull();
        expect(runningMainBundle(page(''))).toBeNull();
        expect(runningMainBundle(null)).toBeNull();
    });
});

describe('compareBuilds', () => {
    it('the same main bundle is the same build, whatever the version strings say', () => {
        // A rebuild of unchanged code: a new stamp, the same bundle.
        expect(compareBuilds(build('2026.12.04+2589b43', OLD_MAIN), build('2026.12.05+0000000', OLD_MAIN))).toEqual({ verdict: 'same', byBundle: true });
    });

    it('another main bundle is another build, even under the same version string (a tab from the worker cache)', () => {
        expect(compareBuilds(build('2026.12.04+2589b43', OLD_MAIN), build('2026.12.04+2589b43', NEW_MAIN))).toEqual({ verdict: 'other', byBundle: true });
    });

    it('falls back to the version strings when either side names no bundle', () => {
        expect(compareBuilds(build('2026.12.04+2589b43', null), build('2026.12.04+2589b43', NEW_MAIN))).toEqual({ verdict: 'same', byBundle: false });
        expect(compareBuilds(build('2026.12.04+2589b43', OLD_MAIN), build('2026.12.05+0000000', null))).toEqual({ verdict: 'other', byBundle: false });
    });

    it('is unknown with nothing to compare', () => {
        expect(compareBuilds(build('2026.12.04+2589b43', OLD_MAIN), null)).toEqual({ verdict: 'unknown', byBundle: false });
        expect(compareBuilds(build(null, OLD_MAIN), build('2026.12.04+2589b43', null))).toEqual({ verdict: 'unknown', byBundle: false });
        expect(compareBuilds(build(null, null), build(null, null))).toEqual({ verdict: 'unknown', byBundle: false });
    });
});
