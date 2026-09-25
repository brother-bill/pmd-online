/**
 * `pmd/no-global-phaser` — Phaser is a module, never a global (doc 47, P4-0).
 *
 * Phaser 3's `browser` entry is the UMD build, and that build happens to run
 * `global.Phaser = Phaser`; `types/phaser.d.ts` declares a matching global
 * `namespace Phaser`. So a file that says `Phaser.Scenes.Events.SHUTDOWN`
 * without importing anything type-checks AND runs — until the bundle stops
 * being UMD. Phaser 4's ESM build sets no global, and neither would any other
 * packaging change; on 2026-09-24 eleven files did this in 36 places, among
 * them `BaseScene.init`, so every scene would have thrown on its first frame
 * with `tsc` silent throughout.
 *
 * Reported:
 * - a VALUE use of `Phaser` in a file with no `Phaser` binding of its own
 *   (the name falls through to the global scope);
 * - `window.Phaser` / `globalThis.Phaser` / `self.Phaser`, however cast;
 * - `vi.stubGlobal('Phaser', …)` — a stub nothing reads once the code under
 *   test imports its Phaser, so it only hides what the module mock lacks.
 *
 * Not reported: type positions (`scene: Phaser.Scene`, `typeof Phaser.X` in
 * an annotation). The d.ts namespace is erased at compile time, so ~70 files
 * that name Phaser only as a type are harmless and stay as they are.
 *
 * Fix: `import Phaser from 'phaser';` — or `import type Phaser from 'phaser';`
 * when every use is a type (tsc then rejects a value use with TS1361).
 */

const GLOBAL_OBJECTS = new Set(['window', 'globalThis', 'self']);

/** Strips `as`/`!`/`satisfies` wrappers: `(globalThis as X).Phaser`. */
function unwrap(node) {
    let current = node;
    while (
        current.type === 'TSAsExpression' ||
        current.type === 'TSNonNullExpression' ||
        current.type === 'TSSatisfiesExpression' ||
        current.type === 'TSTypeAssertion'
    ) {
        current = current.expression;
    }
    return current;
}

function propertyName(member) {
    if (!member.computed && member.property.type === 'Identifier') return member.property.name;
    if (member.computed && member.property.type === 'Literal') return member.property.value;
    return undefined;
}

/** True when `node` sits inside a type annotation (`typeof Phaser.X`). */
function inTypePosition(node) {
    for (let current = node.parent; current; current = current.parent) {
        if (current.type === 'TSTypeQuery' || current.type === 'TSTypeReference') return true;
    }
    return false;
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description:
                'Disallow the global `Phaser` (the UMD side effect Phaser 4 removes); import it from `phaser`.',
        },
        schema: [],
        messages: {
            bareGlobal:
                '`Phaser` here is the UMD global, which Phaser 4 (and any ESM build) never sets. Add `import Phaser from \'phaser\';`.',
            globalProperty:
                '`{{object}}.Phaser` is the UMD global, which Phaser 4 (and any ESM build) never sets. Import Phaser from \'phaser\' instead.',
            stubGlobal:
                "No code reads a global `Phaser`, so stubbing one proves nothing. Put what the subject needs on the 'phaser' module mock (phaserModuleMock).",
        },
    },
    create(context) {
        const sourceCode = context.sourceCode;
        return {
            MemberExpression(node) {
                if (propertyName(node) !== 'Phaser') return;
                const object = unwrap(node.object);
                if (object.type === 'Identifier' && GLOBAL_OBJECTS.has(object.name)) {
                    context.report({ node, messageId: 'globalProperty', data: { object: object.name } });
                }
            },
            CallExpression(node) {
                const callee = node.callee;
                const [first] = node.arguments;
                if (
                    callee.type === 'MemberExpression' &&
                    propertyName(callee) === 'stubGlobal' &&
                    first?.type === 'Literal' &&
                    first.value === 'Phaser'
                ) {
                    context.report({ node, messageId: 'stubGlobal' });
                }
            },
            'Program:exit'(program) {
                const globalScope = sourceCode.getScope(program);
                for (const reference of globalScope.through) {
                    if (reference.identifier.name !== 'Phaser') continue;
                    // typescript-eslint marks each reference; plain espree
                    // references carry neither flag and are always values.
                    if (reference.isTypeReference && !reference.isValueReference) continue;
                    if (inTypePosition(reference.identifier)) continue;
                    context.report({ node: reference.identifier, messageId: 'bareGlobal' });
                }
            },
        };
    },
};
