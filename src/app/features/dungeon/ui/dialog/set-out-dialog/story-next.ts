import { dungeonNameById } from '../../../../../shared/config/dungeon-registry';
import { placementFor } from '../../../../../shared/config/regions/regions.config';
import type { CampaignRouteAct, StoryLineRoute } from '../../../../story/lib/campaigns/campaign-route';
import type { StoryJournalLine, StoryJournalRow } from '../../../../story/lib/story-journal';
import { storyRun, type WaitingStoryRun } from '../../../../story/config/story-runs.config';
import { plainStoryText } from '../../../../story/ui/dialog/story-text-dialog/story-markup';
import type { GateTranslate } from '../dungeon-select-dialog/gate-rows';
import { actItemId, type SetOutItem } from './set-out-rows';

/**
 * The gate's "next for the story" marker (owner 2026-12-09: players got
 * lost in the Dungeon Gate). One gold marker, on the ONE entry the story
 * needs next, read from the Team Log's Story page (`storyJournalRows`, via
 * `StoryDirectorService.journal()`), so the gate and the log can never point
 * at different places. Pure: the gate hands in the journal, the waiting
 * story runs and its own unlock read.
 */

/** Where the story goes next, as the gate can show it. */
export type StoryNextTarget =
    | {
          readonly kind: 'dungeon';
          readonly dungeonId: string;
          readonly campaignId: string;
          /** The Team Log's own "Next: …" line for it: the marker's words. */
          readonly reason: StoryJournalLine;
      }
    | {
          readonly kind: 'story-run';
          readonly runId: string;
          readonly campaignId: string;
          /** The run's waiting line (R74): the marker's words. */
          readonly reasonKey: string;
      };

/**
 * The entry the story needs next, or null when it needs nothing the gate
 * holds. Acts are read in the journal's order (campaign order); the first
 * act IN PROGRESS that points into the gate wins:
 *
 * 1. Its journal `next` names a dungeon the player can enter: that dungeon.
 *    The journal's own line, never a second rule, so "go back to Wish Cave"
 *    marks Wish Cave here too.
 * 2. Else a story run of that act is waiting to be started (R74): that run.
 *
 * An act whose next step is elsewhere (the square, the Landing, the next
 * game day, dusk) or behind a door still shut points at nothing here, and
 * the next act in progress is asked. None: no marker at all.
 */
export function storyNextTarget(
    journal: readonly StoryJournalRow[],
    waitingRuns: readonly WaitingStoryRun[],
    isUnlocked: (dungeonId: string) => boolean,
): StoryNextTarget | null {
    for (const row of journal) {
        if (row.status !== 'in-progress') continue;
        const dungeonId = row.next?.dungeonId;
        if (row.next && dungeonId && isUnlocked(dungeonId)) {
            return { kind: 'dungeon', dungeonId, campaignId: row.id, reason: row.next };
        }
        for (const run of waitingRuns) {
            if (run.campaignId !== row.id) continue;
            const def = storyRun(run.runId);
            if (def) return { kind: 'story-run', runId: run.runId, campaignId: row.id, reasonKey: def.waitingKey };
        }
    }
    return null;
}

/**
 * Is this item the target itself? On the Story tab, only under the
 * target's own act when the route places it in one.
 */
function isTargetItem(item: SetOutItem, target: StoryNextTarget, acts: ReadonlySet<string>): boolean {
    const row = item.row;
    if (item.campaignId !== null && acts.size > 0 && !acts.has(item.campaignId)) return false;
    if (target.kind === 'dungeon') return row.kind === 'dungeon' && row.def.id === target.dungeonId;
    return row.kind === 'story-run' && row.runId === target.runId;
}

/** The fold headers that hold the target, innermost first: a route, its region, its act. */
function holderIds(target: StoryNextTarget, acts: readonly CampaignRouteAct[]): string[] {
    const out: string[] = [];
    if (target.kind === 'dungeon') {
        const placement = placementFor(target.dungeonId);
        // A region is not a list row (Free Exploration's strip picks it); its strip button carries the marker instead.
        if (placement?.threadId) out.push(`route:${placement.threadId}`);
    }
    for (const act of acts) out.push(actItemId(act));
    return out;
}

/** The target's own acts, in every story line: its campaign's, holding the place when it is one. */
function targetActs(target: StoryNextTarget, lines: readonly StoryLineRoute[]): CampaignRouteAct[] {
    return lines.flatMap(line =>
        line.acts.filter(
            act =>
                act.campaignId === target.campaignId &&
                (target.kind === 'story-run' || act.dungeonIds.includes(target.dungeonId)),
        ),
    );
}

/**
 * Which item of the list on screen carries the marker: the target's own row
 * (the first, so one marker even when a place is listed twice), else, while
 * the target is folded away, the CLOSED header that opens onto it, so the
 * player still sees where to press. An open header never takes it (the
 * filter can leave a header open with the place left out). Null when the
 * list shows neither (the Story tab showing another story line among them:
 * `storyNextLineId` names the picker button that carries it then).
 */
export function storyNextItemId(
    items: readonly SetOutItem[],
    target: StoryNextTarget | null,
    lines: readonly StoryLineRoute[],
): string | null {
    if (!target) return null;
    const acts = targetActs(target, lines);
    const campaignIds = new Set(acts.map(act => act.campaignId));
    const own = items.find(item => isTargetItem(item, target, campaignIds));
    if (own) return own.id;
    for (const id of holderIds(target, acts)) {
        const header = items.find(item => item.id === id);
        if (header && 'expanded' in header.row && header.row.expanded === false) return header.id;
    }
    return null;
}

/** The story line the target's act belongs to, or null when no playable line holds it. */
export function storyNextLineId(target: StoryNextTarget | null, lines: readonly StoryLineRoute[]): string | null {
    if (!target) return null;
    return lines.find(line => line.acts.some(act => act.campaignId === target.campaignId))?.line.id ?? null;
}

/**
 * The marker's reason in words, for a screen reader (the gold and the flag
 * never carry it alone): the Team Log's own "Next: …" line, its names
 * resolved as the log resolves them, or the story run's waiting line.
 */
export function storyNextReason(t: GateTranslate, target: StoryNextTarget): string {
    if (target.kind === 'story-run') return t(target.reasonKey);
    const line = target.reason;
    const params: Record<string, string | number> = { ...line.params };
    if (line.dungeonId) params['dungeon'] = dungeonNameById(t, line.dungeonId) ?? line.dungeonId;
    if (line.campaignNameKey) params['name'] = t(line.campaignNameKey);
    return plainStoryText(t(line.key, params));
}
