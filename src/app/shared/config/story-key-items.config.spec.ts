import { heldKeyItems, STORY_KEY_ITEMS } from './story-key-items.config';
import type { StoryKeyItemId } from './story-key-items.config';
import { ACT4_BEATS } from '../../features/story/lib/campaigns/act4.campaign';
import { ACT4_EPILOGUE_BEATS } from '../../features/story/lib/campaigns/act4-epilogue.campaign';
import { storyBeat } from '../../features/story/lib/campaign-registry';
import { enText } from '../../../testing/en-pack';

const ids = (played: readonly string[]): string[] => heldKeyItems(new Set(played)).map(item => item.def.id);
const stateOf = (played: readonly string[], id: StoryKeyItemId): string | undefined =>
    heldKeyItems(new Set(played)).find(item => item.def.id === id)?.state;

const LOYAL_THREE = [ACT4_BEATS.okidogi, ACT4_BEATS.munkidori, ACT4_BEATS.fezandipiti];

describe('STORY_KEY_ITEMS (doc 71 §15 items 6, 15; §21 item 6)', () => {
    it('lists the three masks, the Stellar Lamp, the ribbon and the two bells once each', () => {
        expect(STORY_KEY_ITEMS.map(def => def.id).sort()).toEqual(
            [
                'chime-bell',
                'cornerstone-mask',
                'enamorus-ribbon',
                'hearthflame-mask',
                'partner-bell',
                'stellar-lamp',
                'wellspring-mask',
            ].sort(),
        );
    });

    it('reads the beats Act 4 and its epilogue write, never a made-up one', () => {
        for (const def of STORY_KEY_ITEMS) {
            expect(storyBeat(def.grantedBy), `${def.id} grantedBy`).toBeDefined();
            if (def.endedBy) expect(storyBeat(def.endedBy.beat), `${def.id} endedBy`).toBeDefined();
        }
    });

    it('hands each item over at the beat the playout names', () => {
        const granted = Object.fromEntries(STORY_KEY_ITEMS.map(def => [def.id, def.grantedBy]));
        expect(granted).toEqual({
            'cornerstone-mask': ACT4_BEATS.okidogi,
            'wellspring-mask': ACT4_BEATS.munkidori,
            'hearthflame-mask': ACT4_BEATS.fezandipiti,
            'stellar-lamp': ACT4_BEATS.terapagos,
            'enamorus-ribbon': ACT4_BEATS.enamorus,
            'partner-bell': ACT4_BEATS.farewell,
            'chime-bell': ACT4_EPILOGUE_BEATS.post,
        });
        const ended = Object.fromEntries(STORY_KEY_ITEMS.map(def => [def.id, def.endedBy?.beat ?? null]));
        expect(ended).toEqual({
            'cornerstone-mask': ACT4_BEATS.ogerpon,
            'wellspring-mask': ACT4_BEATS.ogerpon,
            'hearthflame-mask': ACT4_BEATS.ogerpon,
            'stellar-lamp': null,
            'enamorus-ribbon': ACT4_BEATS.festival,
            'partner-bell': null,
            'chime-bell': null,
        });
    });

    it('carries the bells the way the epilogue says: the hero the Partner\'s, the Partner Chime\'s', () => {
        const holder = (id: StoryKeyItemId) => STORY_KEY_ITEMS.find(def => def.id === id)?.holder;
        expect(holder('partner-bell')).toBe('hero');
        expect(holder('chime-bell')).toBe('partner');
        expect(holder('enamorus-ribbon')).toBe('partner');
    });

    it('has an English name, description and after-line for every row', () => {
        for (const def of STORY_KEY_ITEMS) {
            expect(enText(def.nameKey), def.nameKey).toBeTruthy();
            expect(enText(def.descKey), def.descKey).toBeTruthy();
            if (def.endedBy) expect(enText(def.endedBy.lineKey), def.endedBy.lineKey).toBeTruthy();
        }
    });
});

describe('heldKeyItems', () => {
    it('is empty for a save before Act 4', () => {
        expect(heldKeyItems(new Set())).toEqual([]);
        expect(ids(['act3.complete', ACT4_BEATS.twoSeats, ACT4_BEATS.calyrex])).toEqual([]);
    });

    it('holds each mask from its own Loyal Three, in any order', () => {
        expect(ids([ACT4_BEATS.munkidori])).toEqual(['wellspring-mask']);
        expect(ids([ACT4_BEATS.fezandipiti, ACT4_BEATS.okidogi])).toEqual(['cornerstone-mask', 'hearthflame-mask']);
        expect(stateOf(LOYAL_THREE, 'cornerstone-mask')).toBe('held');
    });

    it('passes every mask on at Ogerpon\'s beat, still listed with its line', () => {
        const items = heldKeyItems(new Set([...LOYAL_THREE, ACT4_BEATS.ogerpon]));
        expect(items.map(item => item.state)).toEqual(['passed-on', 'passed-on', 'passed-on']);
        expect(enText(items[0].def.endedBy!.lineKey)).toBe('Returned to Ogerpon.');
    });

    it('lists the optional lamp and ribbon only when their scenes played', () => {
        const core = [...LOYAL_THREE, ACT4_BEATS.ogerpon, ACT4_BEATS.festival];
        expect(ids(core)).not.toContain('stellar-lamp');
        expect(ids(core)).not.toContain('enamorus-ribbon');
        expect(stateOf([...core, ACT4_BEATS.terapagos], 'stellar-lamp')).toBe('held');
    });

    it('ties the ribbon to the Partner\'s lantern after the festival', () => {
        expect(stateOf([ACT4_BEATS.enamorus], 'enamorus-ribbon')).toBe('held');
        expect(stateOf([ACT4_BEATS.enamorus, ACT4_BEATS.festival], 'enamorus-ribbon')).toBe('passed-on');
    });

    it('gives the hero the Partner\'s bell at the farewell, and the Partner Chime\'s at the post', () => {
        expect(ids([ACT4_BEATS.unbinding])).toEqual([]);
        expect(ids([ACT4_BEATS.farewell])).toEqual(['partner-bell']);
        expect(ids([ACT4_BEATS.farewell, ACT4_EPILOGUE_BEATS.post])).toEqual(['partner-bell', 'chime-bell']);
        expect(stateOf([ACT4_BEATS.farewell, ACT4_EPILOGUE_BEATS.evensong], 'partner-bell')).toBe('held');
    });

    it('keeps the table\'s order, whatever order the beats were played in', () => {
        const all = [
            ACT4_EPILOGUE_BEATS.post,
            ACT4_BEATS.farewell,
            ACT4_BEATS.terapagos,
            ACT4_BEATS.enamorus,
            ...LOYAL_THREE,
        ];
        expect(ids(all)).toEqual(STORY_KEY_ITEMS.map(def => def.id));
    });
});
