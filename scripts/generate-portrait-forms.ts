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
 * A form's number is SpriteCollab's, so it names the same form under
 * sprites/ as under portraits/: the table places a Pokémon's sprite
 * variant too (`arrivedFormVariant`, 2026-11-05: an Unown B from Minecraft
 * is sprites/0201/0001/ and portraits/0201/0001/). Cosmetic formes are in
 * it since then, for that reason.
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
import {
    allFormes,
    fetchTracker,
    trackerCommit,
    trackerUrl as trackerUrlAt,
    variantFor,
} from './lib/spritecollab-tracker.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, '../src/app/shared/lib/pokemon-data/portrait-forms.generated.ts');

// The tracker, its forms and the forme matching are shared with
// scan-sprite-variants.ts (lib/spritecollab-tracker.ts).
const commit = await trackerCommit();
const trackerUrl = trackerUrlAt(commit);
const tracker = await fetchTracker(commit);

/**
 * Forms the CDN holds that the tracker at its stamped commit does not name
 * yet, by dex number and @pkmn forme. Mega Zygarde (doc 114 §7): the CDN's
 * sprites/0718/0005 and portraits/0718/0005 are 'Mega'.
 */
const AHEAD_OF_THE_STAMP: Readonly<Record<number, Readonly<Record<string, string>>>> = { 718: { Mega: '0005' } };

const table = new Map<number, Map<string, string>>();
let unmatched = 0;
for (const species of allFormes()) {
    if (!tracker[String(species.num).padStart(4, '0')]) continue;
    const variant = AHEAD_OF_THE_STAMP[species.num]?.[species.forme] ?? variantFor(tracker, species);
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
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)
        ? key
        : key.includes("'")
        ? JSON.stringify(key)
        : `'${key}'`;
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
 * Squawkabilly-Blue's portrait is portraits/0931/0001/. The form number is
 * SpriteCollab's, so it is the sprite variant too (sprites/0931/0001/), and
 * cosmetic formes (Unown's letters, Flabébé's colours) are listed. A forme
 * that is not listed (and every base species) is the base form, '0000'. A female forme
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
    `Wrote ${total} formes over ${
        table.size
    } species (${unmatched} formes drawn as the base form) from SpriteCollab ${commit.slice(0, 8)}`,
);
