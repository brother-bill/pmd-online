import { expect, test } from '@playwright/test';
import { startCoturn, type CoturnRelay } from './coturn/coturn';
import { coturnRowsRunHere } from './coturn/gate';
import { numericSetting, type RelayConfig } from './coturn/render';
import { log } from './diagnostics';
import { Topology, requireNetworkLab, type Peer } from './topology';

/**
 * The settings that protect the relay, asked of the relay (@network):
 * production's coturn on each of its configs (`coturn/coturn.ts`), and a bare
 * TURN client (`coturn/turn-probe.ts`) behind a NAT. Every assertion reads
 * coturn's own answer: an error code, or the usage it logs for a session.
 *
 * The limits themselves are read from the rendered config, so a chart that
 * changes a quota needs no change here, and one that loses it fails.
 */

const FORBIDDEN = 403;
const QUOTA_REACHED = 486;

/** One of each range the relay must never reach, whatever the chart's list says. */
const PRIVATE_PEERS = {
    'a pod': '10.42.0.1',
    'a service': '10.43.0.1',
    'a 172.16/12 address': '172.17.0.1',
    'a 192.168/16 address': '192.168.1.1',
    'a CGNAT (tailnet) address': '100.100.100.100',
    'the cloud metadata service': '169.254.169.254',
    'loopback': '127.0.0.1',
};
/** An address on the topology's internet that nothing denies: a player's router. */
const PLAYER = '203.0.113.22';

async function withRelay(config: RelayConfig, body: (relay: CoturnRelay, peer: Peer) => Promise<void>): Promise<void> {
    coturnRowsRunHere();
    await requireNetworkLab('userns', 'nft');
    const topology = await Topology.create('cone-nat');
    let relay: CoturnRelay | null = null;
    try {
        relay = await startCoturn(topology, config);
        await body(relay, topology.peers.a);
    } catch (error) {
        if (relay) log(`coturn-${config}`, `coturn's log, its last lines:\n${relay.log().split('\n').slice(-20).join('\n')}`);
        throw error;
    } finally {
        await relay?.close();
        await topology.close();
    }
}

for (const config of ['eu', 'na'] as const) {
    test.describe(`@network coturn's limits, ${config} config`, () => {
        test(`coturn-${config}-denied-peers: a private range or one of our machines is refused as a peer, a player is not`, async () => {
            await withRelay(config, async (relay, peer) => {
                const { deniedMachines } = relay.rendered;
                expect(deniedMachines.length, 'the chart lists no machine of ours').toBeGreaterThan(0);
                const denied = { ...PRIVATE_PEERS, ...Object.fromEntries(deniedMachines.map((ip, i) => [`our machine ${i + 1}`, ip])) };
                const answers = await relay.probe(peer, {
                    op: 'peers', credentials: relay.mint.player(1), peers: [PLAYER, relay.address, ...Object.values(denied)],
                });
                expect(answers.allocate).toEqual({ code: 0, reason: '' });
                const [player, self, ...refused] = answers.peers;
                // The relay's own address is the peer when both ends of a pair are relayed.
                for (const allowed of [player, self]) {
                    expect([allowed.permission.code, allowed.channel.code], 'a peer the relay is for').toEqual([0, 0]);
                }
                const codes = Object.keys(denied).map((what, i) => [what, refused[i].permission.code, refused[i].channel.code]);
                expect(codes, 'CreatePermission and ChannelBind').toEqual(Object.keys(denied).map(what => [what, FORBIDDEN, FORBIDDEN]));
            });
        });

        test(`coturn-${config}-quotas: a user past user-quota gets 486, and so does everyone past total-quota`, async () => {
            await withRelay(config, async (relay, peer) => {
                const perUser = numericSetting(relay.rendered.conf, 'user-quota');
                const total = numericSetting(relay.rendered.conf, 'total-quota');
                // User 1 asks for one more than its share, then others fill the relay, then a newcomer asks.
                const users = [{ credentials: relay.mint.player(1), count: perUser + 1 }];
                for (let left = total - perUser; left > 0; left -= perUser) {
                    users.push({ credentials: relay.mint.player(users.length + 1), count: Math.min(perUser, left) });
                }
                users.push({ credentials: relay.mint.guest(PLAYER), count: 1 });
                const { users: answers } = await relay.probe(peer, { op: 'allocate', users });
                const [first, ...others] = answers;
                const newcomer = others.pop()!;
                expect([first.granted, first.refused.map(r => r.code)], 'one user').toEqual([perUser, [QUOTA_REACHED]]);
                expect(others.map(user => user.refused), 'other users, inside both quotas').toEqual(others.map(() => []));
                expect(answers.reduce((sum, user) => sum + user.granted, 0), 'the whole relay').toBe(total);
                expect([newcomer.granted, newcomer.refused.map(r => r.code)], 'a newcomer to a full relay').toEqual([0, [QUOTA_REACHED]]);
            });
        });

        test(`coturn-${config}-max-bps: a stream at four times max-bps comes out at max-bps`, async () => {
            await withRelay(config, async (relay, peer) => {
                const maxBps = numericSetting(relay.rendered.conf, 'max-bps');
                const { sentBytes, receivedBytes, seconds } = await relay.probe(peer, {
                    op: 'stream', from: relay.mint.player(1), to: relay.mint.player(2), bytesPerSecond: 4 * maxBps, seconds: 6,
                });
                expect(sentBytes / seconds, 'the stream was never past the cap').toBeGreaterThan(3 * maxBps);
                // What coturn's exporter counts as sent on to a peer, once it has closed the sessions.
                let relayed = 0;
                await expect.poll(async () => {
                    const line = (await relay.metrics()).split('\n').find(l => l.startsWith('turn_total_traffic_peer_sentb '));
                    return (relayed = Number(line?.split(' ')[1] ?? 0));
                }, { message: 'coturn counted no relayed bytes' }).toBeGreaterThan(0);
                log(`coturn-${config}`, `max-bps ${maxBps}: ${sentBytes} B sent in ${seconds.toFixed(1)} s, ${relayed} B relayed, ${receivedBytes} B received`);
                // coturn allows max-bps in each of its clock's seconds, and a stream of N seconds touches up to N + 1 of them.
                expect(relayed / maxBps, 'seconds of max-bps that coturn relayed').toBeLessThanOrEqual(Math.ceil(seconds) + 1);
                expect(relayed / maxBps, 'seconds of max-bps that coturn relayed').toBeGreaterThan(seconds / 2);
                expect(receivedBytes, 'more came out than coturn says it relayed').toBeLessThanOrEqual(relayed);
            });
        });
    });
}
