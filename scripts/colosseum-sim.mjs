#!/usr/bin/env node
/**
 * `pnpm sim:colosseum <command> [--shards N] [--check]` — the Colosseum
 * harness (doc 64 v2 §13.2). Fans a command out over N vitest processes,
 * each running `src/testing/colosseum/colosseum-harness.run.ts` with
 * `COLOSSEUM_SHARD=i/N`, then runs the command's merge step.
 *
 *   bench      sim cost per bout and per turn, 1v1 to 6v6 in the run's pits and the 30v30 exhibition (one process)
 *   bank       generate the matchup bank → public/colosseum/bank.v<simVersion>.json
 *   odds       re-measure the shipped bank's rows by today's rules, the fighters kept (doc 64 §11.7)
 *   calibrate  re-measure the bank on fresh seeds + mirror fairness
 *   items      report: what one seed or orb stack, and one kit piece, adds to an army's win share, per bout
 *   runs       the army bots over whole runs through the receipt, every bout really simulated;
 *              --check names every §13.2 target missed and exits 1; when all pass it prints
 *              the `opponentLevelGapCheckedOn` line to paste into balance.config.ts
 *   curve      the reference army's win share per bout at army levels around `armyLevel`, and the
 *              opponent gap each bout's target share wants (the tuning aid for `opponentLevelGap`)
 *   roster     species per side, and repeats per run over real cards (one process)
 *   all        bank, calibrate, items, runs, bench in order
 *
 * --resume keeps a killed run's bank shards (same --shards) and finishes them.
 * A shard is a vitest process (~1.5 GB); the default is one per core, at most
 * 10, so pass --shards on a box with a CPU or memory quota.
 *
 * Reports land in node_modules/.cache/colosseum/*.txt (COLOSSEUM_OUT overrides).
 * `runs` reads COLOSSEUM_RUNS (2000 a bot), COLOSSEUM_ORACLE_RUNS (300),
 * COLOSSEUM_TRIAL_RUNS (80 for each plan of `ownerMax`) and COLOSSEUM_BOTS (a
 * comma list) from the environment. COLOSSEUM_ORACLE_RUNS=0 cuts the check
 * from about 3 hours to 11 minutes and still checks every target.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const app = resolve(import.meta.dirname, '..');
const out = resolve(app, process.env.COLOSSEUM_OUT ?? 'node_modules/.cache/colosseum');
const args = process.argv.slice(2);
const shardFlag = args.indexOf('--shards');
// A shard is a vitest process (~1.5 GB): one per core would exhaust a 32 GB box.
const shards = shardFlag >= 0 ? Number(args[shardFlag + 1]) : Math.max(1, Math.min(10, availableParallelism() - 1));
const children = new Set();
const killAll = () => {
    for (const child of children) {
        try {
            child.kill('SIGTERM');
        } catch {
            // already gone
        }
    }
    children.clear();
};
process.on('exit', killAll);
const command = args.find((a, i) => !a.startsWith('--') && (shardFlag < 0 || i !== shardFlag + 1)) ?? 'bench';

const SHARDED = new Set(['bank', 'odds', 'calibrate', 'items', 'runs', 'curve']);
const resume = args.includes('--resume');
const check = args.includes('--check');

function vitest(cmd, shard, of) {
    return new Promise((done, fail) => {
        const child = spawn('npx', ['vitest', 'run', '--config', 'vitest.colosseum.config.ts', '--reporter=dot'], {
            cwd: app,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, COLOSSEUM_CMD: cmd, COLOSSEUM_SHARD: `${shard}/${of}`, COLOSSEUM_OUT: out, ...(check ? { COLOSSEUM_CHECK: '1' } : {}) },
            // Its own process group, so a failed run can stop the shard's workers too.
            detached: true,
        });
        const handle = { kill: sig => process.kill(-child.pid, sig) };
        children.add(handle);
        child.on('exit', () => children.delete(handle));
        let log = '';
        child.stdout.on('data', d => (log += d));
        child.stderr.on('data', d => (log += d));
        child.on('exit', code => (code === 0 ? done() : fail(new Error(`${cmd} shard ${shard}/${of} exited ${code}\n${log}`))));
    });
}

async function run(cmd) {
    const t0 = Date.now();
    if (SHARDED.has(cmd)) {
        // A previous run's shards (perhaps more of them) must not be merged in,
        // unless --resume picks a killed run back up with the same shard count.
        if (existsSync(out) && !resume) {
            for (const f of readdirSync(out)) if (f.startsWith(`${cmd}.`) && f.endsWith('.json')) rmSync(join(out, f));
        }
        // A shard that dies (the box out of memory) is restarted; with a
        // resumable command it carries on from its last finished slot.
        const shard = async i => {
            for (let attempt = 1; ; attempt++) {
                try {
                    return await vitest(cmd, i, shards);
                } catch (err) {
                    if (attempt >= 3 || cmd !== 'bank') throw err;
                    process.stderr.write(`${cmd} shard ${i}/${shards} died (attempt ${attempt}); restarting\n`);
                }
            }
        };
        await Promise.all(Array.from({ length: shards }, (_, i) => shard(i)));
        await vitest(`merge-${cmd}`, 0, 1);
    } else {
        await vitest(cmd, 0, 1);
    }
    process.stdout.write(`\n== ${cmd} (${((Date.now() - t0) / 1000).toFixed(0)}s, ${SHARDED.has(cmd) ? shards : 1} process(es)) ==\n`);
    process.stdout.write(readFileSync(join(out, `${cmd}.txt`), 'utf8'));
    if (cmd === 'runs' && check) {
        const missed = JSON.parse(readFileSync(join(out, 'runs.json'), 'utf8')).checks.filter(c => !c.pass);
        if (missed.length > 0) {
            throw new Error(
                `\nruns --check missed ${missed.length} target(s):\n` +
                    missed.map(c => `  ${c.name}: ${c.value} (target ${c.target})`).join('\n') +
                    '\nIf this was a full check, tune opponentLevelGap (doc 64 §13.2), or ownSizeBelow for an owner bot (§15.5), and run it again; leave opponentLevelGapCheckedOn as it is.',
            );
        }
    }
}

const order = command === 'all' ? ['bank', 'calibrate', 'items', 'runs', 'bench'] : [command];
try {
    for (const cmd of order) await run(cmd);
} catch (err) {
    console.error(err instanceof Error ? err.message : err);
    killAll();
    process.exitCode = 1;
}
