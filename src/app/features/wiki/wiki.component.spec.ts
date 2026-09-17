import { TestBed } from '@angular/core/testing';
import { WikiComponent } from './wiki.component';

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
});
