/**
 * What every sprite manifest on the CDN offers, as a spec can ask about it.
 *
 * The data is `fixtures/sprite-sets.json`, frozen off the CDN by
 * `pnpm run emit:sprite-sets` (`scripts/emit-sprite-sets.ts`). The question
 * asked of it is `src/app/sprite-sets.spec.ts`'s: does every species a
 * player can meet or own draw a complete sprite?
 *
 * Kept free of app imports beyond the animation-set config: the emitter
 * loads this file under plain node.
 */

import { SLEEP_POSE_ANIMATIONS } from '../app/shared/config/sprite-animation-sets';
import { missingDirections } from '../app/shared/lib/pokemon-sprite/drawn-direction';
import type { Direction8 } from '../app/shared/types/grid';
import { classifyForm, formWords, recolorKind } from './sprite-form-classes';
import type { LookKind } from './sprite-form-classes';

/**
 * The animations a sprite needs to be COMPLETE, each with the names that
 * satisfy it. These are what every body is asked to play whatever its
 * moveset (`DUNGEON_ACTOR_ANIMATIONS`'s floor, less the flourishes that
 * already fall back to Attack): stand, walk, attack, flinch and sleep. The
 * sleep pose takes any of `SLEEP_POSE_ANIMATIONS`, as the driver does.
 */
export const CORE_SPRITE_ANIMATIONS: Readonly<Record<string, readonly string[]>> = {
    Idle: ['Idle'],
    Walk: ['Walk'],
    Attack: ['Attack'],
    Hurt: ['Hurt'],
    Sleep: SLEEP_POSE_ANIMATIONS,
};

/** The core animations (by `CORE_SPRITE_ANIMATIONS` key) a manifest variant lacks. */
export function coreGaps(animationNames: Iterable<string>): string[] {
    const names = new Set(animationNames);
    return Object.entries(CORE_SPRITE_ANIMATIONS)
        .filter(([, accepts]) => !accepts.some(name => names.has(name)))
        .map(([core]) => core);
}

/** The manifest names of every animation a core one accepts. */
export const CORE_SHEETS: readonly string[] = [...new Set(Object.values(CORE_SPRITE_ANIMATIONS).flat())];

/**
 * The core animations (by manifest name: `Idle`, `Walk`, `Sleep`…) whose
 * sheet lacks a direction, each with the directions it lacks. `drawn` is
 * what each sheet's picture draws (`pictureDirections`), never the
 * manifest's `available_directions`: until 2026-12-24 this read that list,
 * and recorded 271 gaps no sheet has. A sheet drawn in one direction only
 * lacks nothing (every Sleep sheet is `down`-only); the driver draws a real
 * gap through `drawnDirection`.
 */
export function coreDirectionGaps(
    drawn: Readonly<Record<string, readonly Direction8[] | undefined>>,
): Record<string, string[]> {
    const gaps: Record<string, string[]> = {};
    for (const name of CORE_SHEETS) {
        const lacks = missingDirections(drawn[name]);
        if (lacks.length > 0) gaps[name] = lacks;
    }
    return gaps;
}

/** One manifest, summarized. */
export interface SpriteSetEntry {
    /** The manifest's `default_variant`, which it may not carry. */
    default: string;
    /** Manifest key → the variant's name ('0000', 'Shiny', 'Roaming'…). */
    variants: Record<string, string>;
    /** Manifest key → the core animations it lacks; absent when none does. */
    gaps?: Record<string, string[]>;
    /**
     * Manifest key → core animation → the directions its sheet lacks
     * (`coreDirectionGaps`, off the pictures); absent when no variant lacks one.
     */
    directionGaps?: Record<string, Record<string, string[]>>;
}

export interface SpriteSets {
    source: string;
    /** The `CORE_SPRITE_ANIMATIONS` keys the gaps were measured against. */
    animations: string[];
    /** How many core sheets' pictures the direction gaps were read off. */
    sheets: number;
    /** By padded dex id, '0001'..'1025'. */
    sprites: Record<string, SpriteSetEntry>;
    /** Dex ids with no manifest on the CDN. */
    missing: string[];
}

/**
 * One SpriteCollab recolor of a species' base form (a form of rule class
 * `look`, sprite-form-classes.ts), as the CDN carries it (`ALTCOLOR_LOOKS`,
 * `altcolor-looks.generated.ts`, is written from these).
 */
export interface AltcolorLookRow {
    /** SpriteCollab's form number: `sprites/<dex>/<form>/`, `portraits/<dex>/<form>/`. */
    form: string;
    /**
     * Which recolor it is (`RECOLOR_WORDS`): absent for SpriteCollab's
     * `Altcolor`, 'original' for Magearna's `Original`.
     */
    kind?: Exclude<LookKind, 'alt'>;
    /** The plain coat (`Altcolor`, `Original`) is on the CDN. */
    plain: boolean;
    /** Its shiny (`Altcolor_Shiny`, `<form>/0001`) is on the CDN. */
    shiny: boolean;
    /**
     * Core animations (`CORE_SPRITE_ANIMATIONS`) either coat lacks. Each one is
     * drawn from the base coat's sheet instead (`PokemonSpriteManager`'s
     * borrowed animations); absent when it has them all.
     */
    lacks?: string[];
}

/**
 * Every species' looks, by dex number: the forms of rule class `look`
 * (sprite-form-classes.ts: one recolor word, `Altcolor` or `Original`), read
 * off the same `sprite-sets.json` the mega and coverage specs read
 * (`emit:sprite-sets`).
 *
 * A form counts when EVERY variant under it is the same recolor of the base
 * form ('Altcolor', 'Altcolor_Shiny', 'Original', 'Original_Shiny'): a
 * recolor of another form ('Mega_Altcolor', 'Original_Mega',
 * 'Cutscene_Altcolor') is that form's, never the species' look. A form with
 * neither a plain nor a shiny coat (gendered sheets only) draws nothing a
 * look could ask for, so it is left out, as is a form SpriteCollab lists
 * with no sprite: only what the CDN carries is here. Forms in SpriteCollab's
 * number order, which is the order of the player's "alt 1, alt 2".
 */
export function altcolorLooksFrom(sets: SpriteSets): Record<number, AltcolorLookRow[]> {
    const looks: Record<number, AltcolorLookRow[]> = {};
    for (const [id, entry] of Object.entries(sets.sprites)) {
        const forms = new Map<string, string[]>();
        for (const [key, name] of Object.entries(entry.variants)) {
            const form = key.split('/')[0];
            forms.set(form, [...(forms.get(form) ?? []), name]);
        }
        const rows: AltcolorLookRow[] = [];
        for (const [form, names] of [...forms.entries()].sort(([a], [b]) => a.localeCompare(b))) {
            if (form === '0000') continue;
            const kinds = new Set(names.map(name => recolorKind(formWords(name))));
            const kind = [...kinds][0];
            if (kinds.size !== 1 || !kind) continue;
            if (!names.every(name => classifyForm(name, { dex: id }) === 'look')) continue;
            const plain = form in entry.variants;
            const shiny = `${form}/0001` in entry.variants;
            if (!plain && !shiny) continue;
            const lacks = [
                ...new Set([...(entry.gaps?.[form] ?? []), ...(entry.gaps?.[`${form}/0001`] ?? [])]),
            ].sort();
            rows.push({
                form,
                ...(kind === 'alt' ? {} : { kind }),
                plain,
                shiny,
                ...(lacks.length > 0 ? { lacks } : {}),
            });
        }
        if (rows.length > 0) looks[Number(id)] = rows;
    }
    return looks;
}
