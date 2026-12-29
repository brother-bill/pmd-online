import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Generator, type Config, type Filesystem } from '@angular/service-worker/config';

import { BASIS_TRANSCODER_PATH, DRACO_DECODER_PATH } from './app/shared/lib/three/model-parser';
import { environment as prod } from './environments/environment.prod';
import {
    isStaticPagePath, STATIC_PAGE_SECTIONS, STATIC_PAGE_SUBTREES, staticPageNavigationExclusions,
} from './app/shell/static-page-handoff/static-page-paths';

/**
 * The offline app shell's manifest (2026-10-28). What it must cache, and the
 * few things it must never touch, because a cached copy of them is a stale
 * build or a broken request.
 */
interface NgswConfig {
    index: string;
    assetGroups: { name: string; installMode: string; resources: { files?: string[]; urls?: string[] } }[];
    dataGroups: { name: string; urls: string[]; cacheConfig: { strategy: string } }[];
    navigationUrls: string[];
}

const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const config = JSON.parse(readFileSync(join(cwd, 'ngsw-config.json'), 'utf8')) as NgswConfig;
const angular = JSON.parse(readFileSync(join(cwd, 'angular.json'), 'utf8')) as {
    projects: Record<
        string,
        {
            architect: {
                build: {
                    options: { assets: (string | { glob: string; input: string; output?: string })[] };
                    configurations: Record<string, { serviceWorker?: string }>;
                };
            };
        }
    >;
};

const allPatterns = () => [
    ...config.assetGroups.flatMap(group => [...(group.resources.files ?? []), ...(group.resources.urls ?? [])]),
    ...config.dataGroups.flatMap(group => group.urls),
];

/**
 * The worker's own answer to "is this a navigation it serves the app for?":
 * the globs compiled by `@angular/service-worker`'s config generator (what
 * the build writes into `ngsw.json`), then tested the way the worker's
 * `AppVersion.isNavigationRequest` tests them, on the path without its query
 * or hash: any positive pattern, and no negative one.
 */
async function compiledNavigation(): Promise<(url: string) => boolean> {
    const noFiles: Filesystem = {
        list: async () => [],
        read: async () => '',
        hash: async () => '',
        write: async () => undefined,
    };
    const manifest = (await new Generator(noFiles, '/').process(config as unknown as Config)) as {
        navigationUrls: { positive: boolean; regex: string }[];
    };
    const include = manifest.navigationUrls.filter(spec => spec.positive).map(spec => new RegExp(spec.regex));
    const exclude = manifest.navigationUrls.filter(spec => !spec.positive).map(spec => new RegExp(spec.regex));
    return url => {
        const path = url.replace(/[?#].*$/, '');
        return include.some(regex => regex.test(path)) && !exclude.some(regex => regex.test(path));
    };
}

/** Router segments for a path, as the router splits it (no empty segments, no query or hash). */
const segmentsOf = (url: string) => url.replace(/[?#].*$/, '').split('/').filter(part => part !== '');

/** The static pages beside the game (#5123): nginx serves these as files, never the app. */
const STATIC_PATHS = [
    '/about', '/about/', '/about/team/', '/about/?ref=search',
    '/privacy', '/privacy/',
    '/guide', '/guide/', '/guide/first-dungeon/', '/guide/a/b/c',
    '/wiki/contents', '/wiki/contents/', '/wiki/moves/', '/wiki/moves/tackle/', '/wiki/x', '/wiki/contents/#top',
    '/es', '/es/', '/es/guide/', '/es/wiki/contents/',
    '/ja', '/ja/', '/ja/about/', '/ja/wiki/contents/?q=1',
];

/** The game's own pages, which the worker must keep answering with the app. */
const SPA_PATHS = [
    '/', '/?dev', '/?title=0&twitchLink=linked', '/#x',
    '/wiki', '/wiki/', '/wiki#x', '/wiki#flowers', '/wiki?auth=signed_in&keep=yes#part', '/wiki/#gaps',
    // Neighbors of the static prefixes that are not them.
    '/aboutus', '/privacy-policy', '/guides', '/wikis', '/espresso', '/japan', '/wiki-old',
];

describe('ngsw-config.json', () => {
    it('is the production build\'s worker, and only the production build\'s', () => {
        const configurations = angular.projects['pmd-online'].architect.build.configurations;
        expect(configurations['production'].serviceWorker).toBe('ngsw-config.json');
        expect(configurations['e2e'].serviceWorker).toBeUndefined();
        expect(configurations['development'].serviceWorker).toBeUndefined();
    });

    it('prefetches the shell: index, the stylesheets, the fonts and the status page', () => {
        const shell = config.assetGroups.find(group => group.name === 'shell');
        expect(shell?.installMode).toBe('prefetch');
        for (const file of ['/index.html', '/status.html', '/*.css', '/fonts/**']) {
            expect(shell?.resources.files).toContain(file);
        }
    });

    it('leaves the social card out of the shell: only link previews fetch it', () => {
        // /*.png prefetches the icons; og-image.png (1200x630, index.html's
        // og:image) would ride along into every install without the exclusion.
        const shell = config.assetGroups.find(group => group.name === 'shell');
        expect(shell?.resources.files).toContain('/*.png');
        expect(shell?.resources.files).toContain('!/og-image.png');
    });

    it('lists every script as lazy, for the build to prefetch only the boot closure (audit PMD-04)', () => {
        // A glob cannot name the boot closure (every chunk is chunk-<hash>.js),
        // so scripts/boot-js.mjs moves it into the built ngsw.json's shell
        // after ng build; the rest is cached the first time the game asks.
        const scripts = config.assetGroups.find(group => group.name === 'scripts');
        expect(scripts?.installMode).toBe('lazy');
        expect(scripts?.resources.files).toEqual(['/*.js']);
        const shell = config.assetGroups.find(group => group.name === 'shell');
        for (const file of shell?.resources.files ?? []) expect(file.endsWith('.js')).toBe(false);
    });

    it('never caches version.json, which the deploy stamps after the build and the smoke checks read', () => {
        // In a hashed group a stamped file would fail its hash and fail the
        // whole version's install.
        for (const pattern of allPatterns()) expect(pattern).not.toMatch(/version\.json|\/\*\.json|^\/\*\*$/);
    });

    it('never answers an /api navigation with the app (sign-in callbacks land there)', () => {
        expect(config.navigationUrls).toContain('!/api/**');
        for (const pattern of allPatterns()) expect(pattern.startsWith('/api')).toBe(false);
    });

    it('serves the language packs and the front door from the network first, falling back to cache', () => {
        for (const group of config.dataGroups) expect(group.cacheConfig.strategy).toBe('freshness');
        const packs = config.dataGroups.find(group => group.name === 'language-packs');
        expect(packs?.urls).toEqual(['/i18n/**']);
    });

    it('names the production build\'s asset host and no other, so a CDN move edits both files', () => {
        // The worker matches these URLs literally, and the client asks for
        // assets at environment.prod.ts's assetBaseUrl. A fork (or a move)
        // that changes one and not the other leaves the front door uncached
        // offline with nothing failing, so the two are held equal here.
        const external = allPatterns().filter(url => /^[a-z]+:\/\//.test(url));
        expect(external.length).toBeGreaterThan(0);
        expect(prod.assetBaseUrl).toMatch(/^https:\/\/[^/]+$/);
        for (const url of external) expect(new URL(url.replace(/\*/g, 'x')).origin).toBe(prod.assetBaseUrl);
    });

    it('leaves the CDN\'s films alone: a range request cannot be cached', () => {
        const cdn = config.dataGroups.flatMap(group => group.urls).filter(url => url.startsWith('https://'));
        expect(cdn.length).toBeGreaterThan(0);
        for (const url of cdn) {
            expect(url.startsWith(`${prod.assetBaseUrl}/`)).toBe(true);
            expect(url).not.toBe(`${prod.assetBaseUrl}/**`);
            expect(url).not.toMatch(/\.mp4|\.webm|video\/\*\*|\.mp3|\.ogg|sound\/\*\*/);
        }
    });

    it('caches the Draco decoder on first use, never at install: only a shipped 3D model asks for it', () => {
        // angular.json copies three's glTF decoders to /draco/, where
        // PmdModelLibrary points DRACOLoader. ~760 KB that most sessions
        // never fetch, so not in the prefetched shell; lazy, so a model seen
        // once still decodes offline, and hashed, so a three bump replaces it.
        const assets = angular.projects['pmd-online'].architect.build.options.assets;
        expect(assets).toContainEqual({ glob: '*', input: 'node_modules/three/examples/jsm/libs/draco/gltf', output: 'draco' });
        expect(DRACO_DECODER_PATH).toBe('/draco/');
        const holding = config.assetGroups.filter(group => (group.resources.files ?? []).includes('/draco/**'));
        expect(holding.map(group => [group.name, group.installMode])).toEqual([['local-assets', 'lazy']]);
        const shell = config.assetGroups.find(group => group.name === 'shell');
        for (const file of shell?.resources.files ?? []) expect(file.startsWith('/draco')).toBe(false);
    });

    it('caches the Basis transcoder the same way: lazy, for the KTX2 textures a shipped model tier carries (#3531)', () => {
        const assets = angular.projects['pmd-online'].architect.build.options.assets;
        expect(assets).toContainEqual({ glob: 'basis_transcoder.*', input: 'node_modules/three/examples/jsm/libs/basis', output: 'basis' });
        expect(BASIS_TRANSCODER_PATH).toBe('/basis/');
        const holding = config.assetGroups.filter(group => (group.resources.files ?? []).includes('/basis/**'));
        expect(holding.map(group => [group.name, group.installMode])).toEqual([['local-assets', 'lazy']]);
        const shell = config.assetGroups.find(group => group.name === 'shell');
        for (const file of shell?.resources.files ?? []) expect(file.startsWith('/basis')).toBe(false);
    });

    describe('navigation: the static pages beside the game are never answered with the cached app (#5123)', () => {
        it('excludes exactly the static page paths the handoff route knows, after the defaults and /api', () => {
            expect(config.navigationUrls).toEqual([
                '/**', '!/**/*.*', '!/**/*__*', '!/**/*__*/**', '!/api/**',
                ...staticPageNavigationExclusions(),
            ]);
            expect(STATIC_PAGE_SECTIONS).toEqual(['about', 'privacy', 'guide', 'es', 'ja']);
            expect(STATIC_PAGE_SUBTREES).toEqual(['wiki']);
        });

        it.each(STATIC_PATHS)('%s goes to the network, and the router hands it over if a stale worker did not', async url => {
            const isNavigation = await compiledNavigation();
            expect(isNavigation(url)).toBe(false);
            expect(isStaticPagePath(segmentsOf(url))).toBe(true);
        });

        it.each(SPA_PATHS)('%s stays the app\'s, and the handoff route leaves it alone', async url => {
            const isNavigation = await compiledNavigation();
            expect(isNavigation(url)).toBe(true);
            expect(isStaticPagePath(segmentsOf(url))).toBe(false);
        });

        it('still serves no file and no /api path as a navigation', async () => {
            const isNavigation = await compiledNavigation();
            for (const url of ['/api/pmd/auth/callback', '/index.html', '/wiki/contents/index.html', '/status.html']) {
                expect(isNavigation(url)).toBe(false);
            }
        });
    });
});
