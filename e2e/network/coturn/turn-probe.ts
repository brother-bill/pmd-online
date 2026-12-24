// A bare TURN client (RFC 5766 over UDP), run by the coturn rows INSIDE a
// peer's network namespace:
//
//   node turn-probe.ts '<json>'
//
// It asks coturn for things a browser never shows an answer to (an error code,
// the 121st allocation, a stream past max-bps) and prints what coturn
// answered as one JSON line. It judges nothing: the rows do
// (`coturn-limits.spec.ts`). Node only, erasable TypeScript only.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createSocket, type Socket } from 'node:dgram';
import process from 'node:process';

export interface Credentials { username: string; credential: string }
/** coturn's answer to one request: `code` 0 for a success, else its ERROR-CODE. */
export interface Answer { code: number; reason: string }

export type ProbeRequest =
    /** Send STUN Bindings until one is answered: the relay is up. */
    | { op: 'binding'; server: string; port: number }
    /** Allocate once, then ask for a permission and a channel to each peer. */
    | { op: 'peers'; server: string; port: number; credentials: Credentials; peers: string[] }
    /** Allocate `count` times for each user in turn, holding every one until the end. */
    | { op: 'allocate'; server: string; port: number; users: { credentials: Credentials; count: number }[] }
    /** Relay `bytesPerSecond` from one allocation to another for `seconds` (the result says how long it really took). */
    | { op: 'stream'; server: string; port: number; from: Credentials; to: Credentials; bytesPerSecond: number; seconds: number };

export interface BindingResult { answered: true }
export interface PeersResult { allocate: Answer; peers: { peer: string; permission: Answer; channel: Answer }[] }
export interface AllocateResult { users: { granted: number; refused: Answer[] }[] }
export interface StreamResult { sentBytes: number; receivedBytes: number; seconds: number }

const MAGIC = 0x2112a442;
const BINDING = 0x001;
const ALLOCATE = 0x003;
const REFRESH = 0x004;
const CREATE_PERMISSION = 0x008;
const CHANNEL_BIND = 0x009;
const CHANNEL_HEADER_BYTES = 4;
/** A request is sent again this often, and given up on after the limit. */
const RETRY_MS = 200;
const ANSWER_LIMIT_MS = 10_000;

const attribute = (type: number, value: Buffer): Buffer => {
    const head = Buffer.alloc(4);
    head.writeUInt16BE(type, 0);
    head.writeUInt16BE(value.length, 2);
    return Buffer.concat([head, value, Buffer.alloc((4 - (value.length % 4)) % 4)]);
};

/** XOR-PEER-ADDRESS (0x0012), IPv4 only. */
const peerAddress = (address: string, port: number): Buffer => {
    const value = Buffer.alloc(8);
    value[1] = 1;
    value.writeUInt16BE(port ^ (MAGIC >>> 16), 2);
    const ip = address.split('.').reduce((n, octet) => n * 256 + Number(octet), 0);
    value.writeUInt32BE((ip ^ MAGIC) >>> 0, 4);
    return attribute(0x0012, value);
};

function readAttributes(message: Buffer): Map<number, Buffer> {
    const found = new Map<number, Buffer>();
    for (let at = 20; at + 4 <= message.length;) {
        const length = message.readUInt16BE(at + 2);
        found.set(message.readUInt16BE(at), message.subarray(at + 4, at + 4 + length));
        at += 4 + length + ((4 - (length % 4)) % 4);
    }
    return found;
}

class TurnClient {
    private readonly socket: Socket = createSocket('udp4');
    private readonly waiting = new Map<string, (message: Buffer) => void>();
    private realm = Buffer.alloc(0);
    private nonce = Buffer.alloc(0);
    /** The relayed address, once allocated. */
    relayed = { address: '', port: 0 };
    channelBytes = 0;
    private readonly server: string;
    private readonly port: number;
    private readonly credentials: Credentials;

    constructor(server: string, port: number, credentials: Credentials) {
        this.server = server;
        this.port = port;
        this.credentials = credentials;
        this.socket.on('message', message => {
            // ChannelData's first two bits are 01, a STUN message's 00.
            if (message[0] >> 6 === 1) this.channelBytes += message.length;
            else this.waiting.get(message.subarray(8, 20).toString('hex'))?.(message);
        });
    }

    private exchange(method: number, attributes: Buffer[]): Promise<Buffer> {
        const id = randomBytes(12);
        const signed = this.nonce.length > 0;
        const body = Buffer.concat([
            ...attributes,
            ...(signed ? [attribute(0x0006, Buffer.from(this.credentials.username)), attribute(0x0014, this.realm), attribute(0x0015, this.nonce)] : []),
        ]);
        const head = Buffer.alloc(8);
        head.writeUInt16BE(method, 0);
        head.writeUInt16BE(body.length + (signed ? 24 : 0), 2);
        head.writeUInt32BE(MAGIC, 4);
        let message = Buffer.concat([head, id, body]);
        if (signed) {
            const key = createHash('md5').update(`${this.credentials.username}:${this.realm.toString()}:${this.credentials.credential}`).digest();
            message = Buffer.concat([message, attribute(0x0008, createHmac('sha1', key).update(message).digest())]);
        }
        return new Promise((resolve, reject) => {
            const send = () => this.socket.send(message, this.port, this.server);
            const again = setInterval(send, RETRY_MS);
            const done = () => {
                clearInterval(again);
                clearTimeout(limit);
                this.waiting.delete(id.toString('hex'));
            };
            const limit = setTimeout(() => {
                done();
                reject(new Error(`coturn never answered method ${method} at ${this.server}:${this.port}`));
            }, ANSWER_LIMIT_MS);
            this.waiting.set(id.toString('hex'), answer => {
                done();
                resolve(answer);
            });
            send();
        });
    }

    /** One request, answered: the 401 that carries the realm and nonce (or a 438 with a new nonce) is retried once, signed. */
    private async request(method: number, attributes: Buffer[]): Promise<Answer> {
        for (let attempt = 0; ; attempt++) {
            const message = await this.exchange(method, attributes);
            const answer = readAttributes(message);
            const error = answer.get(0x0009);
            if (!error) {
                const relayed = answer.get(0x0016);
                if (relayed) {
                    const ip = (relayed.readUInt32BE(4) ^ MAGIC) >>> 0;
                    this.relayed = { address: [24, 16, 8, 0].map(shift => (ip >>> shift) & 255).join('.'), port: relayed.readUInt16BE(2) ^ (MAGIC >>> 16) };
                }
                return { code: 0, reason: '' };
            }
            const code = error[2] * 100 + error[3];
            const challenge = code === 438 || (code === 401 && this.nonce.length === 0);
            if (!challenge || attempt === 1) return { code, reason: error.subarray(4).toString() };
            this.realm = Buffer.from(answer.get(0x0014) ?? this.realm);
            this.nonce = Buffer.from(answer.get(0x0015) ?? this.nonce);
        }
    }

    async binding(): Promise<void> {
        await this.exchange(BINDING, []);
    }

    /** REQUESTED-TRANSPORT: UDP. */
    allocate(): Promise<Answer> {
        return this.request(ALLOCATE, [attribute(0x0019, Buffer.from([17, 0, 0, 0]))]);
    }

    permit(address: string): Promise<Answer> {
        return this.request(CREATE_PERMISSION, [peerAddress(address, 0)]);
    }

    bindChannel(channel: number, address: string, port: number): Promise<Answer> {
        const number = Buffer.alloc(4);
        number.writeUInt16BE(channel, 0);
        return this.request(CHANNEL_BIND, [attribute(0x000c, number), peerAddress(address, port)]);
    }

    /** ChannelData, `bytes` long with its header. */
    sendChannel(channel: number, bytes: number): void {
        const message = Buffer.alloc(bytes);
        message.writeUInt16BE(channel, 0);
        message.writeUInt16BE(bytes - CHANNEL_HEADER_BYTES, 2);
        this.socket.send(message, this.port, this.server);
    }

    /** Give the allocation back (a Refresh to 0 s), so coturn logs what the session used. */
    async release(): Promise<void> {
        if (this.relayed.port) await this.request(REFRESH, [attribute(0x000d, Buffer.alloc(4))]);
        this.socket.close();
    }
}

async function binding(request: Extract<ProbeRequest, { op: 'binding' }>): Promise<BindingResult> {
    const client = new TurnClient(request.server, request.port, { username: '', credential: '' });
    await client.binding();
    await client.release();
    return { answered: true };
}

async function peers(request: Extract<ProbeRequest, { op: 'peers' }>): Promise<PeersResult> {
    const client = new TurnClient(request.server, request.port, request.credentials);
    const result: PeersResult = { allocate: await client.allocate(), peers: [] };
    if (result.allocate.code === 0) {
        for (const [i, peer] of request.peers.entries()) {
            result.peers.push({ peer, permission: await client.permit(peer), channel: await client.bindChannel(0x4000 + i, peer, 9) });
        }
    }
    await client.release();
    return result;
}

async function allocate(request: Extract<ProbeRequest, { op: 'allocate' }>): Promise<AllocateResult> {
    const held: TurnClient[] = [];
    const users: AllocateResult['users'] = [];
    for (const { credentials, count } of request.users) {
        const user = { granted: 0, refused: [] as Answer[] };
        for (let i = 0; i < count; i++) {
            const client = new TurnClient(request.server, request.port, credentials);
            held.push(client);
            const answer = await client.allocate();
            if (answer.code === 0) user.granted++;
            else user.refused.push(answer);
        }
        users.push(user);
    }
    await Promise.all(held.map(client => client.release()));
    return { users };
}

async function stream(request: Extract<ProbeRequest, { op: 'stream' }>): Promise<StreamResult> {
    const CHANNEL = 0x4000;
    const MESSAGE_BYTES = 256;
    const TICK_MS = 20;
    const from = new TurnClient(request.server, request.port, request.from);
    const to = new TurnClient(request.server, request.port, request.to);
    const must = (what: string, answer: Answer) => {
        if (answer.code) throw new Error(`${what}: ${answer.code} ${answer.reason}`);
    };
    must('the sender\'s Allocate', await from.allocate());
    must('the receiver\'s Allocate', await to.allocate());
    must('the sender\'s ChannelBind', await from.bindChannel(CHANNEL, to.relayed.address, to.relayed.port));
    must('the receiver\'s ChannelBind', await to.bindChannel(CHANNEL, from.relayed.address, from.relayed.port));
    let sentBytes = 0;
    let seconds = 0;
    const started = Date.now();
    await new Promise<void>(resolve => {
        const tick = setInterval(() => {
            const elapsed = (Date.now() - started) / 1000;
            if (elapsed >= request.seconds) {
                seconds = elapsed;
                clearInterval(tick);
                resolve();
                return;
            }
            while (sentBytes < elapsed * request.bytesPerSecond) {
                from.sendChannel(CHANNEL, MESSAGE_BYTES);
                sentBytes += MESSAGE_BYTES;
            }
        }, TICK_MS);
    });
    // What is still on its way.
    await new Promise(resolve => setTimeout(resolve, 250));
    const result = { sentBytes, receivedBytes: to.channelBytes, seconds };
    await from.release();
    await to.release();
    return result;
}

const request = JSON.parse(process.argv[2]) as ProbeRequest;
const answer = (): Promise<object> => {
    switch (request.op) {
        case 'binding': return binding(request);
        case 'peers': return peers(request);
        case 'allocate': return allocate(request);
        case 'stream': return stream(request);
    }
};
process.stdout.write(`${JSON.stringify(await answer())}\n`);
