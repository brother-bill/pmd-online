import { moveDetails, pmdGenerations } from '../../lib/pokemon-data';
import { uiFontAdvances } from '../../../../testing/ui-font-metrics';
it('probe', () => {
    const adv = uiFontAdvances();
    const w = (s: string, px: number) => [...s].reduce((a, c) => a + (adv.get(c.codePointAt(0)!) ?? 1), 0) * px;
    const inner = 598 - (12 + 27 + 8) - 16;
    const px = 11 * 3;
    const lens: number[] = [];
    for (const m of pmdGenerations.get(9).moves) {
        const d = moveDetails(m.name);
        lens.push(w(d.description ?? '', px) / inner);
    }
    lens.sort((a, b) => a - b);
    const q = (p: number) => lens[Math.floor(p * (lens.length - 1))].toFixed(2);
    console.log('inner', inner, 'n', lens.length, 'p50', q(0.5), 'p90', q(0.9), 'p99', q(0.99), 'max', q(1));
    console.log('lines>1', lens.filter(l => l > 1).length, 'lines>2', lens.filter(l => l > 2).length, '>3', lens.filter(l => l > 3).length);
    console.log('rank', w('Rank 3 (120 / 200): Power 66 (+6), Accuracy 95 (+5), PP 14 (+2)', px) / inner);
    console.log('stats', w('Power 60  Accuracy 100%  Range Line 10 tiles  PP 12/12', px) / inner);
});
