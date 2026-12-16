import { BALANCE } from '../../../shared/config/balance.config';
import { bossEncounter } from '../config/boss-encounters.config';
import type { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { CUTSCENE_WALK_ANIMATIONS, LITTLE_DANCE_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import type { CutsceneAnimationDecl } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { isKeeperDirection, isKeeperStagingDirection, keeperSceneBeats, type KeeperSceneSpec } from './keeper-scene';

/**
 * A boss cutscene's downloads (owner playtest 2026-11-04: on a slow link
 * the party stood frozen ~15 s before a Keeper's intro).
 *
 * The intro used to queue every speaker's portraits (every emotion, ~110
 * files) on the scene's Phaser loader and wait for its COMPLETE, which is
 * the whole queue's: the floor's enemy sprites first, with no bound. The
 * Phaser textures were never read (the story box shows the portrait
 * service's decoded blob URLs), so the portraits now go straight through
 * `PortraitLoaderService`, which fetches them in parallel on their own and
 * shares each file between every caller asking for it.
 */

/**
 * Warm every emotion of `dexNos`' portraits and wait for them at most `ms`.
 * The warm keeps going past the bound, so later lines find their faces
 * ready; a line whose face is not in yet loads that one file itself
 * (`StoryTextDialogComponent.loadPortrait`). Never throws.
 */
export async function warmPortraitsBounded(
    portraits: Pick<PortraitLoaderService, 'preloadPortraitsFor'>,
    dexNos: readonly number[],
    ms: number = BALANCE.cutsceneAssets.portraitWaitMs,
): Promise<'ready' | 'timeout'> {
    const warm = portraits.preloadPortraitsFor([...new Set(dexNos)]).then(
        () => 'ready' as const,
        () => 'ready' as const,
    );
    return (await bounded(warm, ms)) ?? 'timeout';
}

/** Who stands on a story Keeper's stage besides the Keeper (both its scenes), by species and dex number. */
export function keeperCastOf(dungeonId: string): { species: string[]; dexNos: number[] } {
    const story = bossEncounter(dungeonId).story;
    const members = [...(story?.first.cast ?? []), ...(story?.revisit.cast ?? [])];
    return {
        species: [...new Set(members.map(member => member.species))],
        dexNos: [...new Set(members.map(member => member.dexNo))],
    };
}

/**
 * What a Keeper scene plays on whom (`keeper-scene.ts`'s `{ anim }`, and
 * `{ dance }`'s `LITTLE_DANCE_ANIMATIONS`): every
 * staged body's declared set, and the one-shots the hero and the Partner
 * play on their own (combat) sprites. Full sprite loads are not allowed, so
 * a name a direction plays is a name declared here, fallbacks included.
 */
export interface KeeperSceneAnimations {
    /**
     * The bodies the scene spawns on the cutscene stage, by species: the
     * Keeper and every cast member, each the walk set (what
     * `spawnCutsceneActor` declares anyway) plus its one-shots.
     */
    stage: CutsceneAnimationDecl;
    /** One-shots on the hero's sprite. */
    hero: readonly string[];
    /** One-shots on the Partner's sprite. */
    partner: readonly string[];
    /**
     * What a remembered shape (`{ silhouette }`, `memory-shades.ts`) plays
     * on the stage beyond the walk set, by whose sprite it borrows: the
     * little dance of a `{ shade, dance: true }`. The shapes are the save's
     * own species, so the scene's runner declares them
     * (`keeperShapeAnimations`).
     */
    shapes: { hero: readonly string[]; partner: readonly string[] };
}

/** Every `{ anim }` and `{ dance }` a spec can play (both sides of every variant, every reply), as `keeperSceneAnimations` declares them. */
export function keeperSceneAnimations(spec: KeeperSceneSpec, keeperSpecies: string): KeeperSceneAnimations {
    const named = new Map<string, Set<string>>();
    const beats = keeperSceneBeats(spec);
    // Whose sprite each remembered shape borrows, by its id.
    const shapeOf = new Map<string, 'hero' | 'partner'>();
    for (const beat of beats) if (isKeeperDirection(beat) && 'silhouette' in beat) shapeOf.set(beat.silhouette.id, beat.silhouette.shape);
    const shapes = { hero: new Set<string>(), partner: new Set<string>() };
    for (const beat of beats) {
        if (isKeeperDirection(beat) && 'shade' in beat && beat.dance) {
            const shape = shapeOf.get(beat.shade);
            if (shape) for (const name of LITTLE_DANCE_ANIMATIONS) shapes[shape].add(name);
            continue;
        }
        if (!isKeeperDirection(beat) || !isKeeperStagingDirection(beat)) continue;
        if ('dance' in beat) {
            const names = named.get(beat.dance) ?? new Set<string>();
            for (const name of LITTLE_DANCE_ANIMATIONS) names.add(name);
            named.set(beat.dance, names);
            continue;
        }
        if (!('anim' in beat)) continue;
        const names = named.get(beat.anim) ?? new Set<string>();
        names.add(beat.name);
        if (beat.fallback) names.add(beat.fallback);
        named.set(beat.anim, names);
    }
    const oneShots = (id: string) => [...(named.get(id) ?? [])].sort();
    const bodies = [
        { species: keeperSpecies, id: 'keeper' },
        ...(spec.cast ?? []).map(member => ({ species: member.species, id: member.id })),
    ];
    return {
        stage: bodies.map(({ species, id }) => ({
            species,
            animations: [...new Set([...CUTSCENE_WALK_ANIMATIONS, ...oneShots(id)])],
        })),
        hero: oneShots('hero'),
        partner: oneShots('partner'),
        shapes: { hero: [...shapes.hero].sort(), partner: [...shapes.partner].sort() },
    };
}

/**
 * The remembered shapes' declaration for this save's pair (`KeeperSceneAnimations.shapes`):
 * the walk set every staged body gets, and what the shapes play. Empty when no shape plays anything.
 */
export function keeperShapeAnimations(
    shapes: KeeperSceneAnimations['shapes'],
    cast: { hero: { species: string }; partner: { species: string } },
): CutsceneAnimationDecl {
    const bySpecies = new Map<string, Set<string>>();
    for (const who of ['hero', 'partner'] as const) {
        if (shapes[who].length === 0) continue;
        const set = bySpecies.get(cast[who].species) ?? new Set<string>(CUTSCENE_WALK_ANIMATIONS);
        for (const name of shapes[who]) set.add(name);
        bySpecies.set(cast[who].species, set);
    }
    return [...bySpecies].map(([species, animations]) => ({ species, animations: [...animations] }));
}

/** A story Keeper's staged bodies, both its scenes, for the prewarm (`BossFloor.prewarmBossIntro`). Empty with no story scene. */
export function keeperStageAnimationsOf(dungeonId: string, keeperSpecies: string): CutsceneAnimationDecl {
    const story = bossEncounter(dungeonId).story;
    if (!story) return [];
    return [story.first, story.revisit].flatMap(spec => keeperSceneAnimations(spec, keeperSpecies).stage);
}
