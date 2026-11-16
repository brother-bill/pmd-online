import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseColosseumBank, type ColosseumBank } from '../../app/features/colosseum/lib/colosseum-bank';

let cached: ColosseumBank | null = null;

/**
 * The bank the build ships (`public/colosseum/bank.v<simVersion>.json`),
 * parsed as the client parses it, for the v2 run core's specs. Exactly one
 * ships; `colosseum-bank.spec.ts` pins that it is this build's fingerprint.
 */
export function shippedBank(): ColosseumBank {
    if (cached) return cached;
    const dir = join(process.cwd(), 'public/colosseum');
    const files = readdirSync(dir).filter(f => /^bank\.v[0-9a-f]+\.json$/.test(f));
    if (files.length !== 1) throw new Error(`expected one shipped bank, found ${files.length}`);
    const bank = parseColosseumBank(JSON.parse(readFileSync(join(dir, files[0]!), 'utf8')));
    if (!bank) throw new Error('the shipped bank does not parse');
    return (cached = bank);
}
