import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TUTORIAL_LINES, TUTORIAL_TIPS } from './tutorial-lines';
import { TUTORIAL_JOURNAL_CHOICE_KEYS } from './tutorial.config';

interface KeyTree {
    readonly [key: string]: KeyTree | string;
}

// Angular bundles specs for the browser, but vitest executes them in Node.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const readPack = (lang: string): KeyTree => JSON.parse(readFileSync(
    join(nodeProcess?.cwd() ?? '', `public/i18n/${lang}.json`), 'utf8',
)) as KeyTree;

function leafValues(tree: KeyTree): string[] {
    return Object.values(tree).flatMap(value =>
        typeof value === 'string' ? [value] : leafValues(value));
}

/** The tree without the Partner's garnish: a `<key>_species_<slug>` row is its plain row's (doc 60 §7 R9). */
function withoutGarnish(tree: KeyTree): KeyTree {
    return Object.fromEntries(
        Object.entries(tree)
            .filter(([key]) => !/_species_[a-z0-9-]+$/.test(key))
            .map(([key, value]) => [key, typeof value === 'string' ? value : withoutGarnish(value)]),
    );
}

function resolve(pack: KeyTree, key: string): KeyTree | string | undefined {
    let value: KeyTree | string | undefined = pack;
    for (const part of key.split('.')) {
        value = typeof value === 'object' ? value[part] : undefined;
    }
    return value;
}

const keys = [...leafValues(TUTORIAL_LINES), ...leafValues(TUTORIAL_TIPS), ...Object.values(TUTORIAL_JOURNAL_CHOICE_KEYS)];

describe('tutorial rescue dialogue', () => {
    for (const lang of ['en', 'es', 'ja']) {
        it(`resolves every scene and tip key in ${lang}`, () => {
            const pack = readPack(lang);
            for (const key of keys) {
                const value = resolve(pack, key);
                expect(typeof value, key).toBe('string');
                expect(value, key).not.toBe('');
            }
            // Every tutorial row is exposed to the scenes or the coach.
            const tutorial = resolve(pack, 'story.act1.tutorial');
            expect(typeof tutorial).toBe('object');
            const values = leafValues(withoutGarnish(tutorial as KeyTree));
            expect(keys).toHaveLength(new Set(keys).size);
            expect(keys).toHaveLength(values.length);
        });
    }

    it('names the facing control only through its {{button}} glyph, in every pack', () => {
        for (const lang of ['en', 'es', 'ja']) {
            const pack = readPack(lang);
            for (const key of Object.values(TUTORIAL_TIPS.facing)) {
                const value = resolve(pack, key) as string;
                expect(value, `${lang} ${key}`).toContain('{{button}}');
                expect(value, `${lang} ${key}`).not.toMatch(/\bZ\b|Ⓨ/u);
            }
        }
    });

    it('keeps every English line to at most two sentences', () => {
        const pack = readPack('en');
        for (const key of keys) {
            const value = resolve(pack, key) as string;
            expect(value.match(/[.!?…]+/gu)?.length ?? 0, key).toBeLessThanOrEqual(2);
        }
    });
});


describe('tutorial rank dialogue inventory provenance', () => {
    it('lists the two real rank rows already consumed by the canonical payout scene', () => {
        const source = readFileSync(join(nodeProcess?.cwd() ?? '', 'src/app/features/home/scenes/plot.scene.ts'), 'utf8');
        // The canonical scene already pays/announces these exact rows; no new dialogue is invented.
        for (const [field, key] of Object.entries(TUTORIAL_LINES.rank)) {
            expect(source.includes(`script.t('${key}'`) || source.includes(`script.t(TUTORIAL_LINES.rank.${field},`),
                `real payout dialogue consumer for ${key}`).toBe(true);
            expect(leafValues(TUTORIAL_LINES)).toContain(key);
        }
    });
});
