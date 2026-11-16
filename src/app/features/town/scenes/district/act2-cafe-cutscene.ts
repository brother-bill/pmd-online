import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StagePoint,
} from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../../shared/lib/story/story-script';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { castLines, sceneLine, type SceneCastMember, type SceneLine } from '../../../../core/scenes/base/story-staging';

/**
 * A2-2a, "A legendary customer" (doc 68 §2.4), at Spinda's Café in the
 * Guild Grounds (the café's keeper is Spinda in the game; the doc's
 * "Marowak" predates doc 45, decided by the builder, doc 68 §8). Latias is
 * sitting at the café's front table in plain sight, and Spinda cannot get
 * over having a legendary for a customer. She asks the team about her
 * brother, who flew up the Northern Range when its top went gray and has not
 * come back, and asks them to meet her at Pitfall Valley.
 *
 * She is SEEN, by the owner's call (2026-11-06): players know Latias by her
 * sprite, and the old invisible-voice staging only confused them. With no
 * sprite (a failed load, no table) the lines play as dialogue alone.
 */

export const CAFE_VISITOR_BEAT = 'act2.cafe-visitor';
export const CAFE_STATION = 'restaurant';

export const ACT2_CAFE_CAST = {
    spinda: { species: 'Spinda', dexNo: 327 },
    latias: { species: 'Latias', dexNo: 380 },
} as const satisfies Record<string, SceneCastMember>;

/** How far east of the café table's point Latias sits: just clear of its footprint. */
export const CAFE_SEAT_DX = 36;

export const ACT2_CAFE_DEX_NOS = Object.values(ACT2_CAFE_CAST).map(member => member.dexNo);

const spinda = sceneLine('spinda');
const latias = sceneLine('latias');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

export const ACT2_CAFE_LINES = {
    open: [
        narrator('story.act2.cafe.open.1'),
        spinda('story.act2.cafe.spinda.1', 'Joyous'),
        spinda('story.act2.cafe.spinda.2'),
        latias('story.act2.cafe.latias.1', 'Happy'),
    ],
    ask: [
        latias('story.act2.cafe.latias.2'),
        partner('story.act2.cafe.partner.1'),
        latias('story.act2.cafe.latias.3', 'Worried'),
        latias('story.act2.cafe.latias.4', 'Sad'),
        hero('story.act2.cafe.hero.1'),
        latias('story.act2.cafe.latias.5', 'Determined'),
        latias('story.act2.cafe.latias.6'),
    ],
    after: [spinda('story.act2.cafe.spinda.3', 'Happy'), partner('story.act2.cafe.partner.2', 'Determined')],
} as const satisfies Record<string, readonly SceneLine[]>;

/** The café's own staging, shared with A3-3c (`act3-soul-dew-cutscene.ts`). */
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

/** What A2-2a adds: a stage to seat Latias on, and the table she sits at. */
export interface CafeVisitorContext extends Act2CafeContext {
    stage: CutsceneStage;
    /** The café's lawn table nearest its door (a `stump_table` point). */
    cafeTableAt(): StagePoint | null;
}

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`): Latias
 * sits, turns once and flies off over the trees. Idle, with Walk for the
 * flight and as `setIdle`'s fallback.
 */
export function cafeVisitorAnimations(): CutsceneAnimationDecl {
    return [{ species: ACT2_CAFE_CAST.latias.species, animations: CUTSCENE_WALK_ANIMATIONS }];
}

export async function playCafeVisitor(ctx: CafeVisitorContext): Promise<void> {
    const say = castLines(ctx.script, ACT2_CAFE_CAST, ctx.speciesName);
    const L = ACT2_CAFE_LINES;
    const door = ctx.cafeAt();
    const table = ctx.cafeTableAt();
    // Beside the table, facing it: a customer, not a statue in the doorway.
    // East of the table's solid footprint (the 48x40 collider north.json
    // puts round it), so the stage seats her where asked rather than
    // snapping her out of the wall (`district-cutscene-ground.spec.ts`).
    const seat = table ? { x: table.x + CAFE_SEAT_DX, y: table.y - 2 } : null;
    try {
        // Depth 40 = the town NPC layer, above the map's "Above Player" tiles.
        const guest = seat
            ? await bounded(ctx.stage.spawn(ACT2_CAFE_CAST.latias.species, seat, { facing: 'left', depth: 40 }))
            : null;
        const view = door && seat ? { x: (door.x + seat.x) / 2, y: (door.y + seat.y) / 2 } : (door ?? seat);
        if (view) await ctx.director.panTo(view, 500);
        await ctx.say(say(L.open));
        if (guest) {
            if (door) guest.faceToward(door);
            await bounded(ctx.director.emote(guest.sprite, '♪'));
        }
        await ctx.say(say(L.ask));
        if (guest) {
            // Up and away over the tree line behind the café.
            await bounded(Promise.all([
                guest.walkTo({ x: guest.sprite.x, y: guest.sprite.y - 72 }, 140),
                guest.fadeTo(0, 500),
            ]));
            ctx.stage.remove(guest);
        }
        await ctx.say(say(L.after));
    } finally {
        ctx.restoreCamera();
    }
}
