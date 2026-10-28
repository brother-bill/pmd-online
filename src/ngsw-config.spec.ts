import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
    projects: Record<string, { architect: { build: { configurations: Record<string, { serviceWorker?: string }> } } }>;
};

const allPatterns = () => [
    ...config.assetGroups.flatMap(group => [...(group.resources.files ?? []), ...(group.resources.urls ?? [])]),
    ...config.dataGroups.flatMap(group => group.urls),
];

describe('ngsw-config.json', () => {
    it('is the production build\'s worker, and only the production build\'s', () => {
        const configurations = angular.projects['pmd-online'].architect.build.configurations;
        expect(configurations['production'].serviceWorker).toBe('ngsw-config.json');
        expect(configurations['e2e'].serviceWorker).toBeUndefined();
        expect(configurations['development'].serviceWorker).toBeUndefined();
    });

    it('prefetches the shell: index, every script and stylesheet, the fonts and the status page', () => {
        const shell = config.assetGroups.find(group => group.name === 'shell');
        expect(shell?.installMode).toBe('prefetch');
        for (const file of ['/index.html', '/status.html', '/*.js', '/*.css', '/fonts/**']) {
            expect(shell?.resources.files).toContain(file);
        }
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

    it('leaves the CDN\'s films alone: a range request cannot be cached', () => {
        const cdn = config.dataGroups.flatMap(group => group.urls).filter(url => url.startsWith('https://'));
        expect(cdn.length).toBeGreaterThan(0);
        for (const url of cdn) {
            expect(url.startsWith('https://assets.tahatime.com/')).toBe(true);
            expect(url).not.toBe('https://assets.tahatime.com/**');
            expect(url).not.toMatch(/\.mp4|\.webm|video\/\*\*|\.mp3|\.ogg|sound\/\*\*/);
        }
    });
});
