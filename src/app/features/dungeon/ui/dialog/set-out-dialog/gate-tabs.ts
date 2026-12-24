import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { GateTranslate } from '../dungeon-select-dialog/gate-rows';

/**
 * The Set Out Exploring gate's category rail (doc 69 §4 [N], as decided
 * 2026-11-03 after the owner's playtest: "Featured/Events/Raids should all
 * combine into one … Events tab and we can filter by event types").
 *
 * - **Story**: one story line at a time (`storyLineRoutes`, #6365 item 4),
 *   its acts each folding their places, required ones marked in words. With
 *   one playable line its name is a heading; with two or more, a picker
 *   strip over the list chooses it.
 * - **Free Exploration**: one region at a time, picked on a strip of region
 *   buttons over the list (owner 2026-12-12, #6365 item 3), with the picked
 *   region's Visit at the strip's end. The Regions tab that listed the
 *   Visits on their own is gone into it.
 * - **Events**: everything time-boxed or special in one list: the weekly
 *   raid, the Pit of 104 Trials ("Trials"), the Daily Descent and the
 *   Weekly Trial ("Seeded", doc 87 §4.4), Jirachi's Week and dated
 *   `GATE_EVENTS`, with type chips (`EVENT_KINDS`) to narrow it.
 * - **Favorites**: the dungeons the player starred (owner 2026-12-24), from
 *   every region in one list. Last, so the other tabs keep their places.
 *
 * Featured is gone (it duplicated Story), and so are separate Raids. A tab
 * with nothing in it is hidden rather than shown empty; Favorites stays while
 * it is the open tab, so taking the last star off does not take the tab away
 * from under the player.
 */
export type GateTab = 'story' | 'free' | 'events' | 'favorites';

/** Rail order. */
export const GATE_TABS: readonly GateTab[] = ['story', 'free', 'events', 'favorites'];

/** The tabs the "Has requests" filter applies to. */
export const FILTERED_GATE_TABS: ReadonlySet<GateTab> = new Set<GateTab>(['story', 'free']);

/** The Events tab's type chips: what kind of entry a row is. */
export type EventKind = 'raid' | 'trials' | 'event' | 'seeded';
export const EVENT_KINDS: readonly EventKind[] = ['event', 'raid', 'trials', 'seeded'];
/** The Events tab's chip choice: one kind, or every kind. */
export type EventFilter = EventKind | 'all';

/** Decorative rail glyphs: the tab's name always stands beside it. */
const GLYPH: Readonly<Record<GateTab, string>> = {
    story: '▤',
    free: '◎',
    events: '✦',
    favorites: '★',
};

const NAME_KEY: Readonly<Record<GateTab, string>> = {
    story: 'set_out.tab.story.name',
    free: 'set_out.tab.free.name',
    events: 'set_out.tab.events.name',
    favorites: 'set_out.tab.favorites.name',
};

const EMPTY_KEY: Readonly<Record<GateTab, string>> = {
    story: 'set_out.empty.story',
    free: 'set_out.empty.free',
    events: 'set_out.empty.events',
    favorites: 'set_out.empty.favorites',
};

/** What the rail needs to say each tab's second line, and which tabs exist. */
export interface GateTabState {
    /** "Act 2 · The Toll" for the act in progress, or null when the approved story is done. */
    readonly currentAct: string | null;
    /** Entries on the Events tab (raid, Trials, events on now); 0 hides the tab. */
    readonly events: number;
    /** Something is starred, or Favorites is the open tab; false hides the tab. */
    readonly favorites: boolean;
}

/**
 * The rail's tabs: icon, name and, only where it carries status, a second
 * line (#6365 item 2): Story's current act, Events' "N on now". Free
 * Exploration has none (its old "All open places" said nothing), and neither
 * has Favorites. Empty tabs are left out.
 */
export function gateTabs(t: GateTranslate, state: GateTabState): PmdTab<GateTab>[] {
    const detail: Record<GateTab, string | undefined> = {
        story: state.currentAct ?? t('set_out.tab.story.detail_done'),
        free: undefined,
        events: t('set_out.tab.events.detail_on', { count: state.events }),
        favorites: undefined,
    };
    return GATE_TABS.filter(key => gateTabShown(key, state)).map(key => {
        const line = detail[key];
        return { key, label: t(NAME_KEY[key]), glyph: GLYPH[key], ...(line ? { detail: line } : {}) };
    });
}

/** Story and Free Exploration always have something (a locked act still says why); Events and Favorites hide while empty. */
export function gateTabShown(tab: GateTab, state: Pick<GateTabState, 'events' | 'favorites'>): boolean {
    if (tab === 'events') return state.events > 0;
    return tab === 'favorites' ? state.favorites : true;
}

/**
 * The tab the gate opens on: Story when a story scene is waiting in a
 * place the player can enter, else Free Exploration.
 */
export function defaultGateTab(storyWaiting: boolean): GateTab {
    return storyWaiting ? 'story' : 'free';
}

export function gateTabName(t: GateTranslate, tab: GateTab): string {
    return t(NAME_KEY[tab]);
}

/** The sentence an empty tab shows in place of its list (the filters have their own). */
export function gateEmptyText(t: GateTranslate, tab: GateTab, filtered = false): string {
    return filtered ? t('set_out.empty.filtered') : t(EMPTY_KEY[tab]);
}

const EVENT_KIND_KEY: Readonly<Record<EventKind, string>> = {
    event: 'set_out.events.kind.event',
    raid: 'set_out.events.kind.raid',
    trials: 'set_out.events.kind.trials',
    seeded: 'set_out.events.kind.seeded',
};

/** The Events tab's chips: "All" and each kind present, or none when only one kind is. */
export function eventChips(t: GateTranslate, present: ReadonlySet<EventKind>): { key: EventFilter; label: string }[] {
    if (present.size < 2) return [];
    return [
        { key: 'all' as const, label: t('set_out.events.all') },
        ...EVENT_KINDS.filter(kind => present.has(kind)).map(kind => ({ key: kind, label: t(EVENT_KIND_KEY[kind]) })),
    ];
}
