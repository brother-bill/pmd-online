import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createSocket, type RemoteInfo, type Socket } from 'node:dgram';
import { createServer, type Server, type Socket as TcpSocket } from 'node:net';

/**
 * A STUN and TURN server for the e2e suite's WebRTC specs: RFC 5389 Binding
 * plus RFC 5766 TURN, reduced to what Chromium's libwebrtc sends, over UDP
 * and (optionally) TCP. Plain Node (`node:dgram`, `node:net`,
 * `node:crypto`) and erasable TypeScript only, so a topology can run it as
 * its own process inside a network namespace
 * (`node e2e/network/public-services.mjs`).
 *
 * What it does:
 *   - Binding, answered with XOR-MAPPED-ADDRESS (it is the topology's STUN
 *     server too).
 *   - Allocate with the long-term credential challenge (401 with REALM and
 *     NONCE, MESSAGE-INTEGRITY checked on every request after it and sent
 *     on every answer), Refresh, CreatePermission and ChannelBind.
 *   - Send indications and ChannelData from the client; Data indications
 *     and ChannelData back to it.
 *   - TURN over TCP (RFC 5766 §2.1: the client's leg is a TCP stream of
 *     STUN messages and 4-byte-aligned ChannelData; the relayed leg is
 *     still UDP), for a network that drops every UDP datagram.
 *
 * Each allocation gets its own relay socket on `host`:0. No TLS, no IPv6,
 * no DONT-FRAGMENT/EVEN-PORT/RESERVATION-TOKEN, no RFC 6062 TCP relaying,
 * no quotas: nothing the suite asks for. Not an npm TURN server: the one
 * candidate (`node-turn` 0.0.6) was last published in 2022 on log4js 6.3,
 * and a dependency would move the superproject's lockfile for a test seam.
 */

export interface TurnServerOptions {
    /** The address it listens and relays on. */
    host: string;
    /** The UDP (and TCP) port; 0, the default, lets the OS pick. */
    port?: number;
    /** Also accept TURN over TCP on the same port number. */
    tcp?: boolean;
    /**
     * How far away the server is: every datagram and TCP frame that reaches
     * it, from a client or from a peer at a relay port, is handled this many
     * milliseconds late, so a round trip to it (a Binding, an Allocate) takes
     * this long, and a datagram relayed between two clients spends it once
     * each way. 0, the default, is a server on the same wire.
     */
    rttMs?: number;
}

export interface TurnServer {
    readonly host: string;
    readonly port: number;
    readonly username: string;
    readonly credential: string;
    /** Allocations made so far, by client transport. */
    allocations(): { udp: number; tcp: number };
    close(): Promise<void>;
}

const MAGIC = 0x2112a442;
const REALM = 'pmd-e2e';
const LIFETIME_S = 600;

const Method = {
    Binding: 0x001,
    Allocate: 0x003,
    Refresh: 0x004,
    Send: 0x006,
    Data: 0x007,
    CreatePermission: 0x008,
    ChannelBind: 0x009,
} as const;
const Klass = { Request: 0x000, Indication: 0x010, Success: 0x100, Error: 0x110 } as const;
const Attr = {
    Username: 0x0006,
    MessageIntegrity: 0x0008,
    ErrorCode: 0x0009,
    ChannelNumber: 0x000c,
    Lifetime: 0x000d,
    XorPeerAddress: 0x0012,
    Data: 0x0013,
    Realm: 0x0014,
    Nonce: 0x0015,
    XorRelayedAddress: 0x0016,
    RequestedTransport: 0x0019,
    XorMappedAddress: 0x0020,
} as const;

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

/** One client leg: a UDP 5-tuple or a TCP connection. */
interface Client {
    id: string;
    transport: 'udp' | 'tcp';
    from: Address;
    send(bytes: Buffer): void;
}

interface Allocation {
    client: Client;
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
    return { method, klass, txid: raw.subarray(8, 20), attrs, integrityAt, raw: raw.subarray(0, 20 + length) };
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

/** ChannelData framing; over TCP padded to 4 bytes (RFC 5766 §11.5). */
function channelData(channel: number, data: Buffer, pad: boolean): Buffer {
    const head = Buffer.alloc(4);
    head.writeUInt16BE(channel, 0);
    head.writeUInt16BE(data.length, 2);
    const padding = pad ? (4 - (data.length % 4)) % 4 : 0;
    return Buffer.concat([head, data, Buffer.alloc(padding)]);
}

/** Start a server on `host`. `close()` it. */
export async function startTurnServer(options: TurnServerOptions): Promise<TurnServer> {
    const { host } = options;
    const username = `e2e-${randomBytes(4).toString('hex')}`;
    const credential = randomBytes(12).toString('hex');
    const longTermKey = createHash('md5').update(`${username}:${REALM}:${credential}`).digest();
    const nonce = randomBytes(8).toString('hex');
    const allocations = new Map<string, Allocation>();
    const made = { udp: 0, tcp: 0 };
    const rttMs = options.rttMs ?? 0;
    /**
     * Run `arrived` once a packet has crossed the distance to the server
     * (`rttMs`). One delay for every packet, so their order holds. A packet
     * still in transit when the server closes is lost, as it would be.
     */
    const inTransit = (arrived: () => void) => {
        if (rttMs <= 0) return arrived();
        setTimeout(() => {
            try {
                arrived();
            } catch {
                // the server closed while the packet was in transit
            }
        }, rttMs);
    };

    /** Long-term credentials: USERNAME/REALM/NONCE present and the HMAC right. */
    const authentic = (message: Message): boolean => {
        if (message.integrityAt === null) return false;
        if (message.attrs.get(Attr.Username)?.toString() !== username) return false;
        const signed = Buffer.from(message.raw.subarray(0, message.integrityAt));
        signed.writeUInt16BE(message.integrityAt + 24 - 20, 2);
        const expected = createHmac('sha1', longTermKey).update(signed).digest();
        return expected.equals(message.attrs.get(Attr.MessageIntegrity) ?? Buffer.alloc(0));
    };

    const challenge = (message: Message, client: Client) =>
        client.send(build(message.method, Klass.Error, message.txid, [
            attr(Attr.ErrorCode, errorCode(401, 'Unauthorized')),
            attr(Attr.Realm, Buffer.from(REALM)),
            attr(Attr.Nonce, Buffer.from(nonce)),
        ]));

    const fail = (message: Message, client: Client, code: number, reason: string) =>
        client.send(build(message.method, Klass.Error, message.txid, [attr(Attr.ErrorCode, errorCode(code, reason))], longTermKey));

    const ok = (message: Message, client: Client, attrs: Buffer[] = []) =>
        client.send(build(message.method, Klass.Success, message.txid, attrs, longTermKey));

    const release = (allocation: Allocation) => {
        if (allocations.get(allocation.client.id) !== allocation) return;
        allocations.delete(allocation.client.id);
        allocation.relay.close();
    };

    const allocated = (message: Message, allocation: Allocation) =>
        ok(message, allocation.client, [
            attr(Attr.XorRelayedAddress, xorAddress({ address: host, port: allocation.relayPort })),
            attr(Attr.XorMappedAddress, xorAddress(allocation.client.from)),
            attr(Attr.Lifetime, u32(LIFETIME_S)),
        ]);

    async function allocate(message: Message, client: Client): Promise<void> {
        const existing = allocations.get(client.id);
        if (existing) return allocated(message, existing); // a retransmit: the same answer
        if (message.attrs.get(Attr.RequestedTransport)?.readUInt8(0) !== 17) {
            return fail(message, client, 442, 'Unsupported Transport Protocol');
        }
        const relay = createSocket('udp4');
        await new Promise<void>(resolve => relay.bind(0, host, resolve));
        const allocation: Allocation = {
            client, relay, relayPort: relay.address().port, permissions: new Set(),
            channelByNumber: new Map(), numberByPeer: new Map(), expiresAt: Date.now() + LIFETIME_S * 1000,
        };
        allocations.set(client.id, allocation);
        made[client.transport] += 1;
        // A peer's datagram at the relay port goes back to the client, as
        // ChannelData when a channel is bound, else as a Data indication.
        relay.on('message', (data, from: RemoteInfo) => inTransit(() => {
            if (allocations.get(client.id) !== allocation || !allocation.permissions.has(from.address)) return;
            const channel = allocation.numberByPeer.get(key(from));
            client.send(channel !== undefined
                ? channelData(channel, data, client.transport === 'tcp')
                : build(Method.Data, Klass.Indication, randomBytes(12), [
                    attr(Attr.XorPeerAddress, xorAddress(from)),
                    attr(Attr.Data, data),
                ]));
        }));
        allocated(message, allocation);
    }

    /** One STUN message or ChannelData frame from a client. */
    function handle(raw: Buffer, client: Client): void {
        if (raw.length >= 4 && (raw[0] & 0xc0) === 0x40) {
            const allocation = allocations.get(client.id);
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
            client.send(build(Method.Binding, Klass.Success, message.txid, [attr(Attr.XorMappedAddress, xorAddress(client.from))]));
            return;
        }
        if (message.method === Method.Send && message.klass === Klass.Indication) {
            const allocation = allocations.get(client.id);
            const peer = readXorAddress(message.attrs.get(Attr.XorPeerAddress));
            const data = message.attrs.get(Attr.Data);
            if (allocation && peer && data && allocation.permissions.has(peer.address)) {
                allocation.relay.send(data, peer.port, peer.address);
            }
            return;
        }
        if (message.klass !== Klass.Request) return;
        if (!authentic(message)) return challenge(message, client);
        const allocation = allocations.get(client.id);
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

    const safely = (raw: Buffer, client: Client) => {
        try {
            handle(raw, client);
        } catch {
            // A malformed datagram or frame is dropped, as a real server would.
        }
    };

    // ─── UDP ───
    const udp = createSocket('udp4');
    udp.on('message', (raw, from) => {
        const address = { address: from.address, port: from.port };
        inTransit(() => safely(raw, {
            id: `udp ${key(address)}`, transport: 'udp', from: address,
            send: bytes => udp.send(bytes, address.port, address.address),
        }));
    });
    await new Promise<void>(resolve => udp.bind(options.port ?? 0, host, resolve));
    const port = udp.address().port;

    // ─── TCP: a stream of STUN messages and padded ChannelData ───
    let tcp: Server | null = null;
    const connections = new Set<TcpSocket>();
    if (options.tcp) {
        tcp = createServer(socket => {
            connections.add(socket);
            const from = { address: socket.remoteAddress ?? '', port: socket.remotePort ?? 0 };
            const client: Client = { id: `tcp ${key(from)}`, transport: 'tcp', from, send: bytes => socket.write(bytes) };
            let pending = Buffer.alloc(0);
            socket.on('data', chunk => {
                pending = Buffer.concat([pending, chunk]);
                while (pending.length >= 4) {
                    const isChannel = (pending[0] & 0xc0) === 0x40;
                    const length = pending.readUInt16BE(2);
                    const frame = isChannel ? 4 + length + ((4 - (length % 4)) % 4) : 20 + length;
                    if (pending.length < frame) break;
                    const bytes = pending.subarray(0, frame);
                    inTransit(() => {
                        if (!socket.destroyed) safely(bytes, client);
                    });
                    pending = pending.subarray(frame);
                }
            });
            const drop = () => {
                connections.delete(socket);
                const allocation = allocations.get(client.id);
                if (allocation) release(allocation);
            };
            socket.on('close', drop);
            socket.on('error', drop);
        });
        await new Promise<void>((resolve, reject) => {
            tcp!.once('error', reject);
            tcp!.listen(port, host, () => resolve());
        });
    }

    const sweep = setInterval(() => {
        for (const allocation of allocations.values()) if (allocation.expiresAt < Date.now()) release(allocation);
    }, 30_000);
    sweep.unref();

    return {
        host,
        port,
        username,
        credential,
        allocations: () => ({ ...made }),
        async close() {
            clearInterval(sweep);
            for (const allocation of [...allocations.values()]) release(allocation);
            for (const socket of connections) socket.destroy();
            await Promise.all([
                new Promise<void>(resolve => udp.close(() => resolve())),
                tcp ? new Promise<void>(resolve => tcp!.close(() => resolve())) : Promise.resolve(),
            ]);
        },
    };
}
