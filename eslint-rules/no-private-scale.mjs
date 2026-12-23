/**
 * `pmd/no-private-scale` — how large the UI draws is decided in one place:
 * the UI scale model (`shared/config/ui-scale.config.ts`), which
 * `src/styles.scss` applies to every dialog pane. A component never zooms
 * itself and never sets one of the model's own properties; it only READS
 * them (`calc(11px * var(--ui-font-scale, 1))`, `var(--ui-target-min)`).
 *
 * Why this exists (2026-12-21): the Furnished rooms and Wares previews undid
 * the pane's zoom with a zoom of their own to fit more on screen, so on a
 * 1440p monitor their text was unreadable and the player's text size did
 * nothing. The text sweep in `ui-scale.config.spec.ts` could not see it: every
 * font size in them was written the right way.
 *
 * A full-screen view that is not in a dialog pane has to set the properties
 * its content is authored for; those are the counted entries in
 * lib-allowlist.mjs. A new dialog has no reason to join them.
 */
import { parseCssRules, styleNodes, templateText } from './no-component-interaction-styles.mjs';
import { ALLOWANCE_SCHEMA, STALE_MESSAGE, appPath, reportWithAllowance } from './lib-scope.mjs';

/** What the model publishes: a component that sets one has a scale of its own. */
const MODEL_PROPS = new Set(['--ui-magnification', '--ui-dialog-zoom-inv', '--ui-font-scale', '--ui-text-floor', '--ui-chrome', '--ui-target-min', '--ui-real-px']);

export function checkScaleCss(source) {
    return parseCssRules(source).flatMap(({ decls }) => decls.flatMap(({ prop, value, index }) => {
        if (prop === 'zoom') return /^(?:1|100%|normal|unset|initial)$/.test(value) ? [] : [{ messageId: 'ownZoom', index, data: { value } }];
        return MODEL_PROPS.has(prop) ? [{ messageId: 'ownScale', index, data: { prop } }] : [];
    }));
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
    meta: {
        type: 'problem',
        docs: { description: 'Components read the UI scale; only the scale model and src/styles.scss set it.' },
        messages: {
            ownZoom:
                '`zoom: {{value}}` gives this component a size of its own, which ignores the screen and the player\'s text size. ' +
                'Take it out; to fit more on screen, use <app-pmd-dialog-frame size="screen">.',
            ownScale:
                '`{{prop}}` belongs to the UI scale model (shared/config/ui-scale.config.ts). Read it with var(); do not set it here.',
            staleAllowance: STALE_MESSAGE,
        },
        schema: ALLOWANCE_SCHEMA,
    },
    create(context) {
        const sourceCode = context.sourceCode;
        const path = appPath(context);
        if (path === 'src/styles.scss') return {};
        const problems = [];
        const collect = (css, base) => {
            for (const { messageId, index, data } of checkScaleCss(css)) problems.push({ loc: sourceCode.getLocFromIndex(base + index), messageId, data });
        };
        const done = () => reportWithAllowance(context, problems, p => context.report(p));
        if (path.endsWith('.scss')) return { Program: () => collect(sourceCode.text, 0), 'Program:exit': done };
        return {
            'Decorator Property'(node) {
                if ((node.key.name ?? node.key.value) !== 'styles') return;
                for (const style of styleNodes(node.value)) {
                    const { css, base } = templateText(sourceCode, style);
                    collect(css, base);
                }
            },
            'Program:exit': done,
        };
    },
};
