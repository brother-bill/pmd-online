import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { ConfirmData } from '../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RegisterListService } from '../../../dungeon/services/register-list/register-list.service';
import { enInstant } from '../../../../../testing/en-pack';
import { BoardRecruitOfferService } from './board-recruit-offer.service';

const OFFER = { missionId: 'daily-2026-12-21-3', species: 'Togepi', level: 7 };
const ROSTER_ID = `mission-recruit-${OFFER.missionId}`;

/**
 * A daily rescue's client asking to join after the turn-in (owner
 * 2026-12-21, `board-recruit.ts`): the ordinary recruit question, Yes adds
 * it, No adds nothing, a full roster is told so and never asked.
 */
describe('BoardRecruitOfferService', () => {
    let roster: { id: string }[];
    let room: boolean[];
    let answer: boolean;
    let asked: ConfirmData[];
    let added: { species: string; level: number; opts: Record<string, unknown> }[];

    function setup(): { service: BoardRecruitOfferService; notices: ScreenNoticeService } {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        getRoster: async () => roster,
                        // One answer per read, the last one repeating.
                        canAddToRoster: async () => (room.length > 1 ? room.shift()! : room[0]),
                        addToRoster: async (species: string, level: number, opts: Record<string, unknown>) => {
                            added.push({ species, level, opts });
                            return { id: opts['id'], species, level };
                        },
                    },
                },
                {
                    provide: DialogService,
                    useValue: {
                        confirm: async (data: ConfirmData) => {
                            asked.push(data);
                            return data.notice ? true : answer;
                        },
                    },
                },
                { provide: RegisterListService, useValue: { askLine: (receipt?: object) => `can register: ${receipt !== undefined}` } },
                { provide: TranslationService, useValue: { instant: (key: string, params?: Record<string, unknown>) => enInstant(key, params) } },
            ],
        });
        return { service: TestBed.inject(BoardRecruitOfferService), notices: TestBed.inject(ScreenNoticeService) };
    }

    beforeEach(() => {
        roster = [];
        room = [true];
        answer = true;
        asked = [];
        added = [];
    });

    afterEach(() => TestBed.resetTestingModule());

    it('asks with the ordinary recruit question, at the job level', async () => {
        const { service } = setup();
        await service.ask(OFFER);
        expect(asked).toHaveLength(1);
        expect(asked[0]).toEqual({
            icon: 'coop',
            title: enInstant('story.dungeon.recruit.title', { name: 'Togepi', level: 7 }),
            body: enInstant('story.dungeon.recruit.body', { name: 'Togepi', level: 7 }),
            // It joins in town, so it gets no receipt
            note: 'can register: false',
            confirmLabel: enInstant('story.dungeon.recruit.accept'),
            cancelLabel: enInstant('story.dungeon.recruit.decline'),
        });
        expect(asked[0].body).toContain('Togepi (Lv 7)');
    });

    it('Yes: joins to Kangaskhan Storage under the notice id, with moves, and says so', async () => {
        const { service, notices } = setup();
        expect(await service.ask(OFFER)).toBe('joined');
        expect(added).toHaveLength(1);
        expect(added[0]).toMatchObject({ species: 'Togepi', level: 7, opts: { id: ROSTER_ID, toStorage: true, origin: 'unfiled' } });
        expect((added[0].opts['moves'] as string[]).length).toBeGreaterThan(0);
        expect(notices.current()?.text).toBe(enInstant('story.board.recruit.joined', { species: 'Togepi' }));
    });

    it('No: adds nobody and says nothing more', async () => {
        const { service, notices } = setup();
        answer = false;
        expect(await service.ask(OFFER)).toBe('declined');
        expect(added).toEqual([]);
        expect(asked).toHaveLength(1);
        expect(notices.current()).toBeNull();
    });

    it('a full roster is told so instead of being asked, and nobody joins', async () => {
        const { service } = setup();
        room = [false];
        expect(await service.ask(OFFER)).toBe('roster-full');
        expect(added).toEqual([]);
        expect(asked).toHaveLength(1);
        expect(asked[0].notice).toBe(true);
        expect(asked[0].cancelLabel).toBeUndefined();
        expect(asked[0].body).toBe(`Togepi wanted to join your team, but your roster is full (${BALANCE.rosterCap} Pokémon).`);
    });

    it('a roster that filled while the question was open: the Yes is told the roster is full', async () => {
        const { service } = setup();
        room = [true, false];
        expect(await service.ask(OFFER)).toBe('roster-full');
        expect(added).toEqual([]);
        expect(asked.map(data => data.notice === true)).toEqual([false, true]);
    });

    it('already on the roster under the notice id: nothing is asked again', async () => {
        const { service } = setup();
        roster = [{ id: ROSTER_ID }];
        expect(await service.ask(OFFER)).toBe('joined');
        expect(asked).toEqual([]);
        expect(added).toEqual([]);
    });
});
