import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import type { TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { WikiDiscussionComponent } from './wiki-discussion.component';
import { WikiCommentsService } from '../wiki-comments/wiki-comments.service';
import { PortraitLoaderService } from '../../dungeon/lib/dungeon-player/portrait-loader.service';
import { enText } from '../../../../testing/en-pack';
import { settle } from '../../../../testing/fakes/settle';
import { enTranslation } from '../../../../testing/fakes/translation';

/**
 * The foot of the wiki: Comments | Patch notes, as Angular Aria tabs.
 *
 * What is asserted is what a keyboard and a screen reader get — the roles and
 * states on the elements, arrow-key movement with selection following focus —
 * and that the tab and the URL hash agree in both directions. The panels'
 * own behaviour has its own specs; here they are stubbed down to "answered".
 */

const emptyPage = { items: [], nextCursor: null, hasMore: false };

const NOTE = {
    tag: '2026.09.04+37431dc',
    title: 'Calmer dialog openings',
    body: '',
    publishedAt: '2026-09-04T12:00:00.000Z',
    isPrerelease: false,
};

/** Is this request a patch notes read (the panel's first page or the filter's release walk)? */
function isNotesRead(request: HttpRequest<unknown>): boolean {
    return new URL(request.url, 'http://x').pathname.endsWith('/pmd/patch-notes');
}

/**
 * `answerNotes` says whether a notes read is answered the moment it is made
 * (a page with {@link NOTE}), or held until the test calls `landNotes`.
 */
async function render({ answerNotes = true } = {}) {
    const listComments = vi.fn(async () => emptyPage);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [WikiDiscussionComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            {
                provide: WikiCommentsService,
                useValue: { signedIn: false, listComments },
            },
            { provide: PortraitLoaderService, useValue: {} },
        ],
    });
    const http = TestBed.inject(HttpTestingController);
    let notesReads = 0;
    const held: TestRequest[] = [];
    /** api-time answers every notes read sent so far (or holds it), and any other read with an empty page. */
    const serve = () => {
        for (const request of http.match(isNotesRead)) {
            notesReads++;
            if (answerNotes) request.flush({ ...emptyPage, items: [NOTE] });
            else held.push(request);
        }
        for (const request of http.match(() => true)) request.flush(emptyPage);
    };
    const fixture = TestBed.createComponent(WikiDiscussionComponent);
    fixture.detectChanges();
    for (let pass = 0; pass < 2; pass++) {
        serve();
        await settle(fixture);
    }
    const host = fixture.nativeElement as HTMLElement;
    return {
        fixture,
        host,
        listComments,
        notesReads: () => {
            serve();
            return notesReads;
        },
        /** The held notes reads land, each with a page with {@link NOTE}. */
        landNotes: () => {
            for (const request of held.splice(0)) request.flush({ ...emptyPage, items: [NOTE] });
        },
        tab: (id: string) => host.querySelector<HTMLElement>(`[role="tab"]#${id}`)!,
        panel: (id: string) =>
            host.querySelector<HTMLElement>(`[role="tabpanel"]#wiki-panel-${id}`)!,
    };
}

function press(target: HTMLElement, key: string): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

describe('WikiDiscussionComponent', () => {
    let startUrl: string;
    beforeEach(() => {
        startUrl = `${location.pathname}${location.search}${location.hash}`;
        history.replaceState(null, '', '/wiki');
    });
    afterEach(() => {
        history.replaceState(null, '', startUrl);
        TestBed.inject(HttpTestingController).verify();
        TestBed.resetTestingModule();
    });

    it('is a named tab list whose tabs control their panels', async () => {
        const { host, tab, panel } = await render();

        const list = host.querySelector('[role="tablist"]')!;
        const heading = host.querySelector(`#${list.getAttribute('aria-labelledby')}`)!;
        expect(heading.tagName).toBe('H2');
        expect(heading.textContent!.trim()).toBe(enText('story.wiki.discussion.title'));

        const tabs = [...list.querySelectorAll('[role="tab"]')];
        expect(tabs.map(t => t.textContent!.trim())).toEqual([
            enText('story.wiki.comments.title'),
            enText('story.wiki.patchNotes.title'),
        ]);
        expect(tab('comments').getAttribute('aria-selected')).toBe('true');
        expect(tab('patch-notes').getAttribute('aria-selected')).toBe('false');
        expect(tab('comments').getAttribute('aria-controls')).toBe('wiki-panel-comments');
        expect(panel('comments').getAttribute('aria-labelledby')).toBe('comments');
        // Roving tabindex: one Tab stop for the whole list.
        expect(tab('comments').getAttribute('tabindex')).toBe('0');
        expect(tab('patch-notes').getAttribute('tabindex')).toBe('-1');
        // The hidden panel is out of the reading and focus order.
        expect(panel('patch-notes').hasAttribute('inert')).toBe(true);
        expect(panel('comments').querySelector('app-wiki-comments')).not.toBeNull();
    });

    it('moves between tabs with the arrow keys, Home and End, selection following focus', async () => {
        const { fixture, tab, panel } = await render();
        tab('comments').focus();

        press(tab('comments'), 'ArrowRight');
        await settle(fixture);
        expect(document.activeElement).toBe(tab('patch-notes'));
        expect(tab('patch-notes').getAttribute('aria-selected')).toBe('true');
        expect(tab('comments').getAttribute('aria-selected')).toBe('false');
        expect(panel('patch-notes').hasAttribute('inert')).toBe(false);
        expect(panel('comments').hasAttribute('inert')).toBe(true);
        // The panel is built once its tab is opened.
        expect(panel('patch-notes').querySelector('app-wiki-patch-notes')).not.toBeNull();

        press(tab('patch-notes'), 'Home');
        await settle(fixture);
        expect(document.activeElement).toBe(tab('comments'));
        expect(tab('comments').getAttribute('aria-selected')).toBe('true');

        press(tab('comments'), 'End');
        await settle(fixture);
        expect(document.activeElement).toBe(tab('patch-notes'));

        press(tab('patch-notes'), 'ArrowLeft');
        await settle(fixture);
        expect(document.activeElement).toBe(tab('comments'));
        expect(tab('comments').getAttribute('aria-selected')).toBe('true');
    });

    it('opens the Patch notes tab from a /wiki#patch-notes deep link', async () => {
        history.replaceState(null, '', '/wiki#patch-notes');
        const { tab, panel } = await render();
        expect(tab('patch-notes').getAttribute('aria-selected')).toBe('true');
        expect(panel('patch-notes').hasAttribute('inert')).toBe(false);
        expect(location.hash).toBe('#patch-notes');
    });

    it('leaves a hash that names a wiki section alone, with Comments selected', async () => {
        history.replaceState(null, '', '/wiki#flowers');
        const { tab } = await render();
        expect(tab('comments').getAttribute('aria-selected')).toBe('true');
        expect(location.hash).toBe('#flowers');
    });

    it('writes the selection into the hash, replacing rather than pushing history', async () => {
        const { fixture, tab } = await render();
        expect(location.hash).toBe('');
        const before = history.length;

        tab('comments').focus();
        press(tab('comments'), 'ArrowRight');
        await settle(fixture);
        expect(location.hash).toBe('#patch-notes');

        press(tab('patch-notes'), 'ArrowLeft');
        await settle(fixture);
        expect(location.hash).toBe('#comments');
        expect(history.length).toBe(before);
    });

    /**
     * The regression the real-browser walk found (2026-09-23): Angular Aria
     * moves its roving "active" tab to the selection only until the list is
     * first focused, and both a deep link (the wiki focuses the fragment's
     * target) and a followed fragment link focus the tab FIRST. The list then
     * held the old tab as active — Tab stop on the wrong tab, and ArrowLeft
     * from Patch notes a no-op because the list thought it was already first.
     */
    it('keeps the roving tab on a selection that arrived by hash, after the list was focused', async () => {
        const { fixture, tab } = await render();
        tab('comments').focus();
        await settle(fixture);

        history.replaceState(null, '', '/wiki#patch-notes');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        await settle(fixture);
        tab('patch-notes').focus();
        await settle(fixture);

        expect(tab('patch-notes').getAttribute('tabindex')).toBe('0');
        expect(tab('comments').getAttribute('tabindex')).toBe('-1');
        press(tab('patch-notes'), 'ArrowLeft');
        await settle(fixture);
        expect(document.activeElement).toBe(tab('comments'));
        expect(tab('comments').getAttribute('aria-selected')).toBe('true');
    });

    it('follows a fragment link to a tab without a reload', async () => {
        const { fixture, tab } = await render();
        history.replaceState(null, '', '/wiki#patch-notes');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        await settle(fixture);
        expect(tab('patch-notes').getAttribute('aria-selected')).toBe('true');
    });

    describe('switching without a flicker (#4263)', () => {
        const loading = enText('story.wiki.patchNotes.loading');
        const commentsLoading = enText('story.wiki.comments.loading');

        it('keeps both panels once built: back and forth makes no second read and shows no loading line', async () => {
            const { fixture, tab, panel, notesReads, listComments } = await render();
            // Warmed on mount (with the filter's release walk beside it),
            // before the Patch notes tab was ever opened.
            const atMount = notesReads();
            expect(atMount).toBeGreaterThan(0);
            tab('comments').focus();

            press(tab('comments'), 'ArrowRight');
            // ONE render: the first view of the panel is already drawn from the warmed read.
            fixture.detectChanges();
            const notes = panel('patch-notes').querySelector('app-wiki-patch-notes')!;
            expect(notes.querySelectorAll('article')).toHaveLength(1);
            expect(panel('patch-notes').textContent).not.toContain(loading);
            const comments = panel('comments').querySelector('app-wiki-comments')!;

            for (let lap = 0; lap < 2; lap++) {
                press(tab('patch-notes'), 'ArrowLeft');
                fixture.detectChanges();
                expect(panel('comments').querySelector('app-wiki-comments')).toBe(comments);
                expect(panel('comments').textContent).not.toContain(commentsLoading);

                press(tab('comments'), 'ArrowRight');
                fixture.detectChanges();
                expect(panel('patch-notes').querySelector('app-wiki-patch-notes')).toBe(notes);
                expect(panel('patch-notes').textContent).not.toContain(loading);
                expect(notes.querySelectorAll('article')).toHaveLength(1);
            }
            await settle(fixture);

            expect(notesReads()).toBe(atMount);
            expect(listComments).toHaveBeenCalledTimes(1);
        });

        it('holds the outgoing panel’s height until the incoming panel has something to show', async () => {
            const { fixture, host, tab, panel, notesReads, landNotes } = await render({ answerNotes: false });
            const panels = host.querySelector<HTMLElement>('.panels')!;
            vi.spyOn(panels, 'getBoundingClientRect').mockReturnValue({ height: 480 } as DOMRect);
            expect(panels.style.minHeight).toBe('');

            tab('comments').focus();
            press(tab('comments'), 'ArrowRight');
            await settle(fixture);
            // The read is still out: the notes say "Loading…", inside the held height.
            expect(panel('patch-notes').textContent).toContain(loading);
            expect(panels.style.minHeight).toBe('480px');

            expect(notesReads()).toBeGreaterThan(0);
            landNotes();
            await settle(fixture);
            expect(panel('patch-notes').querySelectorAll('article')).toHaveLength(1);
            expect(panels.style.minHeight).toBe('');

            // Back to a panel that is already drawn: nothing is held at all.
            press(tab('patch-notes'), 'ArrowLeft');
            fixture.detectChanges();
            expect(panels.style.minHeight).toBe('');
        });
    });
});
