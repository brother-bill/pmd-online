import { BALANCE } from '../../../shared/config/balance.config';
import { shippedBank } from '../../../../testing/colosseum/shipped-bank';
import { COLOSSEUM_IDLE_MOVES, COLOSSEUM_LEGENDS } from '../config/colosseum.config';
import { armyFighters, armyLevelFor, armyMoves, bankFields, validArmy, type ArmyMember } from './colosseum-army';
import * as generator from './colosseum-generator';
import { isOwnCopy, ownOffer, ownRefusal, ownSizeLimit, type OwnEntry, type OwnPick } from './colosseum-own';
import { ColosseumSim } from './colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';
import { pitMoveDamages, pitMoveKnown, pitMoveUsable } from './colosseum-pit-moves';

/** The rules and the copy of doc 64 §15.3; the receipt's step is `colosseum-army-receipt.spec.ts`'s. */

const C = BALANCE.colosseum;
const MOVES = ['Quick Attack', 'Thunder Shock', 'Growl', 'Tail Whip'];
const mine = (species: string, patch: Partial<OwnEntry> = {}): OwnEntry => ({ id: 'mine-1', species, moves: [...MOVES], ...patch });
const pick = (patch: Partial<OwnPick> = {}): OwnPick => ({ bout: 0, army: [], card: new Set(), ...patch });
const own = (species: string): ArmyMember => ownOffer(mine(species));

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('who may take the pick (ownRefusal)', () => {
    it('is open, one a run, under 340 then 470, as the owner approved', () => {
        expect(C.ownPokemonOpen).toBe(true);
        expect(C.ownPerRun).toBe(1);
        expect(C.ownSizeBelow).toEqual({ small: 340, mid: 470 });
    });

    it('lets an ordinary small Pokémon open the run', () => {
        expect(ownRefusal(mine('Pikachu'), pick())).toBeNull();
    });

    it('refuses a second one: spent', () => {
        expect(ownRefusal(mine('Pikachu'), pick({ bout: 1, army: [own('Eevee')] }))).toBe('spent');
        expect(ownRefusal(mine('Pikachu'), pick({ bout: 1, army: [{ species: 'Eevee', from: 'starter' }] }))).toBeNull();
    });

    it('refuses a legendary or a mythical at any pick, those the arena\'s own list leaves out too: legend', () => {
        for (const species of ['Mewtwo', 'Rayquaza', 'Deoxys-Attack', 'Cosmog', 'Zapdos']) {
            for (const bout of [0, C.bouts - 1]) expect(ownRefusal(mine(species), pick({ bout })), species).toBe('legend');
        }
        expect(COLOSSEUM_LEGENDS as readonly string[]).not.toContain('Mewtwo');
    });

    it('refuses one too big for the pick, by the tiers recruits come in: size', () => {
        expect(Array.from({ length: C.bouts }, (_, bout) => ownSizeLimit(bout))).toEqual([340, 470, 470, null, null, null]);
        // Eevee 325, Ivysaur 405, Garchomp 600.
        const fits = (species: string) => Array.from({ length: C.bouts }, (_, bout) => ownRefusal(mine(species), pick({ bout })) === null);
        expect(fits('Eevee')).toEqual([true, true, true, true, true, true]);
        expect(fits('Ivysaur')).toEqual([false, true, true, true, true, true]);
        expect(fits('Garchomp')).toEqual([false, false, false, true, true, true]);
        expect(ownRefusal(mine('Garchomp'), pick())).toBe('size');
        // Under, not at: Gabite's 410 and Dewgong's 475 stand either side of 470.
        expect(ownRefusal(mine('Gabite'), pick({ bout: 2 }))).toBeNull();
        expect(ownRefusal(mine('Dewgong'), pick({ bout: 2 }))).toBe('size');
    });

    it('refuses a species the army has, or the card fields: army, card', () => {
        expect(ownRefusal(mine('Pikachu'), pick({ bout: 1, army: [{ species: 'Pikachu', from: 'starter' }] }))).toBe('army');
        expect(ownRefusal(mine('Pikachu'), pick({ card: new Set(['Pikachu']) }))).toBe('card');
    });

    it('refuses a species that would fight as the Substitute, an unknown name included: sprite', () => {
        // Squawkabilly has no PMD sheet (417).
        expect(ownRefusal(mine('Squawkabilly'), pick({ bout: 1 }))).toBe('sprite');
        expect(ownRefusal(mine('Notamon'), pick())).toBe('sprite');
    });

    it('refuses one with no damaging move the pit\'s AI would choose: moves', () => {
        const idle = [...COLOSSEUM_IDLE_MOVES][0]!;
        for (const moves of [[], ['Growl', 'Tail Whip'], ['Double Team', idle], ['Not A Move']]) {
            expect(ownRefusal(mine('Pikachu', { moves }), pick()), moves.join()).toBe('moves');
        }
        expect(ownRefusal(mine('Pikachu', { moves: ['Growl', 'Tackle'] }), pick())).toBeNull();
    });

    it('gives the first reason that applies, in the order of the list', () => {
        const army = [own('Mewtwo')];
        const card = new Set(['Mewtwo', 'Garchomp', 'Squawkabilly']);
        const none = { moves: [] };
        expect(ownRefusal(mine('Mewtwo', none), pick({ army, card }))).toBe('spent');
        expect(ownRefusal(mine('Mewtwo', none), pick({ army: [{ species: 'Mewtwo', from: 'recruit' }], card }))).toBe('legend');
        expect(ownRefusal(mine('Garchomp', none), pick({ army: [{ species: 'Garchomp', from: 'recruit' }], card }))).toBe('size');
        expect(ownRefusal(mine('Garchomp', none), pick({ bout: 3, army: [{ species: 'Garchomp', from: 'recruit' }], card }))).toBe('army');
        expect(ownRefusal(mine('Squawkabilly', none), pick({ bout: 3, card }))).toBe('card');
        expect(ownRefusal(mine('Squawkabilly', none), pick({ bout: 3 }))).toBe('sprite');
    });
});

describe('the copy that joins (ownOffer)', () => {
    it('takes the species, the coat, the moves, the name and the looks, and shares nothing with the entry', () => {
        const entry = mine('Pikachu', { shiny: true, nickname: 'Volt', look: 1, arrivedAs: { id: 'pikachualolabias', name: 'Pikachu-Alola' } });
        const before = structuredClone(entry);
        const offer = ownOffer(entry);
        expect(offer).toEqual({
            species: 'Pikachu',
            from: 'own',
            shiny: true,
            own: { id: 'mine-1', moves: MOVES, nickname: 'Volt', look: 1, arrivedAs: { id: 'pikachualolabias', name: 'Pikachu-Alola' } },
        });
        offer.own!.moves[0] = 'Tackle';
        offer.own!.arrivedAs!.name = 'x';
        expect(entry).toEqual(before);
    });

    it('takes nothing else: no level, item, IQ or vitamins', () => {
        const entry = { ...mine('Pikachu'), level: 88, heldItem: 'choice_band', iq: 900, statBoosts: { atk: 9 }, forme: 'Gmax' };
        expect(ownOffer(entry)).toEqual({ species: 'Pikachu', from: 'own', own: { id: 'mine-1', moves: MOVES } });
    });

    it('keeps a Spinda the spots it is painted with today, seeded or derived from its id', () => {
        expect(ownOffer(mine('Spinda', { spotSeed: 77 })).own!.spotSeed).toBe(77);
        expect(ownOffer(mine('Spinda')).own!.spotSeed).toBeGreaterThan(0);
        expect(ownOffer(mine('Pikachu', { spotSeed: 77 })).own).not.toHaveProperty('spotSeed');
        const female = ownOffer(mine('Pikachu', { gender: 'F' })).own!;
        expect(female.gender).toBe('F');
        expect(isOwnCopy(female)).toBe(true);
        expect(isOwnCopy({ ...female, gender: 'X' })).toBe(false);
    });

    it('always writes a copy that reads back, whatever an edited save holds', () => {
        const entry = mine('Pikachu', {
            moves: ['Tackle', 'tackle', 'Not A Move', 'Growl', 'Tail Whip', 'Quick Attack', 'Thunder Shock'],
            nickname: 'x'.repeat(500),
            look: 99,
            spotSeed: -1,
            arrivedAs: { id: '', name: 'x' },
        });
        const { own: copy } = ownOffer(entry);
        expect(copy).toEqual({ id: 'mine-1', moves: ['Tackle', 'Growl', 'Tail Whip', 'Quick Attack'] });
        expect(isOwnCopy(JSON.parse(JSON.stringify(copy)))).toBe(true);
    });
});

describe('an own member in the army', () => {
    const bank = shippedBank();

    it('fights at the army\'s level with the same moves in every bout, a species the bank never fields included', () => {
        expect(bankFields(bank, 'Lechonk')).toBe(false);
        for (let bout = 0; bout < C.bouts; bout++) {
            expect(armyFighters(bank, [own('Lechonk')], bout)).toEqual([{ species: 'Lechonk', level: armyLevelFor(bout), moves: MOVES, looks: { id: 'mine-1' } }]);
            // One the bank does field keeps its own moves too, and the rest of the army the bank's.
            const [pikachu, eevee] = armyFighters(bank, [own('Pikachu'), { species: 'Eevee', from: 'recruit' }], bout);
            expect(pikachu!.moves).toEqual(MOVES);
            expect(eevee!.moves).toEqual(armyMoves(bank, 'Eevee', bout));
        }
    });

    it('hands the sim its own list of moves, never the receipt\'s', () => {
        const member = own('Pikachu');
        armyFighters(bank, [member], 0)[0]!.moves.pop();
        expect(member.own!.moves).toEqual(MOVES);
    });

    it('brings its looks to the fighter, a copy of the receipt\'s, and nobody else has any', () => {
        const patch = { look: 1, arrivedAs: { id: 'pikachualolabias', name: 'Pikachu-Alola' }, nickname: 'Volt' };
        const member = ownOffer(mine('Pikachu', patch));
        const [pikachu, eevee] = armyFighters(bank, [member, { species: 'Eevee', from: 'recruit' }], 0);
        expect(pikachu!.looks).toEqual({ id: 'mine-1', look: 1, arrivedAs: patch.arrivedAs });
        expect(pikachu!.looks!.arrivedAs).not.toBe(member.own!.arrivedAs);
        expect(eevee).not.toHaveProperty('looks');
        expect(armyFighters(bank, [ownOffer(mine('Spinda', { spotSeed: 77 }))], 0)[0]!.looks).toEqual({ id: 'mine-1', spotSeed: 77 });
    });

    it('puts the looks on the body, and the bout plays out the same with and without them', () => {
        const bout = (red: ColosseumFighterSpec, seed: number) => {
            const matchup: ColosseumMatchup = {
                id: 'spec',
                bout: 0,
                archetype: 'spec',
                red: [red],
                blue: [{ species: 'Eevee', level: red.level, moves: ['Tackle', 'Bite', 'Sand Attack', 'Quick Attack'] }],
                pit: { w: 16, h: 10 },
            };
            const sim = new ColosseumSim(matchup, { seed, record: true });
            const looks = sim.entities.map(e => e.looks);
            const events: ColosseumEvent[] = [];
            while (!sim.result) events.push(...sim.step());
            return { looks, events };
        };
        const [dressed] = armyFighters(bank, [ownOffer(mine('Spinda', { spotSeed: 77, look: 1, arrivedAs: { id: 'a', name: 'A' } }))], 0);
        const { looks: _looks, ...plain } = dressed!;
        for (let seed = 1; seed <= 5; seed++) {
            const a = bout(dressed!, seed);
            const b = bout(plain, seed);
            expect(a.looks).toEqual([dressed!.looks, undefined]);
            expect(b.looks).toEqual([undefined, undefined]);
            expect(a.events.length).toBeGreaterThan(1);
            expect(a.events).toEqual(b.events);
        }
    });

    it('is valid with its copy, and a copy is valid on nobody else', () => {
        expect(validArmy([own('Pikachu')], 0)).toBe(true);
        expect(validArmy([{ species: 'Pikachu', from: 'own' }], 0)).toBe(false);
        expect(validArmy([{ ...own('Pikachu'), from: 'starter' }], 0)).toBe(false);
    });
});

describe('the pit\'s move rules, out of the offline generator', () => {
    it('are the same function there', () => {
        expect(generator.pitMoveUsable).toBe(pitMoveUsable);
    });

    it('know a move of any generation, and no made-up one', () => {
        expect(['Tackle', 'Cut', 'Tera Blast'].every(pitMoveKnown)).toBe(true);
        expect(pitMoveKnown('Not A Move')).toBe(false);
        expect(pitMoveDamages('Growl')).toBe(false);
    });
});
