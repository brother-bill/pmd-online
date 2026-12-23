import { getEmoteDef, shopEmotes } from '../../../../shared/config/emotes/emote-registry';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data';
import { PORTRAIT_OWN_FACES } from '../../../../shared/lib/pokemon-data/portrait-own-faces.generated';
import { portraitCoatOf } from '../../../../shared/lib/portraits/portrait-face';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariantSource } from '../../../../shared/lib/sprites/sprite-variant';

/**
 * Face emotes are bought per Pokémon (owner, 2026-12-21: "portraits need to
 * be individually bought for pokemon now [...] emotes can be reused across
 * variants of a pokemon though [...] but some variants might have special
 * portraits and those would need to be bought separately").
 *
 * WHOSE face is a face key (`faceKeyOf`): the dex number, `25`, plus the
 * form when that form's portraits are really different art, `19.0001` for an
 * Alolan Rattata (`PORTRAIT_OWN_FACES`). A shiny, a gender and a recolor are
 * their species' key, and the portrait itself is still picked by the coat
 * the Pokémon wears.
 *
 * Only faces SOLD at the Wares are per Pokémon. An earned face (a dojo belt,
 * the Ledger, the pond) is a reward and works for everyone, as before.
 *
 * On the save: flat strings in `profile.settings`, `emoteFaces.<page>`, each
 * `25=1ff,19.0001=3`: the face key and a hex mask of `FACE_BITS`. A page is
 * `DEX_PER_PAGE` dex numbers, so every form of every species with every
 * face fits a setting's 4,096 characters twice over (the keeper;
 * `emote-faces.spec.ts` holds it). No schema version: the settings map takes
 * new keys.
 *
 * Nothing on the wire changed: an emote still travels as its registry id,
 * and a peer draws the speaker's own portrait for it.
 */

/** The mask's bits, by place. Append only: a save holds these positions. */
export const FACE_BITS: readonly string[] = [
    'portrait.happy',
    'portrait.sad',
    'portrait.angry',
    'portrait.surprised',
    'portrait.crying',
    'portrait.determined',
    'portrait.dizzy',
    'portrait.inspired',
    'portrait.worried',
];

/** Dex numbers in one `emoteFaces.<page>` setting. */
export const DEX_PER_PAGE = 50;
const PAGE_PREFIX = 'emoteFaces.';
/** Set once a save from before 2026-12-21 has had its faces given to its roster (`settledFaces`). */
export const FACES_SETTLED_SETTING = 'emoteFacesSettled';

type Settings = Readonly<Record<string, string | number | boolean>>;
/** Face key to the mask of faces bought for it. */
export type BoughtFaces = ReadonlyMap<string, number>;

const SOLD_FACES: ReadonlySet<string> = new Set(
    shopEmotes().filter(def => def.kind === 'portrait').map(def => def.id),
);

/** Whether an emote is a face sold per Pokémon. */
export function isSoldFace(emoteId: string): boolean {
    return SOLD_FACES.has(emoteId);
}

/** Whose faces a Pokémon makes, or null for a species the dex does not know. */
export function faceKeyOf(pokemon: SpriteVariantSource | null | undefined): string | null {
    const num = pokemon?.species ? (getPMDSpecies(pokemon.species)?.num ?? 0) : 0;
    if (num <= 0) return null;
    const form = portraitCoatOf(spriteVariantFor(pokemon)).variantId?.split('/')[0];
    return form && PORTRAIT_OWN_FACES[num]?.split(' ').includes(form) ? `${num}.${form}` : String(num);
}

/** The setting a face key is written in. */
export function facePageOf(faceKey: string): string {
    return `${PAGE_PREFIX}${Math.floor(parseInt(faceKey, 10) / DEX_PER_PAGE)}`;
}

/** Every face bought, off the settings map. A malformed row is skipped, never thrown on. */
export function readFaces(settings: Settings | undefined): BoughtFaces {
    const faces = new Map<string, number>();
    for (const [key, value] of Object.entries(settings ?? {})) {
        if (!key.startsWith(PAGE_PREFIX) || typeof value !== 'string') continue;
        for (const row of value.split(',')) {
            const match = /^(\d{1,4}(?:\.\d{4})?)=([0-9a-f]{1,6})$/.exec(row);
            if (match) faces.set(match[1], (faces.get(match[1]) ?? 0) | parseInt(match[2], 16));
        }
    }
    return faces;
}

/** The settings this file writes, off the whole map. */
export function faceSettings(settings: Settings | undefined): Record<string, string | boolean> {
    const own = Object.entries(settings ?? {}).filter((entry): entry is [string, string | boolean] =>
        (entry[0].startsWith(PAGE_PREFIX) || entry[0] === FACES_SETTLED_SETTING) && typeof entry[1] !== 'number');
    return Object.fromEntries(own);
}

/** Whether `emoteId` was bought for this Pokémon. */
export function hasFace(faces: BoughtFaces, faceKey: string | null, emoteId: string): boolean {
    const bit = FACE_BITS.indexOf(emoteId);
    return bit >= 0 && faceKey !== null && ((faces.get(faceKey) ?? 0) & (1 << bit)) !== 0;
}

/** The faces bought for at least one Pokémon: what may sit on the wheel. */
export function facesForAnyone(faces: BoughtFaces): string[] {
    let all = 0;
    for (const mask of faces.values()) all |= mask;
    return FACE_BITS.filter((_, bit) => all & (1 << bit));
}

/** The settings to write so every one of `faceKeys` also has `emoteIds`; empty when nothing is new. */
export function withFaces(
    settings: Settings | undefined,
    faceKeys: readonly string[],
    emoteIds: readonly string[],
): Record<string, string> {
    const before = readFaces(settings);
    const after = new Map(before);
    const add = emoteIds.reduce((mask, id) => (FACE_BITS.includes(id) ? mask | (1 << FACE_BITS.indexOf(id)) : mask), 0);
    const pages = new Set<string>();
    for (const key of faceKeys) {
        const mask = after.get(key) ?? 0;
        if ((mask | add) === mask) continue;
        after.set(key, mask | add);
        pages.add(facePageOf(key));
    }
    const patch: Record<string, string> = {};
    for (const page of pages) {
        patch[page] = [...after]
            .filter(([key]) => facePageOf(key) === page)
            .sort(([a], [b]) => Number(a) - Number(b))
            .map(([key, mask]) => `${key}=${mask.toString(16)}`)
            .join(',');
    }
    return patch;
}

/**
 * The one-time move of a save from before faces were per Pokémon: every
 * face already bought (`purchased`) is given to every Pokémon on the roster,
 * so nobody loses one they paid for. Null when there is nothing to move, it
 * was moved already, or no roster has loaded (then it is asked again, rather
 * than marked done with nobody given anything).
 */
export function settledFaces(
    settings: Settings | undefined,
    purchased: readonly string[],
    roster: readonly SpriteVariantSource[],
): Record<string, string | boolean> | null {
    if (settings?.[FACES_SETTLED_SETTING] === true) return null;
    const bought = purchased.filter(id => isSoldFace(id) && !!getEmoteDef(id));
    const keys = [...new Set(roster.map(faceKeyOf).filter((key): key is string => key !== null))];
    if (bought.length === 0 || keys.length === 0) return null;
    return { ...withFaces(settings, keys, bought), [FACES_SETTLED_SETTING]: true };
}
