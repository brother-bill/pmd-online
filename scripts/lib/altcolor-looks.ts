/**
 * Writes `altcolor-looks.generated.ts`, the game's table of SpriteCollab
 * altcolor forms (`ALTCOLOR_LOOKS`), from the sprite-sets fixture
 * (`src/testing/fixtures/sprite-sets.json`).
 *
 * The fixture is the one sync of what the CDN's sprite manifests carry
 * (`emit:sprite-sets`, which the Mega and coverage specs read too), so this
 * forks nothing: `emit:sprite-sets` calls it after writing the fixture, and
 * `generate:altcolor-looks` re-runs it from the committed fixture with no
 * network. `src/app/shared/lib/pokemon-data/altcolor-looks.spec.ts` fails when the two disagree.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { altcolorLooksFrom } from '../../src/testing/sprite-sets.ts';
import type { AltcolorLookRow, SpriteSets } from '../../src/testing/sprite-sets.ts';

const OUT = join(import.meta.dirname, '../../src/app/shared/lib/pokemon-data/altcolor-looks.generated.ts');

function row(look: AltcolorLookRow): string {
    const lacks = look.lacks ? `, lacks: [${look.lacks.map(name => `'${name}'`).join(', ')}]` : '';
    const kind = look.kind ? ` kind: '${look.kind}',` : '';
    return `{ form: '${look.form}',${kind} plain: ${look.plain}, shiny: ${look.shiny}${lacks} }`;
}

/** Write the table for `sets`; returns how many species and forms it lists. */
export function writeAltcolorLooks(sets: SpriteSets): { species: number; forms: number } {
    const looks = altcolorLooksFrom(sets);
    const rows = Object.entries(looks)
        .map(([dex, forms]) => [Number(dex), forms] as const)
        .sort(([a], [b]) => a - b)
        .map(([dex, forms]) => `    ${dex}: [${forms.map(row).join(', ')}],`);
    const file = `/**
 * SpriteCollab's recolors of each species' base form (rule class \`look\`,
 * src/testing/sprite-form-classes.ts: its \`Altcolor\` forms and Magearna's
 * \`Original\`), by dex number: the looks a player can pick for a Pokémon at
 * Chansey's desk (\`altcolor-look.ts\`). \`form\` is SpriteCollab's form
 * number, the same under sprites/ and portraits/; \`kind\` is which recolor
 * (absent: an \`Altcolor\`); \`plain\` and \`shiny\` say which coats the
 * CDN carries; \`lacks\` names the core animations it has no sheet for,
 * which are drawn from the base coat's sheet instead. The row type is
 * spelled out here rather than imported, so the table imports nothing
 * (\`AltcolorLook\` in altcolor-look.ts is the same shape).
 *
 * GENERATED FILE — do not hand-edit. Written from
 * src/testing/fixtures/sprite-sets.json by \`pnpm run generate:altcolor-looks\`
 * (and by \`pnpm run emit:sprite-sets\`, which refreshes that fixture off the
 * CDN). Source: ${sets.source}
 */
export const ALTCOLOR_LOOKS: Readonly<
    Record<
        number,
        readonly { form: string; kind?: 'original'; plain: boolean; shiny: boolean; lacks?: readonly string[] }[]
    >
> = {
${rows.join('\n')}
};
`;
    writeFileSync(OUT, file);
    return {
        species: rows.length,
        forms: Object.values(looks).reduce((sum, forms) => sum + forms.length, 0),
    };
}
