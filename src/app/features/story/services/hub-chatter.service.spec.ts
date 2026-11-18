import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { HubChatterService } from './hub-chatter.service';
import { StoryStateService } from './story-state.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { HUB_CAST } from '../../../shared/config/town/hub-chatter';
import type { HubCastId } from '../../../shared/config/town/hub-chatter';
import { enNode } from '../../../../testing/en-pack';
import { fakeCrashReports } from '../../../../testing/fake-crash-reports';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';

/** The real en.json — these specs read the lines that actually ship. */
const transStub = {
    instant: (key: string, params?: Record<string, string>): unknown => {
        const value = enNode(key);
        if (typeof value !== 'string') return value ?? key;
        return value.replace(/{{(\w+)}}/g, (_, name: string) => params?.[name] ?? `{{${name}}}`);
    },
};

/** The recorded pair: quiz starter + post-quiz pick. */
const ORIGINAL_PAIR = {
    hero: { rosterId: 'r0', species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
    partner: { rosterId: 'r1', species: 'Eevee', dexNo: 133, name: 'Eevee' },
};

interface FakeSave {
    rankPoints?: number;
    teamName?: string;
    beats?: string[];
    choices?: Record<string, string>;
    standing?: Record<string, number>;
    party?: string[];
    cast?: boolean;
    /** The party's slot-1 Partner when it is no longer the recorded pick. */
    currentPartner?: { species: string; dexNo: number };
    /** Simulates an unreadable local save (RxDB not open, corrupt doc, …). */
    throws?: boolean;
}

function configure(fake: FakeSave = {}, crashReports = fakeCrashReports()) {
    TestBed.configureTestingModule({
        providers: [
            { provide: CrashReportService, useValue: crashReports },
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => {
                        if (fake.throws) throw new Error('profile unreadable');
                        return {
                            rankPoints: fake.rankPoints ?? 0,
                            teamName: fake.teamName ?? 'Team Ember',
                            story: {
                                beats: Object.fromEntries(
                                    (fake.beats ?? []).map(beat => [`spine.${beat}`, true]),
                                ),
                                choices: Object.fromEntries(
                                    Object.entries(fake.choices ?? {}).map(([id, opt]) => [
                                        `spine.${id}`,
                                        opt,
                                    ]),
                                ),
                                witnessed: {},
                                ...(fake.standing ? { standing: fake.standing } : {}),
                            },
                        };
                    },
                    getParty: async () =>
                        (fake.party ?? ['Pikachu', 'Eevee']).map((species, i) => ({
                            id: `r${i}`,
                            species,
                        })),
                },
            },
            {
                provide: StoryStateService,
                useValue: {
                    cast: async () =>
                        fake.cast === false
                            ? null
                            : {
                                  original: ORIGINAL_PAIR,
                                  current: fake.currentPartner
                                      ? {
                                            hero: ORIGINAL_PAIR.hero,
                                            partner: {
                                                rosterId: 'r2',
                                                ...fake.currentPartner,
                                                name: fake.currentPartner.species,
                                            },
                                        }
                                      : ORIGINAL_PAIR,
                              },
                    speciesName: (species: string) => species,
                },
            },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    return TestBed.inject(HubChatterService);
}

const EVERYONE: HubCastId[] = HUB_CAST.map(member => member.id);
const DAY = '2026-09-11'; // a Friday
const NOW = Date.parse('2026-09-11T09:00:00.000Z');

describe('HubChatterService', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('says nothing until a snapshot has been taken', () => {
        const service = configure();
        expect(service.ready()).toBe(false);
        expect(service.pick(EVERYONE, NOW)).toBeNull();
    });

    it('picks an eligible line from the local save', async () => {
        const service = configure();
        expect(await service.refresh(DAY)).toBe(true);
        const play = service.pick(EVERYONE, NOW);
        expect(play).not.toBeNull();
        expect(play!.lines.length).toBeGreaterThan(0);
        for (const line of play!.lines) {
            expect(EVERYONE).toContain(line.speaker);
            expect(line.text.length).toBeGreaterThan(0);
        }
    });

    it('says nothing while hushed, and picks again once the hush lifts', async () => {
        const service = configure();
        await service.refresh(DAY);
        service.hush(true);
        expect(service.hushed()).toBe(true);
        expect(service.pick(EVERYONE, NOW)).toBeNull();
        service.hush(false);
        const afterHush = service.pick(EVERYONE, NOW);
        // The hushed tick drew nothing: the day opens with the same line as
        // on a client that was never hushed.
        TestBed.resetTestingModule();
        const unhushed = configure();
        await unhushed.refresh(DAY);
        expect(afterHush).not.toBeNull();
        expect(afterHush).toEqual(unhushed.pick(EVERYONE, NOW));
    });

    it('only offers lines whose speakers are standing in the square', async () => {
        const service = configure();
        await service.refresh(DAY);
        // Kangaskhan's counter, alone: only her entries can be drawn.
        for (let i = 0; i < 5; i++) {
            const play = service.pick(['storage'], NOW + i);
            if (!play) break;
            expect(play.lines.every(line => line.speaker === 'storage')).toBe(true);
        }
    });

    it('never repeats an entry inside the window — it goes quiet instead', async () => {
        const service = configure();
        await service.refresh(DAY);
        const said: string[] = [];
        for (let i = 0; i < 60; i++) {
            const play = service.pick(EVERYONE, NOW);
            if (!play) break;
            said.push(play.id);
        }
        expect(said.length).toBeGreaterThan(10);
        expect(new Set(said).size).toBe(said.length);
        // The pool ran dry at the same instant — the square is now silent.
        expect(service.pick(EVERYONE, NOW)).toBeNull();
        // …and speaks again once the repeat window has passed.
        expect(service.pick(EVERYONE, NOW + BALANCE.hubChatterRepeatWindowMs + 1)).not.toBeNull();
    });

    it('two clients on the same day open with the same line', async () => {
        const first = configure();
        await first.refresh(DAY);
        const a = first.pick(EVERYONE, NOW);
        TestBed.resetTestingModule();
        const second = configure();
        await second.refresh(DAY);
        const b = second.pick(EVERYONE, NOW);
        expect(a!.id).toBe(b!.id);

        TestBed.resetTestingModule();
        const tomorrow = configure();
        await tomorrow.refresh('2026-09-12');
        // Not a hard guarantee of difference, but the seed must change.
        expect(tomorrow.pick(EVERYONE, NOW)).not.toBeNull();
    });

    it('a weekday line follows the game day, which refresh() reads off the server clock', async () => {
        const wednesday = configure();
        await wednesday.refresh('2026-10-07');
        expect(drain(wednesday)).toContain('kecleon-market-day');

        TestBed.resetTestingModule();
        const friday = configure();
        await friday.refresh(DAY);
        expect(drain(friday)).not.toContain('kecleon-market-day');

        // No key: the clock's game day. 03:00 UTC Thursday is still
        // Wednesday's game day (23:00 the evening before in New York).
        TestBed.resetTestingModule();
        const clocked = configure();
        TestBed.inject(ServerClock).pin({ offsetMs: Date.parse('2026-10-08T03:00:00.000Z') - Date.now() });
        await clocked.refresh();
        expect(drain(clocked)).toContain('kecleon-market-day');
    });

    it('rank, choices and beats change what the town is allowed to say', async () => {
        const rookie = configure({ rankPoints: 0 });
        await rookie.refresh(DAY);
        const rookieLines = drain(rookie);
        expect(rookieLines).toContain('rank-who-are-they');
        expect(rookieLines).not.toContain('rank-bronze-lot');
        expect(rookieLines).not.toContain('bidoof-business-partner');

        TestBed.resetTestingModule();
        const veteran = configure({
            rankPoints: 100, // Bronze
            choices: { 'bidoof-savings': 'refuse' },
            beats: ['square.charter'],
        });
        await veteran.refresh(DAY);
        const veteranLines = drain(veteran);
        expect(veteranLines).toContain('rank-bronze-lot');
        // Handed back, the Bidoof invests and you are its business partner.
        expect(veteranLines).toContain('bidoof-business-partner');
        expect(veteranLines).toContain('bidoof-handed-back');
        expect(veteranLines).not.toContain('bidoof-savings-taken');
        expect(veteranLines).toContain('charter-third-shelf');
        // The ledger is home; Kangaskhan stops being asked about it.
        expect(veteranLines).not.toContain('kangaskhan-ledger');
        expect(veteranLines).not.toContain('rank-who-are-they');

        // Taken, there is no partnership: the town notices the robbery instead.
        TestBed.resetTestingModule();
        const taker = configure({ rankPoints: 100, choices: { 'bidoof-savings': 'take' } });
        await taker.refresh(DAY);
        const takerLines = drain(taker);
        expect(takerLines).toContain('bidoof-savings-taken');
        expect(takerLines).not.toContain('bidoof-business-partner');
        expect(takerLines).not.toContain('bidoof-handed-back');
    });

    it('a line naming the Partner waits for the cast, then interpolates it', async () => {
        const anonymous = configure({ cast: false });
        await anonymous.refresh(DAY);
        expect(drain(anonymous)).not.toContain('kangaskhan-partner');

        TestBed.resetTestingModule();
        // Bronze: the rank band whose lines name the team out loud.
        const known = configure({ teamName: 'Team Ember', rankPoints: 100 });
        await known.refresh(DAY);
        const texts = drainText(known);
        expect(texts.some(text => text.includes('Eevee'))).toBe(true);
        expect(texts.some(text => text.includes('Team Ember'))).toBe(true);
        // Nothing ships a raw parameter or a raw key
        for (const text of texts) {
            expect(text).not.toContain('{{');
            expect(text.startsWith('story.')).toBe(false);
        }
    });

    it('{{partner}} names the Partner in the party now, not the recorded pick', async () => {
        const service = configure({
            teamName: 'Team Ember',
            rankPoints: 100,
            currentPartner: { species: 'Riolu', dexNo: 447 },
        });
        await service.refresh(DAY);
        const texts = drainText(service);
        expect(texts.some(text => text.includes('Riolu'))).toBe(true);
        expect(texts.some(text => text.includes('Eevee'))).toBe(false);
    });

    it('the overheard log records only what was shown, and is capped', async () => {
        const service = configure();
        await service.refresh(DAY);
        const play = service.pick(EVERYONE, NOW)!;
        service.noteHeard(play.lines[0]);
        expect(service.overheard().length).toBe(1);
        expect(service.overheard()[0].text).toBe(play.lines[0].text);
        // Cast names come from story.cast.<id>.name, not the raw station key
        expect(service.overheard()[0].speakerName).not.toBe(play.lines[0].speaker);

        for (let i = 0; i < BALANCE.hubChatterLogCap + 10; i++) {
            service.noteHeard({ speaker: 'shop', text: `line ${i}` });
        }
        expect(service.overheard().length).toBe(BALANCE.hubChatterLogCap);
        // Oldest dropped, newest kept
        expect(service.overheard().at(-1)!.text).toBe(
            `line ${BALANCE.hubChatterLogCap + 9}`,
        );
    });

    it('castName falls back to the species when the key is missing', () => {
        const service = configure();
        expect(service.castName('storage')).toBe('Kangaskhan');
        expect(service.castName('nobody' as HubCastId)).toBe('nobody');
    });
});

/**
 * The offline half of the ticket. The ambient layer performs NO server read
 * at all — not a deferred one, not a best-effort one — so "offline" here
 * means two things, both asserted: nothing reaches the network, and a local
 * read that fails leaves a quiet square rather than a broken one.
 */
describe('HubChatterService — offline', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
        // Here, not at the end of the test: a failed expect would otherwise
        // hand the next spec file in this worker a fetch that always rejects.
        vi.unstubAllGlobals();
    });

    it('never touches the network to decide what the town says', async () => {
        const fetchSpy = vi.fn(() => Promise.reject(new Error('offline')));
        vi.stubGlobal('fetch', fetchSpy);
        const service = configure();

        expect(await service.refresh(DAY)).toBe(true);
        const play = service.pick(EVERYONE, NOW);
        expect(play).not.toBeNull();
        service.noteHeard(play!.lines[0]);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('an unreadable save leaves the square quiet, never stuck', async () => {
        const crashReports = fakeCrashReports();
        const service = configure({ throws: true }, crashReports);

        expect(await service.refresh(DAY)).toBe(false);
        expect(service.ready()).toBe(false);
        // The hub keeps running: pick() answers, it just answers "nothing".
        expect(service.pick(EVERYONE, NOW)).toBeNull();
        expect(service.overheard()).toEqual([]);
        expect(crashReports.reported).toEqual([
            { where: 'hub-chatter/snapshot', error: expect.objectContaining({ message: 'profile unreadable' }) },
        ]);
    });

    it('recovers on the next refresh once the save is readable again', async () => {
        const crashReports = fakeCrashReports();
        const fake: FakeSave = { throws: true };
        const service = configure(fake, crashReports);
        expect(await service.refresh(DAY)).toBe(false);
        fake.throws = false;
        expect(await service.refresh(DAY)).toBe(true);
        expect(crashReports.wheres()).toEqual(['hub-chatter/snapshot']);
        expect(service.pick(EVERYONE, NOW)).not.toBeNull();
    });
});

/** Every entry the service will offer, drained by the no-repeat rule. */
function drain(service: HubChatterService): string[] {
    const ids: string[] = [];
    for (let i = 0; i < 80; i++) {
        const play = service.pick(EVERYONE, NOW);
        if (!play) break;
        ids.push(play.id);
    }
    return ids;
}

function drainText(service: HubChatterService): string[] {
    const texts: string[] = [];
    for (let i = 0; i < 80; i++) {
        const play = service.pick(EVERYONE, NOW);
        if (!play) break;
        texts.push(...play.lines.map(line => line.text));
    }
    return texts;
}
