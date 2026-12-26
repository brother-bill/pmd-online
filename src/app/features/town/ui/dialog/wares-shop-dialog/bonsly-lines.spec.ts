import { describe, expect, it } from 'vitest';

import { BONSLY_LINES, nextBonslyLine } from './bonsly-lines';

describe('what Bonsly says', () => {
    it('is any line but the last one', () => {
        for (const last of BONSLY_LINES) {
            const said = new Set([0, 0.34, 0.67, 0.999].map(at => nextBonslyLine(last, () => at)));
            expect(said).toEqual(new Set(BONSLY_LINES.filter(line => line !== last)));
        }
        expect(new Set([0, 0.25, 0.5, 0.75].map(at => nextBonslyLine(null, () => at))).size).toBe(BONSLY_LINES.length);
    });
});
