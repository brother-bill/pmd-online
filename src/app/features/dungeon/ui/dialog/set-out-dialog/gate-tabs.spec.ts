import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../testing/en-pack';
import {
    FILTERED_GATE_TABS,
    defaultGateTab,
    eventChips,
    gateEmptyText,
    gateTabs,
    type EventKind,
    type GateTabState,
} from './gate-tabs';

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const BASE: GateTabState = { currentAct: null, events: 0, regionsToVisit: 0, regionsTab: false };

/** The rail (doc 69 §4 [N], decided 2026-11-03): Story, Free Exploration, Events; empty tabs hidden. */
describe('gate tabs', () => {
    it('Story and Free always; Events only with something on; Regions only once a region has a map', () => {
        expect(gateTabs(t, BASE).map(tab => tab.key)).toEqual(['story', 'free']);
        expect(gateTabs(t, { ...BASE, events: 2 }).map(tab => tab.key)).toEqual(['story', 'free', 'events']);
        const withRegions = gateTabs(t, { ...BASE, regionsTab: true, regionsToVisit: 2 });
        expect(withRegions.map(tab => tab.key)).toContain('regions');
        expect(withRegions.find(tab => tab.key === 'regions')!.detail).toBe(t('set_out.tab.regions.detail', { count: 2 }));
        // A region map exists but none is open yet: still hidden.
        expect(gateTabs(t, { ...BASE, regionsTab: true, regionsToVisit: 0 }).map(tab => tab.key)).not.toContain('regions');
    });

    it('opens on Story when a scene is waiting, else on Free Exploration', () => {
        expect(defaultGateTab(true)).toBe('story');
        expect(defaultGateTab(false)).toBe('free');
    });

    it('second lines: the current act, events on now', () => {
        const tabs = gateTabs(t, { ...BASE, currentAct: 'Act 2 · The Toll', events: 1 });
        const detail = Object.fromEntries(tabs.map(tab => [tab.key, tab.detail]));
        expect(detail['story']).toBe('Act 2 · The Toll');
        expect(detail['events']).toBe(t('set_out.tab.events.detail_on', { count: 1 }));
        expect(gateTabs(t, BASE).find(tab => tab.key === 'story')!.detail).toBe(t('set_out.tab.story.detail_done'));
    });

    it('type chips: All plus each kind present, none when only one kind is on', () => {
        expect(eventChips(t, new Set<EventKind>(['raid']))).toEqual([]);
        expect(eventChips(t, new Set<EventKind>(['trials', 'raid'])).map(chip => chip.key)).toEqual(['all', 'raid', 'trials']);
        expect(eventChips(t, new Set<EventKind>(['event', 'raid']))[0].label).toBe(t('set_out.events.all'));
    });

    it('the filter applies to Story and Free only, and has its own empty sentence', () => {
        expect([...FILTERED_GATE_TABS].sort()).toEqual(['free', 'story']);
        expect(gateEmptyText(t, 'free', true)).toBe(t('set_out.empty.filtered'));
        expect(gateEmptyText(t, 'events')).toBe(t('set_out.empty.events'));
    });
});
