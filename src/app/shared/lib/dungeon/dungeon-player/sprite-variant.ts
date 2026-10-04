import { megaEligibility, resolveMega } from '../../pokemon-data';
import type { MegaForme } from '../../pokemon-data';
import type { PokemonVariant } from './pokemon-sprite-manager';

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
}

/**
 * When a roster Pokémon wears its mega forme. Mega is a BATTLE state
 * (2026-07-16): nothing outside a dungeon ever shows it, so the town walker,
 * the Zosma avatar, a town ghost and a cutscene all take `'never'`.
 */
export type MegaRule =
    /** Town, cutscenes, menus: the base forme, whatever it holds. */
    | 'never'
    /** A party ally: it enters a dungeon mega while holding its own stone. */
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

/** A roster Pokémon's coat: its shiny flag, plus its mega forme under `rule`. */
export function spriteVariantFor(
    entry: SpriteVariantSource | null | undefined,
    rule: MegaRule = 'never',
): SpriteVariant {
    return spriteVariant(entry?.shiny === true, megaFormeFor(entry, rule)?.forme);
}

/**
 * A peer's coat, from their presence record (`PeerPresence.shiny` /
 * `.mega`). `'town'` drops the mega — presence keeps the last forme a peer
 * fought in, and town never shows one (see `MegaRule`).
 */
export function peerSpriteVariant(
    peer: { shiny?: number; mega?: string },
    where: 'dungeon' | 'town',
): SpriteVariant {
    return spriteVariant(peer.shiny === 1, where === 'dungeon' ? peer.mega : undefined);
}

/**
 * A peer body's render identity: species plus coat. Every ghost layer keys
 * its body on this, so a peer who evolves, mega-evolves or makes a shiny
 * their leader is rebuilt rather than left in the old coat.
 */
export function peerSpriteIdentity(
    peer: { species: string; shiny?: number; mega?: string },
    where: 'dungeon' | 'town',
): string {
    return `${peer.species}${spriteVariantKey(peerSpriteVariant(peer, where))}`;
}

function spriteVariant(shiny: boolean, mega: string | undefined): SpriteVariant {
    return { ...(shiny ? { shiny: true } : {}), ...(mega ? { mega } : {}) };
}

/**
 * The coat as a key suffix: '' for the base coat, else `:shiny`,
 * `:mega:<forme>` or `:shiny:mega:<forme>`. It is the loader's cache-key
 * suffix (a shiny and a normal manager must never be shared — a manager's
 * variant is mutable and every sprite on it repaints) and the ghost
 * signature a changed coat rebuilds on.
 */
export function spriteVariantKey(variant: SpriteVariant | undefined): string {
    return `${variant?.shiny ? ':shiny' : ''}${variant?.mega ? `:mega:${variant.mega}` : ''}${variant?.variantId ? `:v:${variant.variantId}` : ''}`;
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
 */
export function pickSpriteVariant(
    variants: readonly PokemonVariant[],
    want: SpriteVariant | undefined,
): PokemonVariant | undefined {
    if (want?.variantId) {
        const exact = variants.find(variant => variant.id === want.variantId);
        if (exact) return exact;
    }
    if (!want?.shiny && !want?.mega) return undefined;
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
    return want.shiny ? find(false, true) : undefined;
}
