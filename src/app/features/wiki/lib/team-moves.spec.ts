import { BALANCE } from '../../../shared/config/balance.config';
import { eggMovesFor, relearnableMoves, teachMoveFromTm } from '../../dungeon/lib/progression/move-learn';
import { tmMoves, tmTutorMoves } from '../../town/lib/tm-tutor';
import { moveFacts } from './move-facts';
import type { LearnWay } from './move-filter';
import { asksTeam, filterTeamMoves, MY_TEAM, teamMemberValue, teamMoves, type TeamLearner, type TeamMember } from './team-moves';

const member = (id: string, species: string, level: number, moves: string[] = []): TeamMember =>
    ({ id, species, name: species, level, moves });

/** A base form, an evolved one with a move learned on evolving, two forms, and one that learns no TM. */
const TEAM = [
    member('char', 'Charmander', 12, ['Scratch', 'Ember', 'Flamethrower']),
    member('venu', 'Venusaur', 40, ['Vine Whip']),
    member('kyurem', 'Kyurem-Black', 50, []),
    member('rotom', 'Rotom-Wash', 30, ['Thunder Shock']),
    member('ditto', 'Ditto', 100, ['Transform']),
];

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort();
const SILVER = BALANCE.eggMoveRankTier;

async function namesFor(who: TeamMember, how: LearnWay | '' = ''): Promise<string[]> {
    return sorted(filterTeamMoves(moveFacts(), await teamMoves(TEAM, SILVER), teamMemberValue(who), how).map(move => move.name));
}
async function learner(who: TeamMember, move: string): Promise<TeamLearner | undefined> {
    const team = await teamMoves(TEAM, SILVER);
    return team.learners.get(move.toLowerCase().replace(/[^a-z]/g, ''))?.find(entry => entry.member === who);
}

describe('what the team can learn', () => {
    it('is the TM’s own answer, for every TM and every member', async () => {
        for (const who of TEAM) {
            const outcomes = await Promise.all(tmMoves().map(async move =>
                [move, (await teachMoveFromTm({ speciesName: who.species, moves: who.moves }, move, async () => who.moves[0])).kind] as const));
            expect(await namesFor(who, 'tm'), who.species)
                .toEqual(sorted(outcomes.filter(([, kind]) => kind === 'learned' || kind === 'kept').map(([move]) => move)));
        }
    });

    it('is every row Electivire would teach, on each of his pages, less what is known', async () => {
        for (const who of TEAM) {
            const teaches = (stock: readonly string[]) => sorted(stock.filter(move => !who.moves.includes(move)));
            const team = await teamMoves(TEAM, SILVER);
            const mine = (wanted: (entry: TeamLearner) => boolean) => sorted(moveFacts()
                .filter(move => team.learners.get(move.id)?.some(entry => entry.member === who && wanted(entry)))
                .map(move => move.name));
            expect(mine(entry => entry.relearn), who.species).toEqual(teaches(await relearnableMoves(who.species, who.level)));
            expect(mine(entry => entry.tm), who.species).toEqual(teaches(await tmTutorMoves(who.species)));
            expect(mine(entry => entry.egg), who.species).toEqual(teaches(eggMovesFor(who.species)));
            expect(mine(entry => entry.knows), who.species).toEqual(sorted(who.moves));
        }
    });

    it('tells a level still ahead from one that has passed', async () => {
        const [char, venu] = TEAM;
        const ahead = (await learner(char, 'Fire Spin'))!;
        expect(ahead.relearn).toBe(false);
        expect(ahead.levels.length).toBeGreaterThan(0);
        expect(ahead.levels.every(level => level > char.level)).toBe(true);
        // Learned on evolving, which this one has done.
        expect(await learner(venu, 'Petal Blizzard')).toMatchObject({ relearn: true, levels: [] });
    });

    it('leaves a known move out of every filter, also one its species no longer lists', async () => {
        const known = member('old', 'Magikarp', 5, ['Splash', 'Dragon Rage']);
        const team = await teamMoves([known], SILVER);
        for (const id of ['splash', 'dragonrage']) expect(team.learners.get(id)).toMatchObject([{ knows: true }]);
        const names = filterTeamMoves(moveFacts(), team, MY_TEAM, '').map(move => move.name);
        expect(names).toContain('Tackle');
        expect(names).not.toContain('Splash');
        expect(names).not.toContain('Dragon Rage');
    });

    it('gives the whole team what any of its members can learn', async () => {
        const team = await teamMoves(TEAM, SILVER);
        const all = await Promise.all(TEAM.map(who => namesFor(who)));
        expect(sorted(filterTeamMoves(moveFacts(), team, MY_TEAM, '').map(move => move.name))).toEqual(sorted(all.flat()));
        // Charmander knows it, and nobody's knowing it hides it from the rest.
        expect(all[0]).not.toContain('Flamethrower');
    });

    it('marks the egg page locked below its rank, and drops a page that is off', async () => {
        expect((await teamMoves(TEAM, SILVER - 1)).eggPageLocked).toBe(true);
        expect((await teamMoves(TEAM, SILVER)).eggPageLocked).toBe(false);
        const balance = BALANCE as { moveRelearnerEnabled: boolean; eggMovesEnabled: boolean };
        balance.moveRelearnerEnabled = balance.eggMovesEnabled = false;
        try {
            const every = [...(await teamMoves(TEAM, SILVER)).learners.values()].flat();
            expect(every.some(entry => entry.relearn || entry.egg)).toBe(false);
            expect(every.some(entry => entry.tm)).toBe(true);
        } finally {
            balance.moveRelearnerEnabled = balance.eggMovesEnabled = true;
        }
    });

    it('knows its own filter values from a species', () => {
        expect(asksTeam(MY_TEAM)).toBe(true);
        expect(asksTeam(teamMemberValue(TEAM[0]))).toBe(true);
        for (const species of ['', 'Charmander', 'Type: Null']) expect(asksTeam(species)).toBe(false);
    });
});
