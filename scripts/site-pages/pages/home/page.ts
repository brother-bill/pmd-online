/**
 * `/wiki/home/furniture/` and `/wiki/home/camps/` (#5123): two pages under the
 * in-game wiki's Home section (`/wiki/home/`, `pages/wiki-sections/`).
 *
 * The furniture page:
 * - the furniture sets (`FURNITURE_SETS`), each named and described by the
 *   wiki's own `FURNITURE_SET_NAMES` / `FURNITURE_SET_EFFECTS` (which
 *   `wiki.content.spec.ts` holds equal to en.json), with its pieces linked
 *   to their rows in the catalog;
 * - the catalog: every `FURNITURE_REGISTRY` row, grouped by its family
 *   (`furniture-family.ts`, in `FURNITURE_FAMILIES` order), named by its
 *   en.json `nameKey`, with the icon `itemIconChain()` gives the bag.
 *
 * The camps page: every entry of `CAMPS` with its en.json name and blurb,
 * and whether it has water. The registry has no unlock field (every camp is
 * open; the first pick is free and a later move is the Wares' Change of
 * Ground), so the page says that once, and `page.spec.ts` fails if a camp
 * row ever grows a field this page does not know about.
 */
import { FURNITURE_SET_EFFECTS, FURNITURE_SET_NAMES } from '../../../../src/app/features/wiki/wiki.content.ts';
import { FURNITURE_SETS, type FurnitureSetDef, type FurnitureSetId } from '../../../../src/app/features/home/config/furniture-sets.config.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { FURNITURE_FAMILIES, furnitureFamily, type FurnitureFamily } from '../../../../src/app/shared/config/furniture-family.ts';
import { FURNITURE_REGISTRY, type FurnitureDef, type FurnitureLayer } from '../../../../src/app/shared/config/furniture-registry.ts';
import { CAMPS, type TerrainDef } from '../../../../src/app/shared/config/terrain-registry.ts';
import { itemIconChain } from '../../../../src/app/shared/lib/items/item-icon.ts';
import { articleNode, itemListNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage, SitePath } from '../../core/page.ts';
import { sectionPath, translate } from '../wiki-sections/page.ts';

/** The wiki section both pages sit under. */
export const PARENT_PATH: SitePath = sectionPath('home');
export const FURNITURE_PATH: SitePath = `${PARENT_PATH}furniture/`;
export const CAMPS_PATH: SitePath = `${PARENT_PATH}camps/`;

/** The CDN the game reads its art from (`environment.prod.ts`'s `assetBaseUrl`; `page.spec.ts` holds the two equal). */
export const ASSET_BASE = 'https://assets.tahatime.com';

/** An icon's box on the page, CSS px. The bag's cell is square, so every icon gets one. */
export const ICON_PX = 48;

/** A piece's display name: its en.json `nameKey`. */
export function pieceName(def: Pick<FurnitureDef, 'nameKey'>): string {
    return translate(def.nameKey, {});
}

/** The id of a piece's catalog row. */
export function pieceAnchor(id: string): string {
    return `piece-${id}`;
}

/** The id of a set's heading. */
export function setAnchor(id: FurnitureSetId): string {
    return `set-${id}`;
}

/** The id of a family's heading. */
export function familyAnchor(family: FurnitureFamily): string {
    return `family-${family}`;
}

/** The id of a camp's heading. */
export function campAnchor(id: string): string {
    return `camp-${id}`;
}

/**
 * The heading of each family that is not also a set. A family that shares a
 * set's id (`cottage`, `hearth` …) is that set's own pieces, so it takes the
 * set's name from `FURNITURE_SET_NAMES`.
 */
export const FAMILY_LABELS: Readonly<Partial<Record<FurnitureFamily, string>>> = {
    basics: 'Basics',
    yard: 'Yard',
    tents: 'Tents',
    crafted: 'Crafted pieces',
    guild: 'Guild and Treasure Town',
    flowers: 'Flowers',
    'floor-wall': 'Floors, carpets and walls',
    bath: 'Bathroom',
    beach: 'Beach',
    doll: 'Dolls',
    explorer: 'Explorer',
    extra: 'Odds and ends',
    festival: 'Festival',
    garden: 'Garden',
    kitchen: 'Kitchen appliances',
    pokeball: 'Poké Ball',
    statue: 'Statues',
    tech: 'Tech',
    toys: 'Toys',
    trophy: 'Trophies',
};

export function familyLabel(family: FurnitureFamily): string {
    const label = Object.hasOwn(FURNITURE_SET_NAMES, family)
        ? FURNITURE_SET_NAMES[family as FurnitureSetId]
        : FAMILY_LABELS[family];
    if (!label) throw new Error(`furniture family "${family}" has no label in FAMILY_LABELS`);
    return label;
}

/** Every registry row, grouped by family in `FURNITURE_FAMILIES` order, rows in registry order. Empty families are left out. */
export function catalogGroups(registry: Readonly<Record<string, FurnitureDef>> = FURNITURE_REGISTRY): { family: FurnitureFamily; pieces: FurnitureDef[] }[] {
    const byFamily = new Map<FurnitureFamily, FurnitureDef[]>(FURNITURE_FAMILIES.map(family => [family, []]));
    for (const def of Object.values(registry)) {
        const family = furnitureFamily(def.id);
        if (!family) throw new Error(`furniture row "${def.id}" has no family`);
        byFamily.get(family)!.push(def);
    }
    return [...byFamily].filter(([, pieces]) => pieces.length > 0).map(([family, pieces]) => ({ family, pieces }));
}

/** A piece's icon on the CDN, or undefined when it has none. */
export interface PieceIcon {
    url: string;
    alt: string;
    width: number;
    height: number;
}

/**
 * The bag's icon for a piece: the first link of `itemIconChain()` that is a
 * still. A strip's frame 0 needs a crop the static site cannot do without a
 * stylesheet of its own, so an animated piece shows its next link (its
 * `item/` sprite), as the bag does when the first link fails.
 */
export function pieceIcon(def: Pick<FurnitureDef, 'id' | 'nameKey'>): PieceIcon | undefined {
    const icon = itemIconChain(def.id).find(link => !link.strip);
    if (!icon) return undefined;
    return { url: `${ASSET_BASE}/${icon.path}`, alt: pieceName(def), width: ICON_PX, height: ICON_PX };
}

/** Where a piece goes in a room, by its layer. */
export const LAYER_TEXT: Readonly<Record<FurnitureLayer, string>> = {
    floor: 'Covers the floor',
    rug: 'A rug, under other pieces',
    object: 'Stands on the floor',
    wall: 'Hangs on a wall',
    surface: 'Stands on a table top',
};

/** Where a piece may be placed, in words. */
export function placementText(def: Pick<FurnitureDef, 'layer' | 'perch' | 'walkable' | 'outdoors' | 'yardOnly'>): string {
    const where = def.yardOnly ? 'yard only' : def.outdoors ? 'indoors or in the yard' : 'indoors';
    const layer = def.perch ? `${LAYER_TEXT[def.layer]} or a table top` : LAYER_TEXT[def.layer];
    return `${layer}; ${where}${def.walkable ? '; you can walk over it' : ''}.`;
}

/** Cells a piece covers, as "2 × 1". */
export function footprintText(def: Pick<FurnitureDef, 'footprint'>): string {
    return `${def.footprint.w} × ${def.footprint.h}`;
}

/** The sets a piece belongs to, in table order. */
export function setsOf(id: string): FurnitureSetDef[] {
    return FURNITURE_SETS.filter(set => set.members.includes(id));
}

function sentenceCase(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A set's finished effect as the wiki's table words it. */
export function setEffectText(id: FurnitureSetId): string {
    return `${sentenceCase(FURNITURE_SET_EFFECTS[id])}.`;
}

function memberLink(id: string): Html {
    const def = FURNITURE_REGISTRY[id];
    if (!def) throw new Error(`furniture set member "${id}" is not a furniture row`);
    return html`<a href="#${pieceAnchor(id)}">${pieceName(def)}</a>`;
}

function renderSet(set: FurnitureSetDef): Html {
    return html`<section aria-labelledby="${setAnchor(set.id)}">
<h3 id="${setAnchor(set.id)}">${FURNITURE_SET_NAMES[set.id]}</h3>
<p>A finished room: ${setEffectText(set.id)} To finish it, place any ${set.minPieces} of its ${set.members.length} pieces in one room.</p>
<ul>
${set.members.map(id => html`<li>${memberLink(id)}</li>
`)}</ul>
</section>
`;
}

function renderPiece(def: FurnitureDef): Html {
    const icon = pieceIcon(def);
    const sets = setsOf(def.id);
    return html`<tr id="${pieceAnchor(def.id)}">
<td>${icon && html`<img src="${icon.url}" alt="${icon.alt}" width="${icon.width}" height="${icon.height}" loading="lazy">`}</td>
<th scope="row">${pieceName(def)}</th>
<td>${footprintText(def)}</td>
<td>${placementText(def)}</td>
<td>${sets.length > 0 ? sets.map((set, i) => html`${i > 0 && ', '}<a href="#${setAnchor(set.id)}">${FURNITURE_SET_NAMES[set.id]}</a>`) : 'None'}</td>
</tr>
`;
}

function renderFamily(family: FurnitureFamily, pieces: readonly FurnitureDef[]): Html {
    const label = familyLabel(family);
    return html`<section aria-labelledby="${familyAnchor(family)}">
<h3 id="${familyAnchor(family)}">${label}</h3>
<table>
<caption>${label}: ${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'}</caption>
<thead><tr><th scope="col">Icon</th><th scope="col">Piece</th><th scope="col">Cells</th><th scope="col">Where it goes</th><th scope="col">Set</th></tr></thead>
<tbody>
${pieces.map(renderPiece)}</tbody>
</table>
</section>
`;
}

function furnitureBody(site: SiteContext): Html {
    const groups = catalogGroups();
    const count = groups.reduce((sum, group) => sum + group.pieces.length, 0);
    return html`<p class="site-lede">Furniture for your home in PMD Online: ${count} pieces, and ${FURNITURE_SETS.length} sets that give a room its mood when you finish them.</p>
<p>Buy furniture at Sudowoodo’s Wares or craft it, then place it with the home editor. Wallpaper and floors are chosen in the editor too. The ${site.link(PARENT_PATH, 'Home & decorating')} page covers the rest of your home.</p>
<section aria-labelledby="sets">
<h2 id="sets">Furniture sets</h2>
<p>Place enough pieces of one set in a room to finish it, and the room takes on its mood. Sets are only for looks. The editor’s Sets tab shows what is missing.</p>
${FURNITURE_SETS.map(renderSet)}</section>
<section aria-labelledby="catalog">
<h2 id="catalog">The catalog</h2>
<p>Every piece, grouped by the look it belongs to. Cells are how much floor a piece covers, width by depth, before you turn it.</p>
<nav aria-label="Furniture groups">
<ul>
${groups.map(({ family }) => html`<li><a href="#${familyAnchor(family)}">${familyLabel(family)}</a></li>
`)}</ul>
</nav>
${groups.map(({ family, pieces }) => renderFamily(family, pieces))}</section>
<p>See also: ${site.link(CAMPS_PATH, 'the base camps your home can stand on')}.</p>
`;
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
${CAMPS.map(renderCamp)}<p>See also: ${site.link(FURNITURE_PATH, 'the furniture catalog and sets')}.</p>
`;
}

export function pages(): SitePage[] {
    const furniture: SitePage = {
        path: FURNITURE_PATH,
        title: 'Furniture and furniture sets | PMD Online wiki',
        description:
            'Every piece of furniture in PMD Online, the Pokémon Mystery Dungeon fan game, grouped by look, and the sets that give a room its mood.',
        h1: 'Furniture',
        parent: PARENT_PATH,
        hub: { label: 'Furniture', order: 0 },
        ogType: 'article',
        body: furnitureBody,
        jsonLd: site => [
            articleNode(furniture, site.origin),
            itemListNode(
                'PMD Online furniture sets',
                FURNITURE_SETS.map(set => ({
                    name: FURNITURE_SET_NAMES[set.id],
                    url: `${site.url(FURNITURE_PATH)}#${setAnchor(set.id)}`,
                    description: setEffectText(set.id),
                })),
            ),
        ],
    };
    const camps: SitePage = {
        path: CAMPS_PATH,
        title: 'Base camps | PMD Online wiki',
        description:
            'The camps your PMD Online base can stand on: what each ground is like, which ones have water, and how to move your home to another.',
        h1: 'Base camps',
        parent: PARENT_PATH,
        hub: { label: 'Base camps', order: 1 },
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
    return [furniture, camps];
}
