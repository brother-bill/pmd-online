/**
 * Story lines: the level above a campaign (#6365's Set Out Story picker).
 *
 * A campaign is one act. A story line groups acts into a story a player picks
 * ("Main Story": Acts 1 to 3), and each act campaign names its line and its
 * act number (`StoryCampaign.line`). Campaigns with no line (the square, the
 * epilogues, an act not approved yet) belong to no story and the picker never
 * lists them.
 *
 * A mutable map, like the campaign registry and for the same reason: a lazily
 * loaded bundle (a player-made story, #6274/#6275, doc 87) calls
 * `registerStoryLine()` and `registerStoryCampaign()` on load and the picker
 * lists it from then on, with no rebuild of a frozen list.
 *
 * Registration is idempotent by id: re-registering replaces.
 */
import { playableStoryCampaigns } from './campaign-registry';

export interface StoryLine {
    id: string;
    /** A full i18n key ("story.line.main.name"), never a template. */
    nameKey: string;
    /** Sort key; ties break on id. */
    order: number;
    /** One line for the picker, a full i18n key. */
    blurbKey?: string;
}

/** The built-in line's id: Acts 1, 2 and 3 tag themselves with it. */
export const MAIN_STORY_LINE_ID = 'main';

/**
 * The story the game ships with. "Main Story" because nothing in the story
 * data names it (owner, 2026-12-12).
 */
export const MAIN_STORY_LINE: StoryLine = {
    id: MAIN_STORY_LINE_ID,
    nameKey: 'story.line.main.name',
    order: 0,
};

const lines = new Map<string, StoryLine>();

/** Add (or replace, by id) a story line. Returns it. */
export function registerStoryLine(line: StoryLine): StoryLine {
    lines.set(line.id, line);
    return line;
}

/** Remove a line: for specs and for unloading a bundle. Its campaigns stay registered. */
export function unregisterStoryLine(id: string): void {
    lines.delete(id);
}

/**
 * Drop every line. For specs: module singletons are shared across spec files
 * in this builder (see the app CLAUDE.md), so a spec that registers a fixture
 * line clears it in `afterEach` and puts the built-in one back
 * (`installBuiltInStoryCampaigns()` registers it).
 */
export function clearStoryLines(): void {
    lines.clear();
}

/** Every registered line, in `order` then id. */
export function storyLines(): readonly StoryLine[] {
    return [...lines.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function storyLine(id: string): StoryLine | undefined {
    return lines.get(id);
}

/**
 * The lines real play can start: each with at least one playable campaign
 * (`playableStoryCampaigns`, so an unreleased act counts only under
 * `preview`, the dev story slot).
 */
export function playableStoryLines(opts: { preview: boolean }): readonly StoryLine[] {
    const withCampaign = new Set(playableStoryCampaigns(opts).flatMap(campaign => (campaign.line ? [campaign.line.id] : [])));
    return storyLines().filter(line => withCampaign.has(line.id));
}
