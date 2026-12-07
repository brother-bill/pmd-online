import { describe, expect, it } from 'vitest';

import { MeshGapTracker, findMeshGaps, relayCount, relayMask, type MeshGap, type MeshReport } from './party-mesh';
import { parseMeshLinks } from './parse';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The party mesh (3-player report 2026-12-04): A is linked to B and C, B
 * and C never paired. A sees everyone; before this B saw two and nothing
 * said a third member existed. These pin the pure half: the gap B finds in
 * A's report, the retry ladder over it, and the wire gate.
 */

const member = (id: string, name = `Team ${id}`, species = 'Eevee', r = 0) => ({ id, name, species, r });

function report(at: number, ids: string[], relays = 0): MeshReport {
    return { at, members: ids.map(id => member(id)), relays };
}

describe('findMeshGaps — what B learns from A', () => {
    it('three members, one pair missing: B finds C through A, and A finds nothing', () => {
        // A is linked to B and C and tells both.
        const fromA = new Map([['A', report(0, ['B', 'C'])]]);
        expect(findMeshGaps('B', new Set(['A']), fromA, 1_000, 30_000)).toEqual([
            { peerId: 'C', name: 'Team C', species: 'Eevee', via: ['A'], relays: 0 },
        ]);
        // C finds B the same way: the pair is seen from both of its ends.
        expect(findMeshGaps('C', new Set(['A']), fromA, 1_000, 30_000).map(gap => gap.peerId)).toEqual(['B']);
        // A, linked to both, hears B and C report only A: no gap on A's screen.
        const toA = new Map([['B', report(0, ['A'])], ['C', report(0, ['A'])]]);
        expect(findMeshGaps('A', new Set(['B', 'C']), toA, 1_000, 30_000)).toEqual([]);
    });

    it('names every bridge once, and ORs the member’s relays across them', () => {
        const reports = new Map<string, MeshReport>([
            ['A', { at: 0, members: [member('D', 'Team D', 'Mudkip', 0b001)], relays: 0 }],
            ['C', { at: 0, members: [member('D', 'Team D', 'Mudkip', 0b100), member('D')], relays: 0 }],
        ]);
        expect(findMeshGaps('B', new Set(['A', 'C']), reports, 0, 30_000)).toEqual([
            { peerId: 'D', name: 'Team D', species: 'Mudkip', via: ['A', 'C'], relays: 0b101 },
        ]);
    });

    it('ignores a quiet sender’s report and one from a sender no longer linked', () => {
        const reports = new Map([['A', report(0, ['C'])], ['E', report(29_000, ['F'])]]);
        // A's report is a TTL old; E is not linked to us any more.
        expect(findMeshGaps('B', new Set(['A']), reports, BALANCE.partyMeshReportTtlMs, BALANCE.partyMeshReportTtlMs)).toEqual([]);
    });

    it('never lists ourselves, the sender, or a member we are linked to', () => {
        const reports = new Map([['A', report(0, ['A', 'B', 'C'])]]);
        expect(findMeshGaps('B', new Set(['A', 'C']), reports, 0, 30_000)).toEqual([]);
    });
});

describe('MeshGapTracker — the retry ladder', () => {
    const gap = (peerId: string): MeshGap => ({ peerId, name: peerId, species: 'Eevee', via: ['A'], relays: 0 });
    const opts = { retryAfterMs: 30_000, retryLimit: 3 };

    it('with no connection to act on, waits on Trystero’s own pairing, then gives up and keeps the gap', () => {
        const tracker = new MeshGapTracker(opts);
        const unlisted = () => false;
        const leads = () => true;
        expect(tracker.update(0, [gap('C')], unlisted, leads)).toEqual([{ kind: 'open', peerId: 'C' }]);
        expect(tracker.update(29_999, [gap('C')], unlisted, leads)).toEqual([]);
        expect(tracker.update(30_000, [gap('C')], unlisted, leads)).toEqual([{ kind: 'wait', peerId: 'C', attempt: 1 }]);
        expect(tracker.update(60_000, [gap('C')], unlisted, leads)).toEqual([{ kind: 'wait', peerId: 'C', attempt: 2 }]);
        expect(tracker.update(90_000, [gap('C')], unlisted, leads)).toEqual([{ kind: 'wait', peerId: 'C', attempt: 3 }]);
        expect(tracker.update(120_000, [gap('C')], unlisted, leads)).toEqual([{ kind: 'gave-up', peerId: 'C', openMs: 120_000 }]);
        expect(tracker.gaveUp('C')).toBe(true);
        // Given up is said once; the gap itself is still tracked (and shown).
        expect(tracker.update(500_000, [gap('C')], unlisted, leads)).toEqual([]);
        expect(tracker.update(500_001, [], unlisted, leads)).toEqual([
            { kind: 'healed', peerId: 'C', openMs: 500_001, attempts: 3 },
        ]);
    });

    it('on a half-open link, the side that leads restarts ICE once, then closes the link', () => {
        const tracker = new MeshGapTracker(opts);
        const listed = () => true;
        tracker.update(0, [gap('C')], listed, () => true);
        expect(tracker.update(30_000, [gap('C')], listed, () => true)).toEqual([{ kind: 'restart-ice', peerId: 'C', attempt: 1 }]);
        expect(tracker.update(60_000, [gap('C')], listed, () => true)).toEqual([{ kind: 'reset-link', peerId: 'C', attempt: 2 }]);
    });

    it('the side that does not lead never restarts (no crossed offers): it closes', () => {
        const tracker = new MeshGapTracker(opts);
        tracker.update(0, [gap('C')], () => true, () => false);
        expect(tracker.update(30_000, [gap('C')], () => true, () => false)).toEqual([{ kind: 'reset-link', peerId: 'C', attempt: 1 }]);
    });

    it('reports a healed gap with how long it was open and how many steps it took', () => {
        const tracker = new MeshGapTracker(opts);
        tracker.update(0, [gap('C')], () => false, () => true);
        tracker.update(30_000, [gap('C')], () => false, () => true);
        expect(tracker.update(41_000, [], () => false, () => true)).toEqual([
            { kind: 'healed', peerId: 'C', openMs: 41_000, attempts: 1 },
        ]);
        expect(tracker.attempts('C')).toBe(0);
    });
});

describe('relay masks', () => {
    it('sets a bit per open listed relay and counts them', () => {
        const relays = ['wss://a', 'wss://b', 'wss://c'];
        const mask = relayMask({ 'wss://a': { readyState: 1 }, 'wss://b': { readyState: 3 }, 'wss://c': { readyState: 1 }, 'wss://x': { readyState: 1 } }, relays);
        expect(mask).toBe(0b101);
        expect(relayCount(mask)).toBe(2);
        expect(relayCount(0)).toBe(0);
    });
});

describe('parseMeshLinks — the wire gate', () => {
    it('keeps a well-formed report, filters the names and drops a duplicate', () => {
        expect(parseMeshLinks({
            v: 1, r: 3,
            m: [{ id: 'A', name: 'Team A', species: 'Pikachu', r: 1 }, { id: 'A', name: 'again', species: 'Eevee', r: 0 }],
        })).toEqual({ members: [{ id: 'A', name: 'Team A', species: 'Pikachu', r: 1 }], relays: 3 });
    });

    it.each([
        ['no version', { r: 0, m: [] }],
        ['a newer version', { v: 2, r: 0, m: [] }],
        ['no relay mask', { v: 1, m: [] }],
        ['a list that is not one', { v: 1, r: 0, m: {} }],
        ['a bad row', { v: 1, r: 0, m: [{ id: '', name: 'x', species: 'Eevee', r: 0 }] }],
        ['a row without relays', { v: 1, r: 0, m: [{ id: 'A', name: 'x', species: 'Eevee' }] }],
        ['more members than a party holds', { v: 1, r: 0, m: Array.from({ length: BALANCE.partyMaxPlayers + 1 }, (_, i) => member(`p${i}`)) }],
    ])('refuses %s', (_why, raw) => {
        expect(parseMeshLinks(raw)).toBeNull();
    });
});
