/**
 * The personality quiz's nature spread at each length (owner 2026-12-02,
 * the Standard / Long choice): many seeded sittings by a random player and
 * by a consistent player of each nature (`quiz-simulation.ts`), printed as
 * one Markdown table. Offline, deterministic (fixed seeds), a few seconds.
 *
 * Run (from apps/pmd-online):
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/quiz-length-table.ts [sittings]
 */

import { QUIZ_LENGTHS, QUIZ_NATURES, quizQuestionCount } from '../src/app/features/story/scenes/personality-quiz/quiz-sitting.ts';
import { natureSpread } from '../src/app/features/story/scenes/personality-quiz/quiz-simulation.ts';

const SITTINGS = Number(process.argv[2] ?? 20_000);
const RANDOM_SEED = 0x5eed;
const CONSISTENT_SEED = 0xc0de;

function percent(count: number): string {
    return `${((100 * count) / SITTINGS).toFixed(1)}%`;
}

function main(): void {
    const random = Object.fromEntries(
        QUIZ_LENGTHS.map(length => [length, natureSpread(length, { kind: 'random' }, SITTINGS, RANDOM_SEED)]),
    );
    const lengths = QUIZ_LENGTHS.map(length => `${length} (${quizQuestionCount(length)})`);
    console.log(`${SITTINGS} sittings per cell.\n`);
    console.log(
        `| Nature | ${lengths.map(l => `random, ${l}`).join(' | ')} | ${lengths
            .map(l => `consistent, ${l}`)
            .join(' | ')} |`,
    );
    console.log(`|---|${QUIZ_LENGTHS.map(() => '---:|').join('')}${QUIZ_LENGTHS.map(() => '---:|').join('')}`);
    const hitTotals = Object.fromEntries(QUIZ_LENGTHS.map(length => [length, 0]));
    for (const nature of QUIZ_NATURES) {
        const hits = QUIZ_LENGTHS.map(length => {
            const spread = natureSpread(length, { kind: 'consistent', nature }, SITTINGS, CONSISTENT_SEED);
            hitTotals[length] += spread[nature];
            return percent(spread[nature]);
        });
        const shares = QUIZ_LENGTHS.map(length => percent(random[length][nature]));
        console.log(`| ${nature} | ${shares.join(' | ')} | ${hits.join(' | ')} |`);
    }
    const means = QUIZ_LENGTHS.map(length => percent(hitTotals[length] / QUIZ_NATURES.length));
    console.log(`| mean | ${QUIZ_LENGTHS.map(() => '6.25%').join(' | ')} | ${means.join(' | ')} |`);
}

main();
