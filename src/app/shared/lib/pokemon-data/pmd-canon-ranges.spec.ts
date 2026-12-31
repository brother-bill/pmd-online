import { CANON_MOVE_RANGES, getCanonMoveRange } from './pmd-canon-ranges';
import { PMD_MOVE_DATA } from './pmd-move-data.generated';
import { getPMDMove, classifyMove, pmdGenerations } from './pmd-move-adapter';

/**
 * The canon range table (wiki transcription) must stay aligned with the dex
 * and the adapter's resolution order (override → canon → classifier).
 */
describe('canon PMD move ranges', () => {
    it('every canon id resolves to a real dex move (any generation)', () => {
        // Same walk-back getPMDMove uses: latest gen first, then older gens
        // (Cut is 'Unobtainable' in gen 9 but real in gen 8)
        const resolves = (id: string) => {
            for (let g = 9; g >= 3; g--) {
                if (pmdGenerations.get(g).moves.get(id)) return true;
            }
            return false;
        };
        const missing = Object.keys(CANON_MOVE_RANGES).filter(id => !resolves(id));
        expect(missing, `unresolvable canon ids: ${missing.join(', ')}`).toEqual([]);
    });

    it('classic identities survive adaptation (canon beats the classifier)', () => {
        // Thunderbolt is an adjacent burst in classic PMD, not a beam
        expect(getPMDMove('Thunderbolt').range).toBe('around-1');
        expect(getPMDMove('Dark Pulse').range).toBe('around-1');
        // Ember is a corner-cutting front spit
        const ember = getPMDMove('Ember');
        expect(ember.range).toBe('front-1');
        expect(ember.cutsCorners).toBe(true);
        // Flamethrower is a 10-tile line
        expect(getPMDMove('Flamethrower').range).toBe('front-10');
        // Dashes reach 2 tiles; their row does not cut corners (EoS's
        // RANGE_FRONT_2), so the AI keeps the corner rule. Used, they pass
        // one anyway (range-resolver-corners.spec.ts).
        const quick = getPMDMove('Quick Attack');
        expect(quick.range).toBe('front-2');
        expect(quick.cutsCorners).toBe(false);
        // Bonemerang pierces
        expect(getPMDMove('Bonemerang').range).toBe('front-10-piercing');
    });

    it('team moves carry the party/allies-only distinction', () => {
        const agility = getPMDMove('Agility');
        expect(agility.range).toBe('room');
        expect(agility.target).toBe('party'); // includes the user
        const helpingHand = getPMDMove('Helping Hand');
        expect(helpingHand.target).toBe('allies-only'); // excludes the user
        // Earthquake hits everything except the user
        const earthquake = getPMDMove('Earthquake');
        expect(earthquake.range).toBe('room');
        expect(earthquake.target).toBe('all');
    });

    it('explicit game overrides still beat canon (deliberate deviations)', () => {
        // Imprison: Gates to Infinity's row is the whole floor, the override
        // holds it to its Explorers reach, the enemy in front
        expect(CANON_MOVE_RANGES['imprison'].range).toBe('floor');
        expect(getPMDMove('Imprison').range).toBe('front-1');
    });

    describe('every Explorers of Sky move plays its Explorers row (Bulbapedia, read 2026-12-05)', () => {
        it('has a canon row, so the classifier never answers for one', () => {
            const missing = Object.keys(PMD_MOVE_DATA).filter(id => !(id in CANON_MOVE_RANGES));
            expect(missing).toEqual([]);
            // Vital Throw's is the user: a stance, not a strike (doc 83 §3.15).
            expect(CANON_MOVE_RANGES['vitalthrow'].range).toBe('self');
        });

        it.each([
            // Range rows the overrides used to change, each an EoS move
            ['Rock Slide', 'front-1', false],
            ['Thunder Wave', 'front-1', false],
            ['Toxic', 'front-1', false],
            ['Confuse Ray', 'front-1', false],
            ['Will-O-Wisp', 'front-1', true],
            ['Solar Beam', 'front-1', true],
            ['Roar', 'front-1', false],
            ['Whirlwind', 'front-1', false],
            // Throws the foe in front (`resolveFling`), not the later games' fan
            ['Fling', 'front-1', false],
            // EoS moves the wiki's range list leaves out (its default row),
            // which the classifier used to send down a line or round the room
            ['Air Slash', 'front-1', false],
            // Its Bulbapedia row cuts corners; the game's own data does not (2026-12-30)
            ['Dream Eater', 'front-1', false],
            // Three strikes in random directions there; no game cuts corners
            ['Thrash', 'front-1', false],
            // EoS's corner-cutting 2-tile range (0x90): it only changes the AI's aim
            ['Ice Shard', 'front-2', true],
            ['Extrasensory', 'front-1', false],
            ['Giga Drain', 'front-1', false],
            ['Magma Storm', 'front-1', false],
            ['Petal Dance', 'front-1', false],
            ['Psychic', 'front-1', false],
            ['Thunder', 'front-1', false],
            ['Captivate', 'front-1', false],
            ['Cotton Spore', 'front-1', false],
            ['Leer', 'front-1', false],
            ['Poison Gas', 'front-1', false],
            ['Tail Whip', 'front-1', false],
            // A spit the classifier let cut corners: Explorers does not
            ['Bone Club', 'front-1', false],
        ] as const)('%s → %s, cuts corners %s, at the enemy', (name, range, cutsCorners) => {
            const move = getPMDMove(name);
            expect({ range: move.range, target: move.target, cutsCorners: move.cutsCorners }).toEqual({
                range,
                target: 'enemy',
                cutsCorners,
            });
            expect(getCanonMoveRange(name), name).toBeDefined();
        });

        /**
         * Discord pass dec7 (owner 2026-12-06: "check Baby-Doll Eyes vs Growl
         * against the EoS range table"). Growl is Explorers of Sky's "all
         * enemies in the room". Baby-Doll Eyes came in generation 6, so EoS
         * has no row for it, and it is the tile in front, as in Super (the
         * owner's choice since 2026-12-31, `pmd-chosen-ranges.ts`).
         * The two differing is not a transcription slip, and the move
         * tutor's details panel says each one's range before it is paid for.
         */
        it('Growl hits the room (its EoS row); Baby-Doll Eyes, which EoS never had, the tile in front', () => {
            expect(getCanonMoveRange('Growl')).toEqual({ range: 'room', target: 'enemy', cutsCorners: true });
            const growl = getPMDMove('Growl');
            expect({ range: growl.range, target: growl.target }).toEqual({ range: 'room', target: 'enemy' });

            expect(PMD_MOVE_DATA).not.toHaveProperty('babydolleyes');
            expect(getCanonMoveRange('Baby-Doll Eyes')).toBeUndefined();
            const eyes = getPMDMove('Baby-Doll Eyes');
            expect({ range: eyes.range, target: eyes.target }).toEqual({ range: 'front-1', target: 'enemy' });
        });

        it('keeps Perish Song on the floor, aimed at the foes (EoS; the Perish Song ticket, #2229)', () => {
            const song = getPMDMove('Perish Song');
            expect(song.range).toBe('floor');
            expect(song.target).toBe('enemy');
        });
    });

    it('animation types follow the resolved range', () => {
        // A special-category front-tile move is a shot, not a lunge
        expect(getPMDMove('Ember').animationType).toBe('projectile');
        expect(getPMDMove('Tackle').animationType).toBe('melee');
        expect(getPMDMove('Blizzard').animationType).toBe('special');
    });

    describe('classifier for moves PMD never shipped', () => {
        const gen = pmdGenerations.get(9);

        it('contact physical → melee front-1', () => {
            const move = gen.moves.get('ragingbull')!;
            expect(classifyMove(move)).toEqual({
                range: 'front-1',
                target: 'enemy',
                cutsCorners: false,
            });
        });

        it('weak special → front spit with corner cutting', () => {
            // Twin Beam: gen 9, special, 40 BP — Ember family
            const move = gen.moves.get('twinbeam')!;
            expect(classifyMove(move)).toEqual({
                range: 'front-1',
                target: 'enemy',
                cutsCorners: true,
            });
        });

        it('strong special → 10-tile line', () => {
            // Armor Cannon: gen 9, special, 120 BP — Flamethrower family
            const move = gen.moves.get('armorcannon')!;
            expect(classifyMove(move)).toEqual({
                range: 'front-10',
                target: 'enemy',
                cutsCorners: true,
            });
        });

        it('damaging sound → around-1 burst (Bug Buzz family)', () => {
            // Torch Song carries the sound flag, so it bursts instead of beaming
            const move = gen.moves.get('torchsong')!;
            expect(classifyMove(move).range).toBe('around-1');
        });

        it('priority damaging → front-2 dash, physical and special (doc 83 §4.2)', () => {
            // Jet Punch: gen 9, physical, priority +1 — Quick Attack family
            expect(classifyMove(gen.moves.get('jetpunch')!).range).toBe('front-2');
            // Thunderclap: gen 9, special, priority +1 — was a 10-tile line
            expect(getPMDMove('Thunderclap').range).toBe('front-2');
        });

        it('field status → floor; team status → room party', () => {
            expect(classifyMove(gen.moves.get('snowscape')!).range).toBe('floor');
            // Aurora Veil: allySide screen
            const veil = classifyMove(gen.moves.get('auroraveil')!);
            expect(veil.range).toBe('room');
            expect(veil.target).toBe('party');
        });
    });
});
