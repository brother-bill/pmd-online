import { arrivedFormVariant, fusedFormeSpecies, getPMDSpriteInfo, lookForm, portraitVariantsFor } from '../pokemon-data';
import type { ArrivedFormName, FusionNote } from '../pokemon-data';
import { loadPmdDex } from '../pokemon-data/pmd-generations';
import type { PortraitLoaderService } from './portrait-loader.service';
import { pickStaticPortrait } from './portrait-pick';
import { spotSeedOf } from '../sprites/spot-seed';
import { PRESENCE_GENDER } from '../sprites/sprite-variant';
import { browserSpotPortraitRaster, paintedSpotPortraitUrl, spotPortraitCoat } from './spot-portrait';
import type { SpotPortraitRaster } from './spot-portrait';

/** The slice of `PortraitLoaderService` a static species portrait needs. */
export type SpeciesPortraitSource = Pick<
    PortraitLoaderService,
    'getManifest' | 'preloadTraits' | 'buildImageUrl'
>;

/** What the portrait shows beyond the species: the coat, and the form it arrived as. */
export interface SpeciesPortraitOptions {
    shiny?: boolean;
    /**
     * The form it arrived as from another game (`arrivedAs` on a roster
     * entry or a traveller): its SpriteCollab form when there is one
     * (`arrivedFormVariant`), else the species' own portrait.
     */
    arrivedAs?: ArrivedFormName | null;
}

declare const PORTRAIT_SUBJECT: unique symbol;

/**
 * Whose face a static portrait shows: a species, the coat and the form it
 * arrived as. Built ONLY by `portraitOf` (a Pokémon somebody has: a roster
 * entry, a peer, a traveller, a vault or market row) or `speciesPortrait`
 * (a species nobody has: a wild encounter, a boss, an NPC, a dex page). The
 * brand makes that choice a required one.
 *
 * Owner report 2026-12-10: a shiny Groudon in the Set Out footer showed the
 * plain Groudon portrait with the ✨ badge on it, because the footer asked
 * for the species alone. An options bag that defaults to the base coat let
 * every call site forget the coat in silence; a subject cannot be had
 * without saying which it is. `portrait-subject.guard.spec.ts` holds each
 * `speciesPortrait` call site to its reason.
 */
export interface PortraitSubject {
    readonly species: string;
    readonly shiny: boolean;
    readonly arrivedAs: ArrivedFormName | null;
    /** The altcolor form its look draws (`lookForm`), null for its usual colors. */
    readonly look: string | null;
    /**
     * A Spinda's spot seed (doc 94 §8, `spotSeedOf`): its portrait is painted
     * with its own spots, as its sprite is. Null for every other species, and
     * for a Spinda nobody has (`speciesPortrait`), which wears the stock art.
     */
    readonly spotSeed: number | null;
    /** A female: shown with the female face where SpriteCollab draws one. */
    readonly female: boolean;
    readonly [PORTRAIT_SUBJECT]: true;
}

/**
 * A Pokémon as every source spells it: a roster entry or a register row
 * (`shiny: boolean`), a peer's presence (`shiny: 1`), a traveller.
 */
export interface PortraitPokemon {
    readonly species: string;
    readonly shiny?: boolean | number | null;
    readonly arrivedAs?: ArrivedFormName | null;
    /** The look a roster entry keeps (`PmdRosterEntry.look`, altcolor-look.ts). */
    readonly look?: number | null;
    /** The look a peer's presence carries (`PeerPresence.lk`, 0 = usual). */
    readonly lk?: number | null;
    /** A Spinda's spot seed (`PmdRosterEntry.spotSeed`, v17). */
    readonly spotSeed?: number | null;
    /** Its roster id, which an unseeded Spinda's spots derive from (`spotSeedOf`). */
    readonly id?: string;
    /** The spot seed a peer's presence carries (presence `sp`, doc 94 §7). */
    readonly sp?: number | null;
    /** Its gender (`PmdRosterEntry.gender`, a register or market row's). */
    readonly gender?: string | null;
    /** The gender a peer's presence carries (`PeerPresence.gd`). */
    readonly gd?: number | null;
    /** The partner it is fused with (`PmdRosterEntry.fusedWith`, doc 113): the face is their form's. */
    readonly fusedWith?: FusionNote | null;
}

/**
 * What a face shows beyond its species, coat and forme: the form it arrived
 * as, its look, its spots and a female's own drawing. For a view that carries those beside a species
 * it works out itself (a dungeon body in a forme, a peer's row): spread it
 * into `portraitOf`. A peer's presence row fits as it is (`lk`, `sp`, `gd`).
 */
export type PortraitLooks = Pick<PortraitPokemon, 'arrivedAs' | 'look' | 'lk' | 'spotSeed' | 'sp' | 'gender' | 'gd'>;

function isFemale({ gender, gd }: Pick<PortraitPokemon, 'gender' | 'gd'>): boolean {
    return gender === 'F' || gd === PRESENCE_GENDER.F;
}

/** A Pokémon's `PortraitLooks` (an unseeded Spinda's spots worked out from its id), or undefined when it has none. */
export function portraitLooksOf(pokemon: PortraitPokemon): PortraitLooks | undefined {
    const arrivedAs = pokemon.arrivedAs;
    const look = pokemon.look ?? pokemon.lk;
    const spotSeed = spotSeedOf({ species: pokemon.species, id: pokemon.id, spotSeed: pokemon.spotSeed ?? pokemon.sp });
    const female = isFemale(pokemon);
    if (!arrivedAs && !look && spotSeed === null && !female) return undefined;
    return {
        ...(arrivedAs ? { arrivedAs } : {}),
        ...(look ? { look } : {}),
        ...(spotSeed !== null ? { spotSeed } : {}),
        ...(female ? { gender: 'F' } : {}),
    };
}

/** A Pokémon's own portrait: its species (its form's, while it is fused), its coat, the form it arrived as, its look, its spots and its gender. */
export function portraitOf(pokemon: PortraitPokemon): PortraitSubject {
    const shiny = pokemon.shiny === true || pokemon.shiny === 1;
    const species = fusedFormeSpecies(pokemon) ?? pokemon.species;
    return {
        species,
        shiny,
        arrivedAs: pokemon.arrivedAs ?? null,
        look: lookForm({ species, shiny, look: pokemon.look ?? pokemon.lk }),
        spotSeed: spotSeedOf({ species, id: pokemon.id, spotSeed: pokemon.spotSeed ?? pokemon.sp }),
        female: isFemale(pokemon),
    } as PortraitSubject;
}

/**
 * A species' base portrait, for a face that belongs to no particular
 * Pokémon (a wild species list, a boss, an NPC, a dex page, a species
 * the player is choosing). Never for a Pokémon somebody has: that is
 * `portraitOf`, or its coat is lost.
 */
export function speciesPortrait(species: string): PortraitSubject {
    return { species, shiny: false, arrivedAs: null, look: null, spotSeed: null, female: false } as PortraitSubject;
}

/** A stable key for a subject: species, coat, the form it is drawn in, its look, its spots and a female's own drawing. */
export function portraitSubjectKey(subject: PortraitSubject): string {
    const form = arrivedFormVariant(subject.species, subject.arrivedAs);
    const look = !form && subject.look ? `:look:${subject.look}` : '';
    const spots = subject.spotSeed !== null ? `:spots:${subject.spotSeed}` : '';
    return `${subject.species}${subject.shiny ? ':shiny' : ''}${form ? `:form:${form}` : ''}${look}${subject.female ? ':female' : ''}${spots}`;
}

/**
 * What art a species has, as the player is told it (owner, 2026-10-20):
 *
 *  - `full`: a portrait and overworld sprites;
 *  - `portrait-only`: a portrait, but no sprites yet, so dungeons and town
 *    draw it as the Substitute (`getPMDSpriteInfo`, sprite-coverage.ts);
 *  - `none`: neither.
 *
 * Sprites with no portrait is no state at all: every sprited species has a
 * portrait set on the CDN, so the likelier cause is a manifest fetch that
 * failed, and that is no reason to tell the player the art is missing.
 */
export type SpeciesArtStatus = 'full' | 'portrait-only' | 'none';

/** One species' portrait URL (null: the caller's "?") and its art status. */
export interface SpeciesArt {
    url: string | null;
    status: SpeciesArtStatus | null;
}

/** The status from the two facts it is made of (see `SpeciesArtStatus`). */
export function speciesArtStatus(hasSprites: boolean, hasPortrait: boolean): SpeciesArtStatus | null {
    if (hasPortrait) return hasSprites ? 'full' : 'portrait-only';
    return hasSprites ? null : 'none';
}

/** The `speciesArt.*` line for a status. */
export function speciesArtKey(status: SpeciesArtStatus): string {
    switch (status) {
        case 'full':
            return 'speciesArt.full';
        case 'portrait-only':
            return 'speciesArt.portraitOnly';
        default:
            return 'speciesArt.none';
    }
}

/**
 * One static portrait for a subject, as an `<img>` URL: its forme's variant
 * (`portraitVariantsFor`: Squawkabilly-Blue is portraits/0931/0001/, an
 * Unown that arrived as Unown-B is portraits/0201/0001/, and a shiny
 * prefers 0001/0001), its `Normal` face (else its first), decoded
 * before the URL is handed back so the picture never pops in half-drawn.
 * A shiny gets the plain coat only when its species has no recolour on
 * the CDN; the ✨ badge the caller draws beside it then carries the coat.
 *
 * Found by DEX NUMBER, whatever the sprites: a species with no overworld
 * sprites still has its own portrait (931 was shown as SpriteCollab's
 * placeholder Bulbasaur, 2026-10-20). Best-effort: an unknown species, no
 * manifest, neither the forme's nor the base variant, or a failed fetch is
 * `null`, and the caller keeps its "?" placeholder. Never the Substitute's
 * own portrait (0000): the doll's face says nothing about who it is. The loader
 * caches and dedupes, so asking twice is cheap.
 *
 * A Spinda with a spot seed gets its own spots (doc 94 §8): the stock face,
 * painted from the seed onto a canvas (`spot-portrait.ts`, where the cache
 * and its revoke policy are written down) and handed back as an object URL,
 * painted once per subject key. Any failure there is the stock face.
 * `raster` is the canvas half, which a spec replaces.
 */
export async function loadSpeciesPortraitUrl(
    portraits: SpeciesPortraitSource,
    subject: PortraitSubject,
    raster: SpotPortraitRaster = browserSpotPortraitRaster,
): Promise<string | null> {
    return (await loadSpeciesArt(portraits, subject, raster)).url;
}

/** `loadSpeciesPortraitUrl` and the art status the same lookup answers. */
export async function loadSpeciesArt(
    portraits: SpeciesPortraitSource,
    subject: PortraitSubject,
    raster: SpotPortraitRaster = browserSpotPortraitRaster,
): Promise<SpeciesArt> {
    // The species lookups read the Pokémon dex, a chunk of its own (PMD-04).
    // This helper also runs in front of the front door (the title screen's
    // sign-in dialog shows the account's avatar), so it waits for the dex
    // instead of reading it early; a failed fetch is a "?" like any other.
    try {
        await loadPmdDex();
    } catch {
        return { url: null, status: null };
    }
    const url = await portraitUrl(portraits, subject, raster);
    return { url, status: speciesArtStatus(getPMDSpriteInfo(subject.species).hasSprite, url !== null) };
}

async function portraitUrl(
    portraits: SpeciesPortraitSource,
    subject: PortraitSubject,
    raster: SpotPortraitRaster,
): Promise<string | null> {
    const wanted = portraitVariantsFor(subject.species, {
        shiny: subject.shiny,
        arrivedAs: subject.arrivedAs,
        look: subject.look,
        female: subject.female,
    });
    if (!wanted) return null;
    try {
        const manifest = await portraits.getManifest(wanted.dexId);
        if (!manifest) return null;
        const pick = pickStaticPortrait(manifest, wanted.variants);
        if (!pick) return null;
        const { variant, trait } = pick;
        await portraits.preloadTraits(wanted.dexId, variant, [trait]);
        const stockUrl = portraits.buildImageUrl(wanted.dexId, variant, trait);
        if (subject.spotSeed === null) return stockUrl;
        const coat = spotPortraitCoat(variant.path, subject.look);
        const spotted = await paintedSpotPortraitUrl(portraits, portraitSubjectKey(subject), subject.spotSeed, {
            stockUrl,
            emotion: trait,
            coat,
        }, raster);
        return spotted ?? stockUrl;
    } catch {
        return null;
    }
}
