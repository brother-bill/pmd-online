/**
 * Every `sound/battle` key the game can ask the CDN for whose Ogg the CDN
 * carries: the list `battle-sfx-twins.ts` holds, so each has an MP3 twin
 * for Safari on iOS before 18.4, which decodes no Ogg (PMD-ONLINE-11,
 * 2026-12-02).
 *
 * Which keys the game can ask for:
 *
 *  - a move's own sound: `BattleSfxService.playMove` turns a move's display
 *    name into `DUN_<Name_With_Underscores>` (two moves keep a legacy
 *    spelling), and every Gen 9 dex move name is one the game may play;
 *  - every key the client names as a string literal in the battle rip's
 *    shape (`DUN_…`, `EVT_…`, `_UNK_DUN_…`): cutscene cues, the pickup and
 *    hit sounds, the café's stand-ins (which `queueKitchenSfx` loads under
 *    the same keys). A key a comment quotes is a candidate too, which can
 *    only add a key the HEAD then keeps or drops.
 *
 * Each candidate's `.ogg` is HEAD-checked at the asset base; the ones that
 * answer 200 are printed one per line, the count and their total size on
 * stderr. A key whose Ogg is not on the CDN has nothing to be twinned from
 * (a move with no sound of its own plays `DUN_Attack`).
 *
 * Run (from apps/pmd-online):
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/audio/list-battle-sfx-keys.ts > /tmp/battle-keys.txt
 * then compare with `BATTLE_SFX_TWIN_KEYS`, and give a new key its twin
 * (`encode-mp3-twins.ts --keys`). Env: ASSET_BASE_URL.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';
import { assetBase } from '../assets/asset-base.ts';
import { clientSourceFiles } from '../assets/asset-refs.ts';

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** `BattleSfxService`'s spellings the slug rule does not produce (its `LEGACY_KEYS`). */
const LEGACY_KEYS: Readonly<Record<string, string>> = {
    'Bubble Beam': 'DUN_BubbleBeam',
    'Conversion 2': 'DUN_Conversion2',
};

/** `BattleSfxService.moveKey`: "Aqua Tail" → `DUN_Aqua_Tail`. */
export function moveSfxKey(moveName: string): string {
    const legacy = LEGACY_KEYS[moveName];
    if (legacy) return legacy;
    return `DUN_${moveName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
}

/** A quoted battle-rip key (`'EVT_Roar'`, `` `DUN_Attack` ``) in source text. */
const LITERAL_KEY = /['"`]((?:_UNK_)?(?:DUN|EVT)_[A-Za-z0-9_]+)['"`]/g;

function literalKeys(): Set<string> {
    const keys = new Set<string>();
    for (const file of clientSourceFiles(join(APP_ROOT, 'src', 'app'))) {
        for (const match of readFileSync(file, 'utf8').matchAll(LITERAL_KEY)) keys.add(match[1]);
    }
    return keys;
}

async function main(): Promise<void> {
    const base = assetBase({ script: 'list-battle-sfx-keys' });
    const moves = Dex.forGen(9).moves.all().map(move => moveSfxKey(move.name));
    const candidates = [...new Set([...moves, ...literalKeys()])].sort();
    const found: { key: string; bytes: number }[] = [];
    let next = 0;
    // A dozen in flight: the CDN rate-limits a wide sweep, which reads as false misses.
    await Promise.all(
        Array.from({ length: 12 }, async () => {
            while (next < candidates.length) {
                const key = candidates[next++];
                const response = await fetch(`${base}/sound/battle/${key}.ogg`, { method: 'HEAD', signal: AbortSignal.timeout(20_000) });
                if (response.ok) found.push({ key, bytes: Number(response.headers.get('content-length') ?? 0) });
                else if (response.status !== 404) throw new Error(`${key}.ogg: HTTP ${response.status}; run again`);
            }
        }),
    );
    found.sort((a, b) => (a.key < b.key ? -1 : 1));
    for (const { key } of found) console.log(key);
    const total = found.reduce((sum, row) => sum + row.bytes, 0);
    console.error(`${found.length} of ${candidates.length} candidate keys have an Ogg at ${base} (${total} bytes)`);
}

await main();
