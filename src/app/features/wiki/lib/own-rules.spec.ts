import { enInstant } from '../../../../testing/en-pack';
import { BALANCE } from '../../../shared/config/balance.config';
import { PIT_ENTRY_LEVEL } from '../../../shared/config/pit-config';
import { getMoveMechanics } from '../../../shared/lib/pokemon-data';
import { experienceCatchUp } from '../../../shared/lib/xp-engine/xp-engine';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { pitCopyOf } from '../../dungeon/lib/progression/run-copy';
import type { DungeonEntity } from '../../dungeon/lib/turn-system/entity-types';
import { BLOW_AWAY_MOVES } from '../../dungeon/lib/turn-system/move-support';
import { STATUS_META, curseBeatDamage } from '../../dungeon/lib/turn-system/status-engine';
import { WIKI_SECTIONS } from '../wiki.content';
import type { WikiText } from '../wiki.models';
import { resolveWikiText } from './floor-generation';
import { bossMoveLines, dojoRuleLines, pitRuleLines } from './own-rules';

const words = (lines: readonly WikiText[]): string[] => lines.map(line => resolveWikiText(line, enInstant));
const line = (lines: readonly WikiText[], name: string): string =>
    resolveWikiText(lines.find(({ key }) => key.endsWith(`.${name}`))!, enInstant);
const topic = (section: string, title: string) =>
    WIKI_SECTIONS.find(({ id }) => id === section)!.topics.find(t => t.title === title)!;

describe('the rules of the Pit, the dojo and a boss, for the wiki', () => {
    it('stand under their own titles, each line in words with nothing left to fill', () => {
        for (const [section, title, lines] of [
            ['exploring', 'The Pit’s own rules', pitRuleLines()],
            ['dojo', 'The mat’s own rules', dojoRuleLines()],
            ['moves', 'Moves on a boss', bossMoveLines()],
        ] as const) {
            expect(topic(section, title).keyedBullets).toEqual(lines);
            for (const text of words(lines)) expect(text).not.toMatch(/\{\{|story\.wiki/);
        }
    });

    it('say when the Pit’s wind comes and what level a run starts at, from the numbers the run reads', () => {
        expect(BALANCE.pitFloorTurnLimit).toBeLessThan(BALANCE.floorTurnLimit);
        expect(line(pitRuleLines(), 'wind')).toContain(`after ${BALANCE.pitFloorTurnLimit} turns on a floor, not the usual ${BALANCE.floorTurnLimit}`);
        expect(line(pitRuleLines(), 'boosts')).toContain(`at level ${PIT_ENTRY_LEVEL}`);
    });

    it('are right that a Pit copy keeps its boosts and its IQ', async () => {
        const own = { id: 'mine', species: 'Charmander', level: 40, moves: ['Ember'], iq: 200, statBoosts: { atk: 3, maxHp: 10 } } as PmdRosterEntry;
        const copy = await pitCopyOf(own, undefined, async () => ['Scratch']);
        expect(copy).toMatchObject({ level: PIT_ENTRY_LEVEL, iq: 200, statBoosts: { atk: 3, maxHp: 10 } });
    });

    it('are right that the Pit pays more EXP the further behind a Pokémon is', () => {
        const [level, little, far] = [20, 18, 14].map(own => experienceCatchUp(20, own, BALANCE.pitExp.catchUp));
        expect(level).toBe(1);
        expect(little).toBeGreaterThan(level);
        expect(far).toBeGreaterThan(little);
    });

    it('are right about what a Curse costs its Ghost and takes from a boss', () => {
        const body = (isBoss: boolean) => ({ isBoss, stats: { maxHp: 1600 } }) as DungeonEntity;
        const share = Math.round(1600 / curseBeatDamage(body(true)));
        expect(curseBeatDamage(body(true))).toBeLessThan(curseBeatDamage(body(false)));
        expect(line(bossMoveLines(), 'curse')).toContain(`1/${share} of a boss's max HP, and only once`);
        // Once at most: a boss's curse ends by the turn of its first beat.
        expect(STATUS_META.curse.bossMaxTurns).toBe(BALANCE.curseEveryTurns);
        expect(getMoveMechanics('Curse').hpCost).toMatchObject({ kind: 'current-hp', share: [1, 2] });
    });

    it('name every move that blows a foe away', () => {
        const thrown = line(bossMoveLines(), 'thrown');
        for (const move of BLOW_AWAY_MOVES) expect(thrown).toContain(move);
    });
});
