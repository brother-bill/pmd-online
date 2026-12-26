import { describe, expect, it } from 'vitest';
import { chebyshev } from '../../app/shared/lib/grid/grid-util';
import { getPMDMove, MOVE_RANGE_TILES } from '../../app/shared/lib/pokemon-data';
import { parseBoard, runPartnerScenario, type FightView } from './partner-fight-sim';
import { KIT_MOVES, PLACES, runTeamOfThree, summarizeKit, type Kit, type Rule } from './team-of-three';

const place = (id: string) => {
    const found = PLACES.find(p => p.id === id);
    if (!found) throw new Error(`no place ${id}`);
    return found;
};

/** One team over a few seeds. */
async function play(id: string, kits: readonly [Kit, Kit], rule: Rule = 'shipped', seeds = 6) {
    const out = [];
    for (let seed = 1; seed <= seeds; seed++) out.push(await runTeamOfThree(place(id), kits, seed, rule));
    return out;
}

const dealt = (fights: Awaited<ReturnType<typeof play>>) =>
    fights.reduce((s, f) => s + f.partners.reduce((a, p) => a + p.dealt, 0), 0);

describe('team of three', () => {
    it('compares moves that differ in one thing each', () => {
        const [physical, front, line] = (['physical', 'special-front', 'special-line'] as const).map(k => getPMDMove(KIT_MOVES[k]));
        // Hyperspace Hole is a sure hit (0). Nobody here moves a stage, so a
        // 100% move always lands too, and the two are worth the same.
        const lands = (accuracy: number) => (accuracy === 0 ? 100 : accuracy);
        for (const move of [front!, line!]) {
            expect([move.type, move.basePower, lands(move.accuracy)]).toEqual([physical!.type, physical!.basePower, lands(physical!.accuracy)]);
        }
        expect([physical!.category, front!.category, line!.category]).toEqual(['Physical', 'Special', 'Special']);
        expect([physical!.range, front!.range, line!.range]).toEqual(['front-1', 'front-1', 'front-10']);
    });

    it('reads a second partner off the board and starts scattered foes away from the team, the same for every kit', async () => {
        expect(parseBoard(['#####', '#QP@#', '#####']).partner2).toEqual({ x: 1, y: 1 });
        expect(parseBoard(['#####', '#.P@#', '#####']).partner2).toBeNull();
        const starts: string[] = [];
        for (const move of [KIT_MOVES.physical, KIT_MOVES['special-line']]) {
            const body = { species: 'Mew', level: 20, moves: [move] };
            await runPartnerScenario(
                { ...place('room, snipers'), leader: body, partner: body, partner2: body },
                {
                    seed: 3,
                    watch: {
                        start: ({ leader, partners, context }: FightView) => {
                            const foes = context.getAllEnemies!().map(f => f.position);
                            expect(foes).toHaveLength(3);
                            for (const f of foes) for (const t of [leader, ...partners]) expect(chebyshev(f, t.position)).toBeGreaterThanOrEqual(4);
                            starts.push(JSON.stringify(foes));
                        },
                    },
                },
            );
        }
        expect(starts[0]).toBe(starts[1]);
    });

    it('plays the same fight for the same seed, whatever ran before it', async () => {
        const kits = ['physical', 'special-line'] as const;
        const first = await runTeamOfThree(place('room, snipers'), kits, 5);
        await runTeamOfThree(place('room, snipers'), kits, 5, 'line-4');
        expect(MOVE_RANGE_TILES['front-10']).toBe(10);
        await runTeamOfThree(place('room, snipers'), kits, 5, 'gap-prober');
        expect(await runTeamOfThree(place('room, snipers'), kits, 5)).toEqual(first);
    });

    it('finds no difference between a physical and a special move of one reach', async () => {
        const fights = async (kit: Kit) => (await play('room, snipers', [kit, kit])).map(f => ({ ...f, partners: f.partners.map(p => ({ ...p, kit: null })) }));
        expect(await fights('special-front')).toEqual(await fights('physical'));
    });

    it('counts a file in a corridor as blocked, and a line that passes teammates as not', async () => {
        const two = ['special-line', 'special-line'] as const;
        const shipped = await play('corridor, melee foes', two);
        expect(dealt(shipped)).toBe(0);
        const before = summarizeKit('special-line', shipped.flatMap(f => f.partners));
        expect(before.turns.blocked).toBeGreaterThan(0);
        expect(before.neverHit).toBe(1);
        const passing = await play('corridor, melee foes', two, 'gap-prober');
        expect(dealt(passing)).toBeGreaterThan(0);
        const after = summarizeKit('special-line', passing.flatMap(f => f.partners));
        expect(after.turns.blocked).toBe(0);
        // A melee partner has no line to pass: the rule leaves it alone.
        const melee = ['physical', 'physical'] as const;
        expect(await play('corridor, melee foes', melee, 'gap-prober')).toEqual(await play('corridor, melee foes', melee));
    });

    it('each rule under test changes what it is about', async () => {
        const two = ['special-line', 'special-line'] as const;
        // The game's own rule: with the leader standing, a line partner uses
        // its reach and a melee one, which has none, holds.
        const melee = ['physical', 'physical'] as const;
        const held = dealt(await play('room, leader waits', melee));
        expect(dealt(await play('room, leader waits', melee, 'close-in'))).toBeGreaterThan(held);
        expect(dealt(await play('room, leader waits', two))).toBeGreaterThan(held);
    });
});
