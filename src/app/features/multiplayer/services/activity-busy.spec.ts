import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { WorldRosterEntry } from '@singularity/pmd-contracts';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { RestaurantSessionService } from '../../restaurant/services/restaurant-session.service';
import { injectActivityBusy } from './activity-busy';
import { PartySessionService } from './party-session.service';
import { TableSessionService } from './table-session.service';

/**
 * The one busy test (doc 54 §1.3), shared by the party invite and the
 * trade. `party-invite.service.spec.ts` drives each activity through the
 * invite; this pins the one activity a caller opts into — a cutscene, which
 * both of them ask for (#6465).
 */
describe('injectActivityBusy', () => {
    function setup() {
        const state = {
            roster: signal<WorldRosterEntry[]>([]),
            inCutscene: signal(0),
            run: signal(false),
            sparring: signal<object | null>(null),
            table: signal(false),
            kitchen: { active: false },
        };
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: PartySessionService,
                    useValue: {
                        worldSelfId: () => 'w-me',
                        worldRoster: state.roster,
                        localPresence: () => ({ inCutscene: state.inCutscene() }),
                    },
                },
                { provide: DungeonRunService, useValue: { isActive: state.run, sparring: state.sparring } },
                { provide: TableSessionService, useValue: { isOpen: state.table } },
                { provide: RestaurantSessionService, useValue: state.kitchen },
            ],
        });
        return { state, isBusy: TestBed.runInInjectionContext(() => injectActivityBusy()) };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('is free with nothing going on', () => {
        const { isBusy } = setup();
        expect(isBusy()).toBe(false);
        expect(isBusy({ cutscene: true })).toBe(false);
    });

    it('counts a run, a spar, a table, a shift and the world away pin, for both callers', () => {
        const { state, isBusy } = setup();
        const cases: [string, () => void, () => void][] = [
            ['run', () => state.run.set(true), () => state.run.set(false)],
            ['spar', () => state.sparring.set({}), () => state.sparring.set(null)],
            ['table', () => state.table.set(true), () => state.table.set(false)],
            ['shift', () => (state.kitchen.active = true), () => (state.kitchen.active = false)],
            [
                'away',
                () => state.roster.set([{ id: 'w-me', alias: 'Me', room: 'hub', away: 'tiny-woods' } as WorldRosterEntry]),
                () => state.roster.set([]),
            ],
        ];
        for (const [what, on, off] of cases) {
            on();
            expect(isBusy(), what).toBe(true);
            expect(isBusy({ cutscene: true }), what).toBe(true);
            off();
        }
    });

    it('counts a cutscene only when asked to (the trade and the invite both ask)', () => {
        const { state, isBusy } = setup();
        state.inCutscene.set(1);
        expect(isBusy()).toBe(false);
        expect(isBusy({ cutscene: true })).toBe(true);
    });
});
