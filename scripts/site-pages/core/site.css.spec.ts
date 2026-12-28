/**
 * site.css against its sources and WCAG AA: every color is a `--site-*`
 * property equal to the game's own value (brand.config.json's game block,
 * ui-colours.config.ts), every pair the file declares on a "contrast:" line
 * meets AA (4.5:1 text, 3:1 the focus ring), and every color the rules use as
 * a foreground, background or ring is in a declared pair.
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { PMD_GOLD } from '../../../src/app/shared/config/ui-colours.config.ts';
import { STYLESHEET_SOURCE } from './build.ts';
import { THEME_COLOR } from './head.ts';
import { APP_ROOT } from './site.ts';

const css = readFileSync(STYLESHEET_SOURCE, 'utf8');
const brand = JSON.parse(readFileSync(join(APP_ROOT, 'src/brand.config.json'), 'utf8'));
const game = brand.game;

/** Each color property and where its value comes from. */
const SOURCES: Record<string, [source: string, value: string]> = {
    '--site-bg': ['brand.config.json game.backdrops[2]', game.backdrops[2]],
    '--site-panel': ['brand.config.json game.backdrops[1]', game.backdrops[1]],
    '--site-text': ['brand.config.json game.selected.text', game.selected.text],
    '--site-gold': ['ui-colours.config.ts PMD_GOLD', PMD_GOLD],
    '--site-rule': ['brand.config.json game.button.secondary.border', game.button.secondary.border],
    '--site-button-bg': ['brand.config.json game.button.primary.bg', game.button.primary.bg],
    '--site-button-hover': ['brand.config.json game.button.primary.bgHover', game.button.primary.bgHover],
    '--site-button-border': ['brand.config.json game.button.primary.border', game.button.primary.border],
    '--site-button-text': ['brand.config.json game.button.primary.text', game.button.primary.text],
};

const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const rootBlock = withoutComments.match(/:root\s*\{([^}]*)\}/)![1];
const COLOR = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/i;
const declared = new Map(
    [...rootBlock.matchAll(/(--site-[\w-]+)\s*:\s*([^;]+);/g)]
        .filter(match => COLOR.test(match[2]))
        .map(match => [match[1], match[2].trim()]),
);

type Rgba = [number, number, number, number];

function parseColor(value: string): Rgba {
    const v = value.trim().toLowerCase();
    let m = v.match(/^#([0-9a-f]{6})$/);
    if (m) return [0, 2, 4].map(i => parseInt(m![1].slice(i, i + 2), 16)).concat(1) as Rgba;
    m = v.match(/^#([0-9a-f]{3})$/);
    if (m) return [...m[1]].map(c => parseInt(c + c, 16)).concat(1) as Rgba;
    m = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    throw new Error(`cannot read color ${value}`);
}

const same = (a: string, b: string) => parseColor(a).join() === parseColor(b).join();

function luminance([r, g, b]: Rgba): number {
    const [lr, lg, lb] = [r, g, b].map(c => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/** A translucent color over an opaque one. */
function over(top: Rgba, bottom: Rgba): Rgba {
    const a = top[3];
    return [0, 1, 2].map(i => top[i] * a + bottom[i] * (1 - a)).concat(1) as Rgba;
}

function contrast(fg: string, bg: string): number {
    const page = parseColor(declared.get('--site-bg')!);
    const back = over(parseColor(bg), page);
    const front = over(parseColor(fg), back);
    const [hi, lo] = [luminance(front), luminance(back)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

const pairs = [...css.matchAll(/contrast:\s*(--site-[\w-]+)\s+on\s+(--site-[\w-]+)\s+\((text|ring)\)/g)].map(m => ({
    fg: m[1],
    bg: m[2],
    kind: m[3] as 'text' | 'ring',
}));

test('every color property is one of the sources, equal to it', () => {
    assert.deepEqual([...declared.keys()].sort(), Object.keys(SOURCES).sort(), 'a new --site-* color needs a row in SOURCES');
    for (const [name, [source, value]] of Object.entries(SOURCES)) {
        assert.ok(same(declared.get(name)!, value), `${name} is ${declared.get(name)}, but ${source} is ${value}`);
    }
    assert.ok(same(PMD_GOLD, game.ring.color), 'the gold is also the game focus ring');
    assert.ok(same(THEME_COLOR, declared.get('--site-bg')!), "head.ts's theme-color is the page background");
});

test('no rule spells a color: every one is a --site-* property', () => {
    const outsideRoot = withoutComments.replace(/:root\s*\{[^}]*\}/, '');
    const literal = outsideRoot.match(new RegExp(COLOR.source, 'gi'));
    assert.equal(literal, null, `color literals outside :root: ${literal?.join(', ')}`);
});

test('every declared pair meets WCAG AA', () => {
    assert.ok(pairs.length >= 5, 'site.css declares its contrast pairs');
    for (const { fg, bg, kind } of pairs) {
        assert.ok(declared.has(fg) && declared.has(bg), `${fg} on ${bg}: both must be declared colors`);
        const ratio = contrast(declared.get(fg)!, declared.get(bg)!);
        const min = kind === 'text' ? 4.5 : 3;
        assert.ok(ratio >= min, `${fg} on ${bg} (${kind}) is ${ratio.toFixed(2)}:1, under ${min}:1`);
    }
});

test('every foreground, background and ring the rules use is in a declared pair', () => {
    const uses = [...withoutComments.matchAll(/(?:^|[;{\s])(color|background(?:-color)?|outline(?:-color)?)\s*:\s*([^;]*var\((--site-[\w-]+)\)[^;]*);/g)];
    assert.ok(uses.length > 5);
    for (const [, property, , name] of uses) {
        const fits =
            property === 'color'
                ? pairs.some(p => p.fg === name && p.kind === 'text')
                : property.startsWith('outline')
                  ? pairs.some(p => p.fg === name && p.kind === 'ring')
                  : pairs.some(p => p.bg === name);
        assert.ok(fits, `${property}: var(${name}) is in no declared contrast pair`);
    }
});

test('every link draws the gold focus ring on :focus', () => {
    const rule = withoutComments.match(/(?:^|\})\s*a:focus\s*\{([^}]*)\}/)?.[1] ?? '';
    assert.match(rule, /outline:\s*\d+px solid var\(--site-gold\)/);
    assert.ok(!/outline:\s*(none|0)\b/.test(withoutComments), 'nothing removes the ring');
    assert.ok(!/:focus-visible/.test(withoutComments), ':focus, as the game draws it, so a pad focus paints it too');
});

test('the Discuss button looks like a link, is 24px to press, and draws the ring every button has', () => {
    assert.match(withoutComments, /\n\s*a,\s*button\[formaction\]\s*\{[^}]*color:\s*var\(--site-gold\);[^}]*text-decoration:\s*underline;/);
    const own = withoutComments.match(/\}\s*button\[formaction\]\s*\{([^}]*)\}/)?.[1] ?? '';
    for (const line of ['min-width: 24px', 'min-height: 24px', 'padding: 0', 'border: 0', 'background: none', 'font: inherit']) assert.ok(own.includes(`${line};`), line);
    assert.ok(!/button\[formaction\]:focus/.test(withoutComments), 'the ring is button:focus, not one of its own');
});

test('one readable system face everywhere, and no page downloads a font', () => {
    assert.match(rootBlock, /--site-font:\s*system-ui,/);
    assert.match(withoutComments, /body\s*\{[^}]*font:\s*[\d.]+rem\/[\d.]+ var\(--site-font\)/);
    assert.ok(!/@font-face|url\(/.test(withoutComments), 'no font file is loaded');
    assert.ok(!/Pokemon-MD|Pixel Operator/.test(withoutComments), 'the game faces are not used');
    assert.ok(!/font-family\s*:/.test(withoutComments), 'nothing sets a second face');
});

test('headings stand out by size and weight', () => {
    const heading = withoutComments.match(/h1,\s*h2,\s*h3\s*\{([^}]*)\}/)?.[1] ?? '';
    assert.match(heading, /font-weight:\s*700;/);
    assert.match(heading, /line-height:\s*[\d.]+;/, 'a stated line box, never normal');
    const size = (css: string, tag: string) => Number(css.match(new RegExp(`(?:^|\\})\\s*${tag}\\s*\\{[^}]*font-size:\\s*([\\d.]+)rem`))?.[1]);
    const [wide, narrow] = withoutComments.split(/@media \(max-width: 36rem\) \{/);
    const body = Number(withoutComments.match(/font:\s*([\d.]+)rem/)?.[1]);
    const [h1, h2, h3] = ['h1', 'h2', 'h3'].map(tag => size(wide, tag));
    assert.ok(h1 > h2 && h2 > h3 && h3 > body, `h1 ${h1} > h2 ${h2} > h3 ${h3} > body ${body}`);
    const [phoneH1, phoneH2] = ['h1', 'h2'].map(tag => size('}' + narrow, tag));
    assert.ok(phoneH1 > phoneH2 && phoneH2 > h3, `on a phone h1 ${phoneH1} > h2 ${phoneH2} > h3 ${h3}`);
});

test('a table scrolls inside its box, its first column pinned, and a wide screen has no box', () => {
    assert.match(withoutComments, /\n\.site-table\s*\{[^}]*overflow-x:\s*auto;/);
    assert.match(withoutComments, /\.site-table:focus\s*\{[^}]*outline:\s*3px solid var\(--site-gold\)/);
    const narrow = withoutComments.match(/@media \(max-width: 63\.99rem\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    assert.match(narrow, /tr > :first-child\s*\{[^}]*position:\s*sticky;[^}]*left:\s*0;/);
    assert.match(narrow, /td:first-child\s*\{[^}]*background:\s*var\(--site-bg\)/, 'the other columns pass under it unseen');
    const wide = withoutComments.match(/@media \(min-width: 64rem\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    assert.match(wide, /\.site-table\s*\{[^}]*overflow-x:\s*visible;[^}]*visibility:\s*hidden;/, 'a hidden box is no tab stop');
    assert.match(wide, /\.site-table > table\s*\{[^}]*visibility:\s*visible;/);
});

test('a move the filters leave out is gone, on a phone too, where a row is a flex box', () => {
    assert.match(withoutComments, /\n\.site-table \.site-move-list tr\[hidden\]\s*\{\s*display:\s*none;/);
    assert.match(withoutComments, /button:focus,\s*input:focus,\s*select:focus\s*\{[^}]*outline:\s*3px solid var\(--site-gold\)/);
    assert.match(withoutComments, /input\[type='search'\],\s*\.site-filters input,\s*select\s*\{[^}]*min-height:\s*44px;/);
});

test('the move list is blocks on a phone: nothing to scroll, so its box is no tab stop', () => {
    const phone = withoutComments.match(/@media \(max-width: 47\.99rem\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    assert.match(phone, /\.site-table:has\(> \.site-move-list\)\s*\{[^}]*overflow-x:\s*visible;[^}]*visibility:\s*hidden;/);
    assert.match(phone, /\.site-table > \.site-move-list\s*\{[^}]*display:\s*block;[^}]*visibility:\s*visible;/);
    assert.match(phone, /tbody tr\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/);
    assert.match(phone, /td\[data-label\]::before\s*\{[^}]*content:\s*attr\(data-label\)/, 'each fact shows its own heading');
    assert.ok(!/thead\s*\{[^}]*display:\s*none/.test(phone), 'the headings are out of sight, not gone');
});
