import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { getPMDMove } from './pmd-move-adapter';
import { TYPE_BEAM_FALLBACK, fallbackBeamKeyForType } from '../../config/type-particle-fallback';

/**
 * Beams in play (design doc 30 §3.3, ticket A5) — the override resolution.
 *
 * `beam/manifest.json` shipped 15 beams and nothing in the game reached for
 * them outside the debug gallery. These specs hold the two halves of that
 * wiring: which moves name which beam, and the rule that a beam never
 * REPLACES a move's particle sheet — Signal Beam has both, and the sheet is
 * the impact while the beam is the shot that carried it.
 */

/**
 * Every key in `beam/manifest.json`, frozen here on 2026-09-14 (15 beams,
 * `count: 15`). A typo in an override is otherwise invisible until someone
 * casts the move on a live CDN — `BeamRenderer` degrades an unknown key to
 * an inert instance on purpose, so nothing throws and nothing draws.
 * Re-check with `curl https://assets.tahatime.com/beam/manifest.json`.
 */
const MANIFEST_BEAMS = new Set([
    'Beam',
    'Beam_2',
    'Beam_Pink',
    'Column_Black',
    'Column_Blue',
    'Column_Brown',
    'Column_Green',
    'Column_Pink',
    'Column_Purple',
    'Column_Red',
    'Column_Tan',
    'Column_White',
    'Column_Yellow',
    'Lightning',
    'Lightning_RSE',
]);

describe('A5 — beam move overrides', () => {
    it('every authored beam key exists in the shipped manifest', () => {
        const unknown = Object.entries(PMD_MOVE_OVERRIDES).flatMap(([id, override]) =>
            [override.beamKey, override.beamFallbackKey]
                .filter((key): key is string => !!key)
                .filter(key => !MANIFEST_BEAMS.has(key))
                .map(key => `${id} → ${key}`),
        );
        expect(unknown).toEqual([]);
    });

    it('the type beam fallback names manifest beams too', () => {
        const unknown = Object.values(TYPE_BEAM_FALLBACK).filter(key => !MANIFEST_BEAMS.has(key));
        expect(unknown).toEqual([]);
    });

    it.each([
        ['Hyper Beam', 'Beam_2'], // boss-tier finisher → the 64px sheet
        ['Solar Beam', 'Beam'],
        ['Ice Beam', 'Beam'],
        ['Aurora Beam', 'Beam'],
        ['Signal Beam', 'Beam'],
        ['Psybeam', 'Beam_Pink'], // Pink is the psychic/fairy variant
        ['Flash Cannon', 'Beam'],
        ['Dragon Pulse', 'Beam'],
        ['Water Pulse', 'Beam'],
        ['Dark Pulse', 'Beam'],
        ['Origin Pulse', 'Beam_2'],
        ['Charge Beam', 'Beam'],
    ])('%s casts %s on the `beam` animation type', (moveName, beamKey) => {
        const move = getPMDMove(moveName);
        expect(move.beamKey).toBe(beamKey);
        expect(move.animationType).toBe('beam');
    });

    it('ADDS the beam under a dedicated sheet rather than replacing it', () => {
        // Every one of these has a real particle sheet in the 665-sheet dump
        // (`Signal_Beam.None`, `Flash_Cannon.None`, `Dragon_Pulse_Ball.None`),
        // and the beam must not have cost them it.
        expect(getPMDMove('Signal Beam').particleKey).toBe('Signal_Beam');
        expect(getPMDMove('Flash Cannon').particleKey).toBe('Flash_Cannon');
        expect(getPMDMove('Dragon Pulse').particleKey).toBe('Dragon_Pulse_Ball');
        expect(getPMDMove('Dark Pulse').particleKey).toBe('Dark_Pulse_Ranger');
    });

    it('beams are lines by default — only Thunder strikes from above', () => {
        expect(getPMDMove('Hyper Beam').beamShape).toBeUndefined();
        expect(getPMDMove('Ice Beam').beamShape).toBeUndefined();
        // `Lightning`'s Body is a 128-tall VERTICAL bolt; laying it along the
        // hit line would draw lightning flat on the floor (doc 30 §3.3).
        const thunder = getPMDMove('Thunder');
        expect(thunder.beamKey).toBe('Lightning');
        expect(thunder.beamShape).toBe('column');
    });
});

describe('A5 — the Electric fallback (extends G7s type table)', () => {
    it.each(['Thunderbolt', 'Thunder Shock', 'Discharge', 'Volt Tackle', 'Zap Cannon'])(
        '%s falls back to the Lightning beam, not a burst',
        moveName => {
            expect(getPMDMove(moveName).beamFallbackKey).toBe('Lightning');
        },
    );

    it('covers Electric moves nobody authored, straight off the type', () => {
        // No override row for these at all — the type table is the floor.
        expect(PMD_MOVE_OVERRIDES['wildcharge']).toBeUndefined();
        expect(getPMDMove('Wild Charge').beamFallbackKey).toBe('Lightning');
        // An authored row that names no beam fallback still inherits it.
        expect(PMD_MOVE_OVERRIDES['thunderpunch']?.beamFallbackKey).toBeUndefined();
        expect(getPMDMove('Thunder Punch').beamFallbackKey).toBe('Lightning');
    });

    it('an Electric move given a sheet keeps its bolt as `beamKey`', () => {
        // `beamFallbackKey` only fires when the move's own key misses, so a
        // sheet authored without this would have switched Zap Cannon's
        // Lightning shot off (doc 30 §1.7, the 2026-10-04 fallback pass).
        const zap = getPMDMove('Zap Cannon');
        expect(zap.particleKey).toBe('Shock_Wave');
        expect(zap.beamKey).toBe('Lightning');
        expect(zap.beamShape).toBeUndefined();
    });

    it('leaves the type BURST in place — a named Spark still resolves it', () => {
        // The beam stands in for the burst only when the move's OWN key
        // misses, so Thunderbolt (authored to `Spark`) keeps its puff.
        const bolt = getPMDMove('Thunderbolt');
        expect(bolt.particleKey).toBe('Spark');
        expect(bolt.particleFallbackKey).toBe('Spark.None');
    });

    it('is Electric-only — every other type still bursts', () => {
        expect(fallbackBeamKeyForType('Electric')).toBe('Lightning');
        for (const type of ['Fire', 'Water', 'Psychic', 'Steel', 'Normal', '???', undefined]) {
            expect(fallbackBeamKeyForType(type)).toBeUndefined();
        }
        expect(getPMDMove('Ember').beamFallbackKey).toBeUndefined();
    });

    it('paralysis-flavoured moves carry the GBA bolt on the victim', () => {
        for (const moveName of ['Thunder Wave', 'Spark', 'Charge', 'Nuzzle', 'Thunder Punch']) {
            const move = getPMDMove(moveName);
            expect(move.beamKey).toBe('Lightning_RSE');
            // `Lightning_RSE` has no Head and no Tail — just a 32² Body — so
            // it reads as a zap ON the target, never as a cast along a line.
            expect(move.beamShape).toBe('column');
        }
    });
});
