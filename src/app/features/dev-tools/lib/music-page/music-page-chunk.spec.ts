import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The Music page is a lazy chunk (owner R19's rule: nothing ships in the
 * production bundle's boot path). It carries the owner's whole listening
 * pass (`music-vibes.data.json`, ~80 KB) and a usage index over every scene
 * table, and no player needs either. That holds while
 *
 * 1. the pass is read by one file, `music-pass.ts`, and only the page's own
 *    files reach that one;
 * 2. the dialog is only ever a dynamic import (`openMusicPage`), so the hub
 *    and the asset map carry none of it.
 *
 * The static import graph is walked as `model-viewer-chunk.spec.ts` walks
 * it, `import type` and `export type` left out (they vanish at build).
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/dev-tools/lib/music-page/music-pass.ts')))!;
const SRC = join(APP_ROOT, 'src');
const DEV = join(SRC, 'app/features/dev-tools');
const PASS_JSON = join(SRC, 'app/shared/config/music-vibes.data.json');
const PASS = join(DEV, 'lib/music-page/music-pass.ts');
const SERVICE = join(DEV, 'services/music-page/music-notes.service.ts');
const DIALOG = join(DEV, 'ui/dialog/music-page-dialog/music-page-dialog.component.ts');
const OPENER = join(DEV, 'services/open-music-page.ts');
const HUB = join(DEV, 'ui/debug-menu/debug-menu.component.ts');
const ASSET_MAP = join(DEV, 'ui/debug-menu/debug-asset-map.component.ts');

const STATIC = /(?:^|\n)\s*(?:import|export)\s+(?!type\s)(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveLocal(from: string, specifier: string): string | null {
    if (!specifier.startsWith('.')) return null;
    const base = resolve(dirname(from), specifier);
    for (const candidate of [`${base}.ts`, join(base, 'index.ts'), base]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    return null;
}

function specifiers(source: string, pattern: RegExp): string[] {
    return [...source.matchAll(pattern)].map(match => match[1]);
}

function staticGraph(entry: string): Set<string> {
    const files = new Set<string>();
    const queue = [entry];
    while (queue.length) {
        const file = queue.pop()!;
        if (files.has(file)) continue;
        files.add(file);
        if (!file.endsWith('.ts')) continue;
        for (const specifier of specifiers(readFileSync(file, 'utf-8'), STATIC)) {
            const local = resolveLocal(file, specifier);
            if (local) queue.push(local);
        }
    }
    return files;
}

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sources(path);
        return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
    });
}

describe('the Music page chunk', () => {
    it('reads the listening pass in one file, and only the page reaches it', () => {
        const readers: string[] = [];
        const reachPass: string[] = [];
        for (const path of sources(SRC)) {
            for (const specifier of specifiers(readFileSync(path, 'utf-8'), STATIC)) {
                const local = resolveLocal(path, specifier);
                if (local === PASS_JSON) readers.push(relative(APP_ROOT, path));
                if (local === PASS) reachPass.push(relative(APP_ROOT, path));
            }
        }
        expect(readers).toEqual([relative(APP_ROOT, PASS)]);
        expect(reachPass).toEqual([relative(APP_ROOT, SERVICE)]);
    });

    it('the dialog reaches the pass (the walk really walked)', () => {
        const files = staticGraph(DIALOG);
        expect(files.has(SERVICE)).toBe(true);
        expect(files.has(PASS_JSON)).toBe(true);
    });

    it('the dialog is a dynamic import, so the hub and the asset map carry none of it', () => {
        for (const entry of [OPENER, HUB, ASSET_MAP]) {
            const files = staticGraph(entry);
            expect(files.has(DIALOG), relative(APP_ROOT, entry)).toBe(false);
            expect(files.has(SERVICE), relative(APP_ROOT, entry)).toBe(false);
            expect(files.has(PASS_JSON), relative(APP_ROOT, entry)).toBe(false);
        }
        expect(specifiers(readFileSync(OPENER, 'utf-8'), DYNAMIC).map(specifier => resolveLocal(OPENER, specifier))).toEqual([DIALOG]);
    });
});
