import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import path from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const run = promisify(execFile);

/**
 * Real network topologies for the WebRTC network matrix
 * (`network/webrtc-matrix.spec.ts`), built from Linux network namespaces
 * that need no root: `unshare -rUn` gives an unprivileged user a user
 * namespace in which it is root, and in it any number of network namespaces
 * joined by veth pairs and bridges, routed and NATed by nftables and
 * impaired by `tc netem`. Nothing in the app or the browser is faked: each
 * browser runs in its own namespace (`nsenter` in `chromium-in-netns.sh`)
 * and its packets cross the same kernel paths a home network's would.
 *
 * Because everything is inside the user namespace, the host's own firewall
 * (a CI runner's nftables egress table, say) never sees these packets: the
 * namespaces have their own netfilter hooks. What the host must allow is
 * the user namespace itself (Ubuntu 24.04's AppArmor restriction of
 * unprivileged user namespaces refuses it: `requireNetworkLab` says so and
 * fails), and, for the degraded-link rows, the `sch_netem` qdisc.
 *
 *   "the internet"  the user namespace's own netns: bridge `wan`,
 *                   203.0.113.0/24 (TEST-NET-3). The STUN/TURN server
 *                   (UDP and TCP 3478) and the HTTP proxy back to the host
 *                   (3128) listen on 203.0.113.10.
 *   a router        a netns with a WAN leg on `wan` and a LAN leg toward its
 *                   peers, masquerading the LAN out of the WAN.
 *   a peer          a netns with one veth to its router and a default
 *                   route through it. The browser runs here.
 *
 * Topologies (`TopologyKind`; the NAT types are `Topology.router`'s):
 *   same-lan       one router; A and B on one LAN bridge behind it.
 *   cone-nat       A and B each behind their own full-cone NAT.
 *   symmetric-nat  A behind a symmetric NAT, B behind a restricted one: no
 *                  direct path, by construction.
 *   udp-blocked    both behind restricted NATs that drop every forwarded
 *                  UDP datagram: only TCP leaves either LAN.
 */

export type TopologyKind = 'same-lan' | 'cone-nat' | 'symmetric-nat' | 'udp-blocked';
type Nat = 'full-cone' | 'restricted' | 'symmetric';

export const PUBLIC_SERVICES_IP = '203.0.113.10';
export const TURN_PORT = 3478;
export const HTTP_PROXY_PORT = 3128;

/** A network namespace, named by a process that holds it open. */
interface Netns {
    name: string;
    pid: number;
    holder: ChildProcess;
    /** `net:[inode]`, as /proc/<pid>/ns/net reads. */
    netns: string;
}

export interface Peer {
    /** The netns the browser runs in, for `chromium-in-netns.sh`. */
    pid: number;
    /** Its interface toward its router, for `impair` and `setLink`. */
    device: string;
    /** The router side of that link: impaired too, so delay counts both ways. */
    routerPid: number;
    routerDevice: string;
    /** Its default gateway, restored when the link comes back. */
    gateway: string;
}

export interface PublicServices {
    /** The STUN/TURN server's address: a browser's proxy must leave it alone. */
    host: string;
    stun: string;
    turnUdp: string;
    turnTcp: string;
    username: string;
    credential: string;
}

/** What `tc netem` applies on both ends of a peer's link. */
export interface Impairment {
    /** One-way delay; the round trip is twice this. */
    delayMs?: number;
    jitterMs?: number;
    lossPercent?: number;
}

const ownNetns = async () => (await run('readlink', ['/proc/self/ns/net'])).stdout.trim();

const HERE = __dirname;

/** A holder: blocks reading stdin, so it exits when this process does. */
function hold(argv: string[], notIn: string[]): Promise<{ pid: number; holder: ChildProcess; netns: string }> {
    const holder = spawn(argv[0], [...argv.slice(1), 'sh', '-c', 'read _'], { stdio: ['pipe', 'ignore', 'pipe'] });
    return new Promise((resolve, reject) => {
        let stderr = '';
        holder.stderr!.on('data', chunk => (stderr += chunk));
        holder.once('error', reject);
        holder.once('exit', code => reject(new Error(`${argv.join(' ')} exited ${code}: ${stderr.trim()}`)));
        // The holder is ready once its namespace exists: poll /proc for it.
        const started = Date.now();
        const check = async () => {
            try {
                const netns = (await run('readlink', [`/proc/${holder.pid}/ns/net`])).stdout.trim();
                if (!notIn.includes(netns)) {
                    holder.removeAllListeners('exit');
                    return resolve({ pid: holder.pid!, holder, netns });
                }
            } catch {
                // not yet
            }
            if (Date.now() - started > 5_000) return reject(new Error(`${argv.join(' ')}: no namespace after 5s: ${stderr.trim()}`));
            setTimeout(check, 20);
        };
        void check();
    });
}

export class Topology {
    private readonly namespaces: Netns[] = [];
    private readonly spawned: ChildProcess[] = [];
    readonly peers: { a: Peer; b: Peer } = {} as { a: Peer; b: Peer };

    private constructor(readonly kind: TopologyKind, private readonly root: Netns) {}

    /** Run a command as root inside a namespace of this topology. */
    async exec(pid: number, ...argv: string[]): Promise<string> {
        try {
            return (await run('nsenter', ['-t', String(pid), '-U', '-n', '--preserve-credentials', '--', ...argv])).stdout;
        } catch (error) {
            const e = error as { stderr?: string; message: string };
            throw new Error(`[${this.kind}] ${argv.join(' ')}: ${e.stderr?.trim() || e.message}`);
        }
    }

    /** Run a command to its end in the internet's namespace. */
    execOnInternet(...argv: string[]): Promise<string> {
        return this.exec(this.root.pid, ...argv);
    }

    /** Start a long-running command in the internet's namespace; `close` ends it too. */
    spawnOnInternet(...argv: string[]): ChildProcess {
        const child = spawn('nsenter', ['-t', String(this.root.pid), '-U', '-n', '--preserve-credentials', '--', ...argv], { stdio: ['pipe', 'pipe', 'pipe'] });
        this.spawned.push(child);
        return child;
    }

    /**
     * Give the internet another address, answered in its own namespace: every
     * router's default route leads there. IPv6 is on for its loopback only
     * (`quiet` says why it is off on the links).
     */
    async addInternetAddress(ip: string): Promise<void> {
        const v6 = ip.includes(':');
        if (v6) await this.execOnInternet('sysctl', '-qw', 'net.ipv6.conf.lo.disable_ipv6=0');
        await this.execOnInternet('ip', 'addr', 'add', `${ip}/${v6 ? 128 : 32}`, 'dev', 'lo');
    }

    private async netns(name: string): Promise<Netns> {
        const { pid, holder, netns } = await hold(
            ['nsenter', '-t', String(this.root.pid), '-U', '-n', '--preserve-credentials', '--', 'unshare', '-n'],
            [await ownNetns(), this.root.netns],
        );
        const ns = { name, pid, holder, netns };
        this.namespaces.push(ns);
        await this.quiet(pid);
        return ns;
    }

    /**
     * IPv4 only, and loopback up. Without this every new link's IPv6
     * link-local address finishes duplicate detection a second or two after
     * it comes up, and Chromium, seeing its network change, aborts every
     * request in flight (net::ERR_NETWORK_CHANGED) and drops its proxy
     * connections: a boot that never finishes.
     */
    private async quiet(pid: number): Promise<void> {
        await this.exec(pid, 'sysctl', '-qw', 'net.ipv6.conf.all.disable_ipv6=1', 'net.ipv6.conf.default.disable_ipv6=1');
        await this.exec(pid, 'ip', 'link', 'set', 'lo', 'up');
    }

    /** A veth from `a` (named `aDev`) to `b` (named `bDev`), both ends up. */
    private async veth(a: Netns, aDev: string, b: Netns, bDev: string): Promise<void> {
        await this.exec(this.root.pid, 'ip', 'link', 'add', `t${aDev}`, 'type', 'veth', 'peer', 'name', `t${bDev}`);
        for (const [ns, dev] of [[a, aDev], [b, bDev]] as const) {
            if (ns !== this.root) await this.exec(this.root.pid, 'ip', 'link', 'set', `t${dev}`, 'netns', String(ns.pid));
            await this.exec(ns.pid, 'ip', 'link', 'set', `t${dev}`, 'name', dev);
            await this.exec(ns.pid, 'ip', 'link', 'set', dev, 'up');
        }
    }

    /** A router with its WAN leg on the internet bridge, masquerading `lanCidr`. */
    /**
     * A router with its WAN leg on the internet bridge, NATing `lanCidr`:
     *   full-cone    SNAT to the WAN address (ports kept), and every UDP
     *                datagram reaching the WAN address forwarded to the one
     *                peer behind it (`lanPeer`): endpoint-independent
     *                mapping AND filtering.
     *   restricted   plain `masquerade`: ports kept where they can be, but
     *                conntrack lets in only replies (address- and
     *                port-dependent filtering), and an unsolicited datagram
     *                that arrives first claims the tuple, so the peer's own
     *                packet to that sender is mapped to a NEW port.
     *   symmetric    `masquerade fully-random`: a new port for every
     *                destination, and replies only.
     */
    private async router(name: string, wanIp: string, lanCidr: string, nat: Nat, dropUdp: boolean, lanPeer?: string): Promise<Netns> {
        const router = await this.netns(name);
        await this.veth(router, 'wan0', this.root, `${name}w`);
        await this.exec(this.root.pid, 'ip', 'link', 'set', `${name}w`, 'master', 'wan');
        await this.exec(router.pid, 'ip', 'addr', 'add', `${wanIp}/24`, 'dev', 'wan0');
        await this.exec(router.pid, 'ip', 'route', 'add', 'default', 'via', '203.0.113.1');
        await this.exec(router.pid, 'sysctl', '-qw', 'net.ipv4.ip_forward=1');
        const out = { 'full-cone': `snat to ${wanIp}`, restricted: 'masquerade', symmetric: 'masquerade fully-random' }[nat];
        const rules = [
            'table ip nat {',
            '  chain post { type nat hook postrouting priority srcnat; policy accept;',
            `    ip saddr ${lanCidr} oifname "wan0" ${out}`,
            '  }',
            ...(nat === 'full-cone' && lanPeer
                ? ['  chain pre { type nat hook prerouting priority dstnat; policy accept;',
                    `    iifname "wan0" ip daddr ${wanIp} meta l4proto udp dnat to ${lanPeer}`,
                    '  }']
                : []),
            '}',
            'table ip filter {',
            '  chain forward { type filter hook forward priority filter; policy accept;',
            ...(dropUdp ? ['    meta l4proto udp drop'] : []),
            '  }',
            '}',
        ].join('\n');
        await this.nft(router.pid, rules);
        return router;
    }

    private async nft(pid: number, rules: string): Promise<void> {
        // From a file: some nft builds refuse a pipe ("Not a regular file").
        const dir = mkdtempSync(path.join(tmpdir(), 'pmd-netlab-nft-'));
        try {
            writeFileSync(path.join(dir, 'rules.nft'), rules);
            await this.exec(pid, 'nft', '-f', path.join(dir, 'rules.nft'));
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }

    /** A peer netns on `router`'s LAN, through `routerDev` (a veth or a bridge port). */
    private async peer(name: string, router: Netns, ip: string, gateway: string, prefix: number, bridge?: string): Promise<Peer> {
        const peer = await this.netns(name);
        const routerDev = `${name}r`;
        await this.veth(peer, 'eth0', router, routerDev);
        await this.exec(peer.pid, 'ip', 'addr', 'add', `${ip}/${prefix}`, 'dev', 'eth0');
        if (bridge) await this.exec(router.pid, 'ip', 'link', 'set', routerDev, 'master', bridge);
        else await this.exec(router.pid, 'ip', 'addr', 'add', `${gateway}/${prefix}`, 'dev', routerDev);
        await this.exec(peer.pid, 'ip', 'route', 'add', 'default', 'via', gateway);
        return { pid: peer.pid, device: 'eth0', routerPid: router.pid, routerDevice: routerDev, gateway };
    }

    static async create(kind: TopologyKind): Promise<Topology> {
        const { pid, holder, netns } = await hold(['unshare', '-rUn'], [await ownNetns()]);
        const topology = new Topology(kind, { name: 'internet', pid, holder, netns });
        try {
            await topology.build();
        } catch (error) {
            await topology.close();
            throw error;
        }
        return topology;
    }

    private async build(): Promise<void> {
        const root = this.root.pid;
        await this.quiet(root);
        await this.exec(root, 'ip', 'link', 'add', 'wan', 'type', 'bridge');
        await this.exec(root, 'ip', 'link', 'set', 'wan', 'up');
        await this.exec(root, 'ip', 'addr', 'add', '203.0.113.1/24', 'dev', 'wan');
        await this.exec(root, 'ip', 'addr', 'add', `${PUBLIC_SERVICES_IP}/24`, 'dev', 'wan');
        if (this.kind === 'same-lan') {
            const router = await this.router('ra', '203.0.113.21', '192.168.50.0/24', 'restricted', false);
            await this.exec(router.pid, 'ip', 'link', 'add', 'lan', 'type', 'bridge');
            await this.exec(router.pid, 'ip', 'addr', 'add', '192.168.50.1/24', 'dev', 'lan');
            await this.exec(router.pid, 'ip', 'link', 'set', 'lan', 'up');
            this.peers.a = await this.peer('pa', router, '192.168.50.2', '192.168.50.1', 24, 'lan');
            this.peers.b = await this.peer('pb', router, '192.168.50.3', '192.168.50.1', 24, 'lan');
            return;
        }
        const dropUdp = this.kind === 'udp-blocked';
        const nats: Record<Exclude<TopologyKind, 'same-lan'>, [Nat, Nat]> = {
            'cone-nat': ['full-cone', 'full-cone'],
            'symmetric-nat': ['symmetric', 'restricted'],
            'udp-blocked': ['restricted', 'restricted'],
        };
        const [natA, natB] = nats[this.kind];
        const ra = await this.router('ra', '203.0.113.21', '10.0.1.0/24', natA, dropUdp, '10.0.1.2');
        const rb = await this.router('rb', '203.0.113.22', '10.0.2.0/24', natB, dropUdp, '10.0.2.2');
        this.peers.a = await this.peer('pa', ra, '10.0.1.2', '10.0.1.1', 24);
        this.peers.b = await this.peer('pb', rb, '10.0.2.2', '10.0.2.1', 24);
    }

    /** Run `public-services.mjs` in the internet netns and wait for its line. `turnPort` 0: no STUN/TURN. */
    private async runPublicServices(hostProxySocket: string, turnPort: number, rttMs: number): Promise<{ username: string; credential: string }> {
        const child = this.spawnOnInternet(
            process.execPath, path.join(HERE, 'public-services.mjs'),
            PUBLIC_SERVICES_IP, String(turnPort), String(HTTP_PROXY_PORT), hostProxySocket, String(rttMs),
        );
        let stderr = '';
        child.stderr!.on('data', chunk => (stderr += chunk));
        const line = await new Promise<string>((resolve, reject) => {
            createInterface({ input: child.stdout! }).once('line', resolve);
            child.once('exit', code => reject(new Error(`[${this.kind}] public services exited ${code}: ${stderr.trim()}`)));
        });
        return JSON.parse(line) as { username: string; credential: string };
    }

    /** The HTTP proxy back to the host alone, for a row whose STUN/TURN is coturn (`coturn/coturn.ts`). */
    async startHttpProxy(hostProxySocket: string): Promise<void> {
        await this.runPublicServices(hostProxySocket, 0, 0);
    }

    /**
     * Start the internet's STUN/TURN server and the HTTP proxy back to the
     * host (`public-services.mjs`, its own process inside the internet netns).
     * `rttMs` is how far away the STUN/TURN server is (`TurnServerOptions
     * .rttMs`); the HTTP proxy is never delayed.
     */
    async startPublicServices(hostProxySocket: string, rttMs = 0): Promise<PublicServices> {
        const { username, credential } = await this.runPublicServices(hostProxySocket, TURN_PORT, rttMs);
        const at = `${PUBLIC_SERVICES_IP}:${TURN_PORT}`;
        return {
            host: PUBLIC_SERVICES_IP,
            stun: `stun:${at}`,
            turnUdp: `turn:${at}?transport=udp`,
            turnTcp: `turn:${at}?transport=tcp`,
            username,
            credential,
        };
    }

    /** `tc netem` on both ends of a peer's link (so a delay counts both ways). */
    async impair(peer: Peer, impairment: Impairment): Promise<void> {
        const args = ['netem'];
        if (impairment.delayMs) {
            args.push('delay', `${impairment.delayMs}ms`);
            if (impairment.jitterMs) args.push(`${impairment.jitterMs}ms`, 'distribution', 'normal');
        }
        if (impairment.lossPercent) args.push('loss', `${impairment.lossPercent}%`);
        await this.exec(peer.pid, 'tc', 'qdisc', 'replace', 'dev', peer.device, 'root', ...args);
        await this.exec(peer.routerPid, 'tc', 'qdisc', 'replace', 'dev', peer.routerDevice, 'root', ...args);
    }

    /** Take a peer's only link down or bring it back. */
    async setLink(peer: Peer, up: boolean): Promise<void> {
        await this.exec(peer.pid, 'ip', 'link', 'set', peer.device, up ? 'up' : 'down');
        // A downed link loses its routes; the address stays.
        if (up) await this.exec(peer.pid, 'ip', 'route', 'replace', 'default', 'via', peer.gateway);
    }

    async close(): Promise<void> {
        for (const child of this.spawned) {
            child.stdin?.end();
            child.kill();
        }
        for (const ns of [...this.namespaces].reverse()) {
            ns.holder.stdin?.end();
            ns.holder.kill();
        }
        this.root.holder.stdin?.end();
        this.root.holder.kill();
    }
}

export interface NetworkLab {
    userns: string | null;
    nft: string | null;
    netem: string | null;
}

/**
 * What this box lets the matrix build, each as null (fine) or why not. A
 * row that needs something missing FAILS with that reason; it never skips,
 * so a runner that cannot host the matrix shows red, not a quiet green.
 */
export async function probeNetworkLab(): Promise<NetworkLab> {
    const attempt = async (script: string) => {
        try {
            await run('unshare', ['-rUn', 'sh', '-c', script]);
            return null;
        } catch (error) {
            const e = error as { stderr?: string; message: string };
            return (e.stderr?.trim() || e.message).split('\n')[0];
        }
    };
    const userns = await attempt('ip link set lo up');
    if (userns) {
        const why = `no unprivileged user+network namespace (unshare -rUn: ${userns}); on Ubuntu 24.04 that is kernel.apparmor_restrict_unprivileged_userns=1`;
        return { userns: why, nft: why, netem: why };
    }
    return {
        userns: null,
        nft: await attempt('nft add table ip probe'),
        netem: await attempt('ip link add d0 type dummy && tc qdisc add dev d0 root netem delay 1ms'),
    };
}

/** Fail, loudly and with the reason, unless the box can build what a row needs. */
export async function requireNetworkLab(...needs: (keyof NetworkLab)[]): Promise<void> {
    const lab = await probeNetworkLab();
    const missing = needs.filter(need => lab[need] !== null).map(need => `${need}: ${lab[need]}`);
    if (missing.length) {
        throw new Error(`This runner cannot host the WebRTC network matrix (@network). ${[...new Set(missing)].join('; ')}`);
    }
}
