// The boot path's JavaScript: measured, capped, and the only JS the service
// worker prefetches (audit 2026-11 PMD-04).
//
// `main.ts` is a ~0.5 KB entry that `import()`s platform-browser, app.config
// and app.component, so Angular's `initial` budget only sees main's static
// imports (~0.5 MB) and can never notice what the game actually downloads
// before the title screen. What it downloads is the BOOT CLOSURE: main and
// everything it statically imports, plus every chunk a dynamic import in that
// initial set names, and everything THOSE statically import. On 2026-11-11
// (8ecdd431) that was 212 files and 11,498,552 bytes raw, of 16,893,160 bytes
// of JavaScript in the build: @pkmn/dex (1.8 MB), Phaser (1.4 MB), the
// generated catalogs from pmd-contracts (0.9 MB), the scenes, the learnsets.
// By 2026-12-03 it had grown to 317 files and 12,104,613 bytes and stopped a
// release deploy. PMD-04's second ticket then took @pkmn/dex off the path: it
// is a chunk of its own, which the preloader starts fetching once loading is
// done and the main menu awaits before it leaves for the game
// (`loadPmdDex`, src/app/shared/lib/pokemon-data/pmd-generations.ts).
// That brought it to 316 files and 10,283,267 bytes. A week of ordinary
// growth took it over the cap again on 2026-12-13 (10,478 KB on main, from
// 10,225 KB at release 2026.12.12+644e99c, spread over ~300 modules with no
// single new import). Three things the title screen never shows came off the
// path then: the dungeon HUD (`@defer` in base-ui-overlay, prefetched on
// idle), Set Out Exploring (`WorldMapService`'s lazy loader, prefetched when
// the square loads) and the Dev tools hub (`@defer` behind its gate), which
// brought it to 10,023 KB. By the 2026-12-18 release it was 10,718 KB, and
// the cap went up to 11 MiB for that release only. Then the six scenes the
// game chunk still bundled (the square, the Guild Grounds, the Landing, the
// camp, the quiz and the beach) moved into one chunk of their own
// (`shell/world-scenes.ts`), which the preloader warms while the title is up.
// That took ~1.1 MB off: 9,581 KB, and the cap came back to 10 MiB.
// By 2026-12-23 it was 10,125 KB. The seven dialogs only a scene opens by key
// (the shop, storage, the bulletin board, the credits roll, ...) moved from
// app.config.ts to the scenes' chunk (`shell/world-dialogs.ts`), and the
// story browser's banner went behind a `@defer`: about 500 KB off.
//
// What is left of the large inputs, for the next cut: Phaser (1.4 MB, the
// title screen IS Phaser), the pmd-contracts catalogs (below), zod's locales
// (~250 KB: the `z` namespace is materialized, so `z.locales` keeps every
// language), the zone registry (224 KB, read by the loading titles and the
// home grounds), the EoS exclusive items (181 KB, through the item registry,
// which builds an item from every row) and the dialogs `app.config.ts` still
// registers by key, each of which imports its component (Settings is the
// large one, and the main menu opens it).
//
// The pmd-contracts catalogs were 1 MB on 2026-12-25, two fifths of it tables
// nothing in the game reads. The package listed its modules as having side
// effects, so any import of its root kept every table built by a call
// (`Object.freeze([...])`). It says `"sideEffects": false` from the library
// change of 2026-12-25 on, and a table no code here uses is dropped: at the
// library's main of that day, 10,039 KB became 9,631 KB. Four large ones
// stay, because a start-up service reads each: the acquisition catalog
// (`registry.service.ts`), the species catalog (`roster-dex-no.ts`), the
// market items (through the library's market, board and wares modules) and
// the gift catalog (`gift.service.ts`). An `import()` does not move one
// while the package root exports it: esbuild places a module by the files
// that import it, the root re-exports the table, and the root is on the boot
// path. A subpath import has the same limit. So a table leaves only when no
// code here uses it, or when the root stops exporting it.
//
// This script runs after the production `ng build` (package.json's `build`,
// which the deploy runs; angular.json's production configuration writes
// `stats.json`, esbuild's metafile, beside `browser/`) and does two things:
//
// 1. **The cap.** It sums the closure's bytes and fails the build when they
//    pass `BOOT_JS_BUDGET.maxBytes`. The cap started at that measured value
//    plus about half a MiB (11.5 MiB), so a day's ordinary growth does not
//    stop a deploy but a new library on the boot path, the kind of
//    regression PMD-04 is about, does. When the closure shrinks a whole MiB
//    under the cap (PMD-04's second ticket, moving the dex off the path, did
//    that: the cap came down to 10 MiB) it prints a warning to lower the
//    cap, so the number keeps tracking the build.
//    A failure prints the largest boot chunks and what is inside them.
// 2. **The service worker.** ngsw-config.json lists every `/*.js` in a LAZY
//    `scripts` group, because a glob cannot name the boot closure (every
//    chunk is `chunk-<hash>.js`). Here, with the closure known, the boot
//    files move from that group into the prefetched `shell` group of the
//    built `ngsw.json`. A first visit then prefetches only what the page has
//    already asked for, not every chunk in the build, and the rest is cached
//    the first time the game imports it. The e2e build has no service
//    worker, so there is no `ngsw.json` there and this step is skipped.
//
// Usage (from apps/pmd-online/, after `ng build`):
//   node scripts/boot-js.mjs                    # the production build's dist
//   node scripts/boot-js.mjs --dist <dir>       # another build (holding stats.json)
// Tests: node --test scripts/boot-js.test.mjs (`test:boot-js`, part of `pnpm run test`).

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync } from 'node:zlib';
import { fileURLToPath, URL } from 'node:url';

/** The production build's output (angular.json's `outputPath`). */
export const DIST = fileURLToPath(new URL('../dist/apps/pmd-online/', import.meta.url));

const MIB = 1024 * 1024;

/**
 * The cap on the boot closure's raw bytes, and what it was when it was set.
 * Raise it only with a reason in the commit (a feature that genuinely has to
 * be on the title screen); lower it whenever the build gets smaller.
 */
export const BOOT_JS_BUDGET = {
    maxBytes: 10 * MIB,
    measured: {
        // The world scenes (the square, the Guild Grounds, the Landing, the
        // camp, the quiz and the beach) moved into a chunk of their own,
        // `shell/world-scenes.ts`. The cap was 11 MiB for the 2026-12-18
        // release (7c060c89a, 10,718 KB in build-sites run 50199967840), one
        // release over the 10 MiB it is back at. Measured on 5d747c512 with
        // that move (a local production build, 2026-12-18).
        date: '2026-12-18',
        commit: '5d747c512',
        bytes: 9_810_482,
        files: 385,
        allJsBytes: 21_545_309,
    },
};

/** How far under the cap the closure may fall before the cap should come down. */
export const RATCHET_SLACK_BYTES = 1 * MIB;

/** The service worker group every script starts in (ngsw-config.json). */
export const LAZY_SCRIPTS_GROUP = 'scripts';
/** The prefetched group the boot closure moves into. */
export const SHELL_GROUP = 'shell';

const isJs = file => file.endsWith('.js');

/** The output esbuild built from `src/main.ts`. */
export function findEntry(metafile) {
    const entries = Object.entries(metafile.outputs ?? {})
        .filter(
            ([file, output]) => isJs(file) && /(^|\/)src\/main\.ts$/.test(output.entryPoint ?? ''),
        )
        .map(([file]) => file);
    if (entries.length !== 1) {
        throw new Error(
            `stats.json should hold exactly one output built from src/main.ts, found ${entries.length}`,
        );
    }
    return entries[0];
}

/** Every output reachable from `roots` through static imports, roots included. */
function staticClosure(outputs, roots) {
    const seen = new Set();
    const stack = [...roots];
    while (stack.length) {
        const file = stack.pop();
        if (seen.has(file)) continue;
        const output = outputs[file];
        if (!output)
            throw new Error(`stats.json imports ${file}, which it does not list as an output`);
        seen.add(file);
        for (const edge of output.imports ?? []) {
            if (edge.kind === 'import-statement' && !edge.external) stack.push(edge.path);
        }
    }
    return seen;
}

/**
 * The boot closure of an esbuild metafile: main's static closure (what the
 * page loads), every chunk a dynamic import in THAT set names (what main.ts
 * awaits before bootstrapping), and their static closures. A dynamic import
 * further down (a lazy route, a 3D view, a `@defer`) is not on the path.
 */
export function bootClosure(metafile) {
    const outputs = metafile.outputs ?? {};
    const entry = findEntry(metafile);
    const initial = staticClosure(outputs, [entry]);
    const firstDynamic = [...initial].flatMap(file =>
        (outputs[file].imports ?? [])
            .filter(edge => edge.kind === 'dynamic-import' && !edge.external)
            .map(edge => edge.path),
    );
    const boot = staticClosure(outputs, [...initial, ...firstDynamic]);
    const files = [...boot].filter(isJs).sort();
    const allJs = Object.keys(outputs).filter(isJs);
    const sum = list => list.reduce((total, file) => total + outputs[file].bytes, 0);
    return {
        entry,
        initialFiles: [...initial].filter(isJs).sort(),
        initialBytes: sum([...initial].filter(isJs)),
        files,
        bytes: sum(files),
        allJsFiles: allJs.length,
        allJsBytes: sum(allJs),
    };
}

/** Pass or fail against the cap, plus whether the cap has fallen behind. */
export function checkBudget(bytes, budget = BOOT_JS_BUDGET, slack = RATCHET_SLACK_BYTES) {
    return { ok: bytes <= budget.maxBytes, lower: bytes < budget.maxBytes - slack };
}

const short = path => path.replace(/^.*node_modules\//, '').replace(/^(\.\.\/)+/, '');

/** The largest boot chunks and their largest inputs, for a failure to name. */
export function largestChunks(metafile, files, count = 10) {
    const outputs = metafile.outputs;
    return [...files]
        .sort((a, b) => outputs[b].bytes - outputs[a].bytes)
        .slice(0, count)
        .map(file => ({
            file,
            bytes: outputs[file].bytes,
            inputs: Object.entries(outputs[file].inputs ?? {})
                .sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput)
                .slice(0, 3)
                .map(([path, input]) => ({ path: short(path), bytes: input.bytesInOutput })),
        }));
}

/**
 * The built `ngsw.json` with the boot closure moved from the lazy `scripts`
 * group into the prefetched `shell` group. Pure; throws when the manifest
 * does not have the shape ngsw-config.json gives it, or a boot file is in
 * neither group (a script the worker would never cache).
 */
export function prefetchBootClosure(manifest, bootFiles) {
    const groups = manifest.assetGroups ?? [];
    const shell = groups.find(group => group.name === SHELL_GROUP);
    const scripts = groups.find(group => group.name === LAZY_SCRIPTS_GROUP);
    if (!shell || shell.installMode !== 'prefetch') {
        throw new Error(`ngsw.json has no prefetched "${SHELL_GROUP}" group`);
    }
    if (!scripts || scripts.installMode !== 'lazy') {
        throw new Error(
            `ngsw.json has no lazy "${LAZY_SCRIPTS_GROUP}" group: ngsw-config.json should list /*.js there`,
        );
    }
    const boot = new Set(bootFiles.map(file => `/${file}`));
    const missing = [...boot].filter(
        url => !scripts.urls.includes(url) && !shell.urls.includes(url),
    );
    if (missing.length) {
        throw new Error(
            `ngsw.json lists no group for ${missing.length} boot file(s): ${missing
                .slice(0, 5)
                .join(', ')}`,
        );
    }
    const moving = scripts.urls.filter(url => boot.has(url));
    return {
        ...manifest,
        assetGroups: groups.map(group => {
            if (group === shell) return { ...group, urls: [...group.urls, ...moving] };
            if (group === scripts)
                return { ...group, urls: group.urls.filter(url => !boot.has(url)) };
            return group;
        }),
    };
}

const kb = bytes => `${(bytes / 1024).toLocaleString('en-US', { maximumFractionDigits: 0 })} KB`;

function gzipBytes(browserDir, files) {
    let total = 0;
    for (const file of files) {
        const path = join(browserDir, file);
        if (!existsSync(path)) return null;
        total += gzipSync(readFileSync(path)).length;
    }
    return total;
}

export function main(argv, { out = process.stdout, err = process.stderr, env = process.env } = {}) {
    let dist = DIST;
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--dist' && argv[i + 1]) dist = argv[++i];
        else {
            err.write(
                `[boot-js] Unknown argument ${argv[i]}. Usage: node scripts/boot-js.mjs [--dist <dir>]\n`,
            );
            return 2;
        }
    }
    const statsPath = join(dist, 'stats.json');
    if (!existsSync(statsPath)) {
        err.write(
            `[boot-js] No ${statsPath}. The production build writes it (angular.json: statsJson); ` +
                `build first, from apps/pmd-online/: pnpm run build\n`,
        );
        return 1;
    }
    const metafile = JSON.parse(readFileSync(statsPath, 'utf8'));
    const closure = bootClosure(metafile);
    const browserDir = join(dist, 'browser');
    const gzip = gzipBytes(browserDir, closure.files);
    const verdict = checkBudget(closure.bytes);
    const cap = BOOT_JS_BUDGET.maxBytes;

    const lines = [
        `[boot-js] Boot closure: ${closure.files.length} files, ${kb(closure.bytes)} raw` +
            (gzip === null ? '' : `, ${kb(gzip)} gzip`) +
            ` (cap ${kb(cap)}); all JS ${closure.allJsFiles} files, ${kb(closure.allJsBytes)}.`,
    ];
    const report = largestChunks(metafile, closure.files).map(
        chunk =>
            `  ${chunk.file} ${kb(chunk.bytes)}: ${chunk.inputs
                .map(input => `${input.path} ${kb(input.bytes)}`)
                .join(', ')}`,
    );
    if (!verdict.ok) {
        err.write(
            `${lines[0]}\n[boot-js] The boot path is ${kb(closure.bytes - cap)} over its cap ` +
                `(BOOT_JS_BUDGET in scripts/boot-js.mjs). Move what the title screen does not need behind a ` +
                `dynamic import; raise the cap only with a reason. Largest boot chunks:\n${report.join(
                    '\n',
                )}\n`,
        );
    } else {
        out.write(`${lines[0]}\n`);
        if (verdict.lower) {
            const message =
                `The boot closure is ${kb(cap - closure.bytes)} under its cap: lower ` +
                `BOOT_JS_BUDGET.maxBytes in scripts/boot-js.mjs to hold the gain.`;
            out.write(
                env.GITHUB_ACTIONS
                    ? `::warning title=pmd-online boot JS::${message}\n`
                    : `[boot-js] ${message}\n`,
            );
        }
    }
    if (env.GITHUB_STEP_SUMMARY) {
        appendFileSync(
            env.GITHUB_STEP_SUMMARY,
            `### pmd-online boot JS\n\n${closure.files.length} files, ${kb(closure.bytes)} raw` +
                (gzip === null ? '' : `, ${kb(gzip)} gzip`) +
                `, cap ${kb(cap)}: ${verdict.ok ? 'within' : '**over**'}.\n\n` +
                `| chunk | raw | largest inputs |\n|---|---|---|\n` +
                largestChunks(metafile, closure.files)
                    .map(
                        chunk =>
                            `| ${chunk.file} | ${kb(chunk.bytes)} | ${chunk.inputs
                                .map(input => input.path)
                                .join(', ')} |`,
                    )
                    .join('\n') +
                '\n',
        );
    }
    if (!verdict.ok) return 1;

    const ngswPath = join(browserDir, 'ngsw.json');
    if (!existsSync(ngswPath)) {
        out.write(
            '[boot-js] No ngsw.json (a build without the service worker): nothing to prefetch.\n',
        );
        return 0;
    }
    const manifest = prefetchBootClosure(JSON.parse(readFileSync(ngswPath, 'utf8')), closure.files);
    writeFileSync(ngswPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const lazy = manifest.assetGroups.find(group => group.name === LAZY_SCRIPTS_GROUP).urls.length;
    out.write(
        `[boot-js] ngsw.json: ${closure.files.length} boot scripts prefetched, ${lazy} left lazy.\n`,
    );
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    try {
        process.exitCode = main(process.argv.slice(2));
    } catch (error) {
        process.stderr.write(
            `[boot-js] ${error instanceof Error ? error.message : String(error)}\n`,
        );
        process.exitCode = 1;
    }
}
