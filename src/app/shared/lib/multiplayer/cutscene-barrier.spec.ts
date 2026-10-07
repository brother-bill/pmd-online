import { describe, expect, it } from 'vitest';
import {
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
} from './cutscene-barrier';

/**
 * This build runs no cutscene barrier. What it still owes an OLDER peer is
 * an answer on the retired channels, so these specs pin the wire contract
 * of those answers: each reply is a payload the old build's own parser
 * accepts, and it says exactly what releases that peer.
 */
const OPEN = {
    instanceId: 'seed-7:floor-6:intro',
    scriptId: 'boss:intro:tiny-woods:story-caterpie',
    floor: 6,
    hostId: 'a-host',
    participants: ['a-host', 'b-guest'],
};
/** An older host's barrier, two lines in, waiting on b-guest. */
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

describe('shared cutscene wire parsing', () => {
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
    it('hands an older guest its own one-player script, from the first line', () => {
        const reply = localCutsceneForLegacyPeer(request, 'b-guest');
        expect(reply).toEqual({
            ...request,
            hostId: 'b-guest',
            participants: ['b-guest'],
            ready: [],
            step: 0,
            phase: 'active',
        });
        // The older guest parses the reply on receive, exactly as it did the host's.
        expect(parseSharedCutsceneState(reply)).toEqual(reply);
    });

    it('withdraws from an older host at the step it is waiting on', () => {
        for (const phase of ['active', 'finishing'] as const) {
            const leave = leaveLegacyCutscene({ ...state, phase }, 'a-host', 'b-guest');
            const expected: SharedCutsceneSignal = { ...request, step: 2, leave: true };
            expect(leave).toEqual(expected);
            expect(parseSharedCutsceneSignal(leave)).toEqual(expected);
        }
    });

    it('stays silent once the older host has nothing left to wait for', () => {
        for (const phase of ['complete', 'cancelled'] as const) {
            expect(leaveLegacyCutscene({ ...state, phase }, 'a-host', 'b-guest')).toBeNull();
        }
        expect(leaveLegacyCutscene(
            { ...state, participants: ['a-host'], ready: [] }, 'a-host', 'b-guest',
        )).toBeNull();
    });

    it('ignores malformed, unknown and spoofed legacy state', () => {
        expect(localCutsceneForLegacyPeer({ type: 'future' }, 'peer')).toBeNull();
        expect(leaveLegacyCutscene({ type: 'future' }, 'host', 'peer')).toBeNull();
        expect(leaveLegacyCutscene(state, 'intruder', 'b-guest')).toBeNull();
    });
});
