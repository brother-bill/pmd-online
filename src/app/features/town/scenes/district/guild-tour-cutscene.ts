import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryScript } from '../../../story/lib/story-script';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * A1-4's town tour (R84): Ampharos walks the team from his desk in the
 * square to the guild hall, and says a word about each place on the way.
 *
 * Three legs, each told by the map it is on and handed to the next by
 * `guild-tour-handoff.ts`:
 *
 * - the square (`playSquareTour`): the stalls a new team uses first (the
 *   Kecleon shop, Persian's bank, the job board, the dungeon gate), the
 *   guild's stairs east of Ampharos's shop ("We will come back to it"),
 *   then the north road;
 * - the Guild Grounds (`playGroundsTour`): Spinda's café, Marowak's dojo,
 *   the Colosseum and the Play Yard, each said as open or as something to
 *   come by its own gate, then the Pelipper Post Office ("Pelipper and
 *   Pelipper", doc 87 §4, G-5), then the road back down to the square: the
 *   Grounds are the guild's training grounds, and the guild is under the
 *   square (doc 87 §3, §4);
 * - the square again (`playStairsTour`): the camera comes down the north
 *   road to the stairs, and the host takes the team down them into the
 *   hall, which it arrives in at the stairs' foot.
 *
 * Nobody is staged: the camera goes to each place and Ampharos's voice and
 * face speak over it (his desk stays where it is in the square). Reduced
 * motion cuts the camera instead of panning it.
 *
 * The skip is the desk's question (`askGuildTour`), a story-box choice, so
 * it is answered by key, pad or pointer like any other. Nothing here
 * records the beat: the hall does, once the induction has played there.
 */

/** Ampharos, the Lampkeeper (doc 15 A1-4's Guildmaster): the guide. */
export const TOUR_GUIDE = { species: 'Ampharos', dexNo: 181 } as const;

/** Every face the tour can show: the guide's, the hero's and the Partner's come from the cast. */
export const GUILD_TOUR_DEX_NOS: readonly number[] = [TOUR_GUIDE.dexNo];

/** The desk's question: the tour, or straight to the hall. */
export const GUILD_TOUR_CHOICE = {
    id: 'guild-tour',
    prompt: 'story.act1.guild.tour.ask',
    options: ['tour', 'skip'],
} as const;

export type GuildTourAnswer = (typeof GUILD_TOUR_CHOICE.options)[number];

/** How long a pan from one place to the next takes. */
export const GUILD_TOUR_PAN_MS = 900;

/** A stop in the square: a station on the map, and Ampharos's word about it. */
export interface SquareTourStop {
    station: string;
    line: string;
}

/** The guild's stairs in the square (`SQUARE_STATIONS`' `stairs`, doc 87 §3): a tour stop, and where it ends. */
export const GUILD_STAIRS_STOP = 'stairs';

/** The square's stops, in the order the camera visits them. */
export const SQUARE_TOUR_STOPS: readonly SquareTourStop[] = [
    { station: 'shop', line: 'story.act1.guild.tour.square.shop' },
    { station: 'bank', line: 'story.act1.guild.tour.square.bank' },
    { station: 'board', line: 'story.act1.guild.tour.square.board' },
    { station: 'gate', line: 'story.act1.guild.tour.square.gate' },
    { station: GUILD_STAIRS_STOP, line: 'story.act1.guild.tour.square.stairs' },
];

/** The places on the Guild Grounds the tour names. */
export type GroundsTourPlace = 'cafe' | 'dojo' | 'colosseum' | 'yard';

/** A stop on the Guild Grounds: which place, and the station that stands for it there. */
export interface GroundsTourStop {
    place: GroundsTourPlace;
    station: string;
}

/** The Grounds' stops, in the order the camera visits them (`NORTH_STATIONS` keys). */
export const GROUNDS_TOUR_STOPS: readonly GroundsTourStop[] = [
    { place: 'cafe', station: 'restaurant' },
    { place: 'dojo', station: 'dojo' },
    { place: 'colosseum', station: 'colosseum' },
    { place: 'yard', station: 'yard' },
];

/**
 * The Pelipper Post Office's door (`NORTH_STATIONS`' `postoffice`, doc 87 §2):
 * the Grounds leg's last stop before the road home. Not gated: the door is
 * always open, whatever the counter inside says.
 */
export const GROUNDS_POST_STOP = { station: 'postoffice', line: 'story.act1.guild.tour.grounds.post' } as const;

/** What Ampharos says about a place: what it is when open, what it will be when it is not yet. */
export function groundsStopLine(place: GroundsTourPlace, open: boolean): string {
    return `story.act1.guild.tour.grounds.${place}.${open ? 'open' : 'soon'}`;
}

/** Everything the tour needs from the map it is told on. */
export interface GuildTourContext {
    scene: Phaser.Scene;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    reducedMotion(): boolean;
    /** Where a station stands on this map; null passes that stop over (a map without it). */
    placeAt(station: string): StagePoint | null;
    /** Where this leg leaves the map: the square's north road, the Grounds' road back to the square. */
    onward(): StagePoint | null;
}

function guide(ctx: GuildTourContext): ReturnType<StoryScript['as']> {
    return ctx.script.as({ ...TOUR_GUIDE, name: ctx.speciesName(TOUR_GUIDE.species) });
}

/** Cut (reduced motion) or pan the camera to a point; either way the follow stops. */
async function lookAt(ctx: GuildTourContext, point: StagePoint): Promise<void> {
    if (ctx.reducedMotion()) {
        const camera = ctx.scene.cameras.main;
        camera.stopFollow();
        camera.centerOn(point.x, point.y);
        return;
    }
    await ctx.director.panTo(point, GUILD_TOUR_PAN_MS);
}

/**
 * R34: A1-3 ends on the Partner's "Ampharos should hear about this"
 * (`story.act1.alakazam.after.2`), and the desk is the next time the team
 * meets him. So he hears it first: the Partner tells him about Team Alakazam
 * and the silent forest, and he takes it as the town having seen what the
 * team can do (his closed-desk line, `story.act1.guild.closed.1`).
 */
export const GUILD_DESK_NEWS = {
    partner: 'story.act1.guild.tour.news.1',
    master: ['story.act1.guild.tour.news.2', 'story.act1.guild.tour.news.3'],
} as const;

/** At the desk, before the question: the Team Alakazam news, told to Ampharos. */
export async function playDeskNews(ctx: GuildTourContext): Promise<void> {
    const master = guide(ctx);
    await ctx.say([
        ctx.script.partner(GUILD_DESK_NEWS.partner, 'Determined'),
        master(GUILD_DESK_NEWS.master[0], 'Surprised'),
        master(GUILD_DESK_NEWS.master[1], 'Happy'),
    ]);
}

/** At the desk: the tour, or straight to the hall. Anything but Skip is the tour. */
export async function askGuildTour(ctx: GuildTourContext): Promise<GuildTourAnswer> {
    const { script } = ctx;
    const line = script.choice(
        GUILD_TOUR_CHOICE.id,
        GUILD_TOUR_CHOICE.prompt,
        [...GUILD_TOUR_CHOICE.options],
        { ...TOUR_GUIDE, name: ctx.speciesName(TOUR_GUIDE.species) },
        'Happy',
    );
    const result = await ctx.say([line]);
    return result[GUILD_TOUR_CHOICE.id] === 'skip' ? 'skip' : 'tour';
}

/**
 * Skip: the camera to the stairs right behind the desk, one word, then the
 * host takes the team straight down them into the hall.
 */
export async function playTourSkip(ctx: GuildTourContext): Promise<void> {
    const master = guide(ctx);
    const stairs = ctx.placeAt(GUILD_STAIRS_STOP);
    if (stairs) await lookAt(ctx, stairs);
    await ctx.say([master('story.act1.guild.tour.skip.1', 'Happy'), master('story.act1.guild.tour.inside')]);
}

/** The square's leg: its stalls, then the road north. The host hands off to the Guild Grounds. */
export async function playSquareTour(ctx: GuildTourContext): Promise<void> {
    const master = guide(ctx);
    await ctx.say([master('story.act1.guild.tour.square.intro', 'Happy')]);
    for (const stop of SQUARE_TOUR_STOPS) {
        const at = ctx.placeAt(stop.station);
        if (!at) continue;
        await lookAt(ctx, at);
        await ctx.say([master(stop.line)]);
    }
    const road = ctx.onward();
    if (road) await lookAt(ctx, road);
    await ctx.say([
        master('story.act1.guild.tour.square.north', 'Happy'),
        ctx.script.partner('story.act1.guild.tour.square.partner', 'Happy'),
    ]);
}

/**
 * The Guild Grounds' leg: each place as open or still to come (`isOpen`,
 * the place's own gate), the post office, then the road back down to the
 * square, where the guild is. The host hands off to the square's last leg
 * (`playStairsTour`).
 */
export async function playGroundsTour(
    ctx: GuildTourContext,
    isOpen: (place: GroundsTourPlace) => boolean,
): Promise<void> {
    const master = guide(ctx);
    // The arrival's fade-in first: the first line is said over the lawn, not over black.
    await ctx.director.wait(500);
    await ctx.say([master('story.act1.guild.tour.grounds.intro', 'Happy')]);
    for (const stop of GROUNDS_TOUR_STOPS) {
        const at = ctx.placeAt(stop.station);
        if (!at) continue;
        await lookAt(ctx, at);
        await ctx.say([master(groundsStopLine(stop.place, isOpen(stop.place)))]);
    }
    const post = ctx.placeAt(GROUNDS_POST_STOP.station);
    if (post) {
        await lookAt(ctx, post);
        await ctx.say([master(GROUNDS_POST_STOP.line)]);
    }
    const road = ctx.onward();
    if (road) await lookAt(ctx, road);
    await ctx.say([
        master('story.act1.guild.tour.grounds.hall', 'Happy'),
        ctx.script.partner('story.act1.guild.tour.grounds.partner', 'Surprised'),
    ]);
}

/**
 * The square's last leg: back from the Grounds at the north road's landing,
 * the camera pans down the road to the guild's stairs (cut under reduced
 * motion), and the host takes the team down them. The host hands off to the
 * hall, arriving at the stairs' foot.
 */
export async function playStairsTour(ctx: GuildTourContext): Promise<void> {
    const master = guide(ctx);
    // The arrival's fade-in first: the camera moves over the square, not over black.
    await ctx.director.wait(500);
    const stairs = ctx.placeAt(GUILD_STAIRS_STOP);
    if (stairs) await lookAt(ctx, stairs);
    await ctx.say([
        master('story.act1.guild.tour.stairs.1', 'Happy'),
        ctx.script.partner('story.act1.guild.tour.stairs.partner', 'Happy'),
        master('story.act1.guild.tour.inside'),
    ]);
}
