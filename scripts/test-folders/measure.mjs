#!/usr/bin/env node
/**
 * The numbers in README.md here: how many folders there are, how big their
 * closures are, and how many folder tasks each of the last N commits would
 * have sent back to run (a hash that changed).
 *
 *   node scripts/test-folders/measure.mjs [--commits 50] [--from <rev>] [--json <file>]
 *
 * Each commit's plan is built at that commit, in a scratch worktree beside
 * this checkout's node_modules, so a folder's inputs are the ones it had
 * then. A folder misses at a commit when:
 *
 *   - turbo.json changed: turbo hashes the whole file into every task, so a
 *     changed task block (any closure that gained or lost an input), or any
 *     other edit to it, sends every folder back; or
 *   - a file the commit changed (either side of a rename) is one of the
 *     folder's inputs at that commit.
 *
 * It reports the file-level inputs this generator writes, the same graph at
 * directory level (every file beside one in the closure, which changes the
 * block less often), and the static "folder + shared + core" inputs the
 * import graph replaced, which never change the block.
 *
 * The submodules (libs/kit, libs/pmd-shared) are this checkout's at every
 * commit: their structure barely moves, and a bump counts as the files it
 * changed. The commits are first-parent history of HEAD. Nothing is written
 * but the scratch worktree, which is removed at the end.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readdirSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { buildPlan, findFolders, GLOBAL_GLOBS, isInput, listFiles, NG_GLOBAL_FILES, SCRIPTS_GLOBAL_FILES } from './graph.mjs';

const APP = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const git = (args, cwd = APP) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

/** The static inputs the graph replaced: the folder, shared, core, the test helpers and the run's config. */
export function staticInputs(folder) {
    const config = folder.kind === 'ng' ? NG_GLOBAL_FILES : SCRIPTS_GLOBAL_FILES;
    return [`${folder.dir}/**`, 'src/app/shared/**', 'src/app/core/**', 'src/testing/**', 'libs/**', 'config/**', '*.ts', ...config, ...GLOBAL_GLOBS];
}

/** The submodules (libs/kit, libs/pmd-shared): `git ls-files` sees each as one entry. */
const submodules = () =>
    git(['ls-files', '-s'])
        .split('\n')
        .filter(line => line.startsWith('160000 '))
        .map(line => line.split('\t')[1]);

/** Every file of a submodule in this checkout, repository-relative. */
const submoduleFiles = path => git(['ls-files'], join(APP, path)).split('\n').filter(Boolean).map(file => `${path}/${file}`);

/**
 * The files a commit changed, both sides of a rename. A submodule bump is
 * the files it changed between the two commits, when this checkout's
 * submodule has both, and every file of it otherwise.
 */
export function changedFiles(sha, cwd = APP) {
    const out = git(['diff', '--raw', '-M', `${sha}^`, sha], cwd);
    return out
        .split('\n')
        .filter(Boolean)
        .flatMap(line => {
            const [meta, ...paths] = line.split('\t');
            const [oldMode, newMode, oldSha, newSha] = meta.slice(1).split(' ');
            if (oldMode !== '160000' && newMode !== '160000') return paths;
            const path = paths[0];
            try {
                return git(['diff', '--name-only', oldSha, newSha], join(APP, path)).split('\n').filter(Boolean).map(file => `${path}/${file}`);
            } catch {
                return existsSync(join(APP, path)) ? submoduleFiles(path) : paths;
            }
        });
}

const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Each folder's inputs at a commit, per granularity: `{ file: Map<name, inputs>, dir: …, static: … }`. */
function planAt(worktree, sha) {
    const links = submodules();
    // The scratch worktree never initializes the submodules: their folders are
    // this checkout's, linked in, so the graph reaches the libraries' source.
    for (const path of links) {
        const at = join(worktree, path);
        if (existsSync(at) && lstatSync(at).isSymbolicLink()) unlinkSync(at);
    }
    git(['checkout', '--quiet', '--detach', '--force', sha], worktree);
    git(['clean', '--quiet', '-fdx', '-e', 'node_modules', '-e', 'libs/*/*/node_modules'], worktree);
    for (const path of links) {
        const at = join(worktree, path);
        if (existsSync(at) && readdirSync(at).length === 0) rmdirSync(at);
        if (!existsSync(at)) symlinkSync(join(APP, path), at);
    }
    linkDependencies(worktree);
    const files = [...new Set([...listFiles(worktree), ...links.flatMap(submoduleFiles)])].sort();
    const plan = buildPlan(worktree, { files, granularities: ['file', 'dir'] });
    const by = granularity => new Map(plan.map(folder => [folder.name, folder.inputsBy[granularity]]));
    return {
        plan,
        file: by('file'),
        dir: by('dir'),
        static: new Map(findFolders(files).map(folder => [folder.name, staticInputs(folder)])),
    };
}

/** node_modules from this checkout into the worktree: the root's, and each nested library's that the commit has. */
function linkDependencies(worktree) {
    if (!existsSync(join(worktree, 'node_modules'))) symlinkSync(join(APP, 'node_modules'), join(worktree, 'node_modules'));
    for (const group of ['libs/kit', 'libs/pmd-shared']) {
        if (!existsSync(join(APP, group))) continue;
        for (const lib of readdirSync(join(APP, group))) {
            const from = join(APP, group, lib, 'node_modules');
            const to = join(worktree, group, lib, 'node_modules');
            if (existsSync(from) && existsSync(join(worktree, group, lib)) && !existsSync(to)) symlinkSync(from, to);
        }
    }
}

const sameInputs = (a, b) => a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => x === b[i]);

export function measure({ commits = 50, from = 'HEAD' } = {}) {
    const shas = git(['rev-list', '--first-parent', `--max-count=${commits}`, from]).trim().split('\n');
    const scratch = mkdtempSync(join(tmpdir(), 'pmd-test-folders-'));
    const worktree = join(scratch, 'tree');
    git(['worktree', 'add', '--quiet', '--detach', worktree, shas.at(-1)]);
    const plans = new Map();
    const at = sha => {
        if (!plans.has(sha)) plans.set(sha, planAt(worktree, sha));
        return plans.get(sha);
    };
    const rows = [];
    try {
        for (const sha of shas) {
            const after = at(sha);
            const before = at(git(['rev-parse', `${sha}^`]).trim());
            const changed = changedFiles(sha);
            const turboEdited = changed.includes('turbo.json');
            const row = { sha: sha.slice(0, 9), subject: git(['log', '-1', '--format=%s', sha]).trim(), changed: changed.length, folders: after.file.size };
            for (const granularity of ['file', 'dir', 'static']) {
                const now = after[granularity];
                const then = before[granularity];
                // The generated block differs: what --check would have flagged, and a new turbo.json.
                const blockChanged = granularity !== 'static' && [...new Set([...now.keys(), ...then.keys()])].some(name => !sameInputs(now.get(name), then.get(name)));
                const missed = [...now.entries()].filter(
                    ([, inputs]) => turboEdited || blockChanged || changed.some(file => isInput(inputs, file)),
                );
                row[granularity] = { missed: missed.length, blockChanged, byInput: missed.map(([name]) => name) };
            }
            rows.push(row);
            console.error(`${row.sha} ${String(row.changed).padStart(4)} files  file ${row.file.missed}/${row.folders}${row.file.blockChanged ? '*' : ''}  dir ${row.dir.missed}/${row.folders}${row.dir.blockChanged ? '*' : ''}  static ${row.static.missed}/${row.folders}  ${row.subject.slice(0, 60)}`);
        }
    } finally {
        git(['worktree', 'remove', '--force', worktree]);
        rmSync(scratch, { recursive: true, force: true });
    }

    const head = plans.get(shas[0]).plan;
    const summary = {
        commits: rows.length,
        folders: head.length,
        medianClosure: median(head.map(folder => folder.closure)),
        medianInputFiles: median(head.map(folder => folder.files.length)),
        closures: Object.fromEntries(head.map(folder => [folder.name, { specs: folder.specs, closure: folder.closure, withRun: folder.files.length, readsWhole: folder.dirs }])),
    };
    for (const granularity of ['file', 'dir', 'static']) {
        const missed = rows.map(row => row[granularity].missed);
        const total = rows.reduce((sum, row) => sum + row.folders, 0);
        summary[granularity] = {
            hitRate: 1 - missed.reduce((a, b) => a + b, 0) / total,
            medianMissed: median(missed),
            commitsMissingAll: rows.filter(row => row[granularity].missed === row.folders).length,
            commitsMissingNone: rows.filter(row => row[granularity].missed === 0).length,
            blockChanges: rows.filter(row => row[granularity].blockChanged).length,
        };
    }
    summary.turboJsonEdits = rows.filter(row => row.file.missed === row.folders && !row.file.blockChanged && !row.dir.blockChanged).length;
    return { summary, rows };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const flag = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
    const result = measure({ commits: Number(flag('--commits') ?? 50), from: flag('--from') ?? 'HEAD' });
    if (flag('--json')) writeFileSync(flag('--json'), `${JSON.stringify(result, null, 2)}\n`);
    const { summary } = result;
    console.log(`folders ${summary.folders}; median closure ${summary.medianClosure} files (${summary.medianInputFiles} with the run's own config and setup files)`);
    for (const granularity of ['file', 'dir', 'static']) {
        const s = summary[granularity];
        console.log(
            `${granularity.padEnd(6)} hit rate ${(s.hitRate * 100).toFixed(1)}% over ${summary.commits} commits; median ${s.medianMissed} folders re-run per commit; ` +
                `${s.commitsMissingNone} commits re-ran none, ${s.commitsMissingAll} re-ran all; the generated block changed in ${s.blockChanges}`,
        );
    }
}
