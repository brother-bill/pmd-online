import {
    EVOLUTION_EDGES,
    REGISTER_FORM_SWAPS,
    REGISTER_SPECIES_DEX,
    registerEvolution,
    registerSpeciesChange,
} from '@singularity/pmd-contracts';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import {
    evolutionFitFor,
    evolutionGenderOf,
    evolutionHourOf,
    evolutionNeedsFor,
    evolutionOptionsFor,
    evolutionTargets,
    hourFormGroups,
    hourFormSwapFor,
    regionalEvolutionTargets,
    spendableHeldItem,
} from './evolution';

describe('evolution engine (doc 12)', () => {
    it('level evolutions gate on the dex evoLevel', () => {
        expect(evolutionOptionsFor('Charmander', 15, 0)).toEqual([]);
        const at16 = evolutionOptionsFor('Charmander', 16, 0);
        expect(at16.map(o => o.toSpecies)).toEqual(['Charmeleon']);
        expect(at16[0].condition).toBe('level');
        expect(at16[0].evoLevel).toBe(16);
        expect(at16[0].toDexNo).toBe(5);
    });

    it('Eevee branches map to their specific EoS methods (stones / IQ)', () => {
        // No items/IQ → only the gen-6 Sylveon (not in EoS) via generic ribbon.
        const bare = evolutionOptionsFor('Eevee', 30, 1);
        expect(bare.map(o => o.toSpecies)).toEqual(['Sylveon']);
        expect(bare[0].condition).toBe('ribbon');
        // Stones → the elemental eeveelutions as item evos.
        const stones = evolutionOptionsFor('Eevee', 30, 0, 0, ['water_stone', 'fire_stone']);
        expect(stones.map(o => o.toSpecies)).toEqual(
            expect.arrayContaining(['Vaporeon', 'Flareon']),
        );
        expect(stones.every(o => o.condition === 'item')).toBe(true);
        // IQ + ribbon → Espeon / Umbreon.
        const iq = evolutionOptionsFor('Eevee', 30, 2, 100);
        expect(iq.map(o => o.toSpecies)).toEqual(expect.arrayContaining(['Espeon', 'Umbreon']));
    });

    it('Kadabra → Alakazam is a Link Cable evolution (PMD trade → Link Cable)', () => {
        expect(evolutionOptionsFor('Kadabra', 40, 1)).toEqual([]); // no Link Cable
        const evo = evolutionOptionsFor('Kadabra', 40, 0, 0, ['link_cable']);
        expect(evo.map(o => o.toSpecies)).toEqual(['Alakazam']);
        expect(evo[0].condition).toBe('item');
        expect(evo[0].evoItem).toBe('link_cable');
    });

    it('final stages and unknown species have no options', () => {
        expect(evolutionOptionsFor('Charizard', 100, 5)).toEqual([]);
        expect(evolutionOptionsFor('NotARealPokemon', 50, 5)).toEqual([]);
    });

    it('past-gen species evolve too (all-gens support)', () => {
        const rattata = evolutionOptionsFor('Rattata', 20, 0);
        expect(rattata.map(o => o.toSpecies)).toEqual(['Raticate']);
    });

    it('gender evolution: Burmy → Wormadam (Female) / Mothim (Male) at level 20', () => {
        expect(evolutionOptionsFor('Burmy', 20, 0, 0, [], [], 'F').map(o => o.toSpecies)).toEqual([
            'Wormadam',
        ]);
        expect(evolutionOptionsFor('Burmy', 20, 0, 0, [], [], 'M').map(o => o.toSpecies)).toEqual([
            'Mothim',
        ]);
        expect(evolutionOptionsFor('Burmy', 19, 0, 0, [], [], 'F')).toEqual([]); // below level
        expect(evolutionOptionsFor('Burmy', 20, 0, 0, [], [], undefined)).toEqual([]); // no gender
    });

    it('move evolution: Lickitung → Lickilicky needs Rollout known', () => {
        expect(evolutionOptionsFor('Lickitung', 40, 0, 0, [], [])).toEqual([]); // doesn't know it
        expect(
            evolutionOptionsFor('Lickitung', 40, 0, 0, [], ['Rollout']).map(o => o.toSpecies),
        ).toEqual(['Lickilicky']);
    });

    it('PMD item evolution: Pikachu → Raichu needs a Thunderstone in the bag', () => {
        expect(evolutionOptionsFor('Pikachu', 20, 5, 0, [])).toEqual([]); // no stone
        const evo = evolutionOptionsFor('Pikachu', 20, 0, 0, ['thunderstone']);
        expect(evo.map(o => o.toSpecies)).toEqual(['Raichu']);
        expect(evo[0].condition).toBe('item');
        expect(evo[0].evoItem).toBe('thunderstone');
        expect(evo[0].evoItemName).toBe('Thunderstone');
    });

    it('item evolution needing a Link Cable (Machoke → Machamp)', () => {
        expect(evolutionOptionsFor('Machoke', 40, 5, 0, [])).toEqual([]);
        expect(
            evolutionOptionsFor('Machoke', 40, 0, 0, ['link_cable']).map(o => o.toSpecies),
        ).toEqual(['Machamp']);
    });

    it('PMD IQ evolution: Golbat → Crobat needs 200 IQ (the Gummi payoff)', () => {
        // Below the threshold → no option (even with ribbons in the bag).
        expect(evolutionOptionsFor('Golbat', 40, 5, 199)).toEqual([]);
        const evo = evolutionOptionsFor('Golbat', 40, 5, 200);
        expect(evo.map(o => o.toSpecies)).toEqual(['Crobat']);
        expect(evo[0].condition).toBe('iq');
        expect(evo[0].iqReq).toBe(200);
    });

    it('IQ evolution needing a ribbon (Riolu → Lucario: 100 IQ + Sun Ribbon)', () => {
        // Enough IQ but no ribbon → not offered
        expect(evolutionOptionsFor('Riolu', 20, 0, 100)).toEqual([]);
        const evo = evolutionOptionsFor('Riolu', 20, 1, 100);
        expect(evo.map(o => o.toSpecies)).toEqual(['Lucario']);
        expect(evo[0].condition).toBe('ribbon'); // consumes the ribbon
    });

    it('PMD level table wins: Zubat → Golbat is level-gated at 22, not a ribbon', () => {
        // Mainline: Zubat → Golbat is friendship (no evoLevel) → would be ribbon.
        // EoS makes it level 22, even with a ribbon in the bag.
        expect(evolutionOptionsFor('Zubat', 21, 5)).toEqual([]); // not yet 22
        const at22 = evolutionOptionsFor('Zubat', 22, 5);
        expect(at22.map(o => o.toSpecies)).toEqual(['Golbat']);
        expect(at22[0].condition).toBe('level');
        expect(at22[0].evoLevel).toBe(22);
    });
});

/**
 * A regional form evolves along its own region's line like any other
 * Pokémon (owner, 2026-12-10, #6340), on the @pkmn fallback: its level, or
 * else the Luminous Ribbon (the game has no Ice Stone or Galarica Cuff).
 * A usual form into a regional one stays closed here and in the register,
 * left to that form's own Spring (`regional-evolution.spec.ts`).
 */
describe('same-region regional evolutions', () => {
    const targets = (species: string) => evolutionTargets(species).map(t => t.toSpecies);

    it('opens every regional form’s own line, by level or by the Ribbon', () => {
        const lines: [string, string, number | 'ribbon'][] = [
            ['Rattata-Alola', 'Raticate-Alola', 20],
            ['Sandshrew-Alola', 'Sandslash-Alola', 'ribbon'],
            ['Vulpix-Alola', 'Ninetales-Alola', 'ribbon'],
            ['Diglett-Alola', 'Dugtrio-Alola', 26],
            ['Meowth-Alola', 'Persian-Alola', 'ribbon'],
            ['Geodude-Alola', 'Graveler-Alola', 25],
            ['Graveler-Alola', 'Golem-Alola', 'ribbon'],
            ['Grimer-Alola', 'Muk-Alola', 38],
            ['Ponyta-Galar', 'Rapidash-Galar', 40],
            ['Slowpoke-Galar', 'Slowbro-Galar', 'ribbon'],
            ['Slowpoke-Galar', 'Slowking-Galar', 'ribbon'],
            ['Zigzagoon-Galar', 'Linoone-Galar', 20],
            ['Darumaka-Galar', 'Darmanitan-Galar', 'ribbon'],
            ['Growlithe-Hisui', 'Arcanine-Hisui', 'ribbon'],
            ['Voltorb-Hisui', 'Electrode-Hisui', 'ribbon'],
            ['Zorua-Hisui', 'Zoroark-Hisui', 30],
            ['Sliggoo-Hisui', 'Goodra-Hisui', 50],
        ];
        for (const [from, to, rule] of lines) {
            expect(targets(from), from).toContain(to);
            if (rule === 'ribbon') {
                expect(evolutionOptionsFor(from, 100, 0).map(o => o.toSpecies), `${from} without a Ribbon`).not.toContain(to);
                expect(evolutionOptionsFor(from, 1, 1).find(o => o.toSpecies === to), from).toMatchObject({ condition: 'ribbon' });
            } else {
                expect(evolutionOptionsFor(from, rule - 1, 5).map(o => o.toSpecies), `${from} below ${rule}`).not.toContain(to);
                expect(evolutionOptionsFor(from, rule, 0).find(o => o.toSpecies === to), from).toMatchObject({
                    condition: 'level',
                    evoLevel: rule,
                });
            }
        }
    });

    it('gives a Galarian Slowpoke the choice of Slowbro-Galar or Slowking-Galar for one Ribbon', () => {
        expect(evolutionOptionsFor('Slowpoke-Galar', 30, 1).map(o => [o.toSpecies, o.condition])).toEqual([
            ['Slowbro-Galar', 'ribbon'],
            ['Slowking-Galar', 'ribbon'],
        ]);
    });

    it('keeps base-to-regional out of the town Spring\'s list, and the register accepts each pair', () => {
        // #6996: the town's Spring still turns a Cubone into Marowak only; the
        // regional form is its region's Spring's (`regionalEvolutionTargets`).
        // The register takes the pair without its region, so a registered
        // Cubone evolved at Saltlight is not refused.
        expect(targets('Cubone')).toEqual(['Marowak']);
        const regional: [string, string][] = [
            ['Pikachu', 'Raichu-Alola'],
            ['Cubone', 'Marowak-Alola'],
            ['Exeggcute', 'Exeggutor-Alola'],
            ['Koffing', 'Weezing-Galar'],
            ['Mime Jr.', 'Mr. Mime-Galar'],
            ['Quilava', 'Typhlosion-Hisui'],
            ['Dewott', 'Samurott-Hisui'],
            ['Dartrix', 'Decidueye-Hisui'],
            ['Petilil', 'Lilligant-Hisui'],
            ['Rufflet', 'Braviary-Hisui'],
            ['Goomy', 'Sliggoo-Hisui'],
            ['Bergmite', 'Avalugg-Hisui'],
        ];
        for (const [from, to] of regional) {
            expect(targets(from), from).not.toContain(to);
            expect(regionalEvolutionTargets(from).map(t => t.toSpecies), from).toContain(to);
            expect(registerEvolution(from, to), `${from} → ${to}`).toEqual({
                species: to,
                dexNo: pmdGenerations.get(9).species.get(to)!.num,
            });
        }
        // Goodra-Hisui comes from Sliggoo-Hisui alone, and no regional form of another line opens.
        expect(registerEvolution('Sliggoo', 'Goodra-Hisui')).toBeNull();
        expect(registerEvolution('Pikachu', 'Weezing-Galar')).toBeNull();
    });

    it('never crosses regions or leaves a regional line for another form of it', () => {
        const dex = pmdGenerations.get(9);
        for (const species of dex.species) {
            for (const { toSpecies } of evolutionTargets(species.name)) {
                const into = dex.species.get(toSpecies)!;
                if (into.name === into.baseSpecies) continue;
                // A form the hour decides (Lycanroc-Midnight) is no region's.
                if (evolutionHourOf(species.name, toSpecies)) continue;
                // Nor is a female's own form (Basculegion-F).
                if (evolutionGenderOf(species.name, toSpecies)) continue;
                expect(species.forme?.split('-')[0], `${species.name} → ${toSpecies}`).toBe(into.forme?.split('-')[0]);
            }
        }
    });
});

/**
 * Generations 6 to 9 are the @pkmn fallback's, which read no gender until
 * 2026-12-29: a male Salandit became Salazzle, and a female Espurr, Lechonk
 * or Basculin-White-Striped the male form (doc 12, "Gender").
 */
describe('gender on the newer evolutions', () => {
    /** What the Spring offers and what it says is missing, with nothing else in the way. */
    const spring = (species: string, gender: 'M' | 'F' | undefined, level = 100, ribbons = 1) => ({
        offered: evolutionOptionsFor(species, level, ribbons, 0, [], [], gender).map(o => [o.toSpecies, o.toDexNo, o.condition]),
        needed: evolutionNeedsFor(species, level, ribbons, 0, [], [], gender).map(n => [n.toSpecies, n.need]),
    });

    it('only a female Salandit becomes Salazzle, at level 33', () => {
        expect(spring('Salandit', 'F', 33)).toEqual({ offered: [['Salazzle', 758, 'level']], needed: [] });
        expect(spring('Salandit', 'F', 32)).toEqual({ offered: [], needed: [] });
        expect(spring('Salandit', 'M')).toEqual({ offered: [], needed: [] });
        expect(spring('Salandit', undefined)).toEqual({ offered: [], needed: [] });
    });

    it.each([
        ['Espurr', 'Meowstic', 678, 25],
        ['Lechonk', 'Oinkologne', 916, 18],
    ] as const)('%s becomes the form of its gender at its level', (from, to, dexNo, level) => {
        expect(spring(from, 'M', level).offered).toEqual([[to, dexNo, 'level']]);
        expect(spring(from, 'F', level).offered).toEqual([[`${to}-F`, dexNo, 'level']]);
        for (const gender of ['M', 'F'] as const) {
            expect(spring(from, gender, level - 1)).toEqual({ offered: [], needed: [] });
        }
    });

    it('Basculin-White-Striped becomes the form of its gender for a Ribbon, and is told of that one alone', () => {
        expect(spring('Basculin-White-Striped', 'M').offered).toEqual([['Basculegion', 902, 'ribbon']]);
        expect(spring('Basculin-White-Striped', 'F').offered).toEqual([['Basculegion-F', 902, 'ribbon']]);
        expect(spring('Basculin-White-Striped', 'M', 100, 0)).toEqual({ offered: [], needed: [['Basculegion', 'ribbon']] });
        expect(spring('Basculin-White-Striped', 'F', 100, 0)).toEqual({ offered: [], needed: [['Basculegion-F', 'ribbon']] });
        expect(evolutionFitFor('Basculin-White-Striped', 'luminous_ribbon', 30, 0, [], 'F').ready).toEqual(['Basculegion-F']);
    });

    it('leaves one with no gender on record the evolution it always had', () => {
        expect(spring('Espurr', undefined).offered).toEqual([['Meowstic', 678, 'level']]);
        expect(spring('Lechonk', undefined).offered).toEqual([['Oinkologne', 916, 'level']]);
        expect(spring('Basculin-White-Striped', undefined).offered).toEqual([['Basculegion', 902, 'ribbon']]);
    });

    it('rules on these four species and no other', () => {
        const ruled = [...pmdGenerations.get(9).species].flatMap(({ name }) =>
            [...evolutionTargets(name), ...regionalEvolutionTargets(name)].flatMap(({ toSpecies }) => {
                const gender = evolutionGenderOf(name, toSpecies);
                return gender ? [`${name} > ${toSpecies} ${gender}`] : [];
            }),
        );
        expect(ruled.sort()).toEqual([
            'Basculin-White-Striped > Basculegion M',
            'Basculin-White-Striped > Basculegion-F F',
            'Espurr > Meowstic M',
            'Espurr > Meowstic-F F',
            'Lechonk > Oinkologne M',
            'Lechonk > Oinkologne-F F',
            'Salandit > Salazzle F',
        ]);
    });

    it('the Guild Register accepts each form, and still a Salazzle whatever its gender', () => {
        // The register's rule names species alone, so a male Salazzle from
        // before this rule is no different to it.
        for (const [from, to, dexNo] of [
            ['Salandit', 'Salazzle', 758],
            ['Espurr', 'Meowstic', 678],
            ['Espurr', 'Meowstic-F', 678],
            ['Lechonk', 'Oinkologne', 916],
            ['Lechonk', 'Oinkologne-F', 916],
            ['Basculin-White-Striped', 'Basculegion', 902],
            ['Basculin-White-Striped', 'Basculegion-F', 902],
        ] as const) {
            expect(registerEvolution(from, to), `${from} → ${to}`).toEqual({ species: to, dexNo });
        }
        expect(registerSpeciesChange('Meowstic', 'Meowstic-F')).toBeNull();
    });
});

/**
 * The Guild Register accepts a registered Pokémon's evolution only along
 * `EVOLUTION_EDGES`, a table generated from `evolutionTargets` and
 * `regionalEvolutionTargets` (a regional edge without its region). If they
 * drift, an evolution the Spring offers becomes a save the server refuses
 * whole — the prod 400 of 2026-09-28 — or the server accepts one the game
 * cannot make. Regenerate with `pnpm run generate:evolution-edges`.
 */
describe('evolution edges shared with the Guild Register', () => {
    const allSpecies = [...pmdGenerations.get(9).species].map(species => species.name);
    /** Every species `from` can become at some Spring: the town's edges and the regional ones. */
    const springTargets = (from: string) => [...evolutionTargets(from), ...regionalEvolutionTargets(from)];

    it('every evolution the Spring can make is one the register accepts, with the same dex number', () => {
        const missing: string[] = [];
        for (const from of allSpecies) {
            for (const { toSpecies, toDexNo } of springTargets(from)) {
                const edge = EVOLUTION_EDGES[toSpecies];
                if (edge?.dexNo !== toDexNo || !edge.from.includes(from)) {
                    missing.push(`${from} → ${toSpecies} #${toDexNo}`);
                }
            }
        }
        expect(missing).toEqual([]);
    });

    it('the register accepts nothing the Spring cannot make', () => {
        const extra: string[] = [];
        for (const [to, { dexNo, from }] of Object.entries(EVOLUTION_EDGES)) {
            for (const source of from) {
                const real = springTargets(source).some(
                    target => target.toSpecies === to && target.toDexNo === dexNo,
                );
                if (!real) extra.push(`${source} → ${to} #${dexNo}`);
            }
        }
        expect(extra).toEqual([]);
    });

    it('offers only targets from that same edge list', () => {
        // A generous context: every condition the Spring checks is satisfied
        // somewhere across these, so the options cover every edge kind.
        const bag = ['water_stone', 'fire_stone', 'thunderstone', 'link_cable', 'dawn_stone'];
        for (const species of ['Eevee', 'Kirlia', 'Burmy', 'Pikachu', 'Charmander', 'Snivy']) {
            for (const gender of ['M', 'F'] as const) {
                const targets = evolutionTargets(species).map(t => t.toSpecies);
                const offered = evolutionOptionsFor(species, 100, 5, 999, bag, [], gender);
                for (const option of offered) expect(targets).toContain(option.toSpecies);
            }
        }
    });

    it('every mintable species can be evolved to the end of its line and still be accepted', () => {
        // A registered starter or partner, evolved once or twice — possibly
        // twice between two syncs — is compared against what it was minted as.
        for (const minted of Object.keys(REGISTER_SPECIES_DEX)) {
            const queue = springTargets(minted);
            while (queue.length > 0) {
                const { toSpecies, toDexNo } = queue.shift()!;
                expect(registerEvolution(minted, toSpecies), `${minted} → ${toSpecies}`).toEqual({
                    species: toSpecies,
                    dexNo: toDexNo,
                });
                queue.push(...springTargets(toSpecies));
            }
        }
    });

    describe('evolutionNeedsFor: what the Spring says a member still needs', () => {
        // Player reports 2026-12-04: Skitty, Gligar and Buneary never showed
        // at the Spring, and the Luminous Ribbon would not take them.
        it('names the item an item evolution takes (Skitty: Moon Stone, Gligar: Razor Fang)', () => {
            expect(evolutionNeedsFor('Skitty', 30, 3)).toEqual([
                { toSpecies: 'Delcatty', toDexNo: 301, need: 'item', item: 'moon_stone' },
            ]);
            expect(evolutionNeedsFor('Gligar', 30, 3)).toEqual([
                { toSpecies: 'Gliscor', toDexNo: 472, need: 'item', item: 'razor_fang' },
            ]);
            // With the stone in the bag it is an option, and no longer a need.
            expect(evolutionNeedsFor('Skitty', 30, 0, 0, ['moon_stone'])).toEqual([]);
            expect(evolutionOptionsFor('Skitty', 30, 0, 0, ['moon_stone'])[0].evoItem).toBe('moon_stone');
        });

        it('names the IQ an IQ evolution takes (Buneary), and the Ribbon when it also takes one', () => {
            expect(evolutionNeedsFor('Buneary', 30, 3, 120)).toEqual([
                { toSpecies: 'Lopunny', toDexNo: 428, need: 'iq', iqReq: 200 },
            ]);
            expect(evolutionNeedsFor('Budew', 30, 0, 150)).toEqual([
                { toSpecies: 'Roselia', toDexNo: 315, need: 'iq', iqReq: 100, needsRibbon: true },
            ]);
        });

        it('says a Ribbon evolution needs the Ribbon only while the bag has none (Woobat)', () => {
            expect(evolutionNeedsFor('Woobat', 30, 0)).toEqual([
                { toSpecies: 'Swoobat', toDexNo: 528, need: 'ribbon' },
            ]);
            expect(evolutionNeedsFor('Woobat', 30, 1)).toEqual([]);
        });

        it('names the move a move evolution takes', () => {
            expect(evolutionNeedsFor('Aipom', 40, 0)).toEqual([
                { toSpecies: 'Ambipom', toDexNo: 424, need: 'move', move: 'Double Hit', level: 32 },
            ]);
        });

        it('leaves out plain level evolutions and an edge the gender rules out', () => {
            expect(evolutionNeedsFor('Charmander', 5, 0)).toEqual([]);
            // A female Kirlia never becomes Gallade; a male one needs a Dawn Stone.
            expect(evolutionNeedsFor('Kirlia', 10, 0, 0, [], [], 'F')).toEqual([]);
            expect(evolutionNeedsFor('Kirlia', 10, 0, 0, [], [], 'M')).toEqual([
                { toSpecies: 'Gallade', toDexNo: 475, need: 'item', item: 'dawn_stone' },
            ]);
        });

        it('never lists an edge that is also on offer', () => {
            const bag = ['water_stone', 'fire_stone'];
            for (const species of ['Eevee', 'Kirlia', 'Skitty', 'Buneary', 'Woobat', 'Aipom']) {
                for (const ribbons of [0, 1]) {
                    const offered = evolutionOptionsFor(species, 40, ribbons, 100, bag, [], 'M').map(o => o.toSpecies);
                    const needed = evolutionNeedsFor(species, 40, ribbons, 100, bag, [], 'M').map(n => n.toSpecies);
                    for (const name of needed) expect(offered, `${species} → ${name}`).not.toContain(name);
                }
            }
        });
    });

    // Player reports 2026-12-04 (dec7): the Ribbon "did nothing" for an Eevee
    // or a Gligar, and a Gligar with a Razor Fang "cannot evo". Neither was a
    // broken evolution: EoS's rules hold (no time of day), and these pin
    // what the bag's Give list says from them.
    describe('evolutionFitFor: one item, as if the member had it in hand', () => {
        it('a Razor Fang opens Gliscor for a Gligar, with no time of day or IQ', () => {
            expect(evolutionFitFor('Gligar', 'razor_fang', 5)).toEqual({ ready: ['Gliscor'], iq: [], otherItems: [] });
        });

        it('the Ribbon opens nothing for a Gligar, and says its evolution takes a Razor Fang', () => {
            expect(evolutionFitFor('Gligar', 'luminous_ribbon', 50, 999)).toEqual({
                ready: [],
                iq: [],
                otherItems: ['razor_fang'],
            });
        });

        it("the Ribbon opens Sylveon for an Eevee now, and Espeon and Umbreon at IQ 100", () => {
            const low = evolutionFitFor('Eevee', 'luminous_ribbon', 20, 40);
            expect(low.ready).toEqual(['Sylveon']);
            expect(low.iq).toEqual([
                { toSpecies: 'Espeon', iqReq: 100 },
                { toSpecies: 'Umbreon', iqReq: 100 },
            ]);
            const high = evolutionFitFor('Eevee', 'luminous_ribbon', 20, 100);
            expect(high.ready).toEqual(expect.arrayContaining(['Espeon', 'Umbreon', 'Sylveon']));
            expect(high.iq).toEqual([]);
        });

        it('a stone opens its own branch and lists the others', () => {
            const fit = evolutionFitFor('Eevee', 'water_stone', 20);
            expect(fit.ready).toEqual(['Vaporeon']);
            expect(fit.otherItems).toEqual(['thunderstone', 'fire_stone', 'mossy_rock', 'frozen_rock']);
        });
    });

    it('spendableHeldItem: a held copy counts unless it is stuck fast', () => {
        expect(spendableHeldItem({ heldItem: 'razor_fang' })).toBe('razor_fang');
        expect(spendableHeldItem({ heldItem: 'razor_fang', heldItemSticky: true })).toBeUndefined();
        expect(spendableHeldItem({ heldItem: null })).toBeUndefined();
        expect(spendableHeldItem({})).toBeUndefined();
    });
});

/**
 * Discord, 2026-12 (owner design 2026-12-14): a Rockruff raised for Midnight
 * Lycanroc and evolved at midnight became Midday Lycanroc, because only the
 * base forme was ever offered. The game clock's hour now decides the form.
 */
describe('evolutions the hour decides: Rockruff into the Lycanroc of the hour', () => {
    // New York civil time, December (EST, UTC-5).
    const NOON = new Date('2026-12-14T17:00:00Z');
    const DUSK = new Date('2026-12-15T00:30:00Z'); // 19:30
    const MIDNIGHT = new Date('2026-12-15T05:00:00Z'); // 00:00
    const offered = (level: number, at?: Date) =>
        evolutionOptionsFor('Rockruff', level, 0, 0, [], [], undefined, at ? { at } : {});

    it.each([
        [NOON, 'Lycanroc', 'day'],
        [DUSK, 'Lycanroc-Dusk', 'dusk'],
        [MIDNIGHT, 'Lycanroc-Midnight', 'night'],
    ] as const)('offers one form at %s: %s', (at, form, hour) => {
        expect(offered(25, at)).toEqual([
            { toSpecies: form, toDexNo: 745, toTypes: ['Rock'], condition: 'time', evoLevel: 25, hour },
        ]);
    });

    it('offers nothing below level 25, whatever the hour, and nothing with no clock', () => {
        for (const at of [NOON, DUSK, MIDNIGHT]) expect(offered(24, at)).toEqual([]);
        expect(offered(60)).toEqual([]);
    });

    it('lists the two shut forms as time needs, and all three below the level', () => {
        expect(evolutionNeedsFor('Rockruff', 30, 0, 0, [], [], undefined, { at: MIDNIGHT })).toEqual([
            { toSpecies: 'Lycanroc', toDexNo: 745, need: 'time', hour: 'day', level: 25 },
            { toSpecies: 'Lycanroc-Dusk', toDexNo: 745, need: 'time', hour: 'dusk', level: 25 },
        ]);
        expect(evolutionNeedsFor('Rockruff', 10, 0, 0, [], [], undefined, { at: MIDNIGHT }).map(n => n.toSpecies)).toEqual([
            'Lycanroc',
            'Lycanroc-Dusk',
            'Lycanroc-Midnight',
        ]);
    });

    it('a Luminous Ribbon, an item or IQ never opens a shut form', () => {
        const rich = evolutionOptionsFor('Rockruff', 100, 9, 999, ['link_cable'], [], 'M', { at: NOON });
        expect(rich.map(o => o.toSpecies)).toEqual(['Lycanroc']);
    });

    it('walks the same three edges for the Guild Register, and the register takes each', () => {
        expect(evolutionTargets('Rockruff')).toEqual([
            { toSpecies: 'Lycanroc', toDexNo: 745 },
            { toSpecies: 'Lycanroc-Dusk', toDexNo: 745 },
            { toSpecies: 'Lycanroc-Midnight', toDexNo: 745 },
        ]);
        for (const form of ['Lycanroc', 'Lycanroc-Dusk', 'Lycanroc-Midnight']) {
            expect(registerEvolution('Rockruff', form)).toEqual({ species: form, dexNo: 745 });
        }
        // The forme @pkmn files Dusk under is nothing the game keeps.
        expect(evolutionTargets('Rockruff-Dusk')).toEqual([]);
    });

    it('names the window of each step, and none for a step the hour does not decide', () => {
        expect(evolutionHourOf('Rockruff', 'Lycanroc')).toBe('day');
        expect(evolutionHourOf('Rockruff', 'Lycanroc-Dusk')).toBe('dusk');
        expect(evolutionHourOf('Rockruff', 'Lycanroc-Midnight')).toBe('night');
        expect(evolutionHourOf('Charmander', 'Charmeleon')).toBeUndefined();
    });

    it('lets no form through the base-formes-only filter but Rockruff\'s and a female\'s own', () => {
        // #6647 owns the other alt formes @pkmn lists (Toxtricity-Low-Key, ...).
        expect(evolutionTargets('Toxel').map(t => t.toSpecies)).toEqual(['Toxtricity']);
    });

    describe('hourFormSwapFor: a Lycanroc changes into the form of the hour', () => {
        const FORMS = ['Lycanroc', 'Lycanroc-Dusk', 'Lycanroc-Midnight'] as const;
        const HOURS = [
            [NOON, 'Lycanroc', 'day'],
            [DUSK, 'Lycanroc-Dusk', 'dusk'],
            [MIDNIGHT, 'Lycanroc-Midnight', 'night'],
        ] as const;
        const cases = FORMS.flatMap(form => HOURS.map(([at, hourForm, hour]) => [form, at, hourForm, hour] as const));

        it.each(cases)('%s at %s: offered %s exactly when it is another form', (form, at, hourForm, hour) => {
            const swap = hourFormSwapFor(form, at);
            if (form === hourForm) {
                expect(swap).toBeUndefined();
            } else {
                expect(swap).toEqual({ toSpecies: hourForm, toDexNo: 745, toTypes: ['Rock'], hour });
                // The server takes every change the Spring offers.
                expect(registerSpeciesChange(form, hourForm)).toEqual({ species: hourForm, dexNo: 745 });
            }
        });

        it('offers nothing to Rockruff, Charizard or an unknown species, at any hour', () => {
            for (const [at] of HOURS) {
                expect(hourFormSwapFor('Rockruff', at)).toBeUndefined();
                expect(hourFormSwapFor('Charizard', at)).toBeUndefined();
                expect(hourFormSwapFor('Not-A-Pokemon', at)).toBeUndefined();
            }
        });

        it('swaps inside exactly the Guild Register\'s REGISTER_FORM_SWAPS groups', () => {
            // If these drift, the Spring could offer a change the server refuses.
            const sorted = (groups: readonly (readonly string[])[]) =>
                groups.map(group => [...group].sort()).sort((a, b) => a.join().localeCompare(b.join()));
            expect(sorted(hourFormGroups())).toEqual(sorted(REGISTER_FORM_SWAPS));
        });
    });
});
