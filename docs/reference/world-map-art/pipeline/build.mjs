/* global process -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// One command for the whole package, from docs/reference/world-map-art:
//
//   node pipeline/build.mjs
//
// paint (source/) → finish (feature/world-map/) → previews (previews/) →
// verify (pipeline/verify-report.json). Deterministic: rerunning it on any
// box with Node 22 and ImageMagick reproduces every committed byte except
// the annotated preview's text antialiasing, which depends on the font build.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMBLEM_KEYS } from './paint-markers.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');
const app = resolve(pkg, '../../..');
const node = (script, ...args) =>
    execFileSync(process.execPath, [resolve(here, script), ...args], { cwd: pkg, stdio: 'inherit' });
const nodeTs = (script, ...args) =>
    execFileSync(
        process.execPath,
        [
            '--experimental-transform-types',
            '--no-warnings',
            '--import',
            resolve(app, 'scripts/ts-extension-resolver.mjs'),
            resolve(here, script),
            ...args,
        ],
        { cwd: pkg, stdio: 'inherit' },
    );

mkdirSync(resolve(pkg, 'feature/world-map/emblem'), { recursive: true });

// 1. Paint the sources.
node('paint-backdrop.mjs', '--seed', '4107', '--out', 'source/backdrop-source.png');
node('paint-markers.mjs', '--out', 'source');

// 2. Finish them onto the Object palette (the pixelize step).
node('finish.mjs', 'source/backdrop-source.png', 'feature/world-map/backdrop.png', '--max', '64', '--opaque');
node('finish.mjs', 'source/node-frame-source.png', 'feature/world-map/node-frame.png', '--max', '32');
for (const key of EMBLEM_KEYS) {
    node('finish.mjs', `source/emblem/${key}-source.png`, `feature/world-map/emblem/${key}.png`, '--max', '32');
}

// 3. Previews, 4. verification.
nodeTs('previews.mjs');
nodeTs('verify.mjs');
