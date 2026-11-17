/**
 * `pmd/no-shell-import` — nothing below the shell imports it.
 *
 * `src/app/shell/` is the composition root: the files that know every
 * feature at once and hand them to the platform (the scene catalog's list,
 * the test API's loader). `app.config.ts` and the app component import it.
 * A file under `core/`, `shared/` or `features/` that imports the shell has
 * imported every feature by one step, which is the cycle the shell exists to
 * remove.
 *
 * Reported: a static import, `export … from`, or dynamic `import()` whose
 * relative specifier resolves under `shell/`, type-only included. To use
 * what the shell provides, inject the token or service it fills
 * (`SceneCatalog`, `TEST_API_LOADER`).
 */
import { dirname, posix, relative, sep } from 'node:path';

const BELOW = /(^|\/)src\/app\/(core|shared|features)\//;
const SHELL = /(^|\/)src\/app\/shell\//;

export default {
    meta: {
        type: 'problem',
        docs: { description: 'core/, shared/ and features/ do not import from shell/' },
        messages: {
            shellImport:
                'Nothing below the shell imports it ({{target}}). Inject the token or service the shell fills instead (scripts/restructure/README.md, "Import direction").',
        },
        schema: [],
    },
    create(context) {
        const file = relative(context.cwd, context.filename).split(sep).join('/');
        if (!BELOW.test(file)) return {};
        const check = source => {
            if (!source || source.type !== 'Literal' || typeof source.value !== 'string' || !source.value.startsWith('.')) return;
            const target = posix.normalize(posix.join(dirname(file), source.value));
            if (SHELL.test(target)) context.report({ node: source, messageId: 'shellImport', data: { target: target.replace(/^.*src\/app\//, '') } });
        };
        return {
            ImportDeclaration: node => check(node.source),
            ExportNamedDeclaration: node => check(node.source),
            ExportAllDeclaration: node => check(node.source),
            ImportExpression: node => check(node.source),
        };
    },
};
