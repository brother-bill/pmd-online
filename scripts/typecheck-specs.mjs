#!/usr/bin/env node
/**
 * `pnpm run typecheck`'s spec step: the specs of `tsconfig.spec.json`, in
 * PARTS, one program after another.
 *
 * Why: `tsc -p tsconfig.spec.json` checked 2,990 specs and configs plus every
 * app file they import in one process, 6.0 GiB at its peak on 2026-12-24 and
 * growing with the suite, so a cold typecheck no longer fitted an 8 GiB
 * container. Three things bring it down (3.5 GiB, and 145s from 257s):
 *
 * - One part's specs and checker are dropped before the next part starts.
 *   Only the parsed app files are kept (`sharedHost`).
 * - A part does not check the app files its specs import. It reports only the
 *   files `tsconfig.editor.json` does not own (`checkedElsewhere`), and the
 *   typecheck script runs that project too. Splitting without this would
 *   check the whole app once per part and take longer than the one process.
 * - `declaration` is off. With it on, `--noEmit` still works out the `.d.ts`
 *   of every file to report what could not be written; nothing emits a spec,
 *   and it doubled a part's time. The app and editor projects keep it on.
 *
 * Every file of `tsconfig.spec.json` is in exactly one part: the last part
 * takes whatever no other part names, and `typecheck-specs.test.mjs` holds
 * the rest (run by `pnpm run lint`).
 *
 * Each part is incremental, like `tsc --incremental`: its state is
 * `node_modules/.cache/tsc-spec-<part>.tsbuildinfo`, and a changed app file
 * re-checks the specs that import it.
 *
 * Every part runs even when one fails. `node scripts/typecheck-specs.mjs
 * <part>` runs one part. `tsc -p tsconfig.spec.json` still works, and is what
 * an editor and ESLint read; it needs about 6 GiB.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SCRIPT = fileURLToPath(import.meta.url);
const APP = join(dirname(SCRIPT), '..');

/**
 * The parts, about 1,000 files each. `dirs` are path prefixes from the app
 * root; the last part has none and takes the rest. When a part outgrows
 * HEAP_MIB, move a directory out of it or add a part.
 */
export const PARTS = [
    {
        name: 'dungeon',
        dirs: [
            'src/app/features/dungeon/',
            'src/app/features/story/',
            'src/app/features/colosseum/',
            'src/app/features/restaurant/',
        ],
    },
    {
        name: 'platform',
        dirs: ['src/app/core/', 'src/app/shared/', 'src/app/features/multiplayer/'],
    },
    { name: 'rest', dirs: [] },
];

/** The heap limit: a run that needs more dies here, not in the container. */
const HEAP_MIB = 4096;

/** The two GC flags are lint-eslint.mjs's (NODE_ARGS there says what they buy). */
const NODE_ARGS = [
    `--max-old-space-size=${HEAP_MIB}`,
    '--heap-growing-percent=10',
    '--max-semi-space-size=32',
];

/** The part that checks `file`, a path from the app root with forward slashes. */
export function partOf(file) {
    return PARTS.find(part => part.dirs.some(dir => file.startsWith(dir))) ?? PARTS.at(-1);
}

/** A tsconfig of the app, parsed as `tsc -p` parses it, with its files as paths from the app root. */
export function readProject(name) {
    const config = ts.getParsedCommandLineOfConfigFile(
        join(APP, name),
        {},
        {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic: d => {
                throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
            },
        },
    );
    return { config, files: config.fileNames.map(fromApp) };
}

function fromApp(file) {
    return relative(APP, file).replaceAll('\\', '/');
}

/** The files a spec part loads and does not check: the editor project's, less the spec project's own. */
export function checkedElsewhere(specFiles, editorFiles) {
    const own = new Set(specFiles);
    return new Set(editorFiles.filter(file => !own.has(file)));
}

/**
 * tsc's own incremental host, keeping each file it parsed. The parts import
 * mostly the same app files, and a parsed and bound file belongs to no
 * program (the language service shares them the same way), so parsing them
 * once is what keeps a warm run near the single process's time.
 */
function sharedHost(options) {
    const host = ts.createIncrementalCompilerHost(options);
    const parsed = new Map();
    const { getSourceFile } = host;
    host.getSourceFile = (fileName, ...rest) => {
        if (!parsed.has(fileName)) parsed.set(fileName, getSourceFile(fileName, ...rest));
        return parsed.get(fileName);
    };
    return { host, forget: fileName => parsed.delete(fileName) };
}

/** Checks one part and returns its errors. Its program and checker are garbage once it returns. */
function checkPart(name, config, roots, elsewhere, host) {
    const program = ts.createIncrementalProgram({
        rootNames: roots,
        options: {
            ...config.options,
            tsBuildInfoFile: join(APP, `node_modules/.cache/tsc-spec-${name}.tsbuildinfo`),
        },
        configFileParsingDiagnostics: ts.getConfigFileParsingDiagnostics(config),
        host,
    });

    // tsc's own order: the later checks only when the earlier ones are clean.
    const errors = [
        ...program.getConfigFileParsingDiagnostics(),
        ...program.getSyntacticDiagnostics(),
    ];
    if (errors.length === 0)
        errors.push(...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics());
    if (errors.length === 0) {
        const skip = file => elsewhere.has(fromApp(file.fileName));
        // First what the last run's state says is affected, then every file:
        // an unaffected one answers from that state, errors included.
        while (program.getSemanticDiagnosticsOfNextAffectedFile(undefined, skip));
        for (const file of program.getSourceFiles()) {
            if (!skip(file)) errors.push(...program.getSemanticDiagnostics(file));
        }
    }
    // Under noEmit this writes the incremental state and nothing else.
    errors.push(...program.emit().diagnostics);
    return ts.sortAndDeduplicateDiagnostics(errors);
}

function checkParts(names) {
    const { config, files } = readProject('tsconfig.spec.json');
    Object.assign(config.options, {
        noEmit: true,
        declaration: false,
        declarationMap: false,
        incremental: true,
    });
    const elsewhere = checkedElsewhere(files, readProject('tsconfig.editor.json').files);
    const { host, forget } = sharedHost(config.options);
    const format = process.stdout.isTTY
        ? ts.formatDiagnosticsWithColorAndContext
        : ts.formatDiagnostics;
    const formatHost = {
        getCurrentDirectory: () => APP,
        getNewLine: () => '\n',
        getCanonicalFileName: file => file,
    };
    let failed = false;
    for (const name of names) {
        const started = Date.now();
        const roots = files.filter(file => partOf(file).name === name).map(file => join(APP, file));
        const errors = checkPart(name, config, roots, elsewhere, host);
        roots.forEach(forget);
        process.stdout.write(format(errors, formatHost));
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        const peak = (process.resourceUsage().maxRSS / 1024 ** 2).toFixed(2);
        console.log(
            `[typecheck-specs] ${name}: ${roots.length} files, ${errors.length} error(s) in ${seconds}s, peak so far ${peak} GiB`,
        );
        failed ||= errors.length > 0;
    }
    return failed ? 1 : 0;
}

/** Runs the parts in a child, because the heap limit and GC flags go on a command line. */
function main(names) {
    const unknown = names.filter(name => !PARTS.some(part => part.name === name));
    if (unknown.length > 0) {
        console.error(
            `[typecheck-specs] no part named ${unknown.join(', ')}; the parts are ${PARTS.map(
                part => part.name,
            ).join(', ')}`,
        );
        return 2;
    }
    const wanted = PARTS.map(part => part.name).filter(
        name => names.length === 0 || names.includes(name),
    );
    const run = spawnSync(process.execPath, [...NODE_ARGS, SCRIPT, '--check', ...wanted], {
        cwd: APP,
        stdio: 'inherit',
    });
    if (run.status !== 0 && run.status !== 1) {
        console.error(
            `[typecheck-specs] died (${
                run.signal ?? `exit ${run.status}`
            }). Out of memory? The heap limit is ${HEAP_MIB} MiB: see PARTS in scripts/typecheck-specs.mjs.`,
        );
    }
    return run.status ?? 134;
}

if (process.argv[1] === SCRIPT) {
    const args = process.argv.slice(2);
    process.exitCode = args[0] === '--check' ? checkParts(args.slice(1)) : main(args);
}
