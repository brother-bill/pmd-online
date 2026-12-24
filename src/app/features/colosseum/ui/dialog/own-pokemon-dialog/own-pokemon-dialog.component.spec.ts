import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enText } from '../../../../../../testing/en-pack';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { OWN_REFUSAL_KEYS, type OwnRefusal } from '../../../lib/colosseum-own';
import { ColosseumRunService, type ColosseumOwnChoice } from '../../../services/colosseum-run.service';
import { OwnPokemonDialogComponent } from './own-pokemon-dialog.component';

/**
 * Bring your own's roster (doc 64 §15.4), against the shipped English: what
 * a row says, the reason one that cannot come carries, the order it is
 * handed, and what it closes with. Who can come is `colosseum-own.spec.ts`'s;
 * the way in and out of the picker is `colosseum-hud-own.component.spec.ts`'s.
 */

const entry = (id: string, species: string, patch: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id,
    species,
    dexNo: 1,
    level: 50,
    xp: 0,
    moves: ['Tackle'],
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-12-24',
    ...patch,
});

const choice = (e: PmdRosterEntry, refusal: OwnRefusal | null = null): ColosseumOwnChoice => ({ entry: e, refusal });

async function open(read: () => Promise<ColosseumOwnChoice[]>) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [OwnPokemonDialogComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: DialogRef, useValue: { close } },
            { provide: ColosseumRunService, useValue: { ownChoices: read } },
        ],
    });
    const fixture = TestBed.createComponent(OwnPokemonDialogComponent);
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    fixture.detectChanges();
    const settle = async () => {
        await fixture.componentInstance.loaded;
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
    };
    return {
        close,
        settle,
        rows: () => [...root.querySelectorAll<HTMLButtonElement>('.lib-game-menu-item')],
        notice: () => root.querySelector('[data-testid="own-pokemon-notice"]')?.textContent?.trim() || null,
    };
}

const words = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? null;

describe('OwnPokemonDialogComponent (doc 64 §15.4)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('lists them in the order it is handed: the name, the species under a nickname, the level, the reason', async () => {
        const ui = await open(async () => [
            choice(entry('a', 'Garchomp', { level: 71 }), 'size'),
            choice(entry('b', 'Lechonk', { nickname: 'Truffle', level: 9 })),
            choice(entry('c', 'Fidough')),
        ]);
        await ui.settle();
        const [garchomp, truffle, fidough] = ui.rows();
        expect(ui.rows()).toHaveLength(3);
        expect(words(garchomp!.querySelector('.name'))).toBe('Garchomp');
        expect(garchomp!.querySelector('.species')).toBeNull();
        expect(words(garchomp!.querySelector('.level'))).toBe('Lv 71');
        expect(words(garchomp!.querySelector('.reason'))).toBe('Too big for this pick; bigger ones can come later in the run');
        expect(garchomp!.getAttribute('aria-disabled')).toBe('true');
        expect(garchomp!.getAttribute('aria-label')).toBe('Garchomp, Lv 71, Too big for this pick; bigger ones can come later in the run');

        expect(words(truffle!.querySelector('.name'))).toBe('Truffle');
        expect(words(truffle!.querySelector('.species'))).toBe('Lechonk');
        expect(truffle!.getAttribute('aria-label')).toBe('Truffle, Lechonk, Lv 9');
        expect(truffle!.querySelector('.reason')).toBeNull();
        expect(truffle!.getAttribute('aria-disabled')).not.toBe('true');
        expect(fidough!.getAttribute('aria-label')).toBe('Fidough, Lv 50');
        expect(ui.notice()).toBeNull();
        // The cursor starts on the first that can come, not on a row that cannot.
        expect(document.activeElement).toBe(truffle);
    });

    it('says each reason in its own words', async () => {
        const reasons = Object.keys(OWN_REFUSAL_KEYS) as OwnRefusal[];
        const ui = await open(async () => reasons.map(reason => choice(entry(reason, 'Pikachu'), reason)));
        await ui.settle();
        const said = ui.rows().map(row => words(row.querySelector('.reason')));
        expect(said).toEqual(reasons.map(reason => enText(OWN_REFUSAL_KEYS[reason])));
        expect(new Set(said).size).toBe(reasons.length);
        expect(said[reasons.indexOf('card')]).toBe('One like it is already on this card');
    });

    it('closes with the one pressed, and a press on one that cannot come does nothing', async () => {
        const truffle = entry('b', 'Lechonk', { nickname: 'Truffle' });
        const ui = await open(async () => [choice(entry('a', 'Mewtwo'), 'legend'), choice(truffle)]);
        await ui.settle();
        ui.rows()[0]!.click();
        expect(ui.close).not.toHaveBeenCalled();
        ui.rows()[1]!.click();
        expect(ui.close.mock.calls).toEqual([[truffle]]);
    });

    it('says so when nobody can come, each row still saying why, and with no row at all', async () => {
        const ui = await open(async () => [choice(entry('a', 'Mewtwo'), 'legend'), choice(entry('b', 'Garchomp'), 'size')]);
        await ui.settle();
        expect(ui.notice()).toBe('None of your Pokémon can come at this pick.');
        expect(ui.rows().every(row => row.querySelector('.reason') !== null)).toBe(true);
        TestBed.resetTestingModule();
        const none = await open(async () => []);
        await none.settle();
        expect(none.notice()).toBe('None of your Pokémon can come at this pick.');
        expect(none.rows()).toHaveLength(0);
    });

    it('says the roster is being read, and that it could not be, which is not the same as nobody', async () => {
        let fail = (_: Error): void => undefined;
        const ui = await open(() => new Promise((_, reject) => (fail = reject)));
        expect(ui.notice()).toBe('One moment…');
        fail(new Error('closed'));
        await ui.settle();
        expect(ui.notice()).toBe("Your Pokémon couldn't be read. Close this and try again.");
    });
});
