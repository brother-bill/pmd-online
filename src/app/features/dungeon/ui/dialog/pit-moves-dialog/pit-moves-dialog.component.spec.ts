import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { PIT_ENTRY_LEVEL } from '../../../../../shared/config/pit-config';
import { MAX_MOVES } from '../../../../../shared/types/pokemon';
import { EN_PACK, enInstant } from '../../../../../../testing/en-pack';
import { FORME_MOVES } from '../../../../../../testing/forme-move-cases';
import { makeElementsVisible } from '../../../../../../testing/fakes/offset-parent';
import { PitGateWaitService } from '../../../../multiplayer/services/pit-gate-wait.service';
import { relearnableMoves } from '../../../lib/progression';
import { readPitMovePick, writePitMovePick } from '../../../lib/progression/pit-move-picks';
import { pitCopyOf } from '../../../lib/progression/run-copy';
import { getDefaultMoveset } from '../../../lib/turn-system/entity-stats-factory';
import type { PitMoveSheet } from './pit-move-sheet';
import { PitMovesDialogComponent } from './pit-moves-dialog.component';

/**
 * The Pit move picker (doc 97 §4), through the real `DialogService`, the
 * real learnsets, the real English pack and the real device storage: choose,
 * save, reopen, clear, the fifth move, and a species with nothing to choose.
 * What a run does with a pick is `run-copy.spec.ts`'s; here the copy is only
 * asked whether it agrees with what the screen said.
 */

/** Ten moves by level 5, so there is a choice. */
const PIKACHU = member({ id: 'pika', species: 'Pikachu', dexNo: 25, partySlot: 0, moves: ['Thunder'] });
/** Three moves by level 5: nothing to choose. */
const BULBASAUR = member({ id: 'bulba', species: 'Bulbasaur', dexNo: 1, partySlot: 1, moves: ['Solar Beam'] });

function member(patch: Partial<PmdRosterEntry>): PmdRosterEntry {
    return {
        id: 'm',
        species: 'Pikachu',
        dexNo: 25,
        level: 40,
        xp: 0,
        moves: [],
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-12-22T00:00:00.000Z',
        ...patch,
    };
}

const t = (key: string, params?: Record<string, unknown>) => enInstant(`set_out.pit_moves.${key}`, params);

const countLine = (moves: readonly string[], standing: 'is_usual' | 'is_pick' | 'unsaved') =>
    `${t('count', { count: moves.length, max: MAX_MOVES, moves: moves.join(', ') })} ${t(standing)}`;

describe('PitMovesDialogComponent', () => {
    let party: PmdRosterEntry[];
    let restoreVisibility: () => void;
    const reported = vi.fn();
    /** The picker closed (`PitGateWaitService.choosing`'s answer). */
    const pickerClosed = vi.fn();
    const choosing = vi.fn((_close: () => void) => pickerClosed);

    beforeEach(() => {
        party = [PIKACHU, BULBASAUR];
        reported.mockClear();
        choosing.mockClear();
        pickerClosed.mockClear();
        restoreVisibility = makeElementsVisible();
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [
                { provide: SaveService, useValue: { getParty: async () => party, getRoster: async () => party } },
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: PitGateWaitService, useValue: { choosing } },
                { provide: CrashReportService, useValue: { reportRejection: () => reported } },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() },
                },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN_PACK as Record<string, string>);
        translate.use('en');
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        restoreVisibility();
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    function close(): void {
        TestBed.inject(DialogService).closeAll();
        tick();
        expect(document.querySelector('app-pit-moves-dialog')).toBeNull();
    }

    it('tells the party the picker is open for as long as it is (doc 97 §5.4)', async () => {
        await open();
        expect(choosing).toHaveBeenCalledOnce();
        expect(pickerClosed).not.toHaveBeenCalled();
        close();
        expect(pickerClosed).toHaveBeenCalledOnce();
    });

    it('closes, saving nothing, when the party has waited too long for a player who is away', async () => {
        await open();
        choosing.mock.lastCall![0]();
        tick();
        expect(document.querySelector('app-pit-moves-dialog')).toBeNull();
        expect(pickerClosed).toHaveBeenCalledOnce();
        expect(readPitMovePick(PIKACHU.id)).toBeNull();
    });

    const tick = () => TestBed.inject(ApplicationRef).tick();

    async function open(sheet?: PitMoveSheet): Promise<void> {
        const ref = TestBed.inject(DialogService).open(PitMovesDialogComponent);
        tick();
        const dialog = ref.componentInstance as unknown as { ready: Promise<void>; sheets: { set(sheets: Map<string, PitMoveSheet>): void } };
        await dialog.ready;
        if (sheet) dialog.sheets.set(new Map(party.map(({ id }) => [id, sheet])));
        tick();
        await Promise.resolve();
        tick();
        expect(reported).not.toHaveBeenCalled();
    }

    const pane = () => document.querySelector<HTMLElement>('app-pit-moves-dialog')!;
    const text = (selector: string) =>
        pane().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const rows = () => [...pane().querySelectorAll<HTMLButtonElement>('button[data-pit-move]')];
    const names = () => rows().map(row => row.dataset['pitMove']!);
    const chosen = () => rows().filter(row => row.getAttribute('aria-pressed') === 'true').map(row => row.dataset['pitMove']!);
    const status = () => text('.announce[role="status"]');
    const saveButton = () => pane().querySelector<HTMLButtonElement>('[data-pit-moves-save]');
    const usualButton = () => pane().querySelector<HTMLButtonElement>('[data-pit-moves-usual]');

    /** Turn to the page holding `move` and give its row. */
    function row(move: string): HTMLButtonElement {
        const list = pane().querySelector<HTMLElement>('.moves')!;
        const press = (key: string) => {
            const target = rows().find(r => r.tabIndex === 0) ?? list;
            target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            tick();
        };
        press('Home');
        for (let i = 0; i < 40; i++) {
            const found = rows().find(r => r.dataset['pitMove'] === move);
            if (found) return found;
            press('ArrowDown');
        }
        throw new Error(`no row for ${move}`);
    }

    function press(target: HTMLButtonElement): void {
        target.click();
        tick();
    }

    async function choices(species = 'Pikachu'): Promise<string[]> {
        return relearnableMoves(species, PIT_ENTRY_LEVEL);
    }

    async function usualMoves(entry: PmdRosterEntry): Promise<string[]> {
        return (await pitCopyOf(entry, undefined, getDefaultMoveset, PIT_ENTRY_LEVEL, relearnableMoves, () => null)).moves;
    }

    /** Take off everything chosen, then choose `moves` in order. */
    function choose(moves: readonly string[], from: readonly string[]): void {
        for (const move of from) press(row(move));
        for (const move of moves) press(row(move));
    }

    it('opens on the leader: a tab each, every move the species can know, the usual set chosen in words', async () => {
        await open();
        const tabs = [...pane().querySelectorAll('[role="tab"]')].map(tab => tab.textContent!.trim());
        expect(tabs).toEqual(['Pikachu', 'Bulbasaur']);

        const learnable = await choices();
        const usual = await usualMoves(PIKACHU);
        expect(learnable.length).toBeGreaterThan(MAX_MOVES);
        for (const move of learnable) expect(row(move)).toBeTruthy();
        expect(text('[data-pit-moves-count]')).toBe(countLine(usual, 'is_usual'));

        // Said in words on the row and in its name, and pressed: never color alone.
        const on = row(usual[0]);
        expect(on.querySelector('.state')!.textContent!.trim()).toBe(t('chosen'));
        expect(on.getAttribute('aria-label')).toContain(t('chosen'));
        expect(on.getAttribute('aria-pressed')).toBe('true');
        const off = row(learnable.find(move => !usual.includes(move))!);
        expect(off.querySelector('.state')).toBeNull();
        expect(off.getAttribute('aria-label')).not.toContain(t('chosen'));
        expect(off.getAttribute('aria-pressed')).toBe('false');
    });

    it('says where a pick is kept, whose it is, and that a run under way keeps its moves', async () => {
        await open();
        expect(text('[data-pit-moves-notes]')).toBe([t('note_device'), t('note_party'), t('note_parked')].join(' '));
    });

    it('the details follow the cursor', async () => {
        await open();
        const [first, second] = await choices();
        row(first).focus();
        tick();
        expect(pane().querySelector('app-move-details')!.getAttribute('data-move')).toBe(first);
        row(first).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        tick();
        expect(pane().querySelector('app-move-details')!.getAttribute('data-move')).toBe(second);
        const active = rows().find(r => r.tabIndex === 0)!;
        expect(active.getAttribute('aria-describedby')).toBe(pane().querySelector('app-move-details')!.id);
    });

    it('chooses, saves, reopens on the pick in its slots, and clears it', async () => {
        const usual = await usualMoves(PIKACHU);
        const learnable = await choices();
        const others = learnable.filter(move => !usual.includes(move));
        const pick = [others[1], others[0], usual[0]];

        await open();
        choose(pick, usual);
        expect(text('[data-pit-moves-count]')).toBe(countLine(pick, 'unsaved'));
        // Nothing is stored until Save.
        expect(readPitMovePick('pika')).toBeNull();
        press(saveButton()!);
        expect(readPitMovePick('pika')).toEqual(pick);
        expect(status()).toBe(t('saved', { name: 'Pikachu', moves: pick.join(', ') }));
        expect(text('[data-pit-moves-count]')).toBe(countLine(pick, 'is_pick'));
        // The run enters with exactly what the screen said.
        const copy = await pitCopyOf(PIKACHU, undefined, getDefaultMoveset, PIT_ENTRY_LEVEL, relearnableMoves);
        expect(copy.moves).toEqual(pick);

        close();
        await open();
        expect(text('[data-pit-moves-count]')).toBe(countLine(pick, 'is_pick'));

        press(usualButton()!);
        expect(readPitMovePick('pika')).toBeNull();
        expect(status()).toBe(t('cleared', { name: 'Pikachu', moves: usual.join(', ') }));
        expect(text('[data-pit-moves-count]')).toBe(countLine(usual, 'is_usual'));
    });

    it('refuses a fifth move with the reason, and takes it once one is off', async () => {
        await open();
        const usual = await usualMoves(PIKACHU);
        const fifth = (await choices()).find(move => !usual.includes(move))!;
        const refused = row(fifth);
        // Reachable, so the press can say why.
        expect(refused.disabled).toBe(false);
        press(refused);
        expect(status()).toBe(t('refuse_full', { max: 4, move: fifth }));
        expect(row(fifth).getAttribute('aria-pressed')).toBe('false');

        press(row(usual[1]));
        expect(status()).toBe('');
        press(row(fifth));
        expect(row(fifth).getAttribute('aria-pressed')).toBe('true');
        expect(text('[data-pit-moves-count]')).toContain([usual[0], usual[2], usual[3], fifth].join(', '));
    });

    it('will not save an empty set, and says what to do', async () => {
        await open();
        choose([], await usualMoves(PIKACHU));
        expect(chosen()).toEqual([]);
        press(saveButton()!);
        expect(status()).toBe(t('refuse_none'));
        expect(readPitMovePick('pika')).toBeNull();
    });

    it('Enter and Space press a move, as a tap does', async () => {
        await open();
        const [usual] = await usualMoves(PIKACHU);
        pressActivationKey(row(usual), 'Enter');
        tick();
        expect(row(usual).getAttribute('aria-pressed')).toBe('false');
        pressActivationKey(row(usual), ' ');
        tick();
        expect(row(usual).getAttribute('aria-pressed')).toBe('true');
    });

    it('with four or fewer moves to know, shows them and says there is nothing to choose', async () => {
        await open();
        press([...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')][1]);
        const usual = await usualMoves(BULBASAUR);
        expect((await choices('Bulbasaur')).length).toBeLessThanOrEqual(MAX_MOVES);
        expect(text('[data-pit-moves-fixed]')).toBe(t('fixed', { name: 'Bulbasaur', max: 4, level: PIT_ENTRY_LEVEL }));
        expect(names()).toEqual(usual);
        expect(rows().every(r => !r.hasAttribute('aria-pressed'))).toBe(true);
        expect(saveButton()).toBeNull();
        expect(usualButton()).toBeNull();
        expect(text('[data-pit-moves-count]')).toBe(t('enters_usual', { name: 'Bulbasaur', moves: usual.join(', ') }));
        press(rows()[0]);
        expect(names()).toEqual(usual);
        expect(readPitMovePick('bulba')).toBeNull();
    });

    it('keeps what was chosen for one member while another is on screen, and saves only the one shown', async () => {
        party = [PIKACHU, { ...PIKACHU, id: 'raichu', species: 'Raichu', dexNo: 26, partySlot: 1 }];
        await open();
        const tabs = () => [...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        const [off] = await usualMoves(PIKACHU);
        press(row(off));
        press(tabs()[1]);
        press(saveButton()!);
        expect(readPitMovePick('raichu')).toEqual(await usualMoves(party[1]));
        expect(readPitMovePick('pika')).toBeNull();
        press(tabs()[0]);
        expect(row(off).getAttribute('aria-pressed')).toBe('false');
    });

    it('a stored pick the species can no longer know shows the usual moves', async () => {
        writePitMovePick('pika', ['Bubble'], ['pika']);
        await open();
        expect(text('[data-pit-moves-count]')).toBe(countLine(await usualMoves(PIKACHU), 'is_usual'));
    });

    it('says so when the device will not store the pick', async () => {
        await open();
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        press(saveButton()!);
        expect(status()).toBe(t('not_kept'));
        expect(text('[data-pit-moves-count]')).toContain(t('is_usual'));
    });

    // No such move is known by the Pit's entry level today, so the sheet is handed one.
    it.each(FORME_MOVES)('$move of $forme is $type in the row, its name and the details', async c => {
        party = [member({ id: 'pika', species: c.species, heldItem: c.itemId })];
        await open({ learnable: [c.move, 'Growl'], usual: [c.move, 'Growl'], pick: null });
        expect(row(c.move).querySelector('app-type-icon')!.getAttribute('data-type')).toBe(c.type);
        expect(row(c.move).getAttribute('aria-label')!.split(', ')[1]).toBe(c.type);
        expect(text('app-move-details app-type-chip')).toBe(c.type);
    });
});
