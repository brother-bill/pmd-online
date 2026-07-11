import type { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneStage,
    StagePoint,
} from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { StoryLine } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';

/** Everything the Team Alakazam beat needs from the hub scene. */
export interface TeamAlakazamContext {
    stage: CutsceneStage;
    director: CutsceneDirector;
    /** Show dialogue boxes and block until the last line is advanced. */
    say(lines: (string | StoryLine)[]): Promise<void>;
    /** Named hub waypoint (anchored to the live map, doc 13). */
    waypoint(name: 'gate' | 'spawn', dx?: number, dy?: number): StagePoint;
    /** The local player's sprite (for facing/emotes). */
    playerSprite: { x: number; y: number; displayHeight?: number };
    playSfx(key: string): void;
    /** Re-follow the player when the camera comes back. */
    restoreCamera(): void;
}

const TEAM = {
    alakazam: { species: 'Alakazam', dexNo: 65 },
    charizard: { species: 'Charizard', dexNo: 6 },
    tyranitar: { species: 'Tyranitar', dexNo: 248 },
} as const;

/** Portrait dex numbers, for the caller's portrait pre-warm. */
export const TEAM_ALAKAZAM_DEX_NOS = Object.values(TEAM).map(m => m.dexNo);

function speakerFor(who: { species: string; dexNo: number }) {
    return (text: string, emotion = 'Normal'): StoryLine => ({
        text,
        speaker: { dexNo: who.dexNo, name: who.species, emotion },
    });
}

/**
 * Doc 13 Act-1 beat: after Tiny Woods falls, the region's famous gold-rank
 * team appears in the square for one quick, mysterious exchange — the
 * player's first hint that the Silence is being watched by someone bigger.
 * Fast by design: three flashes, five lines, gone.
 */
export async function playTeamAlakazamIntro(ctx: TeamAlakazamContext): Promise<void> {
    const { stage, director } = ctx;
    const alakazam = speakerFor(TEAM.alakazam);
    const charizard = speakerFor(TEAM.charizard);
    const tyranitar = speakerFor(TEAM.tyranitar);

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
            alakazam('…So. Tiny Woods did not go quiet on its own.'),
            alakazam('Keep your team close, little one. The Silence has noticed you.'),
        ]);
        stage.destroyAll();
        ctx.restoreCamera();
        return;
    }

    await director.panTo(gate, 700);
    await director.wait(300);

    // The team walks into the square — the flankers keep pace while
    // Alakazam's line lands mid-stride (talking over an un-awaited walk)
    const square = ctx.waypoint('gate', 0, 120);
    void muscle?.walkTo({ x: square.x - 44, y: square.y - 6 });
    void anchor?.walkTo({ x: square.x + 44, y: square.y - 6 });
    const leaderWalk = leader.walkTo(square);
    await ctx.say([
        alakazam('…It is here. The air still remembers something it should not.'),
        charizard('Tch. You hauled us across the region for a feeling?', 'Angry'),
        tyranitar('Quiet. Listen.'),
    ]);
    await leaderWalk;

    // They notice the player
    await director.exclaim(leader.sprite);
    leader.faceToward(ctx.playerSprite);
    muscle?.faceToward(ctx.playerSprite);
    anchor?.faceToward(ctx.playerSprite);
    await director.wait(350);

    await ctx.say([
        alakazam('…So. Tiny Woods did not go quiet on its own.'),
        alakazam('Keep your team close, little one. The Silence has noticed you.'),
        charizard("Hey — what's THAT supposed to mean?!", 'Angry'),
        alakazam('Time to go.'),
    ]);

    // Gone between two flashes
    ctx.playSfx('EVT_CH01_Transition');
    await director.flashWhite(2, 160, 120);
    stage.destroyAll();
    await director.emote(ctx.playerSprite, '?');

    ctx.restoreCamera();
}
