import { describe, expect, it } from 'vitest';
import en from '../../../../../public/i18n/en.json';
import es from '../../../../../public/i18n/es.json';
import ja from '../../../../../public/i18n/ja.json';
import { STARTER_HOME_THEMES } from '../../../shared/config/home/starter-home.config';
import { speciesVariantKey } from './story-script';

/**
 * The Partner's line-level tics (doc 60 §2.1, §7 R9): a story line's
 * `<key>_species_<slug>` sibling, which `StoryScript.partner` says in place
 * of the line for that species, or for any species on that starter's line.
 * Garnish, never structure (doc 13 §13): the plain line is always there, a
 * beat never garnishes every line, and a variant has all three packs.
 */

interface Tree {
    readonly [key: string]: Tree | string;
}

function flatten(node: Tree, path = '', out = new Map<string, string>()): Map<string, string> {
    for (const [key, child] of Object.entries(node)) {
        const at = path ? `${path}.${key}` : key;
        if (typeof child === 'string') out.set(at, child);
        else flatten(child, at, out);
    }
    return out;
}

const PACKS = { en: flatten(en as Tree), es: flatten(es as Tree), ja: flatten(ja as Tree) };
const VARIANT = /^(story\.act1\..+)_species_([a-z0-9-]+)$/;
const GARNISH = [...PACKS.en.keys()].flatMap(key => {
    const match = VARIANT.exec(key);
    return match ? [{ key, base: match[1], slug: match[2] }] : [];
});

describe('Partner garnish in the packs (doc 60 §7 R9)', () => {
    it('finds the first batch (the scan is not reading nothing)', () => {
        expect(GARNISH.length).toBeGreaterThan(0);
        expect(GARNISH.length).toBeLessThanOrEqual(48);
    });

    it('hangs every variant beside a plain line, keyed as speciesVariantKey builds it', () => {
        for (const { key, base, slug } of GARNISH) {
            expect(typeof PACKS.en.get(base), `${key}: its plain line`).toBe('string');
            expect(speciesVariantKey(base, slug)).toBe(key);
        }
    });

    it('garnishes only the starter lines §2.1 gives tics, by the starter the line is named for', () => {
        for (const { key, slug } of GARNISH) expect(STARTER_HOME_THEMES as readonly string[], key).toContain(slug);
    });

    it('never garnishes a beat for every line, nor a line on every beat', () => {
        const beats = new Set(GARNISH.map(row => row.base));
        for (const beat of beats) {
            expect(GARNISH.filter(row => row.base === beat).length, beat).toBeLessThan(STARTER_HOME_THEMES.length);
        }
        for (const theme of STARTER_HOME_THEMES) {
            const own = GARNISH.filter(row => row.slug === theme).length;
            if (beats.size > 1) expect(own, theme).toBeLessThan(beats.size);
        }
    });

    it('has every variant in Spanish and Japanese, each its own line', () => {
        for (const { key, base } of GARNISH) {
            for (const lang of ['es', 'ja'] as const) {
                const text = PACKS[lang].get(key);
                expect(typeof text, `${lang} ${key}`).toBe('string');
                expect(text, `${lang} ${key} differs from the plain line`).not.toBe(PACKS[lang].get(base));
            }
        }
    });
});
