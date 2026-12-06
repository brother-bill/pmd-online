/**
 * The import graph behind the per-folder unit test tasks (README.md here).
 *
 * `buildPlan(root)` finds the test folders (`src/app/features/*`,
 * `src/app/core/*`, `src/app/shared/*` and `scripts`), walks each folder's
 * transitive closure from its spec files, and returns the turbo inputs that
 * closure needs: every file a run of that folder's specs compiles, loads or
 * reads. What it follows:
 *
 *   - TypeScript and JavaScript imports (static, `export … from`, `import()`
 *     with a literal, `require`, `import('x').T` type queries, `/// <reference
 *     path>`), resolved by TypeScript's own resolver over the folder's tsconfig,
 *     so tsconfig `paths` into the nested libraries under `libs/` are followed
 *     into their source. A workspace library reached through node_modules (its
 *     pnpm link) is followed too; any other package is external, and the
 *     lockfile stands for it.
 *   - `vi.mock` / `vi.doMock` / `vi.importActual` / `vi.importMock` paths: a
 *     mock factory may load the real module.
 *   - `new URL('<literal>', import.meta.url)` and any relative import of an
 *     asset or JSON file, by its path.
 *   - A component's `templateUrl`, `styleUrl` and `styleUrls`, and the Sass
 *     `@use` / `@forward` / `@import` of every stylesheet (partials, index
 *     files and package `exports` with the `sass` condition), including the
 *     ones inside an inline `styles` string.
 *   - Files read at run time. Test code reads repository files with `node:fs`
 *     (a translation pack, a map, another module's source), and no import says
 *     so. Every file that imports a Node builtin, or imports a module that
 *     does, has its string literals tried as paths (against its own folder,
 *     the app root, `src`, `src/app` and `public`): a literal naming a file
 *     adds that file, one naming a directory adds the whole directory, and a
 *     template literal or glob adds the directory its fixed prefix names.
 *   - The run's own configuration: angular.json's test target (the runner
 *     config, the providers file and the setup files, each with its closure),
 *     the tsconfigs, the lockfile and the patches.
 *
 * A dynamic `import()` whose target is not a literal widens the folder to all
 * of `src`, unless the file is listed in `EXTERNAL_DYNAMIC_IMPORTS` with the
 * number of such imports it holds and why none of them reaches the
 * repository's own source. So does a relative import, a mocked path or a Sass
 * use that resolves to nothing.
 *
 * Tests: node --test scripts/test-folders/*.test.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync, statSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';

/** The parent folders whose children are test folders, and the one folder that is its own. */
export const FOLDER_PARENTS = ['src/app/features', 'src/app/core', 'src/app/shared'];
export const SCRIPTS_FOLDER = 'scripts';

/** What a folder's run passes to `--include` (ng) or `--test` (node). */
export const SPEC_SUFFIX = '.spec.ts';

/**
 * Files whose non-literal `import()` calls load nothing from the repository,
 * by repository path: how many there are, and why. A file whose count no
 * longer matches widens its folders like any other.
 */
export const EXTERNAL_DYNAMIC_IMPORTS = {
    'src/testing/installed-trystero.ts': {
        count: 2,
        why: "imports the installed trystero packages' dist from node_modules; the lockfile and patches/ are inputs of every folder",
    },
};

/**
 * Inputs every task carries whatever its closure. The run's configuration;
 * the closures of the files angular.json names are added to these.
 */
export const NG_GLOBAL_FILES = [
    'angular.json',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'tsconfig.json',
    'tsconfig.spec.json',
    '.browserslistrc',
    '.nvmrc',
    'scripts/ng-test.mjs',
];
export const SCRIPTS_GLOBAL_FILES = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.nvmrc', 'scripts/ts-extension-resolver.mjs'];
/** Globs every task carries: the dependency patches, and every ambient declaration file. */
export const GLOBAL_GLOBS = ['patches/**', 'src/**/*.d.ts'];
/** Never hashed: installed dependencies, the local copy of the asset CDN, and turbo's own logs (a task's log would change its next hash). */
export const EXCLUDED_GLOBS = ['!**/node_modules/**', '!public/assets/**', '!.turbo/**'];

/** Everything a widened folder reads (the scripts folder: its own folder too). */
export const WIDE_GLOBS = ['src/**'];

/** Where a literal a file reads at run time may be relative to, besides the file's own folder. */
const LITERAL_BASES = ['.', 'src', 'src/app', 'public'];

const CODE = /\.(?:[cm]?[jt]s|tsx|jsx)$/;
const STYLE = /\.(?:s[ac]ss|css)$/;
const GLOB_CHARS = /[*?[\]{}]/;
const NODE_BUILTINS = new Set(builtinModules.flatMap(name => [name, `node:${name}`]));

const toPosix = path => path.split(sep).join('/');

/**
 * The folders that hold specs, sorted, as `{ name, dir, kind }`. `name` is
 * the task's suffix (`features-home`, `scripts`).
 *
 * @param {string[]} files repository-relative files (the universe)
 */
export function findFolders(files) {
    const folders = new Map();
    for (const file of files) {
        if (!file.endsWith(SPEC_SUFFIX)) continue;
        for (const parent of FOLDER_PARENTS) {
            if (!file.startsWith(`${parent}/`)) continue;
            const child = file.slice(parent.length + 1).split('/')[0];
            if (!file.slice(parent.length + 1).includes('/')) continue;
            const dir = `${parent}/${child}`;
            folders.set(dir, { name: `${posix.basename(parent)}-${child}`, dir, kind: 'ng' });
        }
        if (file.startsWith(`${SCRIPTS_FOLDER}/`) && !file.includes('/node_modules/')) {
            folders.set(SCRIPTS_FOLDER, { name: SCRIPTS_FOLDER, dir: SCRIPTS_FOLDER, kind: 'scripts' });
        }
    }
    return [...folders.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The files git knows, repository-relative: the tracked ones, those of the
 * submodules (libs/kit and libs/pmd-shared are submodules here, which a plain
 * `ls-files` lists as one entry each), and untracked ones not ignored.
 */
export function listFiles(root) {
    const ls = args =>
        execFileSync('git', ['ls-files', '-z', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\0');
    const files = [...ls(['--cached', '--recurse-submodules']), ...ls(['--others', '--exclude-standard'])];
    return [...new Set(files.filter(Boolean))].filter(file => existsSync(join(root, file)) && statSync(join(root, file)).isFile()).sort();
}

/**
 * A resolver over one tsconfig. `resolve(spec, fromFile)` answers with
 * `{ file }` (repository-relative), `{ globs }` (a workspace library's
 * source, for a build output), `{ external: true }` or `{ unresolved: true }`.
 */
export function createResolver(root, tsconfig, ts) {
    const parsed = ts.getParsedCommandLineOfConfigFile(join(root, tsconfig), {}, {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: diagnostic => {
            throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
        },
    });
    const options = { ...parsed.options, allowJs: true, resolveJsonModule: true, noEmit: true };
    // No `realpath`: a link under node_modules is followed below, inside the
    // repository's own coordinates, so a checkout whose node_modules is itself
    // a link to another checkout's still resolves into its own libs/.
    const host = {
        fileExists: ts.sys.fileExists,
        readFile: ts.sys.readFile,
        directoryExists: ts.sys.directoryExists,
        getCurrentDirectory: () => root,
        getDirectories: ts.sys.getDirectories,
    };
    const cache = ts.createModuleResolutionCache(root, name => name, options);

    /** A path under node_modules with each link below node_modules followed lexically. */
    const followLinks = absolute => {
        const parts = toPosix(relative(root, absolute)).split('/');
        if (parts[0] !== 'node_modules') return absolute;
        let current = join(root, 'node_modules');
        for (let i = 1; i < parts.length; i++) {
            current = join(current, parts[i]);
            let stat;
            try {
                stat = lstatSync(current);
            } catch {
                return absolute;
            }
            if (stat.isSymbolicLink()) {
                const target = readlinkSync(current);
                current = isAbsolute(target) ? target : resolve(dirname(current), target);
            }
        }
        return current;
    };

    /** `{ file }`, `{ globs }` or `{ external }` for an absolute resolved path. */
    const classify = absolute => {
        const followed = followLinks(absolute);
        const rel = toPosix(relative(root, followed));
        if (rel.startsWith('..') || isAbsolute(rel) || rel.split('/').includes('node_modules')) return { external: true };
        const dist = /^(libs\/[^/]+\/[^/]+)\/dist\//.exec(rel);
        if (dist) return { globs: [`${dist[1]}/src/**`, `${dist[1]}/package.json`] };
        return { file: rel };
    };

    return {
        options,
        resolve(spec, fromFile) {
            if (NODE_BUILTINS.has(spec) || spec.startsWith('node:')) return { external: true };
            const containing = join(root, fromFile);
            const result = ts.resolveModuleName(spec, containing, options, host, cache).resolvedModule;
            if (result) return classify(result.resolvedFileName);
            if (spec.startsWith('.') || spec.startsWith('/')) {
                const absolute = resolve(dirname(containing), spec.split('?')[0]);
                if (existsSync(absolute) && statSync(absolute).isFile()) return classify(absolute);
                return { unresolved: true };
            }
            // A package TypeScript cannot type (no declarations) is still a package.
            const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
            for (let dir = dirname(containing); ; dir = dirname(dir)) {
                if (existsSync(join(dir, 'node_modules', name))) return classify(join(dir, 'node_modules', spec));
                if (dir === dirname(dir) || !toPosix(dir).startsWith(toPosix(root))) break;
            }
            return { unresolved: true };
        },
    };
}

/**
 * A Sass url resolved the way the compiler does: relative to the stylesheet,
 * as a partial or an index file, then as a package (its `exports`, `sass`
 * condition first). Answers like `createResolver`'s `resolve`.
 */
export function resolveSass(root, url, fromFile) {
    if (url.startsWith('sass:') || /^(?:https?:)?\/\//.test(url) || url.endsWith('.css') && url.startsWith('http')) return { external: true };
    const tryFile = base => {
        const dir = dirname(base);
        const name = posix.basename(base);
        const candidates = /\.(?:s[ac]ss|css)$/.test(name)
            ? [base, join(dir, `_${name}`)]
            : [
                  `${base}.scss`, join(dir, `_${name}.scss`), `${base}.sass`, join(dir, `_${name}.sass`), `${base}.css`,
                  join(base, 'index.scss'), join(base, '_index.scss'), join(base, 'index.css'),
              ];
        return candidates.find(candidate => existsSync(candidate) && statSync(candidate).isFile());
    };
    const relativeHit = tryFile(resolve(dirname(join(root, fromFile)), url.replace(/^pkg:/, '')));
    if (relativeHit && !url.startsWith('pkg:')) return { file: toPosix(relative(root, relativeHit)) };

    const bare = url.replace(/^pkg:/, '').replace(/^~/, '');
    if (bare.startsWith('.') || isAbsolute(bare)) return { unresolved: true };
    const parts = bare.split('/');
    const name = bare.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
    const subpath = `.${bare.slice(name.length)}`;
    for (let dir = dirname(join(root, fromFile)); ; dir = dirname(dir)) {
        const pkgDir = join(dir, 'node_modules', name);
        if (existsSync(join(pkgDir, 'package.json'))) {
            const real = (() => {
                const target = lstatSync(pkgDir).isSymbolicLink() ? readlinkSync(pkgDir) : null;
                return target ? (isAbsolute(target) ? target : resolve(dirname(pkgDir), target)) : pkgDir;
            })();
            const rel = toPosix(relative(root, real));
            if (rel === '' || rel.startsWith('..') || rel.includes('node_modules')) return { external: true };
            const pkg = JSON.parse(readFileSync(join(real, 'package.json'), 'utf8'));
            const entry = pkg.exports?.[subpath];
            const target = typeof entry === 'string' ? entry : (entry?.sass ?? entry?.style ?? entry?.default);
            if (typeof target === 'string' && !target.includes('*')) {
                const hit = tryFile(join(real, target)) ?? (existsSync(join(real, target)) ? join(real, target) : undefined);
                if (hit) return { file: toPosix(relative(root, hit)) };
            }
            const direct = tryFile(join(real, subpath));
            if (direct) return { file: toPosix(relative(root, direct)) };
            // A workspace library whose entry this cannot name: all of its source.
            return { globs: [`${rel}/src/**`, `${rel}/package.json`] };
        }
        if (dir === dirname(dir) || !toPosix(dir).startsWith(toPosix(root))) break;
    }
    return { unresolved: true };
}

/** The urls of a stylesheet's `@use`, `@forward` and `@import` rules. */
export function sassUrls(text) {
    const urls = [];
    const noComments = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    for (const match of noComments.matchAll(/@(?:use|forward|import)\s+((?:(?:'[^']*'|"[^"]*")\s*,?\s*)+)/g)) {
        for (const url of match[1].matchAll(/'([^']*)'|"([^"]*)"/g)) urls.push(url[1] ?? url[2]);
    }
    return urls.filter(url => !/^url\(/.test(url));
}

const VI_MODULE_CALLS = new Set(['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock']);
const RESOURCE_KEYS = new Set(['templateUrl', 'styleUrl', 'styleUrls']);
/** A call that lists a directory, or a bundler or compiler that walks one. */
const DIR_SCAN = /\b(?:readdirSync|readdir|opendirSync|opendir|globSync|glob|createProgram)\s*\(|\besbuild\b/;

/**
 * What one source file refers to.
 *
 * @returns {{ imports: string[], resources: string[], urls: string[], literals: string[],
 *   dynamic: number, usesNode: boolean, scansDirs: boolean, inlineSass: string[] }}
 */
export function scanCode(text, fileName, ts) {
    const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, scriptKind(fileName, ts));
    const imports = [];
    const resources = [];
    const urls = [];
    const literals = [];
    let dynamic = 0;
    const literalText = node =>
        node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;

    for (const ref of source.referencedFiles ?? []) imports.push(ref.fileName.startsWith('.') ? ref.fileName : `./${ref.fileName}`);

    const visit = node => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
            const spec = literalText(node.moduleSpecifier);
            if (spec !== undefined) imports.push(spec);
        } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
            const spec = literalText(node.moduleReference.expression);
            if (spec !== undefined) imports.push(spec);
        } else if (ts.isImportTypeNode(node)) {
            const arg = node.argument;
            const spec = ts.isLiteralTypeNode(arg) ? literalText(arg.literal) : undefined;
            if (spec !== undefined) imports.push(spec);
        } else if (ts.isCallExpression(node)) {
            const callee = node.expression;
            const first = node.arguments[0];
            if (callee.kind === ts.SyntaxKind.ImportKeyword) {
                const spec = literalText(first);
                if (spec !== undefined) imports.push(spec);
                else dynamic++;
            } else if (ts.isIdentifier(callee) && callee.text === 'require' && first) {
                const spec = literalText(first);
                if (spec !== undefined) imports.push(spec);
            } else if (
                ts.isPropertyAccessExpression(callee) &&
                ts.isIdentifier(callee.expression) &&
                callee.expression.text === 'vi' &&
                VI_MODULE_CALLS.has(callee.name.text)
            ) {
                const spec = literalText(first);
                if (spec !== undefined) imports.push(spec);
            }
        } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL') {
            const [first, second] = node.arguments ?? [];
            const spec = literalText(first);
            if (spec !== undefined && second && /^import\.meta\.url$/.test(second.getText?.(source) ?? textOf(second, text))) {
                urls.push(spec);
            }
        } else if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && RESOURCE_KEYS.has(node.name.text)) {
            const init = node.initializer;
            const one = literalText(init);
            if (one !== undefined) resources.push(one);
            else if (ts.isArrayLiteralExpression(init)) {
                for (const element of init.elements) {
                    const each = literalText(element);
                    if (each !== undefined) resources.push(each);
                }
            }
        }
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) literals.push(node.text);
        else if (ts.isTemplateExpression(node)) {
            // `public/maps/zone-${slug}.json`: the head and each middle piece
            // are fixed text before a hole; the tail is a path's fixed end.
            literals.push(`${node.head.text}\${`);
            for (const span of node.templateSpans) {
                const piece = span.literal.text.replace(/^\/+/, '');
                literals.push(ts.isTemplateMiddle(span.literal) ? `${piece}\${` : piece);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);

    const usesNode = imports.some(spec => NODE_BUILTINS.has(spec) || spec.startsWith('node:'));
    const scansDirs = usesNode && DIR_SCAN.test(text);
    const inlineSass = /\bstyles\s*:/.test(text) ? sassUrls(text) : [];
    return { imports, resources, urls, literals, dynamic, usesNode, scansDirs, inlineSass };
}

const textOf = (node, text) => text.slice(node.pos, node.end).trim();

function scriptKind(fileName, ts) {
    if (/\.[cm]?js$/.test(fileName)) return ts.ScriptKind.JS;
    if (fileName.endsWith('.tsx')) return ts.ScriptKind.TSX;
    if (fileName.endsWith('.json')) return ts.ScriptKind.JSON;
    return ts.ScriptKind.TS;
}

/**
 * The repository paths a string literal from a file that reads the
 * filesystem may name: `{ files, dirs, partial }`, each repository-relative.
 * A literal naming nothing on disk names nothing. `partial` marks a literal
 * whose end is unknown (a template's piece before a hole, a glob), whose
 * directory is all that is known.
 */
export function literalPaths(root, literal, fromFile) {
    const files = [];
    const dirs = [];
    let text = literal;
    let partial = false;
    if (text.endsWith('${')) {
        text = text.slice(0, -2);
        partial = true;
    }
    const glob = GLOB_CHARS.exec(text);
    if (glob) {
        text = text.slice(0, glob.index);
        partial = true;
    }
    if (partial) {
        const cut = text.lastIndexOf('/');
        if (cut < 0) return { files, dirs, partial };
        text = text.slice(0, cut);
    }
    text = text.replace(/^file:\/\//, '').replace(/\/+$/, '');
    if (text.length < 2 || !/^[\w@.\-/]+$/.test(text) || isAbsolute(text)) return { files, dirs, partial };
    for (const base of [dirname(fromFile), ...LITERAL_BASES]) {
        const rel = toPosix(posix.normalize(posix.join(base, text))).replace(/\/+$/, '');
        if (rel.startsWith('..') || rel === '.' || rel === '' || rel.split('/').includes('node_modules') || rel.startsWith('.git')) continue;
        const absolute = join(root, rel);
        if (!existsSync(absolute)) continue;
        if (statSync(absolute).isDirectory()) dirs.push(rel);
        else if (!partial) files.push(rel);
    }
    return { files, dirs, partial, word: !text.includes('/') };
}

/**
 * What a file reads at run time, from its literals: every file a literal
 * names, and the directories it reads whole. A directory literal counts as
 * read whole when the file (or a module it imports) lists directories, when
 * it comes from a template or glob, or when no other literal of the file
 * names a path inside it. Otherwise it is the base the file joins its other
 * literals onto (`join(APP, 'features/x.ts')`), and those name the reads.
 * A single word (`'src'`, `'app'`) is read whole only by a file that lists
 * directories: anywhere else it is a join segment or not a path at all (an
 * attribute named `src`).
 *
 * @param {(literal: string) => { files: string[], dirs: string[], partial: boolean, word?: boolean }} resolveLiteral
 */
export function readsFromLiterals(literals, resolveLiteral, scansDirs) {
    const files = new Set();
    const wholeDirs = new Set();
    const baseCandidates = new Set();
    for (const literal of new Set(literals)) {
        const hit = resolveLiteral(literal);
        hit.files.forEach(file => files.add(file));
        for (const dir of hit.dirs) {
            if (hit.partial || scansDirs) wholeDirs.add(dir);
            else if (!hit.word) baseCandidates.add(dir);
        }
    }
    const named = [...files, ...wholeDirs, ...baseCandidates];
    for (const dir of baseCandidates) {
        if (!named.some(path => path.startsWith(`${dir}/`))) wholeDirs.add(dir);
    }
    return { files, dirs: wholeDirs };
}

/**
 * The scanned graph of a repository: `node(file)` answers each file's edges
 * once, whichever folder reaches it first.
 */
export function createGraph(root, ts, tsconfig) {
    const resolver = createResolver(root, tsconfig, ts);
    const nodes = new Map();

    const node = file => {
        let found = nodes.get(file);
        if (found) return found;
        found = scanNode(file);
        nodes.set(file, found);
        return found;
    };

    const scanNode = file => {
        const edges = { files: new Set(), globs: new Set(), wide: [] };
        const absolute = join(root, file);
        const none = { edges, usesNode: false, scansDirs: false, literals: [] };
        if (!existsSync(absolute) || statSync(absolute).isDirectory()) return none;
        const add = (result, what) => {
            if (result.file) edges.files.add(result.file);
            else if (result.globs) result.globs.forEach(glob => edges.globs.add(glob));
            else if (result.unresolved) edges.wide.push(`${file}: cannot resolve ${what}`);
        };
        if (STYLE.test(file)) {
            for (const url of sassUrls(readFileSync(absolute, 'utf8'))) add(resolveSass(root, url, file), `@use '${url}'`);
            return none;
        }
        if (!CODE.test(file)) return none;
        const text = readFileSync(absolute, 'utf8');
        const scan = scanCode(text, file, ts);
        const nodeImports = [];
        for (const spec of scan.imports) {
            const result = resolver.resolve(spec, file);
            add(result, `'${spec}'`);
            if (result.file) nodeImports.push(result.file);
        }
        const literals = [...scan.literals];
        for (const ref of [...scan.resources, ...scan.urls]) {
            const target = toPosix(posix.normalize(posix.join(posix.dirname(file), ref))).replace(/\/+$/, '');
            if (!existsSync(join(root, target))) edges.wide.push(`${file}: cannot find '${ref}'`);
            // `new URL('../', import.meta.url)` is a folder the file joins
            // paths onto: it is read like any other path literal.
            else if (statSync(join(root, target)).isDirectory()) literals.push(ref);
            else edges.files.add(target);
        }
        for (const url of scan.inlineSass) {
            // An inline stylesheet's rule that names nothing is more likely
            // prose about one than a broken build; only hits count.
            const result = resolveSass(root, url, file);
            if (!result.unresolved) add(result, `@use '${url}'`);
        }
        const allowed = EXTERNAL_DYNAMIC_IMPORTS[file];
        if (scan.dynamic > 0 && allowed?.count !== scan.dynamic) {
            edges.wide.push(`${file}: ${scan.dynamic} import() of a computed path`);
        }
        return { edges, usesNode: scan.usesNode, scansDirs: scan.scansDirs, literals, imports: nodeImports };
    };

    /** Whether a file reads the filesystem itself or through a module it imports, and whether either lists directories. */
    const readsFiles = file => {
        const own = node(file);
        const deps = (own.imports ?? []).map(dep => node(dep));
        return {
            reads: own.usesNode || deps.some(dep => dep.usesNode),
            scans: own.scansDirs || deps.some(dep => dep.scansDirs),
        };
    };

    /** The paths a file's literals name, when it reads files. */
    const runtimeReads = file => {
        const own = node(file);
        if (own.reads) return own.reads;
        const { reads, scans } = own.literals.length ? readsFiles(file) : { reads: false, scans: false };
        own.reads = reads
            ? readsFromLiterals(own.literals, literal => literalPaths(root, literal, file), scans)
            : { files: new Set(), dirs: new Set() };
        return own.reads;
    };

    /**
     * The closure of some root files: `{ files, dirs, globs, wide }`, where
     * `dirs` are directories read whole, `globs` extra input globs and `wide`
     * the reasons it was widened (empty when it was not).
     */
    const closure = roots => {
        const files = new Set();
        const dirs = new Set();
        const globs = new Set();
        const wide = [];
        // A file read as text is an input, but what it imports is not:
        // reading a module's source does not load it.
        const read = new Set();
        const queue = [...roots];
        while (queue.length) {
            const file = queue.pop();
            if (files.has(file)) continue;
            files.add(file);
            read.delete(file);
            const { edges } = node(file);
            edges.globs.forEach(glob => globs.add(glob));
            wide.push(...edges.wide);
            for (const next of edges.files) if (!files.has(next)) queue.push(next);
            const reads = runtimeReads(file);
            reads.dirs.forEach(dir => dirs.add(dir));
            for (const next of reads.files) if (!files.has(next)) read.add(next);
        }
        read.forEach(file => files.add(file));
        return { files, dirs, globs, wide };
    };

    return { node, closure, resolver };
}

/** The files the ng test target names, from angular.json. */
export function ngTestRoots(root) {
    const angular = JSON.parse(readFileSync(join(root, 'angular.json'), 'utf8'));
    const projects = Object.values(angular.projects ?? {});
    const roots = [];
    for (const project of projects) {
        const options = project.architect?.test?.options ?? {};
        if (options.runnerConfig) roots.push(options.runnerConfig);
        if (options.providersFile) roots.push(options.providersFile);
        roots.push(...(options.setupFiles ?? []));
        if (options.tsConfig) roots.push(options.tsConfig);
    }
    return roots.map(file => toPosix(posix.normalize(file)));
}

/**
 * Inputs for a set of files and directories, compacted: a directory every
 * one of whose files is covered becomes `<dir>/**` (the topmost such), and a
 * file whose path a glob would misread becomes its directory's glob.
 *
 * @param {Set<string>} files
 * @param {Set<string>} dirs directories read whole
 * @param {string[]} universe every file in the repository
 */
export function compactInputs(files, dirs, universe, granularity = 'file') {
    const covered = new Set(files);
    if (granularity === 'dir') {
        // Every file beside a covered one: the inputs then name directories,
        // and change only when a closure reaches a new one.
        const parents = new Set([...files].map(file => posix.dirname(file)).filter(dir => dir !== '.'));
        for (const file of universe) if (parents.has(posix.dirname(file))) covered.add(file);
    }
    const dirList = [...dirs].sort();
    const underDir = file => dirList.some(dir => file === dir || file.startsWith(`${dir}/`));
    for (const file of universe) if (underDir(file)) covered.add(file);

    // For each directory, whether every universe file under it is covered.
    const total = new Map();
    const hit = new Map();
    for (const file of universe) {
        const parts = file.split('/');
        for (let i = 1; i < parts.length; i++) {
            const dir = parts.slice(0, i).join('/');
            total.set(dir, (total.get(dir) ?? 0) + 1);
            if (covered.has(file)) hit.set(dir, (hit.get(dir) ?? 0) + 1);
        }
    }
    const full = dir => total.has(dir) && total.get(dir) === hit.get(dir);
    const topFull = file => {
        const parts = file.split('/');
        for (let i = 1; i < parts.length; i++) {
            const dir = parts.slice(0, i).join('/');
            if (full(dir)) return dir;
        }
        return null;
    };

    const out = new Set();
    for (const dir of dirList) out.add(`${topFull(`${dir}/x`) ?? dir}/**`);
    for (const file of covered) {
        if (underDir(file)) continue;
        const dir = topFull(file);
        if (dir) out.add(`${dir}/**`);
        else if (GLOB_CHARS.test(file) || file.includes('!')) out.add(`${posix.dirname(file)}/**`);
        else if (granularity === 'dir' && posix.dirname(file) !== '.') out.add(`${posix.dirname(file)}/*`);
        else out.add(file);
    }
    // Drop anything a broader glob in the list already covers.
    const globDirs = [...out].filter(input => input.endsWith('/**')).map(input => input.slice(0, -3));
    const coveredBy = input => globDirs.some(dir => input !== `${dir}/**` && input.startsWith(`${dir}/`));
    return [...out].filter(input => !coveredBy(input)).sort();
}

/**
 * The plan: one entry per folder with its task inputs, plus what the
 * measurements read. Deterministic for a given tree.
 *
 * @param {string} root the app root
 * @param {{ ts?: any, files?: string[], granularity?: 'file' | 'dir', granularities?: ('file' | 'dir')[] }} [options]
 *   `granularities` computes the inputs once per granularity (`inputsBy`), for the measurements;
 *   `inputs` is the first's.
 */
export function buildPlan(root, options = {}) {
    const ts = options.ts ?? createRequire(join(root, 'package.json'))('typescript');
    const universe = options.files ?? listFiles(root);
    const folders = findFolders(universe);
    const graphs = {};
    const graphFor = tsconfig => (graphs[tsconfig] ??= createGraph(root, ts, tsconfig));

    const ngGlobal = graphFor('tsconfig.spec.json').closure(ngTestRoots(root).filter(file => existsSync(join(root, file))));
    const scriptsGlobal = graphFor('scripts/tsconfig.json').closure(
        SCRIPTS_GLOBAL_FILES.filter(file => CODE.test(file) && existsSync(join(root, file))),
    );

    const plan = [];
    for (const folder of folders) {
        const ng = folder.kind === 'ng';
        const graph = graphFor(ng ? 'tsconfig.spec.json' : 'scripts/tsconfig.json');
        const specs = universe.filter(file => file.startsWith(`${folder.dir}/`) && file.endsWith(SPEC_SUFFIX) && !file.includes('/node_modules/'));
        const own = graph.closure(specs);
        const global = ng ? ngGlobal : scriptsGlobal;
        const files = new Set([...own.files, ...global.files, ...(ng ? NG_GLOBAL_FILES : SCRIPTS_GLOBAL_FILES)]);
        const dirs = new Set([...own.dirs, ...global.dirs]);
        const wide = [...new Set([...own.wide, ...global.wide])].sort();
        if (wide.length) [...WIDE_GLOBS, ...(ng ? [] : [`${SCRIPTS_FOLDER}/**`])].forEach(glob => dirs.add(glob.slice(0, -3)));
        const globs = [...own.globs, ...global.globs, ...GLOBAL_GLOBS, `${folder.dir}/**/*${SPEC_SUFFIX}`].sort();
        const inputsBy = {};
        for (const granularity of options.granularities ?? [options.granularity ?? 'file']) {
            inputsBy[granularity] = [...dedupeGlobs([...compactInputs(files, dirs, universe, granularity), ...globs]), ...EXCLUDED_GLOBS];
        }
        plan.push({
            ...folder,
            specs: specs.length,
            closure: own.files.size,
            files: [...files].sort(),
            dirs: [...dirs].sort(),
            wide,
            inputsBy,
            inputs: Object.values(inputsBy)[0],
        });
    }
    return plan;
}

/** The inputs with any entry a `<dir>/**` in the list covers dropped, order kept. */
function dedupeGlobs(inputs) {
    const seen = new Set();
    const globDirs = inputs.filter(input => input.endsWith('/**')).map(input => input.slice(0, -3));
    return inputs.filter(input => {
        if (seen.has(input)) return false;
        seen.add(input);
        return !globDirs.some(dir => input !== `${dir}/**` && input.startsWith(`${dir}/`));
    });
}

/**
 * Whether a repository path matches one input pattern of the shapes this
 * generator writes: a literal path, `<dir>/*`, `<dir>/**`, `<dir>/**\/*<suffix>`
 * and `**\/node_modules/**`.
 */
export function matchesInput(pattern, file) {
    if (pattern === '**/node_modules/**') return file.split('/').includes('node_modules');
    if (pattern.endsWith('/**')) return file.startsWith(`${pattern.slice(0, -3)}/`);
    if (pattern.endsWith('/*')) return posix.dirname(file) === pattern.slice(0, -2);
    const deep = /^(.*)\/\*\*\/\*([^*/]*)$/.exec(pattern);
    if (deep) return file.startsWith(`${deep[1]}/`) && file.endsWith(deep[2]);
    return file === pattern;
}

/** Whether a file is one of a task's inputs (its negations applied last, as turbo does). */
export function isInput(inputs, file) {
    let hit = false;
    for (const pattern of inputs) {
        if (pattern.startsWith('!')) {
            if (matchesInput(pattern.slice(1), file)) hit = false;
        } else if (matchesInput(pattern, file)) hit = true;
    }
    return hit;
}
