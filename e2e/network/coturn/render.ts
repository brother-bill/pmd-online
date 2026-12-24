import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parse, parseAllDocuments } from 'yaml';

const run = promisify(execFile);

/**
 * The relay as production deploys it: the coturn image, its config, the init
 * script that assembles the config and turnserver's arguments, all read from
 * `helm template` over the relay's chart with the values its release sets.
 * Nothing is copied here, so a chart change is a change of what the matrix runs.
 *
 * The chart lives in the maintainers' infrastructure repository;
 * `PMD_TURN_INFRA_DIR` names a checkout of it. `helm` must be on the PATH.
 */

/** Which relay: the one players use today, or the planned North American one (`na.values.yaml`). */
export type RelayConfig = 'eu' | 'na';

export interface RenderedRelay {
    /** `registry/repository:tag@sha256:...`, the image the chart pins. */
    image: string;
    /** turnserver.conf, without the secret the init script appends. */
    conf: string;
    /** The init container's `/bin/sh -ec` script. */
    initScript: string;
    /** turnserver and its arguments. */
    argv: string[];
    /** The addresses in the chart's own list of machines no relay may reach (`deniedPeerIps`), ranges left out. */
    deniedMachines: string[];
}

export const INFRA_DIR_ENV = 'PMD_TURN_INFRA_DIR';
const CHART = 'k8s/charts/pmd-turn';
const RELEASE = 'k8s/platform/apps/pmd-turn/release.yaml';

export function infraDir(): string {
    const dir = process.env[INFRA_DIR_ENV];
    if (!dir) throw new Error(`${INFRA_DIR_ENV} is not set: the coturn rows need a checkout of the infrastructure repository that holds ${CHART}. Without it they skip on a contributor's machine and fail under CI`);
    if (!existsSync(path.join(dir, CHART, 'Chart.yaml'))) throw new Error(`${INFRA_DIR_ENV}=${dir} has no ${CHART}`);
    return dir;
}

interface Container { name: string; image: string; command: string[]; args?: string[] }
interface Rendered {
    kind: string;
    data?: Record<string, string>;
    spec?: { template: { spec: { initContainers: Container[]; containers: Container[] } } };
}

function only<T>(found: T | undefined, what: string): T {
    if (found === undefined) throw new Error(`the relay chart renders no ${what}; update e2e/network/coturn/render.ts`);
    return found;
}

export async function renderRelay(config: RelayConfig): Promise<RenderedRelay> {
    const infra = infraDir();
    const chart = path.join(infra, CHART);
    const release = parse(readFileSync(path.join(infra, RELEASE), 'utf8')) as { spec: { values?: object } };
    const work = await mkdtemp(path.join(tmpdir(), 'pmd-coturn-values-'));
    let rendered: string;
    try {
        const releaseValues = path.join(work, 'release.json');
        await writeFile(releaseValues, JSON.stringify(release.spec.values ?? {}));
        const values = ['-f', releaseValues, ...(config === 'na' ? ['-f', path.join(__dirname, 'na.values.yaml')] : [])];
        rendered = (await run('helm', ['template', 'pmd-turn', chart, '--namespace', 'pmd-turn', ...values])).stdout;
    } catch (error) {
        const e = error as { code?: string; stderr?: string; message: string };
        throw new Error(e.code === 'ENOENT' ? 'helm is not on the PATH: the coturn rows render the relay chart with it' : `helm template: ${e.stderr?.trim() || e.message}`);
    } finally {
        await rm(work, { recursive: true, force: true });
    }
    const documents = parseAllDocuments(rendered).map(document => document.toJS() as Rendered | null);
    const pod = only(documents.find(d => d?.kind === 'Deployment')?.spec, 'Deployment').template.spec;
    const init = only(pod.initContainers.find(c => c.name === 'config'), 'init container "config"');
    if (init.command.slice(0, 2).join(' ') !== '/bin/sh -ec') throw new Error('the relay chart\'s init container is no longer /bin/sh -ec SCRIPT');
    const coturn = only(pod.containers.find(c => c.name === 'coturn'), 'container "coturn"');
    const chartValues = parse(readFileSync(path.join(chart, 'values.yaml'), 'utf8')) as { deniedPeerIps: string[] };
    return {
        image: coturn.image,
        conf: only(documents.find(d => d?.kind === 'ConfigMap')?.data?.['turnserver.conf'], 'turnserver.conf'),
        initScript: init.command[2],
        argv: [...coturn.command, ...(coturn.args ?? [])],
        deniedMachines: chartValues.deniedPeerIps.filter(entry => !entry.includes('-')),
    };
}

/** A setting's values in a turnserver.conf, in order; none when it is not set. */
export function settings(conf: string, name: string): string[] {
    return conf.split('\n').filter(line => line.startsWith(`${name}=`)).map(line => line.slice(name.length + 1));
}

/** A setting that must be there once, as a number: a relay that lost its quota fails the row that needs it. */
export function numericSetting(conf: string, name: string): number {
    const values = settings(conf, name);
    if (values.length !== 1 || !/^\d+$/.test(values[0])) throw new Error(`turnserver.conf: expected one numeric ${name}, found ${JSON.stringify(values)}`);
    return Number(values[0]);
}
