import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { emptyDojoRecord } from '../../../../../shared/lib/records/dojo-tickets';
import { enInstant } from '../../../../../../testing/en-pack';
import { FakeAccountRestriction } from '../../../../../../testing/fake-account-restriction';
import { DOJO_DEFAULT_RULESET } from '../../../lib/dojo-ruleset';
import { DojoSessionService } from '../../../services/dojo-session.service';
import { PartySessionService } from '../../../services/party-session.service';
import { SparBettingComponent } from './spar-betting.component';
import { SparLobbyComponent } from './spar-lobby.component';

/** The Spar lobby of a restricted account (doc 100 §4.4): the seat is closed, and the lobby says why. */
async function setup(seated = false) {
    const restriction = new FakeAccountRestriction();
    const takeSeat = vi.fn(() => !restriction.on());
    await TestBed.configureTestingModule({
        imports: [SparLobbyComponent],
        providers: [
            restriction.provider(),
            { provide: TranslationService, useValue: { instant: enInstant } },
            { provide: PartySessionService, useValue: { selfId: 'me', unavailable: () => false, noWebRtc: () => false, peers: () => [] } },
            {
                provide: DojoSessionService,
                useValue: {
                    betting: { active: () => false, pool: () => null },
                    seats: signal(seated ? ['me'] : []), teams: () => ({ me: 'a' }), ruleset: signal(DOJO_DEFAULT_RULESET),
                    tickets: signal(emptyDojoRecord()), ticketsLeft: () => 3, ticketsEarnableToday: () => 5,
                    seatRequestPending: () => false, abortedStart: () => null, blockReason: () => 'seats',
                    spectators: () => [], isSeated: () => seated, isReady: () => false,
                    takeSeat, setSelfReady: vi.fn(), leaveSeat: vi.fn(),
                },
            },
        ],
    })
        .overrideComponent(SparLobbyComponent, {
            remove: { imports: [SparBettingComponent] },
            add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        })
        .compileComponents();
    const fixture = TestBed.createComponent(SparLobbyComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (key: string) =>
        [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === enInstant(key));
    return { fixture, root, restriction, takeSeat, button };
}

afterEach(() => TestBed.resetTestingModule());

describe('SparLobbyComponent: a restricted account', () => {
    it('is offered the seat as ever while nothing is restricted', async () => {
        const ui = await setup();
        const seat = ui.button('story.dojo.lobby.take-seat')!;
        expect(seat.getAttribute('aria-disabled')).toBeNull();
        expect(seat.hasAttribute('aria-describedby')).toBe(false);
        expect(ui.button('player_notices.restriction.why')).toBeUndefined();
        seat.click();
        expect(ui.takeSeat).toHaveBeenCalledOnce();
    });

    it.each([
        ['Take a seat', false, 'story.dojo.lobby.take-seat'],
        ['Ready', true, 'story.dojo.lobby.ready-toggle'],
    ] as const)('%s stays reachable, is aria-disabled, and is described by the reason', async (_name, seated, key) => {
        const ui = await setup(seated);
        ui.restriction.on.set(true);
        ui.fixture.detectChanges();
        const button = ui.button(key)!;
        expect(button.disabled).toBe(false);
        expect(button.getAttribute('aria-disabled')).toBe('true');
        const reason = ui.root.querySelector(`#${button.getAttribute('aria-describedby')}`);
        expect(reason?.textContent).toBe(enInstant('story.dojo.lobby.restricted'));
    });

    it('opens the notice from "Why is this closed?"', async () => {
        const ui = await setup();
        ui.restriction.on.set(true);
        ui.fixture.detectChanges();
        ui.button('player_notices.restriction.why')!.click();
        expect(ui.restriction.explained).toBe(1);
    });
});
