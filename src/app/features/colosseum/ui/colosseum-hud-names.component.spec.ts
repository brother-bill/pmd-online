import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHudActions, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { FINAL_BOUT } from '../lib/colosseum-opponents';
import type { ArmySettled } from '../lib/colosseum-army-receipt';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The scoreboard and header say what is so (doc 64 polish, finding 12): the
 * sides are "Your army" and "Opponent", or Red and Blue in an exhibition,
 * and the header stays on the bout just fought until Continue.
 */

const RED = { standing: 2, total: 3, hp: 56, maxHp: 100 };
const BLUE = { standing: 3, total: 3, hp: 65, maxHp: 100 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 4, turnLimit: 40, backed: 'red', red: RED, blue: BLUE, speed: 1, exhibition: false };

interface Receipt {
    run: { bout: number; hearts: number; purse: number; endReason?: string; payout?: number };
    boutRecord: { bout: number } | null;
    last: { bout: number } | null;
    paid: boolean;
}

/** A run with bout `bout` (0-based) on the sand. */
const fighting = (bout: number): Receipt => ({
    run: { bout, hearts: 2, purse: 0 }, boutRecord: { bout }, last: bout > 0 ? { bout: bout - 1 } : null, paid: false,
});
const settledAs = (bout: number): ArmySettled => ({ bout, matchupId: 'spec', winner: 'blue', outcome: 'lose', prize: 0 });

function mount(watch: ColosseumWatch | null, first: Receipt | null = null) {
    const receipt = signal(first);
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            {
                provide: ColosseumRunService,
                useValue: { receipt, money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'loading', refusal: () => null },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    store.bind({} as ColosseumHudActions);
    store.setStage('watching');
    store.setWatch(watch);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    const root = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(`[data-testid=colosseum-scoreboard] ${selector}`)];
    const header = () => {
        fixture.detectChanges();
        return root.querySelector('[data-testid=colosseum-bout]')?.textContent ?? null;
    };
    fixture.detectChanges();
    return { store, receipt, all, header };
}

describe('ColosseumHudComponent: the names on the scoreboard', () => {
    afterEach(() => TestBed.resetTestingModule());

    const read = ({ all }: ReturnType<typeof mount>) => ({
        badges: all('.badge').map(b => [b.textContent, b.classList.contains('red') ? 'red' : 'blue']),
        spoken: all('[role=img]').map(e => e.getAttribute('aria-label')),
    });

    it('are Your army and Opponent, in red and blue as before', () => {
        expect(read(mount(WATCH))).toEqual({
            badges: [['Your army', 'red'], ['Opponent', 'blue']],
            spoken: ['Your army: 56% HP', 'Share of the HP left: Your army 46%, Opponent 54%', 'Opponent: 65% HP'],
        });
    });

    it('are Red and Blue in an exhibition', () => {
        expect(read(mount({ ...WATCH, backed: null, exhibition: true }))).toEqual({
            badges: [['Red', 'red'], ['Blue', 'blue']],
            spoken: ['Red: 56% HP', 'Share of the HP left: Red 46%, Blue 54%', 'Blue: 65% HP'],
        });
    });
});

describe('ColosseumHudComponent: the header stays on the bout just fought', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('through the hold and the result, and moves on at Continue', () => {
        const { store, receipt, header } = mount(null, fighting(0));
        expect(header()).toBe('Bout 1 of 6');
        store.setWatch(WATCH);
        expect(header()).toBe('Bout 1 of 6');

        // The settle is saved while the arena still holds on the winners.
        receipt.set({ run: { bout: 1, hearts: 1, purse: 0 }, boutRecord: null, last: { bout: 0 }, paid: false });
        store.setHolding(true);
        expect(header()).toBe('Bout 1 of 6');
        store.setHolding(false);
        store.setSettled(settledAs(0));
        store.setStage('settled');
        expect(header()).toBe('Bout 1 of 6');

        store.setSettled(null);
        store.setStage('ready');
        expect(header()).toBe('Bout 2 of 6');
    });

    it.each([
        ['the last heart', 3, 'hearts', 'Bout 4 of 6'],
        ['the Final', FINAL_BOUT, 'finalLost', 'The Final'],
    ])('is still there when %s ends the run, until Continue', (_, bout, endReason, label) => {
        const { store, receipt, header } = mount(WATCH, fighting(bout));
        expect(header()).toBe(label);
        // The run is over and paid the moment the bout settles.
        receipt.set({ run: { bout: bout + 1, hearts: 0, purse: 0, endReason, payout: 0 }, boutRecord: null, last: { bout }, paid: true });
        expect(header()).toBe(label);
        store.setSettled(settledAs(bout));
        store.setStage('settled');
        expect(header()).toBe(label);

        store.setSettled(null);
        store.setStage('ready');
        expect(header()).toBeNull();
    });

    it('is not taken from the last run bout by an exhibition', () => {
        const { header } = mount({ ...WATCH, backed: null, exhibition: true }, { ...fighting(1), boutRecord: null });
        expect(header()).toBe('Bout 2 of 6');
    });
});
