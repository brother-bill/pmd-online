/**
 * The few word helpers every part of the wiki's content writes with, so a
 * list or a percentage reads the same on every page. Import-free.
 */
import type { WikiLink } from '../wiki.models';

/** `a, b and c`: a list as a sentence says it. */
export function listAnd(items: readonly string[]): string {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** `a, b or c`. */
export function listOr(items: readonly string[]): string {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

/**
 * A fraction as a percentage, to a tenth: `12%`, `3.4%`. Under 1% it is to a
 * hundredth, `0.25%`, because a tenth would print that as 0.3%.
 */
export function percent(fraction: number): string {
    const perPercent = Math.abs(fraction) < 0.01 ? 100 : 10;
    return `${Math.round(fraction * 100 * perPercent) / perPercent}%`;
}

/** `1,234`. */
export const commas = (n: number): string => n.toLocaleString('en');

/** `1 move`, `2 moves`: for a noun that takes a plain s. */
export const countOf = (n: number, noun: string): string => `${commas(n)} ${noun}${n === 1 ? '' : 's'}`;

export const sentenceCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A `[min, max]` turn count as the wiki says it: "7 to 12", or "6" when fixed. */
export const turnSpan = ([min, max]: readonly [number, number]): string => (min === max ? String(min) : `${min} to ${max}`);

/** `1 in 256`. */
export const oneIn = (chance: number): string => `1 in ${commas(Math.round(1 / chance))}`;

/**
 * A chance as a player reads it: a percentage down to 1%, and below that
 * `1 in N`, so a rare find never shows as 0%. `Never` and `Always` at the ends.
 */
export function chanceText(chance: number): string {
    if (!(chance > 0)) return 'Never';
    if (chance >= 1) return 'Always';
    return chance >= 0.01 ? percent(chance) : oneIn(chance);
}

/** A link to another section of this page. */
export const wikiSection = (id: string, label: string): WikiLink => ({ label, href: `/wiki#${id}` });
