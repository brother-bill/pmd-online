#!/usr/bin/env node
/* global process, console, performance -- a Node script; docs/audit gets no Node globals from the lint config */
/**
 * Counts what the app's components repeat: style rules, translation helpers,
 * icon-failure bookkeeping and raw colors. The numbers in
 * `repeated-dialog-code.md` come from here; run it again to see whether they
 * fell. It reads source text only, changes nothing and fails nothing.
 *
 * Every `@Component` under `src/app` is read through the TypeScript parser,
 * inline styles once per component and a stylesheet file once however many
 * components use it, so a shared `.scss` is not counted as a copy.
 *
 * - An exact copy: the same declarations, in any order, in a rule of four or
 *   more, in two or more files. "Extra" is the files beyond the first.
 * - A near copy: at least 60% of the two rules' declarations are the same.
 *   Each rule is counted in one group, the one with the most files.
 *
 * Usage (from apps/pmd-online):
 *
 *   node docs/audit/repeated-dialog-code-scan.mjs              # the totals
 *   node docs/audit/repeated-dialog-code-scan.mjs --top 40     # and the groups
 *   node docs/audit/repeated-dialog-code-scan.mjs --root <dir> # another checkout
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const arg = name => {
    const at = process.argv.indexOf(name);
    return at < 0 ? undefined : process.argv[at + 1];
};
const ROOT = resolve(arg('--root') ?? '.');
const TOP = Number(arg('--top') ?? 0);
const NEAR = 0.6;
const MIN_DECLARATIONS = 4;
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g;
const HIDDEN_CLASS = /\.(?:lib-sr-only|sr-only|visually-hidden)$/;

function walk(dir, out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path, out);
        else out.push(path);
    }
    return out;
}

/** The text without comments; strings and `https://` are left alone. */
function stripComments(css) {
    let out = '';
    for (let i = 0; i < css.length; ) {
        const two = css.slice(i, i + 2);
        if (two === '/*') {
            const end = css.indexOf('*/', i + 2);
            i = end < 0 ? css.length : end + 2;
        } else if (two === '//' && css[i - 1] !== ':') {
            while (i < css.length && css[i] !== '\n') i++;
        } else if (css[i] === '"' || css[i] === "'") {
            const end = css.indexOf(css[i], i + 1);
            const stop = end < 0 ? css.length : end + 1;
            out += css.slice(i, stop);
            i = stop;
        } else out += css[i++];
    }
    return out;
}

/** Every rule as `{ selector, declarations }`, nested rules included. */
function rulesOf(css) {
    const found = [];
    const stack = [{ selector: '', declarations: [] }];
    let text = '';
    let parens = 0;
    const declare = () => {
        const line = text.replace(/\s+/g, ' ').trim();
        text = '';
        const colon = line.indexOf(':');
        if (colon > 0 && !/^[@$%]/.test(line)) {
            stack.at(-1).declarations.push(`${line.slice(0, colon).trim()}: ${line.slice(colon + 1).trim()}`);
        }
    };
    for (let i = 0; i < css.length; i++) {
        const c = css[i];
        if (c === '#' && css[i + 1] === '{') {
            const end = css.indexOf('}', i);
            text += css.slice(i, end + 1);
            i = end;
        } else if (c === '(') {
            parens++;
            text += c;
        } else if (c === ')') {
            parens--;
            text += c;
        } else if (c === '{') {
            stack.push({ selector: text.replace(/\s+/g, ' ').trim(), declarations: [] });
            text = '';
        } else if (c === '}') {
            declare();
            if (stack.length > 1) found.push(stack.pop());
        } else if (c === ';' && parens === 0) declare();
        else text += c;
    }
    return found.filter(rule => !/^(@keyframes|from$|to$|\d)/.test(rule.selector));
}

const componentOf = node =>
    (ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).find(
        d => ts.isCallExpression(d.expression) && d.expression.expression.getText() === 'Component',
    )?.expression.arguments[0];
const elements = node => (ts.isArrayLiteralExpression(node) ? [...node.elements] : [node]);
const textOf = node =>
    ts.isStringLiteralLike(node)
        ? node.text
        : ts.isTemplateExpression(node)
          ? node.getText().slice(1, -1).replace(/\$\{[^}]*\}/g, '1')
          : '';

const components = [];
const sheets = new Map();
for (const file of walk(join(ROOT, 'src/app'))) {
    if (!file.endsWith('.ts') || file.endsWith('.spec.ts')) continue;
    const source = readFileSync(file, 'utf8');
    if (!source.includes('@Component')) continue;
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const id = relative(ROOT, file);
    const visit = node => {
        const meta = ts.isClassDeclaration(node) ? componentOf(node) : undefined;
        if (meta) {
            const value = name => meta.properties.find(p => p.name?.getText() === name)?.initializer;
            const template = value('template')
                ? textOf(value('template'))
                : value('templateUrl')
                  ? readFileSync(join(dirname(file), value('templateUrl').text), 'utf8')
                  : '';
            const name = node.name?.text ?? id;
            components.push({ name, id, template, members: [...node.members], dialog: id.endsWith('dialog.component.ts') });
            const inline = value('styles') ? elements(value('styles')).map(textOf).join('\n') : '';
            if (inline.trim()) {
                const sheet = sheets.get(id) ?? { id, name: name.replace(/Component$/, ''), css: '', dialog: id.endsWith('dialog.component.ts') };
                sheet.css += inline;
                sheets.set(id, sheet);
            }
            for (const key of ['styleUrl', 'styleUrls']) {
                for (const url of value(key) ? elements(value(key)) : []) {
                    const path = join(dirname(file), url.text);
                    const at = relative(ROOT, path);
                    sheets.set(at, { id: at, name: at.split('/').at(-1), css: readFileSync(path, 'utf8'), dialog: at.includes('/dialog/') });
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(tree);
}

const rules = [];
let hiddenCopies = 0;
let colors = 0;
let dialogColors = 0;
for (const sheet of sheets.values()) {
    const css = stripComments(sheet.css);
    const raw = (css.match(RAW_COLOR) ?? []).length;
    colors += raw;
    if (sheet.dialog) dialogColors += raw;
    for (const rule of rulesOf(css)) {
        if (rule.selector.split(',').some(s => HIDDEN_CLASS.test(s.trim()))) hiddenCopies++;
        const set = new Set(rule.declarations);
        if (set.size >= MIN_DECLARATIONS) rules.push({ sheet, selector: rule.selector, set });
    }
}

const files = group => new Set(group.map(r => r.sheet.id)).size;
const extra = groups => groups.reduce((sum, g) => sum + files(g) - 1, 0);
const byText = new Map();
for (const rule of rules) {
    const key = [...rule.set].sort().join('; ');
    byText.set(key, [...(byText.get(key) ?? []), rule]);
}
const exact = [...byText.values()].filter(g => files(g) > 1).sort((a, b) => files(b) - files(a));

const alike = (a, b) => {
    let both = 0;
    for (const d of a) if (b.has(d)) both++;
    return both / (a.size + b.size - both) >= NEAR;
};
const twins = rules.map(a => rules.filter(b => b !== a && alike(a.set, b.set)));
const grouped = new Set();
const near = [];
const most = twins.map((t, i) => [files([rules[i], ...t]), i]).sort((a, b) => b[0] - a[0]);
for (const [, i] of most) {
    if (grouped.has(rules[i])) continue;
    const group = [rules[i], ...twins[i].filter(r => !grouped.has(r))];
    if (files(group) < 2) continue;
    for (const r of group) grouped.add(r);
    near.push(group);
}
near.sort((a, b) => files(b) - files(a));

const bodyOf = member => (member.body ?? member.initializer)?.getText().replace(/\/\*[\s\S]*?\*\//g, '') ?? '';
const helpers = components.filter(c =>
    c.members.some(m => /^(t|text|translate|resolve)$/.test(m.name?.getText() ?? '') && /\.instant\(/.test(bodyOf(m)) && bodyOf(m).length < 260),
);
const followsLanguage = helpers.filter(c =>
    c.members.some(m => /^(t|text|translate|resolve)$/.test(m.name?.getText() ?? '') && /this\.\w*[lL]ang\w*\(\)/.test(bodyOf(m))),
);
const named = name => components.filter(c => c.members.some(m => m.name?.getText() === name)).length;

console.log(`components                              ${components.length}, dialogs ${components.filter(c => c.dialog).length}`);
console.log(`style sources (inline, and .scss once)  ${sheets.size}`);
console.log(`rules of ${MIN_DECLARATIONS}+ declarations               ${rules.length}`);
console.log(`exact copies                            ${exact.length} blocks, ${extra(exact)} extra`);
console.log(`near copies (${NEAR * 100}% the same)             ${near.length} groups, ${extra(near)} extra`);
console.log(`visually-hidden class declared again    ${hiddenCopies}`);
console.log(`raw colors                              ${colors}, in dialogs ${dialogColors}`);
console.log(`private translation helper              ${helpers.length} components, ${followsLanguage.length} follow a language switch`);
console.log(`private iconFailed                      ${named('iconFailed')} components`);
console.log(`took                                    ${Math.round(performance.now())} ms`);

for (const [title, groups] of TOP ? [['EXACT', exact], ['NEAR', near]] : []) {
    console.log(`\n${title}`);
    for (const g of groups.slice(0, TOP)) {
        console.log(`\n${files(g)} files  ${[...g[0].set].join('; ')}`);
        console.log(`    ${[...new Set(g.map(r => `${r.sheet.name} ${r.selector}`))].join(' | ')}`);
    }
}
