import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/cafe-3d')))!;
const FEATURE_DIR = join(APP_ROOT, 'src/app/features/cafe-3d');
const THREE_LIB_DIR = join(APP_ROOT, 'src/app/shared/lib/three');
const ENTRY = join(FEATURE_DIR, 'cafe-3d-view.component.ts');
const MAX_GZIP_BYTES = 155 * 1024;

const BUNDLE_SCRIPT = String.raw`
const { createRequire } = require('node:module');
const { join, sep } = require('node:path');
const { gzipSync } = require('node:zlib');
const { APP_ROOT, FEATURE_DIR, THREE_LIB_DIR, ENTRY } = process.env;
const fromApp = createRequire(join(APP_ROOT, 'package.json'));
const esbuild = createRequire(fromApp.resolve('@angular/build/package.json'))('esbuild');
esbuild.build({
    entryPoints: [ENTRY], bundle: true, write: false, minify: true, treeShaking: true,
    format: 'esm', target: 'es2022', platform: 'browser', logLevel: 'silent',
    tsconfig: join(APP_ROOT, 'tsconfig.app.json'),
    plugins: [{ name: 'main-chunk-is-external', setup(build) {
        build.onResolve({ filter: /.*/ }, args => {
            if (args.kind === 'entry-point') return undefined;
            if (args.path === 'three' || args.path.startsWith('three/')) return undefined;
            if (!args.path.startsWith('.')) return { path: args.path, external: true };
            const resolved = join(args.resolveDir, args.path);
            if (resolved.startsWith(FEATURE_DIR + sep) || resolved.startsWith(THREE_LIB_DIR + sep)) return undefined;
            return { path: args.path, external: true };
        });
    }}],
}).then(result => {
    const bytes = result.outputFiles[0].contents;
    process.stdout.write(JSON.stringify({ raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length }));
}, error => { process.stderr.write(String(error)); process.exit(1); });
`;

describe('Café 3D lazy chunk (doc 48)', () => {
    it('keeps three.js and the first slice under 155 KB gzip', () => {
        const measured = JSON.parse(execFileSync(process.execPath, ['-e', BUNDLE_SCRIPT], {
            env: { ...process.env, APP_ROOT, FEATURE_DIR, THREE_LIB_DIR, ENTRY },
            encoding: 'utf-8', timeout: 60_000,
        })) as { raw: number; gzip: number };
        expect(measured.raw).toBeGreaterThan(200 * 1024);
        expect(measured.gzip).toBeLessThan(MAX_GZIP_BYTES);
    }, 60_000);

    it('is imported by the café overlay alone, which keeps it inside @defer', () => {
        // The door used to be a dynamic import in the Guild Grounds that put
        // the view in a dialog. The café is a full-view overlay now (owner
        // playtest 2026-09-27) and its @defer is the one door to the chunk,
        // as the pond overlay's is to the lake's.
        const sources = (dir: string): string[] => readdirSync(dir).flatMap(name => {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) return sources(path);
            return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
        });
        const importers = sources(join(APP_ROOT, 'src'))
            .filter(path => !path.startsWith(FEATURE_DIR + sep))
            .filter(path => /features\/cafe-3d\/cafe-3d-(view\.component|scene)['"]/.test(readFileSync(path, 'utf-8')))
            .map(path => relative(APP_ROOT, path));
        expect(importers).toEqual([
            join('src', 'app', 'shared', 'components', 'overlays', 'cafe-3d', 'cafe-3d-overlay.component.ts'),
        ]);
        const overlay = readFileSync(join(APP_ROOT, importers[0]), 'utf-8');
        // Used in the template only inside the defer block: a second use
        // outside it would make the compiler import it eagerly.
        expect(overlay.match(/<app-cafe-3d-view\b/g) ?? []).toHaveLength(1);
        expect(overlay.indexOf('@defer')).toBeGreaterThan(-1);
        expect(overlay.indexOf('@defer')).toBeLessThan(overlay.indexOf('<app-cafe-3d-view'));

        const grounds = readFileSync(join(APP_ROOT, 'src/app/core/scenes/district/guild-grounds.scene.ts'), 'utf-8');
        expect(grounds).not.toMatch(/features\/cafe-3d/);
    });
});
