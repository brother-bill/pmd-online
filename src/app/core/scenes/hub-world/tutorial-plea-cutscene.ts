import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type { CutsceneAnimationDecl, CutsceneStage, StagePoint } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { StoryLine, StoryTextResult } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { BALANCE } from '../../../shared/config/balance.config';
import { tutorialCast } from '../../../shared/config/tutorial.config';
import { TUTORIAL_LINES } from '../../../shared/config/tutorial-lines';
import { bounded } from '../base/camera-fade';

export interface TutorialPleaContext {
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    entrance: StagePoint;
    destination: StagePoint;
    restoreCamera(): void;
    isActive(): boolean;
}

export function tutorialPleaAnimations(): CutsceneAnimationDecl {
    return [{ species: tutorialCast().parent.species, animations: CUTSCENE_WALK_ANIMATIONS }];
}

/** Later leaves the beat due. Staging failure still leaves the keyed plea playable. */
export async function playTutorialPlea(ctx: TutorialPleaContext): Promise<StoryTextResult> {
    const { parent } = tutorialCast();
    const speak = ctx.script.as({ ...parent, name: ctx.speciesName(parent.species) });
    let retired = false;
    try {
        if (!ctx.isActive()) return {};
        const pending = ctx.stage.spawn(parent.species, ctx.entrance, { facing: 'down', depth: 40 });
        void pending.then(actor => { if (actor && (retired || !ctx.isActive())) ctx.stage.remove(actor); }, () => undefined);
        const actor = await bounded(pending).catch(() => undefined);
        if (!actor) retired = true;
        if (!ctx.isActive()) return {};
        if (actor) {
            void bounded(ctx.director.panTo(ctx.destination, 600)).catch(() => undefined);
            await bounded(actor.walkTo(ctx.destination, BALANCE.dungeonWalkSpeedPxPerSec * BALANCE.dungeonRunSpeedMultiplier));
            if (!ctx.isActive()) return {};
            actor.face('down');
        }
        const lines = TUTORIAL_LINES.plea;
        await ctx.say([
            speak(lines.parentArrival), speak(lines.parentSearch),
            speak(lines.parentWorry), speak(lines.parentRequest),
            ctx.script.partner(lines.partnerReady), ctx.script.partner(lines.partnerReassure),
        ]);
        if (!ctx.isActive()) return {};
        return await ctx.say([ctx.script.choice('tutorial-plea', lines.choice, ['go', 'later'])]);
    } finally {
        retired = true;
        ctx.stage.destroyAll();
        if (ctx.isActive()) ctx.restoreCamera();
    }
}
