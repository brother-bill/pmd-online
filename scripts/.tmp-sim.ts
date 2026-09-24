import { REACTION_MODELS, parityTable, formatParityTable } from '../src/testing/fishing-reel-sim';
const tiers = ['junk','common','uncommon','rare','veryRare','legendary'] as const;
const scale = Number(process.env.SCALE ?? 1);
for (const m of REACTION_MODELS) console.log(formatParityTable(m, parityTable(m, tiers, Number(process.env.N ?? 400), { patient: false, timingWindowScale: scale })) + '\n');
