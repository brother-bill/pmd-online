import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { GateTranslate } from '../dungeon-select-dialog/gate-rows';

/**
 * The Set Out Exploring gate's category rail (doc 69 §4 [N], as decided
 * 2026-11-03 after the owner's playtest: "Featured/Events/Raids should all
 * combine into one … Events tab and we can filter by event types").
 *
 * - **Story**: the approved acts from `CAMPAIGN_ROUTE`, each folding its
 *   places, required ones marked in words.
 * - **Free Exploration**: every region as a group with its places nested.
 * - **Events**: everything time-boxed or special in one list: the weekly
 *   raid, the Pit of 104 Trials ("Trials"), Jirachi's Week and dated
 *   `GATE_EVENTS`, with type chips (`EVENT_KINDS`) to narrow it.
 * - **Regions** (R2): dormant; it exists only once a region has a map
 *   (`mapSceneKey`), which none has yet.
 *
 * Featured is gone (it duplicated Story), and so are separate Raids. A tab
 * with nothing in it is hidden rather than shown empty.
 */
export type GateTab = 'story' | 'free' | 'events' | 'regions';

/** Rail order. */
export const GATE_TABS: readonly GateTab[] = ['story', 'free', 'events', 'regions'];

/** The tabs the "Has requests" filter applies to. */
export const FILTERED_GATE_TABS: ReadonlySet<GateTab> = new Set<GateTab>(['story', 'free']);

/** The Events tab's type chips: what kind of entry a row is. */
export type EventKind = 'raid' | 'trials' | 'event';
export const EVENT_KINDS: readonly EventKind[] = ['event', 'raid', 'trials'];
/** The Events tab's chip choice: one kind, or every kind. */
export type EventFilter = EventKind | 'all';

/** Decorative rail glyphs: the tab's name always stands beside it. */
const GLYPH: Readonly<Record<GateTab, string>> = {
    story: '▤',
    free: '◎',
    events: '✦',
    regions: '◈',
};

const NAME_KEY: Readonly<Record<GateTab, string>> = {
    story: 'set_out.tab.story.name',
    free: 'set_out.tab.free.name',
    events: 'set_out.tab.events.name',
    regions: 'set_out.tab.regions.name',
};

const EMPTY_KEY: Readonly<Record<GateTab, string>> = {
    story: 'set_out.empty.story',
    free: 'set_out.empty.free',
    events: 'set_out.empty.events',
    regions: 'set_out.empty.regions',
};

/** What the rail needs to say each tab's second line, and which tabs exist. */
export interface GateTabState {
    /** "Act 2 · The Toll" for the act in progress, or null when the approved story is done. */
    readonly currentAct: string | null;
    /** Entries on the Events tab (raid, Trials, events on now); 0 hides the tab. */
    readonly events: number;
    /** Regions with a map to visit. */
    readonly regionsToVisit: number;
    /** Whether any region has a map at all (the Regions tab's existence). */
    readonly regionsTab: boolean;
}

/** The rail's tabs: icon, name and one-line state. Empty tabs are left out. */
export function gateTabs(t: GateTranslate, state: GateTabState): PmdTab<GateTab>[] {
    const detail: Record<GateTab, string> = {
        story: state.currentAct ?? t('set_out.tab.story.detail_done'),
        free: t('set_out.tab.free.detail'),
        events: t('set_out.tab.events.detail_on', { count: state.events }),
        regions: t('set_out.tab.regions.detail', { count: state.regionsToVisit }),
    };
    return GATE_TABS.filter(key => gateTabShown(key, state)).map(key => ({
        key,
        label: t(NAME_KEY[key]),
        detail: detail[key],
        glyph: GLYPH[key],
    }));
}

/** Story and Free Exploration always have something (a locked act still says why); the rest hide while empty. */
export function gateTabShown(
    tab: GateTab,
    state: Pick<GateTabState, 'events' | 'regionsTab' | 'regionsToVisit'>,
): boolean {
    if (tab === 'events') return state.events > 0;
    // A map nobody can walk to yet is nothing to show: hidden until one is open.
    if (tab === 'regions') return state.regionsTab && state.regionsToVisit > 0;
    return true;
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
};

/** The Events tab's chips: "All" and each kind present, or none when only one kind is. */
export function eventChips(t: GateTranslate, present: ReadonlySet<EventKind>): { key: EventFilter; label: string }[] {
    if (present.size < 2) return [];
    return [
        { key: 'all' as const, label: t('set_out.events.all') },
        ...EVENT_KINDS.filter(kind => present.has(kind)).map(kind => ({ key: kind, label: t(EVENT_KIND_KEY[kind]) })),
    ];
}
