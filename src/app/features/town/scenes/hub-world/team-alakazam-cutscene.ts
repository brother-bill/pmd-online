import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';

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
    /** Where the guild's stairs stand on this square (`SQUARE_STATIONS`' `stairs`, doc 87 §3), null on a map without them. */
    stairsAt(): StagePoint | null;
    /** The stairs' lamps come on: the guild's books are open (doc 87 §3.3). Idempotent. */
    lightStairs(): void;
    /** Hold the camera on a point: a pan, or a cut under reduced motion. */
    frameOn(point: StagePoint, ms: number): Promise<void>;
}

const TEAM = {
    alakazam: { species: 'Alakazam', dexNo: 65 },
    charizard: { species: 'Charizard', dexNo: 6 },
    tyranitar: { species: 'Tyranitar', dexNo: 248 },
} as const;

/**
 * The starstruck exposition, said by whoever is actually standing in the
 * square (doc 32 §3, H2).
 *
 * It used to be Chansey, flatly — she was the team desk and the desk was on
 * the path. H2 moved the register to the Guild Grounds, and a scene that
 * names an NPC the player cannot see is a bug in the fiction, not a missing
 * sprite. So the witness became the first of these the map HAS: the order is
 * who would most plausibly be counting a gold-rank team's visit.
 *
 * That day came — the owner's 2026-09-15 playtest sent the register back to
 * the gate end of the square, so `npcAt('team')` resolves again and Chansey
 * leads the scene as she originally did. The lookup stays: it is what made
 * the move survivable in the first place, and it is what will hold if a
 * later district takes one of these counters away again.
 *
 * Each witness names the team in its own voice (doc 60 §7 R8). "That's
 * Team Alakazam!" was a clerk's line anyone could take until the cast had
 * tics; a gushing fan is wrong for Kangaskhan, whose whole vocabulary is
 * "Mm." and a shelf, and for Persian, who only admires himself. So the
 * fallbacks say it as they would: `.storage` and `.bank` beside Chansey's
 * `react.1`. (The guest-book line went to the Partner, 2026-11-03.)
 */
const WITNESSES = [
    { station: 'team', species: 'Chansey', dexNo: 113, react: 'story.act1.alakazam.react.1' },
    { station: 'storage', species: 'Kangaskhan', dexNo: 115, react: 'story.act1.alakazam.react.storage' },
    { station: 'bank', species: 'Persian', dexNo: 53, react: 'story.act1.alakazam.react.bank' },
] as const;

/**
 * Who visibly reacts, in preference order. Whichever two the map has: a
 * cutscene staged in the square must not go silent because a station moved
 * districts, and an emote over nobody is worse than one emote.
 */
const REACTION_STATIONS = ['team', 'quiz', 'storage', 'bank', 'party', 'post', 'shop'] as const;

/** Portrait dex numbers, for the caller's portrait pre-warm. */
export const TEAM_ALAKAZAM_DEX_NOS = [
    ...Object.values(TEAM).map(m => m.dexNo),
    ...WITNESSES.map(witness => witness.dexNo),
];

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`).
 *
 * All three walk in from the gate and turn to face the player. The witnesses
 * are in TEAM_ALAKAZAM_DEX_NOS for their portraits only — each is a station
 * NPC already standing there, never a staged actor, so none is declared.
 */
export function teamAlakazamAnimations(): CutsceneAnimationDecl {
    return Object.values(TEAM).map(member => ({
        species: member.species,
        animations: CUTSCENE_WALK_ANIMATIONS,
    }));
}

/**
 * Where the leader stops after the flash, off "the gate" (`waypoint('gate')`):
 * on the gate road, a little way into the square, level with the gate.
 *
 * Owner R8, point 163. The gate waypoint used to be its own mark 48 px west
 * and 120 px north of the gate's posts, so a walk 120 px south of it ended
 * on the road 48 px inside the posts. Since the waypoint moved into the
 * strip Set Out opens on (`storyGatePoint`), the same 120 px took the team
 * off the road into the open south-east corner of the square. The strip's
 * center is 12 px east of the posts on the live square, so 60 px west is
 * 48 px inside them again, on the strip's own row of the road. The fallback
 * square has no strip (the waypoint is the gate station) and a narrower
 * road: 120 px south of it was a wall, so nobody walked, and level with the
 * gate holds the whole team on the road.
 * `hub-cutscene-ground.spec.ts` holds all three to the road on both squares.
 */
export const TEAM_ALAKAZAM_ROAD_STOP = { dx: -60, dy: 0 } as const;

/** Charizard and Tyranitar's stops either side of the leader's, a step behind him. */
export const TEAM_ALAKAZAM_FLANK = { dx: 44, dy: -6 } as const;

/**
 * Doc 15 A1-2 `alakazam-intro`: after Tiny Woods falls, the region's famous
 * gold-rank team appears in the square. The townsfolk reacting is what
 * sells the celebrity (a starstruck clerk names them so the player knows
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
    // The witness is whoever is standing here — see WITNESSES.
    const witness = WITNESSES.find(candidate => ctx.npcAt(candidate.station)) ?? WITNESSES[0];
    const clerk = script.as({
        species: witness.species,
        dexNo: witness.dexNo,
        name: ctx.speciesName(witness.species),
    });

    // They appear at the dungeon gate in a flash of light
    const gate = ctx.waypoint('gate', 0, 24);
    ctx.playSfx('EVT_CH01_Transition');
    await director.flashWhite(1);
    // Sorted by their feet with the square (`StageFooting`); the depth is what a
    // stage without the map's sort would pin.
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
            alakazam('story.act1.alakazam.meet.2b'),
            alakazam('story.act1.alakazam.meet.3'),
            alakazam('story.act1.alakazam.meet.3b'),
        ]);
        stage.destroyAll();
        await pointToGuild(ctx);
        await lightGuildStairs(ctx);
        ctx.restoreCamera();
        return;
    }

    await director.panTo(gate, 600);

    // The town notices FIRST — celebrity is told through reactions
    const reacting = REACTION_STATIONS.map(station => ctx.npcAt(station))
        .filter((point): point is StagePoint => point !== null)
        .slice(0, 2);
    for (const point of reacting) void director.emote(point, '!');
    await ctx.say([clerk(witness.react, 'Surprised')]);

    // The team walks into the square — flankers keep pace while the
    // walk-and-talk lands (talking over un-awaited walks)
    ctx.playSting();
    const square = ctx.waypoint('gate', TEAM_ALAKAZAM_ROAD_STOP.dx, TEAM_ALAKAZAM_ROAD_STOP.dy);
    void muscle?.walkTo({ x: square.x - TEAM_ALAKAZAM_FLANK.dx, y: square.y + TEAM_ALAKAZAM_FLANK.dy });
    void anchor?.walkTo({ x: square.x + TEAM_ALAKAZAM_FLANK.dx, y: square.y + TEAM_ALAKAZAM_FLANK.dy });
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
        alakazam('story.act1.alakazam.meet.2b'),
        alakazam('story.act1.alakazam.meet.3'),
        alakazam('story.act1.alakazam.meet.3b'),
        charizard('story.act1.alakazam.meet.4', 'Surprised'),
        // Its own box, so the player presses through the "…" into it
        charizard('story.act1.alakazam.meet.5', 'Angry'),
        charizard('story.act1.alakazam.meet.6', 'Happy'),
        alakazam('story.act1.alakazam.meet.7'),
    ]);

    // Gone between two flashes
    ctx.playSfx('EVT_CH01_Transition');
    await director.flashWhite(2, 160, 120);
    stage.destroyAll();
    ctx.endSting();
    await director.emote(ctx.playerSprite, '?');

    // The dry-witness button (doc 13 §12 rule 3), the Partner's aside
    // since 2026-11-03 (owner): an inside voice, so it is in parentheses
    await ctx.say([script.partner('story.act1.alakazam.after.1')]);

    await pointToGuild(ctx);
    await lightGuildStairs(ctx);
    ctx.restoreCamera();
}

/** The guild desk's station key: Ampharos, at his house in the square's south-east corner. */
export const GUILD_POINTER_STATION = 'guild';

/** The eight compass words the pointer line can take, clockwise from east (y grows south). */
export const GUILD_POINTER_WAYS = [
    'story.act1.alakazam.way.east',
    'story.act1.alakazam.way.southeast',
    'story.act1.alakazam.way.south',
    'story.act1.alakazam.way.southwest',
    'story.act1.alakazam.way.west',
    'story.act1.alakazam.way.northwest',
    'story.act1.alakazam.way.north',
    'story.act1.alakazam.way.northeast',
] as const;

/** The compass word for a heading on the map (`GUILD_POINTER_WAYS`): eight sectors of 45 degrees. */
export function guildPointerWay(from: StagePoint, to: StagePoint): (typeof GUILD_POINTER_WAYS)[number] {
    const turns = Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4);
    const sector = ((Math.round(turns) % 8) + 8) % 8;
    return GUILD_POINTER_WAYS[sector];
}

/**
 * Where to go next (owner 2026-11-22). This scene is the one that opens the
 * guild's books (A1-4 waits on it), and the guild desk is no longer on the
 * crossroads a fresh entry lands on: Ampharos moved behind his own counter
 * at the south-east house drawn for him. So the scene ends on him. The
 * camera goes to the desk, a "!" goes up over Ampharos, and the Partner
 * says which way it is from where the player stands, in words, so the
 * line says the same as the pan. Both are read off the live desk, so they
 * point wherever the square stands him (the live contract still has him on
 * the crossroads until its re-export is uploaded). A square with no guild
 * desk has nothing to point at, and the scene ends as before.
 */
async function pointToGuild(ctx: TeamAlakazamContext): Promise<void> {
    const desk = ctx.npcAt(GUILD_POINTER_STATION);
    if (!desk) return;
    const way = ctx.script.t(guildPointerWay(ctx.playerSprite, desk));
    await ctx.director.panTo(desk, 900);
    void ctx.director.emote(desk, '!');
    await ctx.say([ctx.script.partner('story.act1.alakazam.after.2', 'Determined', { way })]);
}

/** How long the camera takes to the desk-and-stairs frame (`lightGuildStairs`). */
export const GUILD_STAIRS_FRAME_MS = 900;

/** The stairs' line at the end of the scene (doc 87 §3.3): the Partner's inside voice. */
export const GUILD_STAIRS_LIT_LINE = 'story.act1.alakazam.after.3';

/**
 * The guild's books open (doc 87 §3.3): this is the scene A1-4 waits on, and
 * the hole beside Ampharos's shop is the Lampkeepers' old front door, dark
 * while the town forgot. So the scene's last beat is its lamps coming on.
 * The camera holds on the desk and the stairs together (between the two; on
 * the stairs alone with no desk), the lamps are lit, a "!" goes up over the
 * stairs, and the Partner says what just happened. A square with no stairs
 * station still opens them, with nothing to show.
 */
async function lightGuildStairs(ctx: TeamAlakazamContext): Promise<void> {
    const stairs = ctx.stairsAt();
    if (!stairs) {
        ctx.lightStairs();
        return;
    }
    const desk = ctx.npcAt(GUILD_POINTER_STATION);
    await ctx.frameOn(desk ? guildStairsFrame(desk, stairs) : stairs, GUILD_STAIRS_FRAME_MS);
    ctx.lightStairs();
    void ctx.director.emote(stairs, '!');
    await ctx.say([ctx.script.partner(GUILD_STAIRS_LIT_LINE, 'Surprised')]);
}

/** The point between the desk and the stairs, where the camera holds both (doc 87 §4). */
export function guildStairsFrame(desk: StagePoint, stairs: StagePoint): StagePoint {
    return { x: Math.round((desk.x + stairs.x) / 2), y: Math.round((desk.y + stairs.y) / 2) };
}
