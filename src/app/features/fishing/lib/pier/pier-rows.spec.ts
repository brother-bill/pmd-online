import { FISHING_POOLS } from '../../config/fishing-pools.generated';
import type { AnglerPhase } from './lake-phase';
import type { PierAngler, PierPeer } from './pier-anglers';
import { anglerDoing, buildPierRows } from './pier-rows';

/** The rows of the "Fishing now" list (doc 108 §7, §9). */

const SPECIES = FISHING_POOLS.common[0].species;

const angler = (phase: AnglerPhase, extra: Partial<PierAngler> = {}, peer: Partial<PierPeer> = {}): PierAngler => ({
    arrival: 0,
    peer: {
        peerId: 'w-ann', name: 'Brave Charizard #4821', species: 'Charizard', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0, ...peer,
    },
    party: false, phase, held: null, heldUntil: 0, place: null, ...extra,
});
const held = { species: SPECIES, tier: 'common', shiny: false } as const;

describe('what an angler is doing', () => {
    it.each([
        ['rest', 'rest'], ['line-out', 'lineOut'], ['bite', 'bite'], ['reeling', 'reeling'], ['missed', 'missed'],
    ] as const)('says %s in its own words', (phase, key) => {
        expect(anglerDoing(angler(phase))).toEqual({ key: `story.fishing.ui.pier.doing.${key}` });
    });

    it('names a catch only while it is held up, and an item never', () => {
        expect(anglerDoing(angler('landed', { held }))).toEqual({ key: 'story.fishing.ui.pier.doing.landed', params: { species: SPECIES } });
        // An item, a catch put away, or one we never saw land: the claim in `fc` is not read here.
        expect(anglerDoing(angler('landed', {}, { fc: SPECIES }))).toEqual({ key: 'story.fishing.ui.pier.doing.rest' });
    });
});

describe('buildPierRows', () => {
    it('offers the buttons on a stranger in a world, never on your party', () => {
        const anglers = [angler('rest'), angler('rest', { arrival: 1, party: true }, { peerId: 'p-eve', wid: 'w-eve', name: 'Team Eve' })];
        expect(buildPierRows(anglers, true).map(row => [row.name, row.worldId, row.stranger])).toEqual([
            ['Brave Charizard #4821', 'w-ann', true],
            ['Team Eve', 'w-eve', false],
        ]);
        expect(buildPierRows(anglers, false).map(row => row.stranger)).toEqual([false, false]);
    });

    it('takes the face from the Pokémon itself: its coat, its look', () => {
        const [plain, shiny] = buildPierRows([angler('rest'), angler('rest', { arrival: 1 }, { shiny: 1 })], true);
        expect([plain.shiny, plain.portrait.shiny]).toEqual([false, false]);
        expect([shiny.shiny, shiny.portrait.shiny, shiny.portrait.species]).toEqual([true, true, 'Charizard']);
    });
});
