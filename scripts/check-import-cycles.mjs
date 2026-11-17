#!/usr/bin/env node
/**
 * Import cycles in src/app. Run from the app root (`pnpm run lint` does).
 *
 *   node scripts/check-import-cycles.mjs            the gate
 *   node scripts/check-import-cycles.mjs --list     print every cycle's files and edges
 *
 * Two graphs, two rules:
 *
 * 1. RUNTIME imports (`import`, `export … from`, and `import()`; type-only
 *    ones left out) have NO cycle. A cycle there is a real ordering hazard,
 *    and the usual ways out of one are a lazy `injector.get()` or an
 *    `import()` used only to dodge the loop. Fix the direction instead: move
 *    the shared piece to a file both sides import, have the lower layer
 *    expose a method the upper one calls, or register through the shell
 *    (`src/app/shell/`). Dynamic imports count: a chunk that statically
 *    imports the file that loads it is the same loop with a delay in it.
 *
 * 2. ALL imports, type-only included: the number of files caught in a cycle
 *    may only go down (`TYPE_CYCLE_FILES`). A type cycle cannot break at
 *    run time, but it means two files cannot be read or moved apart. Lower
 *    the number when you untangle some; never raise it.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

/** Files in an all-imports cycle today. Only ever lowered. */
const TYPE_CYCLE_FILES = 133;

const ROOT = resolve('src/app');
const LIST = process.argv.includes('--list');

function sourceFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(path);
        return /\.ts$/.test(entry.name) && !/\.(spec|d)\.ts$/.test(entry.name) ? [path] : [];
    });
}

const files = sourceFiles(ROOT);
const known = new Set(files);

function target(from, specifier) {
    if (!specifier.startsWith('.')) return null;
    const base = resolve(dirname(from), specifier);
    return [`${base}.ts`, join(base, 'index.ts'), base].find(candidate => known.has(candidate)) ?? null;
}

/** Every import of `file`, as `{ to, typeOnly }`. */
function importsOf(file) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
    const found = [];
    const add = (specifier, typeOnly) => {
        const to = target(file, specifier);
        if (to) found.push({ to, typeOnly });
    };
    const visit = node => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const clause = node.importClause;
            const named = clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : null;
            const typeOnly = !!clause && (clause.isTypeOnly ||
                (!clause.name && !!named?.length && named.every(element => element.isTypeOnly)));
            add(node.moduleSpecifier.text, typeOnly);
        } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            add(node.moduleSpecifier.text, node.isTypeOnly);
        } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword &&
            node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
            add(node.arguments[0].text, false);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

const imports = new Map(files.map(file => [file, importsOf(file)]));

/** Strongly connected components of more than one file (Tarjan, iterative). */
function cycles(includeTypes) {
    const edges = new Map(files.map(file => [
        file,
        [...new Set(imports.get(file).filter(edge => includeTypes || !edge.typeOnly).map(edge => edge.to))],
    ]));
    const index = new Map(), low = new Map(), onStack = new Set(), stack = [], found = [];
    let next = 0;
    const enter = file => {
        index.set(file, next); low.set(file, next); next += 1;
        stack.push(file); onStack.add(file);
    };
    for (const start of files) {
        if (index.has(start)) continue;
        const work = [[start, 0]];
        enter(start);
        while (work.length) {
            const frame = work[work.length - 1];
            const [file, at] = frame;
            const out = edges.get(file);
            if (at < out.length) {
                frame[1] += 1;
                const to = out[at];
                if (!index.has(to)) { enter(to); work.push([to, 0]); }
                else if (onStack.has(to)) low.set(file, Math.min(low.get(file), index.get(to)));
                continue;
            }
            work.pop();
            if (work.length) {
                const parent = work[work.length - 1][0];
                low.set(parent, Math.min(low.get(parent), low.get(file)));
            }
            if (low.get(file) !== index.get(file)) continue;
            const component = [];
            let member;
            do { member = stack.pop(); onStack.delete(member); component.push(member); } while (member !== file);
            if (component.length > 1) found.push(component);
        }
    }
    return { found: found.sort((a, b) => b.length - a.length), edges };
}

const name = file => relative(ROOT, file);

function print({ found, edges }) {
    for (const component of found) {
        const inside = new Set(component);
        console.log(`\n  cycle of ${component.length} files`);
        if (component.length > 12 && !LIST) {
            console.log('    (run with --list for its files)');
            continue;
        }
        for (const file of component) {
            for (const to of edges.get(file)) if (inside.has(to)) console.log(`    ${name(file)} -> ${name(to)}`);
        }
    }
}

const runtime = cycles(false);
const all = cycles(true);
const typeFiles = all.found.reduce((sum, component) => sum + component.length, 0);
let failed = false;

if (runtime.found.length) {
    failed = true;
    console.error(`import cycles: ${runtime.found.length} RUNTIME cycle(s) in src/app. There must be none.`);
    print(runtime);
    console.error('\nFix the direction (see the header of scripts/check-import-cycles.mjs); do not defer the import or the injection.');
}
if (typeFiles > TYPE_CYCLE_FILES) {
    failed = true;
    console.error(`import cycles: ${typeFiles} files are in a cycle once type imports count; the ceiling is ${TYPE_CYCLE_FILES}.`);
    if (LIST) print(all);
    else console.error('Run with --list to see them. Move the shared type to a file both sides import.');
} else if (typeFiles < TYPE_CYCLE_FILES) {
    failed = true;
    console.error(`import cycles: down to ${typeFiles} files in a type cycle. Lower TYPE_CYCLE_FILES in scripts/check-import-cycles.mjs to ${typeFiles}.`);
}
if (LIST && !failed) print(all);
if (failed) process.exit(1);
console.log(`import cycles: none at run time; ${typeFiles} files in type-only cycles (ceiling ${TYPE_CYCLE_FILES}).`);
