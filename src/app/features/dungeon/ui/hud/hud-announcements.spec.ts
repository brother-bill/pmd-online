import { describe, expect, it } from 'vitest';
import { EMPTY_HUD_WATCH, hudAnnouncements, type HudWatch, type HudWatchMember } from './hud-announcements';

/** Crossings, never levels (doc 69 §6.1, ticket H7). */
describe('hudAnnouncements (doc 69 §6.1, H7)', () => {
    const member = (over: Partial<HudWatchMember> = {}): HudWatchMember => ({
        id: 'ally-1',
        name: 'Bulbasaur',
        hp: 20,
        maxHp: 20,
        down: false,
        ...over,
    });
    const leader = (over: Partial<HudWatchMember> = {}) => member({ id: 'leader', name: 'Pikachu', ...over });
    const watch = (over: Partial<HudWatch> = {}): HudWatch => ({ ...EMPTY_HUD_WATCH, leader: leader(), team: [member()], ...over });

    it('says nothing for a starting state or an unchanged one', () => {
        expect(hudAnnouncements(EMPTY_HUD_WATCH, watch(), false)).toEqual([]);
        expect(hudAnnouncements(watch(), watch(), false)).toEqual([]);
    });

    it('says a teammate went down, urgently, unless the log already says it', () => {
        const next = watch({ team: [member({ hp: 0, down: true })] });
        expect(hudAnnouncements(watch(), next, false)).toEqual([
            { key: 'dungeon.hud.announce.down', params: { name: 'Bulbasaur' }, urgent: true },
        ]);
        expect(hudAnnouncements(watch(), next, true)).toEqual([]);
    });

    it('says low HP once on the crossing, and again only after recovering', () => {
        const low = watch({ team: [member({ hp: 5 })] });
        expect(hudAnnouncements(watch(), low, true)).toEqual([
            { key: 'dungeon.hud.announce.low_hp', params: { name: 'Bulbasaur' }, urgent: false },
        ]);
        const lower = watch({ team: [member({ hp: 3 })] });
        expect(hudAnnouncements(low, lower, true)).toEqual([]);
        expect(hudAnnouncements(lower, watch(), true)).toEqual([]);
        expect(hudAnnouncements(watch(), low, true)).toHaveLength(1);
    });

    it('says the leader’s own low HP urgently, with its own words', () => {
        const next = watch({ leader: leader({ hp: 4 }) });
        expect(hudAnnouncements(watch(), next, true)).toEqual([
            { key: 'dungeon.hud.announce.low_hp_self', params: { name: 'Pikachu' }, urgent: true },
        ]);
    });

    it('says a peer moved to another place', () => {
        const prev = watch({ team: [member({ place: 'B2F' })] });
        const next = watch({ team: [member({ place: 'B3F' })] });
        expect(hudAnnouncements(prev, next, false)).toEqual([
            { key: 'dungeon.hud.announce.moved', params: { name: 'Bulbasaur', place: 'B3F' }, urgent: false },
        ]);
    });

    it('says a known request was done, not one that arrived done', () => {
        const prev = watch({ requests: [{ label: 'Rescue Caterpie', done: false }] });
        const next = watch({
            requests: [
                { label: 'Rescue Caterpie', done: true },
                { label: 'Deliver an Apple', done: true },
            ],
        });
        expect(hudAnnouncements(prev, next, false)).toEqual([
            { key: 'dungeon.hud.announce.request_done', params: { label: 'Rescue Caterpie' }, urgent: false },
        ]);
    });
});
