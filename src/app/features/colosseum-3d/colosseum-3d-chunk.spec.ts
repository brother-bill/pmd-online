import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

import { COLOSSEUM_3D } from '../../shared/config/colosseum-3d.config';

/**
 * The Colosseum's 3D view is a lazy chunk, held the way the home's is
 * (`home-3d-chunk.spec.ts`):
 *
 * 1. **Its size.** Bundled as the app build does it, with everything the
 *    main chunk already carries marked external, so what is measured is
 *    what the first switch to 3D downloads: three.js, `shared/lib/three`
 *    and this folder. Budget: `COLOSSEUM_3D.maxGzipBytes`.
 * 2. **Its one door.** Only the 3D host imports the view, inside @defer, so
 *    three.js stays out of the main chunk.
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/colosseum-3d')))!;
const FEATURE_DIR = join(APP_ROOT, 'src/app/features/colosseum-3d');
const THREE_LIB_DIR = join(APP_ROOT, 'src/app/shared/lib/three');
const ENTRY = join(FEATURE_DIR, 'colosseum-3d-view.component.ts');
const HOST = join('src', 'app', 'shared', 'components', 'overlays', 'colosseum', 'colosseum-3d-host.component.ts');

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

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sources(path);
        return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
    });
}

describe('Colosseum 3D lazy chunk', () => {
    it('keeps three.js and the arena view under its gzip budget', () => {
        const measured = JSON.parse(
            execFileSync(process.execPath, ['-e', BUNDLE_SCRIPT], {
                env: { ...process.env, APP_ROOT, FEATURE_DIR, THREE_LIB_DIR, ENTRY },
                encoding: 'utf-8',
                timeout: 60_000,
            }),
        ) as { raw: number; gzip: number };
        // Sanity: three really is in there, so a broken plugin cannot pass
        // by measuring an empty file.
        expect(measured.raw).toBeGreaterThan(200 * 1024);
        expect(measured.gzip).toBeLessThan(COLOSSEUM_3D.maxGzipBytes);
    }, 60_000);

    it('is imported only by the 3D host, inside @defer', () => {
        const importers = sources(join(APP_ROOT, 'src'))
            .filter(path => !path.startsWith(FEATURE_DIR + sep))
            .filter(path => /features\/colosseum-3d\//.test(readFileSync(path, 'utf-8')))
            .map(path => relative(APP_ROOT, path));
        expect(importers).toEqual([HOST]);
        const host = readFileSync(join(APP_ROOT, HOST), 'utf-8');
        expect(host.match(/<app-colosseum-3d-view\b/g) ?? []).toHaveLength(1);
        expect(host.indexOf('@defer')).toBeGreaterThan(-1);
        expect(host.indexOf('@defer')).toBeLessThan(host.indexOf('<app-colosseum-3d-view'));
    });
});
