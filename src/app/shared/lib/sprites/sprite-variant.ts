import {
    ALTCOLOR_LOOK_MAX,
    arrivedFormVariant,
    currentFormeSpecies,
    entryFormeSpecies,
    femaleVariantOf,
    formeFormVariant,
    isPrimalForme,
    lookForm,
    megaEligibility,
    portraitShinyOf,
    primalSpeciesOf,
    resolveMega,
    townFormeSpecies,
} from '../pokemon-data';
import type { ArrivedFormName, FusionNote, MegaForme } from '../pokemon-data';
import type { PokemonManifest, PokemonVariant } from '../../types/sprite-manifest';
import { hasSpotPattern, isSpotSeed, spotSeedOf } from './spot-seed';
import { substituteVariantOf } from './substitute-doll';

/**
 * Which coat a sprite wears (owner report 2026-09-30: a shiny Brobot
 * transfer walked the town, the dungeon and every teammate's screen in the
 * normal coat, with the ✨ badge beside it in the guild list).
 *
 * THE one answer to "what does this Pokémon look like", for everything the
 * player owns: the leader, the party, a peer's ghost, a cast member in a
 * cutscene. `PokemonLoaderService.loadPokemon` takes it as-is, and
 * `HubWorldPlayer`, which builds its own manager, hands it to
 * `PokemonSpriteManager.initialize` — so a render path never decides a
 * coat itself.
 *
 * Absent fields mean "the base coat"; a variant the CDN does not have falls
 * back the same way (`pickSpriteVariant`), never to an error.
 */
export interface SpriteVariant {
    shiny?: boolean;
    /** Dex forme suffix — `MegaForme.forme`: 'Mega', 'Mega-X', 'Mega-Y'. A Primal is a `form` (`megaCoat`). */
    mega?: string;
    /**
     * An explicit manifest variant id ('0001' — the purple TM Kecleon,
     * square-stations.ts `npcVariant`), for an NPC whose coat is a fixed
     * manifest entry rather than a shiny/mega trait. It wins over the traits
     * when the manifest has it, and it is part of `spriteVariantKey`, so the
     * NPC gets a manager of its own — a manager's variant is shared by every
     * sprite drawn through it.
     */
    variantId?: string;
    /**
     * The SpriteCollab form it arrived as from another game ('0001': an
     * Unown B from Minecraft, `arrivedFormVariant`), drawn in place of the
     * species' base form when the manifest has it. A female forme's is a
     * whole variant path ('0000/0000/0002', `formeFormVariant`). Part of
     * `spriteVariantKey`, like the coat.
     */
    form?: string;
    /**
     * The recolor form its look draws ('0001', `lookForm`, altcolor-look.ts):
     * SpriteCollab's alternate or original colors, picked at Chansey. Drawn
     * where no mega or form is, as `<look>/0001` for a shiny; a Mega draws
     * its own recolor in that look when SpriteCollab has one
     * ('Original_Mega'), and a form wins over it. An animation the alt has no sheet for is drawn from the coat it
     * would wear without the look (`PokemonSpriteManager`, borrowed
     * animations). Part of `spriteVariantKey`.
     */
    look?: string;
    /**
     * A Spinda's spot seed (doc 94 §7, `spot-seed.ts`): the pattern painted
     * over its atlas, 1 to 0xFFFFFFFF. Absent = SpriteCollab's own spots.
     * It chooses no manifest variant (`pickSpriteVariant` ignores it): the
     * painter works on whatever coat was picked. Part of `spriteVariantKey`,
     * so each Spinda gets a loader manager and a ghost identity of its own.
     */
    spots?: number;
    /**
     * A female: drawn from the female drawing of its form or look
     * (SpriteCollab's gender segment, '0000/0000/0002') where the manifest
     * has one, else from the usual one. Absent for a male, for no gender and
     * for one nobody knows, which all draw the usual art. Part of
     * `spriteVariantKey`.
     */
    female?: boolean;
}

/**
 * When a roster Pokémon wears its mega forme. In a dungeon mega is a BATTLE
 * state (2026-07-16): the stone's stats and typing, and the leader's own
 * "Mega Evolve". In town it is purely VISUAL (owner, 2026-12-04, "Mega
 * Sprites in Town"): the leader holding its own stone walks the town, its
 * home, the café and the club as its mega forme, and teammates see that
 * through presence (`PeerPresence.tm`, `peerSpriteVariant(peer, 'town')`).
 * Cutscenes, menus, portraits and the evolution scene stay `'never'`.
 */
export type MegaRule =
    /** Cutscenes, menus, the evolution scene: the base forme, whatever it holds. */
    | 'never'
    /**
     * The forme its own held stone gives. No dungeon body uses it: holding
     * the stone is not being Mega. A dungeon body is Mega only after the
     * "Mega Evolve" action, which is the leader's, and it stays Mega as an
     * ally after a leader switch (owner, 2026-12-20; its coat is spread in
     * from its carry, never read off the stone). A partner that never led
     * stays in its base forme whatever it holds. Town uses it for the
     * leader's look: it walks the town as that forme, visual only (owner,
     * 2026-12-04).
     */
    | 'held-stone'
    /**
     * The leader after the in-battle "Mega Evolve" this run: the forme it
     * is eligible for — its stone, or Rayquaza knowing Dragon Ascent.
     */
    | 'evolved';

/** The roster fields a coat is read from (`PmdRosterEntry` fits). */
export interface SpriteVariantSource {
    species: string;
    shiny?: boolean;
    heldItem?: string | null;
    moves?: readonly string[];
    /** The form it arrived as from another game (`PmdRosterEntry.arrivedAs`). */
    arrivedAs?: ArrivedFormName | null;
    /**
     * The forme it is kept in (`PmdRosterEntry.forme`, 'Pirouette'), chosen
     * in the Team Register: drawn in that forme's art for as long as
     * `entryFormeSpecies` keeps it (the moveset still holds the move that
     * switches it). A dungeon body draws the forme it is IN instead
     * (`inBodyForme`).
     */
    forme?: string;
    /** The partner it is fused with (`PmdRosterEntry.fusedWith`, doc 113): drawn in their form, as `forme` is. */
    fusedWith?: FusionNote | null;
    /** Its look, look n (`PmdRosterEntry.look`, altcolor-look.ts); absent = usual colors. */
    look?: number | null;
    /** Its spot seed (`PmdRosterEntry.spotSeed`, v17); a Spinda without one derives it from `id`. */
    spotSeed?: number | null;
    /** Its roster id, which an unseeded Spinda's spots derive from (`spotSeedOf`). */
    id?: string;
    /** Its gender (`PmdRosterEntry.gender`): 'F' draws the female art where there is any. */
    gender?: string | null;
}

/** The mega forme `entry` fights and renders in under `rule`, if any. */
export function megaFormeFor(
    entry: SpriteVariantSource | null | undefined,
    rule: MegaRule,
): MegaForme | undefined {
    if (!entry || rule === 'never') return undefined;
    return rule === 'held-stone'
        ? resolveMega(entry.species, entry.heldItem)
        : megaEligibility(entry.species, entry.heldItem, entry.moves);
}

/**
 * How a body of `species` wears the forme `mega` ('Mega-X', 'Primal'), for
 * spreading over its coat. A Mega is matched by its variant's name. A Primal
 * (doc 109) is SpriteCollab's form of that number, never matched by the word:
 * Dialga has a sheet named "Primal" too, which is Explorers of Sky's boss.
 */
export function megaCoat(species: string | undefined, mega: string | null | undefined): Pick<SpriteVariant, 'mega' | 'form'> {
    if (!mega) return {};
    if (!isPrimalForme(mega)) return { mega };
    const primal = species === undefined ? undefined : primalSpeciesOf(species, mega);
    const form = primal ? formeFormVariant(primal) : null;
    return form ? { form } : {};
}

/**
 * The SpriteCollab form a species draws in: the form it arrived as
 * (`arrivedFormVariant`), else its own forme's (`formeFormVariant`: a
 * Deoxys-Attack is form 0001, a Wormadam-Sandy 0001, a Gimmighoul-Roaming
 * 0001, a Meowstic-F the female '0000/0000/0002'), else none, the base. A
 * wild Deoxys-Attack drew Normal Deoxys
 * before 2026-12-05: nothing asked for its form.
 */
export function speciesFormVariant(species: string, arrivedAs?: ArrivedFormName | null): string | null {
    // A name read off a save or a peer can be missing whatever the type says,
    // and the dex's own lookup throws on one: no name is no form.
    if (typeof species !== 'string' || species === '') return null;
    return arrivedFormVariant(species, arrivedAs) ?? formeFormVariant(species);
}

/**
 * A roster Pokémon's coat: its shiny flag, its mega forme under `rule`, and
 * its form (`speciesFormVariant`: the form it arrived as, else its own
 * forme's, and for a Pokémon kept in a forme, `entry.forme`, that forme's:
 * a Meloetta kept in Pirouette walks the town as Pirouette, owner playtest
 * 2026-12-10). A Mega is never a form here, whatever `rule` says, since PMD
 * plays it as its species. A female draws her own art (`SpriteVariant.female`).
 */
export function spriteVariantFor(
    entry: SpriteVariantSource | null | undefined,
    rule: MegaRule = 'never',
): SpriteVariant {
    const form = entry ? speciesFormVariant(keptFormeSpecies(entry), entry.arrivedAs) : null;
    const look = entry ? lookOf(keptFormeSpecies(entry), entry.shiny === true, entry.look) : null;
    const spots = entry ? spotSeedOf({ ...entry, species: keptFormeSpecies(entry) }) : null;
    return {
        ...(entry?.shiny === true ? { shiny: true } : {}),
        ...(form ? { form } : {}),
        ...megaCoat(entry?.species, megaFormeFor(entry, rule)?.forme),
        ...(look ? { look } : {}),
        ...(spots !== null ? { spots } : {}),
        ...(entry?.gender === 'F' ? { female: true } : {}),
    };
}

/**
 * The recolor form a look draws on `species` (`lookForm`), or null. A kept
 * forme's species ('Meloetta-Pirouette') has none, so the forme wins.
 */
function lookOf(species: string, shiny: boolean, look: number | null | undefined): string | null {
    return lookForm({ species, shiny, look });
}

/** The species a roster Pokémon is drawn as outside a dungeon: its fusion's, its held item's or its kept forme's, else its own. */
function keptFormeSpecies(entry: SpriteVariantSource): string {
    if (!entry.forme && !entry.heldItem && !entry.fusedWith) return entry.species;
    return entryFormeSpecies({ ...entry, moves: entry.moves ?? [] });
}

/**
 * A roster entry as a dungeon BODY draws it: in the forme the body is in
 * (`DungeonEntity.formeSpecies`, absent = its base forme), never the one it
 * is kept in in town, which only decides the forme a run starts in. A
 * Meloetta kept in Pirouette that sings Relic Song back to Aria draws as
 * Aria. Nor the one its roster entry's item gives it (doc 109), which the
 * body's own hand decides, nor its fusion's, which the body's forme already
 * is. Hand the result to `spriteVariantFor`.
 */
export function inBodyForme<T extends SpriteVariantSource>(
    entry: T,
    formeSpecies: string | undefined,
): Omit<T, 'forme' | 'heldItem' | 'fusedWith'> {
    const { forme: _kept, heldItem: _held, fusedWith: _partner, ...body } = entry;
    return formeSpecies ? { ...body, species: formeSpecies } : body;
}

/** The presence fields a peer's coat is read from (`PeerPresence` fits). */
export interface PeerCoatSource {
    shiny?: number;
    /** The forme the peer fights in, dungeon only (`PeerPresence.mega`). */
    mega?: string;
    /** The forme the peer's held stone shows in town (`PeerPresence.tm`). */
    tm?: string;
    /** The form the peer's held item or its fusion shows in town (`PeerPresence.tf`, docs 109 and 113). */
    tf?: string;
    /** The forme a move put the peer in, dungeon only (`PeerPresence.fm`). */
    fm?: string;
    /** The peer's species: its own form, and what `fm` and `tf` are read on (one that is not its forme is ignored). */
    species?: string;
    /**
     * The peer's look (`PeerPresence.lk`, alt n, 0 = usual colors), read on
     * `species` and the coat: drawn in town and in a dungeon alike, since it
     * is cosmetic. Without `species` it draws nothing.
     */
    lk?: number;
    /**
     * The peer's Spinda spot seed (doc 94 §7, presence `sp`), read only when
     * `species` is Spinda and the value is a seed (`isSpotSeed`): drawn in
     * town and in a dungeon alike, since it is cosmetic.
     */
    sp?: number;
    /** The peer's gender (`PeerPresence.gd`, `PRESENCE_GENDER`; 0 = none, or not known), drawn in town and in a dungeon alike. */
    gd?: number;
}

/** A gender as presence spells it (`PeerPresence.gd`): SpriteCollab's own gender numbers. 0 is none, or not known. */
export const PRESENCE_GENDER = { M: 1, F: 2 } as const;

/** `PeerPresence.gd` for a stored gender. */
export function presenceGenderOf(gender: string | null | undefined): number {
    return gender === 'M' || gender === 'F' ? PRESENCE_GENDER[gender] : 0;
}

/**
 * A peer's coat, from their presence record. `'dungeon'` reads `.mega`, the
 * forme they fight in, and `.fm`, the forme a move put them in (Relic Song's
 * Pirouette draws as its form, `speciesFormVariant`). `'town'` reads `.tm`,
 * the forme their leader's held stone shows in town (`MegaRule`
 * `'held-stone'`), and `.tf`, the Primal or Origin forme its item shows, and
 * never `.mega` or `.fm`: presence keeps the last forme
 * a peer fought in after the run, and a move's forme is a battle state.
 *
 * In none of those formes, a peer draws in its species' own form
 * (`speciesFormVariant`: a Marowak-Alola is form 0001), as `spriteVariantFor`
 * answers for a roster entry. The 3D views and the kitchen load a sprite by
 * dex number, which a form shares with its base species, so nothing after
 * this can tell them apart.
 */
export function peerSpriteVariant(peer: PeerCoatSource, where: 'dungeon' | 'town'): SpriteVariant {
    const mega = megaCoat(peer.species, where === 'dungeon' ? peer.mega : peer.tm);
    const species = peer.species ?? '';
    const form = speciesFormVariant(
        where === 'dungeon' ? currentFormeSpecies(species, peer.fm) : (townFormeSpecies(species, peer.tf) ?? species),
    );
    const look =
        peer.species !== undefined && typeof peer.lk === 'number' && peer.lk > 0 && peer.lk <= ALTCOLOR_LOOK_MAX
            ? lookOf(peer.species, peer.shiny === 1, peer.lk)
            : null;
    const spots = hasSpotPattern(peer.species) && isSpotSeed(peer.sp) ? peer.sp : null;
    return {
        ...(peer.shiny === 1 ? { shiny: true } : {}),
        ...(form ? { form } : {}),
        ...mega,
        ...(look ? { look } : {}),
        ...(spots !== null ? { spots } : {}),
        ...(peer.gd === PRESENCE_GENDER.F ? { female: true } : {}),
    };
}

/**
 * A peer body's render identity: species plus coat. Every ghost layer keys
 * its body on this, so a peer who evolves, mega-evolves or makes a shiny
 * their leader is rebuilt rather than left in the old coat.
 */
export function peerSpriteIdentity(
    peer: PeerCoatSource & { species: string },
    where: 'dungeon' | 'town',
): string {
    return `${peer.species}${spriteVariantKey(peerSpriteVariant(peer, where))}`;
}

/**
 * The coat as a key suffix: '' for the base coat, else `:shiny`,
 * `:mega:<forme>` or `:shiny:mega:<forme>`, then `:v:<id>`,
 * `:form:<form>`, `:look:<form>`, `:female` and `:spots:<seed>` when set. It is the loader's cache-key
 * suffix (a shiny and a normal manager must never be shared — a manager's
 * variant is mutable and every sprite on it repaints) and the ghost
 * signature a changed coat rebuilds on.
 */
export function spriteVariantKey(variant: SpriteVariant | undefined): string {
    return `${variant?.shiny ? ':shiny' : ''}${variant?.mega ? `:mega:${variant.mega}` : ''}${variant?.variantId ? `:v:${variant.variantId}` : ''}${variant?.form ? `:form:${variant.form}` : ''}${variant?.look ? `:look:${variant.look}` : ''}${variant?.female ? ':female' : ''}${variant?.spots ? `:spots:${variant.spots}` : ''}`;
}

/** What a manifest variant IS, read off its name (see `variantTraits`). */
export interface SpriteVariantTraits {
    shiny: boolean;
    mega: boolean;
    /** 'x' / 'y' for a lettered mega, '' otherwise. */
    megaLetter: string;
    female: boolean;
    /** Any other form: Alternate, Gigantamax, Libre, Shadow, Cutscene… */
    otherForm: boolean;
}

/** SpriteCollab's number for a species' own form. */
const BASE_FORM = '0000';

/** Name tokens that describe a coat or a mega; anything else is a form. */
const COAT_TOKENS = new Set(['shiny', 'mega', 'x', 'y', 'female', 'normal']);

/**
 * A manifest variant's traits, from its NAME: `0000` (the base), `Shiny`,
 * `Mega_X`, `Mega_X_Shiny`, `Shiny_Female`, `Libre_Shiny`…
 *
 * Never from the CDN's flags. They are snake_case (`is_shiny`), which is
 * why a read of `isShiny` found nothing and no coat ever switched — and
 * they are wrong often enough not to trust once spelled right: Rayquaza's
 * and Charizard's plain megas are flagged `is_shiny`, Mewtwo's `Mega_Y`
 * `is_female` (live manifests, 2026-09-30).
 */
export function variantTraits(variant: Pick<PokemonVariant, 'name'>): SpriteVariantTraits {
    const tokens = (variant.name ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const megaAt = tokens.indexOf('mega');
    const letter = megaAt === -1 ? '' : (tokens[megaAt + 1] ?? '');
    return {
        shiny: tokens.includes('shiny'),
        mega: megaAt !== -1,
        megaLetter: letter === 'x' || letter === 'y' ? letter : '',
        female: tokens.includes('female'),
        otherForm: tokens.some(token => !COAT_TOKENS.has(token) && !/^\d+$/.test(token)),
    };
}

/**
 * The manifest variant that shows `want`, or undefined for the base coat.
 *
 * Shiny + mega prefers the shiny mega, then the mega, then the shiny, then
 * the base — the forme is the part a fight reads, the coat the part a
 * player recognizes. A mega takes its own letter's art and no other: a
 * Charizard holding Charizardite Y drew Mega X, the wrong Pokémon, because
 * the CDN has no Mega Y art (Discord pass dec7; owner 2026-12-06,
 * "Charizardite Y draws Mega Y"). SpriteCollab has no Mega Charizard Y or
 * Mega Mewtwo X sprite yet, so those two draw the base forme until it does,
 * as every Mega without art does (Mega Gyarados, Mega Blastoise, Mega Scizor
 * #6994; `mega-sprite-sets.spec.ts` lists them all). Other-form variants
 * are never picked by name: a coat is not a form change.
 *
 * A female (`want.female`) takes the female drawing of whatever is picked by
 * number (the base, her form, her look; `femaleVariantOf`), and that same
 * variant when SpriteCollab draws no female of it. Her coat comes first: a
 * shiny with no shiny female sheet wears the usual shiny. No Mega has a
 * female drawing.
 *
 * The one form that is picked is the one it ARRIVED as (`want.form`), by
 * SpriteCollab's form number, which is the manifest key ('0001',
 * '0001/0001' for its shiny): an Unown B, a Flabébé-Blue. A female forme
 * (Meowstic-F) names its variant the same way, '0000/0000/0002', and its
 * shiny is '0000/0001/0002' (`portraitShinyOf`). A manifest without
 * that form draws the species' own base (the nearest art there is), shiny
 * or not; it never borrows another dex's sprite.
 *
 * A look (`want.look`, a recolor picked at Chansey) is its form number
 * too, picked by id in its own coat; with a Mega it is the Mega's recolor
 * in that look, by name (`megaInLook`); see `SpriteVariant.look`.
 */
export function pickSpriteVariant(
    variants: readonly PokemonVariant[],
    want: SpriteVariant | undefined,
): PokemonVariant | undefined {
    if (want?.variantId) {
        const exact = variants.find(variant => variant.id === want.variantId);
        if (exact) return exact;
    }
    if (!want?.shiny && !want?.mega && !want?.form && !want?.look && !want?.female) return undefined;
    const plain = variants
        .map(variant => ({ variant, traits: variantTraits(variant) }))
        .filter(({ traits }) => !traits.female && !traits.otherForm);
    const find = (mega: boolean, shiny: boolean, from = plain) =>
        from.find(({ traits }) => traits.mega === mega && traits.shiny === shiny)?.variant;
    const byId = (id: string | null) => variants.find(variant => variant.id === id);
    const femaleOf = (id: string) => (want.female ? byId(femaleVariantOf(id)) : undefined);
    const drawn = (id: string) => femaleOf(id) ?? byId(id);

    if (want.mega) {
        const letter = want.mega.toLowerCase().replace(/^mega-?/, '');
        // A Mega in its look's colors ('Original_Mega', 'Mega_Altcolor') when
        // SpriteCollab draws one; else the Mega as below.
        const lookMega = want.look ? megaInLook(variants, want.look, letter, want.shiny === true) : undefined;
        if (lookMega) return lookMega;
        // 'Mega-X' → 'x'; a plain 'Mega' → '', which only an unlettered mega has.
        const megas = plain.filter(({ traits }) => traits.mega && traits.megaLetter === letter);
        const mega = (want.shiny ? find(true, true, megas) : undefined) ?? find(true, false, megas);
        if (mega) return mega;
    }
    if (want.form) {
        const form = (want.shiny ? drawn(portraitShinyOf(want.form)) : undefined) ?? drawn(want.form);
        if (form) return form;
    }
    // The look on its own only where no mega or form was asked for: a form
    // wins over it, and a Mega took its look's art above when there is one.
    // It keeps its coat, so a shiny draws `<look>/0001` and never the plain
    // recolor; a coat the recolor lacks draws as if no look.
    if (want.look && !want.mega && !want.form) {
        const look = drawn(want.shiny ? `${want.look}/0001` : want.look);
        if (look) return look;
    }
    const shiny = want.shiny ? (femaleOf(portraitShinyOf(BASE_FORM)) ?? find(false, true)) : undefined;
    return shiny ?? femaleOf(BASE_FORM);
}

/**
 * The variant that draws a Mega (its `letter`: 'x', 'y', '' for a plain
 * Mega) in the colors of look `look` (its form id, '0001'), or undefined
 * when the manifest has none. Matched by NAME, since SpriteCollab numbers
 * the recolor of a Mega as a form of its own: the look's variant names the
 * recolor ('Original', 'Altcolor'), and the one wanted has those same form
 * words plus the Mega's ('Original_Mega', 'Mega_Altcolor',
 * 'Mega_Z_Altcolor'), in either order. A shiny takes only its shiny coat,
 * as a look always does; without one it draws the Mega as if no look.
 */
function megaInLook(
    variants: readonly PokemonVariant[],
    look: string,
    letter: string,
    shiny: boolean,
): PokemonVariant | undefined {
    // A recolor drawn shiny only (Raichu's) is named by its shiny variant.
    const recolor =
        variants.find(variant => variant.id === look) ?? variants.find(variant => variant.id === `${look}/0001`);
    const want = recolor ? formWordsOf(recolor) : [];
    if (want.length === 0) return undefined;
    return variants.find(variant => {
        const traits = variantTraits(variant);
        if (!traits.mega || traits.megaLetter !== letter || traits.shiny !== shiny || traits.female) return false;
        const words = formWordsOf(variant).filter(word => word !== 'mega' && word !== letter);
        return words.length === want.length && want.every(word => words.includes(word));
    });
}

/** A variant's form words: its name's, less the coat words ('Original_Shiny' → ['original']). */
function formWordsOf(variant: Pick<PokemonVariant, 'name'>): string[] {
    return (variant.name ?? '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(word => word !== '' && !/^\d+$/.test(word) && !['shiny', 'female', 'male', 'normal'].includes(word));
}

/** The manifest fields the variant rules below read. */
export type SpriteVariantManifest = Pick<PokemonManifest, 'default_variant' | 'variants'> & Partial<Pick<PokemonManifest, 'id'>>;

/** A manifest's variants as `pickSpriteVariant` reads them, `id` being the manifest KEY. */
export function manifestVariants(manifest: SpriteVariantManifest): PokemonVariant[] {
    return Object.entries(manifest.variants).map(([id, v]) => ({ ...v.metadata, id }));
}

/**
 * The variant a manifest draws when no coat or form is asked for: its
 * `default_variant`, or its FIRST variant when the default has no art.
 *
 * Four CDN manifests name a default they do not carry (2026-12-18, `pnpm
 * run emit:sprite-sets`): Pyroar 0668 (female art only), Falinks 0870,
 * Gimmighoul 0999 (Roaming only: SpriteCollab has no Chest Form sprite) and
 * Miraidon 1008. Oricorio 0741 was a fifth (Pom-Pom only, player report
 * 2026-12-08) until the 2026-12-09 re-ingest brought Baile, Pa'u and Sensu
 * (#6011). Drawing the missing id was a
 * `missing-variant` fallback to the Substitute doll for a species whose
 * other form was right there (player report 2026-12-03, Gimmighoul).
 *
 * The Substitute's manifest (0000) names a default it does carry, and that
 * one is a test drawing: its base is the doll (`substituteVariantOf`).
 * Undefined only for a manifest with no variants at all.
 */
export function baseVariantId(manifest: SpriteVariantManifest): string | undefined {
    const doll = substituteVariantOf(manifest);
    if (doll) return doll;
    return manifest.variants[manifest.default_variant]
        ? manifest.default_variant
        : Object.keys(manifest.variants)[0];
}

/**
 * THE variant a sprite is drawn with: the coat `want` asks for when the
 * manifest has it (`pickSpriteVariant`), else the manifest's base
 * (`baseVariantId`). Every reader of a sprite manifest picks through here —
 * the dungeon and town managers, the DOM still, the emote preview and the
 * 3D billboards — so they cannot disagree about what a species looks like.
 *
 * When the base is a stand-in form (the default has no art), a coat is
 * looked for on THAT form: a shiny Gimmighoul is `0001/0001`, Roaming_Shiny,
 * which `pickSpriteVariant` alone would skip as "another form" and draw the
 * plain coat.
 *
 * The Substitute doll has one coat. The shiny, the Mega, the form or the look
 * a sprite-less species would wear says nothing about it: 0000's own shiny is
 * the test drawing's, and its forms are other drawings (0004 is an egg). Only
 * a variant named outright (`variantId`, the sprite viewer) is drawn instead.
 */
export function drawnVariantId(
    manifest: SpriteVariantManifest,
    want?: SpriteVariant,
): string | undefined {
    const base = baseVariantId(manifest);
    if (substituteVariantOf(manifest)) {
        return want?.variantId && manifest.variants[want.variantId] ? want.variantId : base;
    }
    const standIn = base !== undefined && base !== manifest.default_variant && !want?.form;
    const asked = standIn ? { ...want, form: base.split('/')[0] } : want;
    return pickSpriteVariant(manifestVariants(manifest), asked)?.id ?? base;
}

/**
 * Whether `manifest` draws the Mega `want.mega` ('Mega', 'Mega-X', 'Mega-Y')
 * in art of its own: the variant `drawnVariantId` picks for it is a Mega
 * by its NAME (`variantTraits`), never by the CDN's flags. False when it
 * falls back to the base species, as Mega Charizard Y and Mega Scizor do
 * (`mega-sprite-sets.spec.ts`, the `no mega art` rows), which is what the
 * dungeon log's `mega-no-art` line says out loud (#7348).
 *
 * A shiny whose Mega has only plain art still counts as drawn: it wears the
 * plain Mega, so its look does change.
 */
export function drawsMegaArt(
    manifest: SpriteVariantManifest,
    want: { mega: string; shiny?: boolean },
): boolean {
    const id = drawnVariantId(manifest, { mega: want.mega, ...(want.shiny ? { shiny: true } : {}) });
    const drawn = id === undefined ? undefined : manifest.variants[id];
    return drawn !== undefined && variantTraits(drawn.metadata).mega;
}

/** Whether `manifest` draws the species' females apart, from sheets of their own. */
export function drawsFemaleArt(manifest: SpriteVariantManifest): boolean {
    return drawnVariantId(manifest, { female: true }) !== drawnVariantId(manifest);
}

/**
 * Whether a shiny drawn as `want` (its form, its look) gets a shiny sprite
 * from `manifest`: the variant `drawnVariantId` picks for it is a shiny by
 * its NAME (`variantTraits`), never by the CDN's flags. False when
 * SpriteCollab has only the plain sprite, so the shiny walks in its usual
 * colors under a shiny portrait (Koraidon, player report 2026-12-22;
 * `sprite-sets.spec.ts` lists them all). The art note says so in words.
 */
export function drawsShinyArt(manifest: SpriteVariantManifest, want: SpriteVariant = {}): boolean {
    const id = drawnVariantId(manifest, { ...want, shiny: true });
    const drawn = id === undefined ? undefined : manifest.variants[id];
    return drawn !== undefined && variantTraits(drawn.metadata).shiny;
}
