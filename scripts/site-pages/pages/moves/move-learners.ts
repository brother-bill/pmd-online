/**
 * The file behind "Learned by" on `/wiki/moves/` (doc 101 §8, ticket 7): who
 * learns each move here, by level, from a TM or as an egg move. The build
 * writes it as `/static/move-learners.<hash>.json` (`SitePage.data`) and the
 * list's script (`move-filters.ts`) fetches it only when that filter is used.
 *
 * Every answer is `moveLearners`' (`features/wiki/lib/move-facts.ts`), over
 * the Pokémon that have a public page. A TM move is one a TM this game sells
 * teaches, never `canLearnMove` alone, which says yes to moves no TM here has.
 *
 * Who learns a move is kept as positions in `pokemon`, ascending, each but the
 * first as its distance from the one before: a move a whole family learns is
 * then a run of 1s, and the file downloads at 52 KB rather than 68.
 */
import { moveFacts, moveLearners, type MoveLearner } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import type { PageData } from '../../core/page.ts';
import { wikiData } from '../dungeons/wiki-data.ts';

/** Every way to learn a move that the file tells apart, in the order of a row's lists. */
const WAYS: readonly ((learner: MoveLearner) => boolean)[] = [learner => learner.levels.length > 0, learner => learner.tm, learner => learner.egg];

/** One move: its name as the list shows it, then who learns it by level, from a TM and as an egg move. */
export type LearnerRow = [name: string, level: number[], tm: number[], egg: number[]];

/** The file. */
export interface LearnerFile {
    version: 1;
    /** Every Pokémon with a public page, by name, in the pages' order. */
    pokemon: string[];
    moves: LearnerRow[];
}

/** Ascending numbers as their gaps: `[4, 5, 9]` is `[4, 1, 4]`. */
export function toGaps(positions: readonly number[]): number[] {
    return positions.map((position, i) => (i === 0 ? position : position - positions[i - 1]));
}

/** The file's contents. A move no Pokémon here learns is in it, with three empty lists. */
export async function learnerFile(): Promise<LearnerFile> {
    const pokemon = wikiData().species.map(species => species.name);
    const learners = await moveLearners(pokemon);
    const at = new Map(pokemon.map((name, i) => [name, i]));
    const row = (id: string, name: string): LearnerRow => {
        const [level, tm, egg] = WAYS.map(way => toGaps((learners.get(id) ?? []).filter(way).map(learner => at.get(learner.species)!)));
        return [name, level, tm, egg];
    };
    return { version: 1, pokemon, moves: moveFacts().map(move => row(move.id, move.name)) };
}

/** The file as `/wiki/moves/` asks the build for it. */
export const MOVE_LEARNERS: PageData = { name: 'move-learners', json: learnerFile };
