/**
 * Mega-stone item generator (2026-07-16).
 *
 * Emits one held-item `def({...})` per mega stone, INLINED into
 * item-registry.ts between the MEGA_STONES_START/END markers. Inlined
 * rather than imported so item-registry stays a self-contained leaf — the
 * content-audit scripts import it under `node --experimental-strip-types`,
 * whose ESM loader can't resolve a local value import (dir → UNSUPPORTED_DIR,
 * extensionless → MODULE_NOT_FOUND).
 *
 * The stone id here MUST match megaStoneId() in pmd-mega.ts (same slug), so
 * the runtime resolveMega() maps the held stone to its forme.
 *
 * Run: node --experimental-strip-types scripts/generate-mega-stones.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REGISTRY = join(__dirname, '../src/app/shared/config/item-registry.ts');

// Same slug as pmd-mega.ts megaStoneId().
const stoneId = (name: string) =>
    name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Stone texture tinted by the mega's primary type (all confirmed on CDN). */
const TEXTURE: Record<string, string> = {
    Fire: 'Stone_Red.None',
    Water: 'Stone_Blue.None',
    Grass: 'Stone_Green.None',
    Electric: 'Stone_Yellow.None',
    Psychic: 'Stone_Purple.None',
    Ghost: 'Stone_Purple.None',
    Poison: 'Stone_Purple.None',
    Dragon: 'Stone_Purple.None',
    Fighting: 'Stone_Orange.None',
    Ground: 'Stone_Brown.None',
    Rock: 'Stone_Brown.None',
    Dark: 'Stone_Black.None',
    Ice: 'Stone_White.None',
    Steel: 'Stone_White.None',
    Fairy: 'Stone_White.None',
    Normal: 'Stone_White.None',
    Bug: 'Stone_Green.None',
    Flying: 'Stone_Blue.None',
};

const gen = Dex.forGen(9);
const lines: string[] = [];
const seen = new Set<string>();

for (const sp of gen.species.all()) {
    if (!/^Mega/.test(sp.forme ?? '')) continue;
    // Match pmd-generations' pmdExists filter EXACTLY so the registry's
    // stones == the runtime resolver's formes (Past megas only; drop CAP /
    // custom / future non-standard like "Absolite Z").
    if (!sp.exists) continue;
    if (sp.isNonstandard !== null && sp.isNonstandard !== 'Past') continue;
    const stoneName = (sp as { requiredItem?: string }).requiredItem;
    if (!stoneName) continue; // Rayquaza (Dragon Ascent) — handled at runtime
    const id = stoneId(stoneName);
    if (seen.has(id)) continue;
    seen.add(id);
    const texture = TEXTURE[sp.types[0]] ?? 'Stone_Red.None';
    lines.push(
        `        def({ id: '${id}', name: '${stoneName.replace(/'/g, "\\'")}', ` +
            `category: 'held', texture: '${texture}', buyPrice: 3000, sellPrice: 800, ` +
            `effect: { kind: 'held' }, shopWeight: 1, megaStone: true }),`,
    );
}
lines.sort();

const src = readFileSync(REGISTRY, 'utf8');
const start = src.indexOf('// <<< MEGA_STONES_START');
const end = src.indexOf('// <<< MEGA_STONES_END');
if (start < 0 || end < 0) throw new Error('MEGA_STONES markers not found in item-registry.ts');
const before = src.slice(0, src.indexOf('\n', start) + 1);
const after = src.slice(src.lastIndexOf('\n', end) + 1);
writeFileSync(REGISTRY, before + lines.join('\n') + '\n' + after);
console.log(`Generated ${lines.length} mega-stone item defs into item-registry.ts`);
