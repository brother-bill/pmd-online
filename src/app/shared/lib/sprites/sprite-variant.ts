import { arrivedFormVariant, megaEligibility, resolveMega } from '../pokemon-data';
import type { ArrivedFormName, MegaForme } from '../pokemon-data';
import type { PokemonVariant } from '../../types/sprite-manifest';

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
    /** Dex forme suffix — `MegaForme.forme`: 'Mega', 'Mega-X', 'Mega-Y'. */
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
     * species' base form when the manifest has it. Part of
     * `spriteVariantKey`, like the coat.
     */
    form?: string;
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
     * The forme its own held stone gives. No dungeon body uses it: only the
     * leader Mega Evolves (owner, 2026-12-04), and a party ally holding its
     * stone stays in its base forme. Town uses it for the leader's look: it
     * walks the town as that forme, visual only (owner, 2026-12-04).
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
 * A roster Pokémon's coat: its shiny flag, its mega forme under `rule`, and
 * the form it arrived as (`arrivedFormVariant`: none for a battle state,
 * whatever `rule` says, since PMD plays it as its species).
 */
export function spriteVariantFor(
    entry: SpriteVariantSource | null | undefined,
    rule: MegaRule = 'never',
): SpriteVariant {
    const form = entry ? arrivedFormVariant(entry.species, entry.arrivedAs) : null;
    return {
        ...spriteVariant(entry?.shiny === true, megaFormeFor(entry, rule)?.forme),
        ...(form ? { form } : {}),
    };
}

/** The presence fields a peer's coat is read from (`PeerPresence` fits). */
export interface PeerCoatSource {
    shiny?: number;
    /** The forme the peer fights in, dungeon only (`PeerPresence.mega`). */
    mega?: string;
    /** The forme the peer's held stone shows in town (`PeerPresence.tm`). */
    tm?: string;
}

/**
 * A peer's coat, from their presence record. `'dungeon'` reads `.mega`, the
 * forme they fight in. `'town'` reads `.tm`, the forme their leader's held
 * stone shows in town (`MegaRule` `'held-stone'`), and never `.mega`:
 * presence keeps the last forme a peer fought in after the run.
 */
export function peerSpriteVariant(peer: PeerCoatSource, where: 'dungeon' | 'town'): SpriteVariant {
    return spriteVariant(peer.shiny === 1, where === 'dungeon' ? peer.mega : peer.tm);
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

function spriteVariant(shiny: boolean, mega: string | undefined): SpriteVariant {
    return { ...(shiny ? { shiny: true } : {}), ...(mega ? { mega } : {}) };
}

/**
 * The coat as a key suffix: '' for the base coat, else `:shiny`,
 * `:mega:<forme>` or `:shiny:mega:<forme>`, then `:v:<id>` and
 * `:form:<form>` when set. It is the loader's cache-key
 * suffix (a shiny and a normal manager must never be shared — a manager's
 * variant is mutable and every sprite on it repaints) and the ghost
 * signature a changed coat rebuilds on.
 */
export function spriteVariantKey(variant: SpriteVariant | undefined): string {
    return `${variant?.shiny ? ':shiny' : ''}${variant?.mega ? `:mega:${variant.mega}` : ''}${variant?.variantId ? `:v:${variant.variantId}` : ''}${variant?.form ? `:form:${variant.form}` : ''}`;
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
 * player recognises. A mega asks for its own letter first and takes any
 * mega after that (a Charizard with only Mega X art still towers). Gendered
 * and other-form variants are never picked: a coat is not a form change.
 *
 * The one form that is picked is the one it ARRIVED as (`want.form`), by
 * SpriteCollab's form number, which is the manifest key ('0001',
 * '0001/0001' for its shiny): an Unown B, a Flabébé-Blue. A manifest without
 * that form draws the species' own base (the nearest art there is), shiny
 * or not; it never borrows another dex's sprite.
 */
export function pickSpriteVariant(
    variants: readonly PokemonVariant[],
    want: SpriteVariant | undefined,
): PokemonVariant | undefined {
    if (want?.variantId) {
        const exact = variants.find(variant => variant.id === want.variantId);
        if (exact) return exact;
    }
    if (!want?.shiny && !want?.mega && !want?.form) return undefined;
    const plain = variants
        .map(variant => ({ variant, traits: variantTraits(variant) }))
        .filter(({ traits }) => !traits.female && !traits.otherForm);
    const find = (mega: boolean, shiny: boolean, from = plain) =>
        from.find(({ traits }) => traits.mega === mega && traits.shiny === shiny)?.variant;

    if (want.mega) {
        const letter = want.mega.toLowerCase().replace(/^mega-?/, '');
        const lettered = plain.filter(({ traits }) => traits.mega && traits.megaLetter === letter);
        const megas = lettered.length > 0 ? lettered : plain.filter(({ traits }) => traits.mega);
        const mega = (want.shiny ? find(true, true, megas) : undefined) ?? find(true, false, megas);
        if (mega) return mega;
    }
    if (want.form) {
        const byId = (id: string) => variants.find(variant => variant.id === id);
        const form = (want.shiny ? byId(`${want.form}/0001`) : undefined) ?? byId(want.form);
        if (form) return form;
    }
    return want.shiny ? find(false, true) : undefined;
}
