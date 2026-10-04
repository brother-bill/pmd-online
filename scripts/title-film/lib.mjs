/**
 * Shared plumbing for the title film (README.md in this folder): where
 * things live, finding Playwright and ffmpeg, running a child process.
 */

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
/** `apps/pmd-online` of this checkout. */
export const APP_DIR = resolve(HERE, '..', '..');

/**
 * Outputs and caches are big and never committed, and they should survive
 * whichever worktree rendered them — so they live in ONE place:
 * `$PMD_LOCAL_ASSETS`, else the `local-assets/` of the checkout this
 * runs from. A worktree that has none falls back to the owner's checkout,
 * which is where the soundtrack and the captured gameplay already are.
 */
function localAssets() {
    if (process.env.PMD_LOCAL_ASSETS) return resolve(process.env.PMD_LOCAL_ASSETS);
    const own = join(APP_DIR, 'local-assets');
    if (existsSync(join(own, 'sound'))) return own;
    const owner = join(process.env.HOME ?? '', 'singularity', 'apps', 'pmd-online', 'local-assets');
    if (existsSync(join(owner, 'sound'))) return owner;
    return own;
}

export const LOCAL_ASSETS = localAssets();
export const CACHE_DIR = join(LOCAL_ASSETS, 'film-cache');
export const OUT_DIR = join(LOCAL_ASSETS, 'video', 'film');
export const CAPTURE_DIR = join(LOCAL_ASSETS, 'video', 'capture');
export const SOUND_DIR = join(LOCAL_ASSETS, 'sound');
export const CDN = 'https://assets.tahatime.com';

export const FILM = JSON.parse(readFileSync(join(HERE, 'film.json'), 'utf-8'));

/** Playwright lives in the superproject's pnpm store — walk up to find it. */
export async function loadChromium() {
    const require = createRequire(import.meta.url);
    const candidates = ['playwright', '@playwright/test'];
    let dir = HERE;
    for (let up = 0; up < 8; up++) {
        const store = join(dir, 'node_modules', '.pnpm');
        if (existsSync(store)) {
            for (const entry of readdirSync(store)) {
                if (/^playwright@/.test(entry)) candidates.push(join(store, entry, 'node_modules', 'playwright'));
            }
        }
        dir = dirname(dir);
    }
    for (const id of candidates) {
        try {
            const mod = require(id);
            if (mod?.chromium) return mod.chromium;
        } catch {
            /* next candidate */
        }
    }
    throw new Error('playwright not found — run this from inside the monorepo checkout');
}

/** ffmpeg: `$FFMPEG`, then the static build title-capture unpacks, then PATH. */
export function ffmpegBin(name = 'ffmpeg') {
    const env = process.env[name.toUpperCase()];
    if (env) return env;
    const local = join(LOCAL_ASSETS, 'tools', name);
    return existsSync(local) ? local : name;
}

export function run(cmd, args, { quiet = true, capture = false } = {}) {
    return new Promise((ok, fail) => {
        const child = spawn(cmd, args, { stdio: ['ignore', capture ? 'pipe' : quiet ? 'ignore' : 'inherit', 'pipe'] });
        let out = '';
        let err = '';
        child.stdout?.on('data', d => (out += d));
        child.stderr?.on('data', d => (err += d));
        child.on('error', fail);
        child.on('close', code =>
            code === 0 ? ok(capture ? out + err : undefined) : fail(new Error(`${cmd} exited ${code}\n${err.slice(-2000)}`)),
        );
    });
}
