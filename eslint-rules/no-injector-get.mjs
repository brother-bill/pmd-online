/**
 * `pmd/no-injector-get`: a class says what it depends on.
 *
 * `inject(X)` in a field or a constructor puts a dependency where a reader,
 * and Angular, can see it. `injector.get(X)` inside a method hides it: the
 * class builds without X, and whether X exists is found out when the method
 * runs. It was used here to dodge an import cycle, or to keep a heavy
 * service out of a light class's specs, and both have a plainer answer:
 *
 * - a narrow token with a default that is safe to use, which `app.config.ts`
 *   provides for real (`GAME_CLOCK`, `PARTY_ROSTER`, `RUN_MEAL`, `UI_TEXT`);
 * - a state class with no services in it, read by the light class and
 *   written by the heavy one (`TutorialSkipState`);
 * - the provider function handing one side to the other (`startPmdAuth`).
 *
 * Reported: `<something>injector.get(...)`, by name, under `src/app` outside
 * `shell/` and specs. Three uses remain legitimate and carry a disable
 * comment that says which: a class that exists only after its `import()`
 * resolved, a child injector the file created itself, and a token handed in
 * as a value.
 */
import { relative, sep } from 'node:path';

const BELOW = /(^|\/)src\/app\/(core|shared|features)\//;

function isInjector(node) {
    if (!node) return false;
    if (node.type === 'Identifier') return /injector$/i.test(node.name);
    if (node.type === 'MemberExpression' && !node.computed) return isInjector(node.property);
    if (node.type === 'TSNonNullExpression') return isInjector(node.expression);
    return false;
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'core/, shared/ and features/ declare dependencies with inject(), not injector.get()' },
        messages: {
            injectorGet:
                'injector.get() hides a dependency. Declare it with inject(), behind a narrow token with a safe default if the class must build without it (scripts/restructure/README.md, "Dependencies are declared").',
        },
        schema: [],
    },
    create(context) {
        const file = relative(context.cwd, context.filename).split(sep).join('/');
        if (!BELOW.test(file)) return {};
        return {
            CallExpression(node) {
                const callee = node.callee;
                if (callee.type !== 'MemberExpression' || callee.computed) return;
                if (callee.property.type !== 'Identifier' || callee.property.name !== 'get') return;
                if (isInjector(callee.object)) context.report({ node: callee, messageId: 'injectorGet' });
            },
        };
    },
};
