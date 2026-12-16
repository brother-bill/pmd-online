import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../../testing/en-pack';
import { plainStoryText } from '../../../story/ui/dialog/story-text-dialog/story-markup';
import {
    isKeeperDirection,
    isKeeperVariant,
    keeperSceneBeats,
    keeperSceneKeys,
    type KeeperBeat,
    type KeeperBlock,
    type KeeperLine,
} from '../../../dungeon/scenes/keeper-scene';
import {
    ACT4_KEEPER_SCENES,
    CALYREX_FIRST,
    CHIME_LOST_AND_FOUND,
    CROSSING_REPLY_CHOICE_ID,
    DARKRAI_MOUTH,
    LOYAL_THREE,
    OGERPON_FIRST,
    PECHARUNT_FIRST,
    loyalMercyChoiceId,
} from '../../../dungeon/scenes/keeper-scenes.act4';
import { DARKRAI_VERDICT_CHOICE_ID } from '../../../dungeon/scenes/keeper-scenes.act3';
import { ACT4_FESTIVAL_LINES, act4FestivalBeats, type Act4FestivalMemory } from '../district/act4-festival-cutscene';
import { ACT4_SQUARE_LINES } from './act4-square-cutscenes';
import type { SceneLine } from '../../../story/scenes/story-staging';

/**
 * Act 4's dialogue pass (#5072 R30, R31, R60, R61): every scene says its
 * beat plainly, reminds the player of what they need, and takes its time
 * over the sad parts. These are the threads it ties across scenes, held so
 * a later edit to one scene cannot quietly drop the other end.
 *
 * - The buyer has a name, Pecharunt, and a place, the bottom of the Silent
 *   Chasm: said by Calyrex (A4-1b), by Kirlia at Lastlight (A4-2a), and to
 *   Pecharunt's face (A4-5c).
 * - Uxie's rule (A2-5a) is why the hero leaves: Calyrex makes it personal,
 *   the Partner says it again the night of the bell (A4-1c, R31), and the
 *   farewell says it as it happens (A4-5d).
 * - The little dance (R61) runs from Calyrex's meal through the festival,
 *   where the Partner learns it, the farewell, where they promise to keep
 *   it, the Return, where they have, and Evensong.
 * - A wordless beat (R30) is an ellipsis with a Teary-Eyed or Crying face.
 */

/** A line's English as a player reads it: the story box's markup tags (`[buyer]`, `[key]`) taken out. */
const english = (key: string): string => {
    const value = enNode(key);
    if (typeof value !== 'string') throw new Error(`no English for ${key}`);
    return plainStoryText(value);
};
const said = (lines: readonly SceneLine[]) => lines.map(line => english(line.key)).join(' ');
/** A block's lines, both sides of every variant, in order. */
const keeperLines = (block: KeeperBlock): KeeperLine[] =>
    block
        .flatMap(entry => (isKeeperVariant(entry) ? [...entry.lines, ...(entry.otherwise ?? [])] : [entry]))
        .filter((entry): entry is KeeperLine => !isKeeperDirection(entry));
const keeperSaid = (block: KeeperBlock) => keeperLines(block).map(line => english(line.key)).join(' ');

const BARE: Act4FestivalMemory = { savings: null, kecleonDinner: false, latias: null, celebiMet: false, lantern: null, ribbon: false };

describe('Act 4 dialogue: the buyer is named, and where it is (R60)', () => {
    it('is named by Calyrex, after the crossing, with the Chasm at the end of the map', () => {
        const words = keeperSaid(CALYREX_FIRST.outroChoice?.replies['asked'] ?? []);
        expect(words).toContain('calls the buyer, who sends the purple mochi, is Pecharunt');
        expect(words).toContain('the Silent Chasm');
    });

    it('is named by Kirlia at Lastlight, as the one the Loyal Three answer to', () => {
        const board = said(ACT4_SQUARE_LINES.lastlight.board);
        expect(board).toContain('Pecharunt');
        expect(board).toContain('the buyer');
        expect(board).toContain('Mochi');
    });

    it("is named to its face, with what it took, before it says why it keeps things", () => {
        const intro = keeperLines(PECHARUNT_FIRST.intro);
        const named = intro.findIndex(line => english(line.key).startsWith("You're the buyer."));
        expect(intro[named]?.who).toBe('partner');
        expect(english(intro[named].key)).toContain('Evensong');
        expect(intro.findIndex(line => line.key === 'story.act4.pecharunt.first.intro.5')).toBeGreaterThan(named);
    });

    it('says how far down, on both sides of the verdict, and on the halfway floor', () => {
        for (const verdict of ['concede', 'condemn'] as const) {
            const beats = (DARKRAI_MOUTH.intro[0] as { lines: KeeperBeat[]; otherwise: KeeperBeat[] })[verdict === 'concede' ? 'lines' : 'otherwise'];
            expect(keeperSaid(beats), verdict).toContain('Pecharunt is at the bottom');
        }
        expect(keeperSaid(CHIME_LOST_AND_FOUND.intro)).toContain('Twenty more floors');
    });
});

describe("Act 4 dialogue: Uxie's rule, said where it matters (R31, R60)", () => {
    it('is said again the night of the bell, before the bell is offered, and the hero answers with nothing', () => {
        const remind = ACT4_SQUARE_LINES.holdIt.remind;
        expect(said(remind)).toContain("Uxie's rule");
        expect(said(remind)).toContain('you go back with them');
        expect(remind.find(line => line.who === 'hero')).toMatchObject({ emotion: 'Teary-Eyed' });
        expect(english(ACT4_SQUARE_LINES.holdIt.talk[0].key)).toBe('Here. Take it.');
    });

    it('is said as the hero goes, before the Partner speaks', () => {
        const outro = keeperLines(PECHARUNT_FIRST.outro);
        const rule = outro.findIndex(line => english(line.key).startsWith("Uxie's rule."));
        expect(rule).toBe(outro.findIndex(line => line.key === 'story.act4.pecharunt.first.farewell.1') - 1);
    });
});

describe('Act 4 dialogue: the little dance is a thread, not a moment (R61)', () => {
    it('starts at Calyrex’s meal, where the reason for it is said (Act 2’s toll)', () => {
        expect(keeperSaid(CALYREX_FIRST.outro)).toContain('does a little dance');
        expect(english('story.act4.calyrex.first.meal.11')).toContain('crossing between worlds costs the memories');
    });

    it('is the festival’s own beat on every save, before the hero’s lantern, and the Partner learns it', () => {
        const ids = act4FestivalBeats(BARE).map(beat => beat.id);
        expect(ids.indexOf('dance')).toBeGreaterThan(-1);
        expect(ids.indexOf('dance')).toBe(ids.indexOf('hero') - 1);
        expect(said(ACT4_FESTIVAL_LINES.dance)).toContain("That's my job now");
        const dance = act4FestivalBeats(BARE).find(beat => beat.id === 'dance');
        // Both do the little dance on their own lines (no hop stand-in): the Partner badly.
        expect(dance?.react?.some(reaction => reaction.hop)).toBe(false);
        expect(dance?.dances?.map(entry => [entry.who, ACT4_FESTIVAL_LINES.dance[entry.line]?.key, entry.badly ?? false])).toEqual([
            ['hero', 'story.act4.festival.dance.2', false],
            ['partner', 'story.act4.festival.dance.6', true],
        ]);
    });

    it('is promised at the farewell, kept at the Return, and danced in Evensong', () => {
        expect(keeperSaid(PECHARUNT_FIRST.outro)).toContain("I'll keep your dance");
        expect(said(ACT4_SQUARE_LINES.return.dance)).toContain('I kept your dance going');
        expect(said(ACT4_SQUARE_LINES.evensong.lane)).toContain('does a little dance');
    });
});

describe('Act 4 dialogue: the sad parts take their time (R30)', () => {
    const squareLines = Object.values(ACT4_SQUARE_LINES).flatMap(scene => Object.values(scene) as unknown as readonly SceneLine[][]).flat();
    const festivalLines = (Object.values(ACT4_FESTIVAL_LINES) as unknown as readonly SceneLine[][]).flat();
    const keeperBeats = Object.values(ACT4_KEEPER_SCENES).flatMap(spec => keeperLines(keeperSceneBeats(spec)));

    it('gives every wordless line a Teary-Eyed or Crying face', () => {
        const wordless = [...squareLines, ...festivalLines, ...keeperBeats].filter(line => line.who !== 'narrator' && english(line.key) === '…');
        // Eighteen on 2026-11-29: two from before this pass (the Partner after the crossing, the hero at Pecharunt's taunt) and sixteen it added.
        expect(new Set(wordless.map(line => line.key)).size).toBeGreaterThanOrEqual(18);
        for (const line of wordless) expect(['Teary-Eyed', 'Crying'], line.key).toContain(line.emotion);
    });

    it('holds a silence in the farewell, around the Partner crying, and after the bell', () => {
        const outro = PECHARUNT_FIRST.outro as KeeperBeat[];
        const crying = outro.findIndex(entry => !isKeeperDirection(entry) && entry.key === 'story.act4.pecharunt.first.farewell.2b');
        expect(outro[crying + 1]).toEqual({ pause: 1500 });
        // The bell and the Partner alone are the parting now (owner playtest 2026-11-29), with a longer quiet at its end.
        const parting = PECHARUNT_FIRST.parting as KeeperBeat[];
        const alone = parting.findIndex(entry => !isKeeperDirection(entry) && entry.key === 'story.act4.pecharunt.first.bell.1b');
        expect(parting[alone + 1]).toEqual({ pause: 1500 });
        expect(parting.at(-1)).toEqual({ pause: 2500 });
    });
});

describe('Act 4 dialogue: what stays as it was', () => {
    it("keeps Alakazam's lines on the hill haiku (#5072 R33)", () => {
        for (const line of [...ACT4_SQUARE_LINES.threeSeats.talk, ...ACT4_SQUARE_LINES.threeSeats.pay].filter(line => line.who === 'alakazam')) {
            expect(english(line.key).split('\n'), line.key).toHaveLength(3);
        }
    });

    it('keeps the choice ids the rest of the game reads', () => {
        expect(CALYREX_FIRST.outroChoice?.id).toBe(CROSSING_REPLY_CHOICE_ID);
        expect(CROSSING_REPLY_CHOICE_ID).toBe('crossing-reply');
        expect(LOYAL_THREE.map(loyalMercyChoiceId)).toEqual(['loyal-mercy-okidogi', 'loyal-mercy-munkidori', 'loyal-mercy-fezandipiti']);
        expect(DARKRAI_VERDICT_CHOICE_ID).toBe('darkrai-verdict');
        expect(keeperSceneKeys(OGERPON_FIRST)).toContain('story.act4.ogerpon.first.mercy.kind');
    });
});
