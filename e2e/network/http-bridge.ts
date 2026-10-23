import { createServer, request, type Server } from 'node:http';
import { connect } from 'node:net';
import type { Duplex } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * The host half of a topology's HTTP way out: an HTTP proxy on a Unix socket,
 * in the Playwright worker (on the host's network), that the internet
 * netns's forwarder reaches (`public-services.mjs`). A browser in a
 * topology is launched with `--proxy-server` pointing at that forwarder, so
 * the app's pages and the game's CDN load through it: CONNECT for HTTPS,
 * absolute-URI requests for plain HTTP (the app server on localhost).
 *
 * Only HTTP crosses it. WebRTC, STUN and TURN never do: Chromium does not
 * proxy UDP, and the TURN server's address is in the proxy bypass list, so
 * TURN over TCP connects straight through the topology too.
 */
export interface HttpBridge {
    socket: string;
    close(): Promise<void>;
}

export async function startHttpBridge(): Promise<HttpBridge> {
    const dir = mkdtempSync(path.join(tmpdir(), 'pmd-netlab-'));
    const socket = path.join(dir, 'proxy.sock');
    const server: Server = createServer((req, res) => {
        let target: URL;
        try {
            target = new URL(req.url ?? '');
        } catch {
            res.writeHead(400).end();
            return;
        }
        const upstream = request(
            { host: target.hostname, port: target.port || 80, path: target.pathname + target.search, method: req.method, headers: req.headers },
            answer => {
                res.writeHead(answer.statusCode ?? 502, answer.headers);
                answer.pipe(res);
            },
        );
        upstream.on('error', error => {
            if (process.env['PMD_NETLAB_DEBUG']) console.error(`[http-bridge] ${req.method} ${req.url}: ${error.message}`);
            if (res.headersSent) res.destroy();
            else res.writeHead(502).end();
        });
        req.pipe(upstream);
    });
    const tunnels = new Set<Duplex>();
    server.on('connect', (req, client, head) => {
        tunnels.add(client);
        client.on('close', () => tunnels.delete(client));
        const [host, port] = (req.url ?? '').split(':');
        const upstream = connect(Number(port) || 443, host, () => {
            client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
            upstream.write(head);
            upstream.pipe(client);
            client.pipe(upstream);
        });
        upstream.on('error', error => {
            if (process.env['PMD_NETLAB_DEBUG']) console.error(`[http-bridge] CONNECT ${req.url}: ${error.message}`);
            client.destroy();
        });
        client.on('error', () => upstream.destroy());
    });
    await new Promise<void>(resolve => server.listen(socket, resolve));
    return {
        socket,
        close: () =>
            new Promise<void>(resolve => {
                server.closeAllConnections();
                for (const tunnel of tunnels) tunnel.destroy();
                server.close(() => {
                    rmSync(dir, { recursive: true, force: true });
                    resolve();
                });
            }),
    };
}
