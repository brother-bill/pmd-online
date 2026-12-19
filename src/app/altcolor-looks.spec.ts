import { describe, expect, it } from 'vitest';

import SETS from '../testing/fixtures/sprite-sets.json';
import { altcolorLooksFrom } from '../testing/sprite-sets';
import type { SpriteSets } from '../testing/sprite-sets';
import { ALTCOLOR_LOOKS } from './shared/lib/pokemon-data/altcolor-looks.generated';
import { drawnVariantId } from './shared/lib/sprites/sprite-variant';

/**
 * The looks offered at Chansey (`ALTCOLOR_LOOKS`) are what the CDN carries:
 * the table is written from the same `sprite-sets.json` the Mega and
 * coverage specs read (`emit:sprite-sets` writes both;
 * `generate:altcolor-looks` re-writes the table from the committed fixture).
 * A fixture refreshed without the table fails here.
 */
const sets = SETS as SpriteSets;

describe('ALTCOLOR_LOOKS', () => {
    it('is the table the sprite-sets fixture derives (pnpm run generate:altcolor-looks)', () => {
        expect(ALTCOLOR_LOOKS).toEqual(altcolorLooksFrom(sets));
    });

    it('lists SpriteCollab base-form altcolors only, by their own form number', () => {
        // Bulbasaur: Altcolor 0001 and its shiny.
        expect(ALTCOLOR_LOOKS[1]).toEqual([{ form: '0001', plain: true, shiny: true }]);
        // Charizard's is 0004: 0001 is Mega X, 0003 Gigantamax, 0005 Alternate.
        expect(ALTCOLOR_LOOKS[6]).toEqual([{ form: '0004', plain: true, shiny: false }]);
        // Raichu's alt is drawn shiny only.
        expect(ALTCOLOR_LOOKS[26]).toEqual([{ form: '0004', plain: false, shiny: true }]);
        // Venusaur has an Alternate (a pose), not an altcolor; Meloetta has none.
        expect(ALTCOLOR_LOOKS[3]).toBeUndefined();
        expect(ALTCOLOR_LOOKS[648]).toBeUndefined();
    });

    it('names the core animations an alt has no sheet for', () => {
        // Dragonair's alt has no Idle (nor has its base coat): the driver walks in place.
        expect(ALTCOLOR_LOOKS[148]).toEqual([{ form: '0001', plain: true, shiny: false, lacks: ['Idle'] }]);
        const lacking = Object.entries(ALTCOLOR_LOOKS).filter(([, looks]) => looks.some(look => look.lacks));
        expect(lacking.map(([dex]) => Number(dex))).toEqual([148]);
    });

    it('every listed coat is a variant the manifest draws for that look', () => {
        for (const [dex, looks] of Object.entries(ALTCOLOR_LOOKS)) {
            const entry = sets.sprites[String(dex).padStart(4, '0')];
            const manifest = {
                default_variant: entry.default,
                variants: Object.fromEntries(
                    Object.entries(entry.variants).map(([id, name]) => [
                        id,
                        { animations: {}, metadata: { id, name, path: id } },
                    ]),
                ),
            };
            for (const look of looks) {
                if (look.plain) expect(drawnVariantId(manifest, { look: look.form })).toBe(look.form);
                if (look.shiny) {
                    expect(drawnVariantId(manifest, { shiny: true, look: look.form })).toBe(`${look.form}/0001`);
                }
            }
        }
    });
});
