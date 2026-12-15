/**
 * SpriteCollab's tracker.json, read the one way: the commit the CDN was
 * built from, the tracker at that commit, and which tracker form each @pkmn
 * forme is drawn with.
 *
 * Two scripts read it: `generate-portrait-forms.ts` (the game's
 * PORTRAIT_FORMS table) and `scan-sprite-variants.ts` (the report of forms
 * SpriteCollab has art for that a player cannot get). Both match formes
 * through `formFor` here, so the report and the game never disagree about
 * which form a forme is.
 *
 * The tracker's shape, per dex number ('0745'): the node itself is the base
 * form; `subgroups` holds the forms by SpriteCollab number ('0001' Midnight),
 * '0000' standing for the base form's own variants. Under a form,
 * `subgroups['0001']` is the shiny, and under that (or under '0000', the
 * plain coat) `subgroups['0002']` is the female. The path form / shiny /
 * gender is the CDN's too (sprites/0745/0001/, portraits/0025/0000/0000/0002/).
 */
import { Dex } from '@pkmn/dex';
import { assetBase } from '../assets/asset-base.ts';

/** One node of the tracker: a species, a form, a coat or a gender. */
export interface TrackerNode {
    name: string;
    canon?: boolean;
    /** 0 incomplete, 1 exists, 2 full (SpriteCollab's phases). */
    portrait_complete?: number;
    /** 0 incomplete, 1 exists, 2 full (SpriteCollab's phases). */
    sprite_complete?: number;
    /** The emotions drawn, by name. */
    portrait_files?: Record<string, boolean>;
    /** The animations drawn, by name. */
    sprite_files?: Record<string, boolean>;
    subgroups?: Record<string, TrackerNode>;
}

/** The whole tracker, by four-digit dex number. */
export type Tracker = Record<string, TrackerNode>;

/** SpriteCollab's variant path: form / shiny / gender. */
export const BASE_FORM = '0000';
export const PLAIN = '0000';
export const SHINY = '0001';
export const FEMALE = '0002';

/**
 * @pkmn formes whose SpriteCollab name is not the forme itself or a name it
 * prefixes. Every other forme matches by name (case and punctuation
 * ignored: 'Mega-X' is 'Mega_X'), then by prefix ('Original' is
 * 'Original_Cap', 'Ruby-Cream' is 'Ruby_Cream_Strawberry_Sweet').
 */
export const ALIASES: Readonly<Record<string, readonly string[]>> = {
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

export const normalize = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The SpriteCollab commit to read: `SPRITECOLLAB_COMMIT`, else the one the
 * CDN's `meta/versions.lock.json` names.
 */
export async function trackerCommit(): Promise<string> {
    const pinned = process.env['SPRITECOLLAB_COMMIT'];
    const commit = pinned || (await cdnCommit());
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Expected a full commit, got ${commit}`);
    return commit;
}

async function cdnCommit(): Promise<string> {
    const cdn = assetBase();
    const res = await fetch(`${cdn}/meta/versions.lock.json`);
    if (!res.ok) throw new Error(`${res.status}: ${cdn}/meta/versions.lock.json`);
    const stamp = (await res.json()) as { repos: { SpriteCollab: { commit: string } } };
    return stamp.repos.SpriteCollab.commit;
}

/** Where the tracker at `commit` is. */
export const trackerUrl = (commit: string) =>
    `https://raw.githubusercontent.com/PMDCollab/SpriteCollab/${commit}/tracker.json`;

/** The tracker at `commit`. */
export async function fetchTracker(commit: string): Promise<Tracker> {
    const url = trackerUrl(commit);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status}: ${url}`);
    return (await res.json()) as Tracker;
}

/** The form `baseSpecies`'s `forme` is drawn with, or null for the base form. */
export function formFor(node: TrackerNode, baseSpecies: string, forme: string): string | null {
    const forms = Object.entries(node.subgroups ?? {})
        .filter(([id, form]) => id !== BASE_FORM && form.name)
        .sort(([a], [b]) => a.localeCompare(b));
    const names = [forme, ...(ALIASES[forme] ?? [])].map(normalize);
    for (const name of names) {
        const exact = forms.find(([, form]) => normalize(form.name) === name);
        if (exact) return exact[0];
    }
    for (const name of names) {
        const prefixed = forms.find(([, form]) => normalize(form.name).startsWith(name));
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
export function hasFemale(node: TrackerNode): boolean {
    const base = node.subgroups?.[BASE_FORM];
    return Object.values(base?.subgroups ?? {}).some(shiny => !!shiny.subgroups?.[FEMALE]);
}

/** One forme to place: its dex number, base species, forme name, and whether it is the female forme. */
export interface Forme {
    num: number;
    baseSpecies: string;
    forme: string;
    female: boolean;
    /** True for a forme the dex lists only as cosmetic (Unown-B, Vivillon-Polar). */
    cosmetic: boolean;
}

/**
 * Every forme with a name: the dex's own (`Dex.species.all()`), and the
 * cosmetic ones it leaves out of that list (Unown's letters, Flabébé's
 * colors, Furfrou's trims: `cosmeticFormes`), which a Pokémon from
 * Minecraft can arrive as (`arrivedAs`, species-portrait.ts). A cosmetic
 * forme is named off its own name, since `Dex.species.get` does not resolve
 * 'Flabébé-Blue' (its accent breaks the id).
 */
export function allFormes(): Forme[] {
    const formes: Forme[] = [];
    for (const species of Dex.species.all()) {
        if (species.num <= 0) continue;
        if (species.forme) {
            // A female forme (Meowstic-F, Indeedee-F) is SpriteCollab's female
            // variant of the base form, not a form of its own. Unown-F is a letter.
            formes.push({
                num: species.num,
                baseSpecies: species.baseSpecies,
                forme: species.forme,
                female: species.forme === 'F' && species.gender === 'F',
                cosmetic: false,
            });
        }
        for (const cosmetic of species.cosmeticFormes ?? []) {
            const forme = cosmetic.slice(species.name.length + 1);
            if (cosmetic.startsWith(`${species.name}-`) && forme) {
                formes.push({
                    num: species.num,
                    baseSpecies: species.name,
                    forme,
                    female: false,
                    cosmetic: true,
                });
            }
        }
    }
    return formes;
}

/** The tracker variant a forme is drawn with ('0001', '0000/0000/0002'), or null for the base form. */
export function variantFor(tracker: Tracker, forme: Forme): string | null {
    const node = tracker[String(forme.num).padStart(4, '0')];
    if (!node) return null;
    if (forme.female) return hasFemale(node) ? `${BASE_FORM}/${PLAIN}/${FEMALE}` : null;
    return formFor(node, forme.baseSpecies, forme.forme);
}
