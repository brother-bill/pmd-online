// The network matrix's "internet" services, run INSIDE a topology's internet
// netns by `topology.ts` (`Topology.startPublicServices`):
//
//   node public-services.mjs <ip> <turnPort> <proxyPort> <hostProxySocket> [rttMs]
//
//   - STUN and TURN on <ip>:<turnPort>, UDP and TCP (`helpers/turn-server.ts`,
//     loaded through Node's TypeScript type stripping), [rttMs] away (0, the
//     default: on the same wire as every router). <turnPort> 0 leaves them
//     out: the row brings its own relay (`coturn/coturn.ts`).
//   - <ip>:<proxyPort>, a TCP forwarder to <hostProxySocket>: a Unix socket
//     where `http-bridge.ts`, in the Playwright worker on the host's network,
//     proxies the browsers' HTTP to the app server and the game's CDN. Unix
//     sockets live on the filesystem, not in a netns, so this is the
//     topology's only way out, and only for HTTP.
//
// Prints one JSON line, the TURN credentials, then runs until stdin closes.
import net from 'node:net';
import process from 'node:process';
import { startTurnServer } from '../helpers/turn-server.ts';

const [ip, turnPort, proxyPort, hostProxySocket, rttMs = '0'] = process.argv.slice(2);
const turn = Number(turnPort)
    ? await startTurnServer({ host: ip, port: Number(turnPort), tcp: true, rttMs: Number(rttMs) })
    : null;
const proxy = net.createServer(client => {
    const host = net.connect(hostProxySocket);
    client.pipe(host);
    host.pipe(client);
    host.on('error', () => client.destroy());
    client.on('error', () => host.destroy());
});
await new Promise(resolve => proxy.listen(Number(proxyPort), ip, resolve));
process.stdout.write(`${JSON.stringify({ username: turn?.username, credential: turn?.credential })}\n`);
process.stdin.resume();
process.stdin.on('end', async () => {
    proxy.close();
    await turn?.close();
    process.exit(0);
});
