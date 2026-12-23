/**
 * `pmd/no-component-interaction-styles` — focus, hover and selected styling
 * belongs to the shared UI lib and `src/styles.scss`, never a component.
 *
 * OUTSIDE the lib (lib-scope.mjs `LIB_DIRS`): any style rule whose selector
 * names `:focus`, `:focus-visible`, `:hover`, `.selected`, `[aria-selected]`,
 * `[aria-pressed]` or `[aria-current]`, and any `outline: none|0` on a control,
 * is reported (`interactionState`, `outlineRemoved`). Existing ones are on the
 * counted, shrinking allowlist (lib-allowlist.mjs).
 *
 * INSIDE the lib, where controls are built, the narrower checks below apply:
 * the lib may style its states, but never hide, re-draw or re-gate the one
 * focus cursor in `src/styles.scss`.
 *
 * Why this exists (2026-10-26): the Colosseum overlay shipped with a cursor a
 * gamepad player could not see, a month after dialogs had been fixed for the
 * same bug. The fix was a global rule, but it was scoped to dialog panes and
 * its audit (`dialog-focus-indicator.spec.ts`) to the dialog folder. The new
 * overlay lived elsewhere, wrote its own `:focus-visible` ring, and nothing
 * looked at it. `:focus-visible` is a browser HEURISTIC about input modality;
 * a pad press is neither a key nor a pointer event, so a ring gated on it is
 * free not to paint for the pad (the reason `styles.scss` keys off `:focus`).
 *
 * Reported, in a component's `styles` (inline in a `.ts`) or any `.scss`
 * under `src/` other than `src/styles.scss`:
 *
 * - `focusVisible` — any selector using `:focus-visible`. The global ring
 *   already draws on `:focus` for every control, keyboard and pad alike.
 * - `inlineRing` — an `outline`/`outline-offset` that DRAWS (anything but
 *   `none`/`0`) in a `:focus` rule. One ring, one owner.
 * - `outlineRemoved` — `outline: none|0`, `outline-style: none` or
 *   `outline-width: 0` in a rule set that offers no replacement
 *   (`box-shadow`, `border*`, `background*`), unless every selector's subject
 *   is something that is not a control: a `canvas`, a heading or landmark
 *   focused by a skip link, or an element marked `[data-lib-focus-target]`.
 * - `importantOutline` — any `outline*` declaration with `!important`; the
 *   global ring is `!important` so components cannot remove it, and a
 *   component one would fight it.
 *
 * The parser below is deliberately small: it understands the SCSS these
 * components use (nesting with `&`, `@media`/`@supports` blocks, `#{}`
 * interpolation, both comment styles) and nothing else. It resolves nested
 * selectors so `.card { &:focus-visible { … } }` is caught like the flat form.
 */

import { ALLOWANCE_SCHEMA, STALE_MESSAGE, appPath, inLib, reportWithAllowance } from './lib-scope.mjs';

/** Subjects that are focus TARGETS, not controls: no cursor expected. */
const NON_CONTROL_SUBJECT =
    /^(?:canvas|h[1-6]|header|main|section|article|nav|aside|footer)(?![\w-])|\[data-lib-focus-target\]/;

const REPLACEMENT_PROPS = /^(?:box-shadow|border(?:-[a-z-]+)?|background(?:-color)?)$/;

/** Split on commas that are not inside parentheses. */
export function splitTopLevel(text, separator = ',') {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        else if (c === separator && depth === 0) {
            parts.push(text.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(text.slice(start));
    return parts.map(p => p.trim()).filter(Boolean);
}

/**
 * Blank out comments and interpolations, keeping every offset where it was,
 * so a reported index maps straight back to the source.
 */
export function maskCss(css) {
    const out = css.split('');
    const blank = (from, to) => {
        for (let i = from; i < to && i < out.length; i++) if (out[i] !== '\n') out[i] = ' ';
    };
    let i = 0;
    while (i < css.length) {
        if (css.startsWith('/*', i)) {
            const end = css.indexOf('*/', i + 2);
            const stop = end < 0 ? css.length : end + 2;
            blank(i, stop);
            i = stop;
        } else if (css.startsWith('//', i) && css[i - 1] !== ':') {
            const end = css.indexOf('\n', i);
            const stop = end < 0 ? css.length : end;
            blank(i, stop);
            i = stop;
        } else if (css.startsWith('#{', i)) {
            let depth = 0;
            let j = i + 1;
            for (; j < css.length; j++) {
                if (css[j] === '{') depth++;
                else if (css[j] === '}' && --depth === 0) break;
            }
            blank(i, j + 1);
            out[i] = 'x'; // keep a selector/value token in its place
            i = j + 1;
        } else if (css[i] === '"' || css[i] === "'") {
            const quote = css[i];
            let j = i + 1;
            while (j < css.length && css[j] !== quote) j += css[j] === '\\' ? 2 : 1;
            i = j + 1;
        } else {
            i++;
        }
    }
    return out.join('');
}

function resolveSelectors(parents, prelude) {
    const own = splitTopLevel(prelude.replace(/\s+/g, ' '));
    if (!parents) return own;
    const out = [];
    for (const parent of parents) {
        for (const child of own) {
            out.push(child.includes('&') ? child.replace(/&/g, parent) : `${parent} ${child}`);
        }
    }
    return out;
}

/**
 * Every style rule with its resolved selectors and declarations.
 * @returns {{ selectors: string[], decls: { prop: string, value: string, important: boolean, index: number }[], index: number }[]}
 */
export function parseCssRules(source) {
    const css = maskCss(source);
    const rules = [];
    /** Stack frames: a style rule (selectors) or a transparent at-rule (null). */
    const stack = [];
    let tokenStart = 0;
    const current = () => {
        for (let i = stack.length - 1; i >= 0; i--) if (stack[i].rule) return stack[i].rule;
        return null;
    };
    const flushDeclaration = end => {
        const raw = css.slice(tokenStart, end);
        const text = raw.trim();
        const rule = current();
        if (!text || !rule || text.startsWith('@')) return;
        const colon = text.indexOf(':');
        if (colon < 0) return;
        const prop = text.slice(0, colon).trim().toLowerCase();
        let value = text.slice(colon + 1).trim();
        const important = /!\s*important\s*$/i.test(value);
        if (important) value = value.replace(/!\s*important\s*$/i, '').trim();
        const index = tokenStart + raw.indexOf(text[0]);
        rule.decls.push({ prop, value, important, index });
    };
    for (let i = 0; i < css.length; i++) {
        const c = css[i];
        if (c === '{') {
            const raw = css.slice(tokenStart, i);
            const prelude = raw.trim();
            const index = tokenStart + Math.max(0, raw.indexOf(prelude[0] ?? ''));
            if (prelude.startsWith('@')) {
                stack.push({ rule: null });
            } else {
                const parent = current();
                const rule = {
                    selectors: resolveSelectors(parent ? parent.selectors : null, prelude),
                    decls: [],
                    index,
                };
                rules.push(rule);
                stack.push({ rule });
            }
            tokenStart = i + 1;
        } else if (c === ';') {
            flushDeclaration(i);
            tokenStart = i + 1;
        } else if (c === '}') {
            flushDeclaration(i);
            stack.pop();
            tokenStart = i + 1;
        }
    }
    return rules;
}

/** The last compound of a selector, pseudo-classes stripped: what it styles. */
function subjectOf(selector) {
    const parts = selector.trim().split(/\s*[>+~]\s*|\s+/);
    return parts[parts.length - 1] ?? '';
}

const isNone = value => /^(?:none|0(?:px)?)(?:\s|$)/i.test(value.trim()) || /^(?:none|0)$/i.test(value.trim());

function removesOutline({ prop, value }) {
    if (prop === 'outline') return /^(?:none|0(?:px)?)$/i.test(value.trim()) || /^none\b/i.test(value.trim());
    if (prop === 'outline-style') return /^none$/i.test(value.trim());
    if (prop === 'outline-width') return /^0(?:px)?$/i.test(value.trim());
    return false;
}

/**
 * Check one stylesheet's text.
 * @returns {{ messageId: string, index: number, data?: Record<string, string> }[]}
 */
export function checkFocusCss(source) {
    const problems = [];
    for (const rule of parseCssRules(source)) {
        const selectorText = rule.selectors.join(', ');
        if (rule.selectors.some(s => s.includes(':focus-visible'))) {
            problems.push({ messageId: 'focusVisible', index: rule.index, data: { selector: selectorText } });
        }
        const focusRule = rule.selectors.some(s => /:focus(?![-\w])/.test(s));
        const hasReplacement = rule.decls.some(d => REPLACEMENT_PROPS.test(d.prop) && !isNone(d.value));
        const nonControl = rule.selectors.every(s => NON_CONTROL_SUBJECT.test(subjectOf(s).replace(/:{1,2}[a-z-]+(\([^)]*\))?/g, '')) || NON_CONTROL_SUBJECT.test(s));
        const canvasOnly = rule.selectors.every(s => /^canvas(?![\w-])/.test(subjectOf(s)));
        for (const decl of rule.decls) {
            if (!decl.prop.startsWith('outline')) continue;
            if (decl.important) {
                problems.push({ messageId: 'importantOutline', index: decl.index });
                continue;
            }
            if (removesOutline(decl)) {
                if (!hasReplacement && !nonControl) {
                    problems.push({ messageId: 'outlineRemoved', index: decl.index, data: { selector: selectorText } });
                }
                continue;
            }
            // A canvas is the one thing the global ring never draws on, so its owner draws its own.
            if (focusRule && !canvasOnly && (decl.prop === 'outline' || decl.prop === 'outline-offset' || decl.prop === 'outline-color' || decl.prop === 'outline-width' || decl.prop === 'outline-style')) {
                problems.push({ messageId: 'inlineRing', index: decl.index, data: { selector: selectorText } });
            }
        }
    }
    return problems;
}

const MESSAGES = {
    focusVisible:
        '`{{selector}}` uses :focus-visible. The cursor is ngx-ui\'s game :focus ring (included in src/styles.scss); ' +
        ':focus-visible is a modality heuristic that a gamepad press does not satisfy, so a ring gated on it ' +
        'is invisible to pad players. Delete this rule (or move non-outline styling to :focus).',
    inlineRing:
        '`{{selector}}` draws its own focus outline. The ONE cursor is ngx-ui\'s game focus ring (inset gold ring, ' +
        '!important); a component copy is either dead or a second, clippable ring. Delete the outline here.',
    outlineRemoved:
        '`{{selector}}` removes the outline with no replacement (box-shadow/border/background) in the same rule. ' +
        'If this element is a focus target and not a control, mark it [data-lib-focus-target].',
    importantOutline:
        'An `!important` outline in a component fights ngx-ui\'s game focus ring.',
};

/** Raw text of a `styles:` value with `${…}` holes blanked in place. */
export function templateText(sourceCode, node) {
    const text = sourceCode.text;
    const chars = text.slice(node.range[0] + 1, node.range[1] - 1).split('');
    const base = node.range[0] + 1;
    for (const expr of node.expressions ?? []) {
        const from = expr.range[0] - 2 - base;
        const to = expr.range[1] + 1 - base;
        for (let i = from; i < to; i++) if (chars[i] !== '\n') chars[i] = ' ';
        chars[from] = '0';
    }
    return { css: chars.join(''), base };
}

export function styleNodes(value) {
    if (!value) return [];
    if (value.type === 'ArrayExpression') return value.elements.flatMap(styleNodes);
    if (value.type === 'TemplateLiteral') return [value];
    if (value.type === 'Literal' && typeof value.value === 'string') return [value];
    return [];
}

/**
 * OUTSIDE the lib: a component styles no interaction state at all. Focus,
 * hover and selected belong to the lib's controls and src/styles.scss, so a
 * fix there reaches every screen; a component-scoped copy is how the
 * Colosseum's cursor went missing. One problem per offending style rule.
 */
const INTERACTION_SELECTOR =
    /:focus(?:-visible)?(?![-\w])|:hover(?![-\w])|\.selected(?![-\w])|\[aria-(?:selected|pressed|current)\b/;

export function checkInteractionCss(source) {
    const problems = [];
    for (const rule of parseCssRules(source)) {
        const selectorText = rule.selectors.join(', ');
        if (rule.selectors.some(s => INTERACTION_SELECTOR.test(s))) {
            problems.push({ messageId: 'interactionState', index: rule.index, data: { selector: selectorText } });
            continue;
        }
        const removed = rule.decls.find(removesOutline);
        const nonControl = rule.selectors.every(s => NON_CONTROL_SUBJECT.test(s));
        if (removed && !nonControl) {
            problems.push({ messageId: 'outlineRemoved', index: removed.index, data: { selector: selectorText } });
        }
    }
    return problems;
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
    meta: {
        type: 'problem',
        docs: { description: 'Focus, hover and selected styling belongs to the shared lib and src/styles.scss.' },
        schema: ALLOWANCE_SCHEMA,
        messages: {
            ...MESSAGES,
            interactionState:
                '`{{selector}}` styles a focus, hover or selected state in a component outside the shared lib. ' +
                'Those states belong to @singularity/ngx-ui (libGameBtn + aria-pressed, libGameRange, the game ' +
                'focus ring; theme them with --lib-game-* tokens in src/styles.scss) and the local lib rows, so one ' +
                'fix reaches every screen. Use the lib control and delete this rule.',
            staleAllowance: STALE_MESSAGE,
        },
    },
    create(context) {
        const sourceCode = context.sourceCode;
        const path = appPath(context);
        if (path === 'src/styles.scss') return {};
        const check = inLib(path) ? checkFocusCss : checkInteractionCss;
        const problems = [];
        const collect = (found, base) => {
            for (const p of found) {
                problems.push({
                    loc: sourceCode.getLocFromIndex(base + p.index),
                    messageId: p.messageId,
                    data: p.data,
                });
            }
        };
        const done = () => reportWithAllowance(context, problems, p => context.report(p));
        if (path.endsWith('.scss') || path.endsWith('.css')) {
            return {
                Program() {
                    collect(check(sourceCode.text), 0);
                },
                'Program:exit': done,
            };
        }
        return {
            'Decorator Property'(node) {
                const key = node.key.type === 'Identifier' ? node.key.name : node.key.value;
                if (key !== 'styles') return;
                for (const style of styleNodes(node.value)) {
                    const { css, base } = templateText(sourceCode, style);
                    collect(check(css), base);
                }
            },
            'Program:exit': done,
        };
    },
};

/**
 * A parser that parses nothing, so ESLint can hand `.scss` text to the rule
 * above. ESLint only needs an empty Program; the rule reads the source text.
 */
export const plainTextParser = {
    meta: { name: 'pmd-plain-text' },
    parseForESLint(code) {
        const lines = code.split('\n');
        return {
            ast: {
                type: 'Program',
                body: [],
                sourceType: 'module',
                tokens: [],
                comments: [],
                range: [0, code.length],
                loc: {
                    start: { line: 1, column: 0 },
                    end: { line: lines.length, column: lines[lines.length - 1].length },
                },
            },
            visitorKeys: { Program: [] },
        };
    },
};
