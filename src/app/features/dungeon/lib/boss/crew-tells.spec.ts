import { describe, expect, it } from 'vitest';
import { CrewTells, crewSpares } from './crew-tells';
import { RASCAL_CHASE_ID, SABLEYE_BRAG_KEYS, STORY_RUNS, ZANGOOSE_SORRY_KEYS, type CrewTell } from '../../../story/config/story-runs.config';
import type { CombatResult } from '../turn-system/combat-result';
import en from '../../../../../../public/i18n/en.json';
import es from '../../../../../../public/i18n/es.json';
import ja from '../../../../../../public/i18n/ja.json';

const hit = (targetId: string, damage = 7): CombatResult => ({ hit: true, damage, messages: [], targetDefeated: false, targetId });
const miss = (targetId: string): CombatResult => ({ hit: false, damage: 0, messages: [], targetDefeated: false, targetId });
const team = (id: string) => id === 'player' || id === 'ally-1';

function tells(entries: [string, CrewTell][]): CrewTells {
    return new CrewTells(new Map(entries));
}

describe("Team Rascal's crew (doc 68 §2.4, #6489)", () => {
    const crew = STORY_RUNS[RASCAL_CHASE_ID].crew;

    it('Sableye brags, Zangoose apologizes, Nib spares the Partner', () => {
        expect(crew.map(member => [member.species, member.tell?.kind])).toEqual([
            ['Sableye', 'after-hit'],
            ['Zangoose', 'after-hit'],
            ['Shuppet', 'spares-partner'],
        ]);
    });

    it('every line is in all three packs', () => {
        const lookup = (pack: unknown, key: string) =>
            key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
        for (const key of [...ZANGOOSE_SORRY_KEYS, ...SABLEYE_BRAG_KEYS]) {
            for (const [name, pack] of [['en', en], ['es', es], ['ja', ja]] as const) {
                const line = lookup(pack, key);
                expect(typeof line, `${name} ${key}`).toBe('string');
                expect(line as string, `${name} ${key}`).toContain('{{name}}');
            }
        }
    });
});

describe('CrewTells', () => {
    it('says a line after every strike that lands on the team, in turn', () => {
        const crew = tells([['boss-1', { kind: 'after-hit', keys: ['a', 'b'] }]]);
        expect(crew.afterStrike('boss-1', [hit('player')], team)).toBe('a');
        expect(crew.afterStrike('boss-1', [hit('ally-1')], team)).toBe('b');
        expect(crew.afterStrike('boss-1', [hit('player')], team)).toBe('a');
    });

    it('one strike that lands on several targets is one line', () => {
        const crew = tells([['boss-1', { kind: 'after-hit', keys: ['a', 'b'] }]]);
        expect(crew.afterStrike('boss-1', [hit('player'), hit('ally-1')], team)).toBe('a');
        expect(crew.afterStrike('boss-1', [hit('player')], team)).toBe('b');
    });

    it('a miss, a zero-damage hit or a hit on its own side says nothing, and spends no line', () => {
        const crew = tells([['boss-1', { kind: 'after-hit', keys: ['a', 'b'] }]]);
        expect(crew.afterStrike('boss-1', [miss('player')], team)).toBeNull();
        expect(crew.afterStrike('boss-1', [hit('player', 0)], team)).toBeNull();
        expect(crew.afterStrike('boss-1', [hit('boss-0')], team)).toBeNull();
        expect(crew.afterStrike('boss-1', [], team)).toBeNull();
        expect(crew.afterStrike('boss-1', [hit('player')], team)).toBe('a');
    });

    it('each member keeps its own count, and a member with no after-hit tell says nothing', () => {
        const crew = tells([
            ['boss-0', { kind: 'after-hit', keys: ['brag-1', 'brag-2'] }],
            ['boss-1', { kind: 'after-hit', keys: ['sorry-1', 'sorry-2'] }],
            ['boss-2', { kind: 'spares-partner' }],
        ]);
        expect(crew.speaks).toBe(true);
        expect(crew.afterStrike('boss-1', [hit('player')], team)).toBe('sorry-1');
        expect(crew.afterStrike('boss-0', [hit('player')], team)).toBe('brag-1');
        expect(crew.afterStrike('boss-1', [hit('player')], team)).toBe('sorry-2');
        expect(crew.afterStrike('boss-2', [hit('player')], team)).toBeNull();
        expect(crew.afterStrike('enemy-9', [hit('player')], team)).toBeNull();
    });

    it('a crew with no after-hit tell does not speak at all', () => {
        expect(tells([['boss-2', { kind: 'spares-partner' }]]).speaks).toBe(false);
    });
});

describe('crewSpares', () => {
    it("is the Partner's id for a spares-partner tell", () => {
        expect([...crewSpares({ kind: 'spares-partner' }, 'ally-1') ?? []]).toEqual(['ally-1']);
    });

    it('is nothing with no Partner on the floor, or for any other tell', () => {
        expect(crewSpares({ kind: 'spares-partner' }, null)).toBeUndefined();
        expect(crewSpares({ kind: 'after-hit', keys: ['a'] }, 'ally-1')).toBeUndefined();
        expect(crewSpares(undefined, 'ally-1')).toBeUndefined();
    });
});
