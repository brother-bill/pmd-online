import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BrowserContext } from '@playwright/test';
import { relayEnv } from './world-relay-env';

/**
 * A local Zosma relay (`apps/pmd-world`) for the specs that need players
 * to meet in the public world (doc 50) — built from the superproject checkout
 * and started as its own process, with test secrets nobody else holds.
 *
 * The relay is found BESIDE this app (`apps/pmd-world`), which is where the
 * superproject keeps it. A bare pmd-online checkout has no such directory,
 * and `startWorldRelay` answers with the reason instead of a relay, which the
 * spec turns into a skip — the way `skipWithoutAssets` treats a CDN that is
 * not there. A relay that IS there but does not build or start is a failure,
 * not a skip: that is a broken relay, and a skip would hide it.
 *
 * Tickets are minted by the relay's own `scripts/mint-dev-ticket.mjs`, the
 * file its verifier is tested against, so the suite's tickets cannot drift
 * from what the relay accepts. The app asks for them at
 * `POST /api/pmd/world/ticket`, which `routeTickets` answers in the browser.
 */

const run = promisify(execFile);

/** `apps/pmd-world`, from `apps/pmd-online/e2e/helpers`. */
const WORLD_DIR = path.resolve(__dirname, '../../../pmd-world');

/**
 * The superproject's shared-library guard, the one pmd-world's own `build`
 * and `test` scripts run first. The relay emits against pmd-contracts' BUILT
 * `dist/` (its tsconfig.build.json drops the source `paths`), which nothing
 * here rebuilds, so a stale one is a relay of yesterday's contract.
 */
const FRESHNESS_GUARD = path.resolve(WORLD_DIR, '../../scripts/check-library-freshness.mjs');

/** A build plus a listen; the tsc build alone measured ~1s here. */
const START_TIMEOUT_MS = 30_000;

export interface WorldRelay {
    /** The socket URL the app is pointed at (`ws://localhost:<port>`). */
    readonly url: string;
    /**
     * The relay's ticket secret, for a harness of the relay's own that signs
     * its own tickets (`startRelayBots` hands it to `load-sweep.mjs
     * --secret`). Random per relay and never written anywhere.
     */
    readonly ticketSecret: string;
    /** A signed world ticket for one player, exactly as api-time would mint it. */
    mint(sub: string, alias: string): Promise<string>;
    /**
     * The strikes the relay has counted so far, by reason: its own `stats`
     * line, summed. A client that sends a frame the relay cannot read, or
     * more than its budget, shows here long before the twentieth in a minute
     * ends it. Empty until the first line, one `statsEveryMs` after the
     * start (`WorldRelayOptions`; the relay's own default is a minute).
     */
    strikes(): Record<string, number>;
    stop(): Promise<void>;
}

/** The relay, or why this checkout cannot run one. */
export type WorldRelayStart = { relay: WorldRelay } | { unavailable: string };

export interface WorldRelayOptions {
    /**
     * `WORLD_CAPACITY`, the seats in one world. Left out, the relay's own
     * default (50), which is what `zosma-party` runs against. The crowd probe
     * (`perf/zosma-crowd.spec.ts`) asks for `WORLD_CAPACITY_MAX` so its bots
     * and its one client share a world.
     */
    capacity?: number;
    /** `WORLD_STATS_INTERVAL_MS`, how often the relay logs its counts: 1,000 or more, for a spec that reads `strikes()`. */
    statsEveryMs?: number;
}

export async function startWorldRelay(options: WorldRelayOptions = {}): Promise<WorldRelayStart> {
    const tsc = path.join(WORLD_DIR, 'node_modules/.bin/tsc');
    if (!existsSync(path.join(WORLD_DIR, 'package.json'))) {
        return { unavailable: `no apps/pmd-world beside this app (${WORLD_DIR}): a bare pmd-online checkout` };
    }
    if (!existsSync(tsc)) {
        return { unavailable: 'apps/pmd-world has no node_modules: run pnpm install in the superproject' };
    }

    // Always rebuilt: ~1s, and a stale dist would test yesterday's relay.
    // The libraries it is built against are checked first (~0.6s), as
    // pmd-world's `build` does, so a stale pmd-contracts fails naming itself
    // and its recovery rather than as tsc errors or a relay that disagrees.
    await runStep('pmd-world: the shared-library freshness check failed', process.execPath, [
        FRESHNESS_GUARD,
        '--consumer',
        'apps/pmd-world',
        '--runtime',
        '--tsconfig',
        'tsconfig.build.json',
    ]);
    await runStep('pmd-world did not build', tsc, ['-p', 'tsconfig.build.json']);

    const ticketSecret = randomBytes(24).toString('hex');
    const child = spawn(process.execPath, ['dist/main.js'], {
        cwd: WORLD_DIR,
        // No relay key from the runner's environment reaches it
        // (world-relay-env.ts): an exported WORLD_LEASE made it a standby that
        // seated nobody. Everything not set here is the relay's own default.
        env: relayEnv(process.env, {
            PMD_WORLD_TICKET_SECRET: ticketSecret,
            WORLD_RESUME_SECRET: randomBytes(24).toString('hex'),
            // Any free port; the relay's `listening` line says which.
            PORT: '0',
            LOG_LEVEL: 'info',
            // Free text between strangers in a room (doc 50 §10.4 B, owner
            // 2026-10-21), as production runs it. Spelled out rather than
            // left to the relay's default so the client's half
            // (`BALANCE.worldTeamTalk`) is tested against a relay that has
            // it whichever pmd-contracts this checkout has built.
            WORLD_CHAT_KINDS: 'q,e,t',
            // One relay that always serves: the lease (#1904, #1919) is for
            // two pods behind one hostname, and its default, spelled out so
            // the suite never tests a standby.
            WORLD_LEASE: 'off',
            // The page's own address: the relay's default knows 4200 and 4201
            // alone, and refused every socket of a run on `PMD_E2E_PORT`.
            WORLD_ALLOWED_ORIGINS: `http://localhost:${process.env['PMD_E2E_PORT'] || 4201}`,
            ...(options.capacity === undefined ? {} : { WORLD_CAPACITY: String(options.capacity) }),
            ...(options.statsEveryMs === undefined ? {} : { WORLD_STATS_INTERVAL_MS: String(options.statsEveryMs) }),
        }),
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const port = await listeningPort(child);
    const strikes = countStrikes(child);
    const mintScript = path.join(WORLD_DIR, 'scripts/mint-dev-ticket.mjs');

    return {
        relay: {
            url: `ws://localhost:${port}`,
            ticketSecret,
            async mint(sub, alias) {
                const { stdout } = await run(
                    process.execPath,
                    [mintScript, '--secret', ticketSecret, '--sub', sub, '--alias', alias],
                    { cwd: WORLD_DIR },
                );
                return stdout.trim();
            },
            strikes: () => ({ ...strikes }),
            stop: () => stopChild(child),
        },
    };
}

/** Sum each `strikes_<reason>` of the relay's `stats` lines from here on, into the record returned. Only reasons struck. */
function countStrikes(child: ChildProcess): Record<string, number> {
    const counts: Record<string, number> = {};
    let rest = '';
    child.stdout?.on('data', (chunk: Buffer) => {
        const lines = (rest + chunk.toString()).split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) {
            if (!line.includes('"stats"')) continue;
            for (const [key, n] of Object.entries(JSON.parse(line) as Record<string, unknown>)) {
                if (!key.startsWith('strikes_') || typeof n !== 'number' || n === 0) continue;
                const reason = key.slice('strikes_'.length);
                counts[reason] = (counts[reason] ?? 0) + n;
            }
        }
    });
    return counts;
}

/**
 * Let this context's pages open a socket to the relay on this machine.
 *
 * Chromium lets a page reach localhost only from a page that came from
 * localhost, or with this permission (Local Network Access). The suite's
 * pages come from Playwright, not from the server's address: `routeBuildFiles`
 * (`asset-mirror.ts`, #3428) fulfills `index.html`, and a fulfilled document
 * has no address, which counts as public. Every socket to the relay then died
 * with `net::ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS` and both of
 * `zosma-party`'s stories failed on "never got into the world" (nightly
 * 51552876743). A player's page has an address and Zosma's relay is public,
 * so the game never meets this check.
 * Only Chromium has the check, and the other engines refuse the unknown
 * permission (`party-pair.ts` drives them too).
 */
async function allowLocalRelay(context: BrowserContext): Promise<void> {
    if (context.browser()?.browserType().name() !== 'chromium') return;
    await context.grantPermissions(['local-network-access']);
}

/**
 * Answer the app's ticket request (`WorldTicketService`) in this context,
 * with a ticket for one account, and let its pages reach the relay
 * (`allowLocalRelay`). api-time is not in this loop: the relay only checks
 * the signature, and the secret is the relay's own.
 */
export async function routeTickets(
    context: BrowserContext,
    relay: WorldRelay,
    player: { sub: string; alias: string },
): Promise<void> {
    await allowLocalRelay(context);
    await context.route('**/api/pmd/world/ticket', async route => {
        const ticket = await relay.mint(player.sub, player.alias);
        await route.fulfill({ json: { ticket, expiresIn: 60 } });
    });
}

export interface RelayBotsOptions {
    /** The bot counts to sweep, in order (`--walkers`): each from 1 to 200. */
    walkers: readonly number[];
    /** Seconds the harness measures each N after its own 10 s warm-up (`--seconds`). */
    seconds: number;
    /** `--rooms`; the harness's default is everyone in `hub`, the Square. */
    rooms?: string;
    /**
     * `--species`: the walkers wear the first n species in dex order, walker
     * i species i mod n. Left out, the harness's own 7 (the crowd its
     * committed relay table was measured with). A real client pays a sprite
     * sheet per species, so this is what makes a crowd look like a town.
     */
    species?: number;
    /** `--shiny`: the share of walkers, 0 to 1, spread evenly by index, that send `shiny: 1`. Left out, none. */
    shiny?: number;
}

/** A `load-sweep.mjs` run against a relay started here. */
export interface RelayBots {
    /** Each N the harness has finished (connected, measured, left, waited), in order. */
    readonly done: number[];
    /** Resolves when it exits: its code, its table (stdout) and its log (stderr). */
    readonly exited: Promise<{ code: number | null; stdout: string; stderr: string }>;
    /** Resolves when the harness says N is done, or rejects with its log if it exits first. */
    whenDone(n: number): Promise<void>;
    stop(): Promise<void>;
}

/**
 * The relay's own load harness, `apps/pmd-world/scripts/load-sweep.mjs`, in
 * `--url` mode against `relay`: realistic walkers that sign their tickets
 * with the relay's secret. For each N it dials N walkers (it exits non-zero
 * when one cannot get in), lets them walk 10 s, measures `seconds`, sends
 * them home and waits for the relay to empty — which, with a client of ours
 * still seated, is its 15 s ceiling — then says `load-sweep: N=<n> done` on
 * stderr and goes on to the next N. With `--url` its table has the walkers'
 * columns only; the relay's are measured by its standalone run.
 */
export function startRelayBots(relay: WorldRelay, options: RelayBotsOptions): RelayBots {
    const args = [
        path.join(WORLD_DIR, 'scripts/load-sweep.mjs'),
        '--url',
        relay.url,
        '--secret',
        relay.ticketSecret,
        '--walkers',
        options.walkers.join(','),
        '--seconds',
        String(options.seconds),
        ...(options.rooms === undefined ? [] : ['--rooms', options.rooms]),
        ...(options.species === undefined ? [] : ['--species', String(options.species)]),
        ...(options.shiny === undefined ? [] : ['--shiny', String(options.shiny)]),
    ];
    const child = spawn(process.execPath, args, { cwd: WORLD_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
    const done: number[] = [];
    let stdout = '';
    let stderr = '';
    const waiters: { n: number; resolve: () => void; reject: (error: Error) => void }[] = [];
    child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
        for (const match of stderr.matchAll(/^load-sweep: N=(\d+) done$/gm)) {
            const n = Number(match[1]);
            if (!done.includes(n)) done.push(n);
        }
        for (const waiter of waiters.splice(0)) {
            if (done.includes(waiter.n)) waiter.resolve();
            else waiters.push(waiter);
        }
    });
    const exited = new Promise<{ code: number | null; stdout: string; stderr: string }>(resolve => {
        child.once('exit', code => {
            for (const waiter of waiters.splice(0)) {
                if (done.includes(waiter.n)) waiter.resolve();
                else waiter.reject(new Error(`load-sweep exited (${code}) before N=${waiter.n} was done:\n${stderr.trim()}`));
            }
            resolve({ code, stdout, stderr });
        });
    });
    return {
        done,
        exited,
        whenDone(n) {
            if (done.includes(n)) return Promise.resolve();
            if (child.exitCode !== null || child.signalCode !== null) {
                return Promise.reject(new Error(`load-sweep exited (${child.exitCode}) before N=${n} was done:\n${stderr.trim()}`));
            }
            return new Promise((resolve, reject) => waiters.push({ n, resolve, reject }));
        },
        stop: () => stopChild(child),
    };
}

/**
 * One build step in `apps/pmd-world`. tsc and the guard report on stdout,
 * which `execFile`'s error leaves out, so a failure carries both streams.
 */
async function runStep(what: string, file: string, args: string[]): Promise<void> {
    try {
        await run(file, args, { cwd: WORLD_DIR, timeout: START_TIMEOUT_MS });
    } catch (error) {
        const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
        throw new Error(`${what}:\n${`${stdout}${stderr}`.trim() || String(error)}`, { cause: error });
    }
}

/** The port from the relay's first `{"event":"listening","port":…}` line. */
function listeningPort(child: ChildProcess): Promise<number> {
    return new Promise((resolve, reject) => {
        let buffered = '';
        let errors = '';
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error(`pmd-world did not start within ${START_TIMEOUT_MS}ms: ${errors || buffered}`));
        }, START_TIMEOUT_MS);
        child.stderr?.on('data', (chunk: Buffer) => {
            errors += chunk.toString();
        });
        child.stdout?.on('data', (chunk: Buffer) => {
            buffered += chunk.toString();
            for (const line of buffered.split('\n')) {
                const port = portOf(line);
                if (port === null) continue;
                clearTimeout(timer);
                // Keep draining, or a chatty relay fills the pipe and stalls.
                child.stdout?.removeAllListeners('data');
                child.stdout?.resume();
                resolve(port);
                return;
            }
        });
        child.once('exit', code => {
            clearTimeout(timer);
            reject(new Error(`pmd-world exited (${code}) before listening: ${errors || buffered}`));
        });
    });
}

function portOf(line: string): number | null {
    try {
        const entry = JSON.parse(line) as { event?: unknown; port?: unknown };
        return entry.event === 'listening' && typeof entry.port === 'number' ? entry.port : null;
    } catch {
        return null;
    }
}

/** SIGTERM (the relay says `bye{restart}` and exits within 2s), then SIGKILL. */
function stopChild(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return new Promise(resolve => {
        const force = setTimeout(() => child.kill('SIGKILL'), 5_000);
        child.once('exit', () => {
            clearTimeout(force);
            resolve();
        });
        child.kill('SIGTERM');
    });
}
