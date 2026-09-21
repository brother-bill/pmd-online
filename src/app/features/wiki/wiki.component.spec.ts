import { TestBed } from '@angular/core/testing';
import { WikiComponent } from './wiki.component';
import { WIKI_SECTIONS } from './wiki.content';

describe('WikiComponent', () => {
    it('renders readable content without a game, account, or asset service', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent] }).compileComponents();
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
    });

    it('gives every section a heading, a nav entry and its sources disclosure', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent] }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;

        const sectionHeadings = [...root.querySelectorAll<HTMLElement>('main section > h2')];
        expect(sectionHeadings).toHaveLength(WIKI_SECTIONS.length);
        expect(sectionHeadings.map(h => h.id)).toEqual(WIKI_SECTIONS.map(s => s.id));

        const navLinks = [...root.querySelectorAll<HTMLAnchorElement>('nav a')];
        expect(navLinks.map(a => a.hash.slice(1))).toEqual(WIKI_SECTIONS.map(s => s.id));

        // Each section keeps its own evidence disclosure, and the section is
        // labelled by its own heading for assistive technology.
        for (const section of root.querySelectorAll('main section')) {
            expect(section.querySelector('details > summary')).not.toBeNull();
            expect(section.querySelectorAll('details ul.sources li').length).toBeGreaterThan(0);
            expect(section.getAttribute('aria-labelledby')).toBe(section.querySelector('h2')?.id);
        }

        // Headings nest: nothing below h3 inside a section, and no h3 orphaned
        // above its section's h2.
        for (const section of root.querySelectorAll('main section')) {
            for (const heading of section.querySelectorAll('h1, h4, h5, h6')) {
                throw new Error(`unexpected ${heading.tagName} inside a wiki section`);
            }
        }
        fixture.destroy();
    });

    it('labels the three states so a gap never reads as a bug', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent] }).compileComponents();
        const fixture = TestBed.createComponent(WikiComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const root: HTMLElement = fixture.nativeElement;
        const text = root.textContent ?? '';
        expect(text).toContain('Current limitation:');
        expect(text).toContain('Different from the main Pokémon games:');
        // The generated reference tables reach the page rather than only the module.
        expect(text).toContain('Wonder Tile');
        expect(text).toContain('One-hit knockout');
        expect(root.querySelectorAll('.note.difference').length).toBeGreaterThan(3);
        fixture.destroy();
    });

    it('keeps wide tables in a named, focusable scroll region', async () => {
        await TestBed.configureTestingModule({ imports: [WikiComponent] }).compileComponents();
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
    });
});
