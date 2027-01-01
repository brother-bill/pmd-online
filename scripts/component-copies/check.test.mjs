/**
 * The guard on what components repeat: what counts as declaring the visually
 * hidden class, what the scan reads, and how each count is held.
 * Run with `node --test` (chained in `pnpm run lint`).
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { formatBaseline, hold, lowered } from './check.mjs';
import { exactCopies, extraCopies, hiddenDeclarations, nearCopies, rawColors, scan } from './scan.mjs';

/** Scans an app made of these files, then removes it. */
function scanned(files) {
    const root = mkdtempSync(join(tmpdir(), 'component-copies-'));
    try {
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(dirname(join(root, path)), { recursive: true });
            writeFileSync(join(root, path), text);
        }
        return scan(root);
    } finally {
        rmSync(root, { recursive: true });
    }
}

const component = (styles, body = '') => `@Component({ selector: 'app-x', template: '', styles: ${styles} })\nexport class X { ${body} }\n`;
const CARD = '.card { display: flex; gap: 4px; margin: 0; padding: 2px; }';
const held = (files, exact = 0) => ({ exactCopies: exact, files });

test('the hidden class declared again is found, however the selector is written', () => {
    for (const css of [
        '.sr-only { width: 1px; }',
        ':host .visually-hidden { width: 1px; }',
        'p.lib-sr-only { width: 1px; }',
        '.live, .sr-only { width: 1px; }',
        '.panel { .sr-only { width: 1px; } }',
        '@media (pointer: coarse) { .cdk-visually-hidden { width: 1px; } }',
        '@mixin sr-only { width: 1px; }',
    ]) {
        assert.equal(hiddenDeclarations(css).length, 1, css);
    }
});

test('naming the hidden class without styling it is no declaration', () => {
    for (const css of [
        ':is(h1, h2):not(.sr-only, .cdk-visually-hidden) { position: sticky; }',
        '.sr-only + .row { margin: 0; }',
        '.sr-only-row { margin: 0; }',
        '/* .sr-only { width: 1px; } */ .row { margin: 0; }',
    ]) {
        assert.deepEqual(hiddenDeclarations(css), [], css);
    }
});

test('inline styles, a const of styles, a stylesheet file and a global sheet are all read', () => {
    const hidden = '.sr-only { width: 1px; }';
    const found = scanned({
        'src/app/a.component.ts': component(`[\`${hidden}\`]`),
        'src/app/b.component.ts': `const B_STYLES = \`${hidden}\`;\n${component('[B_STYLES]')}`,
        'src/app/c.component.ts': "@Component({ template: '', styleUrl: './c.scss' })\nexport class C {}\n",
        'src/app/c.scss': hidden,
        'src/styles.scss': hidden,
        'src/app/d.component.spec.ts': component(`[\`${hidden}\`]`),
    });
    assert.deepEqual(found.hidden.map(({ id }) => id).sort(), [
        'src/app/a.component.ts',
        'src/app/b.component.ts',
        'src/app/c.scss',
        'src/styles.scss',
    ]);
    assert.equal(found.components, 3);
    assert.equal(hold(found, held({})).failures.length, 4);
});

test('the second sheet of a component counts too', () => {
    const found = scanned({ 'src/app/a.component.ts': component('[`.a { color: #fff; }`, `.b { color: #000; }`]') });
    assert.equal(found.files.get('src/app/a.component.ts').rawColors, 2);
});

test('raw colors are counted out of comments', () => {
    assert.equal(rawColors('/* #fff */ .a { color: #fff; border-color: rgba(0, 0, 0, 0.5); } // #000'), 2);
});

test('a per-file count may not rise, and a fall asks for the baseline to be lowered', () => {
    const id = 'src/app/a.component.ts';
    const found = scanned({
        [id]: component('[`.a { color: #fff; }`]', 't(key: string) { return this.trans.instant(key); } iconFailed() {}'),
    });
    assert.deepEqual(Object.fromEntries(found.files), { [id]: { translator: 1, iconFailed: 1, rawColors: 1 } });
    assert.equal(hold(found, held({})).failures.length, 3);
    assert.deepEqual(hold(found, held({ [id]: { translator: 1, iconFailed: 1, rawColors: 1 } })).failures, []);

    const loose = held({ [id]: { translator: 1, iconFailed: 1, rawColors: 5 }, 'src/app/gone.ts': { rawColors: 2 } });
    assert.equal(hold(found, loose).failures.length, 2);
    assert.deepEqual(lowered(found, loose).files, { [id]: { translator: 1, iconFailed: 1, rawColors: 1 } });
    // --write never raises a count.
    assert.deepEqual(lowered(found, held({ [id]: { translator: 1 } })).files, { [id]: { translator: 1 } });
});

test('a t() of its own counts in every class that can inject the shared one', () => {
    const own = 't(key: string) { return this.trans.instant(key); }';
    const counted = {
        'src/app/a.component.ts': component('[]', own),
        'src/app/b.directive.ts': `@Directive({ selector: '[b]' })\nexport class B { ${own} }\n`,
        'src/app/c.service.ts': `@Injectable({ providedIn: 'root' })\nexport class C { ${own} }\n`,
        'src/app/d-store.ts': `@Injectable()\nexport class D { ${own} }\n`,
        // A base class has no decorator; its injected field tells.
        'src/app/e-base.ts': `export abstract class E { protected readonly trans = inject(TranslateService); ${own} }\n`,
    };
    const found = scanned({
        ...counted,
        // Handed its translator, so it cannot inject one.
        'src/app/script.ts': `export class Script { constructor(private readonly trans: TranslationService) {} ${own} }\n`,
        'src/app/shared.service.ts': '@Injectable()\nexport class S { private readonly t = injectText(); }\n',
    });
    assert.deepEqual([...found.files.keys()].sort(), Object.keys(counted));
    for (const entry of found.files.values()) assert.equal(entry.translator, 1);
    assert.equal(found.components, 1);
    assert.equal(hold(found, held({})).failures.length, 5);
});

test('exact copies: over the ceiling fails, under it is a reminder', () => {
    const found = scanned({
        'src/app/a.component.ts': component(`[\`${CARD}\`]`),
        // Another order, another name: the same rule.
        'src/app/b.component.ts': component('[`.tile { padding: 2px; margin: 0; gap: 4px; display: flex; }`]'),
        'src/app/c.component.ts': component('[`.short { margin: 0; }`]'),
    });
    assert.equal(extraCopies(exactCopies(found.rules)), 1);
    assert.equal(hold(found, held({}, 0)).failures.length, 1);
    assert.deepEqual(hold(found, held({}, 1)), { failures: [], reminders: [] });
    const under = hold(found, held({}, 3));
    assert.deepEqual(under.failures, []);
    assert.equal(under.reminders.length, 1);
});

test('a copy inside one file is no copy, and a near one is only near', () => {
    const near = '.card { display: flex; gap: 4px; margin: 0; padding: 3px; }';
    const found = scanned({
        'src/app/a.component.ts': component(`[\`${CARD} .other { display: flex; gap: 4px; margin: 0; padding: 2px; }\`]`),
        'src/app/b.component.ts': component(`[\`${near}\`]`),
    });
    assert.deepEqual(exactCopies(found.rules), []);
    assert.equal(extraCopies(nearCopies(found.rules)), 1);
});

test('the baseline is one line for each file', () => {
    const baseline = held({ 'src/app/a.ts': { rawColors: 2 }, 'src/app/b.ts': { translator: 1 } }, 7);
    assert.deepEqual(JSON.parse(formatBaseline(baseline)), baseline);
    assert.equal(formatBaseline(baseline).split('\n').filter(line => line.includes('src/app/')).length, 2);
});
