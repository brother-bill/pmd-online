import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The party rail speaks the player's language — including the parts only a
 * screen reader hears.
 *
 * This file used to be half-keyed: the sparring HUD went through i18n while
 * the status banner, the peer rows and — the sharp end — every `aria-label`
 * around them stayed inline English. A Spanish or Japanese player running a
 * screen reader got a translated match and English names for the only
 * controls that describe their party (WCAG 3.1.2 Language of Parts, and the
 * names themselves 4.1.2).
 *
 * `validate:story-keys` already fails on a key missing from en.json, but a
 * gap in es/ja is only a warning there. For this rail it is an assertion:
 * an accessible name that exists in one language only is the bug.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';
const SOURCE = readFileSync(
    join(ROOT, 'src/app/features/dungeon/ui/hud/party-sidebar.component.ts'),
    'utf8',
);

interface Tree {
    [key: string]: Tree | string;
}
function pack(lang: string): Tree {
    return JSON.parse(readFileSync(join(ROOT, `public/i18n/${lang}.json`), 'utf8')) as Tree;
}
function resolve(tree: Tree, key: string): unknown {
    let node: unknown = tree;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Tree)[part];
    }
    return node;
}

describe('party sidebar i18n', () => {
    it('has no hard-coded accessible name: every aria-label is a translation lookup', () => {
        // A static attribute is English by construction.
        expect(SOURCE).not.toMatch(/\saria-label="/);
        const bound = [...SOURCE.matchAll(/\[attr\.aria-label\]="([^"]*)"/g)].map(m => m[1]);
        expect(bound.length).toBeGreaterThanOrEqual(5);
        for (const expression of bound) {
            // A team card's reading is a dungeon HUD key (doc 69 §6.1): HUD
            // keys are English-first like the rest of `dungeon.hud.*`.
            expect(expression).toMatch(/(?:t\(\s*\n?\s*(?:sparring\(\) \? )?'(?:story|dungeon\.hud)\.|^miniLabel\()/);
        }
    });

    describe('every key it uses exists in all three language packs', () => {
        const keys = [...new Set([...SOURCE.matchAll(/'(story\.[a-z0-9.-]+)'/g)].map(m => m[1]))];

        it('found the keys (the scanner is not reading an empty file)', () => {
            expect(keys.length).toBeGreaterThan(15);
        });

        for (const lang of ['en', 'es', 'ja']) {
            it(`${lang}.json`, () => {
                const tree = pack(lang);
                const missing = keys.filter(key => typeof resolve(tree, key) !== 'string');
                expect(missing).toEqual([]);
            });
        }
    });
});

/**
 * The Specs' two HUD lines and Frisk's (doc 06 §3.7–§3.8), held to the same bar as the
 * rail above.
 *
 * Each is the only signal a player gets for a state they cannot otherwise
 * perceive: two say the map is showing more than you have walked, the third
 * says why the zoom you just asked for did nothing. An English-only string in
 * either place is a player in another language being told nothing at all —
 * and `validate:story-keys` only WARNS on an es/ja gap, so it has to be an
 * assertion here.
 */
describe('the Specs HUD lines (doc 06 §3.7–§3.8)', () => {
    const KEYS = ['story.dungeon.specs.xray-active', 'story.dungeon.specs.frisk-active', 'story.dungeon.specs.zoom-locked'];

    it('the minimap reads its notice from i18n, not from an inline string', () => {
        const source = readFileSync(
            join(
                ROOT,
                'src/app/features/dungeon/ui/hud/dungeon-minimap.component.ts',
            ),
            'utf8',
        );
        expect(source).toContain("'story.dungeon.specs.xray-active'");
    });

    it('the dungeon camera refuses through a KEY, not a sentence', () => {
        const source = readFileSync(
            join(ROOT, 'src/app/features/dungeon/scenes/dungeon.scene.ts'),
            'utf8',
        );
        expect(source).toContain("showFloorBanner('story.dungeon.specs.zoom-locked')");
    });

    for (const lang of ['en', 'es', 'ja']) {
        it(`${lang}.json carries them all`, () => {
            const tree = pack(lang);
            const missing = KEYS.filter(key => typeof resolve(tree, key) !== 'string');
            expect(missing).toEqual([]);
        });
    }
});
