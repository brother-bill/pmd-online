/**
 * `pmd/no-native-title`: a hint is ngx-ui's `libTooltip`, never the browser's
 * own `title`.
 *
 * Why (owner, 2026-12-22): the browser's tooltip waits about a second, cannot
 * be styled or read at the player's text size, and never shows for a keyboard
 * or a pad. `libTooltip` shows at once on hover and on focus, and describes
 * the control to a screen reader.
 *
 * Reported: `title="…"`, `[title]` and `[attr.title]` on a native element, and
 * `[attr.title]` on a component. A component's own `title` INPUT (a dialog
 * frame's) is not a tooltip. An `<iframe>` keeps its title: that is its name.
 */

/** @type {import('eslint').Rule.RuleModule} */
export default {
    meta: {
        type: 'problem',
        docs: { description: 'Hints use libTooltip, not the native title attribute.' },
        schema: [],
        messages: {
            nativeTitle:
                'A native title tooltip on <{{name}}>. Use @singularity/ngx-ui\'s [libTooltip] (and import ' +
                'LibToolTipDirective): it shows at once, for keyboard and pad too.',
        },
    },
    create(context) {
        const services = context.sourceCode.parserServices;
        if (!services?.convertNodeSourceSpanToLoc) return {};
        return {
            Element(node) {
                const name = String(node.name).toLowerCase();
                if (name === 'iframe') return;
                const component = name.includes('-');
                const bad =
                    (!component && node.attributes.some(a => a.name === 'title')) ||
                    node.inputs.some(
                        i => i.name === 'title' && (!component || i.keySpan?.toString().startsWith('attr.')),
                    );
                if (bad) {
                    context.report({
                        loc: services.convertNodeSourceSpanToLoc(node.startSourceSpan),
                        messageId: 'nativeTitle',
                        data: { name },
                    });
                }
            },
        };
    },
};
