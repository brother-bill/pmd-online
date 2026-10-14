import type { BossEncounterContext } from './boss-cutscene';
import type { ProgressService } from '../../services/progress/progress.service';
import { BOSS_CUTSCENE_BGM } from '../../../shared/config/music-registry';
import { tileToWorld } from '../../../shared/config/dungeon.config';
import { StageActor } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';

/** Runtime additions needed by A1-10; wired by the dungeon-scene owner. */
export interface ArticunoEncounterContext extends BossEncounterContext {
    progress?: Pick<ProgressService, 'whenLoaded' | 'isCleared'>;
    setEncounterStep?: (step: string) => void;
}

/** A calm guide, not a challenge: this client's unfinished routes matter. */
export async function playArticunoIntro(ctx: ArticunoEncounterContext): Promise<void> {
    if (!ctx.progress) throw new Error('Articuno encounter requires the player progress context');
    await ctx.progress.whenLoaded();
    const thunder = ctx.progress.isCleared('mt-thunder');
    const blaze = ctx.progress.isCleared('mt-blaze');
    const routeKey = !thunder && !blaze ? 'story.act1.articuno.route.both'
        : !thunder ? 'story.act1.articuno.route.thunder'
            : !blaze ? 'story.act1.articuno.route.blaze'
                : 'story.act1.articuno.route.coast';
    const { director, music, player, script } = ctx;
    const articuno = script.as({ ...ctx.boss, name: ctx.boss.species });
    player.turnLocked = true;
    music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 300 });
    await Promise.all([
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
        ctx.walkAlliesTo(ctx.walkInTarget),
    ]);
    const guide = await ctx.spawnLoneBoss(ctx.bossTile);
    player.face('up');
    ctx.setEncounterStep?.('articuno.greeting');
    await ctx.say([
        script.partner('story.act1.articuno.braced', 'Determined'),
        articuno('story.act1.articuno.decline'),
        articuno('story.act1.articuno.grudge'),
        script.hero('story.act1.articuno.ask'),
        articuno(routeKey),
        articuno('story.act1.articuno.follow'),
    ]);

    ctx.setEncounterStep?.('articuno.leading');
    await director.exclaim(player.sprite);
    // The top edge is above the guardian; leave room for the trailing party.
    const edge = { x: ctx.bossTile.x, y: 1 };
    const trail = { x: edge.x, y: edge.y + 2 };
    const point = { x: tileToWorld(edge.x), y: tileToWorld(edge.y) };
    if (guide instanceof StageActor) guide.face('up');
    await Promise.all([
        guide instanceof StageActor ? guide.walkPath([point]) : Promise.resolve(),
        director.panTo(point),
        player.cinematicWalkTo(trail.x, trail.y, 72),
        ctx.walkAlliesTo(trail),
    ]);
    if (guide) await director.emote(guide.sprite, '♪');
    await director.flashWhite(1);
    await director.stripeWipe(650);
    await director.fadeToWhite(450);
    director.clearStripes();
    guide?.destroy();
    ctx.setEncounterStep?.('articuno.pass');
    await ctx.passWithoutFight();
}

/** A no-fight pass never enters the victory outro or offers a gift. */
export async function playArticunoOutro(): Promise<void> {}
