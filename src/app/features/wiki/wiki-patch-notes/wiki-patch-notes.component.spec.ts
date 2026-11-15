import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { PatchNote, PatchNotePage } from '@singularity/pmd-contracts';
import { WikiPatchNotesComponent } from './wiki-patch-notes.component';
import { PatchNotesService } from './patch-notes.service';
import { enText } from '../../../../testing/en-pack';
import { settle } from '../../../../testing/fakes/settle';
import { enTranslation } from '../../../../testing/fakes/translation';

/**
 * The Patch notes tab's panel, rendered against the REAL en.json (like the
 * comments beside it) so a dropped `story.wiki.patchNotes.*` key fails here.
 *
 * The sanitising assertions run on the rendered DOM, after BOTH gates — the
 * renderer's allowlist and Angular's sanitiser — because that is the page a
 * player gets.
 */

function note(overrides: Partial<PatchNote> = {}): PatchNote {
    return {
        tag: '2026.09.04+37431dc',
        title: 'September 4, 2026 — Calmer dialog openings',
        body: '## Fixed\n- The dialog opening animation now follows every reduced-motion setting.',
        publishedAt: '2026-09-04T12:00:00.000Z',
        isPrerelease: false,
        ...overrides,
    };
}

function page(items: PatchNote[], nextCursor: string | null = null): PatchNotePage {
    return { items, nextCursor, hasMore: nextCursor !== null };
}

async function render(listNotes: PatchNotesService['listNotes']) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [WikiPatchNotesComponent],
        providers: [
            { provide: PatchNotesService, useValue: { listNotes, firstPageInHand: () => null } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(WikiPatchNotesComponent);
    fixture.detectChanges();
    await settle(fixture);
    return { fixture, host: fixture.nativeElement as HTMLElement };
}

function button(host: HTMLElement, key: string): HTMLButtonElement {
    const label = enText(key);
    const found = [...host.querySelectorAll('button')].find(b => b.textContent!.trim() === label);
    if (!found) throw new Error(`no button reading "${label}"`);
    return found;
}

describe('WikiPatchNotesComponent', () => {
    it('lists notes newest first: title, tag, a localised date, and the rendered body', async () => {
        const { host } = await render(
            vi.fn(async () =>
                page([
                    note(),
                    note({
                        tag: '2026.08.05+c0b18fc',
                        title: 'August 2026',
                        publishedAt: '2026-08-05T12:00:00Z',
                    }),
                ]),
            ),
        );
        const articles = [...host.querySelectorAll('ol.note-list > li > article')];
        expect(articles).toHaveLength(2);
        expect(articles[0].querySelector('h3')!.textContent).toContain('Calmer dialog openings');
        // Each article is named by its own title.
        const titleId = articles[0].getAttribute('aria-labelledby')!;
        expect(host.querySelector(`#${titleId}`)).toBe(articles[0].querySelector('h3'));
        expect(articles[0].querySelector('.tag')!.textContent).toBe('2026.09.04+37431dc');
        const time = articles[0].querySelector('time')!;
        expect(time.getAttribute('datetime')).toBe('2026-09-04T12:00:00.000Z');
        expect(time.textContent).toBe('September 4, 2026');
        // The note's `## Fixed` sits under the h3 title, not beside it.
        expect(articles[0].querySelector('.note-body h4')!.textContent).toBe('Fixed');
        expect(articles[0].querySelector('.note-body li')!.textContent).toContain('reduced-motion');
    });

    it('strips a <script> and an onerror from a hostile body before it reaches the page', async () => {
        const { host } = await render(
            vi.fn(async () =>
                page([
                    note({
                        body: 'Safe text.\n\n<script>window.__pwned = true</script>\n\n<img src=x onerror="window.__pwned = true">\n\n[x](javascript:window.__pwned=true)',
                    }),
                ]),
            ),
        );
        const body = host.querySelector('.note-body')!;
        expect(body.textContent).toContain('Safe text.');
        expect(body.querySelector('script, img')).toBeNull();
        expect(body.querySelector('[onerror]')).toBeNull();
        expect(body.querySelector('a')).toBeNull();
        expect(body.innerHTML).not.toContain('__pwned');
        expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
    });

    it('pages with the keyset cursor and appends', async () => {
        const first = page([note()], 'cursor-2');
        const second = page([note({ tag: '2026.08.05+c0b18fc', title: 'Older' })]);
        const listNotes = vi.fn(async (cursor?: string | null) => (cursor ? second : first));
        const { fixture, host } = await render(listNotes);

        button(host, 'story.wiki.patchNotes.loadMore').click();
        await settle(fixture);

        expect(listNotes).toHaveBeenLastCalledWith('cursor-2');
        expect(host.querySelectorAll('article')).toHaveLength(2);
        expect(() => button(host, 'story.wiki.patchNotes.loadMore')).toThrow();
    });

    it('says so when there are no notes yet', async () => {
        const { host } = await render(vi.fn(async () => page([])));
        expect(host.textContent).toContain(enText('story.wiki.patchNotes.empty'));
    });

    it('shows localised no-details copy for a published release with an empty body', async () => {
        const { host } = await render(vi.fn(async () => page([note({ body: '   ' })])));
        const article = host.querySelector('article')!;

        expect(article.querySelector('.no-details')?.textContent).toContain(
            enText('story.wiki.patchNotes.noDetails'),
        );
        expect(article.querySelector('.note-body')).toBeNull();
    });

    it('offers a retry when the notes could not be read', async () => {
        const listNotes = vi.fn(async (): Promise<PatchNotePage | null> => null);
        const { fixture, host } = await render(listNotes);
        expect(host.textContent).toContain(enText('story.wiki.patchNotes.unreachable'));

        listNotes.mockResolvedValueOnce(page([note()]));
        button(host, 'story.wiki.patchNotes.retry').click();
        await settle(fixture);

        expect(listNotes).toHaveBeenCalledTimes(2);
        expect(host.querySelectorAll('article')).toHaveLength(1);
    });

    it('announces loading in the status line while the first page is on its way', async () => {
        let resolve!: (value: PatchNotePage) => void;
        const { fixture, host } = await render(
            vi.fn(() => new Promise<PatchNotePage>(done => (resolve = done))),
        );
        expect(host.querySelector('[role="status"]')!.textContent).toContain(
            enText('story.wiki.patchNotes.loading'),
        );
        resolve(page([note()]));
        await settle(fixture);
        expect(host.querySelector('[role="status"]')!.textContent!.trim()).toBe('');
    });

    it('draws a first page already in hand in its first render, with no read and no loading line', async () => {
        TestBed.resetTestingModule();
        const listNotes = vi.fn(async () => page([]));
        TestBed.configureTestingModule({
            imports: [WikiPatchNotesComponent],
            providers: [
                {
                    provide: PatchNotesService,
                    useValue: { listNotes, firstPageInHand: () => page([note()], 'cursor-2') },
                },
                { provide: TranslationService, useValue: enTranslation() },
            ],
        });
        const fixture = TestBed.createComponent(WikiPatchNotesComponent);
        // One render, no settling: the notes are already there.
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('article')).toHaveLength(1);
        expect(host.querySelector('[role="status"]')!.textContent!.trim()).toBe('');
        expect(host.textContent).not.toContain(enText('story.wiki.patchNotes.loading'));
        expect(listNotes).not.toHaveBeenCalled();
        // ...and pages on from the kept page's cursor.
        button(host, 'story.wiki.patchNotes.loadMore').click();
        expect(listNotes).toHaveBeenLastCalledWith('cursor-2');
    });
});
