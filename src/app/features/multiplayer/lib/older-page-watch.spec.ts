import { describe, expect, it, vi } from 'vitest';
import { OlderPageWatch, olderRoomTopic, olderTopicKind } from './older-page-watch';

/**
 * Hearing a page of Trystero 0.26 in our party. The topic and its kind are
 * pinned to what 0.26.0 itself produced for this room (its `crypto.mjs`
 * `sha1` and `utils.mjs` `strToNum`, run on 2026-12-23): with a wrong one the
 * watch is silent and nothing else would say so.
 */

const TOPIC_026 = '6b4o2u01t4318344a4s2g4754233x6h6x581s2t';
const KIND_026 = 22_730;
const NOW = Date.parse('2026-12-23T12:00:00.000Z');

class FakeSocket extends EventTarget {
    readyState = 1;
    sent: unknown[][] = [];
    send = (data: string) => void this.sent.push(JSON.parse(data) as unknown[]);
    get subId(): string {
        return this.sent[0][1] as string;
    }
    receive(frame: unknown): void {
        this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) }));
    }
}

const announcement = (peerId: string) => ({ kind: KIND_026, content: JSON.stringify({ peerId }), tags: [['x', TOPIC_026]] });

describe('the topic Trystero 0.26 announces a party on', () => {
    it('is the one 0.26 computed', async () => {
        const topic = await olderRoomTopic('pmd-online', 'party-QK7PW3');
        expect(topic).toBe(TOPIC_026);
        expect(olderTopicKind(topic)).toBe(KIND_026);
    });
});

describe('OlderPageWatch', () => {
    function watching() {
        const heard = vi.fn();
        return { heard, watch: new OlderPageWatch(TOPIC_026, heard, () => NOW) };
    }

    it('subscribes to the old topic once per open socket, dated on the signaling clock', () => {
        const { watch } = watching();
        const open = new FakeSocket();
        const connecting = Object.assign(new FakeSocket(), { readyState: 0 });
        watch.watch([open, connecting]);
        watch.watch([open, connecting]);
        expect(open.sent).toEqual([['REQ', expect.any(String), { kinds: [KIND_026], since: NOW / 1000 - 60, '#x': [TOPIC_026] }]]);
        expect(connecting.sent).toEqual([]);
        connecting.readyState = 1;
        watch.watch([open, connecting]);
        expect(connecting.sent).toHaveLength(1);
    });

    it('hears an announcement on its own subscription, and nothing else', () => {
        const { watch, heard } = watching();
        const socket = new FakeSocket();
        watch.watch([socket]);
        socket.receive(['EOSE', socket.subId]);
        socket.receive(['EVENT', 'trystero-sub', announcement('abc')]);
        socket.receive(['EVENT', socket.subId, { content: 'not json' }]);
        socket.receive(['EVENT', socket.subId, { content: '{}' }]);
        expect(heard).not.toHaveBeenCalled();
        socket.receive(['EVENT', socket.subId, announcement('abc')]);
        expect(heard).toHaveBeenCalledTimes(1);
    });

    it('moves to the socket a reconnect opened, and never publishes', () => {
        const { watch, heard } = watching();
        const first = new FakeSocket();
        const second = new FakeSocket();
        watch.watch([first]);
        const subId = first.subId;
        first.readyState = 3;
        watch.watch([second]);
        first.receive(['EVENT', subId, announcement('abc')]);
        expect(heard).not.toHaveBeenCalled();
        second.receive(['EVENT', subId, announcement('abc')]);
        expect(heard).toHaveBeenCalledTimes(1);
        watch.stop();
        second.receive(['EVENT', subId, announcement('abc')]);
        expect(heard).toHaveBeenCalledTimes(1);
        expect(second.sent.at(-1)).toEqual(['CLOSE', subId]);
        expect([...first.sent, ...second.sent].map(frame => frame[0])).not.toContain('EVENT');
    });
});
