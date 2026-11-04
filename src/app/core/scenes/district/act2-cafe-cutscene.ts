import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type { StagePoint } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';
import { castLines, sceneLine, type SceneCastMember, type SceneLine } from '../base/story-staging';

/**
 * A2-2a, "The visitor who isn't there" (doc 68 §2.4), at Spinda's Café in
 * the Guild Grounds (the café's keeper is Spinda in the game; the doc's
 * "Marowak" predates doc 45, decided by the builder, doc 68 §8). A cup
 * moves on its own; Spinda has poured it four times. Latias is invisible,
 * so she speaks as a voice from nowhere (narrator lines in quotes, no
 * portrait), and the sparkle where the cup is is all the player sees of
 * her: the same "unseen" staging her Keeper scene uses in Pitfall Valley.
 */

export const CAFE_VISITOR_BEAT = 'act2.cafe-visitor';
export const CAFE_STATION = 'restaurant';

export const ACT2_CAFE_CAST = {
    spinda: { species: 'Spinda', dexNo: 327 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT2_CAFE_DEX_NOS = [ACT2_CAFE_CAST.spinda.dexNo];

const spinda = sceneLine('spinda');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

export const ACT2_CAFE_LINES = {
    cup: [narrator('story.act2.cafe.cup.1'), spinda('story.act2.cafe.spinda.1', 'Worried'), spinda('story.act2.cafe.spinda.2')],
    voice: [
        narrator('story.act2.cafe.voice.1'),
        partner('story.act2.cafe.partner.1', 'Surprised'),
        narrator('story.act2.cafe.voice.2'),
        hero('story.act2.cafe.hero.1'),
        narrator('story.act2.cafe.voice.3'),
        narrator('story.act2.cafe.voice.4'),
        narrator('story.act2.cafe.voice.5'),
    ],
    after: [spinda('story.act2.cafe.spinda.3', 'Happy'), partner('story.act2.cafe.partner.2', 'Determined')],
} as const satisfies Record<string, readonly SceneLine[]>;

export interface Act2CafeContext {
    scene: Phaser.Scene;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Spinda's post, the café's door. */
    cafeAt(): StagePoint | null;
    restoreCamera(): void;
}

export async function playCafeVisitor(ctx: Act2CafeContext): Promise<void> {
    const say = castLines(ctx.script, ACT2_CAFE_CAST, ctx.speciesName);
    const L = ACT2_CAFE_LINES;
    const door = ctx.cafeAt();
    const cup = door ? { x: door.x + 18, y: door.y + 10 } : null;
    try {
        if (door) await ctx.director.panTo(door, 500);
        if (cup) await ctx.director.sparkle(cup, 6, 10, 700);
        await ctx.say(say(L.cup));
        if (cup) void ctx.director.sparkle(cup, 4, 14, 600);
        await ctx.say(say(L.voice));
        if (cup) await ctx.director.sparkle({ x: cup.x, y: cup.y - 30 }, 8, 18, 900);
        await ctx.say(say(L.after));
    } finally {
        ctx.restoreCamera();
    }
}
