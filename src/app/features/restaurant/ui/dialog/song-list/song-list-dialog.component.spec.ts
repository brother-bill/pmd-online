import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { vi } from 'vitest';
import { enText } from '../../../../../../testing/en-pack';
import { RESTAURANT_RADIO_TRACKS } from '../../../../../shared/config/music-registry';
import { shelfRows } from '../../../scenes/radio/cafe-song';
import type { SongChoice } from '../../../scenes/radio/cafe-song';
import { SongListDialogComponent } from './song-list-dialog.component';
import type { SongListView } from './song-list-dialog.component';

/**
 * The song list (owner 2026-11-26), against the REAL en.json: the head
 * chef's press asks for the song and says what plays; a cook's press is
 * refused out loud; the row playing now is the chosen one and the cursor
 * starts there; Close and Back leave. Real keys and a pad through the menu
 * are `e2e/tests/restaurant.spec.ts`'s.
 */

const trans = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

function render(view: SongListView, choose: (choice: SongChoice) => boolean = () => true) {
    const close = vi.fn();
    const live = signal(view);
    const asked: SongChoice[] = [];
    TestBed.configureTestingModule({
        imports: [SongListDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { view: live.asReadonly(), choose: (c: SongChoice) => (asked.push(c), choose(c)) } },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: trans },
        ],
    });
    const fixture = TestBed.createComponent(SongListDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const rows = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.lib-game-menu-item'));
    const notice = () => root.querySelector('.notice')!.textContent!.trim();
    return { fixture, root, rows, notice, close, asked, live };
}

afterEach(() => TestBed.resetTestingModule());

const ROWS = shelfRows();

describe('SongListDialogComponent', () => {
    it('lists every song by title, marks the one playing, and names the head chef', () => {
        const { root, rows } = render({ rows: ROWS, chosen: 3, headChef: { self: true, name: '' } });
        expect(rows()).toHaveLength(ROWS.length);
        expect(rows()[0].textContent).toContain("Spinda's Café (the café's own song)");
        expect(rows()[3].getAttribute('aria-selected')).toBe('true');
        // The list owns the arrows inside the dialog (`DialogService.arrowOwner`).
        expect(rows()[3].closest('[data-pmd-arrow-owner]')).not.toBeNull();
        expect(root.querySelector('.chef')!.textContent).toContain("You're the head chef");
        expect(root.querySelector('app-head-chef-mark svg')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('the head chef\'s press asks for that song and says it plays for everyone', () => {
        const { rows, asked, notice, fixture } = render({ rows: ROWS, chosen: 0, headChef: { self: true, name: '' } });
        const at = ROWS.findIndex(row => row.track === RESTAURANT_RADIO_TRACKS[0]);
        rows()[at].click();
        fixture.detectChanges();
        expect(asked).toEqual([{ kind: 'pick', track: RESTAURANT_RADIO_TRACKS[0] }]);
        expect(notice()).toBe('Playing for everyone: Welcome to the World of Pokémon!');
    });

    it('a cook can read and walk the list, and a press says only the head chef can change it', () => {
        const { root, rows, asked, notice, fixture } = render({
            rows: ROWS,
            chosen: 0,
            headChef: { self: false, name: 'Team Pecha' },
        });
        expect(root.querySelector('.chef')!.textContent).toContain('Head chef: Team Pecha');
        // An ordinary row, walked and pressed like the head chef's, so the reason can be said.
        expect(rows()[2].disabled).toBe(false);
        expect(rows()[2].getAttribute('aria-disabled')).not.toBe('true');
        rows()[2].click();
        fixture.detectChanges();
        expect(asked).toEqual([]);
        expect(notice()).toBe('Only the head chef can change the song.');
        // The mark stays on the song playing.
        expect(rows()[0].getAttribute('aria-selected')).toBe('true');
        expect(rows()[2].getAttribute('aria-selected')).not.toBe('true');
    });

    it('a press the room refuses (the head chef changed while it was open) says so too', () => {
        const { rows, notice, fixture } = render({ rows: ROWS, chosen: 0, headChef: { self: true, name: '' } }, () => false);
        rows()[1].click();
        fixture.detectChanges();
        expect(notice()).toBe('Only the head chef can change the song.');
        expect(rows()[0].getAttribute('aria-selected')).toBe('true');
    });

    it('follows the room live: a new pick moves the mark', () => {
        const { rows, live, fixture } = render({ rows: ROWS, chosen: 0, headChef: { self: false, name: 'A' } });
        live.set({ rows: ROWS, chosen: 5, headChef: { self: false, name: 'A' } });
        fixture.detectChanges();
        expect(rows()[5].getAttribute('aria-selected')).toBe('true');
        expect(rows()[0].getAttribute('aria-selected')).not.toBe('true');
    });

    it('only the rows scroll: the head chef line and the notice sit outside the list\'s scroller, pinned', () => {
        // jsdom has no layout, so this holds the structure the browser lays
        // out (cafe-song-party.spec.ts asserts both lines on screen): the
        // frame hands scrolling to one child, the rows are in it, and the two
        // lines around it are the body's own fixed rows.
        const { root, rows } = render({ rows: ROWS, chosen: ROWS.length - 1, headChef: { self: false, name: 'A' } });
        const frame = root.querySelector('app-pmd-dialog-frame')!;
        expect(frame.classList.contains('scroll-child')).toBe(true);
        const regions = root.querySelectorAll('[data-pmd-scroll-region]');
        expect(regions).toHaveLength(1);
        const region = regions[0];
        expect(region.classList.contains('songs')).toBe(true);
        expect(region.parentElement!.tagName.toLowerCase()).toBe('app-pmd-scroll-shell');
        expect(rows().every(row => region.contains(row))).toBe(true);
        const chef = root.querySelector('.chef')!;
        const notice = root.querySelector('.notice')!;
        expect(region.contains(chef)).toBe(false);
        expect(region.contains(notice)).toBe(false);
        // In reading order around the list: the chef line in the body above
        // it, the notice in the frame's pinned footer, beside Close.
        const shell = region.parentElement!;
        expect(chef.compareDocumentPosition(shell) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(shell.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(chef.closest('.frame-body')).not.toBeNull();
        expect(notice.closest('.frame-foot')).not.toBeNull();
        expect(notice.parentElement!.querySelector('button.close')).not.toBeNull();
    });

    it('Close leaves', () => {
        const { root, close } = render({ rows: ROWS, chosen: 0, headChef: { self: true, name: '' } });
        root.querySelector<HTMLButtonElement>('button.close')!.click();
        expect(close).toHaveBeenCalled();
    });
});
