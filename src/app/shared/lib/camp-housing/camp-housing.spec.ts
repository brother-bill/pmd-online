import { describe, expect, it } from 'vitest';
import {
    CAMP_LEDGER_FLAG,
    applyCampLedger,
    campAskedFlag,
    campOwnedFlag,
    habitatOf,
    housingContext,
    housingFor,
    mayJoinParty,
    ownedCamps,
    planCampLedger,
    pleaSpeaksFor,
    unaskedHomeless,
    type HousingEntry,
    type HousingProfile,
} from './camp-housing';

const hero: HousingEntry = { id: 'hero', species: 'Pikachu', partySlot: 0, origin: 'quiz' };
const partner: HousingEntry = { id: 'partner', species: 'Squirtle', partySlot: 1, origin: 'partner' };
const eevee: HousingEntry = { id: 'eevee', species: 'Eevee', partySlot: -1, origin: 'wild' };
const geodude: HousingEntry = { id: 'geodude', species: 'Onix', partySlot: -1, origin: 'wild' };

function run(roster: HousingEntry[], profile: HousingProfile): HousingProfile {
    const flags = applyCampLedger(profile.storyFlags ?? {}, planCampLedger(roster, profile));
    return flags ? { ...profile, storyFlags: flags } : profile;
}

describe('camp housing (doc 65)', () => {
    it('reads the Rescue Team habitats', () => {
        expect(habitatOf('Pikachu')).toBe('energetic-forest');
        expect(habitatOf('Squirtle')).toBe('turtleshell-pond');
        expect(habitatOf('Onix')).toBe('boulder-cave');
        expect(habitatOf('Eevee')).toBe('transform-forest');
        expect(habitatOf('not a species')).toBe('energetic-forest');
    });

    it('reads owned camps from story flags, ignoring false and unknown slugs', () => {
        expect([...ownedCamps({
            [campOwnedFlag('beau-plains')]: true,
            [campOwnedFlag('crater')]: false,
            'camp.owned.atlantis': true,
            'other.flag': true,
        })]).toEqual(['beau-plains']);
    });

    it('houses starters whatever is owned, and a recruit only once its camp is owned', () => {
        const none = housingContext({ heroRosterId: 'hero', partnerRosterId: 'partner', storyFlags: {} });
        expect(housingFor(hero, none)).toEqual({ habitat: 'energetic-forest', anchor: true, housed: true });
        expect(housingFor(partner, none).housed).toBe(true);
        // A quiz retake's starter is housed by origin even though no anchor names it.
        expect(housingFor({ id: 'retake', species: 'Charmander', origin: 'quiz' }, none).housed).toBe(true);
        expect(housingFor(geodude, none)).toEqual({ habitat: 'boulder-cave', anchor: false, housed: false });
        const owned = housingContext({ storyFlags: { [campOwnedFlag('boulder-cave')]: true } });
        expect(housingFor(geodude, owned).housed).toBe(true);
    });

    it('gates joining only: a party member is never refused', () => {
        const none = housingContext({});
        expect(mayJoinParty(geodude, none)).toBe(false);
        expect(mayJoinParty({ ...geodude, partySlot: 1 }, none)).toBe(true);
    });

    describe('ledger (the save migration)', () => {
        it('leaves a save with no roster unstamped', () => {
            expect(planCampLedger([], {})).toEqual({ grant: [], quiet: [], stamp: false });
        });

        it('grandfathers the party and quiets the old storage box on the first pass', () => {
            const ally = { ...eevee, partySlot: 1, origin: 'wild' };
            const profile: HousingProfile = { heroRosterId: 'hero', storyFlags: {} };
            const plan = planCampLedger([hero, ally, geodude], profile);
            expect(new Set(plan.grant)).toEqual(new Set(['energetic-forest', 'transform-forest']));
            expect(plan.quiet).toEqual(['geodude']);
            expect(plan.stamp).toBe(true);
            const after = run([hero, ally, geodude], profile);
            expect(after.storyFlags).toEqual({
                [campOwnedFlag('energetic-forest')]: true,
                [campOwnedFlag('transform-forest')]: true,
                [campAskedFlag('geodude')]: true,
                [CAMP_LEDGER_FLAG]: true,
            });
            // Idempotent: a second pass writes nothing.
            expect(applyCampLedger(after.storyFlags!, planCampLedger([hero, ally, geodude], after))).toBeNull();
        });

        it('grandfathers a party member from another habitat', () => {
            const ally = { ...geodude, partySlot: 1 };
            const after = run([hero, ally], { heroRosterId: 'hero' });
            expect(ownedCamps(after.storyFlags)).toEqual(new Set(['energetic-forest', 'boulder-cave']));
            expect(after.storyFlags![campAskedFlag('geodude')]).toBeUndefined();
        });

        it('after the first pass, grants starters\' habitats only — never a new party member\'s', () => {
            const stamped: HousingProfile = { heroRosterId: 'hero', partnerRosterId: 'partner', storyFlags: { [CAMP_LEDGER_FLAG]: true } };
            const plan = planCampLedger([hero, partner, { ...geodude, partySlot: 1 }], stamped);
            expect(new Set(plan.grant)).toEqual(new Set(['energetic-forest', 'turtleshell-pond']));
            expect(plan.quiet).toEqual([]);
            expect(plan.stamp).toBe(false);
        });

        it('follows an evolved starter into its new habitat', () => {
            const evolved = { ...hero, species: 'Raichu' };
            const before: HousingProfile = { heroRosterId: 'hero', storyFlags: { [CAMP_LEDGER_FLAG]: true, [campOwnedFlag('energetic-forest')]: true } };
            const plan = planCampLedger([evolved], before);
            // Raichu shares Pikachu's camp in RT; the plan has nothing to grant.
            expect(plan.grant).toEqual(habitatOf('Raichu') === 'energetic-forest' ? [] : [habitatOf('Raichu')]);
        });
    });

    it('lists the unasked homeless newest first', () => {
        const older = { ...geodude, recruitedAt: '2026-10-01T00:00:00.000Z' };
        const newer = { ...eevee, recruitedAt: '2026-10-02T00:00:00.000Z' };
        const asked = { id: 'zubat', species: 'Zubat', partySlot: -1, origin: 'wild', recruitedAt: '2026-10-03T00:00:00.000Z' };
        // No origin: an entry from before doc 28, never a fresh recruit.
        const unfiled = { id: 'machop', species: 'Machop', partySlot: -1, recruitedAt: '2026-10-05T00:00:00.000Z' };
        const list = unaskedHomeless([older, asked, unfiled, newer, { ...hero, recruitedAt: '2026-10-04T00:00:00.000Z' }], {
            heroRosterId: 'hero',
            storyFlags: { [campAskedFlag('zubat')]: true },
        });
        expect(list.map(e => e.id)).toEqual(['eevee', 'geodude']);
    });

    it('one plea speaks for every waiter for the same camp (Discord 2026-12-08)', () => {
        const karp = (id: string, at: string) => ({ id, species: 'Magikarp', partySlot: -1, origin: 'pond', recruitedAt: at });
        const roster = [
            karp('karp-1', '2026-12-08T10:00:00.000Z'),
            karp('karp-2', '2026-12-08T10:01:00.000Z'),
            karp('karp-3', '2026-12-08T10:02:00.000Z'),
            { ...geodude, recruitedAt: '2026-12-08T09:00:00.000Z' },
            { ...hero, recruitedAt: '2026-12-01T00:00:00.000Z' },
        ];
        const profile: HousingProfile = { heroRosterId: 'hero', storyFlags: {} };
        // Every Magikarp, the asker first; Onix wants another camp and keeps its own plea.
        expect(pleaSpeaksFor(roster[2], roster, profile)).toEqual(['karp-3', 'karp-2', 'karp-1']);
        // A housed one, or one that asked before, is not spoken for again.
        const after = { ...profile, storyFlags: { [campAskedFlag('karp-2')]: true } };
        expect(pleaSpeaksFor(roster[2], roster, after)).toEqual(['karp-3', 'karp-1']);
        const owned = { ...profile, storyFlags: { [campOwnedFlag(habitatOf('Magikarp'))]: true } };
        expect(pleaSpeaksFor(roster[2], roster, owned)).toEqual(['karp-3']);
    });
});
