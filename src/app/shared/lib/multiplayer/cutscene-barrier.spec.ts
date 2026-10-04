import { describe, expect, it } from 'vitest';
import {
    SharedCutsceneBarrier,
    leaveLegacyCutscene,
    localCutsceneForLegacyPeer,
    parseSharedCutsceneRequest,
    parseSharedCutsceneSignal,
    parseSharedCutsceneState,
} from './cutscene-barrier';
import type {
    SharedCutsceneRequest,
    SharedCutsceneSignal,
    SharedCutsceneState,
    SharedCutsceneTransport,
} from './cutscene-barrier';

const OPEN = {
    instanceId: 'seed-7:floor-6:intro',
    scriptId: 'boss:intro:tiny-woods:story-caterpie',
    floor: 6,
    hostId: 'a-host',
    participants: ['a-host', 'b-guest'],
};

function network(ids: string[]) {
    const peers = new Map<string, SharedCutsceneBarrier>();
    const log: string[] = [];
    const dropSignalsTo = new Set<string>();
    for (const peerId of ids) {
        const transport: SharedCutsceneTransport = {
            sendState: (state, target) => {
                log.push(`state:${peerId}:${state.step}:${state.phase}:${state.ready.join(',')}`);
                for (const [id, peer] of peers) {
                    if (id !== peerId && (!target || target === id)) {
                        peer.receiveState(structuredClone(state), peerId);
                    }
                }
            },
            sendRequest: request => {
                log.push(`request:${peerId}`);
                for (const [id, peer] of peers) {
                    if (id !== peerId) peer.receiveRequest(structuredClone(request), peerId);
                }
            },
            sendSignal: (signal, hostId) => {
                log.push(`signal:${peerId}:${signal.step}:${signal.final ? 'final' : signal.leave ? 'leave' : 'ready'}`);
                if (!dropSignalsTo.has(hostId)) peers.get(hostId)?.receiveSignal(structuredClone(signal), peerId);
            },
        };
        peers.set(peerId, new SharedCutsceneBarrier(peerId, transport));
    }
    return { peers, log, dropSignalsTo };
}

describe('shared cutscene dismissal barrier', () => {
    it('advances in host order only after every peer dismisses, then restores together', async () => {
        const { peers, log } = network(['a-host', 'b-guest']);
        peers.get('b-guest')!.open(OPEN);
        peers.get('a-host')!.open(OPEN);

        await expect(peers.get('a-host')!.waitForStep(0)).resolves.toBe(true);
        await expect(peers.get('b-guest')!.waitForStep(0)).resolves.toBe(true);

        const hostDismissed = peers.get('a-host')!.dismiss(0);
        await Promise.resolve();
        expect(peers.get('a-host')!.snapshot()?.step).toBe(0);
        expect(peers.get('b-guest')!.snapshot()?.ready).toEqual(['a-host']);

        const guestDismissed = peers.get('b-guest')!.dismiss(0);
        await Promise.all([hostDismissed, guestDismissed]);
        expect(peers.get('a-host')!.snapshot()?.step).toBe(1);
        expect(peers.get('b-guest')!.snapshot()?.step).toBe(1);

        const guestFinished = peers.get('b-guest')!.finish(1);
        await Promise.resolve();
        expect(peers.get('a-host')!.snapshot()?.phase).toBe('finishing');
        const hostFinished = peers.get('a-host')!.finish(1);
        await Promise.all([hostFinished, guestFinished]);
        expect(peers.get('a-host')!.snapshot()?.phase).toBe('complete');
        expect(peers.get('b-guest')!.snapshot()?.phase).toBe('complete');
        expect(log.filter(row => row.includes(':complete:'))).toHaveLength(1);
    });

    it('adds a late joiner to the current step and skips only completed dialogue', async () => {
        const { peers } = network(['a-host', 'b-guest', 'c-late']);
        peers.get('a-host')!.open(OPEN);
        peers.get('b-guest')!.open(OPEN);
        await Promise.all([
            peers.get('a-host')!.dismiss(0),
            peers.get('b-guest')!.dismiss(0),
        ]);
        expect(peers.get('a-host')!.snapshot()?.step).toBe(1);

        peers.get('c-late')!.open({ ...OPEN, participants: OPEN.participants });
        await expect(peers.get('c-late')!.waitForStep(0)).resolves.toBe(false);
        await expect(peers.get('c-late')!.waitForStep(1)).resolves.toBe(true);
        expect(peers.get('a-host')!.snapshot()?.participants).toEqual([
            'a-host',
            'b-guest',
            'c-late',
        ]);

        const firstTwo = Promise.all([
            peers.get('a-host')!.dismiss(1),
            peers.get('b-guest')!.dismiss(1),
        ]);
        await Promise.resolve();
        expect(peers.get('a-host')!.snapshot()?.step).toBe(1);
        await Promise.all([firstTwo, peers.get('c-late')!.dismiss(1)]);
        expect(peers.get('a-host')!.snapshot()?.step).toBe(2);
    });

    it('migrates authority from a disconnected host without losing ready peers', async () => {
        const { peers } = network(['a-host', 'b-next', 'c-guest']);
        const open = { ...OPEN, participants: ['a-host', 'b-next', 'c-guest'] };
        for (const peer of peers.values()) peer.open(open);

        const cDismissed = peers.get('c-guest')!.dismiss(0);
        await Promise.resolve();
        expect(peers.get('b-next')!.snapshot()?.ready).toEqual(['c-guest']);

        for (const peer of peers.values()) peer.peerLeft('a-host');
        expect(peers.get('b-next')!.snapshot()?.hostId).toBe('b-next');
        expect(peers.get('c-guest')!.snapshot()?.hostId).toBe('b-next');

        await Promise.all([cDismissed, peers.get('b-next')!.dismiss(0)]);
        expect(peers.get('b-next')!.snapshot()?.step).toBe(1);
        expect(peers.get('c-guest')!.snapshot()?.step).toBe(1);
    });

    it('replays a dismissal that was still in flight when its host disconnected', async () => {
        const { peers, dropSignalsTo } = network(['a-host', 'b-next', 'c-guest']);
        const open = { ...OPEN, participants: ['a-host', 'b-next', 'c-guest'] };
        for (const peer of peers.values()) peer.open(open);
        dropSignalsTo.add('a-host');
        const guestDismissed = peers.get('c-guest')!.dismiss(0);
        for (const peer of peers.values()) peer.peerLeft('a-host');
        expect(peers.get('b-next')!.snapshot()?.ready).toContain('c-guest');
        await Promise.all([guestDismissed, peers.get('b-next')!.dismiss(0)]);
        expect(peers.get('c-guest')!.snapshot()?.step).toBe(1);
    });

    it('announces a successor when the host withdraws without disconnecting', async () => {
        const { peers } = network(['a-host', 'b-guest']);
        peers.get('a-host')!.open(OPEN);
        peers.get('b-guest')!.open(OPEN);
        peers.get('a-host')!.leave();
        expect(peers.get('b-guest')!.snapshot()?.hostId).toBe('b-guest');
        await peers.get('b-guest')!.dismiss(0);
        await peers.get('b-guest')!.finish(1);
        expect(peers.get('b-guest')!.snapshot()?.phase).toBe('complete');
    });

    it('does not reopen a completed barrier on an older same-step state', async () => {
        const { peers } = network(['a-host', 'b-guest']);
        const host = peers.get('a-host')!;
        const guest = peers.get('b-guest')!;
        host.open(OPEN);
        guest.open(OPEN);
        const old = host.snapshot()!;
        await Promise.all([host.finish(0), guest.finish(0)]);
        guest.receiveState(old, 'a-host');
        expect(guest.snapshot()?.phase).toBe('complete');
    });

    it('removes a locally cancelled peer so controls recover for everyone left', async () => {
        const { peers } = network(['a-host', 'b-guest']);
        peers.get('a-host')!.open(OPEN);
        peers.get('b-guest')!.open(OPEN);
        const hostDismissed = peers.get('a-host')!.dismiss(0);
        peers.get('b-guest')!.leave();
        await hostDismissed;
        expect(peers.get('a-host')!.snapshot()).toMatchObject({
            step: 1,
            participants: ['a-host'],
        });
        await peers.get('a-host')!.finish(1);
        expect(peers.get('a-host')!.snapshot()?.phase).toBe('complete');
    });
});

describe('shared cutscene wire parsing', () => {
    const state: SharedCutsceneState = {
        ...OPEN,
        participants: [...OPEN.participants],
        ready: ['a-host'],
        step: 2,
        phase: 'active',
    };
    const request: SharedCutsceneRequest = {
        instanceId: OPEN.instanceId,
        scriptId: OPEN.scriptId,
        floor: OPEN.floor,
    };
    const signal: SharedCutsceneSignal = { ...request, step: 2, final: true };

    it('accepts exact state/request/signal shapes', () => {
        expect(parseSharedCutsceneState(state)).toEqual(state);
        expect(parseSharedCutsceneRequest(request)).toEqual(request);
        expect(parseSharedCutsceneSignal(signal)).toEqual(signal);
    });

    it('rejects malformed rosters, steps and ambiguous signals', () => {
        expect(parseSharedCutsceneState({ ...state, ready: ['intruder'] })).toBeNull();
        expect(parseSharedCutsceneState({ ...state, participants: ['a-host', 'a-host'] })).toBeNull();
        expect(parseSharedCutsceneRequest({ ...request, floor: -1 })).toBeNull();
        expect(parseSharedCutsceneSignal({ ...signal, final: true, leave: true })).toBeNull();
    });
});


describe('retired cutscene channel compatibility', () => {
    it('lets an older guest watch every line locally when the floor host uses the new build', async () => {
        const { peers } = network(['b-guest']);
        const guest = peers.get('b-guest')!;
        guest.open(OPEN);
        const reply = localCutsceneForLegacyPeer(OPEN, 'b-guest');
        expect(reply).not.toBeNull();
        guest.receiveState(reply!, 'a-host');
        for (let step = 0; step < 3; step++) {
            await expect(guest.waitForStep(step)).resolves.toBe(true);
            await guest.dismiss(step);
        }
        await guest.finish(3);
        expect(guest.snapshot()?.phase).toBe('complete');
    });

    it('withdraws from an older host without waiting on or changing the new client', async () => {
        const { peers } = network(['a-host']);
        const host = peers.get('a-host')!;
        host.open(OPEN);
        const leave = leaveLegacyCutscene(host.snapshot(), 'a-host', 'b-guest');
        expect(leave).not.toBeNull();
        host.receiveSignal(leave!, 'b-guest');
        await expect(host.waitForStep(0)).resolves.toBe(true);
        await host.dismiss(0);
        await host.finish(1);
        expect(host.snapshot()?.phase).toBe('complete');
    });

    it('ignores malformed, unknown and spoofed legacy state', () => {
        expect(localCutsceneForLegacyPeer({ type: 'future' }, 'peer')).toBeNull();
        expect(leaveLegacyCutscene({ type: 'future' }, 'host', 'peer')).toBeNull();
        const { peers } = network(['a-host']);
        const host = peers.get('a-host')!;
        host.open(OPEN);
        expect(leaveLegacyCutscene(host.snapshot(), 'intruder', 'b-guest')).toBeNull();
    });
});
