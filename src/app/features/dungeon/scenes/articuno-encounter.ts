import type { BossEncounterContext, CutsceneActor } from './boss-cutscene';
import { bossIntroTrack } from '../../../shared/config/music-registry';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { StageActor } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { KEEPER_REVEAL_CUES, playRevealBeat } from './boss-reveal';

/** Compatibility name for the shared, fully wired encounter contract. */
export type ArticunoEncounterContext = BossEncounterContext;

/** A calm guide, not a challenge: this client's unfinished routes matter. */
export async function playArticunoIntro(ctx: ArticunoEncounterContext): Promise<void> {
    const active = () => ctx.isActive?.() !== false;
    if (!active()) return;
    if (!ctx.progress) throw new Error('Articuno encounter requires the player progress context');
    await ctx.progress.whenLoaded();
    if (!active()) return;
    const thunder = ctx.progress.isCleared('mt-thunder');
    const blaze = ctx.progress.isCleared('mt-blaze');
    const routeKey = !thunder && !blaze ? 'story.act1.articuno.route.both'
        : !thunder ? 'story.act1.articuno.route.thunder'
            : !blaze ? 'story.act1.articuno.route.blaze'
                : 'story.act1.articuno.route.coast';
    const { director, music, player, script } = ctx;
    const articuno = script.as({ ...ctx.boss, name: ctx.boss.species });
    player.turnLocked = true;
    // Articuno's own arrival track (`BOSS_INTRO_BGM`); off its dungeon, the music plays on.
    const arrival = bossIntroTrack(ctx.dungeonId);
    if (arrival) music.play(arrival, { fadeInMs: 400, crossfadeMs: 300 });
    await bounded(Promise.all([
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
        ctx.walkAlliesTo(ctx.walkInTarget),
    ]));
    if (!active()) return;
    let loadExpired = false;
    const loaded: { actor: CutsceneActor | null } = { actor: null };
    const spawning = ctx.spawnLoneBoss(ctx.bossTile).then(actor => {
        loaded.actor = actor;
        if (loadExpired || !active()) { actor?.destroy(); loaded.actor = null; return null; }
        return actor;
    }).catch(() => null);
    const guide = await bounded(spawning);
    if (guide === undefined) {
        loadExpired = true;
        // A spawn may resolve in the same microtask queue as the deadline.
        loaded.actor?.destroy();
        loaded.actor = null;
    }
    try {
        if (!active()) return;
        player.face('up');
        // The reveal beat (`boss-reveal.ts`): Articuno is simply waiting.
        await playRevealBeat(ctx, guide ?? null, KEEPER_REVEAL_CUES.calm);
        if (!active()) return;
        ctx.setEncounterStep?.('articuno.greeting');
        await ctx.say([
            script.partner('story.act1.articuno.braced', 'Determined'),
            articuno('story.act1.articuno.decline'),
            articuno('story.act1.articuno.grudge'),
            script.hero('story.act1.articuno.ask'),
            // Why the mountains (owner playtest 2026-11-29): said while one
            // is still ahead, so the route is a reason, not a list.
            ...(!thunder || !blaze ? [articuno('story.act1.articuno.why')] : []),
            articuno(routeKey),
            articuno('story.act1.articuno.follow'),
        ]);
        if (!active()) return;
        ctx.setEncounterStep?.('articuno.leading');
        await bounded(director.exclaim(player.sprite));
        if (!active()) return;
        const edge = { x: ctx.bossTile.x, y: 1 };
        const trail = { x: edge.x, y: edge.y + 2 };
        const point = { x: tileToWorld(edge.x), y: tileToWorld(edge.y) };
        if (guide instanceof StageActor) guide.face('up');
        await bounded(Promise.all([
            guide instanceof StageActor ? guide.walkPath([point]) : Promise.resolve(),
            director.panTo(point),
            player.cinematicWalkTo(trail.x, trail.y, 72),
            ctx.walkAlliesTo(trail),
        ]));
        if (!active()) return;
        if (guide) await bounded(director.emote(guide.sprite, '♪'));
        if (!active()) return;
        await bounded(director.flashWhite(1));
        if (!active()) return;
        await bounded(director.stripeWipe(650));
        if (!active()) return;
        await bounded(director.fadeToWhite(450));
        if (!active()) return;
        director.clearStripes();
        ctx.setEncounterStep?.('articuno.pass');
        await ctx.passWithoutFight();
    } finally {
        guide?.destroy();
    }
}

/** A no-fight pass never enters the victory outro or offers a gift. */
export async function playArticunoOutro(): Promise<void> {}
