import { emptyGateSnapshot, evaluateGate } from './gate';
import type { Gate, GateSnapshot } from './gate';

function snapshot(patch: Partial<GateSnapshot> = {}): GateSnapshot {
    return { ...emptyGateSnapshot(), ...patch };
}

describe('evaluateGate', () => {
    it('beat: true only when the beat is in the snapshot', () => {
        const gate: Gate = { kind: 'beat', beat: 'act1.guild-induction' };
        expect(evaluateGate(gate, snapshot())).toBe(false);
        expect(
            evaluateGate(gate, snapshot({ beats: new Set(['act1.guild-induction']) })),
        ).toBe(true);
    });

    it('cleared: defaults to once, honours times', () => {
        const once: Gate = { kind: 'cleared', dungeonId: 'tiny-woods' };
        const twice: Gate = { kind: 'cleared', dungeonId: 'tiny-woods', times: 2 };
        expect(evaluateGate(once, snapshot())).toBe(false);
        const cleared = snapshot({ clearedCounts: { 'tiny-woods': 1 } });
        expect(evaluateGate(once, cleared)).toBe(true);
        expect(evaluateGate(twice, cleared)).toBe(false);
        expect(
            evaluateGate(twice, snapshot({ clearedCounts: { 'tiny-woods': 2 } })),
        ).toBe(true);
    });

    it('region / key: set membership', () => {
        expect(
            evaluateGate(
                { kind: 'region', regionId: 'the-northern-reach' },
                snapshot({ regions: new Set(['the-northern-reach']) }),
            ),
        ).toBe(true);
        expect(evaluateGate({ kind: 'key', keyId: 'boulder-key' }, snapshot())).toBe(false);
        expect(
            evaluateGate(
                { kind: 'key', keyId: 'boulder-key' },
                snapshot({ keys: new Set(['boulder-key']) }),
            ),
        ).toBe(true);
    });

    it('token: at-least count', () => {
        const gate: Gate = { kind: 'token', tokenId: 'acorn', count: 3 };
        expect(evaluateGate(gate, snapshot({ tokens: { acorn: 2 } }))).toBe(false);
        expect(evaluateGate(gate, snapshot({ tokens: { acorn: 3 } }))).toBe(true);
    });

    it('rank: at-least tier', () => {
        const gate: Gate = { kind: 'rank', tier: 3 };
        expect(evaluateGate(gate, snapshot({ rankTier: 2 }))).toBe(false);
        expect(evaluateGate(gate, snapshot({ rankTier: 3 }))).toBe(true);
        expect(evaluateGate(gate, snapshot({ rankTier: 9 }))).toBe(true);
    });

    it('choice: exact option match', () => {
        const gate: Gate = { kind: 'choice', choiceId: 'rascal-report', is: 'let-run' };
        expect(evaluateGate(gate, snapshot())).toBe(false);
        expect(
            evaluateGate(gate, snapshot({ choices: { 'rascal-report': 'report' } })),
        ).toBe(false);
        expect(
            evaluateGate(gate, snapshot({ choices: { 'rascal-report': 'let-run' } })),
        ).toBe(true);
    });

    it('all / any compose and nest', () => {
        const gate: Gate = {
            kind: 'all',
            of: [
                { kind: 'beat', beat: 'square.charter' },
                {
                    kind: 'any',
                    of: [
                        { kind: 'rank', tier: 5 },
                        { kind: 'cleared', dungeonId: 'mt-blaze' },
                    ],
                },
            ],
        };
        const base = snapshot({ beats: new Set(['square.charter']) });
        expect(evaluateGate(gate, base)).toBe(false);
        expect(
            evaluateGate(gate, { ...base, clearedCounts: { 'mt-blaze': 1 } }),
        ).toBe(true);
        expect(evaluateGate(gate, { ...base, rankTier: 5 })).toBe(true);
        // The beat leg still binds
        expect(evaluateGate(gate, snapshot({ rankTier: 5 }))).toBe(false);
    });

    it('empty all is true, empty any is false (vacuous truth)', () => {
        expect(evaluateGate({ kind: 'all', of: [] }, snapshot())).toBe(true);
        expect(evaluateGate({ kind: 'any', of: [] }, snapshot())).toBe(false);
    });

    it('unknown kinds evaluate false and warn once per kind', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const alien = { kind: 'server', url: 'nope' } as unknown as Gate;
        expect(evaluateGate(alien, snapshot())).toBe(false);
        expect(evaluateGate(alien, snapshot())).toBe(false);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });
});
