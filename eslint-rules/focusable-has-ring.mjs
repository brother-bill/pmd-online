/**
 * `pmd/focusable-has-ring` — every element a template makes focusable must be
 * one the global focus ring in `src/styles.scss` can see.
 *
 * The ring is keyed on WHAT an element is, not on a class a component has to
 * remember: native controls, an interactive ARIA role, or a tab stop
 * (`tabindex` other than -1). The one shape it cannot recognise is a
 * `tabindex="-1"` element with no role — a roving cursor item focused from
 * code. Those were exactly the rows that lost their cursor outside dialogs.
 *
 * Reported: a non-native element with a `tabindex` (static or bound) that
 * carries no `role` (static or bound) from {@link INTERACTIVE_ROLES}.
 *
 * Fix, in order of preference:
 * - give it the role it plays (`option`, `menuitem`, `gridcell`, `tab`,
 *   `button` …);
 * - a cursor stop with no role that fits (a read-only list row): mark it
 *   `data-pmd-cursor`, which the ring draws on;
 * - a focus TARGET rather than a control (a panel, heading or status line
 *   focus is parked on so keys land there, never a cursor): mark it
 *   `data-pmd-focus-target`; the ring then deliberately skips it.
 *
 * Keep {@link INTERACTIVE_ROLES} in step with the role list in the global
 * ring's selector; `focus-ring.contract.spec.ts` fails if they drift.
 */

export const INTERACTIVE_ROLES = [
    'button',
    'checkbox',
    'combobox',
    'gridcell',
    'link',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'option',
    'radio',
    'scrollbar',
    'searchbox',
    'slider',
    'spinbutton',
    'switch',
    'tab',
    'textbox',
    'treeitem',
];

const NATIVE_FOCUSABLE = new Set(['a', 'area', 'button', 'input', 'select', 'textarea', 'summary', 'iframe']);

function attribute(node, name) {
    const named = n => String(n).toLowerCase().replace(/^attr\./, '') === name;
    return node.attributes.find(a => named(a.name)) ?? node.inputs.find(i => named(i.name));
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
    meta: {
        type: 'problem',
        docs: { description: 'Focusable custom elements must be visible to the global focus ring.' },
        schema: [],
        messages: {
            noRing:
                '<{{name}}> is focusable (tabindex) but has no interactive role, so the global focus ring in ' +
                'src/styles.scss cannot see it and the cursor is invisible when it is focused. Give it its role ' +
                '(option, menuitem, gridcell, tab, button …); mark a role-less cursor row data-pmd-cursor; mark a ' +
                'focus target that is not a control (a panel, heading, status line) data-pmd-focus-target.',
        },
    },
    create(context) {
        const services = context.sourceCode.parserServices;
        if (!services?.convertNodeSourceSpanToLoc) return {};
        return {
            Element(node) {
                const name = String(node.name).toLowerCase();
                if (NATIVE_FOCUSABLE.has(name) || name.startsWith('ng-')) return;
                // The game view. The ring never draws on a canvas (it would frame the whole
                // game); a component that makes one focusable draws its own indicator,
                // which pmd/no-component-interaction-styles allows for canvas subjects only.
                if (name === 'canvas') return;
                const tabindex = attribute(node, 'tabindex');
                if (!tabindex) return;
                // A literal tab stop is matched by the ring's [tabindex]:not([tabindex='-1']).
                // A BOUND tabindex can be -1 at run time, so it needs a role like -1 does.
                if (typeof tabindex.value === 'string' && tabindex.value.trim() !== '-1') return;
                if (attribute(node, 'data-pmd-focus-target') || attribute(node, 'data-pmd-cursor')) return;
                const role = attribute(node, 'role');
                if (role) {
                    const value = typeof role.value === 'string' ? role.value.trim() : null;
                    // A bound role is trusted to bind one of the interactive roles.
                    if (value === null || INTERACTIVE_ROLES.includes(value)) return;
                }
                context.report({
                    loc: services.convertNodeSourceSpanToLoc(node.startSourceSpan),
                    messageId: 'noRing',
                    data: { name },
                });
            },
        };
    },
};
