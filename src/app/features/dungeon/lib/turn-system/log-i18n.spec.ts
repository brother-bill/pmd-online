import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { logLine, translateLine, type LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * The dungeon log speaks the player's language (doc 30 §1.7).
 *
 * This file used to be the one place in the game where a sentence was built
 * in English and shown to the player as-is: story, dialogue and the HUD were
 * all keyed, and the combat log — the thing a player reads MOST — was
 * template literals. A Spanish or Japanese player fought a translated
 * dungeon and read "Charmander fainted!".
 *
 * Two halves, and both have to hold:
 *  - the ENGINE emits keys, never prose (the grep below), and
 *  - every key it emits has a row in all three packs.
 *
 * `validate:story-keys` covers the second half for en.json and only WARNS on
 * an es/ja gap. Here it is an assertion, because a combat log that is half
 * English is exactly the bug this whole lane exists to kill.
 */

/**
 * Lines written in English only, by the owner's rule for the 2026-11-18
 * polish pass: es and ja are the translation pass's to fill, and fall back to
 * English through ngx-translate's default language until then. Named one by
 * one so the guard still bites on every other key; a key leaves this list
 * the day its es and ja rows land (dungeon moves 1/2's and 2/2's lines).
 */
const AWAITING_TRANSLATION: ReadonlySet<string> = new Set([
    ...['enduring', 'focusEnergy', 'aquaRing', 'wish', 'sureShot', 'luckyChant', 'followMe'].flatMap(
        type => [`dungeon.log.status.${type}.applied`, `dungeon.log.status.${type}.expired`],
    ),
    'dungeon.log.status.enduring.endured',
    'dungeon.log.status.aquaRing.healed',
    'dungeon.log.combat.hp-cost',
    'dungeon.log.combat.healing-wish-cost',
    'dungeon.log.combat.teleported',
    'dungeon.log.combat.power-trick',
    'dungeon.log.combat.belly-drum',
    'dungeon.log.combat.attack-maxed',
    'dungeon.log.combat.grudge',
    'dungeon.log.combat.nothing-to-cure',
    // Dungeon moves 2/2's lines, English only by the same rule.
    ...['paused', 'healBlock', 'gastroAcid', 'destinyBond'].flatMap(
        type => [`dungeon.log.status.${type}.applied`, `dungeon.log.status.${type}.expired`],
    ),
    'dungeon.log.status.paused.blocked',
    'dungeon.log.status.healBlock.blocked',
    'dungeon.log.status.destinyBond.shared',
    'dungeon.log.combat.called-move',
    'dungeon.log.combat.stats-reset',
    'dungeon.log.combat.blown-away',
    'dungeon.log.combat.stages-swapped',
    'dungeon.log.combat.psyched-up',
    'dungeon.log.combat.stages-inverted',
    'dungeon.log.combat.defogged',
    'dungeon.log.combat.pain-split',
    'dungeon.log.combat.spite',
    'dungeon.log.weather.fog-cleared',
    'dungeon.log.weather.condition.began',
    'dungeon.log.weather.condition.ended',
    'dungeon.log.weather.condition.magic-room-blocked',
    ...[
        'mudSport', 'waterSport', 'gravity', 'magicRoom', 'wonderRoom',
        'electricTerrain', 'grassyTerrain', 'mistyTerrain', 'psychicTerrain', 'ionDeluge',
    ].map(type => `dungeon.log.weather.condition.name.${type}`),
    'dungeon.log.move.tormented',
    'dungeon.log.move.disabled',
    'dungeon.log.move.heal-blocked',
]);

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';
const TURN_SYSTEM = join(ROOT, 'src/app/features/dungeon/lib/turn-system');

function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) sourceFiles(path, out);
        else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) out.push(path);
    }
    return out;
}

/**
 * The first argument of every `addMessage(…)` / `messages.push(…)` call in a
 * file, as written. Brace-matched rather than regexed: the calls span lines,
 * nest object literals, and quote apostrophes.
 *
 * The `?.` is part of the pattern, not an optional nicety: the engine's
 * status sink is `addMessage?:` and every call to it is `addMessage?.(…)`.
 * A scanner that only matched `addMessage(` walked straight past Perish
 * Song's countdown on the merge from main (2026-09-21) — the calls it can
 * least afford to miss are exactly the optional ones.
 */
function loggedArguments(source: string): { line: number; text: string }[] {
    const found: { line: number; text: string }[] = [];
    const callRe = /(?:addMessage|messages\.push)(?:\?\.)?\(/g;
    let match: RegExpExecArray | null;
    while ((match = callRe.exec(source))) {
        const start = match.index + match[0].length;
        let i = start;
        let depth = 1;
        while (i < source.length && depth > 0) {
            const ch = source[i];
            if (ch === '(' || ch === '{' || ch === '[') depth++;
            else if (ch === ')' || ch === '}' || ch === ']') depth--;
            else if (ch === "'" || ch === '"' || ch === '`') {
                const quote = ch;
                i++;
                while (i < source.length && source[i] !== quote) {
                    i += source[i] === '\\' ? 2 : 1;
                }
            }
            i++;
        }
        found.push({
            line: source.slice(0, match.index).split('\n').length,
            text: source.slice(start, i - 1).trim(),
        });
    }
    return found;
}

/** A key argument — `'dungeon.log.x'`, `'story.x'`, or an expression. */
function isKeyed(argument: string): boolean {
    // A template literal is prose by construction: a KEY built from a
    // variable would be `dungeon.log.…${…}`, which is still caught below.
    if (argument.startsWith('`')) return /^`(?:dungeon\.log|story)\./.test(argument);
    if (argument.startsWith("'") || argument.startsWith('"')) {
        return /^['"](?:dungeon\.log|story)\./.test(argument);
    }
    // Anything else is an expression (a variable, a helper call, a ternary of
    // keys) — its own call sites are checked by this same grep.
    return true;
}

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

describe('dungeon log i18n', () => {
    const files = sourceFiles(TURN_SYSTEM);

    it('found the turn-system sources (the scanner is not reading an empty tree)', () => {
        expect(files.length).toBeGreaterThan(20);
    });

    it('logs no inline English: every logged line is a key', () => {
        const offenders: string[] = [];
        let scanned = 0;
        for (const file of files) {
            const source = readFileSync(file, 'utf8');
            for (const { line, text } of loggedArguments(source)) {
                scanned++;
                if (!isKeyed(text)) {
                    offenders.push(`${file.slice(ROOT.length + 1)}:${line}: ${text}`);
                }
            }
        }
        // The scanner having gone blind would pass this test silently.
        expect(scanned).toBeGreaterThan(100);
        expect(offenders).toEqual([]);
    });

    describe('every logged key exists in all three language packs', () => {
        // App-wide, not just turn-system: the scene and the HUD log too, and a
        // key with no row renders as itself wherever it was raised.
        const appSources = sourceFiles(join(ROOT, 'src/app'));
        const keys = [
            ...new Set(
                appSources.flatMap(file => [
                    ...readFileSync(file, 'utf8').matchAll(
                        /['"](dungeon\.log\.[a-zA-Z0-9.-]+)['"]/g,
                    ),
                ].map(m => m[1])),
            ),
        ];

        it('found the keys (the scanner is not reading an empty file)', () => {
            expect(keys.length).toBeGreaterThan(200);
        });

        for (const lang of ['en', 'es', 'ja']) {
            it(lang, () => {
                const tree = pack(lang);
                const missing = keys.filter(
                    key =>
                        typeof resolve(tree, key) !== 'string' &&
                        !(lang !== 'en' && AWAITING_TRANSLATION.has(key)),
                );
                expect(missing).toEqual([]);
            });
        }

        it('awaits translation only for keys the engine still emits and English has', () => {
            const en = pack('en');
            const stale = [...AWAITING_TRANSLATION].filter(
                key => !keys.includes(key) || typeof resolve(en, key) !== 'string',
            );
            expect(stale).toEqual([]);
        });
    });

    it('re-renders history in the language chosen at RENDER time, not at log time', () => {
        // The whole point of storing { key, params }: the same stored line,
        // resolved by two different resolvers, is two different sentences.
        const stored: LogLine = logLine('dungeon.log.combat.fainted', { name: 'Charmander' });
        const en = (key: string, params?: Record<string, string | number>) =>
            key === 'dungeon.log.combat.fainted' ? `${params?.['name']} fainted!` : key;
        const es = (key: string, params?: Record<string, string | number>) =>
            key === 'dungeon.log.combat.fainted' ? `¡${params?.['name']} se debilitó!` : key;

        expect(translateLine(stored, en)).toBe('Charmander fainted!');
        expect(translateLine(stored, es)).toBe('¡Charmander se debilitó!');
    });

    it('translates a nested param with the sentence around it', () => {
        // "{{name}}'s {{stat}} rose!" — the stat LABEL is itself a key, so a
        // pre-translated param would freeze half the line (doc 30 §1.7).
        const stored = logLine('dungeon.log.stat.rose', {
            name: 'Bulbasaur',
            stat: logLine('dungeon.log.stat.name.atk'),
        });
        const table: Record<string, string> = {
            'dungeon.log.stat.rose': "{{name}}'s {{stat}} rose!",
            'dungeon.log.stat.name.atk': 'Ataque',
        };
        const translate = (key: string, params?: Record<string, string | number>) =>
            (table[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params?.[name] ?? ''));

        expect(translateLine(stored, translate)).toBe("Bulbasaur's Ataque rose!");
    });
});
