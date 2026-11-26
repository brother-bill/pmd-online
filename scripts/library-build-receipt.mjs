#!/usr/bin/env node
/**
 * Build receipts (version 1) for compiled shared libraries. Run from any cwd:
 *   node scripts/library-build-receipt.mjs build --package <name> [--output <path>] -- <command…>
 *   node scripts/library-build-receipt.mjs verify --package <name> [--output <path>]
 *
 * --output (repository-relative) selects one of a package's compiled outputs,
 * for a package whose build compiles several in separate steps (contracts).
 *
 * `<output>/.build-receipt.json` records the sha256 of every file its compiler
 * reads (inputs), of every file under the output (outputs), of the receipt of
 * each workspace library compiled against its dist (dependencies), and the
 * lockfile-resolved compiler versions with the packageManager and .nvmrc pins
 * (toolchain). Content only: no timestamps, absolute paths or running Node
 * version, so a relocated checkout or a restored Turbo cache still verifies.
 *
 * Inputs are an explicit list derived from the build script, its tsconfig
 * extends chain and ng-package.json, never the whole package directory: every
 * input must also be in the build task's Turbo hash (a file under the package,
 * or a root global dependency), or a valid cache hit would be rejected. So must
 * the toolchain pins: .nvmrc is a global dependency, and each library build task
 * names the root package.json (packageManager), which Turbo does not hash
 * itself. library-build-receipts.turbo.test.mjs checks both against Turbo.
 *
 * Read-only apart from `build` and sealReceipts(): no git, no network, no
 * installs. Symlinks are refused, including ancestor directories (as
 * generated-provenance.mjs does).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, parseDocument } from 'yaml';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const RECEIPT_NAME = '.build-receipt.json';
// The libraries libraryTargets() treats as Node builds, by package name (a
// library's directory can move into a group); any other library is compiled
// only when it has an ng-package.json at its root.
export const NODE_LIBRARIES = ['@singularity/contracts', '@singularity/pmd-contracts', '@singularity/pmd-capture',
    '@singularity/http-contract', '@singularity/auth-contract'];
const TOOLS = { tsc: ['typescript'], 'ng-packagr': ['@angular/compiler-cli', 'ng-packagr', 'typescript'] };
const SKIP = new Set(['node_modules', 'dist', '.test-dist', 'coverage', '.git', '.turbo', '.angular']);
// ng-packagr's own tsconfig.ngc.json, used when its CLI is given no -c.
const NG_PACKAGR_EXCLUDE = ['node_modules', 'dist', '**/*.shim.ts', '**/*.spec.ts'];
const TS_SOURCE = /\.[cm]?tsx?$/;
const ANGULAR_RESOURCE = /\.(?:json|html|css|scss|sass|less)$/;
const STYLE = /\.(?:css|scss|sass|less)$/;
const RECEIPT_FIELDS = 'dependencies,inputs,output,outputs,package,toolchain,version';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const byName = (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
const isTest = path => /(?:\.spec|\.test)\.[^./]+$/.test(path) || /(?:^|\/)(?:test|tests|__tests__)\//.test(path);
const canonical = path => typeof path === 'string' && path.length > 0
    && !/[\\:]/.test(path) && !path.startsWith('/')
    && [...path].every(character => character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127)
    && path.split('/').every(part => part && part !== '.' && part !== '..');
const under = (path, directory) => path === directory || path.startsWith(directory + '/');
const located = (base, path) => posix.join(base, path).replace(/\/+$/, '');

export class ReceiptError extends Error {
    constructor(diagnostics) {
        super(formatDiagnostics(diagnostics));
        this.name = 'ReceiptError';
        this.diagnostics = diagnostics;
    }
}

/** Tag an error with the repository-relative path it concerns. */
function at(path, error) {
    error.receiptPath ??= path;
    return error;
}

function safePath(root, path) {
    if (!canonical(path)) throw at(path, new Error(`Noncanonical repository-relative path: ${path}`));
    let absolute = root;
    for (const part of path.split('/')) {
        absolute = join(absolute, part);
        try {
            if (lstatSync(absolute).isSymbolicLink()) throw new Error(`Symlink refused: ${path}`);
        } catch (error) { throw at(path, error); }
    }
    return absolute;
}

function read(root, path) {
    const absolute = safePath(root, path);
    try { return readFileSync(absolute); } catch (error) { throw at(path, error); }
}

function exists(root, path) {
    try { safePath(root, path); return true; } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
    }
}

const isDirectory = (root, path) => exists(root, path) && lstatSync(safePath(root, path)).isDirectory();

// Preserve quoted strings (including URLs) while removing JSONC comments.
function jsonc(root, path) {
    try {
        return JSON.parse(read(root, path).toString()
            .replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, token => token.startsWith('"') ? token : '')
            .replace(/"(?:\\.|[^"\\])*"|,\s*(?=[}\]])/g, token => token.startsWith('"') ? token : ''));
    } catch (error) { throw at(path, error); }
}

/** Files below a repository-relative directory, sorted; symlinks and special files are refused. */
function walk(root, directory, skip = SKIP) {
    const result = [];
    let entries;
    try { entries = readdirSync(safePath(root, directory), { withFileTypes: true }).sort(byName); }
    catch (error) { throw at(directory, error); }
    for (const entry of entries) {
        const path = `${directory}/${entry.name}`;
        if (skip.has(entry.name)) continue;
        if (entry.isSymbolicLink()) throw at(path, new Error(`Symlink refused: ${path}`));
        if (entry.isDirectory()) result.push(...walk(root, path, skip));
        else if (entry.isFile()) result.push(path);
        else throw at(path, new Error(`Not a regular file: ${path}`));
    }
    return result;
}

function globRegex(pattern) {
    let source = '';
    for (let index = 0; index < pattern.length; index++) {
        const character = pattern[index];
        if (character === '*' && pattern[index + 1] === '*') {
            if (pattern[index + 2] === '/') { source += '(?:[^/]+/)*'; index += 2; }
            else { source += '.*'; index += 1; }
        } else if (character === '*') source += '[^/]*';
        else if (character === '?') source += '[^/]';
        else source += character.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${source}$`);
}

/** Files matching a repository-relative glob, walked from its static prefix. */
function glob(root, pattern) {
    const parts = pattern.split('/');
    const wildcard = parts.findIndex(part => /[*?]/.test(part));
    if (wildcard < 0) return isDirectory(root, pattern) ? walk(root, pattern) : exists(root, pattern) ? [pattern] : [];
    const base = parts.slice(0, wildcard).join('/');
    if (!base || !isDirectory(root, base)) return [];
    const regex = globRegex(pattern);
    return walk(root, base).filter(path => regex.test(path));
}

/**
 * Apply a tsconfig and its whole extends chain. include/files/exclude come from
 * the nearest config declaring them, relative to it; TypeScript replaces paths
 * as a whole, while baseUrl is inherited independently.
 */
function loadConfig(root, path, seen = new Set()) {
    if (seen.has(path)) throw at(path, new Error(`Circular tsconfig extends: ${path}`));
    seen.add(path);
    const data = jsonc(root, path);
    const directory = posix.dirname(path);
    let config = { chain: [path] };
    for (const base of [data.extends ?? []].flat()) {
        if (typeof base !== 'string' || !base.startsWith('.')) throw at(path, new Error(`Unsupported tsconfig extends in ${path}: ${base}`));
        const parent = located(directory, base.endsWith('.json') ? base : `${base}.json`);
        const inherited = loadConfig(root, parent, seen);
        config = { ...config, ...inherited, chain: [...config.chain, ...inherited.chain] };
    }
    seen.delete(path);
    const options = data.compilerOptions ?? {};
    for (const key of ['include', 'files', 'exclude']) {
        if (data[key] !== undefined) config[key] = data[key].map(pattern => located(directory, pattern));
    }
    if (options.outDir !== undefined) config.outDir = located(directory, options.outDir);
    if (options.baseUrl !== undefined) config.baseUrl = located(directory, options.baseUrl);
    if (options.paths !== undefined) config.paths = { base: directory, map: options.paths };
    if (options.resolveJsonModule !== undefined) config.resolveJsonModule = options.resolveJsonModule;
    return config;
}

function excluded(patterns, path) {
    const regexes = patterns.map(globRegex);
    const parts = path.split('/');
    return parts.some((_, index) => regexes.some(regex => regex.test(parts.slice(0, index + 1).join('/'))));
}

/** The sources a tsconfig's include/files select, before excludes. */
function configSources(root, config, resource) {
    const sources = [...(config.files ?? [])];
    const include = config.include ?? (config.files ? [] : [`${posix.dirname(config.chain[0])}/**/*`]);
    for (const pattern of include) {
        const last = pattern.split('/').pop();
        const directory = !/[*?]/.test(pattern) && isDirectory(root, pattern);
        const full = directory ? `${pattern}/**/*` : pattern;
        // An extensionless last segment selects TypeScript sources only.
        const explicit = !directory && /\.[^*?]+$/.test(last);
        sources.push(...glob(root, full).filter(path => explicit || TS_SOURCE.test(path)));
        // Component templates and styles, and imported JSON, are compiler inputs too.
        const parts = full.split('/');
        const wildcard = parts.findIndex(part => /[*?]/.test(part));
        const base = parts.slice(0, wildcard).join('/');
        if (resource && wildcard > 0 && isDirectory(root, base)) sources.push(...walk(root, base).filter(path => resource.test(path)));
    }
    return sources;
}

function words(segment) {
    return segment.trim().split(/\s+/).map(word => word.replace(/^(['"])(.*)\1$/, '$2'));
}

/** Compiler invocations reachable from a package script, following `pnpm run`. */
function compilerSteps(root, directory, pkg, script = 'build', seen = new Set()) {
    const command = pkg.scripts?.[script];
    if (typeof command !== 'string' || seen.has(script)) return [];
    seen.add(script);
    return command.split('&&').flatMap(segment => {
        const argv = words(segment);
        const option = (from, ...names) => {
            const index = argv.findIndex((word, position) => position > from && names.includes(word));
            return index < 0 ? undefined : argv[index + 1];
        };
        const run = argv.findIndex((word, index) => word === 'run' && ['pnpm', 'npm', 'yarn'].includes(argv[index - 1]));
        if (run >= 0) return compilerSteps(root, directory, pkg, argv[run + 1], seen);
        const tsc = argv.indexOf('tsc');
        if (tsc >= 0) {
            if (argv.includes('--noEmit') || argv.includes('--build') || argv.includes('-b')) return [];
            return [{ compiler: 'tsc', tsconfig: located(directory, option(tsc, '-p', '--project') ?? 'tsconfig.json') }];
        }
        const packagr = argv.indexOf('ng-packagr');
        if (packagr >= 0) {
            const tsconfig = option(packagr, '-c', '--config');
            return [{ compiler: 'ng-packagr', ngPackage: located(directory, option(packagr, '-p', '--project') ?? 'ng-package.json'),
                tsconfig: tsconfig ? located(directory, tsconfig) : null }];
        }
        const ng = argv.findIndex((word, index) => word === 'ng' && argv[index + 1] === 'build');
        if (ng >= 0) {
            const angularJson = `${directory}/angular.json`;
            const projects = jsonc(root, angularJson).projects ?? {};
            const name = argv.slice(ng + 2).find(word => !word.startsWith('-')) ?? Object.keys(projects)[0];
            const build = projects[name]?.architect?.build;
            if (!build) throw at(angularJson, new Error(`No build target for Angular project ${name}`));
            const configuration = option(ng, '-c', '--configuration') ?? build.defaultConfiguration;
            const options = { ...build.options, ...build.configurations?.[configuration] };
            return [{ compiler: 'ng-packagr', angularJson, ngPackage: located(directory, options.project ?? 'ng-package.json'),
                tsconfig: options.tsConfig ? located(directory, options.tsConfig) : null }];
        }
        return [];
    });
}

/** The subdirectories of a repository-relative directory, sorted; symlinked ones are not followed. */
function subdirectories(root, directory) {
    if (!existsSync(join(root, directory))) return [];
    return readdirSync(join(root, directory), { withFileTypes: true }).filter(entry => entry.isDirectory())
        .sort(byName).map(entry => `${directory}/${entry.name}`);
}

/**
 * The repository's library directories, repository-relative and sorted: each
 * `libs/<name>` holding a package.json, and each `libs/<group>/<name>` of a
 * library group, a `libs/<group>` with no package.json of its own whose
 * subdirectories are the libraries (libs/pmd-shared). A group may be a
 * submodule, so an uninitialised one is an empty directory and lists no
 * library. A library's own subdirectories are never searched (contracts'
 * generated Angular package is not a library). With `unpopulated`, a libs/
 * entry that is neither a library nor a group holding one is listed too, for
 * an inventory reporting what is not checked out.
 * Every tool that discovers libraries reads them from here (or, in
 * nest-library-freshness.cjs, which cannot import it, the same rule).
 */
export function libraryDirectories(root = ROOT, { unpopulated = false } = {}) {
    root = resolve(root);
    const isPackage = directory => existsSync(join(root, directory, 'package.json'));
    return subdirectories(root, 'libs').flatMap(directory => {
        if (isPackage(directory)) return [directory];
        const libraries = subdirectories(root, directory).filter(isPackage);
        return libraries.length || !unpopulated ? libraries : [directory];
    });
}

/**
 * Every workspace package directory, repository-relative: each `apps/<name>`
 * holding a package.json, then libraryDirectories(). `unpopulated` as there.
 */
export function workspaceDirectories(root = ROOT, { unpopulated = false } = {}) {
    root = resolve(root);
    const apps = subdirectories(root, 'apps').filter(directory => unpopulated || existsSync(join(root, directory, 'package.json')));
    return [...apps, ...libraryDirectories(root, { unpopulated })];
}

/**
 * Every compiled library output: the Node builds of NODE_LIBRARIES and each
 * library with a root ng-package.json, as their `build` scripts compile them.
 * Paths are repository-relative.
 */
export function receiptTargets(root = ROOT, { strict = false } = {}) {
    root = realpathSync(resolve(root));
    const targets = [];
    if (!isDirectory(root, 'libs')) return targets;
    for (const directory of libraryDirectories(root)) {
        if (!exists(root, `${directory}/package.json`)) continue;
        const pkg = jsonc(root, `${directory}/package.json`);
        if (!NODE_LIBRARIES.includes(pkg.name) && !exists(root, `${directory}/ng-package.json`)) continue;
        for (const step of compilerSteps(root, directory, pkg)) {
            // A package its generator writes (contracts' Angular client,
            // generated/angular) has no output to seal before generation has
            // run: a clean checkout, or the one generation itself prepares
            // (generate.mjs builds contracts' workspace libraries first). So a
            // receipt operation skips it rather than stopping every receipt in
            // the workspace. The freshness guard asks for `strict`: there a
            // missing generated package is the cause to report.
            if (!strict && step.ngPackage?.startsWith(`${directory}/generated/`) && !exists(root, step.ngPackage)) continue;
            let output;
            if (step.compiler === 'tsc') {
                output = loadConfig(root, step.tsconfig).outDir;
                if (!output) throw at(step.tsconfig, new Error(`tsc build without outDir: ${step.tsconfig}`));
            } else {
                output = located(posix.dirname(step.ngPackage), jsonc(root, step.ngPackage).dest ?? 'dist');
            }
            if (!canonical(output)) throw at(directory, new Error(`Build output outside the repository: ${output}`));
            if (targets.some(target => target.output === output)) continue;
            targets.push({ package: pkg.name, directory, output, receipt: `${output}/${RECEIPT_NAME}`,
                compiler: step.compiler, tsconfig: step.tsconfig, ngPackage: step.ngPackage ?? null, angularJson: step.angularJson ?? null });
        }
    }
    return targets;
}

function workspacePackages(root) {
    const packages = new Map();
    for (const directory of workspaceDirectories(root)) {
        if (!exists(root, `${directory}/package.json`)) continue;
        const name = jsonc(root, `${directory}/package.json`).name;
        if (name) packages.set(name, directory);
    }
    return packages;
}

function exportPaths(value) {
    if (typeof value === 'string') return [value];
    return record(value) ? Object.values(value).flatMap(exportPaths) : [];
}

/**
 * The workspace libraries a target compiles against, from its path mappings and
 * its declared dependencies left to package resolution: those resolving into a
 * compiled output are receipt dependencies, the rest contribute source inputs.
 */
function dependencyPlan(root, target, config, targets) {
    const packages = workspacePackages(root);
    const resolved = [];
    const keys = [];
    if (config?.paths) {
        const base = config.baseUrl ?? config.paths.base;
        for (const [key, values] of Object.entries(config.paths.map)) {
            keys.push(key);
            for (const value of values) resolved.push(located(base, value.split('*')[0]));
        }
    }
    const pkg = jsonc(root, `${target.directory}/package.json`);
    const declared = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies, ...pkg.devDependencies });
    for (const name of declared) {
        const directory = packages.get(name);
        if (!directory || directory === target.directory) continue;
        if (keys.some(key => key === name || key.startsWith(name + '/') || (key.includes('*') && name.startsWith(key.split('*')[0])))) continue;
        const dependency = jsonc(root, `${directory}/package.json`);
        const entry = dependency.exports ?? { types: dependency.types ?? dependency.typings, default: dependency.main };
        resolved.push(...exportPaths(entry).map(path => located(directory, path)));
    }
    const receipts = new Set();
    const sources = new Set();
    for (const path of resolved) {
        if (!canonical(path)) continue;
        const owner = targets.find(item => under(path, item.output));
        if (owner) { if (owner.output !== target.output) receipts.add(owner.receipt); continue; }
        const library = [...packages.values()].find(directory => under(path, directory));
        if (!library || library === target.directory) continue;
        if (!exists(root, path)) { sources.add(path); continue; }
        const directory = isDirectory(root, path) ? path : posix.dirname(path);
        for (const file of walk(root, directory)) if ((TS_SOURCE.test(file) || ANGULAR_RESOURCE.test(file)) && !isTest(file)) sources.add(file);
    }
    return { receipts: [...receipts].sort(), sources: [...sources] };
}

/**
 * What a target's compiler reads: `inputs` (repository-relative files) and
 * `dependencies` (the receipts of compiled workspace libraries it builds against).
 */
export function receiptPlan(root, target, targets = receiptTargets(root)) {
    root = realpathSync(resolve(root));
    const inputs = new Set([`${target.directory}/package.json`]);
    const sources = [];
    let exclude = [];
    const config = target.tsconfig ? loadConfig(root, target.tsconfig) : undefined;
    if (config) {
        for (const path of config.chain) inputs.add(path);
        const resource = target.compiler === 'ng-packagr' ? ANGULAR_RESOURCE : config.resolveJsonModule ? /\.json$/ : undefined;
        sources.push(...configSources(root, config, resource));
        exclude = config.exclude ?? ['node_modules', 'bower_components', 'jspm_packages', ...(config.outDir ? [config.outDir] : [])]
            .map(pattern => pattern.includes('/') ? pattern : located(posix.dirname(target.tsconfig), pattern));
    }
    if (target.angularJson) inputs.add(target.angularJson);
    if (target.ngPackage) {
        const directory = posix.dirname(target.ngPackage);
        const ng = jsonc(root, target.ngPackage);
        inputs.add(target.ngPackage);
        if (!config) exclude = NG_PACKAGR_EXCLUDE.map(pattern => located(directory, pattern));
        // A package nested below the library (the generated Angular SDK) is
        // wholly compiler input; its own package.json is read by ng-packagr.
        if (directory !== target.directory) for (const path of walk(root, directory)) inputs.add(path);
        const entry = located(directory, ng.lib?.entryFile ?? 'src/public_api.ts');
        sources.push(entry);
        if (isDirectory(root, posix.dirname(entry))) {
            sources.push(...walk(root, posix.dirname(entry)).filter(path => TS_SOURCE.test(path) || ANGULAR_RESOURCE.test(path)));
        }
        for (const asset of ng.assets ?? []) {
            const pattern = typeof asset === 'string' ? located(directory, asset)
                : located(located(directory, asset.input ?? '.'), asset.glob ?? '**/*');
            for (const path of glob(root, pattern)) inputs.add(path);
        }
        for (const path of ng.lib?.styleIncludePaths ?? []) {
            const include = located(directory, path);
            if (isDirectory(root, include)) for (const file of walk(root, include)) if (STYLE.test(file)) inputs.add(file);
        }
    }
    for (const path of sources) if (!isTest(path) && !excluded(exclude, path)) inputs.add(path);
    const dependencies = dependencyPlan(root, target, config, targets);
    for (const path of dependencies.sources) inputs.add(path);
    return { inputs: [...inputs].sort(), dependencies: dependencies.receipts };
}

const lockfiles = new Map();
function lockfile(root) {
    const bytes = read(root, 'pnpm-lock.yaml');
    const key = hash(bytes);
    if (!lockfiles.has(key)) {
        try { lockfiles.set(key, parse(bytes.toString())); } catch (error) { throw at('pnpm-lock.yaml', error); }
    }
    return lockfiles.get(key);
}

function resolveToolchain(root, target) {
    let packageManager;
    try { packageManager = JSON.parse(read(root, 'package.json').toString()).packageManager; } catch (error) { throw at('package.json', error); }
    if (typeof packageManager !== 'string' || !/^pnpm@\d+\.\d+\.\d+(?:\+sha\d+\.[a-f0-9]+)?$/.test(packageManager)) {
        throw at('package.json', new Error('packageManager must pin pnpm'));
    }
    const nvmrc = read(root, '.nvmrc').toString().trim();
    if (!/^v?\d+(?:\.\d+){0,2}$/.test(nvmrc)) throw at('.nvmrc', new Error('.nvmrc must pin a Node version'));
    const lock = lockfile(root);
    const tools = {};
    for (const name of TOOLS[target.compiler]) {
        const entry = [target.directory, '.'].map(importer => lock?.importers?.[importer]).map(importer =>
            importer?.dependencies?.[name] ?? importer?.devDependencies?.[name] ?? importer?.optionalDependencies?.[name]).find(Boolean);
        const version = typeof entry?.version === 'string' ? entry.version.split('(')[0] : undefined;
        if (!version || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) {
            throw at('pnpm-lock.yaml', new Error(`No lockfile-resolved version of ${name} for ${target.directory}`));
        }
        tools[name] = version;
    }
    return { nvmrc, packageManager, tools };
}

function snapshot(root, target, targets) {
    const diagnostics = [];
    const fail = (scope, path, error) => diagnostics.push({ reason: error.code === 'ENOENT' ? 'missing' : 'invalid',
        scope, path: error.receiptPath ?? path, message: error.message });
    let plan;
    try { plan = receiptPlan(root, target, targets); } catch (error) { fail('input', target.directory, error); }
    const digest = (scope, paths) => {
        const result = {};
        for (const path of paths) {
            try { result[path] = hash(read(root, path)); } catch (error) { fail(scope, path, error); }
        }
        return result;
    };
    const inputs = digest('input', plan?.inputs ?? []);
    let outputs;
    try { outputs = digest('output', walk(root, target.output).filter(path => path !== target.receipt)); }
    catch (error) { fail('output', target.output, error); }
    const dependencies = digest('dependency', plan?.dependencies ?? []);
    let toolchain = {};
    try { toolchain = resolveToolchain(root, target); } catch (error) { fail('toolchain', 'pnpm-lock.yaml', error); }
    // Scopes whose current inventory is unknown; their own diagnostic says why.
    const unknown = new Set([...(plan ? [] : ['input', 'dependency']), ...(outputs ? [] : ['output'])]);
    return { receipt: { version: 1, package: target.package, output: target.output, inputs, outputs: outputs ?? {}, dependencies, toolchain },
        diagnostics, unknown };
}

function sortedObject(value) {
    return record(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortedObject(value[key])]))
        : value;
}

function validate(value, target) {
    const diagnostics = [];
    const invalid = message => diagnostics.push({ reason: 'invalid', scope: 'receipt', path: target.receipt, message });
    if (!record(value) || value.version !== 1) { invalid('Unknown or missing receipt version'); return diagnostics; }
    if (Object.keys(value).sort().join(',') !== RECEIPT_FIELDS) invalid('Unexpected receipt fields');
    if (value.package !== target.package || value.output !== target.output) invalid('Receipt names another package or output');
    for (const scope of ['inputs', 'outputs', 'dependencies']) {
        const map = value[scope];
        if (!record(map)) { invalid(`${scope} must be a path-to-hash map`); continue; }
        for (const [path, digest] of Object.entries(map)) {
            if (!canonical(path) || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) invalid(`Noncanonical path or malformed SHA-256 in ${scope}: ${path}`);
        }
    }
    const toolchain = value.toolchain;
    if (!record(toolchain) || Object.keys(toolchain).sort().join(',') !== 'nvmrc,packageManager,tools'
        || typeof toolchain.nvmrc !== 'string' || typeof toolchain.packageManager !== 'string' || !record(toolchain.tools)
        || Object.values(toolchain.tools).some(version => typeof version !== 'string' || !version)) invalid('Malformed toolchain');
    return diagnostics;
}

function targetFor(root, target) {
    if (record(target)) return target;
    const found = receiptTargets(root).find(item => item.output === target || item.receipt === target);
    if (!found) throw new Error(`Unknown compiled library output: ${target}`);
    return found;
}

/** Capture a receipt for existing output; throws ReceiptError if anything cannot be read. */
export function captureReceipt(root, target, targets) {
    root = realpathSync(resolve(root));
    const { receipt, diagnostics } = snapshot(root, targetFor(root, target), targets);
    if (diagnostics.length) throw new ReceiptError(diagnostics);
    return receipt;
}

/** Stable JSON: sorted keys at every level, two-space indent, one trailing newline. */
export function serializeReceipt(receipt) {
    const diagnostics = validate(receipt, { package: receipt?.package, output: receipt?.output, receipt: `${receipt?.output}/${RECEIPT_NAME}` });
    if (diagnostics.length) throw new ReceiptError(diagnostics);
    return JSON.stringify(sortedObject(receipt), null, 2) + '\n';
}

/**
 * Compare a target's stored receipt with the checkout. Diagnostics are
 * `{ reason: missing|invalid|changed|extra, scope: receipt|input|output|dependency|toolchain, path }`;
 * toolchain ones also carry the `name` of the pin that moved.
 */
export function verifyReceipt(root, target) {
    root = realpathSync(resolve(root));
    target = targetFor(root, target);
    let stored;
    try {
        const bytes = read(root, target.receipt);
        // JSON.parse alone silently accepts duplicate keys; YAML's parser rejects them.
        const document = parseDocument(bytes.toString(), { uniqueKeys: true });
        if (document.errors.length) throw new Error(document.errors.map(error => error.message).join('; '));
        stored = JSON.parse(bytes.toString());
    } catch (error) {
        return [{ reason: error.code === 'ENOENT' ? 'missing' : 'invalid', scope: 'receipt', path: target.receipt, message: error.message }];
    }
    const malformed = validate(stored, target);
    if (malformed.length) return malformed;
    const { receipt: actual, diagnostics, unknown } = snapshot(root, target);
    for (const [field, scope] of [['inputs', 'input'], ['outputs', 'output'], ['dependencies', 'dependency']]) {
        if (unknown.has(scope)) continue;
        for (const path of [...new Set([...Object.keys(stored[field]), ...Object.keys(actual[field])])].sort()) {
            const expected = stored[field][path];
            const found = actual[field][path];
            if (expected === found || diagnostics.some(item => item.scope === scope && item.path === path)) continue;
            diagnostics.push({ reason: found === undefined ? 'missing' : expected === undefined ? 'extra' : 'changed', scope, path });
        }
    }
    if (!diagnostics.some(item => item.scope === 'toolchain')) {
        const pins = toolchain => ({ '.nvmrc': toolchain.nvmrc, 'package.json': toolchain.packageManager,
            ...Object.fromEntries(Object.entries(toolchain.tools).map(([name, version]) => [`pnpm-lock.yaml\0${name}`, version])) });
        const expected = pins(stored.toolchain);
        const found = pins(actual.toolchain);
        for (const key of [...new Set([...Object.keys(expected), ...Object.keys(found)])].sort()) {
            if (expected[key] === found[key]) continue;
            const [path, name = path === '.nvmrc' ? 'node' : 'packageManager'] = key.split('\0');
            diagnostics.push({ reason: found[key] === undefined ? 'missing' : expected[key] === undefined ? 'extra' : 'changed',
                scope: 'toolchain', path, name, expected: expected[key], actual: found[key] });
        }
    }
    return diagnostics;
}

export function formatDiagnostics(diagnostics) {
    return diagnostics.map(item => `${item.reason} ${item.scope}: ${item.path}${item.name ? ` (${item.name})` : ''}`
        + (item.message ? `\n  ${item.message}` : '')).join('\n');
}

function removeReceipt(root, target) {
    if (exists(root, target.receipt)) rmSync(safePath(root, target.receipt));
}

function run(command, args, cwd) {
    return new Promise(settle => {
        const child = spawn(command, args, { cwd, stdio: 'inherit' });
        const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
        const forward = signal => child.kill(signal);
        for (const signal of signals) process.on(signal, forward);
        const done = code => { for (const signal of signals) process.off(signal, forward); settle(code); };
        child.on('error', error => { console.error(`${command}: ${error.message}`); done(error.code === 'ENOENT' ? 127 : 1); });
        child.on('exit', (code, signal) => done(code ?? 128 + (constants.signals[signal] ?? 0)));
    });
}

/** The package's targets, or the one compiled to `output`; throws on an unknown package or output. */
function packageTargets(targets, packageName, output) {
    const own = targets.filter(target => target.package === packageName);
    if (!own.length) throw new Error(`Unknown compiled library package: ${packageName}`);
    if (output === undefined) return own;
    const selected = own.filter(target => target.output === output);
    if (!selected.length) throw new Error(`${packageName} compiles no output ${output}; it compiles ${own.map(target => target.output).join(', ')}`);
    return selected;
}

/**
 * Capture and atomically write the receipts of a package's existing output
 * (or of its one `output`). Every receipt is captured before any is written,
 * so a capture failure writes none. For producers that run the compiler
 * themselves; a package build goes through sealedBuild.
 */
export function sealReceipts({ root = ROOT, package: packageName, output }) {
    root = realpathSync(resolve(root));
    const targets = receiptTargets(root);
    const own = packageTargets(targets, packageName, output);
    const receipts = own.map(target => [target, serializeReceipt(captureReceipt(root, target, targets))]);
    for (const [target, text] of receipts) {
        const path = safePath(root, target.output) + '/' + RECEIPT_NAME;
        const temporary = `${path}.tmp-${process.pid}`;
        writeFileSync(temporary, text);
        renameSync(temporary, path);
    }
    return own.map(target => target.receipt);
}

/**
 * Delete the package's receipts (or the one `output`'s), run the build, and
 * only on exit 0 capture and atomically write each receipt. Resolves to the
 * build's exit code (128 + the signal number when killed); a failed build
 * leaves no receipt behind.
 */
export async function sealedBuild({ root = ROOT, package: packageName, output, command, args = [], cwd = process.cwd() }) {
    root = realpathSync(resolve(root));
    const own = packageTargets(receiptTargets(root), packageName, output);
    if (!command) throw new Error('Missing build command');
    for (const target of own) removeReceipt(root, target);
    const code = await run(command, args, cwd);
    if (code !== 0) return code;
    sealReceipts({ root, package: packageName, output });
    return 0;
}

export async function main(argv = process.argv.slice(2)) {
    const [mode, ...rest] = argv;
    const separator = rest.indexOf('--');
    const flags = separator < 0 ? rest : rest.slice(0, separator);
    const command = separator < 0 ? [] : rest.slice(separator + 1);
    const options = {};
    for (let index = 0; index < flags.length; index++) {
        const flag = flags[index];
        if (!['--package', '--root', '--output'].includes(flag)) throw new Error(`Unknown option: ${flag}`);
        if (!flags[index + 1] || flags[index + 1].startsWith('--')) throw new Error(`Missing value for ${flag}`);
        options[flag.slice(2)] = flags[++index];
    }
    if (!options.package) throw new Error('Missing --package <name>');
    const root = options.root ?? ROOT;
    if (mode === 'build') {
        if (!command.length) throw new Error('Missing build command after --');
        return sealedBuild({ root, package: options.package, output: options.output, command: command[0], args: command.slice(1) });
    }
    if (mode !== 'verify') throw new Error('Usage: library-build-receipt.mjs build|verify --package <name> [--output <path>] [-- <command…>]');
    const targets = packageTargets(receiptTargets(root), options.package, options.output);
    const diagnostics = targets.flatMap(target => verifyReceipt(root, target));
    if (diagnostics.length) {
        // A changed input changes the Turbo hash, so a plain build recompiles;
        // a cache replay deletes nothing, so an extra file's output is cleared first.
        const cleared = targets.filter(target => diagnostics.some(item => item.scope === 'output' && item.reason === 'extra' && under(item.path, target.output)));
        console.error(`${formatDiagnostics(diagnostics)}\nRecovery (from repository root): ${cleared.map(target => `rm -rf ${target.output} && `).join('')}`
            + `pnpm exec turbo run build --filter=${options.package}`);
        return 1;
    }
    console.info(`Build receipts verified: ${targets.map(target => target.output).join(', ')}`);
    return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 1; });
}
