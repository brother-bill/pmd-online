import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createSocket, type RemoteInfo, type Socket } from 'node:dgram';
import type { Page } from '@playwright/test';
import { test as base } from './fixtures';

/**
 * A TURN relay on 127.0.0.1 for the suite's two-browser WebRTC specs, so a
 * pair never depends on the host's network: not its interfaces, its
 * firewall, mDNS, NAT hairpinning or public STUN.
 *
 * Why: brobot-mc1's e2e runner is walled off every private range by an
 * nftables egress table (the superproject's
 * `deploy/runners/register-mc1-e2e-runner.sh`), and its only routes between
 * two pages are mc1's LAN and Docker-bridge addresses, which that table
 * rejects. `dojo-seal` failed there three ways in a row (mDNS names nobody
 * resolved, then the LAN address, then 127.0.0.1 host candidates that ICE
 * never completed). With `useTurnRelay` (`__pmdTestApi.useIceServers`)
 * the page gathers relay candidates only (`iceTransportPolicy: 'relay'`)
 * through this server, so both ends of every pair are a port on 127.0.0.1
 * that this process owns, and the bytes cross loopback here.
 *
 * It is RFC 5766 (TURN over UDP) reduced to what Chromium's libwebrtc sends:
 * Binding, Allocate (with the long-term credential challenge), Refresh,
 * CreatePermission, ChannelBind, Send indications and ChannelData, and the
 * Data indications and ChannelData it sends back. Each allocation gets its
 * own relay socket on 127.0.0.1:0. No TCP, no TLS, no IPv6, no
 * DONT-FRAGMENT/EVEN-PORT/RESERVATION-TOKEN, no allocation quotas: nothing
 * the suite asks for. Not a dependency on an npm TURN server: the one
 * candidate (`node-turn` 0.0.6) was last published in 2022 on log4js 6.3,
 * and a dependency would move the superproject's lockfile for a test seam.
 *
 * One relay per worker (the `turnRelay` fixture of this file's `test`), on an
 * ephemeral port the OS picks, so parallel workers never collide. Its
 * credentials are random per start and never leave the run.
 */

export interface TurnRelay {
    /** `turn:127.0.0.1:<port>?transport=udp` */
    readonly urls: string;
    readonly username: string;
    readonly credential: string;
    /** Allocations made so far, for a spec's diagnostics. */
    allocations(): number;
    close(): Promise<void>;
}

const MAGIC = 0x2112a442;
const REALM = 'pmd-e2e';
const LIFETIME_S = 600;

const enum Method {
    Binding = 0x001,
    Allocate = 0x003,
    Refresh = 0x004,
    Send = 0x006,
    Data = 0x007,
    CreatePermission = 0x008,
    ChannelBind = 0x009,
}
const enum Klass {
    Request = 0x000,
    Indication = 0x010,
    Success = 0x100,
    Error = 0x110,
}
const enum Attr {
    Username = 0x0006,
    MessageIntegrity = 0x0008,
    ErrorCode = 0x0009,
    ChannelNumber = 0x000c,
    Lifetime = 0x000d,
    XorPeerAddress = 0x0012,
    Data = 0x0013,
    Realm = 0x0014,
    Nonce = 0x0015,
    XorRelayedAddress = 0x0016,
    RequestedTransport = 0x0019,
    XorMappedAddress = 0x0020,
}

interface Message {
    method: number;
    klass: number;
    txid: Buffer;
    attrs: Map<number, Buffer>;
    /** Offset of MESSAGE-INTEGRITY's header, when there is one. */
    integrityAt: number | null;
    raw: Buffer;
}

interface Address {
    address: string;
    port: number;
}

interface Allocation {
    client: Address;
    relay: Socket;
    relayPort: number;
    /** Peer IPs with a permission (RFC 5766 §8: by address, any port). */
    permissions: Set<string>;
    channelByNumber: Map<number, Address>;
    numberByPeer: Map<string, number>;
    expiresAt: number;
}

const key = (a: Address) => `${a.address}:${a.port}`;

function parse(raw: Buffer): Message | null {
    if (raw.length < 20 || (raw[0] & 0xc0) !== 0 || raw.readUInt32BE(4) !== MAGIC) return null;
    const type = raw.readUInt16BE(0);
    const length = raw.readUInt16BE(2);
    if (20 + length > raw.length) return null;
    const method = (type & 0x000f) | ((type & 0x00e0) >> 1) | ((type & 0x3e00) >> 2);
    const klass = type & 0x0110;
    const attrs = new Map<number, Buffer>();
    let integrityAt: number | null = null;
    for (let at = 20; at + 4 <= 20 + length;) {
        const attrType = raw.readUInt16BE(at);
        const attrLength = raw.readUInt16BE(at + 2);
        if (attrType === Attr.MessageIntegrity) integrityAt = at;
        if (!attrs.has(attrType)) attrs.set(attrType, raw.subarray(at + 4, at + 4 + attrLength));
        at += 4 + attrLength + ((4 - (attrLength % 4)) % 4);
        if (integrityAt !== null) break; // only FINGERPRINT may follow it
    }
    return { method, klass, txid: raw.subarray(8, 20), attrs, integrityAt, raw };
}

function typeOf(method: number, klass: number): number {
    return (method & 0x000f) | ((method & 0x0070) << 1) | ((method & 0x0f80) << 2) | klass;
}

function attr(type: number, value: Buffer): Buffer {
    const pad = (4 - (value.length % 4)) % 4;
    const out = Buffer.alloc(4 + value.length + pad);
    out.writeUInt16BE(type, 0);
    out.writeUInt16BE(value.length, 2);
    value.copy(out, 4);
    return out;
}

function xorAddress(a: Address): Buffer {
    const out = Buffer.alloc(8);
    out.writeUInt8(0x01, 1); // IPv4
    out.writeUInt16BE(a.port ^ (MAGIC >>> 16), 2);
    const ip = a.address.split('.').reduce((n, part) => ((n << 8) | Number(part)) >>> 0, 0);
    out.writeUInt32BE((ip ^ MAGIC) >>> 0, 4);
    return out;
}

function readXorAddress(value: Buffer | undefined): Address | null {
    if (!value || value.length < 8 || value.readUInt8(1) !== 0x01) return null;
    const port = value.readUInt16BE(2) ^ (MAGIC >>> 16);
    const ip = (value.readUInt32BE(4) ^ MAGIC) >>> 0;
    return { address: [ip >>> 24, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255].join('.'), port };
}

function u32(value: number): Buffer {
    const out = Buffer.alloc(4);
    out.writeUInt32BE(value, 0);
    return out;
}

/** A whole message; with `integrityKey` it ends in MESSAGE-INTEGRITY (RFC 5389 §15.4). */
function build(method: number, klass: number, txid: Buffer, attrs: Buffer[], integrityKey?: Buffer): Buffer {
    const body = Buffer.concat(attrs);
    const header = Buffer.alloc(20);
    header.writeUInt16BE(typeOf(method, klass), 0);
    header.writeUInt32BE(MAGIC, 4);
    txid.copy(header, 8);
    if (!integrityKey) {
        header.writeUInt16BE(body.length, 2);
        return Buffer.concat([header, body]);
    }
    header.writeUInt16BE(body.length + 24, 2);
    const hmac = createHmac('sha1', integrityKey).update(Buffer.concat([header, body])).digest();
    return Buffer.concat([header, body, attr(Attr.MessageIntegrity, hmac)]);
}

function errorCode(code: number, reason: string): Buffer {
    const out = Buffer.alloc(4 + Buffer.byteLength(reason));
    out.writeUInt8(Math.floor(code / 100), 2);
    out.writeUInt8(code % 100, 3);
    out.write(reason, 4);
    return out;
}

/** Start a relay on 127.0.0.1. `close()` it; a worker fixture does. */
export async function startTurnRelay(): Promise<TurnRelay> {
    const username = `e2e-${randomBytes(4).toString('hex')}`;
    const credential = randomBytes(12).toString('hex');
    const longTermKey = createHash('md5').update(`${username}:${REALM}:${credential}`).digest();
    const nonce = randomBytes(8).toString('hex');
    const server = createSocket('udp4');
    const allocations = new Map<string, Allocation>();
    let made = 0;

    const send = (to: Address, bytes: Buffer) => server.send(bytes, to.port, to.address);

    /** Long-term credentials: USERNAME/REALM/NONCE present and the HMAC right. */
    const authentic = (message: Message): boolean => {
        if (message.integrityAt === null) return false;
        if (message.attrs.get(Attr.Username)?.toString() !== username) return false;
        const signed = Buffer.from(message.raw.subarray(0, message.integrityAt));
        signed.writeUInt16BE(message.integrityAt + 24 - 20, 2);
        const expected = createHmac('sha1', longTermKey).update(signed).digest();
        return expected.equals(message.attrs.get(Attr.MessageIntegrity) ?? Buffer.alloc(0));
    };

    const challenge = (message: Message, to: Address) =>
        send(to, build(message.method, Klass.Error, message.txid, [
            attr(Attr.ErrorCode, errorCode(401, 'Unauthorized')),
            attr(Attr.Realm, Buffer.from(REALM)),
            attr(Attr.Nonce, Buffer.from(nonce)),
        ]));

    const fail = (message: Message, to: Address, code: number, reason: string) =>
        send(to, build(message.method, Klass.Error, message.txid, [attr(Attr.ErrorCode, errorCode(code, reason))], longTermKey));

    const ok = (message: Message, to: Address, attrs: Buffer[] = []) =>
        send(to, build(message.method, Klass.Success, message.txid, attrs, longTermKey));

    const release = (allocation: Allocation) => {
        allocations.delete(key(allocation.client));
        allocation.relay.close();
    };

    async function allocate(message: Message, client: Address): Promise<void> {
        const existing = allocations.get(key(client));
        if (existing) {
            // A retransmit of the request that made it: the same answer.
            ok(message, client, [
                attr(Attr.XorRelayedAddress, xorAddress({ address: '127.0.0.1', port: existing.relayPort })),
                attr(Attr.XorMappedAddress, xorAddress(client)),
                attr(Attr.Lifetime, u32(LIFETIME_S)),
            ]);
            return;
        }
        if (message.attrs.get(Attr.RequestedTransport)?.readUInt8(0) !== 17) {
            fail(message, client, 442, 'Unsupported Transport Protocol');
            return;
        }
        const relay = createSocket('udp4');
        await new Promise<void>(resolve => relay.bind(0, '127.0.0.1', resolve));
        const allocation: Allocation = {
            client, relay, relayPort: relay.address().port, permissions: new Set(),
            channelByNumber: new Map(), numberByPeer: new Map(), expiresAt: Date.now() + LIFETIME_S * 1000,
        };
        allocations.set(key(client), allocation);
        made += 1;
        // A peer's datagram at the relay port goes back to the client, as
        // ChannelData when a channel is bound, else as a Data indication.
        relay.on('message', (data, from: RemoteInfo) => {
            if (!allocation.permissions.has(from.address)) return;
            const channel = allocation.numberByPeer.get(key(from));
            if (channel !== undefined) {
                const head = Buffer.alloc(4);
                head.writeUInt16BE(channel, 0);
                head.writeUInt16BE(data.length, 2);
                send(client, Buffer.concat([head, data]));
            } else {
                send(client, build(Method.Data, Klass.Indication, randomBytes(12), [
                    attr(Attr.XorPeerAddress, xorAddress(from)),
                    attr(Attr.Data, data),
                ]));
            }
        });
        ok(message, client, [
            attr(Attr.XorRelayedAddress, xorAddress({ address: '127.0.0.1', port: allocation.relayPort })),
            attr(Attr.XorMappedAddress, xorAddress(client)),
            attr(Attr.Lifetime, u32(LIFETIME_S)),
        ]);
    }

    function handle(raw: Buffer, from: RemoteInfo): void {
        const client = { address: from.address, port: from.port };
        // ChannelData: the first two bits are 01.
        if (raw.length >= 4 && (raw[0] & 0xc0) === 0x40) {
            const allocation = allocations.get(key(client));
            const peer = allocation?.channelByNumber.get(raw.readUInt16BE(0));
            const length = raw.readUInt16BE(2);
            if (allocation && peer && 4 + length <= raw.length) {
                allocation.relay.send(raw.subarray(4, 4 + length), peer.port, peer.address);
            }
            return;
        }
        const message = parse(raw);
        if (!message) return;
        if (message.method === Method.Binding && message.klass === Klass.Request) {
            send(client, build(Method.Binding, Klass.Success, message.txid, [attr(Attr.XorMappedAddress, xorAddress(client))]));
            return;
        }
        if (message.method === Method.Send && message.klass === Klass.Indication) {
            const allocation = allocations.get(key(client));
            const peer = readXorAddress(message.attrs.get(Attr.XorPeerAddress));
            const data = message.attrs.get(Attr.Data);
            if (allocation && peer && data && allocation.permissions.has(peer.address)) {
                allocation.relay.send(data, peer.port, peer.address);
            }
            return;
        }
        if (message.klass !== Klass.Request) return;
        if (!authentic(message)) {
            challenge(message, client);
            return;
        }
        const allocation = allocations.get(key(client));
        switch (message.method) {
            case Method.Allocate:
                void allocate(message, client);
                return;
            case Method.Refresh: {
                if (!allocation) return fail(message, client, 437, 'Allocation Mismatch');
                const asked = message.attrs.get(Attr.Lifetime)?.readUInt32BE(0) ?? LIFETIME_S;
                if (asked === 0) release(allocation);
                else allocation.expiresAt = Date.now() + LIFETIME_S * 1000;
                return ok(message, client, [attr(Attr.Lifetime, u32(asked === 0 ? 0 : LIFETIME_S))]);
            }
            case Method.CreatePermission: {
                if (!allocation) return fail(message, client, 437, 'Allocation Mismatch');
                const peer = readXorAddress(message.attrs.get(Attr.XorPeerAddress));
                if (!peer) return fail(message, client, 400, 'Bad Request');
                allocation.permissions.add(peer.address);
                return ok(message, client);
            }
            case Method.ChannelBind: {
                if (!allocation) return fail(message, client, 437, 'Allocation Mismatch');
                const peer = readXorAddress(message.attrs.get(Attr.XorPeerAddress));
                const number = message.attrs.get(Attr.ChannelNumber)?.readUInt16BE(0);
                if (!peer || number === undefined || number < 0x4000 || number > 0x7fff) {
                    return fail(message, client, 400, 'Bad Request');
                }
                allocation.channelByNumber.set(number, peer);
                allocation.numberByPeer.set(key(peer), number);
                allocation.permissions.add(peer.address);
                return ok(message, client);
            }
            default:
                return fail(message, client, 400, 'Bad Request');
        }
    }

    server.on('message', (raw, from) => {
        try {
            handle(raw, from);
        } catch {
            // A malformed datagram is dropped, as a real server would.
        }
    });
    await new Promise<void>(resolve => server.bind(0, '127.0.0.1', resolve));
    const sweep = setInterval(() => {
        for (const allocation of allocations.values()) if (allocation.expiresAt < Date.now()) release(allocation);
    }, 30_000);
    sweep.unref();

    return {
        urls: `turn:127.0.0.1:${server.address().port}?transport=udp`,
        username,
        credential,
        allocations: () => made,
        async close() {
            clearInterval(sweep);
            for (const allocation of [...allocations.values()]) release(allocation);
            await new Promise<void>(resolve => server.close(() => resolve()));
        },
    };
}

/**
 * The suite's `test` (`helpers/fixtures.ts`) plus a worker-scoped
 * `turnRelay`, for a spec that pairs browsers: import `test` from here, call
 * `useTurnRelay(page, turnRelay)` on each page before its party forms, and
 * assert the pair with `selectedPairs` (`recordPeerConnections` as the
 * context's init script).
 */
export const test = base.extend<object, { turnRelay: TurnRelay }>({
    turnRelay: [
        // eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern
        async ({}, use) => {
            const relay = await startTurnRelay();
            await use(relay);
            await relay.close();
        },
        { scope: 'worker' },
    ],
});

/** Point this page's next party rooms at the relay, relay candidates only. */
export async function useTurnRelay(page: Page, relay: TurnRelay): Promise<void> {
    await page.evaluate(
        config => (window as any).__pmdTestApi.useIceServers(config),
        {
            iceServers: [{ urls: relay.urls, username: relay.username, credential: relay.credential }],
            iceTransportPolicy: 'relay' as const,
        },
    );
}

/**
 * The candidate pair ICE selected on each connected peer connection of this
 * page, read from `getStats()`. Needs `recordPeerConnections` in the page.
 */
export interface SelectedPair {
    local: { type: string; address: string };
    remote: { type: string; address: string };
}

/** An init script: remember every RTCPeerConnection that sets a local description. */
export function recordPeerConnections(): void {
    const seen: RTCPeerConnection[] = ((window as any).__e2ePeerConnections = []);
    const setLocal = RTCPeerConnection.prototype.setLocalDescription;
    RTCPeerConnection.prototype.setLocalDescription = function (this: RTCPeerConnection, ...args: unknown[]) {
        if (!seen.includes(this)) seen.push(this);
        return (setLocal as (...a: unknown[]) => Promise<void>).apply(this, args);
    } as typeof setLocal;
}

export const selectedPairs = (page: Page): Promise<SelectedPair[]> =>
    page.evaluate(async () => {
        const out: { local: { type: string; address: string }; remote: { type: string; address: string } }[] = [];
        for (const pc of ((window as any).__e2ePeerConnections ?? []) as RTCPeerConnection[]) {
            if (pc.connectionState !== 'connected') continue;
            const stats = [...(await pc.getStats()).values()] as any[];
            const byId = new Map(stats.map(entry => [entry.id, entry]));
            const transport = stats.find(entry => entry.type === 'transport' && entry.selectedCandidatePairId);
            const pair = transport && byId.get(transport.selectedCandidatePairId);
            if (!pair) continue;
            const side = (id: string) => ({
                type: String(byId.get(id)?.candidateType),
                address: String(byId.get(id)?.address ?? '(withheld)'),
            });
            out.push({ local: side(pair.localCandidateId), remote: side(pair.remoteCandidateId) });
        }
        return out;
    });
