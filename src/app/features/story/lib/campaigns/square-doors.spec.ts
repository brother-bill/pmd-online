/**
 * The Square Remembers' "opens" beats against their places' doors (R76).
 *
 * A town feature's door is its `town-features.ts` row (`isFeatureRemembered`:
 * the beat, the anchor or the slow path), and the station or district that
 * plays the feature's unlock scene asks that door first. A campaign beat
 * that is due while its door is shut is a beat the director nudges the
 * player toward and the place refuses: the story browser's S-4 stood a
 * player on the Landing in front of a sleeping Whiscash ("zzz. Mrr. The pond
 * is closed") because `square.pond` waited for Frosty Forest and the door
 * for the first graypatch.
 *
 * So for each beat below, the campaign's gate and the beat's own `requires`
 * together must IMPLY the door's fresh roads. Checked two ways: structurally
 * (a sound, conservative implication over the gate trees, so a row edited in
 * either file fails here) and on saves that sit on either side of the door.
 *
 * Not listed, on purpose: `square.plot` (its scene is the grant that opens
 * the plot, so the beat IS the door) and `square.post-intro` (the Trade Post
 * counter is never gated at the station, `LandingScene.stationForgotten`).
 */
import { SQUARE_CAMPAIGN } from './square.campaign';
import { TOWN_FEATURES, isFeatureRemembered } from '../../../../shared/config/town/town-features';
import type { TownFeatureId } from '../../../../shared/config/town/town-features';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import type { Gate, GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { dueBeats } from '../campaign';

/** Beat → the feature whose door its scene stands behind. */
const OPENS: readonly { beat: string; feature: TownFeatureId }[] = [
    { beat: 'square.pond', feature: 'pond' },
    { beat: 'square.yard', feature: 'yard' },
    { beat: 'square.chat-intro', feature: 'chat' },
];

/**
 * Does `a` passing guarantee `b` passes? Sound and conservative: true only
 * when the trees prove it (equal leaves, a conjunct of `a` that implies `b`,
 * `a` implying a disjunct of `b` or every conjunct of `b`). False means
 * "not proved", which is a failure here.
 */
function gateImplies(a: Gate, b: Gate): boolean {
    if (JSON.stringify(a) === JSON.stringify(b)) return true;
    if (b.kind === 'all' && b.of.every(part => gateImplies(a, part))) return true;
    if (b.kind === 'any' && b.of.some(part => gateImplies(a, part))) return true;
    if (a.kind === 'all' && a.of.some(part => gateImplies(part, b))) return true;
    if (a.kind === 'any' && a.of.length > 0 && a.of.every(part => gateImplies(part, b))) return true;
    return false;
}

function snapshot(over: Partial<GateSnapshot>): GateSnapshot {
    return { ...emptyGateSnapshot(), ...over };
}

describe('the square campaign and the town doors', () => {
    for (const { beat, feature } of OPENS) {
        it(`${beat} is never due while the ${feature} door is shut`, () => {
            const def = SQUARE_CAMPAIGN.beats.find(b => b.id === beat);
            const row = TOWN_FEATURES.find(f => f.id === feature);
            expect(def, beat).toBeDefined();
            expect(row, feature).toBeDefined();
            const due: Gate = { kind: 'all', of: [SQUARE_CAMPAIGN.gate!, ...(def!.requires ? [def!.requires] : [])] };
            const door: Gate = { kind: 'any', of: [row!.unlock, row!.slowPath] };
            expect(gateImplies(due, door)).toBe(true);
        });
    }

    it('the implication check is not vacuous: the pond row it replaced does not imply the door', () => {
        const pond = TOWN_FEATURES.find(f => f.id === 'pond')!;
        const old: Gate = {
            kind: 'all',
            of: [
                { kind: 'beat', beat: 'act1.guild-induction' },
                { kind: 'beat', beat: 'square.charter' },
                { kind: 'cleared', dungeonId: 'frosty-forest' },
            ],
        };
        expect(gateImplies(old, { kind: 'any', of: [pond.unlock, pond.slowPath] })).toBe(false);
    });

    it('S-4 waits for the graypatch: Frosty Forest alone leaves the pond shut and the beat not due', () => {
        const pond = TOWN_FEATURES.find(f => f.id === 'pond')!;
        const dueIds = (s: GateSnapshot) => dueBeats(SQUARE_CAMPAIGN, s).map(b => b.id);
        const before = snapshot({
            beats: new Set(['act1.guild-induction', 'square.charter']),
            clearedCounts: { 'tiny-woods': 1, 'frosty-forest': 1 },
        });
        expect(isFeatureRemembered(pond, before)).toBe(false);
        expect(dueIds(before)).not.toContain('square.pond');

        const after = snapshot({ ...before, beats: new Set([...before.beats, 'act1.first-graypatch']) });
        expect(isFeatureRemembered(pond, after)).toBe(true);
        expect(dueIds(after)).toContain('square.pond');

        // The owner's order (doc 19 §3.1): never before Frosty Forest, door open or not.
        const noFrost = snapshot({ ...after, clearedCounts: { 'tiny-woods': 1 } });
        expect(isFeatureRemembered(pond, noFrost)).toBe(true);
        expect(dueIds(noFrost)).not.toContain('square.pond');
    });
});
