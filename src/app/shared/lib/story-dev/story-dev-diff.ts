/**
 * What a story-browser jump changed (owner, 2026-11-01: "jump anywhere and
 * immediately SEE what that point changes"). The service snapshots the save's
 * record before and after every write (`StoryDevService.snapshotRecord`),
 * and this module turns the two into one readout: dungeons newly unlocked
 * (the `evaluateUnlocks` delta), beats and flags newly set, town features
 * newly remembered, clears recorded, the rank tier. Everything that went the
 * OTHER way is listed too, because a jump backwards along the line wipes the
 * save and the owner should see that plainly.
 *
 * Developer-only, so English inline. Pure: no Angular.
 */

/** The save's story record, as sets of ids, at one instant. */
export interface StoryDevRecord {
    /** Beats marked played (service-level ids, no `spine.` prefix). */
    beats: readonly string[];
    /** Story flags that are true. */
    flags: readonly string[];
    /** Dungeons cleared. */
    clears: readonly string[];
    /** Dungeons the unlock web has open (`evaluateUnlocks(...).dungeons`). */
    dungeons: readonly string[];
    /** Town features remembered (`FeatureGateService.refresh()`'s true rows). */
    gates: readonly string[];
    rankTier: number;
}

export interface StoryDevDelta {
    added: readonly string[];
    removed: readonly string[];
}

export interface StoryDevDiff {
    beats: StoryDevDelta;
    flags: StoryDevDelta;
    clears: StoryDevDelta;
    dungeons: StoryDevDelta;
    gates: StoryDevDelta;
    /** Null when the tier did not move. */
    rank: { before: number; after: number } | null;
}

export function emptyStoryDevRecord(): StoryDevRecord {
    return { beats: [], flags: [], clears: [], dungeons: [], gates: [], rankTier: 1 };
}

function delta(before: readonly string[], after: readonly string[]): StoryDevDelta {
    const was = new Set(before);
    const is = new Set(after);
    return {
        added: [...is].filter(id => !was.has(id)).sort(),
        removed: [...was].filter(id => !is.has(id)).sort(),
    };
}

export function diffStoryDevRecords(before: StoryDevRecord, after: StoryDevRecord): StoryDevDiff {
    return {
        beats: delta(before.beats, after.beats),
        flags: delta(before.flags, after.flags),
        clears: delta(before.clears, after.clears),
        dungeons: delta(before.dungeons, after.dungeons),
        gates: delta(before.gates, after.gates),
        rank: before.rankTier === after.rankTier ? null : { before: before.rankTier, after: after.rankTier },
    };
}

export function storyDevDiffIsEmpty(diff: StoryDevDiff): boolean {
    const deltas = [diff.beats, diff.flags, diff.clears, diff.dungeons, diff.gates];
    return diff.rank === null && deltas.every(d => d.added.length === 0 && d.removed.length === 0);
}

/** How ids read in the lines: a dungeon by its display name, a feature by its name. */
export interface StoryDevDiffNames {
    dungeon: (id: string) => string;
    gate: (id: string) => string;
}

const PLAIN: StoryDevDiffNames = { dungeon: id => id, gate: id => id };

/**
 * The readout, one line per kind that moved, newly-opened things first.
 * `['Nothing changed.']` when the two records match.
 */
export function describeStoryDevDiff(diff: StoryDevDiff, names: StoryDevDiffNames = PLAIN): string[] {
    if (storyDevDiffIsEmpty(diff)) return ['Nothing changed.'];
    const lines: string[] = [];
    const line = (label: string, ids: readonly string[], name: (id: string) => string = id => id) => {
        if (ids.length) lines.push(`${label}: ${ids.map(name).join(', ')}.`);
    };
    line('Dungeons unlocked', diff.dungeons.added, names.dungeon);
    line('Features opened', diff.gates.added, names.gate);
    line('Beats set', diff.beats.added);
    line('Flags set', diff.flags.added);
    line('Clears recorded', diff.clears.added, names.dungeon);
    if (diff.rank) lines.push(`Rank tier ${diff.rank.before} to ${diff.rank.after}.`);
    line('Dungeons locked again', diff.dungeons.removed, names.dungeon);
    line('Features closed again', diff.gates.removed, names.gate);
    line('Beats cleared', diff.beats.removed);
    line('Flags cleared', diff.flags.removed);
    line('Clears removed', diff.clears.removed, names.dungeon);
    return lines;
}
