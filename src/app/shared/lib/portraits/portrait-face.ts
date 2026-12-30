import { portraitShinyOf, withFemale } from '../pokemon-data';
import type { PortraitManifest, PortraitVariant } from './portrait-loader.service';
import type { SpriteVariant } from '../sprites/sprite-variant';
import { substituteVariantOf } from '../sprites/substitute-doll';

/**
 * Which coat a speaker's FACE wears: the same shiny / fixed-variant answer
 * their sprite was drawn with (`SpriteVariant`). Mega has no say over a
 * portrait: a face is the base forme's, as cutscenes and menus draw it
 * (`MegaRule` `'never'`).
 *
 * Owner report 2026-10-23: the blue (shiny) Psyduck in the square talked
 * with the yellow Psyduck's face. Every portrait lookup asked for the
 * species alone, so every coat — the shiny townsfolk, a shiny daily visitor,
 * a shiny Partner in a cutscene — spoke with the base coat's portrait.
 */
export type PortraitCoat = Pick<SpriteVariant, 'shiny' | 'variantId' | 'female'>;

/** One resolved face: the manifest variant it comes from and the emotion file. */
export interface PortraitFace {
    variantId: string;
    variant: PortraitVariant;
    trait: string;
}

/**
 * Emotions a script asks for that PMDCollab files under another name — the
 * nearest feeling the species actually has, in order.
 */
export const PORTRAIT_EMOTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
    cheerful: ['Joyous', 'Happy', 'Inspired'],
    happy: ['Happy', 'Joyous'],
    angry: ['Angry', 'Determined', 'Shouting'],
    sad: ['Sad', 'Crying', 'Worried'],
    surprised: ['Surprised', 'Shouting'],
    /*
     * A thought line's faces (`StoryLine.thought`, doc 14 §4a). PMDCollab
     * has no "thinking" or "doubtful" portrait: every starter's set
     * (checked on the CDN 2026-11-29) has Sigh and Worried, so a thought
     * looks inward (Sigh) and a doubt looks worried, each falling back to
     * the other, then to Normal as every missing emotion does.
     */
    thinking: ['Sigh', 'Worried'],
    doubtful: ['Worried', 'Sigh'],
    /* A shock (The Toll, A2-5d): stunned, else surprised. */
    shocked: ['Stunned', 'Surprised', 'Shouting'],
};

const BASE_VARIANT = '0000';

/**
 * The portrait coat a sprite drawn in `variant` speaks with: its shiny flag,
 * whether it is a female, and its fixed variant, the form it arrived as, or its look's altcolor
 * form (the portrait tree shares the sprite tree's form numbers). Never its mega forme: a face is the base
 * forme's (`MegaRule` `'never'`).
 */
export function portraitCoatOf(variant: SpriteVariant | undefined): PortraitCoat {
    const variantId = variant?.variantId ?? variant?.form ?? variant?.look;
    return { ...(variant?.shiny ? { shiny: true } : {}), ...(variantId ? { variantId } : {}), ...(variant?.female ? { female: true } : {}) };
}

/** A stable key for a coat — what "is this the same face?" compares. */
export function portraitCoatKey(coat: PortraitCoat | undefined): string {
    return `${coat?.shiny ? ':shiny' : ''}${coat?.variantId ? `:v:${coat.variantId}` : ''}${coat?.female ? ':female' : ''}`;
}

/**
 * The portrait manifest keys that show `coat`, best first. PMDCollab's
 * portrait and sprite trees share one layout — `<form>[/<shiny>[/<gender>]]`
 * — so the sprite's fixed variant id names the portrait too, and a shiny is
 * its form's `/0001`. A female asks for each one's female face first, and
 * last for the base form's. Empty for the base coat.
 */
export function portraitVariantCandidates(coat: PortraitCoat | undefined): string[] {
    const out: string[] = [];
    const add = (key: string) => {
        if (!out.includes(key)) out.push(key);
    };
    if (coat?.variantId) {
        if (coat.shiny) add(portraitShinyOf(coat.variantId));
        add(coat.variantId);
    }
    if (coat?.shiny) add(portraitShinyOf(BASE_VARIANT));
    if (coat?.female) add(BASE_VARIANT);
    return withFemale(out, coat?.female);
}

/** The manifest's own key for `want`, which may be written flat (`0000_0001`). */
function manifestKey(manifest: PortraitManifest, want: string): string | null {
    for (const key of [want, want.split('/').join('_'), want.split('_').join('/')]) {
        if (manifest.variants[key]) return key;
    }
    return null;
}

/**
 * The manifest keys to try for `coat`, best first. None for the Substitute
 * doll, which has one coat: 0000's shiny and its other forms are other
 * drawings' faces, never the doll's.
 */
function coatKeys(manifest: PortraitManifest, coat: PortraitCoat | undefined): string[] {
    return substituteVariantOf(manifest) ? [] : portraitVariantCandidates(coat);
}

/** The base coat's variant: the doll's for the Substitute, `0000`, else the default, else the first with any faces. */
function baseVariantKey(manifest: PortraitManifest): string | null {
    const doll = substituteVariantOf(manifest);
    if (doll) return doll;
    if (manifest.variants[BASE_VARIANT]) return BASE_VARIANT;
    const fallback = manifest.default_variant ? manifestKey(manifest, manifest.default_variant) : null;
    if (fallback) return fallback;
    return Object.keys(manifest.variants).find(key => (manifest.variants[key]?.traits?.length ?? 0) > 0) ?? null;
}

/**
 * The manifest variant that shows `coat`: the first of its candidates
 * (`portraitVariantCandidates`) with any faces, else the base coat's. For a
 * caller that picks the face itself (the emote bubble, which has its own
 * emotion fallback, `emotePortraitTrait`). Null when no variant has a face.
 */
export function pickCoatVariant(
    manifest: PortraitManifest,
    coat: PortraitCoat | undefined,
): { variantId: string; variant: PortraitVariant } | null {
    const withFaces = (key: string | null) => {
        const variant = key ? manifest.variants[key] : undefined;
        return key && variant && (variant.traits?.length ?? 0) > 0 ? { variantId: key, variant } : null;
    };
    for (const want of coatKeys(manifest, coat)) {
        const found = withFaces(manifestKey(manifest, want));
        if (found) return found;
    }
    return withFaces(baseVariantKey(manifest));
}

/** `requested` (or its nearest alias) among `traits`, case-insensitively. */
function findEmotion(traits: readonly string[], requested: string | undefined): string | undefined {
    if (!requested) return undefined;
    const find = (name: string) => traits.find(trait => trait.toLowerCase() === name.toLowerCase());
    const exact = find(requested);
    if (exact) return exact;
    for (const alias of PORTRAIT_EMOTION_ALIASES[requested.toLowerCase()] ?? []) {
        const hit = find(alias);
        if (hit) return hit;
    }
    return undefined;
}

/**
 * The face to show for `emotion` in `coat`.
 *
 * The coat outranks the emotion: a shiny speaker missing the asked-for
 * emotion shows their OWN `Normal` before anything of the base coat's, since
 * a calm blue Psyduck reads as the right Psyduck and a yellow one does not.
 * Only a coat with no faces at all (or none the manifest has) falls back to
 * the base coat, which then answers the emotion the same way. Null when the
 * manifest has no face anywhere.
 */
export function pickPortraitFace(
    manifest: PortraitManifest,
    coat: PortraitCoat | undefined,
    emotion: string | undefined,
): PortraitFace | null {
    const tryVariant = (key: string | null): PortraitFace | null => {
        const variant = key ? manifest.variants[key] : undefined;
        const traits = variant?.traits ?? [];
        if (!key || !variant || traits.length === 0) return null;
        const trait = findEmotion(traits, emotion) ?? findEmotion(traits, 'Normal');
        return trait ? { variantId: key, variant, trait } : null;
    };
    for (const want of coatKeys(manifest, coat)) {
        const face = tryVariant(manifestKey(manifest, want));
        if (face) return face;
    }
    const baseKey = baseVariantKey(manifest);
    const base = tryVariant(baseKey);
    if (base) return base;
    // A species with no Normal at all: any face beats none.
    const variant = baseKey ? manifest.variants[baseKey] : undefined;
    const first = variant?.traits?.[0];
    return baseKey && variant && first ? { variantId: baseKey, variant, trait: first } : null;
}
