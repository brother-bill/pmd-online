/**
 * Reads what the app's components repeat: style rules, translation helpers,
 * icon-failure bookkeeping, raw colors, and the visually hidden class declared
 * again. `check.mjs` holds the counts; this file only measures. It reads source
 * text and changes nothing.
 *
 * A translation helper is counted in every class that can inject one: a
 * `@Component`, `@Directive` or `@Injectable`, and a base class with no
 * decorator whose fields call `inject()`. A class that is handed its translator
 * (`StoryScript`) is not one of them.
 *
 * Every `@Component` under `src/app` is read through the TypeScript parser:
 * inline styles once per file, a stylesheet file once however many components
 * use it, and a `const` of styles once, in the file that holds it. So a shared
 * sheet is not counted as a copy.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

/** A rule shorter than this is layout in passing, not a copy. */
export const MIN_DECLARATIONS = 4;
/** Two rules are near copies when this share of their declarations is the same. */
export const NEAR = 0.6;

const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g;
const HIDDEN_CLASS = /\.(?:lib-sr-only|sr-only|visually-hidden|cdk-visually-hidden)(?![\w-])/;
const HIDDEN_MIXIN = /^@mixin (?:lib-sr-only|sr-only|visually-hidden)(?![\w-])/;
const TRANSLATOR_NAME = /^(?:t|text|translate|resolve)$/;

function walk(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        return entry.isDirectory() ? walk(path) : [path];
    });
}

/** The text without comments; strings and `https://` are left alone. */
export function stripComments(css) {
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

/** Every rule of a sheet without comments, as `{ selector, declarations }`, nested rules included. */
export function rulesOf(css) {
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
    return found.filter(rule => !/^(?:@keyframes|from$|to$|\d)/.test(rule.selector));
}

/** What a selector styles: its last compound, without what `:not()`, `:is()` and the like hold. */
function subjects(selector) {
    let bare = selector;
    for (let last = ''; last !== bare; ) {
        last = bare;
        bare = bare.replace(/\([^()]*\)/g, '');
    }
    return bare.split(',').map(part => part.trim().split(/[\s>+~]+/).at(-1) ?? '');
}

/** The selectors in a sheet that declare the visually hidden class (or its mixin) again. */
export function hiddenDeclarations(css) {
    return rulesOf(stripComments(css))
        .map(rule => rule.selector)
        .filter(selector => HIDDEN_MIXIN.test(selector) || (!selector.startsWith('@') && subjects(selector).some(s => HIDDEN_CLASS.test(s))));
}

export const rawColors = css => (stripComments(css).match(RAW_COLOR) ?? []).length;

const decoratorOf = (node, ...names) =>
    (ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).find(
        d => ts.isCallExpression(d.expression) && names.includes(d.expression.expression.getText()),
    )?.expression;
const elements = node => (ts.isArrayLiteralExpression(node) ? [...node.elements] : [node]);
const textOf = node =>
    ts.isStringLiteralLike(node)
        ? node.text
        : ts.isTemplateExpression(node)
          ? node.getText().slice(1, -1).replace(/\$\{[^}]*\}/g, '1')
          : '';
const bodyOf = member => (member.body ?? member.initializer)?.getText().replace(/\/\*[\s\S]*?\*\//g, '') ?? '';

/** A field set by a bare `inject(...)`. */
const isInjected = member =>
    ts.isPropertyDeclaration(member) &&
    member.initializer !== undefined &&
    ts.isCallExpression(member.initializer) &&
    member.initializer.expression.getText() === 'inject';
/** Can this class call `injectText()`: Angular builds it, or it is the base of one that Angular builds. */
const canInject = node => Boolean(decoratorOf(node, 'Component', 'Directive', 'Injectable')) || node.members.some(isInjected);

/** A class's own `t()`: a short member of that name that looks one key up. */
const isTranslator = member => {
    const body = bodyOf(member);
    return TRANSLATOR_NAME.test(member.name?.getText() ?? '') && /\.instant\(/.test(body) && body.length < 260;
};

/** The components and translation helpers of one file, and the texts its consts hold. */
function readSource(file, source) {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const found = { components: 0, translators: 0, iconFailed: 0, inline: '', urls: [], named: [], consts: new Map() };
    const visit = node => {
        if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) {
            const text = textOf(node.initializer);
            if (text) found.consts.set(node.name.text, text);
        }
        if (ts.isClassDeclaration(node) && canInject(node)) found.translators += node.members.filter(isTranslator).length;
        const meta = ts.isClassDeclaration(node) ? decoratorOf(node, 'Component')?.arguments[0] : undefined;
        if (meta && ts.isObjectLiteralExpression(meta)) {
            const value = name => meta.properties.find(p => p.name?.getText() === name)?.initializer;
            found.components++;
            found.iconFailed += node.members.filter(m => m.name?.getText() === 'iconFailed').length;
            for (const entry of value('styles') ? elements(value('styles')) : []) {
                if (ts.isIdentifier(entry)) found.named.push(entry.text);
                else found.inline += `\n${textOf(entry)}`;
            }
            for (const key of ['styleUrl', 'styleUrls']) {
                for (const url of value(key) ? elements(value(key)) : []) found.urls.push(url.text);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(tree);
    return found;
}

/**
 * Everything under `<root>/src`, measured.
 *
 * @returns `components`, how many there are; `files`, by path, each with its
 *   `translator`, `iconFailed` and `rawColors` counts; `hidden`, each place that
 *   declares the hidden class again; and `rules`, the ones long enough to compare.
 */
export function scan(root) {
    const base = resolve(root);
    const idOf = path => relative(base, path).split(sep).join('/');
    const paths = walk(join(base, 'src'));
    const app = join(base, 'src/app') + sep;

    const sources = new Map();
    for (const path of paths) {
        if (!path.startsWith(app) || !path.endsWith('.ts') || path.endsWith('.spec.ts')) continue;
        const text = readFileSync(path, 'utf8');
        if (text.includes('@Component') || text.includes('.instant(') || /_STYLES\b/.test(text)) sources.set(path, readSource(path, text));
    }

    const files = new Map();
    const count = (id, key, by) => {
        if (!by) return;
        const entry = files.get(id) ?? { translator: 0, iconFailed: 0, rawColors: 0 };
        entry[key] += by;
        files.set(id, entry);
    };

    /** Each sheet once: `{ id, css }`. */
    const sheets = new Map();
    const usedConsts = new Set([...sources.values()].flatMap(source => source.named));
    let components = 0;
    for (const [path, source] of sources) {
        const id = idOf(path);
        components += source.components;
        count(id, 'translator', source.translators);
        count(id, 'iconFailed', source.iconFailed);
        const consts = [...source.consts].filter(([name]) => usedConsts.has(name)).map(([, text]) => text);
        const css = [source.inline, ...consts].join('\n');
        if (css.trim()) sheets.set(id, css);
        for (const url of source.urls) {
            const sheet = join(dirname(path), url);
            sheets.set(idOf(sheet), readFileSync(sheet, 'utf8'));
        }
    }

    const hidden = [];
    const rules = [];
    for (const [id, css] of sheets) {
        count(id, 'rawColors', rawColors(css));
        for (const selector of hiddenDeclarations(css)) hidden.push({ id, selector });
        for (const rule of rulesOf(stripComments(css))) {
            const set = new Set(rule.declarations);
            if (set.size >= MIN_DECLARATIONS) rules.push({ id, selector: rule.selector, set });
        }
    }
    // The class may not be declared in a global sheet or a partial either.
    for (const path of paths) {
        const id = idOf(path);
        if (!/\.s?css$/.test(path) || sheets.has(id)) continue;
        for (const selector of hiddenDeclarations(readFileSync(path, 'utf8'))) hidden.push({ id, selector });
    }
    return { components, files, hidden, rules };
}

/** The files a group of rules is in. */
export const filesIn = group => new Set(group.map(rule => rule.id)).size;
/** The copies beyond the first of each group. */
export const extraCopies = groups => groups.reduce((sum, group) => sum + filesIn(group) - 1, 0);

/** Rules with the same declarations, in any order, in two or more files; the widest group first. */
export function exactCopies(rules) {
    const byText = new Map();
    for (const rule of rules) {
        const key = [...rule.set].sort().join('; ');
        byText.set(key, [...(byText.get(key) ?? []), rule]);
    }
    return [...byText.values()].filter(group => filesIn(group) > 1).sort((a, b) => filesIn(b) - filesIn(a));
}

/** Rules at least `NEAR` the same, each in one group: the one with the most files. */
export function nearCopies(rules) {
    const alike = (a, b) => {
        let both = 0;
        for (const d of a) if (b.has(d)) both++;
        return both / (a.size + b.size - both) >= NEAR;
    };
    const twins = rules.map(a => rules.filter(b => b !== a && alike(a.set, b.set)));
    const order = twins.map((group, i) => [filesIn([rules[i], ...group]), i]).sort((a, b) => b[0] - a[0]);
    const grouped = new Set();
    const groups = [];
    for (const [, i] of order) {
        if (grouped.has(rules[i])) continue;
        const group = [rules[i], ...twins[i].filter(rule => !grouped.has(rule))];
        if (filesIn(group) < 2) continue;
        for (const rule of group) grouped.add(rule);
        groups.push(group);
    }
    return groups.sort((a, b) => filesIn(b) - filesIn(a));
}
