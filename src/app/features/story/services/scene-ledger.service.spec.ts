import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';
import type { PmdProfile, PmdRosterEntry } from '../../../core/services/database/database.service';
import { StorySayService } from './story-say.service';
import { StoryStateService } from './story-state.service';
import { StoryDirectorService } from './story-director.service';
import { SCENE_LEDGER_SCRIPTS, SceneLedgerService } from './scene-ledger.service';
import type { LedgerEntry, SceneLedgerScripts } from '../lib/scene-ledger';
import type { StoryLine } from '../ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * R86's promise: a replay never changes flags, saves or rewards. Proved
 * here over the REAL StoryStateService on a save whose every method that is
 * not a read is a recorded write, so a replay that wrote anything (a beat,
 * a witness, a choice, a flag, a cast backfill, a grant) fails by name.
 */

const roster = [
    { id: 'r-hero', species: 'Pikachu', dexNo: 25, partySlot: 0, recruitedAt: '2026-01-01' },
    { id: 'r-partner', species: 'Eevee', dexNo: 133, partySlot: 1, recruitedAt: '2026-01-02' },
] as PmdRosterEntry[];

const READS = new Set(['getProfile', 'getRoster', 'getStoryFlag', 'then']);

function setup(opts: { anchored: boolean } = { anchored: true }) {
    const profile = {
        id: 'main',
        ...(opts.anchored ? { heroRosterId: 'r-hero', partnerRosterId: 'r-partner' } : {}),
        storyFlags: { met: true },
        story: {
            v: 2,
            beats: { 'spine.act1.bidoof': true, 'spine.act1.lugia': true },
            choices: { 'spine.bidoof-savings': 'refuse' },
            witnessed: { 'spine.act2.ho-oh': true },
        },
    } as unknown as PmdProfile;
    const writes: string[] = [];
    const base: Record<string, unknown> = {
        getProfile: async () => structuredClone(profile),
        getRoster: async () => roster.map(r => ({ ...r })),
        getStoryFlag: async (flag: string) => profile.storyFlags?.[flag] === true,
    };
    const save = new Proxy(base, {
        get(target, prop) {
            if (typeof prop !== 'string' || READS.has(prop)) return target[prop as string];
            return (..._args: unknown[]) => {
                writes.push(prop);
                return Promise.resolve(null);
            };
        },
    });
    const said: StoryLine[][] = [];
    const retire = vi.fn();
    const storySay = {
        createSession: () => ({
            say: async (lines: StoryLine[]) => {
                said.push(lines);
                return {};
            },
            retire,
        }),
    };
    const director = new Proxy({}, {
        get: (_target, prop) => (..._args: unknown[]) => {
            writes.push(`director.${String(prop)}`);
            return Promise.resolve(null);
        },
    });
    const bidoof: LedgerEntry[] = [
        { kind: 'line', who: 'hero', key: 'story.guardian.outro.1' },
        {
            kind: 'choice',
            choiceId: 'bidoof-savings',
            promptKey: 'story.act1.bidoof.savings',
            who: { species: 'Bidoof', dexNo: 399 },
            options: [
                { id: 'take', labelKey: 'story.act1.bidoof.savings-opt.take', replies: [] },
                { id: 'refuse', labelKey: 'story.act1.bidoof.savings-opt.refuse', replies: [{ kind: 'line', who: 'narrator', key: 'k.refused' }] },
            ],
        },
        { kind: 'branch', when: { flag: 'met' }, then: [{ kind: 'line', who: 'partner', key: 'k.met' }] },
    ];
    const scripts: SceneLedgerScripts = new Map([
        ['act1.bidoof', bidoof],
        ['act2.ho-oh', [{ kind: 'line', who: 'narrator', key: 'k.ho-oh' }]],
        ['act2.saltlight', [{ kind: 'line', who: 'narrator', key: 'k.saltlight' }]],
    ]);
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: UnlockLedgerStore, useValue: new Proxy({}, { get: (_t, prop) => () => writes.push(`ledger.${String(prop)}`) }) },
            { provide: ProgressService, useValue: { whenLoaded: async () => undefined, isCleared: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: StorySayService, useValue: storySay },
            { provide: StoryDirectorService, useValue: director },
            { provide: SCENE_LEDGER_SCRIPTS, useValue: async () => scripts },
        ],
    });
    const story = TestBed.inject(StoryStateService);
    const spies = (['markBeat', 'unmarkBeat', 'markWitnessed', 'setChoice', 'setChoiceOwned', 'setClockDay', 'cast'] as const).map(name =>
        vi.spyOn(story, name),
    );
    return { ledger: TestBed.inject(SceneLedgerService), writes, said, retire, spies };
}

describe('SceneLedgerService', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('lists the scenes this save played or witnessed, never one it did not', async () => {
        const { ledger } = setup();
        const groups = await ledger.groups();
        const beats = groups.flatMap(group => group.rows.map(row => row.beatId));
        expect(beats).toContain('act1.bidoof');
        expect(beats).toContain('act2.ho-oh');
        expect(beats).not.toContain('act2.saltlight');
    });

    it('reads a scene’s lines for the Lines list (#6273): who says each, in words, and writes nothing', async () => {
        const { ledger, writes, spies } = setup();
        const reader = await ledger.lineReader();
        expect(reader.speaker('narrator')).toBeNull();
        expect(reader.speaker('hero')).toBe('Pikachu');
        expect(reader.speaker('partner')).toBe('Eevee');
        expect(reader.speaker({ species: 'Bidoof', dexNo: 399 })).toBe('Bidoof');
        expect(reader.speaker({ species: 'Kecleon', dexNo: 352, name: 'Kip' })).toBe('Kip');
        expect(reader.speaker({ voice: 'story.voice.everyone' })).toBe('story.voice.everyone');
        expect(reader.speaker({ chorus: ['hero', 'partner', { species: 'Bidoof', dexNo: 399 }] })).toBe('story.box.chorus');
        expect(reader.text('story.act1.bidoof.savings')).toBe('story.act1.bidoof.savings');
        expect(writes).toEqual([]);
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    it('replays in a story box of its own, read-only, and writes nothing at all', async () => {
        const { ledger, writes, said, retire, spies } = setup();
        await expect(ledger.replayLines('act1.bidoof')).resolves.toBe(true);
        expect(said).toHaveLength(1);
        expect(said[0].map(line => line.text)).toEqual([
            'story.guardian.outro.1',
            'story.act1.bidoof.savings',
            'story.ledger.choice.chosen',
            'k.refused',
            'k.met',
        ]);
        expect(said[0].some(line => line.choice)).toBe(false);
        expect(retire).toHaveBeenCalledTimes(1);
        expect(writes).toEqual([]);
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    it('replays a witnessed scene too', async () => {
        const { ledger, said, writes } = setup();
        await expect(ledger.replayLines('act2.ho-oh')).resolves.toBe(true);
        expect(said[0].map(line => line.text)).toEqual(['k.ho-oh']);
        expect(writes).toEqual([]);
    });

    it('refuses a scene the save has not seen, showing nothing', async () => {
        const { ledger, said, writes } = setup();
        await expect(ledger.replayLines('act2.saltlight')).resolves.toBe(false);
        await expect(ledger.replayLines('act9.nowhere')).resolves.toBe(false);
        expect(said).toEqual([]);
        expect(writes).toEqual([]);
    });

    it('does not backfill the cast anchors of an old save (cast() would)', async () => {
        const { ledger, said, writes } = setup({ anchored: false });
        await expect(ledger.replayLines('act1.bidoof')).resolves.toBe(true);
        expect(said[0][0].speaker).toMatchObject({ dexNo: 25 });
        expect(writes).toEqual([]);
    });
});
