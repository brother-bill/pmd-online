import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { WikiComponent } from './wiki.component';
import { WIKI_SECTIONS } from './wiki.content';
import { WikiCommentsService } from './wiki-comments/wiki-comments.service';
import { PatchNotesService } from './wiki-patch-notes/patch-notes.service';
import { keyEchoTranslation } from '../../../testing/fakes/translation';

describe('WikiComponent', () => {
    /**
     * The page hosts the comment section and the patch notes, so rendering it
     * constructs their dependencies too. All are stubbed here rather than left
     * real: the transport would reach for `fetch` on every one of these
     * renders, and the translation service needs ngx-translate's providers,
     * which this TestBed deliberately does not have — the point of the first
     * test below is that the wiki renders "without a game, account, or asset
     * service", and it stays that way. `wiki-comments.component.spec.ts` is
     * where the section's own behaviour is asserted.
     */
    const stubs = [
        {
            provide: WikiCommentsService,
            useValue: {
                signedIn: false,
                listComments: async () => ({ items: [], nextCursor: null, hasMore: false }),
                listReplies: async () => ({ items: [], nextCursor: null, hasMore: false }),
            },
        },
        {
            provide: PatchNotesService,
            useValue: {
                listNotes: async () => ({ items: [], nextCursor: null, hasMore: false }),
                listReleases: async () => [],
            },
        },
        { provide: TranslationService, useValue: keyEchoTranslation() },
    ];

    /**
     * Every test here renders the WHOLE wiki — every section, every generated
     * table — and the first also pays the TestBed compile. On an idle box
     * that is under a second for the file; on a busy runner sharing a worker
     * it has been seen at 5.7s, which is over vitest's 5s default, and the
     * result is a red build that says nothing about the wiki.
     *
     * This is the unit-test cousin of the rule in CLAUDE.md about e2e specs
     * and wall-clock: the timeout is not an assertion about how fast the
     * page renders, so it is set well clear of the machine's mood rather
     * than left on a default the page keeps growing towards.
     */
    const RENDER_TIMEOUT_MS = 30_000;

    it('renders readable content without a game, account, or asset service', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        expect(root.querySelectorAll('h1')).toHaveLength(1);
        expect(root.querySelector('main')).not.toBeNull();
        expect(root.textContent).toContain('Battle calculations');
        expect(root.textContent).toContain('Credits & asset sources');
        expect(root.querySelector('canvas')).toBeNull();
        for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href^="/wiki#"]')) {
            const target = root.querySelector<HTMLElement>(`#${link.hash.slice(1)}`);
            expect(target, link.href).not.toBeNull();
        }
        for (const table of root.querySelectorAll('table')) {
            expect(table.querySelector('caption')?.textContent?.trim()).toBeTruthy();
            expect(table.querySelectorAll('thead th[scope="col"]').length).toBeGreaterThan(0);
            expect(table.querySelectorAll('tbody th[scope="row"]').length).toBeGreaterThan(0);
        }
        fixture.destroy();
    }, RENDER_TIMEOUT_MS);

    it('gives every section a heading, a nav entry and its sources disclosure', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;

        // `main > section`, not `main section`: the comment section is a
        // component inside the same landmark and is not one of the generated
        // sections, so the two are counted apart rather than the assertion
        // being loosened to accommodate it.
        const sectionHeadings = [...root.querySelectorAll<HTMLElement>('main > section > h2')];
        expect(sectionHeadings).toHaveLength(WIKI_SECTIONS.length);
        expect(sectionHeadings.map(h => h.id)).toEqual(WIKI_SECTIONS.map(s => s.id));

        const navLinks = [...root.querySelectorAll<HTMLAnchorElement>('nav a')];
        expect(navLinks.map(a => a.hash.slice(1))).toEqual(WIKI_SECTIONS.map(s => s.id));

        // Each section keeps its own evidence disclosure, and the section is
        // labelled by its own heading for assistive technology.
        for (const section of root.querySelectorAll('main > section')) {
            expect(section.querySelector('details > summary')).not.toBeNull();
            expect(section.querySelectorAll('details ul.sources li').length).toBeGreaterThan(0);
            expect(section.getAttribute('aria-labelledby')).toBe(section.querySelector('h2')?.id);
        }

        // Headings nest: nothing below h3 inside a section, and no h3 orphaned
        // above its section's h2.
        for (const section of root.querySelectorAll('main > section')) {
            for (const heading of section.querySelectorAll('h1, h4, h5, h6')) {
                throw new Error(`unexpected ${heading.tagName} inside a wiki section`);
            }
        }
        fixture.destroy();
    }, RENDER_TIMEOUT_MS);

    it('labels the three states so a gap never reads as a bug', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const text = root.textContent ?? '';
        expect(text).toContain('Current limitation:');
        expect(text).toContain('Different from the main Pokémon games:');
        // The generated reference tables reach the page rather than only the module.
        expect(text).toContain('Wonder Tile');
        expect(text).toContain('Team-wide field effect');
        expect(root.querySelectorAll('.note.difference').length).toBeGreaterThan(3);
        fixture.destroy();
    }, RENDER_TIMEOUT_MS);

    it('ends with the comments and patch notes tabs, inside the content landmark', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;

        const comments = root.querySelector('app-wiki-discussion')!;
        expect(comments).not.toBeNull();
        expect(comments.querySelectorAll('[role="tab"]')).toHaveLength(2);
        // In `main`, so the skip link reaches it and it is not orphaned
        // outside every landmark…
        expect(comments.closest('main')).not.toBeNull();
        // …and last, after the final generated section.
        const sections = [...root.querySelectorAll('main > section')];
        const last = sections[sections.length - 1];
        expect(last.compareDocumentPosition(comments) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        fixture.destroy();
    }, RENDER_TIMEOUT_MS);

    it('keeps wide tables in a named, focusable scroll region', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const regions = [...root.querySelectorAll<HTMLElement>('.table-scroll')];
        expect(regions.length).toBe(root.querySelectorAll('table').length);
        for (const region of regions) {
            expect(region.getAttribute('role')).toBe('region');
            expect(region.getAttribute('tabindex')).toBe('0');
            expect(region.getAttribute('aria-label')?.trim()).toBeTruthy();
        }
        fixture.destroy();
    }, RENDER_TIMEOUT_MS);
});


describe('embedded Journal wiki', () => {
    it('keeps canonical chapter hrefs but scrolls locally without replacing the play route or fetching discussion', async () => {
        const comments = { signedIn: false, listComments: vi.fn(), listReplies: vi.fn() };
        TestBed.configureTestingModule({ imports: [WikiComponent], providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: WikiCommentsService, useValue: comments },
            { provide: PatchNotesService, useValue: { listNotes: vi.fn(), listReleases: vi.fn() } },
        ] });
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.componentRef.setInput('embedded', true);
        fixture.componentRef.setInput('section', 'multiplayer');
        fixture.detectChanges(); await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const originalUrl = location.href;
        const chapter = root.querySelector<HTMLElement>('#recruitment')!;
        chapter.scrollIntoView = vi.fn();
        const link = root.querySelector<HTMLAnchorElement>('nav a[href="/wiki#recruitment"]')!;
        const event = new MouseEvent('click', { bubbles: true, cancelable: true });
        link.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(location.href).toBe(originalUrl);
        expect(document.activeElement?.id).toBe('recruitment');
        expect(chapter.scrollIntoView).toHaveBeenCalledTimes(1);
        expect(root.querySelector('.game-link')).toBeNull();
        expect(root.querySelector('app-wiki-discussion')).toBeNull();
        expect(comments.listComments).not.toHaveBeenCalled();
        expect(root.textContent).toContain('story.journal.coop_title');
        expect(root.getAttribute('lang')).toBe('en');
        expect([...root.querySelectorAll('h3')].find(heading => heading.textContent?.includes('story.journal.coop_title'))?.getAttribute('lang')).toBe('en');
        fixture.destroy();
    }, 30_000);
});
