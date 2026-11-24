// What Playwright may do inside a fleet agent job: a few named specs, on one
// worker, time-boxed, one run per machine at a time. Never the whole suite.
//
// History. The e2e exemption (guidelines/PROJECT.md, Definition of Done step
// 5) was a prompt, and a prompt did not hold. Jobs #2098, #2102, #2105 and
// #2112 (2026-10-04) each ran the whole pmd-online suite from
// apps/pmd-online/e2e anyway: the browsers filled the container's
// --pids-limit ("peak 512 of 512 container tasks"), a thread spawn failed and
// the job aborted with exit 134. So this guard refused every run (PR #769).
// That cost showed on 2026-11-22: agents shipped UI and specs they had never
// run (friend-area-collision.spec.ts and walker-wall-clearance.spec.ts both
// failed on their first real run), so the owner asked for a narrow, enforced
// allowance instead of a blanket refusal.
//
// The rule, enforced here rather than asked for:
//   - one to FLEET_E2E_MAX_SPECS (3) spec FILES named on the command line,
//     each one an existing file: a bare run, a directory or a fourth file is
//     refused;
//   - `--workers`, `--retries` and `--global-timeout` are ignored and pinned
//     to 1, 0 and what is left of FLEET_E2E_BUDGET_MS (8 minutes for the
//     whole invocation, waiting included);
//   - one run per machine at a time: a second waits for the first, and skips
//     (exit 0, "NOT RUN") rather than fail when the slot does not free in time.
//
// How. The runner sets FLEET_AGENT_JOB=1 in every agent job's environment
// (apps/fleet-runner, `AGENT_JOB_ENV`) and nowhere else, and every Playwright
// config in the repository calls `refuseE2eInFleetAgentJob()` before it
// returns a config. In an agent job the call reads `process.argv` (Playwright
// loads the config in the CLI's own process, before any web server or browser
// exists), refuses a run outside the rule by throwing, and otherwise does not
// return: it runs the same command again under config/fleet-e2e-run.mjs, with
// the pinned flags appended (Playwright's command line beats its config, so
// no config has to change), holding the machine's lock and a hard deadline,
// and exits with that run's code. The re-run carries FLEET_E2E_SUPERVISED, so
// its own config load, and its workers', pass through.
//
// The allowance needs the runner's machine-wide state directory
// (FLEET_E2E_STATE_DIR, mounted into every agent container on the machine):
// it holds the lock and the e2e bundle cache (scripts/fleet-e2e-bundle.mjs).
// A runner that predates it does not set it, and there every run is refused
// as before: an old runner also still kills Playwright runs on sight.
//
// CI, deploy-time e2e and the operator's shell never set FLEET_AGENT_JOB, so
// for them nothing changes.
//
// The rule is the superproject's: its runner, its lock and its supervisor.
// So the guard looks for the superproject first (config/fleet-e2e-run.mjs
// above the config or the working directory, `findSupervisor`), and where
// there is none, a repository checked out on its own, it allows the run: there
// is no supervisor to hand it to and no machine slot to hold. Inside
// singularity, an agent job's run is bounded exactly as above.
//
// Plain ESM with no dependencies, like test-workers.mjs beside it. A repository
// that ships as a submodule keeps its own byte-for-byte copy (pmd-online's is
// apps/pmd-online/config/fleet-e2e-guard.mjs), so it imports nothing from the
// superproject; `node scripts/config-copies/check-copies.mjs` compares them.
// Tests: node --test config/fleet-e2e-guard.test.mjs

import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import process from 'node:process';

/** The variable the fleet runner sets in an agent job, and only there. */
export const FLEET_AGENT_JOB_ENV = 'FLEET_AGENT_JOB';

/**
 * The machine-wide directory the runner mounts into every agent container,
 * for the e2e lock and the bundle cache. Unset means a runner that predates
 * the allowance, and then nothing runs.
 */
export const FLEET_E2E_STATE_ENV = 'FLEET_E2E_STATE_DIR';

/**
 * Set by config/fleet-e2e-run.mjs on the run it starts, and inherited by
 * Playwright's workers. Not for agents: setting it by hand skips the lock and
 * the deadline, and the guard still checks the pinned flags.
 */
export const FLEET_E2E_SUPERVISED_ENV = 'FLEET_E2E_SUPERVISED';

/** Spec files one invocation may name. */
export const FLEET_E2E_MAX_SPECS = 3;

/** The whole invocation, waiting for the machine's slot included. */
export const FLEET_E2E_BUDGET_MS = 8 * 60_000;

/** What every refusal says: one sentence, what IS allowed. */
export const FLEET_E2E_ALLOWED =
    `a fleet agent job may run 1-${FLEET_E2E_MAX_SPECS} named spec files ` +
    '(e.g. `npx playwright test tests/foo.spec.ts`), on one worker with no retries ' +
    `and at most ${FLEET_E2E_BUDGET_MS / 60_000} minutes; the full suite runs in CI.`;

/**
 * What a run refused outright says, when this process is not a Playwright
 * `test` command (a script that imports the config, an IDE, a test server).
 * Kept as the constant's name for the configs' and the runner's sake.
 */
export const FLEET_E2E_REFUSAL = `e2e refused: ${FLEET_E2E_ALLOWED}`;

/** What a runner without the state directory gets. */
export const FLEET_E2E_UNSUPPORTED =
    `e2e refused: this fleet runner predates the named-spec allowance (${FLEET_E2E_STATE_ENV} ` +
    'is unset), so e2e is left to CI here.';

/** The supervisor this guard hands an allowed run to, beside it in `config/`. */
export const FLEET_E2E_RUNNER_FILE = 'fleet-e2e-run.mjs';

/**
 * Find config/fleet-e2e-run.mjs from where the run was started.
 *
 * Not `import.meta.url`: Playwright compiles a config's imports through its
 * own Babel transform, which turns a module that mentions `import.meta` into
 * CommonJS that Node then evaluates as ESM ("exports is not defined in ES
 * module scope"), so the config would fail to load everywhere, CI included.
 * Walking up from the config's directory, or the working directory, finds it
 * for every config inside the superproject, a submodule's included. `null`
 * means no superproject: a repository checked out on its own.
 *
 * @param {readonly string[]} starts
 */
export function findSupervisor(starts) {
    for (const start of starts) {
        let dir = resolve(start);
        for (;;) {
            const candidate = join(dir, 'config', FLEET_E2E_RUNNER_FILE);
            if (existsSync(candidate)) return candidate;
            const parent = dirname(dir);
            if (parent === dir) break;
            dir = parent;
        }
    }
    return null;
}

/**
 * Playwright `test` options that take a value (1.60, `playwright test --help`),
 * so the value is not read as a spec. `optional` ones take the next argument
 * only when it does not start with `-`, as commander does; `variadic` ones take
 * every following argument that does not.
 */
const VALUE_OPTIONS = new Map([
    ['--browser', 'required'],
    ['-c', 'required'],
    ['--config', 'required'],
    ['--debug', 'optional'],
    ['--global-timeout', 'required'],
    ['-g', 'required'],
    ['--grep', 'required'],
    ['--grep-invert', 'required'],
    ['--max-failures', 'required'],
    ['--output', 'required'],
    ['--only-changed', 'optional'],
    ['--project', 'variadic'],
    ['--repeat-each', 'required'],
    ['--reporter', 'required'],
    ['--retries', 'required'],
    ['--run-agents', 'optional'],
    ['--shard', 'required'],
    ['--test-list', 'required'],
    ['--test-list-invert', 'required'],
    ['--timeout', 'required'],
    ['--trace', 'required'],
    ['--tsconfig', 'required'],
    ['--ui-host', 'required'],
    ['--ui-port', 'required'],
    ['-u', 'optional'],
    ['--update-snapshots', 'optional'],
    ['--update-source-method', 'required'],
    ['-j', 'required'],
    ['--workers', 'required'],
]);

/** Options the guard drops and sets itself. */
const PINNED = new Set(['-j', '--workers', '--retries', '--global-timeout']);

/** Options that turn a bounded run into an unbounded or interactive one. */
const FORBIDDEN = new Set(['--ui', '--ui-host', '--ui-port', '--debug', '--repeat-each']);

/**
 * Split the arguments after `playwright test` the way Playwright's CLI does.
 *
 * Returns `options` (name → last value, `true` for a flag), `positionals` (the
 * test filters, which is where spec files go) and `rest`: the arguments minus
 * the pinned options, in order, which is what the supervised run is given.
 *
 * An option this table does not know is taken as a flag. If it really takes
 * a value, that value lands among the positionals, is not a spec file, and the
 * run is refused: unknown fails closed.
 *
 * @param {readonly string[]} args
 */
export function parsePlaywrightTestArgs(args) {
    const options = new Map();
    const positionals = [];
    const rest = [];
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === '--') {
            // Everything after a bare `--` is positional to commander.
            for (const later of args.slice(i + 1)) {
                positionals.push(later);
                rest.push(later);
            }
            break;
        }
        if (!arg.startsWith('-') || arg === '-') {
            positionals.push(arg);
            rest.push(arg);
            continue;
        }
        let name = arg;
        let value;
        const eq = arg.indexOf('=');
        if (arg.startsWith('--') && eq > 0) {
            name = arg.slice(0, eq);
            value = arg.slice(eq + 1);
        } else if (!arg.startsWith('--') && arg.length > 2 && VALUE_OPTIONS.has(arg.slice(0, 2))) {
            // `-j4`, `-cfoo.ts`: a short option with its value attached.
            name = arg.slice(0, 2);
            value = arg.slice(2).replace(/^=/, '');
        }
        const kind = VALUE_OPTIONS.get(name);
        const taken = [arg];
        if (value === undefined && kind === 'required' && i + 1 < args.length) {
            value = args[++i];
            taken.push(value);
        } else if (value === undefined && kind === 'optional') {
            const next = args[i + 1];
            if (next !== undefined && !next.startsWith('-')) {
                value = next;
                taken.push(args[++i]);
            }
        } else if (value === undefined && kind === 'variadic') {
            const values = [];
            while (i + 1 < args.length && !args[i + 1].startsWith('-')) {
                values.push(args[++i]);
                taken.push(args[i]);
            }
            value = values.join(',');
        }
        options.set(name, value ?? true);
        if (!PINNED.has(name)) rest.push(...taken);
    }
    return { options, positionals, rest };
}

/**
 * Where a Playwright CLI process's `test` arguments start, or -1 when this
 * process is not `playwright test`: a worker, a script that imports the
 * config, another subcommand. `argv[1]` is the CLI's `cli.js` however it was
 * reached (`npx playwright`, `pnpm exec`, a package script, `node .../cli.js`).
 *
 * @param {readonly string[]} argv
 */
export function playwrightTestArgsStart(argv) {
    const script = argv[1] ?? '';
    const isCli =
        /(?:^|[\\/])(?:@playwright[\\/]test|playwright)[\\/]cli\.[cm]?js$/.test(script) ||
        basename(script) === 'playwright';
    if (!isCli) return -1;
    return argv[2] === 'test' ? 3 : -1;
}

/** `path/to/foo.spec.ts:42:7` → `path/to/foo.spec.ts`, as Playwright reads a filter. */
function filterFile(filter) {
    return filter.replace(/(?::\d+){1,2}$/, '');
}

/** One supported argument? Only a regular file is a spec; a directory is a suite. */
function isFile(path) {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
}

/**
 * Decide what one Playwright invocation in an agent job may do.
 *
 * Pure apart from `statSync` on the named specs, so the spec can drive it.
 * Returns one of:
 *   { action: 'allow' }                      load the config and carry on
 *   { action: 'refuse', message }            throw this
 *   { action: 'supervise', cliArgs, specs }  re-run under fleet-e2e-run.mjs
 *
 * @param {{ argv: readonly string[], env: Record<string, string | undefined>, cwd: string }} input
 */
export function planFleetE2e({ argv, env, cwd }) {
    if (!env[FLEET_AGENT_JOB_ENV]) return { action: 'allow' };
    const start = playwrightTestArgsStart(argv);
    const supervised = Boolean(env[FLEET_E2E_SUPERVISED_ENV]);

    // No superproject above the config or the working directory: a repository
    // checked out on its own, with no supervisor and no machine slot. The rule
    // below is the superproject's, so there is nothing here to enforce.
    const supervisor = findSupervisor(supervisorStarts(argv, start, cwd));
    if (!supervisor) return { action: 'allow' };

    // A Playwright worker (or its loader) of a supervised run. Its argv is the
    // worker entry's, not the CLI's, and the run it belongs to was checked.
    if (start < 0 && supervised) return { action: 'allow' };
    if (start < 0) return { action: 'refuse', message: FLEET_E2E_REFUSAL };

    const { options, positionals, rest } = parsePlaywrightTestArgs(argv.slice(start));
    const refuse = reason => ({ action: 'refuse', message: `e2e refused (${reason}): ${FLEET_E2E_ALLOWED}` });

    // Listing loads the config and the specs and stops: no web server, no
    // browser. It is how an agent finds the spec to name.
    if (options.has('--list') && !supervised) return { action: 'allow' };

    if (!env[FLEET_E2E_STATE_ENV] && !supervised) {
        return { action: 'refuse', message: FLEET_E2E_UNSUPPORTED };
    }
    for (const name of FORBIDDEN) {
        if (options.has(name)) return refuse(`${name} is not allowed`);
    }
    if (positionals.length === 0) {
        const project = options.get('--project');
        return refuse(
            typeof project === 'string' && /\.[cm]?[jt]sx?(?::\d+)*(?:,|$)/.test(project)
                ? '`--project` took the spec files as project names; write --project=<name>'
                : 'no spec file named, which is the whole suite',
        );
    }
    if (positionals.length > FLEET_E2E_MAX_SPECS) {
        return refuse(`${positionals.length} spec files named`);
    }
    const specs = [];
    for (const filter of positionals) {
        const file = filterFile(filter);
        const path = isAbsolute(file) ? file : resolve(cwd, file);
        if (!isFile(path)) return refuse(`"${filter}" is not a spec file`);
        specs.push(filter);
    }

    if (supervised) {
        // The run fleet-e2e-run.mjs started: its pinned flags must be the
        // ones it set, or somebody set the variable by hand.
        const timeout = Number(options.get('--global-timeout'));
        const pinned =
            options.get('--workers') === '1' &&
            options.get('--retries') === '0' &&
            !options.has('-j') &&
            timeout > 0 &&
            timeout <= FLEET_E2E_BUDGET_MS;
        return pinned ? { action: 'allow' } : refuse('a supervised run without its pinned flags');
    }
    return { action: 'supervise', cliArgs: rest, specs, supervisor };
}

/**
 * Where `findSupervisor` starts: the `--config` file's directory when the
 * command names one, then the working directory.
 *
 * @param {readonly string[]} argv
 * @param {number} start where the `test` arguments begin, or -1
 * @param {string} cwd
 */
function supervisorStarts(argv, start, cwd) {
    if (start < 0) return [cwd];
    const { options } = parsePlaywrightTestArgs(argv.slice(start));
    const config = options.get('--config') ?? options.get('-c');
    return typeof config === 'string' ? [dirname(resolve(cwd, config)), cwd] : [cwd];
}

/**
 * The guard every Playwright config calls, straight after its imports.
 *
 * Outside an agent job it does nothing. Inside one it throws a refusal, or
 * returns for a listing or a supervised run, or runs the allowed invocation
 * under config/fleet-e2e-run.mjs and exits with its code (it never returns).
 *
 * Any non-empty FLEET_AGENT_JOB counts: the runner sets `1`, and a guard that
 * waved through `true` or `yes` would be one hand-set variable from nothing.
 *
 * The name is from when it only refused; every config in the repository and
 * its submodules calls it by this name, so it stays.
 */
export function refuseE2eInFleetAgentJob(
    env = process.env,
    argv = process.argv,
    { cwd = process.cwd(), run = runSupervised, now = Date.now } = {},
) {
    const plan = planFleetE2e({ argv, env, cwd });
    if (plan.action === 'allow') return;
    if (plan.action === 'refuse') throw new Error(plan.message);
    run({
        supervisor: plan.supervisor,
        cli: argv[1],
        cliArgs: plan.cliArgs,
        specs: plan.specs,
        cwd,
        env,
        stateDir: env[FLEET_E2E_STATE_ENV],
        startedAt: now(),
        budgetMs: FLEET_E2E_BUDGET_MS,
    });
}

/**
 * Hand the run to the supervisor and leave with its exit code.
 *
 * Synchronous because the config load that called the guard is: returning
 * would let Playwright carry on with the unpinned run in this process. The
 * supervisor is a separate script because a hard deadline and a lock need an
 * event loop this blocked process does not have.
 */
function runSupervised(request) {
    const { env, supervisor, ...rest } = request;
    const result = spawnSync(process.execPath, [supervisor, JSON.stringify(rest)], {
        cwd: request.cwd,
        env,
        stdio: 'inherit',
    });
    if (result.error) throw result.error;
    process.exit(result.status ?? 1);
}
