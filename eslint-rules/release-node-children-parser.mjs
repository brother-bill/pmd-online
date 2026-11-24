/**
 * `@typescript-eslint/parser`, except that a linted file's TypeScript node
 * children are let go once ESLint has its tokens.
 *
 * Why: typescript-estree builds the ESTree token list by calling
 * `node.getChildren(sourceFile)` on every node of the file it parses
 * (`convertTokens` in its node-utils). TypeScript memoizes those children,
 * synthetic token and SyntaxList nodes included, in a WeakMap keyed by the
 * SourceFile (`sourceFileToNodeChildren`, src/compiler/factory/nodeChildren.ts).
 * Under the project service the program holds every SourceFile for the whole
 * run, so every token node of every file linted so far stayed reachable to
 * the end. On the spec program (1,700 files) that was ~0.8 GB of the
 * ~3.9 GB live heap at exit, measured with `--trace-gc` on 2026-11-23; a
 * full `tsc` check of the same project, which never calls `getChildren`,
 * builds twice the types in less memory.
 *
 * The cache is a pure memo of the source text: dropping it changes no AST,
 * token, type or finding, and anything that asks for a node's children again
 * (a rule, the next parse of an edited file in an editor) recomputes them.
 * The release is `ts.transferSourceFileChildren(file, {})`, TypeScript's own
 * internal for handing a file's children map to a new SourceFile: handed to a
 * throwaway key, the map is garbage.
 *
 * Each file's map is dropped right after its parse, and again when the next
 * file is parsed, for whatever a rule rebuilt while linting it.
 */
import { createRequire } from 'node:module';
import tseslint from 'typescript-eslint';

const parser = tseslint.parser;

/**
 * The `typescript` module typescript-estree itself loads. The children
 * WeakMap is module state, so releasing through any other copy of TypeScript
 * would quietly release nothing.
 */
function estreeTypeScript() {
    const fromTseslint = createRequire(import.meta.resolve('typescript-eslint'));
    const fromParser = createRequire(fromTseslint.resolve('@typescript-eslint/parser'));
    const fromEstree = createRequire(fromParser.resolve('@typescript-eslint/typescript-estree'));
    return fromEstree('typescript');
}

const ts = estreeTypeScript();

if (typeof ts.transferSourceFileChildren !== 'function') {
    // TypeScript renamed or dropped its internal. Fail loudly rather than lint
    // at the old memory peak: see this file's header for what it releases.
    throw new Error(
        'eslint-rules/release-node-children-parser.mjs: typescript no longer exports transferSourceFileChildren; ' +
            'find the node-children cache in its src/compiler/factory/nodeChildren.ts and release it another way.',
    );
}

/** The SourceFile whose children a rule may have rebuilt since its parse. */
let lastSourceFile = null;

function release(sourceFile) {
    ts.transferSourceFileChildren(sourceFile, {});
}

/** Exposed for the spec: the TypeScript instance the parser releases through. */
export const releaseTypeScript = ts;

export default {
    meta: { name: 'pmd/release-node-children-parser', version: parser.meta?.version ?? '0' },
    parse(code, options) {
        return this.parseForESLint(code, options).ast;
    },
    parseForESLint(code, options) {
        if (lastSourceFile !== null) {
            release(lastSourceFile);
            lastSourceFile = null;
        }
        const result = parser.parseForESLint(code, options);
        const sourceFile = result.services.program ? result.services.esTreeNodeToTSNodeMap.get(result.ast) : undefined;
        if (sourceFile !== undefined && sourceFile.kind === ts.SyntaxKind.SourceFile) {
            release(sourceFile);
            lastSourceFile = sourceFile;
        }
        return result;
    },
};
