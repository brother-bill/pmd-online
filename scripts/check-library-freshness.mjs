#!/usr/bin/env node
/**
 * Read-only shared-library guard. Run from any cwd:
 *   node /path/to/scripts/check-library-freshness.mjs --consumer apps/api-time
 *   node scripts/check-library-freshness.mjs --package @singularity/contracts
 *   node scripts/check-library-freshness.mjs --generated-only
 *   node scripts/check-library-freshness.mjs --generated-only --sdk
 *   node scripts/check-library-freshness.mjs --all
 *
 * Consumer mode checks typecheck inputs; --runtime requires compiled exports too.
 * Existing output is always checked, even for consumers mapped to source.
 * --all checks existing output only (suitable for pre-push).
 *
 * Content only, never timestamps. Compiled output is verified against its build
 * receipt (library-build-receipt.mjs): the sha256 of every compiler input, every
 * output file, each upstream library's receipt and the toolchain pins, written
 * by the library's own `build` script. A relocated checkout, a fresh clone or a
 * Turbo cache replay therefore passes however old its files look; output whose
 * inputs, files or toolchain no longer match fails, and so does output with no
 * receipt (it was not produced by a sealed build). Recovery is an ordinary
 * `turbo run build`: a changed input changes the Turbo hash, so it recompiles,
 * and an unchanged one replays output whose receipt still verifies.
 * Contracts' generated sources are checked by content too: every OpenAPI
 * document documents.yaml registers with a zod source is re-emitted from its
 * definitions in memory and must equal the committed bytes, and the CONTRACTS_HASH
 * stamp (libs/contracts/scripts/contracts-hash.mjs, a build output) must exist
 * and match the document. The Angular SDK, also a build output, must match its
 * provenance manifest (libs/contracts/scripts/generated-provenance.mjs) where it
 * is required (--sdk, --package @singularity/contracts, a consumer that imports
 * @singularity/contracts/angular) and wherever it exists; a checkout that has
 * not generated it and does not consume it passes without it
 * (libs/contracts/docs/derived-files.md).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_LIBRARIES, receiptTargets, verifyReceipt, workspaceDirectories } from './library-build-receipt.mjs';

/**
 * Contracts' own provenance and CONTRACTS_HASH helpers, loaded only when a check
 * reaches @singularity/contracts' generated sources: a consumer that does not
 * depend on contracts (pmd-world) runs the guard in an image holding neither
 * file. Synchronous require(esm), so checkFreshness stays synchronous.
 * scripts/dockerfile-freshness-guard.test.mjs reads these specifiers.
 */
export const CONTRACTS_HELPERS = ['../libs/contracts/scripts/generated-provenance.mjs', '../libs/contracts/scripts/contracts-hash.mjs'];
const require = createRequire(import.meta.url);
const contractsHelpers = () => Object.assign({}, ...CONTRACTS_HELPERS.map(specifier => require(specifier)));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The stamp's recovery: it is written from the committed document, no generation. */
export const CONTRACTS_HASH_COMMAND = 'node libs/contracts/scripts/contracts-hash.mjs';
const SKIP = new Set(['node_modules', 'dist', 'dist-worker', '.test-dist', 'coverage', '.git', '.turbo', '.angular', 'test', 'tests', '__tests__']);
const isTest = path => /(?:\.spec|\.test)\.[^.]+$|(?:^|\/)tsconfig\.(?:spec|test)\.json$|(?:^|\/)(?:vitest|playwright|eslint)\./.test(path);
const slash = path => path.split(sep).join('/');

function files(directory, includeTests = false) {
    if (!existsSync(directory)) return [];
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return SKIP.has(entry.name) && !(includeTests && ['test', 'tests', '__tests__'].includes(entry.name)) ? [] : files(path, includeTests);
        return entry.isFile() && (includeTests || !isTest(slash(path))) ? [path] : [];
    }).sort();
}

// Preserve quoted strings (including URLs) while removing JSONC comments.
function json(path) {
    return JSON.parse(readFileSync(path, 'utf8')
        .replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, token => token.startsWith('"') ? token : '')
        .replace(/"(?:\\.|[^"\\])*"|,\s*(?=[}\]])/g, token => token.startsWith('"') ? token : ''));
}

function exportPaths(value) {
    if (typeof value === 'string') return [value];
    if (!value || typeof value !== 'object') return [];
    return Object.values(value).flatMap(exportPaths);
}

/**
 * Every compiled output the build receipts know (receiptTargets: the Node builds
 * and each library with a root ng-package.json), with the entrypoints a consumer
 * resolves, then the contracts generated sources. Needs no dist.
 */
export function libraryTargets(root = ROOT) {
    root = resolve(root);
    return [...compiledTargets(root), ...generatedTargets(root)];
}

function compiledTargets(root) {
    const targets = [];
    if (!existsSync(join(root, 'libs'))) return targets;
    // Not strict: the Angular SDK is a build output (generated/ is not
    // committed), so a checkout that has not generated it has no SDK package to
    // inventory. Its absence is the `sdk` generated target's to report, where
    // the SDK is required.
    for (const receipt of receiptTargets(root)) {
        const directory = join(root, receipt.directory);
        const output = join(root, receipt.output);
        const pkg = json(join(directory, 'package.json'));
        let required, imports;
        // The libraries receiptTargets() compiles with tsc; the others are ng-packagr builds.
        if (NODE_LIBRARIES.includes(pkg.name)) {
            const exports = Object.entries(pkg.exports ?? { '.': { types: pkg.types, default: pkg.main } });
            const relevant = exports.map(([key, value]) => [key, exportPaths(value).map(path => resolve(directory, path))
                .filter(path => path.startsWith(output + sep))]).filter(([, paths]) => paths.length);
            const sources = files(join(directory, 'src')).filter(path => path.endsWith('.ts') && !path.endsWith('.d.ts'));
            const emitted = output === join(directory, 'dist') ? sources.flatMap(path => {
                const base = pkg.name === '@singularity/contracts' ? directory : join(directory, 'src');
                const stem = relative(base, path).slice(0, -3);
                return [join(output, stem + '.d.ts'), join(output, stem + '.js')];
            }) : [];
            required = [...relevant.flatMap(([, paths]) => paths), ...emitted];
            imports = relevant.map(([key]) => key === '.' ? pkg.name : pkg.name + key.slice(1));
        } else {
            const file = pkg.name.replace(/^@/, '').replaceAll('/', '-');
            const metadata = join(output, 'package.json');
            const built = existsSync(metadata) ? json(metadata) : undefined;
            required = [metadata, ...(built
                ? exportPaths(built.exports ?? { types: built.types ?? built.typings, module: built.module, main: built.main })
                    .filter(path => /\.(?:[cm]?js|d\.ts)$/.test(path)).map(path => resolve(output, path))
                : [join(output, 'types', `${file}.d.ts`), join(output, 'fesm2022', `${file}.mjs`)])];
            imports = [pkg.name];
        }
        targets.push({ package: pkg.name, directory, output, receipt, required, imports,
            command: `pnpm exec turbo run build --filter=${pkg.name}`, kind: 'compiled' });
    }
    return targets;
}

/**
 * Contracts' generated files, as two targets. `documents`: every registered zod
 * document (committed, re-emitted and compared) and the CONTRACTS_HASH stamp
 * (a build output written from the committed document). `sdk`: the Angular
 * client and its provenance manifest, a build output that needs Java
 * (libs/contracts/docs/derived-files.md). The documents are required wherever
 * contracts is checked; the SDK only where it is consumed, or asked for with
 * --sdk, and is otherwise checked when it exists.
 */
function generatedTargets(root) {
    const targets = [];
    const contracts = join(root, 'libs', 'contracts');
    if (existsSync(join(contracts, 'package.json'))) {
        targets.push({ package: '@singularity/contracts', part: 'documents', directory: contracts, output: join(contracts, 'openapi'),
            required: [join(contracts, 'openapi', 'bundled.yaml')], imports: ['@singularity/contracts'], kind: 'generated',
            command: 'pnpm run generate:contracts' });
        const output = join(contracts, 'generated');
        targets.push({ package: '@singularity/contracts', part: 'sdk', directory: contracts, output,
            required: [join(output, 'angular/index.ts')], imports: ['@singularity/contracts/angular'], kind: 'generated',
            command: 'pnpm run generate:contracts' });
    }
    return targets;
}

/**
 * Whether contracts' generated/ holds a generation: any file outside a compiled
 * `dist/` (or a `node_modules/`). Before #1707 the SDK was committed and only
 * its ng-packagr output was ignored, so a checkout that built the SDK and then
 * pulled #1707 keeps `generated/angular/dist` and empty directories while git
 * removes everything else, `.provenance.json` included. That tree is no
 * generation, the same as an absent directory: required, it fails as missing
 * (`pnpm run generate:contracts`); otherwise it is skipped. Anything else
 * there (a manifest without its outputs, outputs without a manifest) is a
 * partial generation and is checked, so it fails closed.
 */
function holdsGeneration(directory) {
    if (!existsSync(directory)) return false;
    return readdirSync(directory, { withFileTypes: true }).some(entry => !entry.isDirectory()
        || (!['dist', 'node_modules'].includes(entry.name) && holdsGeneration(join(directory, entry.name))));
}

function consumerPaths(root, consumer) {
    if (existsSync(resolve(root, consumer, 'package.json'))) return resolve(root, consumer);
    for (const directory of workspaceDirectories(root)) {
        const path = join(root, directory, 'package.json');
        if (json(path).name === consumer) return dirname(path);
    }
    throw new Error(`Unknown consumer: ${consumer}`);
}

/**
 * Keep raw paths until the full extends chain is applied: TypeScript replaces
 * paths as a whole, while baseUrl is inherited independently. Without baseUrl,
 * paths are relative to the config declaring them (TypeScript's pathsBasePath).
 * @returns {{ paths?: Record<string, string[]>, pathsBasePath?: string, baseUrl?: string }}
 */
function pathOptions(config, seen = new Set()) {
    if (!existsSync(config) || seen.has(config)) return {};
    seen.add(config);
    const data = json(config);
    let inherited = {};
    for (const base of [data.extends ?? []].flat()) {
        if (!base.startsWith('.')) continue;
        let path = resolve(dirname(config), base);
        if (!path.endsWith('.json')) path += '.json';
        inherited = { ...inherited, ...pathOptions(path, seen) };
    }
    seen.delete(config);
    const options = data.compilerOptions ?? {};
    return {
        ...inherited,
        ...(options.baseUrl !== undefined ? { baseUrl: resolve(dirname(config), options.baseUrl) } : {}),
        ...(options.paths !== undefined ? { paths: options.paths, pathsBasePath: dirname(config) } : {}),
    };
}

function pathMappings(config) {
    const options = pathOptions(config);
    const base = options.baseUrl ?? options.pathsBasePath;
    return Object.fromEntries(Object.entries(options.paths ?? {}).map(([key, paths]) => [key, paths.map(path => resolve(base, path))]));
}

// Scan module specifiers, not every available paths alias. Tokenizing first keeps
// comments and ordinary strings containing import examples out of the graph.
function usedImports(directory, includeTests) {
    const imports = new Set();
    for (const path of files(directory, includeTests).filter(path => /\.(?:[cm]?[jt]sx?)$/.test(path))) {
        const tokens = readFileSync(path, 'utf8').match(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\w$]+|[^\s]/g) ?? [];
        const code = tokens.filter(token => !token.startsWith('//') && !token.startsWith('/*'));
        for (let index = 0; index < code.length; index++) {
            const token = code[index];
            if (!/^['"]/.test(token)) continue;
            const previous = code[index - 1];
            if (previous === 'from' || previous === 'import'
                || (previous === '(' && ['import', 'require'].includes(code[index - 2]))) {
                imports.add(token.slice(1, -1));
            }
        }
    }
    return imports;
}

function mappedPaths(mappings, name) {
    if (mappings[name]) return mappings[name];
    const key = Object.keys(mappings).filter(key => {
        const [prefix, suffix] = key.split('*');
        return suffix !== undefined && name.startsWith(prefix) && name.endsWith(suffix);
    }).sort((a, b) => b.indexOf('*') - a.indexOf('*') || b.length - a.length)[0];
    if (!key) return undefined;
    const [prefix, suffix] = key.split('*');
    const matched = name.slice(prefix.length, name.length - suffix.length);
    return mappings[key].map(path => path.replace('*', matched));
}

function workspacePackages(root) {
    const packages = new Map();
    for (const directory of workspaceDirectories(root)) {
        const path = join(root, directory);
        const pkg = json(join(path, 'package.json'));
        if (pkg.name) packages.set(pkg.name, { directory: path, pkg });
    }
    return packages;
}

/**
 * A receipt diagnostic in the guard's `<reason> <kind> output: <path>` terms.
 * The receipt itself and the files under the output keep the receipt's reason
 * (missing, invalid, changed, extra); a compiler input, upstream receipt or
 * toolchain pin that moved since the build makes the whole output `stale`.
 * A Turbo cache replay rewrites every cached file but deletes none, so an
 * extra file's recovery removes the output first.
 */
function receiptDiagnostic(root, target, item) {
    const directory = slash(relative(root, target.directory));
    const output = slash(relative(root, target.output));
    if (item.scope === 'receipt') {
        return { reason: item.reason, output: item.path, input: directory,
            message: item.reason === 'missing' ? 'No build receipt: this output was not written by the library\'s build script' : item.message };
    }
    if (item.scope === 'output') {
        return { reason: item.reason, output: item.path, input: target.receipt.receipt,
            ...(item.reason === 'extra' ? { command: `rm -rf ${output} && ${target.command}` } : {}),
            ...(item.message ? { message: item.message } : { message: `${item.reason === 'extra' ? 'Not in' : item.reason === 'missing' ? 'Listed in' : 'Content differs from'} the build receipt` }) };
    }
    const input = item.scope === 'toolchain' ? `${item.path} (${item.name})` : item.path;
    const what = item.scope === 'dependency' ? 'Upstream library receipt' : item.scope === 'toolchain' ? 'Toolchain pin' : 'Compiler input';
    const detail = item.scope === 'toolchain' && item.reason === 'changed' ? ` (built with ${item.expected}, now ${item.actual})`
        : item.message ? `: ${item.message}` : '';
    return { reason: item.reason === 'invalid' ? 'invalid' : 'stale', output, input,
        message: `${what} ${item.reason === 'extra' ? 'added' : item.reason} since the build${detail}` };
}

/**
 * Return diagnostics; no installs, generation, builds, writes, or git commands.
 * `generatedOnly` checks contracts' documents and stamp, and the Angular SDK
 * when it exists; `sdk` requires the SDK (alone, or with `generatedOnly`).
 * @param {{ root?: string, consumer?: string, package?: string, generatedOnly?: boolean,
 * sdk?: boolean, all?: boolean, runtime?: boolean, tsconfig?: string }} [options]
 */
export function checkFreshness({ root = ROOT, consumer, package: packageName, generatedOnly = false, sdk = false, all = false, runtime = false, tsconfig = 'tsconfig.json' } = {}) {
    root = resolve(root);
    if (!all && !consumer && !packageName && !generatedOnly && !sdk) throw new Error('Select --all, --consumer, --package, --generated-only, or --sdk');
    let targets = generatedTargets(root);
    if (!generatedOnly && !sdk) {
        try { targets = [...compiledTargets(root), ...targets]; }
        catch (error) {
            // The inventory reads committed build configuration, the generated
            // Angular SDK's ng-package.json included: missing generation is the
            // cause to report, with its recovery.
            const generated = checkFreshness({ root, generatedOnly: true });
            if (generated.length) return generated;
            throw error;
        }
    }
    if (packageName && !targets.some(target => target.package === packageName)) throw new Error(`Unknown library package: ${packageName}`);
    // Each consumed package records only declared entrypoints and used imports.
    // Workspace graph traversal must also include packages with no guard target.
    const dependencies = new Map();
    let mappings = {};
    if (consumer) {
        const directory = consumerPaths(root, consumer);
        const packages = workspacePackages(root);
        const queue = [];
        // A library's own compiled output is what its build is about to write,
        // never something it consumes: a self-specifier (a test, a doc comment)
        // would make the guard in its build script refuse every rebuild.
        const own = json(join(directory, 'package.json')).name;
        const add = (name, specifier = name) => {
            if (name === own) return;
            if (!dependencies.has(name)) { dependencies.set(name, new Set()); queue.push(name); }
            dependencies.get(name).add(specifier);
        };
        mappings = pathMappings(resolve(directory, tsconfig));
        const collect = (path, pkg, direct = false) => {
            // --runtime asks what the compiled program loads. A devDependency
            // that only specs import is not part of it, so neither its
            // declaration nor a spec's import requires its compiled output; an
            // import from non-test source still does.
            const tests = direct && !runtime;
            for (const name of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies,
                ...pkg.optionalDependencies, ...(tests ? pkg.devDependencies : {}) })) add(name);
            for (const specifier of usedImports(path, tests)) {
                const paths = mappedPaths(mappings, specifier);
                for (const [name, workspace] of packages) {
                    if (specifier === name || specifier.startsWith(name + '/')
                        || paths?.some(path => path.startsWith(workspace.directory + sep)
                            || targets.some(target => target.package === name && path.startsWith(target.output + sep)))) {
                        add(name, specifier);
                    }
                }
            }
        };
        collect(directory, json(join(directory, 'package.json')), true);
        for (const name of queue) {
            const workspace = packages.get(name);
            if (workspace) collect(workspace.directory, workspace.pkg);
        }
    }
    const diagnostics = [];
    // Whether the consumer resolves into this target's output: by a path
    // mapping, or by the package export its imports name.
    const consumes = target => [...(dependencies.get(target.package) ?? [])].some(name => {
                const paths = mappedPaths(mappings, name);
                if (paths) return paths.some(path => path.startsWith(target.output + sep));
                // Package resolution uses only the declared or imported entrypoint.
                const pkg = json(join(target.directory, 'package.json'));
                const key = name === target.package ? '.' : '.' + name.slice(target.package.length);
                return exportPaths(pkg.exports?.[key] ?? (key === '.' ? { types: pkg.types, main: pkg.main } : undefined))
                    .some(path => resolve(target.directory, path).startsWith(target.output + sep));
            });
    for (const target of targets) {
        if ((generatedOnly || sdk) && target.kind !== 'generated') continue;
        if (sdk && !generatedOnly && target.part === 'documents') continue;
        const selected = packageName === target.package || (consumer && dependencies.has(target.package));
        // The documents and the stamp wherever contracts is checked; the SDK
        // only where it is asked for or consumed (an import of
        // @singularity/contracts/angular, or a path mapped into generated/).
        const required = target.part === 'documents' ? generatedOnly || (!all && selected)
            : target.part === 'sdk' ? sdk || (!generatedOnly && !all && selected && (packageName === target.package || consumes(target)))
            : !all && selected && (packageName || runtime || consumes(target));
        if (!all && !selected && !generatedOnly && !sdk) continue;
        if (!required && !(target.part === 'sdk' ? holdsGeneration(target.output) : existsSync(target.output))) continue;
        if (target.kind === 'generated') {
            const { compare, contractsHashDiagnostics, documentDiagnostics, PROVENANCE_PATH, REQUIRED_OUTPUTS } = contractsHelpers();
            if (target.part === 'documents') {
                // Every registered zod document, against the one its definitions emit now.
                for (const item of documentDiagnostics(root)) {
                    diagnostics.push({ kind: target.kind, package: target.package, reason: item.reason, input: item.source,
                        output: item.path, command: target.command, message: item.message });
                }
                // The CONTRACTS_HASH stamp, a build output written from the
                // committed document: api-time and the frontends compare it at
                // runtime. Writing it needs no generation.
                for (const item of contractsHashDiagnostics(root)) {
                    diagnostics.push({ kind: target.kind, package: target.package, command: CONTRACTS_HASH_COMMAND, ...item });
                }
                continue;
            }
            // The Angular SDK, against its manifest.
            const provenance = compare(root);
            // An absent/invalid manifest must not hide missing required output.
            for (const path of REQUIRED_OUTPUTS) {
                if (!existsSync(resolve(root, path)) && !provenance.some(item => item.scope === 'outputs' && item.path === path)) {
                    provenance.push({ scope: 'outputs', reason: 'missing', path });
                }
            }
            for (const item of provenance) {
                diagnostics.push({ kind: target.kind, package: target.package, reason: item.reason,
                    input: item.scope === 'inputs' ? item.path : PROVENANCE_PATH,
                    output: item.scope === 'outputs' || item.scope === 'manifest' ? item.path : slash(relative(root, target.output)),
                    command: target.command, message: item.message });
            }
            continue;
        }
        const found = [];
        for (const output of target.required) {
            if (!existsSync(output)) found.push({ reason: 'missing', output: slash(relative(root, output)), input: slash(relative(root, target.directory)) });
        }
        for (const item of verifyReceipt(root, target.receipt)) found.push(receiptDiagnostic(root, target, item));
        // A required entrypoint the receipt also lists is reported once.
        const seen = new Set();
        for (const item of found) {
            const key = `${item.reason}\0${item.output}`;
            if (seen.has(key)) continue;
            seen.add(key);
            diagnostics.push({ kind: target.kind, package: target.package, command: target.command, ...item });
        }
    }
    return diagnostics;
}

export function formatDiagnostics(diagnostics) {
    return diagnostics.map(item => `${item.reason} ${item.kind} output: ${item.output}\nInput: ${item.input}${item.message ? `\nDetail: ${item.message}` : ''}\nRecovery (from repository root): ${item.command}`).join('\n\n');
}

export function main(argv = process.argv.slice(2)) {
    const options = {};
    for (let index = 0; index < argv.length; index++) {
        const flag = argv[index];
        if (['--all', '--runtime', '--generated-only', '--sdk'].includes(flag)) options[flag === '--generated-only' ? 'generatedOnly' : flag.slice(2)] = true;
        else if (['--root', '--consumer', '--package', '--tsconfig'].includes(flag)) {
            if (!argv[index + 1] || argv[index + 1].startsWith('--')) throw new Error(`Missing value for ${flag}`);
            options[flag.slice(2)] = argv[++index];
        } else throw new Error(`Unknown option: ${flag}`);
    }
    const diagnostics = checkFreshness(options);
    if (diagnostics.length) console.error(formatDiagnostics(diagnostics));
    else console.info('Shared-library freshness checks passed.');
    return diagnostics.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try { process.exitCode = main(); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
}
