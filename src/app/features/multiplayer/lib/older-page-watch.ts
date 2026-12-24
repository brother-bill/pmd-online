import type { SignalingSocket } from './signaling-clock';

/**
 * Hears a page of the build before Trystero 0.27 trying our party.
 *
 * The two versions cannot talk to each other, and neither can tell: they
 * hash a room's topic differently (0.26 a SHA-1 in base 36, 0.27 a SHA-256 in
 * base64url), so each announces where the other is not listening and both
 * sit in an empty party. An old page cannot be taught anything any more. It
 * gets the update prompt from its own service worker within
 * `BALANCE.appUpdate.checkIntervalMs`, or on its next return to the tab. This
 * is the other half: the page that did update subscribes to the old topic
 * too, on the relay sockets the party already holds, and the player on it is
 * told that somebody has to reload (`OlderPageNoticeService`).
 *
 * It only listens. Nothing is published on the old topic, so an old page
 * notices nothing, and an announcement carries nothing but a random peer id,
 * which is not kept.
 *
 * Delete this, its notice and its line once no page of 0.26 can be open any
 * more (docs/implementation/trystero-0-27.md, "Remaining risks").
 */

/** The topic Trystero 0.26 announced `roomId` on (its `crypto.mjs` `sha1` of `Trystero@app@room`). */
export async function olderRoomTopic(appId: string, roomId: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`Trystero@${appId}@${roomId}`));
    return Array.from(new Uint8Array(digest), byte => byte.toString(36)).join('');
}

/** The Nostr event kind 0.26 published that topic under (its `topicToKind`). */
export function olderTopicKind(topic: string): number {
    let sum = 0;
    for (let i = 0; i < topic.length; i++) sum += topic.charCodeAt(i);
    return (sum % 10_000) + 20_000;
}

/** Trystero's own allowance on `since`: an announcement may be stamped a little early. */
const SINCE_SLACK_S = 60;
const SOCKET_OPEN = 1;

type RelaySocket = EventTarget & { readyState: number; send(data: string): void };

function isRelaySocket(socket: unknown): socket is RelaySocket {
    return socket instanceof EventTarget && typeof (socket as { send?: unknown }).send === 'function';
}

export class OlderPageWatch {
    private readonly subId = `pmd-older-${Math.random().toString(36).slice(2, 12)}`;
    private readonly watched = new Map<RelaySocket, () => void>();

    constructor(
        private readonly topic: string,
        /** Called for every announcement heard, so a caller can tell a page that is still there. */
        private readonly heard: () => void,
        /** The clock signaling runs on (epoch ms), corrected where the device's is off. */
        private readonly now: () => number,
    ) {}

    /** Subscribe on every open socket not subscribed yet, and forget the ones that are gone. Idempotent. */
    watch(sockets: readonly SignalingSocket['socket'][]): void {
        const current = new Set<unknown>(sockets);
        for (const [socket, stop] of [...this.watched]) {
            if (current.has(socket) && socket.readyState === SOCKET_OPEN) continue;
            stop();
            this.watched.delete(socket);
        }
        for (const socket of sockets) {
            if (!isRelaySocket(socket) || socket.readyState !== SOCKET_OPEN || this.watched.has(socket)) continue;
            const onMessage = (event: Event) => this.frame((event as MessageEvent).data);
            socket.addEventListener('message', onMessage);
            this.watched.set(socket, () => socket.removeEventListener('message', onMessage));
            this.send(socket, [
                'REQ',
                this.subId,
                { kinds: [olderTopicKind(this.topic)], since: Math.floor(this.now() / 1000) - SINCE_SLACK_S, '#x': [this.topic] },
            ]);
        }
    }

    stop(): void {
        for (const [socket, stop] of this.watched) {
            stop();
            if (socket.readyState === SOCKET_OPEN) this.send(socket, ['CLOSE', this.subId]);
        }
        this.watched.clear();
    }

    private send(socket: RelaySocket, frame: unknown[]): void {
        try {
            socket.send(JSON.stringify(frame));
        } catch {
            // The socket went between the check and the send: the next look finds its replacement.
        }
    }

    private frame(data: unknown): void {
        // Cheap first: every frame of our own signaling comes through here too.
        if (typeof data !== 'string' || !data.startsWith('["EVENT"') || !data.includes(this.subId)) return;
        try {
            const parsed: unknown = JSON.parse(data);
            if (!Array.isArray(parsed) || parsed[1] !== this.subId) return;
            const content = (parsed[2] as { content?: unknown } | null)?.content;
            const payload: unknown = typeof content === 'string' ? JSON.parse(content) : null;
            if (typeof (payload as { peerId?: unknown } | null)?.peerId === 'string') this.heard();
        } catch {
            // Not an announcement.
        }
    }
}
