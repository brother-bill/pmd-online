import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { WikiDiscussionComponent } from './wiki-discussion.component';
import { WikiCommentsService } from '../wiki-comments/wiki-comments.service';
import { PatchNotesService } from '../wiki-patch-notes/patch-notes.service';
import { PortraitLoaderService } from '../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';

/**
 * The foot of the wiki: Comments | Patch notes, as Angular Aria tabs.
 *
 * What is asserted is what a keyboard and a screen reader get — the roles and
 * states on the elements, arrow-key movement with selection following focus —
 * and that the tab and the URL hash agree in both directions. The panels'
 * own behaviour has its own specs; here they are stubbed down to "answered".
 */

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

const transStub = {
    getCurrentLang: () => 'en',
    instant: (key: string) => lookup(key),
};

const emptyPage = { items: [], nextCursor: null, hasMore: false };

async function flush(fixture: { detectChanges(): void }): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    }
}

async function render() {
    const listNotes = vi.fn(async () => emptyPage);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [WikiDiscussionComponent],
        providers: [
            { provide: TranslationService, useValue: transStub },
            {
                provide: WikiCommentsService,
                useValue: { signedIn: false, listComments: vi.fn(async () => emptyPage) },
            },
            {
                provide: PatchNotesService,
                useValue: { listNotes, listReleases: vi.fn(async () => []) },
            },
            { provide: PortraitLoaderService, useValue: {} },
        ],
    });
    const fixture = TestBed.createComponent(WikiDiscussionComponent);
    fixture.detectChanges();
    await flush(fixture);
    const host = fixture.nativeElement as HTMLElement;
    return {
        fixture,
        host,
        listNotes,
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
        TestBed.resetTestingModule();
    });

    it('is a named tab list whose tabs control their panels', async () => {
        const { host, tab, panel } = await render();

        const list = host.querySelector('[role="tablist"]')!;
        const heading = host.querySelector(`#${list.getAttribute('aria-labelledby')}`)!;
        expect(heading.tagName).toBe('H2');
        expect(heading.textContent!.trim()).toBe(lookup('story.wiki.discussion.title'));

        const tabs = [...list.querySelectorAll('[role="tab"]')];
        expect(tabs.map(t => t.textContent!.trim())).toEqual([
            lookup('story.wiki.comments.title'),
            lookup('story.wiki.patchNotes.title'),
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
        const { fixture, tab, panel, listNotes } = await render();
        tab('comments').focus();

        press(tab('comments'), 'ArrowRight');
        await flush(fixture);
        expect(document.activeElement).toBe(tab('patch-notes'));
        expect(tab('patch-notes').getAttribute('aria-selected')).toBe('true');
        expect(tab('comments').getAttribute('aria-selected')).toBe('false');
        expect(panel('patch-notes').hasAttribute('inert')).toBe(false);
        expect(panel('comments').hasAttribute('inert')).toBe(true);
        // The notes were fetched only once their tab was opened.
        expect(panel('patch-notes').querySelector('app-wiki-patch-notes')).not.toBeNull();
        expect(listNotes).toHaveBeenCalledTimes(1);

        press(tab('patch-notes'), 'Home');
        await flush(fixture);
        expect(document.activeElement).toBe(tab('comments'));
        expect(tab('comments').getAttribute('aria-selected')).toBe('true');

        press(tab('comments'), 'End');
        await flush(fixture);
        expect(document.activeElement).toBe(tab('patch-notes'));

        press(tab('patch-notes'), 'ArrowLeft');
        await flush(fixture);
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
        await flush(fixture);
        expect(location.hash).toBe('#patch-notes');

        press(tab('patch-notes'), 'ArrowLeft');
        await flush(fixture);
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
        await flush(fixture);

        history.replaceState(null, '', '/wiki#patch-notes');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        await flush(fixture);
        tab('patch-notes').focus();
        await flush(fixture);

        expect(tab('patch-notes').getAttribute('tabindex')).toBe('0');
        expect(tab('comments').getAttribute('tabindex')).toBe('-1');
        press(tab('patch-notes'), 'ArrowLeft');
        await flush(fixture);
        expect(document.activeElement).toBe(tab('comments'));
        expect(tab('comments').getAttribute('aria-selected')).toBe('true');
    });

    it('follows a fragment link to a tab without a reload', async () => {
        const { fixture, tab } = await render();
        history.replaceState(null, '', '/wiki#patch-notes');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        await flush(fixture);
        expect(tab('patch-notes').getAttribute('aria-selected')).toBe('true');
    });
});
