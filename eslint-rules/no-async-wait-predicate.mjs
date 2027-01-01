/**
 * `pmd/no-async-wait-predicate` — the predicate of `page.waitForFunction`
 * (and of `waitInPage`, which hands its own on) answers now, never with a
 * Promise.
 *
 * Playwright tests the predicate's return value as it comes back, and a
 * Promise is truthy, so the wait ends on the first poll whatever the Promise
 * resolves to: `waitForFunction(async () => false)` passes (measured on
 * 1.60). Seven waits in e2e/ and scripts/ waited for nothing that way.
 *
 * Reported, by type: a predicate whose return type is, or may be, a Promise
 * (an `async` function, `.then(...)`, a named or imported function too).
 *
 * Reported, by name: a call to a `__pmdTestApi` hook in `PROMISE_HOOKS`
 * inside the predicate. Specs read the hooks through `(window as any)`, so
 * the type of `__pmdTestApi.isQuizCompleted()` is `any` and the first check
 * cannot see it. The list is the hooks that READ something; a new one that
 * answers with a Promise goes on it.
 *
 * The fix: `expect.poll(() => page.evaluate(async () => ...), { timeout })`,
 * which does await, or a hook that answers at once.
 */

/** Hooks that answer with a Promise, as written after `__pmdTestApi.`. */
export const PROMISE_HOOKS = new Set([
    'bagContents', 'campState', 'dailyCycle', 'dailyDigState', 'eventListenerCount', 'exportSave', 'feedableGummis',
    'fishingHeld', 'gardenLedger', 'getBag', 'getMissions', 'getProfile', 'getRoster', 'getRunState', 'getStorage',
    'getStoryFlags', 'getStoryRecord', 'homeDirectory', 'isDungeonCleared', 'isQuizCompleted', 'listRunStates',
    'owedGrants', 'partyConnectivity', 'renderGraph', 'renderJitter', 'rescueThanksJournal', 'storageContents',
    'storageUsage', 'titleNumbers', 'tradeState', 'worldCardToken', 'worldTextPixelGrid', 'worldTextSizes',
    'camp3d.look', 'colosseum3d.look',
    'lakeside.frames', 'lakeside.ground', 'lakeside.look', 'lakeside.modelsSettled', 'lakeside.pieces', 'lakeside.toClient',
]);

/** Which argument is the predicate. */
const PREDICATE_AT = { waitForFunction: 0, waitInPage: 2 };

const API = '__pmdTestApi';

/** The expression under `x as T`, `x!`, `(x)?.y`. */
function bare(node) {
    while (['TSAsExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'ChainExpression'].includes(node.type)) node = node.expression;
    return node;
}

function propertyName(member) {
    if (!member.computed) return member.property.name;
    return member.property.type === 'Literal' ? String(member.property.value) : undefined;
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow a `waitForFunction` predicate that answers with a Promise: it is truthy, so the wait waits for nothing.',
        },
        schema: [],
        messages: {
            asyncPredicate:
                '`{{wait}}` does not test what a Promise resolves to, so this predicate passes whatever it answers. Use `expect.poll(() => page.evaluate(...), { timeout })`, or a predicate that answers at once.',
            promiseHook:
                '`{{api}}.{{hook}}()` answers with a Promise, which `{{wait}}` takes as true whatever it resolves to. Use `expect.poll(() => page.evaluate(...), { timeout })`.',
        },
    },
    create(context) {
        const { sourceCode } = context;
        const services = sourceCode.parserServices;
        if (!services?.program) throw new Error('pmd/no-async-wait-predicate needs type information (projectService).');
        const checker = services.program.getTypeChecker();

        const thenable = type =>
            (type.isUnion() ? type.types : [type]).some(part => checker.getPropertyOfType(part, 'then') !== undefined);
        const answersPromise = node =>
            checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node))
                .getCallSignatures()
                .some(signature => thenable(signature.getReturnType()));

        /** `__pmdTestApi.a.b` as `a.b`, through a `const` that holds part of it; undefined for anything else. */
        function hookPath(raw) {
            const node = bare(raw);
            if (node.type === 'MemberExpression') {
                const name = propertyName(node);
                if (name === API) return '';
                const owner = hookPath(node.object);
                return owner === undefined || name === undefined ? undefined : owner ? `${owner}.${name}` : name;
            }
            if (node.type !== 'Identifier') return undefined;
            for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
                const variable = scope.set.get(node.name);
                if (!variable) continue;
                const held = variable.defs[0]?.node;
                return held?.type === 'VariableDeclarator' && held.id.type === 'Identifier' && held.init ? hookPath(held.init) : undefined;
            }
            return undefined;
        }

        /** The predicate being read, innermost last. */
        const inside = [];

        function predicateOf(node) {
            const callee = bare(node.callee);
            const wait = callee.type === 'MemberExpression' ? propertyName(callee) : callee.type === 'Identifier' ? callee.name : undefined;
            const predicate = Object.hasOwn(PREDICATE_AT, wait ?? '') ? node.arguments[PREDICATE_AT[wait]] : undefined;
            return predicate && { wait, predicate };
        }

        return {
            CallExpression(node) {
                const found = predicateOf(node);
                if (found) {
                    const reported = answersPromise(found.predicate);
                    if (reported) context.report({ node: found.predicate, messageId: 'asyncPredicate', data: { wait: found.wait } });
                    inside.push({ ...found, node, reported });
                    return;
                }
                const around = inside.at(-1);
                if (!around || around.reported) return;
                const [start, end] = around.predicate.range;
                if (node.range[0] < start || node.range[1] > end) return;
                const hook = hookPath(node.callee);
                if (!PROMISE_HOOKS.has(hook)) return;
                context.report({ node, messageId: 'promiseHook', data: { api: API, hook, wait: around.wait } });
            },
            'CallExpression:exit'(node) {
                if (inside.at(-1)?.node === node) inside.pop();
            },
        };
    },
};
