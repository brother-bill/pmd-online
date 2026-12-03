import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';

interface WebManifest {
    readonly id?: string;
    readonly name?: string;
    readonly short_name?: string;
    readonly start_url?: string;
    readonly scope?: string;
    readonly display?: string;
    readonly display_override?: readonly string[];
    readonly icons?: readonly { src: string; sizes: string }[];
}

const manifest = JSON.parse(readFileSync(join(ROOT, 'public', 'site.webmanifest'), 'utf8')) as WebManifest;
const indexHtml = readFileSync(join(ROOT, 'src', 'index.html'), 'utf8');

function meta(name: string): string | null {
    const doc = new DOMParser().parseFromString(indexHtml, 'text/html');
    return doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null;
}

/**
 * Add to Home Screen opens a standalone app (iPhone audit A2, ticket T4,
 * `docs/ios-compat-audit.md`). Safari deletes a site's storage after 7 days
 * of use without a visit, and a Home Screen web app is exempt, so for a guest
 * this is whether the save survives a week away. Before, the manifest had no
 * `display` and the icon opened a Safari tab, which is not exempt.
 */
describe('the Home Screen app', () => {
    it('is standalone, starting at the game and scoped to the whole origin', () => {
        expect(manifest.display).toBe('standalone');
        expect(manifest.start_url).toBe('/');
        // The whole origin: sign-in leaves for /api/auth/... and returns to
        // a path of this origin, and a return outside the scope would land
        // in a browser view instead of the app window.
        expect(manifest.scope).toBe('/');
        expect(manifest.id).toBe('/');
    });

    it('asks for full screen first, and falls back to standalone where that is not supported', () => {
        // display_override is read in order by browsers that know it (Android
        // Chrome opens the app full screen); display stays the fallback every
        // other browser reads, iOS included.
        expect(manifest.display_override).toEqual(['fullscreen', 'standalone']);
        expect(manifest.display).toBe('standalone');
    });

    it('is named for the Home Screen, and every icon it lists is in public/', () => {
        expect(manifest.short_name).toBe('PMD Online');
        expect(meta('apple-mobile-web-app-title')).toBe(manifest.short_name);
        expect(manifest.icons?.length).toBeGreaterThan(0);
        for (const icon of manifest.icons ?? []) {
            expect(() => readFileSync(join(ROOT, 'public', icon.src)), icon.src).not.toThrow();
        }
    });

    it('tells iOS before 16.4, which reads no manifest display, to open it standalone', () => {
        expect(meta('apple-mobile-web-app-capable')).toBe('yes');
        expect(meta('mobile-web-app-capable')).toBe('yes');
    });

    it('starts the page below the status bar, as a Safari tab does', () => {
        // "black-translucent" would put the portrait canvas strip under the
        // clock and move the band sheet's top (100vw / aspect) off it.
        expect(meta('apple-mobile-web-app-status-bar-style')).toBe('black');
        expect(indexHtml).toContain('viewport-fit=cover');
    });
});
