import type { CutsceneStage, CutsceneAnimationDecl, StagePoint } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import type { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import type { StoryLine, StoryTextResult } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from './story-script';
import { bounded } from '../../../core/scenes/base/camera-fade';

export function homeArrivalAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [{ species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS }];
}

export interface HomeArrivalContext {
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    partnerStart: StagePoint;
    eastRoad: StagePoint;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
}

/** The Partner walking with the player now shows the road; the live leader stays beside their tent. */
export async function playHomeArrival(ctx: HomeArrivalContext): Promise<void> {
    const { script } = ctx;
    const partner = await bounded(ctx.stage.spawn(
        script.cast.partner.species,
        ctx.partnerStart,
        { facing: 'right', variant: spriteVariantFor(script.cast.partner, 'never') },
    ));
    await ctx.say([script.partner('story.home.arrival.1', 'Happy')]);
    if (partner) {
        await bounded(partner.walkTo(ctx.eastRoad));
        await bounded(ctx.director.panTo(ctx.eastRoad));
        partner.face('right');
        await bounded(ctx.director.emote(partner.sprite, '!'));
    }
    await ctx.say([
        script.partner('story.home.arrival.2'),
        script.partner('story.home.arrival.3', 'Determined'),
        // The hero is unsure, not breezy (#5072 R39): no memories, a whole
        // world, and the Partner's plan is the only one going. The scene
        // ends on that "I guess so" (R40 cut the Partner's reply to it).
        script.hero('story.home.arrival.4', 'Worried'),
    ]);
}
