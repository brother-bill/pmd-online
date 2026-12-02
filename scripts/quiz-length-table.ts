/**
 * The personality quiz's fairness tables (owner 2026-12-02: "make sure all
 * starter pokemon are correctly and fairly available"). Many seeded sittings
 * per length (`quiz-simulation.ts`), printed as two Markdown tables:
 *
 * 1. Each nature's share of random players, Standard and Long, with the
 *    game's balanced draw and with the old uniform draw beside it, and how
 *    often a player answering as that nature is named it.
 * 2. Each starter's availability: the share of random players whose verdict
 *    offers it (they then choose it or its pair-mate).
 *
 * A tent retake is the same sitting (`PersonalityQuizScene.startSitting` and
 * `processQuizResults`, whatever `returnTo` is), so its row is the first
 * run's; `onboarding-resume.spec.ts` drives the real scene through retakes.
 *
 * Offline, deterministic (fixed seeds). Run (from apps/pmd-online):
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/quiz-length-table.ts [sittings]
 */

import { QUIZ_LENGTHS, QUIZ_NATURES, quizQuestionCount } from '../src/app/features/story/scenes/personality-quiz/quiz-sitting.ts';
import {
    QUIZ_HERO_SPECIES,
    natureSpread,
    naturesOffering,
    speciesAvailability,
} from '../src/app/features/story/scenes/personality-quiz/quiz-simulation.ts';

const SITTINGS = Number(process.argv[2] ?? 20_000);
const RANDOM_SEED = 0x5eed;
const CONSISTENT_SEED = 0xc0de;
const EVEN = 1 / QUIZ_NATURES.length;

function percent(share: number): string {
    return `${(100 * share).toFixed(1)}%`;
}

function ratio(share: number, even: number): string {
    return `${(share / even).toFixed(2)}x`;
}

function main(): void {
    const balanced = Object.fromEntries(
        QUIZ_LENGTHS.map(length => [length, natureSpread(length, { kind: 'random' }, SITTINGS, RANDOM_SEED)]),
    );
    const uniform = Object.fromEntries(
        QUIZ_LENGTHS.map(length => [
            length,
            natureSpread(length, { kind: 'random' }, SITTINGS, RANDOM_SEED, { candidates: 1 }),
        ]),
    );
    const names = QUIZ_LENGTHS.map(length => `${length[0].toUpperCase()}${length.slice(1)} (${quizQuestionCount(length)})`);

    console.log(`${SITTINGS} sittings per cell; even share 1/16 = ${percent(EVEN)}; bar 0.50x-2.00x.\n`);
    console.log('### Each nature, random answers\n');
    console.log(
        `| Nature | ${names.map(n => `${n}, balanced`).join(' | ')} | ${names
            .map(n => `${n}, uniform draw`)
            .join(' | ')} | ${names.map(n => `${n}, answering as it`).join(' | ')} |`,
    );
    console.log(`|---|${QUIZ_LENGTHS.map(() => '---:|').join('').repeat(3)}`);
    const extremes = Object.fromEntries(QUIZ_LENGTHS.map(length => [length, { min: Infinity, max: 0 }]));
    for (const nature of QUIZ_NATURES) {
        const shares = QUIZ_LENGTHS.map(length => {
            const share = balanced[length][nature] / SITTINGS;
            extremes[length].min = Math.min(extremes[length].min, share);
            extremes[length].max = Math.max(extremes[length].max, share);
            return `${percent(share)} (${ratio(share, EVEN)})`;
        });
        const before = QUIZ_LENGTHS.map(length => {
            const share = uniform[length][nature] / SITTINGS;
            return `${percent(share)} (${ratio(share, EVEN)})`;
        });
        const hits = QUIZ_LENGTHS.map(length => {
            const spread = natureSpread(length, { kind: 'consistent', nature }, SITTINGS, CONSISTENT_SEED);
            return percent(spread[nature] / SITTINGS);
        });
        console.log(`| ${nature} | ${shares.join(' | ')} | ${before.join(' | ')} | ${hits.join(' | ')} |`);
    }
    console.log(
        `| min-max | ${QUIZ_LENGTHS.map(length => `${ratio(extremes[length].min, EVEN)}-${ratio(extremes[length].max, EVEN)}`).join(' | ')} | | | | |`,
    );

    console.log('\n### Each starter, share of random players offered it\n');
    console.log(`| Species | Natures | Even | ${names.join(' | ')} |`);
    console.log(`|---|---|---:|${QUIZ_LENGTHS.map(() => '---:|').join('')}`);
    const available = Object.fromEntries(QUIZ_LENGTHS.map(length => [length, speciesAvailability(balanced[length])]));
    for (const species of QUIZ_HERO_SPECIES) {
        const natures = naturesOffering(species);
        const even = natures.length * EVEN;
        const cells = QUIZ_LENGTHS.map(length => `${percent(available[length][species])} (${ratio(available[length][species], even)})`);
        console.log(`| ${species} | ${natures.join(', ')} | ${percent(even)} | ${cells.join(' | ')} |`);
    }
}

main();
