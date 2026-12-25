/**
 * The whole site, built and checked once for every spec that reads it.
 *
 * Building and checking all ~1,900 pages takes over a minute and 2 GB or
 * more. `node --test` gives each spec file a process of its own, so five files
 * that each built it did the same work five times over, side by side. Here the
 * first one to ask builds it and the others wait for that result.
 *
 * The result is shared between the files of one `node --test` run only: its
 * folder is named for the runner's process. A spec run on its own builds its
 * own. Not a spec itself.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildSite, type BuildResult } from './build.ts';
import { APP_ROOT } from './site.ts';
import { fixtureBuild } from './spec-fixtures.ts';

export interface BuiltSite {
    /** The served root it was written into. Read only: other specs read it too. */
    outDir: string;
    result: BuildResult;
}

const PREFIX = 'site-pages-shared-';
/** Longer than any run takes: a folder older than this was left by one that ended. */
const STALE_MS = 60 * 60 * 1000;
/** Far more than one build takes, on a busy machine too. */
const WAIT_MS = 10 * 60 * 1000;
const POLL_MS = 200;

let own: Promise<BuiltSite> | undefined;

/** The real pages in a fixture build, with the build's result, `problems` included. */
export function builtSite(): Promise<BuiltSite> {
    // The runner sets this in the process of each file it runs.
    own ??= process.env['NODE_TEST_CONTEXT'] ? shared(join(tmpdir(), `${PREFIX}${process.ppid}`)) : build();
    return own;
}

async function build(): Promise<BuiltSite> {
    const outDir = fixtureBuild();
    // The credits link the attribution records the real build copies from public/.
    cpSync(join(APP_ROOT, 'public/asset-attribution'), join(outDir, 'asset-attribution'), { recursive: true });
    return { outDir, result: await buildSite({ outDir, sitemapSeed: null }) };
}

type Outcome = BuiltSite | { error: string };

/** Builds into `dir`, or waits for the process that already does. */
export async function shared(dir: string, make: () => Promise<BuiltSite> = build): Promise<BuiltSite> {
    removeStale();
    const outcome = join(dir, 'outcome.json');
    const builder = join(dir, 'builder');
    try {
        mkdirSync(dir);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        return wait(outcome, builder);
    }
    writeFileSync(builder, String(process.pid));
    let made: Outcome;
    try {
        made = await make();
    } catch (error) {
        made = { error: error instanceof Error ? (error.stack ?? error.message) : String(error) };
    }
    // Renamed into place, so nobody reads half of it.
    writeFileSync(`${outcome}.part`, JSON.stringify(made));
    renameSync(`${outcome}.part`, outcome);
    return read(made);
}

function read(made: Outcome): BuiltSite {
    if ('error' in made) throw new Error(`the shared site did not build: ${made.error}`);
    return made;
}

async function wait(outcome: string, builder: string): Promise<BuiltSite> {
    for (const until = Date.now() + WAIT_MS; Date.now() < until; await sleep(POLL_MS)) {
        if (existsSync(outcome)) return read(JSON.parse(readFileSync(outcome, 'utf8')) as Outcome);
        // Its outcome may have landed between the two looks.
        if (existsSync(builder) && !alive(Number(readFileSync(builder, 'utf8'))) && !existsSync(outcome)) {
            throw new Error('the process building the shared site ended without a result (out of memory?)');
        }
    }
    throw new Error(`the shared site was not built within ${WAIT_MS / 60_000} minutes`);
}

function alive(pid: number): boolean {
    // Not written yet: it is just starting.
    if (!pid) return true;
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** Removes what earlier runs left: the last spec to read a build cannot know it is the last. */
function removeStale(): void {
    for (const name of readdirSync(tmpdir())) {
        if (!name.startsWith(PREFIX)) continue;
        const dir = join(tmpdir(), name);
        try {
            if (Date.now() - statSync(dir).mtimeMs < STALE_MS) continue;
            const outcome = join(dir, 'outcome.json');
            const made = existsSync(outcome) ? (JSON.parse(readFileSync(outcome, 'utf8')) as Outcome) : null;
            if (made && 'outDir' in made && made.outDir.startsWith(join(tmpdir(), 'site-pages-'))) rmSync(made.outDir, { recursive: true, force: true });
            rmSync(dir, { recursive: true, force: true });
        } catch {
            // Another run is clearing it too.
        }
    }
}
