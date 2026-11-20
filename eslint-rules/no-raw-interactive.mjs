/**
 * `pmd/no-raw-interactive` — a template composes @singularity/ngx-ui's
 * controls (or a local wrapper in `LIB_DIRS`); it never hand-rolls one.
 *
 * Why (2026-10-26): the Colosseum HUD shipped as ~450 lines of raw
 * `<button class="pmd-button">`, `.card` and `.piece` buttons with its own
 * component-scoped `:focus-visible` ring, and a keyboard or pad player could
 * not see the cursor. The shared controls had been fixed for exactly that a
 * month earlier; a screen that does not use them does not get the fix.
 * (Those were then a third, PMD-local button primitive, on 2026-10-26 moved
 * to ngx-ui's `libGameBtn`, which had shipped unused since 2026-05.)
 *
 * Reported, in templates outside `LIB_DIRS` (lib-scope.mjs):
 * - `<button>` that is not ngx-ui's `libGameBtn` (or `libGameActionBarItem`) and does not sit in (or on)
 *   a local lib row (`appPmdCursorRow`, `appPmdIconGrid`, `appPmdCursorList`);
 * - `<input type="range">` that is not ngx-ui's `libGameRange`;
 * - `<a>` with no `href` (a button pretending to be a link);
 * - any non-native element with `role="button"`, a `tabindex`, or a
 *   `(click)` handler — a home-made control. Components (`app-*`, `lib-*`)
 *   are not reported: they are lib or feature components with their own
 *   templates, linted on their own.
 *
 * Not a control: a focus PARKING point, `tabindex="-1"` (static) plus
 * `data-lib-focus-target` and nothing else here (no role, no click) — a
 * heading or panel that script focuses after its trigger is gone. The ring
 * and interaction-style rules already read that marker the same way.
 *
 * Other native form fields (`input`, `select`, `textarea`) are not reported.
 *
 * Existing violations are on the counted, shrinking allowlist in
 * lib-allowlist.mjs (see lib-scope.mjs `reportWithAllowance`).
 */
import { ALLOWANCE_SCHEMA, STALE_MESSAGE, appPath, inLib, reportWithAllowance } from './lib-scope.mjs';

/**
 * ngx-ui's button directives: `libGameBtn`, and `libGameActionBarItem`, an
 * action bar's item, which IS a `libGameBtn` (a host directive) and must
 * not carry the attribute too.
 */
const LIB_BUTTONS = ['libgamebtn', 'libgameactionbaritem'];

/** Attributes that make an element (or its subtree) lib-managed. */
const LIB_HOSTS = ['apppmdcursorrow', 'apppmdicongrid', 'apppmdcursorlist'];

const NATIVE = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary', 'details', 'label', 'option', 'form']);

function names(node) {
    return [
        ...node.attributes.map(a => String(a.name).toLowerCase()),
        ...node.inputs.map(i => String(i.name).toLowerCase().replace(/^attr\./, '')),
    ];
}

function has(node, name) {
    return names(node).includes(name);
}

function staticValue(node, name) {
    return node.attributes.find(a => String(a.name).toLowerCase() === name)?.value;
}

/** A script-only focus target: static tabindex="-1" marked data-lib-focus-target. */
function isFocusTarget(node) {
    return staticValue(node, 'tabindex') === '-1' && has(node, 'data-lib-focus-target');
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
    meta: {
        type: 'problem',
        docs: { description: 'Interactive UI outside the shared lib composes lib controls.' },
        schema: ALLOWANCE_SCHEMA,
        messages: {
            rawButton:
                'A raw <button>. Use @singularity/ngx-ui\'s <button libGameBtn> (variant="secondary" / "card"; ' +
                'bind aria-pressed for a choice), or a lib list/menu row, so focus, hover and selected come from ' +
                'the lib. A primitive ngx-ui lacks is added to ngx-ui, never locally.',
            rawRange: 'A raw range input. Use @singularity/ngx-ui\'s <input type="range" libGameRange>.',
            anchorWithoutHref: 'An <a> without href is a button pretending to be a link: use <button libGameBtn>.',
            homeMadeControl:
                '<{{name}}> is made interactive by hand ({{how}}). Use a lib control (libGameBtn, a cursor-list ' +
                'row, the row menu, the icon grid) instead, so its cursor is the shared one.',
            staleAllowance: STALE_MESSAGE,
        },
    },
    create(context) {
        const services = context.sourceCode.parserServices;
        if (!services?.convertNodeSourceSpanToLoc) return {};
        if (inLib(appPath(context))) return {};
        const problems = [];
        /** Depth of enclosing lib-managed elements. */
        let libDepth = 0;
        const stack = [];
        const add = (node, messageId, data) =>
            problems.push({ loc: services.convertNodeSourceSpanToLoc(node.startSourceSpan), messageId, data });
        return {
            Element(node) {
                const name = String(node.name).toLowerCase();
                const libHost = LIB_HOSTS.some(h => has(node, h));
                stack.push(libHost);
                if (libHost) libDepth++;
                if (name.startsWith('ng-') || name.includes('-')) return;
                if (name === 'button') {
                    if (!LIB_BUTTONS.some(b => has(node, b)) && libDepth === 0) add(node, 'rawButton');
                    return;
                }
                if (name === 'input' && staticValue(node, 'type') === 'range') {
                    if (!has(node, 'libgamerange')) add(node, 'rawRange');
                    return;
                }
                if (name === 'a') {
                    if (!has(node, 'href') && !has(node, 'routerlink')) add(node, 'anchorWithoutHref');
                    return;
                }
                if (NATIVE.has(name) || libDepth > 0) return;
                const how = [];
                if (staticValue(node, 'role') === 'button') how.push('role="button"');
                if (has(node, 'tabindex') && !isFocusTarget(node)) how.push('tabindex');
                if (node.outputs.some(o => o.name === 'click')) how.push('(click)');
                if (how.length) add(node, 'homeMadeControl', { name, how: how.join(', ') });
            },
            'Element:exit'() {
                if (stack.pop()) libDepth--;
            },
            'Program:exit'() {
                reportWithAllowance(context, problems, p => context.report(p));
            },
        };
    },
};
