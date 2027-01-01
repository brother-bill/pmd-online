import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { onTestFinished, vi } from 'vitest';
import { EN_PACK, enText } from '../../../../../../testing/en-pack';
import { holdPad, pressEscape, rendered } from '../../../../../../testing/hold-confirm';
import { FORME_MOVES } from '../../../../../../testing/forme-move-cases';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ownNoteLine } from '../../../../multiplayer/lib/party-wait-lines';
import { MoveWaitNoticeService } from '../../../../multiplayer/services/move-wait-notice.service';
import type { PitTutorSheet } from '../../../lib/progression/pit-tutor';
import { PitTutorDialogComponent } from './pit-tutor-dialog.component';

/**
 * The Pit relearner's counter (doc 97 §3) against the real en.json: the
 * order it closes with, the free way back from every page, and what it will
 * not sell. Paying and teaching are `pit-tutor-counter.spec.ts`'s.
 */
const STOCK = [
    { move: 'Growl', known: true, tooStrong: false },
    { move: 'Ember', known: false, tooStrong: false },
    { move: 'Slash', known: false, tooStrong: true },
];
const SHEET: PitTutorSheet = {
    members: [
        { id: 'player', name: 'Cinder', level: 20, moves: ['Scratch', 'Growl', 'Dragon Breath', 'Smokescreen'], stock: STOCK },
        { id: 'roster-bulba', name: 'Bulbasaur', level: 18, moves: ['Tackle'], stock: [{ move: 'Growth', known: false, tooStrong: false }] },
    ],
    money: 740,
    price: 500,
    movesLeft: 1,
    maxPower: 50,
};

const text = (key: string, params: Record<string, unknown> = {}) =>
    enText(key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));

describe('PitTutorDialogComponent', () => {
    let fixture: ComponentFixture<PitTutorDialogComponent>;
    const close = vi.fn();
    const walkFocus = vi.fn();

    async function open(patch: Partial<PitTutorSheet> = {}) {
        close.mockClear();
        walkFocus.mockClear();
        TestBed.configureTestingModule({
            imports: [PitTutorDialogComponent, TranslateModule.forRoot()],
            providers: [
                { provide: DialogRef, useValue: { close } },
                { provide: DIALOG_DATA, useValue: { ...SHEET, ...patch } },
                { provide: DialogService, useValue: { walkFocus, claimInput: () => () => undefined } },
                { provide: TranslationService, useValue: { instant: text } },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN_PACK);
        translate.use('en');
        fixture = TestBed.createComponent(PitTutorDialogComponent);
        await fixture.whenStable();
    }

    const el = () => fixture.nativeElement as HTMLElement;
    const rows = () => [...el().querySelectorAll<HTMLElement>('[role="option"], [role="menuitem"]')];
    const row = (name: string) => rows().find(r => (r.getAttribute('aria-label') ?? r.textContent ?? '').trim().startsWith(name))!;
    const hint = () => el().querySelector('.hint')!.textContent!.trim();
    async function pick(name: string) {
        row(name).click();
        await fixture.whenStable();
    }
    async function back() {
        el().querySelector<HTMLButtonElement>('.action')!.click();
        await fixture.whenStable();
    }
    const TEACH = text('story.pit-tutor.confirm.teach', { cost: 500 });

    it('says how the waiting party stands, politely, on whichever page is up (doc 97 §5.2)', async () => {
        await open();
        const status = () => el().querySelector('app-move-wait-line [role="status"]')!;
        expect(status().getAttribute('aria-live')).toBe('polite');
        expect(status().textContent).toBe('');
        await pick('Cinder');
        const notice = TestBed.inject(MoveWaitNoticeService);
        notice.show(ownNoteLine(60));
        await fixture.whenStable();
        expect(status().textContent).toBe(text('dungeon.log.party.move-wait-left-self', { seconds: 60 }));
        notice.show(null);
        await fixture.whenStable();
        expect(status().textContent).toBe('');
    });

    it('asks who, which move, whether, and what to forget, then closes with the order', async () => {
        await open();
        await pick('Cinder');
        await pick('Ember');
        expect(hint()).toBe(text('story.pit-tutor.hint.confirm', { move: 'Ember', name: 'Cinder', cost: 500 }));
        await pick(TEACH);
        expect(rows().map(r => r.getAttribute('aria-label')!.split(',')[0])).toEqual(SHEET.members[0].moves);
        expect(close).not.toHaveBeenCalled();
        await pick('Growl');
        expect(close).toHaveBeenCalledExactlyOnceWith({ memberId: 'player', move: 'Ember', forget: 'Growl' });
    });

    it.each(FORME_MOVES)('$move on sale to, and known by, $forme is $type in the row, its name and the details', async c => {
        const moves = [c.move, 'Growl', 'Scratch', 'Tackle'];
        const stock = [{ move: c.move, known: true, tooStrong: true }, { move: 'Ember', known: false, tooStrong: false }];
        await open({ members: [{ id: 'player', name: 'Cinder', level: 20, moves, stock, user: { species: c.species, formeSpecies: c.forme } }] });
        const shown = () => [
            row(c.move).querySelector('app-type-icon')!.getAttribute('data-type'),
            row(c.move).getAttribute('aria-label')!.split(', ')[1],
            el().querySelector('app-move-details app-type-chip')!.textContent!.trim(),
        ];
        await pick('Cinder');
        expect(shown()).toEqual([c.type, c.type, c.type]);
        await pick('Ember');
        await pick(TEACH);
        expect(shown()).toEqual([c.type, c.type, c.type]);
    });

    it('asks nothing to be forgotten where a slot is free', async () => {
        await open();
        await pick('Bulbasaur');
        await pick('Growth');
        await pick(TEACH);
        expect(close).toHaveBeenCalledExactlyOnceWith({ memberId: 'roster-bulba', move: 'Growth', forget: null });
    });

    for (const [name, press] of [
        ['B', () => holdPad(LibGamepadButton.B)],
        ['Escape', pressEscape],
    ] as const) {
        it(`one ${name} is one page under the real dialog layer, and the first page's closes the counter`, async () => {
            TestBed.configureTestingModule({
                imports: [TranslateModule.forRoot()],
                providers: [{ provide: TranslationService, useValue: { instant: text } }],
            });
            vi.useFakeTimers();
            onTestFinished(() => void vi.useRealTimers());
            const closed = vi.fn();
            TestBed.inject(DialogService).open(PitTutorDialogComponent, { data: SHEET }).closed.subscribe(closed);
            await rendered();
            const option = (start: string) =>
                [...document.querySelectorAll<HTMLElement>('app-pit-tutor-dialog [role="option"]')].find(r =>
                    (r.getAttribute('aria-label') ?? r.textContent ?? '').trim().startsWith(start));
            option('Cinder')!.click();
            await rendered();
            option('Ember')!.click();
            await rendered();
            expect(option(TEACH)).toBeDefined();
            await press();
            expect(option('Ember')).toBeDefined();
            await press();
            expect(option('Cinder')).toBeDefined();
            expect(closed).not.toHaveBeenCalled();
            await press();
            expect(closed).toHaveBeenCalledOnce();
        });
    }

    it('goes back a page at a time from the last question, ordering nothing', async () => {
        await open();
        await pick('Cinder');
        await pick('Ember');
        await pick(TEACH);
        const forget = hint();
        await back();
        expect(hint()).not.toBe(forget);
        await back();
        expect(hint()).toBe(text('story.pit-tutor.hint.move', { name: 'Cinder' }));
        await back();
        expect(hint()).toBe(text('story.pit-tutor.hint.member'));
        // The first page has no Back: the frame's X leaves
        expect(el().querySelector('.foot .action')).toBeNull();
        expect(close).not.toHaveBeenCalled();
        el().querySelector<HTMLButtonElement>('app-pmd-dialog-frame button[aria-label]')!.click();
        expect(close.mock.calls.every(([answer]) => !answer)).toBe(true);
        expect(close).toHaveBeenCalledOnce();
    });

    it('"Choose another move" returns to the stock', async () => {
        await open();
        await pick('Cinder');
        await pick('Ember');
        await pick(text('story.pit-tutor.confirm.other'));
        expect(hint()).toBe(text('story.pit-tutor.hint.move', { name: 'Cinder' }));
    });

    it('says the terms and the purse before anything is picked', async () => {
        await open();
        const terms = el().querySelector('[data-pit-tutor-terms]')!.textContent!;
        expect(terms).toContain(text('story.pit-tutor.run-only'));
        expect(terms).toContain(text('story.pit-tutor.power', { power: 50 }));
        expect(terms).toContain(text('story.pit-tutor.left', { left: 1 }));
        expect(el().querySelector('[data-pit-tutor-purse]')!.textContent).toContain('740');
    });

    it.each([
        ['a known move', {}, 'Growl', 'story.pit-tutor.move.known'],
        ['one over the power limit', {}, 'Slash', 'story.pit-tutor.move.too-strong'],
        ['one the purse cannot pay', { money: 499 }, 'Ember', 'story.pit-tutor.move.poor'],
    ] as const)('greys %s with its reason', async (_, patch, move, reason) => {
        await open(patch);
        await pick('Cinder');
        expect(row(move).getAttribute('aria-disabled')).toBe('true');
        expect(row(move).getAttribute('aria-label')).toContain(text(reason));
        await pick(move);
        expect(hint()).toBe(text('story.pit-tutor.hint.move', { name: 'Cinder' }));
    });

    it('with the run\'s moves bought, sells nothing and says why', async () => {
        await open({ movesLeft: 0 });
        expect(el().querySelector('[data-pit-tutor-terms]')!.textContent).toContain(text('story.pit-tutor.none-left'));
        await pick('Cinder');
        expect(rows().every(r => r.getAttribute('aria-disabled') === 'true')).toBe(true);
        expect(el().textContent).not.toContain('500 Poké');
    });

    it('keeps the focus on the cursor row when a page turns, from any row and back', async () => {
        await open();
        document.body.append(el());
        const focused = () => rows().indexOf(document.activeElement as HTMLElement);
        await pick('Cinder');
        // A row down; the next page is another list
        row('Ember').focus();
        await pick('Ember');
        expect(focused()).toBe(0);
        await back();
        expect(focused()).toBe(1);
        el().remove();
    });

    it('gives the price and every reason a line of its own, never the name\'s room', async () => {
        await open();
        await pick('Cinder');
        expect(rows().map(r => [r.querySelector('app-move-row')!.textContent!.includes('Poké'), r.querySelector('.note')?.textContent])).toEqual([
            [false, text('story.pit-tutor.move.known')],
            [false, text('common_units.poke', { amount: 500 })],
            [false, text('story.pit-tutor.move.too-strong')],
        ]);
    });

    it('Left and Right hand the focus to the dialog\'s walk, so a pad reaches Back', async () => {
        await open();
        await pick('Cinder');
        for (const [key, step] of [['ArrowRight', 1], ['ArrowLeft', -1]] as const) {
            row('Growl').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            expect(walkFocus).toHaveBeenLastCalledWith(step);
        }
        expect(el().querySelector('[data-pmd-arrow-owner] lib-game-menu')).not.toBeNull();
    });
});
