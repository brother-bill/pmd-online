import { execFile, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Peer, PublicServices, Topology } from '../topology';
import { imageRoot } from './image';
import { apiTimeMint, type Mint } from './mint';
import { renderRelay, settings, type RelayConfig, type RenderedRelay } from './render';
import type { AllocateResult, PeersResult, ProbeRequest, StreamResult } from './turn-probe';

const run = promisify(execFile);

/**
 * Production's relay on a topology's "internet": the coturn image the relay
 * chart pins, started by the chart's own init script and arguments on the
 * chart's own config, not a line of it changed. Its listening addresses are the
 * real ones, because the topology's internet is a network namespace nobody
 * else is in: they are added to its loopback, and every router's default route
 * already leads there.
 *
 * What differs from the pod, and cannot be helped without root: turnserver runs
 * as the user namespace's uid 0 (one uid is mapped) and without the chart's
 * CPU and memory limits. The secret and the TLS certificate are throwaways made
 * for the run.
 */

/**
 * `PMD_COTURN_BREAK` breaks the relay on purpose, to prove a row can fail:
 *   secret   coturn holds another secret than api-time mints with
 *   <name>   every `<name>=` line of turnserver.conf is dropped, for example
 *            `denied-peer-ip`, `user-quota`, `total-quota` or `max-bps`
 */
export const BREAK_ENV = 'PMD_COTURN_BREAK';

export interface CoturnRelay {
    readonly rendered: RenderedRelay;
    /** The IPv4 address it listens and relays on. */
    readonly address: string;
    readonly port: number;
    /** Sets minted by api-time's code with the secret api-time would hold. */
    readonly mint: Mint;
    /** A minted set in the shape a matrix row hands its browser. */
    services(set: ReturnType<Mint['player']>): PublicServices;
    /** Ask it something from inside a peer's namespace (`turn-probe.ts`). */
    probe(peer: Peer, request: Unaddressed<Extract<ProbeRequest, { op: 'peers' }>>): Promise<PeersResult>;
    probe(peer: Peer, request: Unaddressed<Extract<ProbeRequest, { op: 'allocate' }>>): Promise<AllocateResult>;
    probe(peer: Peer, request: Unaddressed<Extract<ProbeRequest, { op: 'stream' }>>): Promise<StreamResult>;
    /** Its exporter's page, as a scrape on the relay's own host reads it. */
    metrics(): Promise<string>;
    /** Everything it has logged. */
    log(): string;
    close(): Promise<void>;
}
type Unaddressed<T> = Omit<T, 'server' | 'port'>;

/** Bind the pod's mounts into the image, run the init script, become turnserver. */
const LAUNCH = `
root=$1 work=$2; shift 2
mount --rbind /dev "$root/dev"
mount --rbind /proc "$root/proc"
mount --bind "$work/etc" "$root/etc/pmd-turn"
mount --bind "$work/run" "$root/run/pmd-turn"
mount -t tmpfs tmpfs "$root/var/lib/coturn"
chroot "$root" /bin/sh -ec "$(cat "$work/init.sh")"
exec chroot "$root" "$@"
`;

export async function startCoturn(topology: Topology, config: RelayConfig): Promise<CoturnRelay> {
    const rendered = await renderRelay(config);
    const root = await imageRoot(rendered.image);
    const work = await mkdtemp(path.join(tmpdir(), 'pmd-coturn-'));
    const secret = randomBytes(32).toString('hex');
    const broken = process.env[BREAK_ENV];
    const conf = broken && broken !== 'secret'
        ? rendered.conf.split('\n').filter(line => !line.startsWith(`${broken}=`)).join('\n')
        : rendered.conf;
    if (broken && broken !== 'secret' && conf === rendered.conf) throw new Error(`${BREAK_ENV}=${broken}: turnserver.conf has no ${broken}= line to drop`);

    let child: ChildProcess | null = null;
    let output = '';
    const close = async () => {
        if (child && child.exitCode === null && child.signalCode === null) {
            const gone = new Promise(resolve => child!.once('exit', resolve));
            child.kill('SIGKILL');
            await gone;
        }
        await rm(work, { recursive: true, force: true });
    };
    try {
        for (const dir of ['etc/base', 'etc/secret', 'etc/tls', 'run']) await mkdir(path.join(work, dir), { recursive: true });
        for (const dir of ['etc/pmd-turn', 'run/pmd-turn', 'var/lib/coturn']) await mkdir(path.join(root, dir), { recursive: true });
        await writeFile(path.join(work, 'etc/base/turnserver.conf'), conf);
        await writeFile(path.join(work, 'etc/secret/static-auth-secret'), broken === 'secret' ? randomBytes(32).toString('hex') : secret);
        await writeFile(path.join(work, 'init.sh'), rendered.initScript);
        const [realm] = settings(conf, 'realm');
        if (settings(conf, 'cert').length) {
            await run('openssl', [
                'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1', '-subj', `/CN=${realm}`,
                '-keyout', path.join(work, 'etc/tls/tls.key'), '-out', path.join(work, 'etc/tls/tls.crt'),
            ]);
        }

        const listening = settings(conf, 'listening-ip');
        const address = listening.find(ip => !ip.includes(':'));
        if (!address) throw new Error('turnserver.conf has no IPv4 listening-ip');
        for (const ip of listening) await topology.addInternetAddress(ip);

        const relay = topology.spawnOnInternet('unshare', '-m', 'sh', '-ec', LAUNCH, 'coturn', root, work, ...rendered.argv);
        child = relay;
        for (const stream of [relay.stdout!, relay.stderr!]) stream.on('data', chunk => (output += chunk));
        const port = Number(settings(conf, 'listening-port')[0]);
        const probeCommand = (request: object) => [
            process.execPath, '--experimental-strip-types', '--no-warnings',
            path.join(__dirname, 'turn-probe.ts'), JSON.stringify({ ...request, server: address, port }),
        ];
        // Up once it answers a STUN request (from the internet: a peer's network may
        // block UDP); one that exits on its config says so at once.
        const exited = new Promise<never>((_, reject) => {
            relay.once('exit', code => reject(new Error(`coturn exited ${code}`)));
        });
        exited.catch(() => undefined);
        await Promise.race([topology.execOnInternet(...probeCommand({ op: 'binding' })), exited]).catch(error => {
            throw new Error(`coturn did not start on the chart's config: ${(error as Error).message}\n${output}`);
        });

        const at = `${address}:${port}`;
        return {
            rendered: { ...rendered, conf },
            address,
            port,
            mint: apiTimeMint(secret, [`turn:${at}?transport=udp`, `turn:${at}?transport=tcp`]),
            services: set => ({
                host: address,
                stun: `stun:${at}`,
                turnUdp: set.urls[0],
                turnTcp: set.urls[1],
                username: set.username,
                credential: set.credential,
            }),
            probe: async (peer: Peer, request: object) => JSON.parse(await topology.exec(peer.pid, ...probeCommand(request))),
            metrics: () => topology.execOnInternet(process.execPath, '-e',
                `fetch('http://127.0.0.1:${settings(conf, 'prometheus-port')[0]}/metrics').then(r => r.text()).then(t => process.stdout.write(t))`),
            log: () => output,
            close,
        };
    } catch (error) {
        await close();
        throw error;
    }
}
