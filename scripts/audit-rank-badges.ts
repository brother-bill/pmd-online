/**
 * Rank badge art audit (design doc 04 §Badges, via doc 06 §5's asset-audit
 * idiom): does the CDN carry anything a team rank badge could be drawn from?
 *
 * Doc 04's asset plan is a fork — "reuse the PMD rank badge sprites from the
 * CDN if present … else commission a 10-icon set" — and this script is what
 * answers it. Run 2026-09-21 it said NO, and every tier drew an emoji. On
 * 2026-10-04 the commissioned set landed as flat `item/Rank_Badge_<Tier>.None`
 * images for six tiers, and the other four followed on 2026-11-18
 * (`rank.config.ts`'s `artBadge` rows, which `audit:items` now HEAD-checks),
 * so no tier is on a glyph any more; this script still answers "what badge
 * art does the CDN carry".
 *
 * Two passes, because the CDN has two kinds of category:
 *
 * 1. **Manifested** (`icon/`, `objects/`, `bg/`, `beam/`, `particle/`): the
 *    manifest IS the inventory, so every key is read and matched against the
 *    vocabulary a badge set would use. No guessing, no 404 sweep.
 * 2. **Flat** (`item/`, `ui/`): single PNGs with no listing — an R2 public
 *    domain does not enumerate — so plausible names are probed by HEAD. A
 *    miss here is weaker evidence than a miss above, and the report says so.
 *
 * This is a REPORT, not a gate: it exits 0 whatever it finds. Nothing is
 * broken by art being absent — `audit:items` is the gate, and it checks the
 * opposite direction (that an image the config names really exists).
 *
 * Run: pnpm run audit:rank-badges
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1.
 */

const ASSET_BASE = (process.env['ASSET_BASE_URL'] ?? 'https://assets.tahatime.com').replace(
    /\/+$/,
    '',
);

if (process.env['SKIP_CDN'] === '1') {
    console.log('SKIP_CDN=1 — skipping the rank badge audit');
    process.exit(0);
}

/**
 * What a rank badge set would be CALLED. Deliberately wide: the dumps name
 * things by what they look like (`Skull_Purple`, `Sword_Shield_Blue`), not
 * by what the game uses them for, so a usable badge could arrive as a medal,
 * a crest or a star long before anything is called "rank".
 */
const BADGE_WORDS =
    /rank|badge|medal|emblem|crest|crown|trophy|ribbon|award|seal|insignia|explorer/i;

/** Tier NAMES, checked separately — a hit on one of these alone is weak. */
const TIER_WORDS = /bronze|silver|gold|diamond|platinum|master|guild/i;

/**
 * Families that match a badge word for an unrelated reason. `Trap_Seal` is
 * the dump's move-sealing trap, not a wax seal on a certificate, and it is
 * the only false positive the 2026-09-21 run produced across 907 keys.
 * Narrow on purpose: a list that excuses whole categories would hide the
 * thing this script exists to find.
 */
const FALSE_POSITIVES = /^Trap_/;

/** GET with retries — one network blip must not read as "no art exists". */
async function fetchJson<T>(url: string): Promise<T | null> {
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 500 * attempt));
        try {
            const res = await fetch(url);
            if (res.ok) return (await res.json()) as T;
        } catch {
            // network throw → retry
        }
    }
    return null;
}

async function headOk(url: string): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 500 * attempt));
        try {
            const res = await fetch(url, { method: 'HEAD' });
            if (res.ok) return true;
        } catch {
            // network throw → retry
        }
    }
    return false;
}

interface FlatManifest {
    sheets?: { key: string }[];
    beams?: { key: string }[];
    particles?: { key: string }[];
}

/** Every key a category's manifest lists, whatever the collection is called. */
function keysOf(manifest: FlatManifest | null): string[] {
    const rows = manifest?.sheets ?? manifest?.beams ?? manifest?.particles ?? [];
    return rows.map(row => row.key);
}

const MANIFESTED = ['icon', 'objects', 'bg', 'beam', 'particle'] as const;

/**
 * Flat-category probes. `item/` follows the dump's `<Name>.None.png` shape;
 * `ui/` is hand-managed, so its names are ours to guess. Both lists are
 * suggestive rather than exhaustive — see the header.
 */
const FLAT_PROBES = [
    ...[
        'Badge',
        'Badge_Bronze',
        'Rank_Bronze',
        ...['Normal', 'Bronze', 'Silver', 'Gold', 'Diamond', 'Super', 'Ultra', 'Hyper', 'Master', 'Guildmaster'].map(
            tier => `Rank_Badge_${tier}`,
        ),
        'Medal',
        'Medal_Gold',
        'Crest',
        'Emblem',
    ].map(name => `item/${name}.None.png`),
    ...['badge', 'rank', 'rank/1', 'rank-badge/1', 'badges/bronze'].map(name => `ui/${name}.png`),
];

const hits: string[] = [];
const weakHits: string[] = [];

for (const category of MANIFESTED) {
    const manifest = await fetchJson<FlatManifest>(`${ASSET_BASE}/${category}/manifest.json`);
    if (manifest === null) {
        console.log(`  ? ${category}/manifest.json — unreachable, category NOT audited`);
        continue;
    }
    const keys = keysOf(manifest);
    const strong = keys.filter(key => BADGE_WORDS.test(key) && !FALSE_POSITIVES.test(key));
    const weak = keys.filter(key => !BADGE_WORDS.test(key) && TIER_WORDS.test(key));
    hits.push(...strong.map(key => `${category}/${key}`));
    weakHits.push(...weak.map(key => `${category}/${key}`));
    console.log(
        `  · ${category}: ${keys.length} key(s), ${strong.length} badge-shaped, ` +
            `${weak.length} tier-named`,
    );
}

for (const path of FLAT_PROBES) {
    if (await headOk(`${ASSET_BASE}/${path}`)) hits.push(path);
}
console.log(`  · flat probes: ${FLAT_PROBES.length} path(s) under item/ and ui/`);

console.log('');
if (hits.length > 0) {
    console.log('Rank badge candidates on the CDN:');
    for (const hit of hits) console.log(`  ✓ ${hit}`);
    console.log('');
    console.log(
        'Doc 04 §Badges takes the REUSE branch: name these as artBadge(glyph, image) rows\n' +
            'in RANK_TIERS (an item/ key) and audit:items will HEAD-check them.',
    );
} else {
    console.log('No rank badge art on the CDN.');
    console.log(
        'Doc 04 §Badges takes the COMMISSION branch: RANK_TIERS[].badge keeps image: null\n' +
            'and every surface draws the glyph. The plumbing is already there — art is the\n' +
            'only missing input.',
    );
}
if (weakHits.length > 0) {
    console.log('');
    console.log('Tier-named but not badge-shaped (almost certainly unrelated):');
    for (const hit of weakHits) console.log(`  ~ ${hit}`);
}
