/**
 * `/wiki/home/camps/` (#5123): a page under the in-game wiki's Home section
 * (`/wiki/home/`, `pages/wiki-sections/`).
 *
 * Every entry of `CAMPS` with its en.json name and blurb,
 * and whether it has water. The registry has no unlock field (every camp is
 * open; the first pick is free and a later move is the Wares' Change of
 * Ground), so the page says that once, and `page.spec.ts` fails if a camp
 * row ever grows a field this page does not know about.
 */
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { CAMPS, type TerrainDef } from '../../../../src/app/shared/config/terrain-registry.ts';
import { articleNode, itemListNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage, SitePath } from '../../core/page.ts';
import { sectionPath, translate } from '../wiki-sections/page.ts';

/** The wiki section the page sits under. */
export const PARENT_PATH: SitePath = sectionPath('home');
export const CAMPS_PATH: SitePath = `${PARENT_PATH}camps/`;

/** The id of a camp's heading. */
export function campAnchor(id: string): string {
    return `camp-${id}`;
}

/** A camp's display name and blurb, from en.json. */
export function campName(camp: Pick<TerrainDef, 'nameKey'>): string {
    return translate(camp.nameKey, {});
}

export function campBlurb(camp: Pick<TerrainDef, 'blurbKey'>): string {
    return translate(camp.blurbKey, {});
}

/** The Wares row that moves a base, as en.json names it. */
export const CHANGE_OF_GROUND_KEY = 'story.home.terrain.ware.name';

/** The picker's line for a camp with no water. */
export const NO_WATER_KEY = 'story.home.terrain.pond-elsewhere';

/** What walking up to a camp's water says. */
export const WATER_KEY = 'story.home.plot.pond.1';

/** The fields of a `CAMPS` row this page reads or knows to leave out. A new one (an unlock rule, say) fails `page.spec.ts`. */
export const KNOWN_CAMP_FIELDS: readonly (keyof TerrainDef)[] = ['id', 'nameKey', 'blurbKey', 'water', 'descriptor'];

export function waterText(camp: Pick<TerrainDef, 'water'>): string {
    return translate(camp.water ? WATER_KEY : NO_WATER_KEY, {});
}

function renderCamp(camp: TerrainDef): Html {
    return html`<section aria-labelledby="${campAnchor(camp.id)}">
<h2 id="${campAnchor(camp.id)}">${campName(camp)}</h2>
<p>${campBlurb(camp)}</p>
<p><strong>Water:</strong> ${waterText(camp)}</p>
</section>
`;
}

const commas = (n: number) => n.toLocaleString('en-US');

function campsBody(site: SiteContext): Html {
    const watered = CAMPS.filter(camp => camp.water).map(campName);
    return html`<p class="site-lede">Your base in PMD Online stands on one of ${CAMPS.length} camps: your house, your yard and everything in it.</p>
<p>Every camp is open from the start; none has to be unlocked. Persian asks which one you want when you buy the cabin deed at the bank, and that first pick is free. After that, ${translate(CHANGE_OF_GROUND_KEY, {})} at Sudowoodo’s Wares moves the whole base to another camp for ${commas(BALANCE.terrainRepickPrice)} Poké, and your house, your yard and everything in it come with you.</p>
<p>${watered.length > 0 ? `Only ${new Intl.ListFormat('en', { type: 'conjunction' }).format(watered)} ${watered.length === 1 ? 'has' : 'have'} water.` : 'No camp has water.'} The ${site.link(PARENT_PATH, 'Home & decorating')} page covers the rest of your home.</p>
${CAMPS.map(renderCamp)}`;
}

export function pages(): SitePage[] {
    const camps: SitePage = {
        path: CAMPS_PATH,
        title: 'Base camps | PMD Online wiki',
        description:
            'The camps your PMD Online base can stand on: what each ground is like, which ones have water, and how to move your home to another.',
        h1: 'Base camps',
        parent: PARENT_PATH,
        hub: { label: 'Base camps', order: 0 },
        ogType: 'article',
        body: campsBody,
        jsonLd: site => [
            articleNode(camps, site.origin),
            itemListNode(
                'PMD Online base camps',
                CAMPS.map(camp => ({
                    name: campName(camp),
                    url: `${site.url(CAMPS_PATH)}#${campAnchor(camp.id)}`,
                    description: campBlurb(camp),
                })),
            ),
        ],
    };
    return [camps];
}
