/**
 * `pmd/no-hardcoded-text` — words a player reads come from the translation
 * packs (`public/i18n/{en,es,ja}.json`), never from a template literal.
 *
 * Why (2026-12-03): the game ships in English, Spanish and Japanese, and an
 * audit found whole player-facing screens written straight into templates
 * (the save-recovery dialogs, the expedition results, the Persian Bank, the
 * move-replace prompt…). A Spanish or Japanese player read English there,
 * and nothing failed: a literal is invisible to `i18n-keys.spec.ts` and to
 * the translation-state manifest, which only know the keys en.json holds.
 *
 * Reported, in Angular templates (inline ones included):
 * - static text with a word in it (two or more Latin letters in a row),
 *   including the static parts around an interpolation
 *   (`{{ name }} wants to learn` reports "wants to learn");
 * - a static `aria-label`, `aria-description`, `aria-roledescription`,
 *   `aria-valuetext`, `placeholder`, `title`, `alt` or `label` attribute with
 *   a word in it. Bind it instead: `[attr.aria-label]="'key' | translate"`.
 *
 * Not reported: text whose only words are a controller's printed button
 * names (`START`, `SELECT`) or a unit every pack writes the same (`cm`),
 * punctuation, numbers, emoji. Game abbreviations are NOT exempt: Spanish
 * writes Nv, PS and CI for Lv, HP and IQ.
 *
 * Out of scope, by eslint.config.mjs `ignores`: developer-only screens
 * (dev tools, the dungeon generator, the damage trace), the wiki (English by
 * design: its host sets `lang="en"`) and `src/index.html` (the pre-Angular
 * landing page search engines read; its boot messages carry their own
 * per-language table). Existing violations, if any, go on the counted,
 * shrinking allowlist in lib-allowlist.mjs.
 */
import { ALLOWANCE_SCHEMA, STALE_MESSAGE, reportWithAllowance } from './lib-scope.mjs';

/** Words every pack writes the same: a pad's printed button names, and units. */
const KEPT_WORDS = new Set(['START', 'SELECT', 'cm']);

const TEXT_ATTRIBUTES = new Set([
    'aria-label',
    'aria-description',
    'aria-roledescription',
    'aria-valuetext',
    'placeholder',
    'title',
    'alt',
    'label',
]);

/** The first word a player would read, or undefined when there is none. */
export function firstWord(text) {
    for (const match of String(text).matchAll(/[A-Za-z]{2,}/g)) {
        if (!KEPT_WORDS.has(match[0])) return match[0];
    }
    return undefined;
}

const excerpt = text => {
    const flat = String(text).replace(/\s+/g, ' ').trim();
    return flat.length > 60 ? `${flat.slice(0, 57)}…` : flat;
};

/** @type {import('eslint').Rule.RuleModule} */
export default {
    meta: {
        type: 'problem',
        docs: { description: 'Player-facing template text comes from the translation packs.' },
        schema: ALLOWANCE_SCHEMA,
        messages: {
            text:
                'Hardcoded text "{{text}}". Add a key to public/i18n/en.json (and es/ja) and render it ' +
                "through the translate pipe (or the component's `t()`), so every language gets it.",
            attribute:
                'Hardcoded {{name}}="{{text}}". Bind a translated value: ' +
                "[attr.{{name}}]=\"'key' | translate\" (or [{{name}}] for an input).",
            staleAllowance: STALE_MESSAGE,
        },
    },
    create(context) {
        const services = context.sourceCode.parserServices;
        if (!services?.convertNodeSourceSpanToLoc) return {};
        const problems = [];
        const add = (span, messageId, data) =>
            problems.push({ loc: services.convertNodeSourceSpanToLoc(span), messageId, data });
        return {
            Text(node) {
                if (firstWord(node.value)) add(node.sourceSpan, 'text', { text: excerpt(node.value) });
            },
            BoundText(node) {
                const strings = node.value?.ast?.strings ?? [];
                const literal = strings.find(s => firstWord(s));
                if (literal) add(node.sourceSpan, 'text', { text: excerpt(literal) });
            },
            TextAttribute(node) {
                const name = String(node.name).toLowerCase();
                if (!TEXT_ATTRIBUTES.has(name) || !firstWord(node.value)) return;
                add(node.sourceSpan, 'attribute', { name, text: excerpt(node.value) });
            },
            'Program:exit'() {
                reportWithAllowance(context, problems, p => context.report(p));
            },
        };
    },
};
