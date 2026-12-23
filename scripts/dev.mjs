// `pnpm dev`: the dev server on http://localhost:4201, with the game's art
// and sound read from a folder on this machine instead of the project's CDN.
//
// The dev build's `assetBaseUrl` is `/assets-local` (environment.ts), the same
// same-origin path the community build uses. This script serves the asset
// folder on a free local port and starts `ng serve` with a proxy for that
// path, so the folder never enters Angular's asset pipeline or its file
// watcher (a full tree is ~460,000 files).
//
// `/api` goes to an api-time on this machine (`PMD_API_URL`, by default
// http://127.0.0.1:3000), as nginx does for local1.pmd-online.com. With none
// running those requests fail and the game plays as it does offline. Without
// the proxy, `ng serve` would answer them with index.html.
//
// The folder is `PMD_ASSETS_DIR` when set, otherwise `assets-local/` in this
// app (gitignored; a symlink is fine). README.md, "Assets", says where a copy
// comes from. With no folder the server starts anyway: menus and dialogs
// work, the art does not, and the notice below says what to do.
//
// Every argument is passed on to `ng serve` (`pnpm dev -- --port 4300`).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import httpServer from 'http-server';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The path the dev build loads assets from (`environment.ts`'s `assetBaseUrl`). */
export const ASSET_PATH = '/assets-local';
/** The path the dev build calls the backend on (`environment.ts`'s `apiBaseUrl`). */
export const API_PATH = '/api';
/** Points the dev server at an api-time somewhere else than `API_DEFAULT`. */
export const API_URL_ENV = 'PMD_API_URL';
export const API_DEFAULT = 'http://127.0.0.1:3000';
/** Points the dev server at an asset folder somewhere else on the machine. */
export const ASSET_DIR_ENV = 'PMD_ASSETS_DIR';
/**
 * A file every complete asset tree has: the particle manifest the game reads
 * at boot. A folder without it is a partial pack (the community pack can be
 * built per category), which is fine, and worth one line.
 */
export const ASSET_PROBE = 'particle/manifest.json';

/** The asset folder this run serves. */
export function resolveAssetDir(env = process.env, appRoot = APP_ROOT) {
    const configured = env[ASSET_DIR_ENV]?.trim();
    return configured ? resolve(configured) : join(appRoot, 'assets-local');
}

/**
 * What the folder holds, as the notice to print: `level` is `ok`, `partial`
 * or `missing`. Pure apart from the reads, so the spec drives it over a
 * temporary folder.
 */
export function describeAssetDir(dir) {
    let entries = [];
    try {
        if (statSync(dir).isDirectory()) entries = readdirSync(dir);
    } catch {
        entries = [];
    }
    if (entries.length === 0) {
        return {
            level: 'missing',
            lines: [
                `No game assets at ${dir}.`,
                'The sprites, maps and sounds are not in this repository. To play, either:',
                `  - put a copy of the asset tree there (README.md, "Assets"), or set ${ASSET_DIR_ENV} to where yours is;`,
                '  - or, while it still answers other sites, borrow the live CDN:',
                '    http://localhost:4201/?assets=https://assets.tahatime.com   (?assets= clears it)',
                'Starting anyway: menus and dialogs work, the art will be missing.',
            ],
        };
    }
    if (!existsSync(join(dir, ASSET_PROBE))) {
        return {
            level: 'partial',
            lines: [`Serving ${dir}, which has no ${ASSET_PROBE}: a partial asset tree, so some art will be missing.`],
        };
    }
    return { level: 'ok', lines: [`Serving game assets from ${dir}.`] };
}

/** The `ng serve` proxy config: the asset path to the local asset server, the API to api-time. */
export function proxyConfig(port, env = process.env) {
    return {
        [ASSET_PATH]: { target: `http://127.0.0.1:${port}`, secure: false, changeOrigin: false },
        [API_PATH]: { target: env[API_URL_ENV]?.trim() || API_DEFAULT, secure: false, changeOrigin: false },
    };
}

/**
 * The asset server. It serves a folder holding one link, `assets-local` →
 * the asset folder, so the proxied path needs no rewrite and nothing else is
 * reachable. `work` is the temporary folder around it (the proxy config goes
 * there, outside what is served); delete it when done. No browser caching: a
 * refreshed folder shows on the next reload.
 */
export function createAssetServer(assetDir) {
    const work = mkdtempSync(join(tmpdir(), 'pmd-dev-assets-'));
    const served = join(work, 'served');
    mkdirSync(served);
    symlinkSync(assetDir, join(served, ASSET_PATH.slice(1)), 'junction');
    const server = httpServer.createServer({ root: served, cache: -1, showDir: false, autoIndex: false, cors: true });
    return { server, work };
}

function listen(server) {
    return new Promise((resolveListen, reject) => {
        server.server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolveListen(server.server.address().port));
    });
}

async function main(argv) {
    const log = line => process.stdout.write(`[dev] ${line}\n`);
    const assetDir = resolveAssetDir();
    const described = describeAssetDir(assetDir);
    for (const line of described.lines) log(line);

    const { server, work } = createAssetServer(assetDir);
    const port = await listen(server);
    const proxyFile = join(work, 'proxy.conf.json');
    writeFileSync(proxyFile, JSON.stringify(proxyConfig(port), null, 2));

    const require = createRequire(import.meta.url);
    const ng = require.resolve('@angular/cli/bin/ng.js');
    const child = spawn(
        process.execPath,
        [ng, 'serve', '--port', '4201', '--host', '0.0.0.0', '--proxy-config', proxyFile, ...argv],
        { cwd: APP_ROOT, stdio: 'inherit' },
    );

    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        server.close();
        rmSync(work, { recursive: true, force: true });
    };
    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.on(signal, () => child.kill(signal));
    }
    child.on('exit', (code, signal) => {
        cleanup();
        process.exit(code ?? (signal ? 1 : 0));
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).catch(error => {
        process.stderr.write(`[dev] ${error instanceof Error ? error.message : String(error)}\n`);
        process.exit(1);
    });
}
