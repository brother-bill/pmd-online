import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NEVER } from 'rxjs';
import { onTestFinished } from 'vitest';
import { DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { WIKI_SEARCH_LIMIT, WikiComponent } from './wiki.component';
import { MOVE_TYPE_LINKS, WIKI_SECTIONS } from './wiki.content';
import { inWikiOrder, WIKI_GROUPS } from './wiki-groups';
import { DIFFERENCES_SECTION, DIFFERENCES_SECTION_ID } from './wiki-differences.content';
import { DUNGEON_MYSTERY_URL, FLOOR_GENERATION_ROWS, FLOOR_GENERATION_SECTION_ID, floorGenerationBands } from './lib/floor-generation';
import { boardDepthLines } from './lib/board-depth';
import { WIKI_MEDIA } from './wiki-media';
import { WikiVotesService } from './wiki-votes/wiki-votes.service';
import { searchWiki } from './lib/wiki-search';
import { WikiMoveLearnersService } from './move-list/move-learners.service';
import { WikiTeamMovesService } from './move-list/team-moves.service';
import { PatchNotesService } from './wiki-patch-notes/patch-notes.service';
import { keyEchoTranslation } from '../../../testing/fakes/translation';
import { PlantingGuideService } from '../home/services/planting-guide.service';

/**
 * Draw only these sections, for a test whose subject is not the whole page.
 * Call it before the first `detectChanges()`.
 *
 * A rendered wiki is ~95 MB of heap, and it outlives its fixture: jsdom's
 * selector engine keeps, for each selector string `querySelectorAll` was ever
 * given, the last node it searched and what it found, for as long as the
 * document lives. With a whole page per test this file ended at ~1,970 MB
 * of Node's 2 GB default heap and failed at random (2026-12-23). So a new
 * test here reads the shared `page`, or draws the sections it needs; it
 * renders the whole wiki itself only when it asserts something about all of it.
 */
function drawOnly(fixture: ComponentFixture<WikiComponent>, ...ids: string[]): void {
    const sections = WIKI_SECTIONS.filter(section => ids.includes(section.id));
    expect(sections.map(section => section.id)).toEqual(ids);
    // `sections` is the template's own (protected) list.
    Object.assign(fixture.componentInstance, { sections });
}

describe('WikiComponent', () => {
    /**
     * The page hosts the patch notes, so rendering it constructs their
     * dependencies too. They are stubbed here rather than left real: the
     * transport would reach for the network on every one of these renders,
     * and the translation service needs ngx-translate's providers, which this
     * TestBed deliberately does not have — the point of the first test below
     * is that the wiki renders "without a game, account, or asset service",
     * and it stays that way. `wiki-patch-notes.component.spec.ts` and
     * `wiki-discussion.component.spec.ts` assert the foot's own behavior.
     */
    const stubs = [
        { provide: WikiVotesService, useValue: { signedIn: false } },
        {
            provide: PatchNotesService,
            useValue: {
                listNotes: async () => ({ items: [], nextCursor: null, hasMore: false }),
                firstPageInHand: () => null,
            },
        },
        { provide: TranslationService, useValue: keyEchoTranslation() },
    ];

    /**
     * Drawing the WHOLE wiki (every section, every generated table) takes
     * under a second on an idle box, plus the TestBed compile the first time.
     * On a busy runner sharing a worker it has been seen at 5.7s, which is
     * over vitest's 5s default, and the result is a red build that says
     * nothing about the wiki. Reading all of it is slow there too: looking up
     * every link's target in the first test takes seconds.
     *
     * This is the unit-test cousin of the rule in CLAUDE.md about e2e specs
     * and wall-clock: the timeout is not an assertion about how fast the
     * page renders, so it is set well clear of the machine's mood rather
     * than left on a default the page keeps growing towards.
     */
    const RENDER_TIMEOUT_MS = 30_000;

    /**
     * The whole /wiki page, drawn once for the tests that only READ it (see
     * `drawOnly` for why not once each). Its fixture is destroyed as soon as
     * the page is stable, so nothing can change it between tests; its DOM
     * stays. A test that clicks, focuses, scrolls or stubs renders its own.
     */
    let page: HTMLElement;
    beforeAll(async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        page = fixture.nativeElement;
        fixture.destroy();
        TestBed.resetTestingModule();
    }, RENDER_TIMEOUT_MS);

    it('renders readable content without a game, account, or asset service', () => {
        const root = page;
        expect(root.querySelectorAll('h1')).toHaveLength(1);
        expect(root.querySelector('h1')?.textContent).toBe('How PMD Online works');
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
    }, RENDER_TIMEOUT_MS);

    it('draws the planting time-lapse on the flowers page, with no game button on /wiki (#4607)', () => {
        const root = page;
        const flowers = root.querySelector('#flowers')!.closest('section')!;
        const figure = flowers.querySelector('.figure')!;
        expect(figure).not.toBeNull();
        expect(figure.querySelector('app-planting-timelapse figure[aria-label]')).not.toBeNull();
        expect(figure.querySelectorAll('app-planting-timelapse [role="img"]').length).toBeGreaterThan(0);
        expect(figure.querySelector('.figure-caption')?.textContent).toContain('dirt mound to bloom');
        expect(root.querySelectorAll('app-planting-timelapse')).toHaveLength(1);
        expect(root.querySelector('app-wiki-planting-guide-button')).toBeNull();
        expect(root.textContent).not.toContain('Open the planting guide');
    }, RENDER_TIMEOUT_MS);

    it('shows each game capture as a lazy still, its loop only where motion is welcome', () => {
        const root = page;
        const pictures = [...root.querySelectorAll('.figure picture')];
        expect(pictures).toHaveLength(Object.keys(WIKI_MEDIA).length);
        for (const picture of pictures) {
            const img = picture.querySelector('img')!;
            expect(img.getAttribute('loading')).toBe('lazy');
            expect(img.getAttribute('src')).toMatch(/^\/wiki-media\/[a-z-]+\.webp$/);
            // keyEchoTranslation answers with the key: the alt is the row's pack key.
            expect(img.getAttribute('alt')).toMatch(/^story\.wiki\.media\./);
            expect(Number(img.getAttribute('width'))).toBeGreaterThan(0);
            expect(Number(img.getAttribute('height'))).toBeGreaterThan(0);
        }
        const attack = root.querySelector('img[src="/wiki-media/dungeon-attack.webp"]')!.closest('picture')!;
        const source = attack.querySelector('source')!;
        expect(source.getAttribute('media')).toBe('(prefers-reduced-motion: no-preference)');
        expect(source.getAttribute('srcset')).toBe('/wiki-media/dungeon-attack.loop.webp');
        expect(source.getAttribute('type')).toBe('image/webp');
        // A still has no loop to offer.
        expect(root.querySelector('img[src="/wiki-media/town-shop.webp"]')!.closest('picture')!.querySelector('source')).toBeNull();
    }, RENDER_TIMEOUT_MS);

    it('opens a first-read page with its two lines, draws diagrams as steps and folds the long text', () => {
        const root = page;
        const battle = root.querySelector('#battle')!.closest('section')!;
        const lines = [...battle.querySelectorAll('.in-short li')].map(li => li.textContent!.trim());
        expect(lines).toEqual([...WIKI_SECTIONS.find(s => s.id === 'battle')!.inShort!]);
        // The summary first, then the two lines, then the first topic.
        expect(battle.querySelector('.summary')!.nextElementSibling!.classList).toContain('in-short');
        const steps = battle.querySelectorAll('.diagram ol > li');
        expect(steps.length).toBeGreaterThan(3);
        expect(battle.querySelector('.diagram figcaption')?.textContent).toContain('How one hit is worked out');
        const more = [...battle.querySelectorAll('details.more')];
        expect(more.length).toBeGreaterThan(0);
        expect(more.every(details => !details.hasAttribute('open'))).toBe(true);
        expect(more[0].querySelector('summary')?.textContent).toMatch(/^More about /);
    }, RENDER_TIMEOUT_MS);

    it('gives every section a heading, a nav entry and its sources disclosure', () => {
        const root = page;

        // `main > section`, not `main section`: the discussion is a
        // component inside the same landmark and is not one of the generated
        // sections, so the two are counted apart rather than the assertion
        // being loosened to accommodate it.
        const sectionHeadings = [...root.querySelectorAll<HTMLElement>('main > section > h2')];
        expect(sectionHeadings).toHaveLength(WIKI_SECTIONS.length);
        const inOrder = inWikiOrder(WIKI_SECTIONS).map(s => s.id);
        expect(sectionHeadings.map(h => h.id)).toEqual(inOrder);

        // The discussion's two links lead the nav (the next test), then one
        // entry per generated section, in page order.
        const navLinks = [...root.querySelectorAll<HTMLAnchorElement>('nav ul.nav-sections a')];
        expect(navLinks.map(a => a.hash.slice(1))).toEqual(inOrder);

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
    }, RENDER_TIMEOUT_MS);

    it('lists the sections in the groups of the public start page, each list named by its group (doc 101 ticket 4)', () => {
        const nav = page.querySelector('nav')!;
        const titles = [...nav.querySelectorAll('h3')].map(h => h.textContent);
        expect(titles).toEqual(WIKI_GROUPS.map(group => group.title));
        const lists = [...nav.querySelectorAll<HTMLElement>(':scope > ul.nav-sections')];
        expect(lists.map(list => list.getAttribute('aria-label'))).toEqual(titles);
        expect([...lists[0].querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')])).toEqual([
            ['Moves', '/wiki#moves'],
            ['Items', '/wiki#items'],
            ['Exclusive items', '/wiki#exclusive-items'],
            ['Abilities', '/wiki#abilities'],
            ['Status conditions', '/wiki#statuses'],
        ]);
        // Under Items, not beside it.
        const items = lists[0].querySelector('a[href="/wiki#items"]')!.closest('li')!;
        expect(items.querySelector(':scope > ul a')?.getAttribute('href')).toBe('/wiki#exclusive-items');
    }, RENDER_TIMEOUT_MS);

    it('keeps the header short and shows the difference and limitation boxes in topics', () => {
        const root = page;
        const text = root.textContent ?? '';
        // The "Three things a sentence here can mean" block is gone
        // (owner, 2026-11-18): the boxes explain themselves where they are.
        const header = root.querySelector('header')!;
        expect(root.querySelector('#how-to-read-states')).toBeNull();
        expect(root.querySelector('a[href$="#how-to-read-states"]')).toBeNull();
        expect(header.querySelector('h2, ul.states')).toBeNull();
        expect(header.textContent).not.toContain('Three things');
        expect(header.textContent).not.toContain('Mechanics reviewed');
        expect(header.querySelectorAll('.intro')).toHaveLength(1);
        expect(header.textContent).toContain('spoilers');
        // The boxes themselves stay, inside the topics that carry them.
        expect(root.querySelector('header .note')).toBeNull();
        expect(text).toContain('Current limitation:');
        expect(text).toContain('Different from the main Pokémon games:');
        // The generated reference tables reach the page rather than only the module.
        expect(text).toContain('Wonder Tile');
        expect(text).toContain('Team-wide field effect');
        expect(root.querySelectorAll('.note.difference').length).toBeGreaterThan(3);
    }, RENDER_TIMEOUT_MS);

    it('never gives the section nav a scroll box of its own', () => {
        // Source-level: no nav rule (sticky, narrow or embedded) may set an
        // overflow or a max-height, which is what made it scroll inside itself.
        const scss = readFileSync(join(process.cwd(), 'src/app/features/wiki/wiki.component.scss'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/\/\/[^\n]*/g, '');
        const navRules = [...scss.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
            .filter(([, selector]) => /(^|[\s,>+~(])nav(?![\w-])/.test(selector.trim()));
        expect(navRules.length).toBeGreaterThan(0);
        for (const [, selector, body] of navRules) {
            expect(body, selector.trim()).not.toMatch(/(^|[\s;])(overflow(-[xy])?|overflow-block|overflow-inline|max-height|max-block-size)\s*:/);
        }
        const html = readFileSync(join(process.cwd(), 'src/app/features/wiki/wiki.component.html'), 'utf8');
        expect(html).not.toContain('scrolls inside itself');
    });

    it('pins the nav only while all of it fits the screen', async () => {
        const observers: (() => void)[] = [];
        vi.stubGlobal('ResizeObserver', class {
            constructor(private readonly callback: (entries: unknown[]) => void) { observers.push(() => this.callback([])); }
            observe(): void { /* driven by hand below */ }
            disconnect(): void { observers.length = 0; }
        });
        onTestFinished(() => { vi.unstubAllGlobals(); });
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        drawOnly(fixture, 'gaps');
        const root: HTMLElement = fixture.nativeElement;
        document.body.append(root);
        onTestFinished(() => root.remove());
        let screen = 800;
        let navHeight = 600;
        Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => screen });
        fixture.detectChanges(); await fixture.whenStable();
        const nav = root.querySelector<HTMLElement>('nav')!;
        Object.defineProperty(nav, 'offsetHeight', { configurable: true, get: () => navHeight });
        const remeasure = async () => { for (const run of observers) run(); fixture.detectChanges(); await fixture.whenStable(); };
        await remeasure();
        expect(observers.length).toBeGreaterThan(0);
        expect(nav.classList.contains('pinned')).toBe(true);

        // Taller than the screen less its 1rem gaps: back in the page's flow.
        navHeight = 790;
        await remeasure();
        expect(nav.classList.contains('pinned')).toBe(false);

        // A taller screen (or a smaller UI) brings it back.
        screen = 1000;
        await remeasure();
        expect(nav.classList.contains('pinned')).toBe(true);
        fixture.destroy();
        expect(observers).toHaveLength(0);
    }, RENDER_TIMEOUT_MS);

    it('keeps the reader\'s place when a section above it draws late, unless the browser does (doc 101 ticket 4)', async () => {
        const watchers: { run: (entries: { target: Element }[]) => void; seen: Element[] }[] = [];
        vi.stubGlobal('ResizeObserver', class {
            private readonly watcher: (typeof watchers)[number];
            constructor(run: (entries: { target: Element }[]) => void) { watchers.push(this.watcher = { run, seen: [] }); }
            observe(target: Element): void { this.watcher.seen.push(target); }
            disconnect(): void { this.watcher.seen.length = 0; }
        });
        onTestFinished(() => { vi.unstubAllGlobals(); });
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        // One section drawn: `moves`, whose list arrives late.
        drawOnly(fixture, 'moves');
        const root: HTMLElement = fixture.nativeElement;
        document.body.append(root);
        onTestFinished(() => root.remove());
        fixture.detectChanges(); await fixture.whenStable();
        const section = root.querySelector<HTMLElement>('main > section')!;
        const watcher = watchers.find(({ seen }) => seen.includes(section))!;
        const layout = { width: 900, height: 800, bottom: -10 };
        Object.defineProperty(section, 'offsetWidth', { configurable: true, get: () => layout.width });
        Object.defineProperty(section, 'offsetHeight', { configurable: true, get: () => layout.height });
        vi.spyOn(section, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, layout.bottom - layout.height, layout.width, layout.height));
        vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 700));
        const grow = (change: number, bottom: number) => {
            layout.height += change;
            layout.bottom = bottom;
            root.scrollTop = 1000;
            watcher.run([{ target: section }]);
            return root.scrollTop;
        };
        grow(0, -10);
        // It ended 10px above the screen, then grew by 1,700.
        expect(grow(1700, 1690)).toBe(2700);
        // Still on screen before it grew: what is under the reader stays put.
        expect(grow(300, 400)).toBe(1000);
        // A new width is a resize, which `onResize` answers.
        layout.width = 390;
        expect(grow(500, 490)).toBe(1000);
        // A browser with scroll anchoring has already done it.
        const computed = window.getComputedStyle.bind(window);
        vi.spyOn(window, 'getComputedStyle').mockImplementation((node, pseudo) => {
            const style = computed(node, pseudo);
            Object.defineProperty(style, 'overflowAnchor', { configurable: true, value: 'auto' });
            return style;
        });
        onTestFinished(() => { vi.restoreAllMocks(); });
        expect(grow(1700, 1690)).toBe(1000);
        fixture.destroy();
        expect(watcher.seen).toHaveLength(0);
    }, RENDER_TIMEOUT_MS);

    it('ends with Discuss on Discord and the patch notes, inside the content landmark', () => {
        const root = page;

        const discussion = root.querySelector('app-wiki-discussion')!;
        expect(discussion).not.toBeNull();
        expect([...discussion.querySelectorAll('h2')].map(h => h.id)).toEqual(['comments', 'patch-notes']);
        expect(discussion.querySelector('app-wiki-patch-notes')).not.toBeNull();
        // In `main`, so the skip link reaches it and it is not orphaned
        // outside every landmark…
        expect(discussion.closest('main')).not.toBeNull();
        // …and last, after the final generated section.
        const sections = [...root.querySelectorAll('main > section')];
        const last = sections[sections.length - 1];
        expect(last.compareDocumentPosition(discussion) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
    }, RENDER_TIMEOUT_MS);

    it('reaches Discuss on Discord and Patch notes from the header and the top of the nav (#4263)', () => {
        const root = page;
        const expected = [
            { href: '/wiki#comments', text: 'story.wiki.discord.title' },
            { href: '/wiki#patch-notes', text: 'story.wiki.patchNotes.title' },
        ];
        // The key echo appends the params `t()` always passes; the key is
        // what this pins.
        const key = (text: string | null | undefined) => text?.trim().split(' ')[0];
        const read = (links: Iterable<HTMLAnchorElement>) =>
            [...links].map(a => ({ href: a.getAttribute('href'), text: key(a.textContent) }));

        // In the header, before the page's own heading, so they are on screen
        // on load at every width.
        const header = root.querySelector('header')!;
        const headerList = header.querySelector<HTMLElement>('ul.discussion-links')!;
        expect(read(headerList.querySelectorAll('a'))).toEqual(expected);
        expect(headerList.compareDocumentPosition(header.querySelector('h1')!) & Node.DOCUMENT_POSITION_FOLLOWING)
            .toBe(Node.DOCUMENT_POSITION_FOLLOWING);

        // The nav's FIRST group: the nav can be taller than the screen, so
        // links at its end may start below the fold.
        const navLinks = [...root.querySelectorAll<HTMLAnchorElement>('nav a')];
        expect(read(navLinks.slice(0, 2))).toEqual(expected);
        expect(navLinks.slice(2).map(a => a.hash.slice(1))).toEqual(inWikiOrder(WIKI_SECTIONS).map(s => s.id));

        // Both groups are named, and carry the translation's language: the
        // page itself is lang="en".
        for (const list of [headerList, root.querySelector<HTMLElement>('nav ul.nav-discussion')!]) {
            expect(key(list.getAttribute('aria-label'))).toBe('story.wiki.discussion.title');
            expect(list.getAttribute('lang')).toBe('en');
        }
    }, RENDER_TIMEOUT_MS);

    it('focuses the named heading when a header or nav discussion link is clicked', async () => {
        const originalUrl = location.href;
        history.replaceState(null, '', '/wiki');
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        drawOnly(fixture, 'gaps');
        fixture.detectChanges(); await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const comments = root.querySelector<HTMLElement>('#comments')!;
        const patchNotes = root.querySelector<HTMLElement>('#patch-notes')!;
        const click = async (selector: string) => {
            const event = new MouseEvent('click', { bubbles: true, cancelable: true });
            root.querySelector<HTMLAnchorElement>(selector)!.dispatchEvent(event);
            fixture.detectChanges(); await fixture.whenStable();
            return event;
        };
        try {
            expect(comments.tagName).toBe('H2');
            expect(patchNotes.tagName).toBe('H2');
            const header = await click('header ul.discussion-links a[href="/wiki#patch-notes"]');
            expect(header.defaultPrevented).toBe(true);
            expect(location.hash).toBe('#patch-notes');
            expect(document.activeElement).toBe(patchNotes);

            const nav = await click('nav ul.nav-discussion a[href="/wiki#comments"]');
            expect(nav.defaultPrevented).toBe(true);
            expect(location.hash).toBe('#comments');
            expect(document.activeElement).toBe(comments);
        } finally {
            fixture.destroy();
            history.replaceState(null, '', originalUrl);
        }
    }, RENDER_TIMEOUT_MS);

    it('keeps wide tables in a named, focusable scroll region', () => {
        const root = page;
        const regions = [...root.querySelectorAll<HTMLElement>('.table-scroll')];
        expect(regions.length).toBe(root.querySelectorAll('table').length);
        for (const region of regions) {
            expect(region.getAttribute('role')).toBe('region');
            expect(region.getAttribute('tabindex')).toBe('0');
            expect(region.getAttribute('aria-label')?.trim()).toBeTruthy();
        }
    }, RENDER_TIMEOUT_MS);
    it('draws how floors are generated and how deep the board goes in the game\'s words: the table in the page\'s scroll region, the links, their own lang', () => {
        const root = page;
        const section = [...root.querySelectorAll('main > section')].find(s => s.querySelector('h2')?.id === FLOOR_GENERATION_SECTION_ID)!;
        const block = section.querySelector<HTMLElement>('.floor-generation')!;
        expect(block.getAttribute('lang')).toBe('en');
        const region = block.querySelector<HTMLElement>('.table-scroll')!;
        expect(region.getAttribute('tabindex')).toBe('0');
        // The key-echo translation: each line is the key it was read from.
        expect(region.getAttribute('aria-label')).toBe('story.wiki.floorGeneration.caption');
        const table = region.querySelector('table')!;
        expect([...table.querySelectorAll('thead th')]).toHaveLength(floorGenerationBands().length + 1);
        expect([...table.querySelectorAll('tbody tr')]).toHaveLength(FLOOR_GENERATION_ROWS.length);
        for (const row of table.querySelectorAll('tbody tr')) expect(row.children[0].getAttribute('scope')).toBe('row');
        expect([...block.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual([DUNGEON_MYSTERY_URL, '/wiki#credits']);
        // The board's depth rule, in the player's language too. The one other
        // section with such lists is the differences page, all of it.
        const lists = [...root.querySelectorAll<HTMLElement>(`main > section:not([aria-labelledby="${DIFFERENCES_SECTION_ID}"]) > ul[lang]`)];
        expect(lists).toHaveLength(1);
        const differences = [...root.querySelectorAll<HTMLElement>(`main > section[aria-labelledby="${DIFFERENCES_SECTION_ID}"] > ul[lang]`)];
        expect(differences).toHaveLength(DIFFERENCES_SECTION.topics.length);
        for (const list of differences) expect(list.getAttribute('lang')).toBe('en');
        expect(lists[0].getAttribute('lang')).toBe('en');
        expect(lists[0].previousElementSibling?.tagName).toBe('UL');
        // An echoed key is followed by its params.
        expect([...lists[0].children].map(li => li.textContent?.split(' ')[0])).toEqual(boardDepthLines().map(line => line.key));
    }, RENDER_TIMEOUT_MS);
    it('leads the Moves section with a named row of links to the 18 type pages, in the player\'s language', () => {
        const row = page.querySelector<HTMLElement>('main > section[aria-labelledby="moves"] > .summary + .keyed-links')!;
        expect(row.getAttribute('lang')).toBe('en');
        expect(row.querySelector('p')?.textContent).toBe('story.wiki.moveTypes.title');
        expect(row.querySelector('ul')?.getAttribute('aria-label')).toBe('story.wiki.moveTypes.title');
        const links = [...row.querySelectorAll('a')];
        // The key-echo translation: each label is the key it was read from.
        expect(links.map(a => [a.textContent, a.getAttribute('href')])).toEqual(MOVE_TYPE_LINKS.links.map(link => [link.label.key, link.href]));
        expect(links.every(a => a.getAttribute('target') === null)).toBe(true);
        expect(page.querySelectorAll('.keyed-links')).toHaveLength(1);
    }, RENDER_TIMEOUT_MS);
    it('owns same-page hash scrolling through its own hash listener', async () => {
        const originalUrl = location.href;
        history.replaceState(null, '', '/wiki');
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        drawOnly(fixture, 'gaps');
        fixture.detectChanges(); await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const target = root.querySelector<HTMLElement>('#patch-notes')!;
        root.style.scrollPaddingTop = '16px';
        root.scrollTop = 100;
        vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 80, 900, 640));
        vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 360, 100, 44));
        const focus = vi.spyOn(target, 'focus');
        const unbounded = vi.fn();
        target.scrollIntoView = unbounded;
        const link = document.createElement('a');
        link.href = '/wiki#patch-notes';
        root.append(link);
        const event = new MouseEvent('click', { bubbles: true, cancelable: true });
        try {
            link.dispatchEvent(event);
            fixture.detectChanges(); await fixture.whenStable();
            expect(event.defaultPrevented).toBe(true);
            expect(location.hash).toBe('#patch-notes');
            expect(root.scrollTop).toBe(364);
            expect(focus).toHaveBeenCalledWith({ preventScroll: true });
            expect(unbounded).not.toHaveBeenCalled();
            expect(document.activeElement).toBe(target);
        } finally {
            fixture.destroy();
            history.replaceState(null, '', originalUrl);
        }
    }, RENDER_TIMEOUT_MS);

    it('leaves modified and external links to their normal browser action', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        drawOnly(fixture, 'gaps');
        fixture.detectChanges(); await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        try {
            for (const attributes of [
                { href: '/wiki#gaps', ctrl: true, target: '' },
                { href: '/wiki#gaps', ctrl: false, target: '_blank' },
                { href: 'https://example.org/wiki#gaps', ctrl: false, target: '' },
            ]) {
                const link = document.createElement('a');
                link.href = attributes.href; link.target = attributes.target;
                root.append(link);
                const event = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: attributes.ctrl });
                let intercepted = true;
                const observe = (click: MouseEvent) => {
                    intercepted = click.defaultPrevented;
                    // jsdom has no external navigation. Observe the component's
                    // decision first, then keep this test off that native path.
                    click.preventDefault();
                };
                root.addEventListener('click', observe);
                link.dispatchEvent(event);
                expect(intercepted).toBe(false);
                root.removeEventListener('click', observe);
                link.remove();
            }
        } finally { fixture.destroy(); }
    }, RENDER_TIMEOUT_MS);

    it('opens the move a link names, on /wiki and in the Journal, and goes to it unless the reader has moved on', async () => {
        const originalUrl = location.href;
        onTestFinished(() => history.replaceState(null, '', originalUrl));
        for (const [embedded, leaves] of [[false, false], [true, false], [false, true]]) {
            const label = `${embedded ? 'in the Journal' : 'on /wiki'}${leaves ? ', left' : ''}`;
            TestBed.resetTestingModule();
            await TestBed.configureTestingModule({
                imports: [WikiComponent],
                providers: [
                    ...stubs,
                    { provide: TranslateService, useValue: { onLangChange: NEVER } },
                    { provide: WikiMoveLearnersService, useValue: { species: async () => [], load: async () => new Map() } },
                    { provide: WikiTeamMovesService, useValue: { load: async () => null } },
                ],
            }).compileComponents();
            history.replaceState(null, '', embedded ? '/' : '/wiki#moves?move=flamethrower');
            const fixture = TestBed.createComponent(WikiComponent);
            drawOnly(fixture, 'moves');
            if (embedded) {
                fixture.componentRef.setInput('embedded', true);
                fixture.componentRef.setInput('section', 'moves?move=flamethrower');
            }
            const root: HTMLElement = fixture.nativeElement;
            document.body.append(root);
            fixture.detectChanges(); await fixture.whenStable();
            // The section first: the list is still on its way.
            expect(document.activeElement, label).toBe(root.querySelector('#moves'));
            if (leaves) root.querySelector<HTMLElement>('#wiki-top')!.focus();
            const [list] = await fixture.getDeferBlocks();
            await list.render(DeferBlockState.Complete);
            fixture.detectChanges(); await fixture.whenStable();
            const move = root.querySelector<HTMLElement>('#moves-list-flamethrower')!;
            expect(move.getAttribute('aria-expanded'), label).toBe('true');
            expect(document.activeElement, label).toBe(leaves ? root.querySelector('#wiki-top') : move);
            fixture.destroy();
        }
    }, RENDER_TIMEOUT_MS);

    it('scrolls an embedded reader only in its declared parent region and releases hash listeners', async () => {
        const originalUrl = location.href;
        history.replaceState(null, '', '/wiki');
        await TestBed.configureTestingModule({ imports: [WikiComponent], providers: stubs }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        drawOnly(fixture, 'gaps');
        const root: HTMLElement = fixture.nativeElement;
        const owner = document.createElement('div');
        owner.setAttribute('data-pmd-scroll-region', '');
        document.body.append(owner); owner.append(root);
        fixture.detectChanges(); await fixture.whenStable();
        const target = root.querySelector<HTMLElement>('#gaps')!;
        owner.style.scrollPaddingTop = '16px';
        owner.scrollTop = 50; root.scrollTop = 7;
        vi.spyOn(owner, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 30, 900, 500));
        vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 330, 100, 44));
        const unbounded = vi.fn();
        target.scrollIntoView = unbounded;
        try {
            history.replaceState(null, '', '/wiki#gaps');
            window.dispatchEvent(new HashChangeEvent('hashchange'));
            expect(owner.scrollTop).toBe(334);
            expect(root.scrollTop).toBe(7);
            expect(unbounded).not.toHaveBeenCalled();
            owner.scrollTop = 10;
            window.dispatchEvent(new Event('resize'));
            expect(owner.scrollTop).toBe(294);
            fixture.destroy();
            owner.scrollTop = 123;
            window.dispatchEvent(new HashChangeEvent('hashchange'));
            expect(owner.scrollTop).toBe(123);
        } finally {
            owner.remove();
            history.replaceState(null, '', originalUrl);
        }
    }, RENDER_TIMEOUT_MS);

});


describe('embedded Journal wiki', () => {
    it('keeps canonical chapter hrefs but scrolls locally without replacing the play route or fetching discussion', async () => {
        const patchNotes = { listNotes: vi.fn(), firstPageInHand: vi.fn(() => null) };
        TestBed.configureTestingModule({ imports: [WikiComponent], providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: PatchNotesService, useValue: patchNotes },
            { provide: PlantingGuideService, useValue: { show: vi.fn() } },
        ] });
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.componentRef.setInput('embedded', true);
        fixture.componentRef.setInput('section', 'multiplayer');
        const region = document.createElement('div');
        region.setAttribute('data-pmd-scroll-region', '');
        document.body.append(region); region.append(fixture.nativeElement);
        onTestFinished(() => region.remove());
        fixture.detectChanges(); await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const originalUrl = location.href;
        const chapter = root.querySelector<HTMLElement>('#recruitment')!;
        chapter.scrollIntoView = vi.fn();
        region.style.scrollPaddingTop = '16px';
        region.scrollTop = 50;
        vi.spyOn(region, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 30, 900, 500));
        vi.spyOn(chapter, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 330, 100, 44));
        const link = root.querySelector<HTMLAnchorElement>('nav a[href="/wiki#recruitment"]')!;
        const event = new MouseEvent('click', { bubbles: true, cancelable: true });
        link.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(location.href).toBe(originalUrl);
        expect(document.activeElement?.id).toBe('recruitment');
        expect(chapter.scrollIntoView).not.toHaveBeenCalled();
        expect(region.scrollTop).toBe(334);
        expect(root.scrollTop).toBe(0);
        expect(root.querySelector('.game-link')).toBeNull();
        expect(root.querySelector('nav')?.classList.contains('pinned')).toBe(false);
        expect(root.querySelector('app-wiki-discussion')).toBeNull();
        expect(root.querySelector('a[href="/wiki#comments"], a[href="/wiki#patch-notes"]')).toBeNull();
        expect(patchNotes.listNotes).not.toHaveBeenCalled();
        expect(root.textContent).toContain('story.journal.coop_title');
        expect(root.getAttribute('lang')).toBe('en');
        expect([...root.querySelectorAll('h3')].find(heading => heading.textContent?.includes('story.journal.coop_title'))?.getAttribute('lang')).toBe('en');
        fixture.destroy();
    }, 30_000);

    it('opens a type\'s page beside the game, never over it', () => {
        TestBed.configureTestingModule({ imports: [WikiComponent], providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
        ] });
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.componentRef.setInput('embedded', true);
        drawOnly(fixture, 'moves');
        fixture.detectChanges();
        const links = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.keyed-links a')];
        expect(links).toHaveLength(18);
        for (const link of links) {
            expect(link.getAttribute('target')).toBe('_blank');
            expect(link.getAttribute('rel')).toBe('noopener noreferrer');
        }
        fixture.destroy();
    });

    it('offers the planting guide under the time-lapse, in the Journal only (#4607)', async () => {
        const guide = { show: vi.fn() };
        TestBed.configureTestingModule({ imports: [WikiComponent], providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: PatchNotesService, useValue: { listNotes: vi.fn(), firstPageInHand: vi.fn(() => null) } },
            { provide: PlantingGuideService, useValue: guide },
        ] });
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.componentRef.setInput('embedded', true);
        fixture.componentRef.setInput('section', 'flowers');
        fixture.detectChanges(); await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const buttons = root.querySelectorAll<HTMLButtonElement>('app-wiki-planting-guide-button button');
        expect(buttons).toHaveLength(1);
        const button = buttons[0];
        expect(button.hasAttribute('libgamebtn')).toBe(true);
        expect(button.type).toBe('button');
        expect(button.textContent?.trim()).toBe('Open the planting guide');
        expect(button.closest('section')?.querySelector('#flowers')).not.toBeNull();
        expect(button.closest('.figure')?.querySelector('app-planting-timelapse')).not.toBeNull();
        button.click();
        expect(guide.show).toHaveBeenCalledTimes(1);
        fixture.destroy();
    }, 30_000);

    it('How to play opens at the top of the Colosseum section, with the summary first (doc 64, finding 11)', async () => {
        TestBed.configureTestingModule({ imports: [WikiComponent], providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: PatchNotesService, useValue: { listNotes: vi.fn(), firstPageInHand: vi.fn(() => null) } },
            { provide: PlantingGuideService, useValue: { show: vi.fn() } },
        ] });
        const fixture = TestBed.createComponent(WikiComponent);
        drawOnly(fixture, 'colosseum');
        fixture.componentRef.setInput('embedded', true);
        fixture.componentRef.setInput('section', 'colosseum');
        const region = document.createElement('div');
        region.setAttribute('data-pmd-scroll-region', '');
        document.body.append(region); region.append(fixture.nativeElement);
        onTestFinished(() => region.remove());
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return this.id === 'colosseum' ? new DOMRect(0, 300, 100, 44) : new DOMRect();
        });
        fixture.detectChanges(); await fixture.whenStable();
        const heading = document.activeElement!;
        expect(heading.id).toBe('colosseum');
        expect(region.scrollTop).toBe(300);
        const [first, second] = heading.closest('section')!.querySelectorAll('h3');
        expect(first!.textContent).toBe('In short');
        expect(first!.nextElementSibling!.querySelectorAll('li').length).toBeGreaterThan(0);
        expect(second!.textContent).toBe('The run');
        fixture.destroy();
    }, 30_000);

    it('opens on its section in layout px while the dialog is still scaling in', async () => {
        // The Journal's first render lands inside pmd-dialog-in's first frame,
        // scale(0.96): every rect shrinks, scrollTop does not (CI run 39254168907).
        // jsdom has no DOMMatrixReadOnly; this reads the matrix() a browser's
        // computed transform serialises to.
        vi.stubGlobal('DOMMatrixReadOnly', class {
            readonly d: number;
            constructor(transform: string) { this.d = Number(transform.slice(transform.indexOf('(') + 1).split(',')[3]); }
        });
        onTestFinished(() => { vi.unstubAllGlobals(); });
        TestBed.configureTestingModule({ imports: [WikiComponent], providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: PatchNotesService, useValue: { listNotes: vi.fn(), firstPageInHand: vi.fn(() => null) } },
            { provide: PlantingGuideService, useValue: { show: vi.fn() } },
        ] });
        const fixture = TestBed.createComponent(WikiComponent);
        drawOnly(fixture, 'recruitment');
        fixture.componentRef.setInput('embedded', true);
        fixture.componentRef.setInput('section', 'recruitment');
        const dialog = document.createElement('div');
        dialog.style.transform = 'matrix(0.96, 0, 0, 0.96, 0, 0)';
        const region = document.createElement('div');
        region.setAttribute('data-pmd-scroll-region', '');
        region.style.scrollPaddingTop = '16px';
        dialog.append(region); region.append(fixture.nativeElement);
        document.body.append(dialog);
        onTestFinished(() => dialog.remove());
        region.scrollTop = 50;
        // The section sits 300 layout px below the region's top: 288 rendered.
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this === region) return new DOMRect(0, 30, 864, 480);
            return this.id === 'recruitment' ? new DOMRect(0, 30 + 288, 96, 42) : new DOMRect();
        });
        fixture.detectChanges(); await fixture.whenStable();
        expect(document.activeElement?.id).toBe('recruitment');
        expect(region.scrollTop).toBeCloseTo(50 + 300 - 16, 6);
        fixture.destroy();
    }, 30_000);
});

describe('wiki search', () => {
    function providers() {
        return [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: WikiVotesService, useValue: { signedIn: false } },
            { provide: PatchNotesService, useValue: { listNotes: vi.fn(async () => null), firstPageInHand: vi.fn(() => null) } },
            { provide: PlantingGuideService, useValue: { show: vi.fn() } },
        ];
    }

    function searchParts(root: HTMLElement) {
        const search = root.querySelector<HTMLElement>('[role="search"]')!;
        return {
            search,
            field: search.querySelector<HTMLInputElement>('input[type="search"]')!,
            status: search.querySelector<HTMLElement>('[role="status"]')!,
            links: () => [...search.querySelectorAll<HTMLAnchorElement>('.search-results a')],
        };
    }

    function type(fixture: { detectChanges(): void }, field: HTMLInputElement, text: string): void {
        field.value = text;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
    }

    function pressEscape(target: HTMLElement): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    }

    it('filters the page as the player types, says how many matched, and clears on Escape', async () => {
        const originalUrl = location.href;
        history.replaceState(null, '', '/wiki');
        TestBed.configureTestingModule({ imports: [WikiComponent], providers: providers() });
        const fixture = TestBed.createComponent(WikiComponent);
        document.body.append(fixture.nativeElement);
        onTestFinished(() => { fixture.destroy(); history.replaceState(null, '', originalUrl); });
        fixture.detectChanges(); await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const { search, field, status, links } = searchParts(root);

        // Above the section nav and outside both columns; never focused by itself.
        expect(search.compareDocumentPosition(root.querySelector('nav')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(search.closest('.layout')).toBeNull();
        expect(document.activeElement?.id).toBe('wiki-title');
        expect(field.closest('label')?.textContent).toContain('story.wiki.search.label');
        expect(field.placeholder).toBe('story.wiki.search.placeholder');
        expect(field.getAttribute('lang')).toBe('en');
        expect(status.getAttribute('lang')).toBe('en');
        expect(status.textContent?.trim()).toBe('');
        expect(links()).toHaveLength(0);

        // A word only the abilities table holds (Gluttony is in the Belly's
        // line too since #6317).
        type(fixture, field, 'Sheer Force');
        expect(status.textContent?.trim()).toBe('story.wiki.search.status.one');
        expect(links().map(link => link.getAttribute('href'))).toEqual(['/wiki#abilities']);

        type(fixture, field, 'monster house');
        const hits = searchWiki('monster house', inWikiOrder(WIKI_SECTIONS));
        expect(hits.length).toBeGreaterThan(1);
        expect(hits.length).toBeLessThanOrEqual(WIKI_SEARCH_LIMIT);
        expect(status.textContent?.trim()).toBe(`story.wiki.search.status.many {"count":${hits.length}}`);
        expect(links().map(link => link.getAttribute('href'))).toEqual(hits.map(hit => `/wiki#${hit.sectionId}`));
        expect(links()[0].closest('li')?.textContent).toContain(hits[0].snippet);
        // Every result names a section the page draws.
        for (const link of links()) expect(root.querySelector(`#${link.hash.slice(1)}`), link.href).not.toBeNull();

        type(fixture, field, 'pokemon');
        const many = searchWiki('pokemon', WIKI_SECTIONS).length;
        expect(many).toBeGreaterThan(WIKI_SEARCH_LIMIT);
        expect(status.textContent?.trim()).toBe(`story.wiki.search.status.more {"count":${many},"shown":${WIKI_SEARCH_LIMIT}}`);
        expect(links()).toHaveLength(WIKI_SEARCH_LIMIT);

        type(fixture, field, 'zzqxv pokemon');
        expect(status.textContent?.trim()).toBe('story.wiki.search.status.none {"query":"zzqxv pokemon"}');
        expect(links()).toHaveLength(0);

        // A result is a page link: it moves the hash and lands on its section.
        type(fixture, field, 'Sheer Force');
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        links()[0].dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(location.hash).toBe('#abilities');
        expect(document.activeElement?.id).toBe('abilities');

        // Escape from a result clears the search and puts focus back in the field.
        links()[0].focus();
        const fromResult = pressEscape(links()[0]);
        fixture.detectChanges();
        expect(fromResult.defaultPrevented).toBe(true);
        expect(field.value).toBe('');
        expect(document.activeElement).toBe(field);
        expect(status.textContent?.trim()).toBe('');
        expect(links()).toHaveLength(0);

        // …and from the field itself.
        type(fixture, field, 'shiny');
        expect(links().length).toBeGreaterThan(0);
        const fromField = pressEscape(field);
        fixture.detectChanges();
        expect(fromField.defaultPrevented).toBe(true);
        expect(field.value).toBe('');
        expect(document.activeElement).toBe(field);
        expect(links()).toHaveLength(0);
    }, 30_000);

    it('works the same in the Journal, never takes focus, scrolls its region and leaves an empty Escape to the dialog', async () => {
        TestBed.configureTestingModule({ imports: [WikiComponent], providers: providers() });
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.componentRef.setInput('embedded', true);
        fixture.componentRef.setInput('section', 'recruitment');
        const region = document.createElement('div');
        region.setAttribute('data-pmd-scroll-region', '');
        document.body.append(region); region.append(fixture.nativeElement);
        const dialogEscape = vi.fn();
        region.addEventListener('keydown', dialogEscape);
        onTestFinished(() => { fixture.destroy(); region.remove(); });
        fixture.detectChanges(); await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const { field, status, links } = searchParts(root);
        const originalUrl = location.href;

        // The Journal opened on its section; the field did not take focus.
        expect(document.activeElement?.id).toBe('recruitment');

        // A word only the abilities page has: "Thick Fat" also meets the Thick Scarf's line of the exclusive items.
        type(fixture, field, 'Overcoat');
        expect(status.textContent?.trim()).toBe('story.wiki.search.status.one');
        expect(links()).toHaveLength(1);
        const target = root.querySelector<HTMLElement>('#abilities')!;
        region.style.scrollPaddingTop = '16px';
        region.scrollTop = 50;
        vi.spyOn(region, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 30, 900, 500));
        vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 330, 100, 44));
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        links()[0].dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(location.href).toBe(originalUrl);
        expect(document.activeElement?.id).toBe('abilities');
        expect(region.scrollTop).toBe(334);

        // Escape with text clears it and stays in the field: the dialog never hears it.
        const clearing = pressEscape(field);
        fixture.detectChanges();
        expect(clearing.defaultPrevented).toBe(true);
        expect(field.value).toBe('');
        expect(document.activeElement).toBe(field);
        expect(dialogEscape).not.toHaveBeenCalled();
        // With nothing typed, Escape is the dialog's again.
        const closing = pressEscape(field);
        expect(closing.defaultPrevented).toBe(false);
        expect(dialogEscape).toHaveBeenCalledTimes(1);
    }, 30_000);
});
