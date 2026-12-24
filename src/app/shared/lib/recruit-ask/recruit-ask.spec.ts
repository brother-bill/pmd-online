import { describe, expect, it } from 'vitest';

import { pmdRunStateSchema } from '../../../core/services/database/database.schema';
import { SPOT_SEED_MAX } from '../sprites/spinda-spots/spot-pattern';
import {
    RECRUIT_ASK_MOVES_MAX,
    RUN_RECRUIT_ASKS_MAX,
    recruitAsksOf,
    withRecruitAsk,
    withoutRecruitAsk,
    type PmdRecruitAsk,
} from './recruit-ask';

const ask = (over: Partial<PmdRecruitAsk> = {}): PmdRecruitAsk => ({
    species: 'Zubat', level: 7, moves: ['Absorb'], floor: 3, draw: 4, x: 5, y: 6, ...over,
});

describe('recruit-ask', () => {
    it('lists a shiny once, tells floors and draws apart, and takes off only the one answered', () => {
        const two = withRecruitAsk(withRecruitAsk([], ask()), ask({ floor: 4 }));
        expect(withRecruitAsk(two, ask({ level: 9 }))).toEqual(two);
        expect(withoutRecruitAsk(two, { floor: 3, draw: 4 })).toEqual([ask({ floor: 4 })]);
        expect(withoutRecruitAsk(two, { floor: 3, draw: 5 })).toEqual(two);
    });

    it('holds no more than the parked row stores, by the bounds the schema writes out', () => {
        const full = Array.from({ length: RUN_RECRUIT_ASKS_MAX }, (_, draw) => ask({ draw }));
        expect(withRecruitAsk(full, ask({ draw: 99 }))).toEqual(full);
        const { maxItems, items } = pmdRunStateSchema.properties.recruitAsks;
        expect(maxItems).toBe(RUN_RECRUIT_ASKS_MAX);
        expect(items.properties.moves.maxItems).toBe(RECRUIT_ASK_MOVES_MAX);
        expect(items.properties.spotSeed.maximum).toBe(SPOT_SEED_MAX);
    });

    it('reads back what was written, and leaves out an entry that does not read', () => {
        const spinda = ask({ species: 'Spinda', draw: 8, spotSeed: 77 });
        const bad = [null, {}, ask({ level: 0 }), ask({ level: 101 }), ask({ x: -1 }), ask({ draw: 1.5 }), ask({ species: '' }), { ...ask(), moves: 'Absorb' }];
        expect(recruitAsksOf([...bad, ask(), spinda, ask()])).toEqual([ask(), spinda]);
        expect(recruitAsksOf([{ ...ask(), spotSeed: 0, extra: true }])).toEqual([ask()]);
        for (const none of [undefined, 'x', [], bad]) expect(recruitAsksOf(none)).toBeUndefined();
    });
});
