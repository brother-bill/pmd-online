/**
 * MP3 twins of the CDN's Ogg sounds, for browsers that decode no Ogg
 * (Safari on iOS before 18.4; PMD-ONLINE-11, 2026-12-02).
 *
 * For each `.mp3` key it is given, the script downloads the `.ogg` of the
 * same path from the asset CDN and encodes it with ffmpeg's LAME (VBR
 * quality 2, the source's own rate and channels, no tags) into
 * `cdn-upload/<key>`, the folder the owner uploads from. It never writes to
 * the CDN: the upload is the owner's step.
 *
 * Which keys. With no arguments: every `.mp3` on `PENDING_UPLOAD`
 * (`scripts/assets/asset-refs.ts`) whose Ogg the CDN carries, which is
 * today's UI blips. A batch (the battle effects, say) is a file of keys, one
 * per line: `--keys <file>`.
 *
 * Run (from apps/pmd-online, ffmpeg with libmp3lame on the PATH):
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/audio/encode-mp3-twins.ts
 *   … scripts/audio/encode-mp3-twins.ts --keys battle-keys.txt
 * Env: ASSET_BASE_URL (the tree the Ogg is read from).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PENDING_UPLOAD } from '../assets/asset-refs.ts';
import { assetBase } from '../assets/asset-base.ts';

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = join(APP_ROOT, 'cdn-upload');

/** The Ogg a twin is encoded from: the same key, `.ogg`. */
export function oggSourceOf(mp3Key: string): string {
    if (!mp3Key.endsWith('.mp3')) throw new Error(`${mp3Key}: a twin key ends in .mp3`);
    return `${mp3Key.slice(0, -'.mp3'.length)}.ogg`;
}

function keysFromArgs(argv: readonly string[]): string[] {
    const at = argv.indexOf('--keys');
    if (at >= 0) {
        const file = argv[at + 1];
        if (!file) throw new Error('--keys needs a file of keys, one per line');
        return readFileSync(file, 'utf8')
            .split('\n')
            .map(line => line.trim())
            .filter(line => line && !line.startsWith('#'));
    }
    return Object.keys(PENDING_UPLOAD).filter(key => key.endsWith('.mp3'));
}

async function main(): Promise<void> {
    const base = assetBase();
    const keys = keysFromArgs(process.argv.slice(2));
    // Downloads go in a folder of their own, never next to a script.
    const work = mkdtempSync(join(tmpdir(), 'mp3-twins-'));
    const written: string[] = [];
    try {
        for (const key of keys) {
            const source = oggSourceOf(key);
            const response = await fetch(`${base}/${source}`);
            if (!response.ok) {
                console.error(`✗ ${source}: HTTP ${response.status}, no twin written`);
                process.exitCode = 1;
                continue;
            }
            const input = join(work, 'in.ogg');
            writeFileSync(input, Buffer.from(await response.arrayBuffer()));
            const output = join(OUT_DIR, key);
            mkdirSync(dirname(output), { recursive: true });
            execFileSync(
                'ffmpeg',
                ['-v', 'error', '-y', '-i', input, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', '2', output],
                { stdio: 'inherit' },
            );
            written.push(`${key}  ${statSync(output).size} bytes`);
        }
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
    console.log(`${written.length} twin(s) in ${OUT_DIR}:`);
    for (const line of written) console.log(`  ${line}`);
}

await main();
