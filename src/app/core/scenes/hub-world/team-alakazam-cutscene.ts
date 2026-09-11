import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StagePoint,
} from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../shared/lib/story/story-script';

/** Everything the Team Alakazam beat needs from the hub scene. */
export interface TeamAlakazamContext {
    stage: CutsceneStage;
    director: CutsceneDirector;
    /** Keyed line pipeline, cast params pre-injected (doc 14 §3). */
    script: StoryScript;
    /** Species display name through i18n (doc 13 §14 rule 5). */
    speciesName(species: string): string;
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Named hub waypoint (anchored to the live map, doc 13). */
    waypoint(name: 'gate' | 'spawn', dx?: number, dy?: number): StagePoint;
    /** Live position of a manned hub station's NPC (null when absent). */
    npcAt(stationKey: string): StagePoint | null;
    /** The local player's sprite (for facing/emotes). */
    playerSprite: { x: number; y: number; displayHeight?: number };
    playSfx(key: string): void;
    /** One-scene music sting in/out (Team Charm's Theme, doc 15 A1-3). */
    playSting(): void;
    endSting(): void;
    /** Re-follow the player when the camera comes back. */
    restoreCamera(): void;
}

const TEAM = {
    alakazam: { species: 'Alakazam', dexNo: 65 },
    charizard: { species: 'Charizard', dexNo: 6 },
    tyranitar: { species: 'Tyranitar', dexNo: 248 },
} as const;

/** Chansey (team desk) does the starstruck exposition — she's on the path. */
const CHANSEY_DEX = 113;

/** Portrait dex numbers, for the caller's portrait pre-warm. */
export const TEAM_ALAKAZAM_DEX_NOS = [...Object.values(TEAM).map(m => m.dexNo), CHANSEY_DEX];

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`).
 *
 * All three walk in from the gate and turn to face the player. Chansey is
 * in TEAM_ALAKAZAM_DEX_NOS for her portrait only — she is the station NPC
 * already standing there, never a staged actor, so she is not declared.
 */
export function teamAlakazamAnimations(): CutsceneAnimationDecl {
    return Object.values(TEAM).map(member => ({
        species: member.species,
        animations: CUTSCENE_WALK_ANIMATIONS,
    }));
}

/**
 * Doc 15 A1-2 `alakazam-intro`: after Tiny Woods falls, the region's famous
 * gold-rank team appears in the square. The townsfolk reacting is what
 * sells the celebrity (a starstruck Chansey names them so the player knows
 * who's on screen), and the team's lines stay CONCRETE — the forest went
 * silent before the player ever set foot in it. Still fast: in, one
 * exchange, gone.
 */
export async function playTeamAlakazamIntro(ctx: TeamAlakazamContext): Promise<void> {
    const { stage, director, script } = ctx;
    const alakazam = script.as({ ...TEAM.alakazam, name: ctx.speciesName(TEAM.alakazam.species) });
    const charizard = script.as({
        ...TEAM.charizard,
        name: ctx.speciesName(TEAM.charizard.species),
    });
    const tyranitar = script.as({
        ...TEAM.tyranitar,
        name: ctx.speciesName(TEAM.tyranitar.species),
    });
    const chansey = script.as({
        species: 'Chansey',
        dexNo: CHANSEY_DEX,
        name: ctx.speciesName('Chansey'),
    });

    // They appear at the dungeon gate in a flash of light
    const gate = ctx.waypoint('gate', 0, 24);
    ctx.playSfx('EVT_CH01_Transition');
    await director.flashWhite(1);
    // Depth 40 = hub NPC layer (above the map's "Above Player" tiles)
    const leader = await stage.spawn(TEAM.alakazam.species, gate, { facing: 'down', depth: 40 });
    const muscle = await stage.spawn(
        TEAM.charizard.species,
        { x: gate.x - 40, y: gate.y + 14 },
        { depth: 40 },
    );
    const anchor = await stage.spawn(
        TEAM.tyranitar.species,
        { x: gate.x + 40, y: gate.y + 14 },
        { depth: 40 },
    );
    if (!leader) {
        // Sprite load failed — skip the staging, keep the story beat
        await ctx.say([
            alakazam('story.act1.alakazam.meet.2'),
            alakazam('story.act1.alakazam.meet.3'),
        ]);
        stage.destroyAll();
        ctx.restoreCamera();
        return;
    }

    await director.panTo(gate, 600);

    // The town notices FIRST — celebrity is told through reactions
    const chanseyAt = ctx.npcAt('team');
    const wobbuffetAt = ctx.npcAt('quiz');
    if (chanseyAt) void director.emote(chanseyAt, '!');
    if (wobbuffetAt) void director.emote(wobbuffetAt, '!');
    await ctx.say([chansey('story.act1.alakazam.react.1', 'Surprised')]);

    // The team walks into the square — flankers keep pace while the
    // walk-and-talk lands (talking over un-awaited walks)
    ctx.playSting();
    const square = ctx.waypoint('gate', 0, 120);
    void muscle?.walkTo({ x: square.x - 44, y: square.y - 6 });
    void anchor?.walkTo({ x: square.x + 44, y: square.y - 6 });
    const leaderWalk = leader.walkTo(square);
    await ctx.say([
        alakazam('story.act1.alakazam.walk.1'),
        charizard('story.act1.alakazam.walk.2', 'Angry'),
        tyranitar('story.act1.alakazam.walk.3'),
    ]);
    await leaderWalk;

    // They notice the player
    await director.exclaim(leader.sprite);
    leader.faceToward(ctx.playerSprite);
    muscle?.faceToward(ctx.playerSprite);
    anchor?.faceToward(ctx.playerSprite);
    await director.wait(300);

    await ctx.say([
        alakazam('story.act1.alakazam.meet.1'),
        alakazam('story.act1.alakazam.meet.2'),
        alakazam('story.act1.alakazam.meet.3'),
        charizard('story.act1.alakazam.meet.4', 'Angry'),
        alakazam('story.act1.alakazam.meet.5'),
    ]);

    // Gone between two flashes
    ctx.playSfx('EVT_CH01_Transition');
    await director.flashWhite(2, 160, 120);
    stage.destroyAll();
    ctx.endSting();
    await director.emote(ctx.playerSprite, '?');

    // The dry-witness button (doc 13 §12 rule 3)
    await ctx.say([chansey('story.act1.alakazam.after.1')]);

    ctx.restoreCamera();
}
