import { ACT3_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act3';
import { ACT4_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act4';
import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../../testing/en-pack';
import '../../../story/lib/campaigns';
import { storyCampaigns } from '../../../story/lib/campaign-registry';
import { keeperSceneKeys } from '../../../dungeon/scenes/keeper-scene';
import { ACT1_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act1';
import { ACT2_KEEPER_SCENES, TEAM_RASCAL_CHASE } from '../../../dungeon/scenes/keeper-scenes.act2';
import { BIDOOF_SAVINGS_CHOICE_ID } from '../../../dungeon/scenes/boss-cutscene';
import { MOLTRES_QUARREL_CHOICE_ID } from '../../../dungeon/scenes/moltres-encounter';
import { BELL_CHOICE_ID } from '../../scenes/hub-world/vignette-bell-cutscene';
import { PLEA_CHOICE_ID } from '../../../story/scenes/beach-intro/beach-plea-cutscene';
import { BOSS_ENCOUNTERS } from '../../../dungeon/config/boss-encounters.config';
import {
    STORY_SCRIPT,
    describeKeeperCondition,
    isScriptChoice,
    keeperSceneEntries,
    optionLabelKey,
    scriptKeys,
    scriptRows,
} from './story-script-catalog';
import type { ScriptEntry, ScriptScene } from './story-script-catalog';

const scenes: ScriptScene[] = STORY_SCRIPT.flatMap(section => [...section.scenes]);

function choicesIn(entries: readonly ScriptEntry[]): string[] {
    return entries.flatMap(entry => {
        if (isScriptChoice(entry)) return [entry.choiceId, ...entry.options.flatMap(option => choicesIn(option.replies))];
        if ('condition' in entry) return [...choicesIn(entry.entries), ...choicesIn(entry.otherwise ?? [])];
        return [];
    });
}

describe('story script catalog', () => {
    it('names only keys en.json holds', () => {
        const missing = scriptKeys().filter(key => typeof enNode(key) !== 'string');
        expect(missing).toEqual([]);
    });

    it('has unique scene ids, and every built scene says something', () => {
        const ids = scenes.map(scene => scene.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const scene of scenes) {
            if (scene.status === 'planned') expect(scene.synopsis, scene.id).toBeTruthy();
            else expect(scriptRows(scene.entries).some(row => row.kind === 'line' || row.kind === 'prompt'), scene.id).toBe(true);
        }
    });

    it('covers every beat of every campaign', () => {
        const scripted = new Set(scenes.map(scene => scene.beatId).filter(Boolean));
        const beats = storyCampaigns().flatMap(campaign => campaign.beats.map(beat => beat.id));
        expect(beats.filter(beat => !scripted.has(beat))).toEqual([]);
    });

    it('covers every boss floor with a scene (Act 1, Act 2 and the chase)', () => {
        const scripted = new Set(scenes.map(scene => scene.dungeonId).filter(Boolean));
        expect(Object.keys(BOSS_ENCOUNTERS).filter(id => !scripted.has(id))).toEqual([]);
    });

    it('carries every key of every Keeper spec (converted, not copied)', () => {
        const keys = new Set(scriptKeys());
        for (const [name, spec] of Object.entries({ ...ACT1_KEEPER_SCENES, ...ACT2_KEEPER_SCENES, ...ACT3_KEEPER_SCENES, ...ACT4_KEEPER_SCENES })) {
            // Articuno, Moltres and Mewtwo's first visits are bespoke; their revisits are specs.
            const lost = keeperSceneKeys(spec).filter(key => !keys.has(key));
            expect(lost, name).toEqual([]);
        }
    });

    it('records the choice ids the scenes record', () => {
        const ids = scenes.flatMap(scene => choicesIn(scene.entries));
        for (const id of [PLEA_CHOICE_ID, BIDOOF_SAVINGS_CHOICE_ID, MOLTRES_QUARREL_CHOICE_ID, BELL_CHOICE_ID, 'tutorial-journal', 'zapdos-quiet', 'faraway-ember', 'latias-home', 'rascal-report', 'rascal-chase-now']) {
            expect(ids).toContain(id);
        }
    });

    it('builds Act 2 Movements 0 to 2: no planned scene for any of their beats', () => {
        const built = ['act2.sea-sound', 'act2.team-alakazam', 'act2.saltlight', 'act2.ho-oh', 'act2.celebi', 'act2.cafe-visitor', 'act2.latias', 'act2.rascal-heist', 'act2.rascal-chase', 'act2.latios'];
        for (const beat of built) {
            const scene = scenes.find(candidate => candidate.beatId === beat);
            expect(scene?.status, beat).not.toBe('planned');
        }
    });

    it('stages a cast Keeper\'s entrances and exits as directions', () => {
        const rows = scriptRows(keeperSceneEntries(TEAM_RASCAL_CHASE, 'Sableye'));
        const directions = rows.filter(row => row.kind === 'direction').map(row => ('text' in row ? row.text : ''));
        expect(directions.some(text => /Zangoose is gone/.test(text))).toBe(true);
        expect(directions.some(text => /Nib is gone/.test(text))).toBe(true);
    });

    it("renders the runner's staging directions as stage directions, by name", () => {
        const rows = scriptRows(
            keeperSceneEntries(
                {
                    mood: 'calm',
                    cast: [{ id: 'cub', species: 'Pichu', dexNo: 172, name: 'Nib', offset: { x: 2, y: 0 } }],
                    intro: [
                        { walk: 'cub', to: { x: -2, y: 1 } },
                        { walk: 'hero', to: { x: 0, y: 0 } },
                        { face: 'partner', to: 'keeper' },
                        { face: 'keeper', to: 'left' },
                        { emote: 'hero', glyph: '!' },
                        { pan: 'cub' },
                        { shake: 'heavy' },
                        { flash: 2 },
                        { anim: 'keeper', name: 'Nod', fallback: 'Idle' },
                        { when: { flag: 'f' }, lines: [{ anim: 'cub', name: 'Hop' }] },
                    ],
                    challenge: [],
                    outro: [],
                },
                'Suicune',
            ),
        );
        const directions = rows.filter(row => row.kind === 'direction').map(row => ('text' in row ? row.text : ''));
        expect(directions).toEqual([
            'Suicune arrives (calm).',
            'Nib walks to 2 left and 1 down of Suicune.',
            "The hero walks to Suicune's own tile.",
            'The Partner turns to Suicune.',
            'Suicune turns left.',
            'The hero: !',
            'The camera pans to Nib.',
            'The ground shakes hard.',
            'Two white flashes.',
            'Suicune plays Nod (or Idle).',
            'Nib plays Hop.',
            'The fight.',
        ]);
    });

    it('renders the set pieces: the legendaries\' rings and a fire on the stage', () => {
        const rows = scriptRows(
            keeperSceneEntries(
                {
                    mood: 'calm',
                    cast: [{ id: 'cub', species: 'Pichu', dexNo: 172, name: 'Nib', offset: { x: 2, y: 0 } }],
                    intro: [{ rings: 'sea' }, { rings: 'magma', on: 'cub' }, { rings: 'storm' }, { fire: 'lit' }, { fire: 'lit', at: { x: -1, y: 2 } }, { fire: 'out' }],
                    challenge: [],
                    outro: [],
                },
                'Kyogre',
            ),
        );
        const directions = rows.filter(row => row.kind === 'direction').map(row => ('text' in row ? row.text : ''));
        expect(directions).toEqual([
            'Kyogre arrives (calm).',
            'Kyogre surges: rings of sea spread across the floor.',
            'Nib roars: rings of heat spread across the floor.',
            'Lightning down the sky behind Kyogre, and a shockwave.',
            'A fire burns 1 down of Kyogre, and stays lit.',
            'A fire burns 1 left and 2 down of Kyogre, and stays lit.',
            'The fire dies down to a cold ring of ash.',
            'The fight.',
        ]);
    });

    it('renders the sky of wells: up, the player\'s own light, and down again', () => {
        const rows = scriptRows(
            keeperSceneEntries({ mood: 'calm', intro: [{ sky: 'wells' }, { sky: 'yours' }, { sky: 'away' }], challenge: [], outro: [] }, 'Arceus'),
        );
        const directions = rows.filter(row => row.kind === 'direction').map(row => ('text' in row ? row.text : ''));
        expect(directions).toEqual([
            'Arceus arrives (calm).',
            'The camera tilts up: a night sky full of small lit well mouths, flickering (still under Reduce motion). Online, a few of them pulse, one for each player playing now, up to a handful.',
            'One small light, low on the horizon, pulses brighter: yours.',
            'The camera comes back down from the sky.',
            'The fight.',
        ]);
    });

    it('labels options as the story box does', () => {
        expect(optionLabelKey('story.act1.bell.5', 'ask')).toBe('story.act1.bell.5-opt.ask');
        expect(optionLabelKey('story.act1.mew.offer.prompt', 'story.act1.mew.offer.quiz')).toBe('story.act1.mew.offer.quiz');
    });

    it('converts a Keeper spec in play order, conditions in words', () => {
        const rows = scriptRows(
            keeperSceneEntries(
                {
                    mood: 'calm',
                    intro: [{ who: 'keeper', key: 'k.intro' }, { when: { choice: 'mt-blaze-quarrel', is: 'zapdos' }, lines: [{ who: 'partner', key: 'k.zap' }] }],
                    choice: { id: 'c', promptKey: 'k.ask', options: ['a'], replies: { a: [{ who: 'hero', key: 'k.reply' }] } },
                    challenge: [{ who: 'keeper', key: 'k.challenge' }],
                    outro: [{ who: 'keeper', key: 'k.outro' }],
                    reward: { key: 'k.reward' },
                    after: [{ who: 'partner', key: 'k.after' }],
                },
                'Suicune',
            ),
        );
        expect(rows.map(row => ('key' in row ? `${row.kind}:${row.key}` : `${row.kind}:${row.text}`))).toEqual([
            'direction:Suicune arrives (calm).',
            'line:k.intro',
            'condition:If you sided with Zapdos on Mt. Blaze',
            'line:k.zap',
            'prompt:k.ask',
            'option:k.ask-opt.a',
            'line:k.reply',
            'line:k.challenge',
            'direction:The fight.',
            'line:k.outro',
            'line:k.reward',
            'direction:Suicune is gone.',
            'line:k.after',
        ]);
        expect(rows.find(row => row.kind === 'line' && row.key === 'k.intro')).toMatchObject({ speaker: 'Suicune', depth: 0 });
        expect(rows.find(row => row.kind === 'line' && row.key === 'k.reply')).toMatchObject({ speaker: 'hero', depth: 2 });
    });

    it('describes flags by the quest that sets them', () => {
        expect(describeKeeperCondition({ flag: 'beasts_arc_started' })).toContain('story.quest-title.beasts-thunder-relic');
        expect(describeKeeperCondition({ cleared: 'lightning-field' })).toBe('if you have already cleared Lightning Field');
        expect(describeKeeperCondition({ not: { cleared: 'lightning-field' } })).toBe('unless you have already cleared Lightning Field');
        expect(describeKeeperCondition({ not: { all: [{ cleared: 'lightning-field' }, { beat: 'act2.clash' }] } })).toBe(
            'unless all of these: you have already cleared Lightning Field; the beat act2.clash has played',
        );
    });
});
