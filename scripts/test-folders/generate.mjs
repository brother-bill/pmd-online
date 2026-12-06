#!/usr/bin/env node
/**
 * Writes the per-folder unit test tasks (README.md here): one turbo task
 * `//#test:folder:<name>` per test folder, whose inputs are that folder's
 * import closure (graph.mjs), a `test:folder:<name>` script that runs it, and
 * `test:folders`, which checks this output is current and then runs them all.
 *
 *   node scripts/test-folders/generate.mjs           write turbo.json and package.json
 *   node scripts/test-folders/generate.mjs --check   exit 1 when either is stale
 *   node scripts/test-folders/generate.mjs --report  print each folder's closure and why it is wide
 *
 * The tasks live in turbo.json between the `BEGIN test-folders` and
 * `END test-folders` comments, and the scripts in package.json right after
 * `test:dir`. Everything else in both files is left as it is.
 *
 * Tests: node --test scripts/test-folders/*.test.mjs (`test:test-folders`)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { buildPlan, SPEC_SUFFIX } from './graph.mjs';

const APP = resolve(fileURLToPath(new URL('../../', import.meta.url)));

export const BEGIN = '// BEGIN test-folders';
export const END = '// END test-folders';
export const TASK_PREFIX = 'test:folder:';
export const ALL_SCRIPT = 'test:folders';
/** The script the folder scripts are written after. */
const ANCHOR_SCRIPT = 'test:dir';

/** Every folder runs alone: each `ng test` builds the whole spec program (~6 GiB). */
export const TURBO_FLAGS = ['--concurrency=1', '--continue'];

const HEAP = 'NODE_OPTIONS="--max-old-space-size=6144 ${NODE_OPTIONS:-}"';

/** The command a folder's script runs. */
export function folderCommand(folder) {
    if (folder.kind === 'scripts') {
        return `node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs --test '${folder.dir}/**/*${SPEC_SUFFIX}'`;
    }
    // A directory glob: a single file's --include changes what the AOT
    // compiler sees (CLAUDE.md). ng-test.mjs is `ng test` that lets the spec
    // program's compilation go before bundling, as `pnpm run test` does.
    return `${HEAP} node scripts/ng-test.mjs --watch=false --include='${folder.dir}/**/*${SPEC_SUFFIX}'`;
}

/** The scripts this writes, in order. */
export function folderScripts(plan) {
    const scripts = {};
    for (const folder of plan) scripts[`${TASK_PREFIX}${folder.name}`] = folderCommand(folder);
    scripts[ALL_SCRIPT] = [
        'node scripts/test-folders/generate.mjs --check',
        ['node scripts/turbo-run.mjs', ...plan.map(folder => `${TASK_PREFIX}${folder.name}`), ...TURBO_FLAGS].join(' '),
    ].join(' && ');
    return scripts;
}

/** The turbo task definitions this writes, keyed `//#test:folder:<name>`. */
export function folderTasks(plan) {
    const tasks = {};
    for (const folder of plan) {
        tasks[`//#${TASK_PREFIX}${folder.name}`] = {
            // As the whole-suite task: a run that rewrites goldens is never the replay of one that does not.
            ...(folder.kind === 'ng' ? { env: ['UPDATE_GOLDENS'] } : {}),
            inputs: folder.inputs,
            outputs: [],
        };
    }
    return tasks;
}

const INDENT = '        ';

/**
 * The generated block of turbo.json, markers included, each line indented as
 * a task. `last`: nothing follows it under `tasks`, so its final entry takes
 * no comma.
 */
export function turboBlock(plan, last = false) {
    const lines = [
        `${INDENT}${BEGIN}`,
        `${INDENT}// One task per test folder, with that folder's import closure as its`,
        `${INDENT}// inputs. Written by scripts/test-folders/generate.mjs (README.md there):`,
        `${INDENT}// regenerate rather than edit. \`pnpm run test:folders\` runs them, after`,
        `${INDENT}// \`generate.mjs --check\` has confirmed they still match the graph.`,
    ];
    const entries = Object.entries(folderTasks(plan));
    for (const [i, [key, task]] of entries.entries()) {
        const body = JSON.stringify(task, null, 4)
            .split('\n')
            .map((line, i) => (i === 0 ? line : `${INDENT}${line}`))
            .join('\n')
            // Short arrays on one line, as the hand-written tasks have them.
            .replace(/\[\n\s+("[^"\n]*")\n\s+\]/g, '[$1]')
            .replace(/\[\n\s+\]/g, '[]');
        lines.push(`${INDENT}${JSON.stringify(key)}: ${body}${last && i === entries.length - 1 ? '' : ','}`);
    }
    lines.push(`${INDENT}${END}`);
    return lines.join('\n');
}

/** Whether only comment lines and the closing brace of `tasks` follow a position. */
const tasksEnd = rest => /^\s*\}/.test(rest.replace(/^\s*\/\/.*$/gm, ''));

/**
 * turbo.json's text with the block replaced, or put first under `tasks`.
 * `blockFor(last)` is the block, told whether it ends `tasks`.
 */
export function withTurboBlock(text, blockFor) {
    const start = text.indexOf(`${INDENT}${BEGIN}`);
    if (start >= 0) {
        const endMarker = text.indexOf(END, start);
        if (endMarker < 0) throw new Error(`turbo.json has "${BEGIN}" but no "${END}"`);
        const end = text.indexOf('\n', endMarker);
        return `${text.slice(0, start)}${blockFor(tasksEnd(text.slice(end)))}${text.slice(end)}`;
    }
    const tasks = /^ {4}"tasks": \{\n/m.exec(text);
    if (!tasks) throw new Error('turbo.json has no `"tasks": {` line to put the folder tasks under');
    const at = tasks.index + tasks[0].length;
    return `${text.slice(0, at)}${blockFor(tasksEnd(text.slice(at)))}\n${text.slice(at)}`;
}

/** package.json's text with the folder scripts replaced, right after `test:dir`. */
export function withFolderScripts(text, plan) {
    const pkg = JSON.parse(text);
    const generated = folderScripts(plan);
    const scripts = {};
    let placed = false;
    for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
        if (name.startsWith(TASK_PREFIX) || name === ALL_SCRIPT) continue;
        scripts[name] = command;
        if (name === ANCHOR_SCRIPT) {
            Object.assign(scripts, generated);
            placed = true;
        }
    }
    if (!placed) Object.assign(scripts, generated);
    pkg.scripts = scripts;
    return `${JSON.stringify(pkg, null, 4)}\n`;
}

/** Both files as they should read for a plan: `{ turbo, pkg }`. */
export function render(root, plan) {
    return {
        turbo: withTurboBlock(readFileSync(join(root, 'turbo.json'), 'utf8'), last => turboBlock(plan, last)),
        pkg: withFolderScripts(readFileSync(join(root, 'package.json'), 'utf8'), plan),
    };
}

/** A line per folder: specs, closure, inputs, and why it was widened. */
export function report(plan) {
    const lines = [];
    for (const folder of plan) {
        lines.push(
            `${folder.name}: ${folder.specs} specs, ${folder.closure} files in the closure, ${folder.files.length} with the run's own, ${folder.inputs.length} inputs`,
        );
        for (const dir of folder.dirs) lines.push(`    reads ${dir}/ whole`);
        for (const reason of folder.wide) lines.push(`    wide: ${reason}`);
    }
    return lines.join('\n');
}

/**
 * The command line. `build` is how the plan is made (a spec hands in its
 * fixture's); exits 1 from `--check` when either file is stale.
 */
export function main(argv, root = APP, build = buildPlan) {
    const plan = build(root);
    if (argv.includes('--report')) {
        console.log(report(plan));
        return 0;
    }
    const { turbo, pkg } = render(root, plan);
    const stale = [
        ['turbo.json', turbo],
        ['package.json', pkg],
    ].filter(([file, text]) => readFileSync(join(root, file), 'utf8') !== text);
    if (argv.includes('--check')) {
        if (stale.length === 0) {
            console.log(`[test-folders] ${plan.length} folder tasks match the import graph`);
            return 0;
        }
        console.error(
            `[test-folders] ${stale.map(([file]) => file).join(' and ')} no longer match the import graph; ` +
                'run `node scripts/test-folders/generate.mjs` and commit the result',
        );
        return 1;
    }
    for (const [file, text] of stale) writeFileSync(join(root, file), text);
    console.log(
        stale.length
            ? `[test-folders] wrote ${stale.map(([file]) => file).join(' and ')} (${plan.length} folders)`
            : `[test-folders] up to date (${plan.length} folders)`,
    );
    return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
