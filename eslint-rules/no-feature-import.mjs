/**
 * `pmd/no-feature-import` — the platform does not import a feature.
 *
 * `src/app/core` and `src/app/shared` are what every feature builds on;
 * `src/app/features/<name>` holds one feature each (scripts/restructure/
 * README.md). An import from the platform into a feature points the wrong
 * way: it puts the feature in every chunk that loads the platform piece, and
 * it is how the 248-file import cycle of the 2026-11 audit was built.
 *
 * Reported: a static import, `export … from`, or dynamic `import()` in a file
 * under `core/` or `shared/` whose relative specifier resolves under
 * `features/`. Type-only imports count: the dependency is the same.
 *
 * Existing imports are counted in eslint-suppressions.json, which only
 * shrinks. To remove one, move the shared piece down into `core/` or
 * `shared/`, or have the feature hand itself to the platform (a registry, an
 * injection token) instead of being named by it.
 */
import { dirname, posix, relative, sep } from 'node:path';

const PLATFORM = /(^|\/)src\/app\/(core|shared)\//;
const FEATURE = /(^|\/)src\/app\/features\//;

export default {
    meta: {
        type: 'problem',
        docs: { description: 'core/ and shared/ do not import from features/' },
        messages: {
            featureImport:
                'core/ and shared/ do not import a feature ({{target}}). Move the shared piece into core/ or shared/, or have the feature register itself (scripts/restructure/README.md, "Import direction").',
        },
        schema: [],
    },
    create(context) {
        const file = relative(context.cwd, context.filename).split(sep).join('/');
        if (!PLATFORM.test(file)) return {};
        const check = source => {
            if (!source || source.type !== 'Literal' || typeof source.value !== 'string' || !source.value.startsWith('.')) return;
            const target = posix.normalize(posix.join(dirname(file), source.value));
            if (FEATURE.test(target)) context.report({ node: source, messageId: 'featureImport', data: { target: target.replace(/^.*src\/app\//, '') } });
        };
        return {
            ImportDeclaration: node => check(node.source),
            ExportNamedDeclaration: node => check(node.source),
            ExportAllDeclaration: node => check(node.source),
            ImportExpression: node => check(node.source),
        };
    },
};
