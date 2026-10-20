/**
 * Portrait form generator (2026-10-20): which SpriteCollab FORM each @pkmn
 * forme's portrait lives under.
 *
 * A Squawkabilly-Blue from Minecraft showed in the storage dialog with the
 * GREEN bird's portrait at best (and Bulbasaur, the placeholder, at worst):
 * the CDN keeps portraits/0931/0001/ for Blue, but nothing in the app knew
 * that 'Blue' means form 0001. SpriteCollab's tracker.json names each form
 * of each dex (`subgroups`), so this reads it, matches every @pkmn forme of
 * that dex against those names, and writes
 * src/app/shared/lib/pokemon-data/portrait-forms.generated.ts.
 *
 * The tracker is read at the SpriteCollab commit the CDN was built from
 * (`meta/versions.lock.json` on the CDN), so the table names the forms the
 * CDN actually holds. Override with SPRITECOLLAB_COMMIT=<sha>.
 *
 * Run after a SpriteCollab upload, beside `pnpm sync:sprite-coverage`
 * (docs/asset-pipeline.md):
 *   pnpm generate:portrait-forms
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, '../src/app/shared/lib/pokemon-data/portrait-forms.generated.ts');
const CDN = (process.env['ASSET_BASE_URL'] ?? 'https://assets.tahatime.com').replace(/\/+$/, '');

interface TrackerNode {
    name: string;
    subgroups?: Record<string, TrackerNode>;
}

/** SpriteCollab's variant path: form / shiny / gender. */
const BASE_FORM = '0000';
const PLAIN = '0000';
const FEMALE = '0002';

/**
 * @pkmn formes whose SpriteCollab name is not the forme itself or a name it
 * prefixes. Every other forme matches by name (case and punctuation
 * ignored: 'Mega-X' is 'Mega_X'), then by prefix ('Original' is
 * 'Original_Cap', 'Ruby-Cream' is 'Ruby_Cream_Strawberry_Sweet').
 */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
    Gmax: ['Gigantamax'],
    'Low-Key-Gmax': ['Gigantamax'],
    'Rapid-Strike-Gmax': ['Rapid_Strike_Gigantamax'],
    'Paldea-Combat': ['Paldea'],
    'Spiky-eared': ['Spiky'],
    Sandy: ['Sand'],
    'Blue-Striped': ['Blue'],
    'White-Striped': ['White'],
    Savanna: ['Savannah'],
    'Three-Segment': ['Three'],
};

/** Battle-only suffixes drawn as the forme without them (Totem, Tera). */
const ART_NEUTRAL_SUFFIX = /-(Totem|Tera)$/;

const normalise = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

async function trackerCommit(): Promise<string> {
    const pinned = process.env['SPRITECOLLAB_COMMIT'];
    if (pinned) return pinned;
    const res = await fetch(`${CDN}/meta/versions.lock.json`);
    if (!res.ok) throw new Error(`${res.status}: ${CDN}/meta/versions.lock.json`);
    const stamp = (await res.json()) as { repos: { SpriteCollab: { commit: string } } };
    return stamp.repos.SpriteCollab.commit;
}

const commit = await trackerCommit();
if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Expected a full commit, got ${commit}`);
const trackerUrl = `https://raw.githubusercontent.com/PMDCollab/SpriteCollab/${commit}/tracker.json`;
const res = await fetch(trackerUrl);
if (!res.ok) throw new Error(`${res.status}: ${trackerUrl}`);
const tracker = (await res.json()) as Record<string, TrackerNode>;

/** The form `species`'s forme's name points at, or null for the base form. */
function formFor(node: TrackerNode, baseSpecies: string, forme: string): string | null {
    const forms = Object.entries(node.subgroups ?? {})
        .filter(([id, form]) => id !== BASE_FORM && form.name)
        .sort(([a], [b]) => a.localeCompare(b));
    const names = [forme, ...(ALIASES[forme] ?? [])].map(normalise);
    for (const name of names) {
        const exact = forms.find(([, form]) => normalise(form.name) === name);
        if (exact) return exact[0];
    }
    for (const name of names) {
        const prefixed = forms.find(([, form]) => normalise(form.name).startsWith(name));
        if (prefixed) return prefixed[0];
    }
    // Raticate-Alola-Totem is drawn as Raticate-Alola; Ogerpon-Teal-Tera as
    // Ogerpon, since there is no Ogerpon-Teal forme to be drawn as.
    const stripped = forme.replace(ART_NEUTRAL_SUFFIX, '');
    // (Dex resolves 'Ogerpon-Teal' as an alias of Ogerpon, hence the forme check.)
    if (stripped !== forme && Dex.species.get(`${baseSpecies}-${stripped}`).forme === stripped) {
        return formFor(node, baseSpecies, stripped);
    }
    return null;
}

/** True when SpriteCollab has a female variant of the base form. */
function hasFemale(node: TrackerNode): boolean {
    const base = node.subgroups?.[BASE_FORM];
    return Object.values(base?.subgroups ?? {}).some(shiny => !!shiny.subgroups?.[FEMALE]);
}

const table = new Map<number, Map<string, string>>();
let unmatched = 0;
for (const species of Dex.species.all()) {
    if (!species.forme || species.num <= 0) continue;
    const node = tracker[String(species.num).padStart(4, '0')];
    if (!node) continue;
    // A female forme (Meowstic-F, Indeedee-F) is SpriteCollab's female
    // variant of the base form, not a form of its own.
    const variant =
        species.forme === 'F'
            ? hasFemale(node)
                ? `${BASE_FORM}/${PLAIN}/${FEMALE}`
                : null
            : formFor(node, species.baseSpecies, species.forme);
    if (!variant) {
        unmatched++;
        continue;
    }
    const formes = table.get(species.num) ?? new Map<string, string>();
    formes.set(species.forme, variant);
    table.set(species.num, formes);
}

// A double-quoted key for "Pa'u", the one forme with an apostrophe.
const quote = (key: string) =>
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : key.includes("'") ? JSON.stringify(key) : `'${key}'`;
const rows = [...table.entries()]
    .sort(([a], [b]) => a - b)
    .map(([num, formes]) => {
        const cells = [...formes.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([forme, variant]) => `${quote(forme)}: '${variant}'`);
        return `    ${num}: { ${cells.join(', ')} },`;
    });

const file = `/**
 * Which SpriteCollab portrait variant each @pkmn forme is drawn with, per
 * dex number: \`PORTRAIT_FORMS[931].Blue\` is '0001', so a
 * Squawkabilly-Blue's portrait is portraits/0931/0001/. A forme that is not
 * listed (and every base species) is the base form, '0000'. A female forme
 * is the base form's female variant ('0000/0000/0002'), SpriteCollab's
 * form / shiny / gender path.
 *
 * GENERATED FILE — do not hand-edit. \`pnpm generate:portrait-forms\` reads
 * SpriteCollab's tracker.json at the commit the CDN was built from
 * (scripts/generate-portrait-forms.ts; docs/asset-pipeline.md).
 *
 * Source: ${trackerUrl}
 */
export const PORTRAIT_FORMS: Readonly<Record<number, Readonly<Record<string, string>>>> = {
${rows.join('\n')}
};
`;

writeFileSync(OUT, file);
const total = [...table.values()].reduce((sum, formes) => sum + formes.size, 0);
console.log(
    `Wrote ${total} formes over ${table.size} species (${unmatched} formes drawn as the base form) from SpriteCollab ${commit.slice(0, 8)}`,
);
