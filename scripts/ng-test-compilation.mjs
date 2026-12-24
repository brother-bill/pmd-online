// The one-shot AOT compilation `pnpm run test` builds the specs with: the
// builder's own (@angular/build's `AotCompilation`), except that no single
// type checker lives through the whole program.
//
// Why. TypeScript's checker never forgets: every type and symbol it resolves
// for one file stays until the checker goes. With 2952 spec files that was
// ~2.8 GiB on top of ~2.9 GiB of syntax trees, and it grew with every spec
// (the build ran out of a 7168 MB heap on 2026-12-23). No few types carry it:
// the 50 heaviest specs hold 14% of the specs' symbols.
//
// How. There is still ONE program: the same files, options and syntax trees,
// analyzed once by Angular. Files are emitted and type-checked one after the
// other through a program made from it with `ts.createProgram(..., oldProgram)`,
// which shares every tree and starts with an empty checker. Once that checker
// has resolved `limit` symbols and types, it is dropped for a new one. What
// the next files need of the app's types is resolved again, which is the
// price. It is what TypeScript's Go port does with its `--checkers`, one
// after the other instead of side by side.
//
// Every file is still emitted once and semantically checked once, and the
// templates are still checked by Angular's own template program. The builder's
// version checks all files first and emits them afterwards, with one checker
// for both; here a file's check comes with its emit, because emitting a file
// has the checker check it first anyway.
//
// What the builder's version has and this does not: the builder program,
// `.tsbuildinfo`, HMR and the caches between builds. All of them serve a
// second build, and scripts/ng-test.mjs refuses to run a watch.
// scripts/ng-test.test.mjs compares the two on a small project (the same
// output and the same diagnostics).

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const COMPILATION = 'src/tools/angular/compilation';
const TRANSFORMERS = 'src/tools/angular/transformers';

/**
 * How many symbols and types one checker may resolve before it is replaced.
 * The table is in vitest.config.ts, at `SUITE_MEMORY`.
 */
export const CHECKER_LIMIT = 1_500_000;

/**
 * Hands out programs over `base`'s own source files, each with a checker of
 * its own, and a new one whenever the last has resolved `limit` symbols and
 * types. `onRetire` sees each program before it is let go.
 */
export function rotatingPrograms(ts, base, host, { limit = CHECKER_LIMIT, onRetire = () => {} } = {}) {
    const files = base.getSourceFiles();
    // What the program reports before its checker has done anything: the
    // binder's symbols, which are the trees' and shared by every program.
    const size = program => program.getSymbolCount() + program.getTypeCount();
    let program;
    let startSize = 0;
    let count = 0;

    // `base`'s host, answering with `base`'s own trees. A package installed
    // twice is one file that redirects to the other, and a host must answer
    // with the real one.
    const sharingHost = Object.create(host, {
        getSourceFile: {
            value: fileName => {
                const file = base.getSourceFile(fileName);
                return file?.redirectInfo?.unredirected ?? file;
            },
        },
        getSourceFileByPath: { value: undefined },
    });

    const create = () => {
        const next = ts.createProgram({
            rootNames: base.getRootFileNames(),
            options: base.getCompilerOptions(),
            host: sharingHost,
            oldProgram: base,
        });
        const shared = next.getSourceFiles();
        assert.ok(
            shared.length === files.length && shared.every((file, at) => file === files[at]),
            'a program with a new checker did not share the source files of the analyzed program',
        );
        count++;
        return next;
    };
    const retire = () => {
        if (!program) return;
        onRetire(program);
        program = undefined;
    };

    return {
        /** The program to do the next file with. */
        current() {
            if (program && size(program) - startSize >= limit) retire();
            if (!program) {
                program = create();
                startSize = size(program);
            }
            return program;
        },
        /** Lets the last program go too. */
        finish: retire,
        get count() {
            return count;
        },
    };
}

/**
 * The builder's `AotCompilation` for a build that runs once, with its checker
 * replaced as above. `root` is @angular/build's directory; `onChecked` hears
 * how many checkers the program took.
 */
export function createOneShotAotCompilation(root, { limit = CHECKER_LIMIT, onChecked = () => {} } = {}) {
    const require = createRequire(join(root, 'package.json'));
    const load = path => require(join(root, path));
    const ts = require('typescript');
    const { AngularCompilation, DiagnosticModes } = load(`${COMPILATION}/angular-compilation.js`);
    const { createAngularCompilerHost } = load('src/tools/angular/angular-host.js');
    const { replaceBootstrap } = load(`${TRANSFORMERS}/jit-bootstrap-transformer.js`);
    const { lazyRoutesTransformer } = load(`${TRANSFORMERS}/lazy-routes-transformer.js`);
    const { createWorkerTransformer } = load(`${TRANSFORMERS}/web-worker-transformer.js`);

    return class OneShotAotCompilation extends AngularCompilation {
        #browserOnlyBuild;
        #state;
        /** What the checkers found: per source file, and with no file to name. */
        #semantic = new Map();
        #global = [];

        constructor(browserOnlyBuild) {
            super();
            this.#browserOnlyBuild = browserOnlyBuild;
        }

        async initialize(tsconfig, hostOptions, transformOptions) {
            assert.ok(!this.#state, 'this compilation builds once');
            const { NgtscProgram, OptimizeFor } = await AngularCompilation.loadCompilerCli();
            const { options, rootNames, errors: configErrors } = await this.loadConfiguration(tsconfig);
            const compilerOptions = transformOptions?.(options) ?? options;
            // TypeScript writes the JavaScript here, never esbuild: the unit
            // test builder always asks for source maps, which decides that.
            assert.ok(
                !compilerOptions.isolatedModules || compilerOptions.sourceMap || compilerOptions.inlineSourceMap,
                'this compilation emits through TypeScript, which needs source maps on',
            );
            assert.ok(!compilerOptions.externalRuntimeStyles, 'external runtime styles are for a dev server');

            const compilerHost = createAngularCompilerHost(ts, compilerOptions, hostOptions);
            const angularProgram = new NgtscProgram(rootNames, compilerOptions, compilerHost);
            const angularCompiler = angularProgram.compiler;
            const program = angularProgram.getTsProgram();
            await angularCompiler.analyzeAsync();

            const componentResourcesDependencies = new Map();
            const referencedFiles = program
                .getSourceFiles()
                .filter(file => !angularCompiler.ignoreForEmit.has(file))
                .flatMap(file => {
                    const resources = angularCompiler.getResourceDependencies(file);
                    componentResourcesDependencies.set(file.fileName, resources);
                    return [file.fileName, ...resources];
                });

            this.#state = {
                angularCompiler,
                compilerHost,
                compilerOptions,
                configErrors,
                program,
                programHost: angularProgram.host,
                wholeProgram: OptimizeFor.WholeProgram,
                workerTransform: createWorkerTransformer(hostOptions.processWebWorker.bind(hostOptions)),
            };
            return {
                affectedFiles: new Set(program.getSourceFiles()),
                compilerOptions,
                referencedFiles,
                externalStylesheets: hostOptions.externalStylesheets,
                templateUpdates: undefined,
                componentResourcesDependencies,
            };
        }

        /** Emits every file, and keeps what its checker found in it. */
        emitAffectedFiles() {
            assert.ok(this.#state, 'the compilation is initialized before it emits');
            const { angularCompiler, compilerHost, compilerOptions, program, programHost, workerTransform } = this.#state;
            const emitted = [];
            const writeFile = (filename, contents, _byteOrderMark, _onError, sourceFiles) => {
                assert.ok(sourceFiles?.length === 1, `Invalid TypeScript program emit for ${filename}`);
                const { fileName } = ts.getOriginalNode(sourceFiles[0], ts.isSourceFile);
                emitted.push({ filename: fileName, contents });
            };

            const { transformers } = angularCompiler.prepareEmit();
            transformers.before ??= [];
            transformers.before.push(
                replaceBootstrap(() => program.getTypeChecker()),
                workerTransform,
            );
            if (!this.#browserOnlyBuild) {
                transformers.before.push(lazyRoutesTransformer(compilerOptions, compilerHost));
            }

            const programs = rotatingPrograms(ts, program, programHost, {
                limit,
                // Not tied to a file, so each checker answers for itself.
                onRetire: retired => this.#global.push(...retired.getGlobalDiagnostics()),
            });
            for (const file of program.getSourceFiles()) {
                const checked = programs.current();
                if (!file.isDeclarationFile && !angularCompiler.ignoreForEmit.has(file)) {
                    checked.emit(file, writeFile, undefined, undefined, transformers);
                }
                if (!angularCompiler.ignoreForDiagnostics.has(file)) {
                    const found = checked.getSemanticDiagnostics(file);
                    if (found.length) this.#semantic.set(file, found);
                }
            }
            programs.finish();
            onChecked(programs.count);
            this.#state.emitted = true;
            return emitted;
        }

        *collectDiagnostics(modes) {
            assert.ok(this.#state?.emitted, 'the checkers run with the emit, so it comes before the diagnostics');
            const { angularCompiler, configErrors, program, wholeProgram } = this.#state;
            const syntactic = modes & DiagnosticModes.Syntactic;
            const semantic = modes & DiagnosticModes.Semantic;

            if (modes & DiagnosticModes.Option) {
                yield* configErrors;
                yield* angularCompiler.getOptionDiagnostics();
                yield* program.getOptionsDiagnostics();
            }
            if (syntactic) {
                yield* ts.sortAndDeduplicateDiagnostics([...program.getGlobalDiagnostics(), ...this.#global]);
            }
            for (const file of program.getSourceFiles()) {
                if (angularCompiler.ignoreForDiagnostics.has(file)) continue;
                if (syntactic) yield* program.getSyntacticDiagnostics(file);
                if (!semantic) continue;
                yield* this.#semantic.get(file) ?? [];
                // Declaration files cannot have template diagnostics.
                if (!file.isDeclarationFile) yield* angularCompiler.getDiagnosticsForFile(file, wholeProgram);
            }
        }
    };
}
