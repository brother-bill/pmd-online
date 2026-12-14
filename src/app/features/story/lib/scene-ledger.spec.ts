import { describe, expect, it } from 'vitest';
import { defineCampaign } from './campaign';
import { StoryScript } from './story-script';
import {
    evaluateLedgerCondition,
    LEDGER_CHOICE_KEYS,
    ledgerReplayLines,
    LEDGER_ACT_KEY,
    defaultOpenSections,
    ledgerActOf,
    ledgerTitleKey,
    sceneLedgerActs,
    sceneLedgerGroups,
} from './scene-ledger';
import type { LedgerEntry, LedgerMemory, LedgerSpeaker, SceneLedgerScripts } from './scene-ledger';

/** Translator stand-in: a key reads as itself, params appended so a spec can see them. */
const trans = {
    instant: (key: string, params?: object) => {
        const named = Object.entries(params ?? {}).filter(([name]) => name !== 'player' && name !== 'partner');
        return named.length ? `${key}|${named.map(([name, value]) => `${name}=${String(value)}`).join(',')}` : key;
    },
};

const script = new StoryScript(trans, {
    hero: { species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
    partner: { species: 'Eevee', dexNo: 133, name: 'Eevee' },
});

function memory(over: Partial<LedgerMemory> = {}): LedgerMemory {
    return { beats: new Set(), witnessed: new Set(), choices: {}, flags: new Set(), cleared: new Set(), ...over };
}

const ctx = (over: Partial<LedgerMemory> = {}) => ({ script, memory: memory(over), speciesName: (species: string) => `${species}!` });
const line = (key: string, who: LedgerSpeaker = 'narrator', emotion?: string): LedgerEntry => ({
    kind: 'line',
    who,
    key,
    ...(emotion ? { emotion } : {}),
});

describe('scene ledger rows', () => {
    const second = defineCampaign({
        id: 'second',
        order: 2,
        nameKey: 'story.campaign.second.name',
        beats: [
            { id: 'b.one', home: { kind: 'hub' } },
            { id: 'b.two', home: { kind: 'hub' } },
        ],
    });
    const first = defineCampaign({
        id: 'first',
        order: 1,
        nameKey: 'story.campaign.first.name',
        beats: [
            { id: 'a.three', home: { kind: 'hub' } },
            { id: 'a.one', home: { kind: 'hub' } },
            { id: 'a.unscripted', home: { kind: 'hub' } },
            { id: 'a.unseen', home: { kind: 'hub' } },
        ],
    });
    const scripts: SceneLedgerScripts = new Map(
        ['a.one', 'a.three', 'a.unseen', 'b.one', 'b.two'].map(id => [id, [line(`k.${id}`)]] as const),
    );

    it('lists the seen, scripted beats by campaign order, each in its declared story order', () => {
        const groups = sceneLedgerGroups([second, first], scripts, memory({
            beats: new Set(['a.one', 'a.three', 'a.unscripted', 'b.two']),
        }));
        expect(groups.map(group => group.campaignId)).toEqual(['first', 'second']);
        expect(groups[0]).toEqual({
            campaignId: 'first',
            nameKey: 'story.campaign.first.name',
            rows: [
                { beatId: 'a.three', titleKey: 'story.ledger.scene.a-three' },
                { beatId: 'a.one', titleKey: 'story.ledger.scene.a-one' },
            ],
        });
        expect(groups[1].rows.map(row => row.beatId)).toEqual(['b.two']);
    });

    it('counts a scene witnessed as a guest, and lists nothing unseen', () => {
        const groups = sceneLedgerGroups([first, second], scripts, memory({ witnessed: new Set(['b.one']) }));
        expect(groups).toEqual([
            { campaignId: 'second', nameKey: 'story.campaign.second.name', rows: [{ beatId: 'b.one', titleKey: 'story.ledger.scene.b-one' }] },
        ]);
        expect(sceneLedgerGroups([first, second], scripts, memory())).toEqual([]);
    });

    it('turns every dot of a beat id into a dash, so each title is one leaf', () => {
        expect(ledgerTitleKey('act3.epilogue.charter')).toBe('story.ledger.scene.act3-epilogue-charter');
    });
});

describe('scene ledger acts and chapters', () => {
    const act1 = defineCampaign({
        id: 'act1',
        order: 0,
        nameKey: 'story.campaign.act1.name',
        beats: [
            { id: 'act1.one', home: { kind: 'hub' } },
            { id: 'act1.two', home: { kind: 'hub' } },
            { id: 'act1.unscripted', home: { kind: 'hub' } },
        ],
    });
    const square = defineCampaign({ id: 'square', order: 10, nameKey: 'story.campaign.square.name', beats: [{ id: 'square.one', home: { kind: 'hub' } }] });
    const act2 = defineCampaign({ id: 'act2', order: 20, nameKey: 'story.campaign.act2.name', beats: [{ id: 'act2.one', home: { kind: 'hub' } }] });
    const epilogue = defineCampaign({
        id: 'act2-epilogue',
        order: 25,
        nameKey: 'story.campaign.act2-epilogue.name',
        beats: [{ id: 'act2.epilogue.one', home: { kind: 'hub' } }],
    });
    const scripts: SceneLedgerScripts = new Map(
        ['act1.one', 'act1.two', 'square.one', 'act2.one', 'act2.epilogue.one'].map(id => [id, [line(`k.${id}`)]] as const),
    );

    it('puts a campaign in the act its id names, and one that names none in Act 1', () => {
        expect(ledgerActOf('act2-epilogue')).toBe(2);
        expect(ledgerActOf('act4')).toBe(4);
        expect(ledgerActOf('square')).toBe(1);
    });

    it('lists every scripted beat by act, then chapter, in story order, with counts', () => {
        const acts = sceneLedgerActs([epilogue, act2, square, act1], scripts, memory({ beats: new Set(['act1.two', 'square.one', 'act2.one']) }));
        expect(acts.map(act => [act.id, act.seen, act.total, act.nameKey])).toEqual([
            ['act:1', 2, 3, LEDGER_ACT_KEY],
            ['act:2', 1, 2, LEDGER_ACT_KEY],
        ]);
        expect(acts[0].chapters.map(chapter => chapter.id)).toEqual(['chapter:act1', 'chapter:square']);
        expect(acts[0].chapters[0].entries).toEqual([
            { beatId: 'act1.one', titleKey: null, seen: false },
            { beatId: 'act1.two', titleKey: 'story.ledger.scene.act1-two', seen: true },
        ]);
    });

    it('keeps back the name of a chapter the save has seen nothing of, and every locked title', () => {
        const acts = sceneLedgerActs([act1, act2, epilogue], scripts, memory({ witnessed: new Set(['act2.one']) }));
        const chapters = acts.flatMap(act => act.chapters);
        expect(chapters.map(chapter => chapter.nameKey)).toEqual([null, 'story.campaign.act2.name', null]);
        expect(chapters.flatMap(chapter => chapter.entries).filter(entry => !entry.seen).every(entry => entry.titleKey === null)).toBe(true);
    });

    it('opens the current act and its latest chapter seen by default, and nothing on a fresh save', () => {
        const acts = sceneLedgerActs([act1, square, act2, epilogue], scripts, memory({ beats: new Set(['act1.one', 'act2.one']) }));
        expect(defaultOpenSections(acts)).toEqual(['act:2', 'chapter:act2']);
        expect(defaultOpenSections(sceneLedgerActs([act1], scripts, memory()))).toEqual([]);
    });
});

describe('scene ledger conditions', () => {
    const m = memory({
        beats: new Set(['act1.lugia']),
        choices: { 'mt-blaze-quarrel': 'zapdos' },
        flags: new Set(['beasts_arc_started']),
        cleared: new Set(['tiny-woods']),
    });

    it('reads beats, choices, flags and clears from the save', () => {
        expect(evaluateLedgerCondition({ beat: 'act1.lugia' }, m)).toBe(true);
        expect(evaluateLedgerCondition({ beat: 'act2.saltlight' }, m)).toBe(false);
        expect(evaluateLedgerCondition({ choice: 'mt-blaze-quarrel', is: 'zapdos' }, m)).toBe(true);
        expect(evaluateLedgerCondition({ choice: 'mt-blaze-quarrel', is: 'moltres' }, m)).toBe(false);
        expect(evaluateLedgerCondition({ flag: 'beasts_arc_started' }, m)).toBe(true);
        expect(evaluateLedgerCondition({ cleared: 'tiny-woods' }, m)).toBe(true);
        expect(evaluateLedgerCondition({ all: [{ beat: 'act1.lugia' }, { cleared: 'tiny-woods' }] }, m)).toBe(true);
        expect(evaluateLedgerCondition({ all: [{ beat: 'act1.lugia' }, { cleared: 'mt-blaze' }] }, m)).toBe(false);
        expect(evaluateLedgerCondition({ not: { cleared: 'mt-blaze' } }, m)).toBe(true);
        expect(evaluateLedgerCondition({ not: { all: [{ beat: 'act1.lugia' }, { cleared: 'tiny-woods' }] } }, m)).toBe(false);
    });
});

describe('scene ledger replay', () => {
    it('speaks through the cast: hero, Partner, narrator and a species with its portrait and emotion', () => {
        const lines = ledgerReplayLines(
            [
                line('k.hero', 'hero', 'Happy'),
                line('k.partner', 'partner'),
                line('k.narrator'),
                line('k.keeper', { species: 'Zapdos', dexNo: 145 }, 'Angry'),
                line('k.named', { species: 'Chimecho', dexNo: 358, name: 'Chime' }),
            ],
            ctx(),
        );
        expect(lines).toEqual([
            { text: 'k.hero', speaker: { dexNo: 25, name: 'Pikachu', emotion: 'Happy', species: 'Pikachu', who: 'hero' } },
            { text: 'k.partner', speaker: { dexNo: 133, name: 'Eevee', emotion: 'Normal', species: 'Eevee', who: 'partner' } },
            { text: 'k.narrator' },
            { text: 'k.keeper', speaker: { dexNo: 145, name: 'Zapdos!', emotion: 'Angry', species: 'Zapdos' } },
            { text: 'k.named', speaker: { dexNo: 358, name: 'Chime', emotion: 'Normal', species: 'Chimecho' } },
        ]);
    });

    it("replays the hero's thought as a thought (doc 14 §4a)", () => {
        const [thought, said] = ledgerReplayLines(
            [{ kind: 'line', who: 'hero', key: 'k.thinks', emotion: 'Thinking', thought: true }, line('k.says', 'hero')],
            ctx(),
        );
        expect(thought).toMatchObject({ text: 'k.thinks', thought: true, speaker: { who: 'hero', emotion: 'Thinking' } });
        expect(said.thought).toBeUndefined();
    });

    it('speaks a voice with no single face with the "?" portrait and its translated name', () => {
        const [said] = ledgerReplayLines([line('k.all', { voice: 'story.speaker.everyone' })], ctx());
        expect(said).toEqual({ text: 'k.all', speaker: { name: 'story.speaker.everyone' } });
    });

    it('replays a chorus in one box: every face in its order and coat, the line once', () => {
        const chorus: LedgerSpeaker = { chorus: ['hero', 'partner', { species: 'Kecleon', dexNo: 352, variant: { variantId: '0001' } }] };
        const [said] = ledgerReplayLines([line('k.oath', chorus, 'Happy')], ctx());
        expect(said.text).toBe('k.oath');
        expect(said.speaker).toBeUndefined();
        expect(said.chorus?.map(member => [member.who ?? member.name, member.emotion])).toEqual([
            ['hero', 'Happy'],
            ['partner', 'Happy'],
            ['Kecleon!', 'Happy'],
        ]);
        expect(said.chorus?.[2].variant).toEqual({ variantId: '0001' });
    });

    it('draws a cast member in its fixed coat: the purple TM Kecleon replays purple (R36)', () => {
        const [said] = ledgerReplayLines([line('k.tm', { species: 'Kecleon', dexNo: 352, variant: { variantId: '0001' } })], ctx());
        expect(said.speaker).toEqual({ dexNo: 352, name: 'Kecleon!', emotion: 'Normal', species: 'Kecleon', variant: { variantId: '0001' } });
    });

    it('passes a line its params', () => {
        const [said] = ledgerReplayLines([{ kind: 'line', who: 'narrator', key: 'k.p', params: { species: 'Bidoof' } }], ctx());
        expect(said.text).toBe('k.p|species=Bidoof');
    });

    it('plays the side of a variant this save would have heard', () => {
        const entries: LedgerEntry[] = [
            { kind: 'branch', when: { choice: 'side', is: 'sea' }, then: [line('k.sea')], otherwise: [line('k.land')] },
            { kind: 'branch', when: { flag: 'met' }, then: [line('k.met')] },
        ];
        expect(ledgerReplayLines(entries, ctx({ choices: { side: 'sea' } })).map(l => l.text)).toEqual(['k.sea']);
        expect(ledgerReplayLines(entries, ctx({ flags: new Set(['met']) })).map(l => l.text)).toEqual(['k.land', 'k.met']);
    });

    const choice: LedgerEntry = {
        kind: 'choice',
        choiceId: 'bidoof-savings',
        promptKey: 'k.ask',
        who: { species: 'Bidoof', dexNo: 399 },
        options: [
            { id: 'take', labelKey: 'k.ask-opt.take', replies: [line('k.took', 'hero')] },
            { id: 'refuse', labelKey: 'k.ask-opt.refuse', replies: [line('k.refused')] },
        ],
    };

    it('shows a choice read-only: the prompt, what this save answered (highlighted, in words), and only its replies', () => {
        const lines = ledgerReplayLines([choice], ctx({ choices: { 'bidoof-savings': 'refuse' } }));
        expect(lines.map(l => l.text)).toEqual([
            'k.ask',
            `${LEDGER_CHOICE_KEYS.chosen}|option=k.ask-opt.refuse,others=k.ask-opt.take`,
            'k.refused',
        ]);
        expect(lines[0].speaker).toEqual({ dexNo: 399, name: 'Bidoof!', emotion: 'Normal', species: 'Bidoof' });
        // Never a live choice: the box would ask, and record, again.
        expect(lines.every(l => l.choice === undefined)).toBe(true);
    });

    it('lists the answers, and no replies, when the save recorded none', () => {
        const lines = ledgerReplayLines([choice], ctx());
        expect(lines.map(l => l.text)).toEqual([
            'k.ask',
            `${LEDGER_CHOICE_KEYS.unrecorded}|options=k.ask-opt.take / k.ask-opt.refuse`,
        ]);
    });

    it('treats a one-option prompt as answered: every save answered it', () => {
        const prompt: LedgerEntry = {
            kind: 'choice',
            choiceId: '(one option, recorded nowhere)',
            promptKey: 'k.show',
            who: 'narrator',
            options: [{ id: 'go', labelKey: 'k.show-opt.go', replies: [] }],
        };
        expect(ledgerReplayLines([prompt], ctx()).map(l => l.text)).toEqual([
            'k.show',
            `${LEDGER_CHOICE_KEYS.chosenOnly}|option=k.show-opt.go`,
        ]);
    });

    it('leaves out a line whose params belonged to the moment', () => {
        const rewardScript = new StoryScript({ instant: (key: string) => (key === 'k.reward' ? 'You got {{money}}!' : key) }, script.cast);
        const lines = ledgerReplayLines([line('k.before'), line('k.reward'), line('k.after')], { ...ctx(), script: rewardScript });
        expect(lines.map(l => l.text)).toEqual(['k.before', 'k.after']);
    });
});
