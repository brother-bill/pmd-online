import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AppUpdateService } from '../../core/services/app-update/app-update.service';
import { enNode, enText } from '../../../testing/en-pack';
import { STATIC_PAGE_HANDOFF_GUARD, StaticPageHandoffComponent } from './static-page-handoff.component';

/**
 * A static page's path, reached inside the game (#5123): a stale worker gets
 * one reload toward the real page, and nothing else ever loops; with no
 * worker, or once that reload is spent, a noindex "page not found".
 */

const PATH = '/about/team/';

function setup(options: { worker: boolean }) {
    const activateLatestVersion = vi.fn(async () => options.worker);
    const reload = vi.fn();
    TestBed.configureTestingModule({
        imports: [StaticPageHandoffComponent, TranslateModule.forRoot()],
        providers: [{ provide: AppUpdateService, useValue: { activateLatestVersion, reload } }],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { static_page: enNode('static_page') as object });
    translate.use('en');
    const fixture = TestBed.createComponent(StaticPageHandoffComponent);
    return { fixture, activateLatestVersion, reload };
}

async function settle(fixture: ReturnType<typeof setup>['fixture']) {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

const robots = () => TestBed.inject(Meta).getTag('name="robots"')?.content ?? null;
const shown = (host: HTMLElement) => host.querySelector('h1')?.textContent?.trim() ?? null;

describe('StaticPageHandoffComponent', () => {
    let startUrl: string;

    beforeEach(() => {
        startUrl = location.pathname + location.search + location.hash;
        history.replaceState(null, '', PATH);
        sessionStorage.clear();
    });
    afterEach(() => {
        history.replaceState(null, '', startUrl);
        sessionStorage.clear();
        vi.restoreAllMocks();
    });

    it('hands a page a stale worker answered over with one reload, and draws nothing meanwhile', async () => {
        const { fixture, activateLatestVersion, reload } = setup({ worker: true });
        await settle(fixture);
        expect(activateLatestVersion).toHaveBeenCalledTimes(1);
        expect(reload).toHaveBeenCalledTimes(1);
        expect(sessionStorage.getItem(`${STATIC_PAGE_HANDOFF_GUARD}${PATH}`)).not.toBeNull();
        expect(shown(fixture.nativeElement as HTMLElement)).toBeNull();
        expect(robots()).toBe('noindex');
    });

    it('never reloads the same path twice in a tab: the second arrival is the not-found page', async () => {
        sessionStorage.setItem(`${STATIC_PAGE_HANDOFF_GUARD}${PATH}`, '1');
        const { fixture, activateLatestVersion, reload } = setup({ worker: true });
        await settle(fixture);
        expect(activateLatestVersion).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        expect(shown(fixture.nativeElement as HTMLElement)).toBe(enText('static_page.not_found.title'));
    });

    it('keeps the guard per path: another path spent its reload, this one still gets its own', async () => {
        sessionStorage.setItem(`${STATIC_PAGE_HANDOFF_GUARD}/guide/`, '1');
        const { fixture, reload } = setup({ worker: true });
        await settle(fixture);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('with no worker, shows a noindex page not found with links to the wiki contents and to Play', async () => {
        const { fixture, reload } = setup({ worker: false });
        await settle(fixture);
        const host = fixture.nativeElement as HTMLElement;
        expect(reload).not.toHaveBeenCalled();
        expect(shown(host)).toBe(enText('static_page.not_found.title'));
        expect(host.textContent).toContain(enText('static_page.not_found.body'));
        const links = [...host.querySelectorAll('a')].map(link => [link.getAttribute('href'), link.textContent?.trim()]);
        expect(links).toEqual([
            ['/wiki/contents/', enText('static_page.not_found.wiki')],
            ['/', enText('static_page.not_found.play')],
        ]);
        for (const link of host.querySelectorAll('a')) expect(link.classList).toContain('lib-game-btn');
        expect(host.querySelector('nav')?.getAttribute('aria-label')).toBe(enText('static_page.not_found.links'));
        expect(robots()).toBe('noindex');
        expect(TestBed.inject(Title).getTitle()).toBe(enText('static_page.not_found.document_title'));
        // Nothing was written: with no worker there was no reload to guard.
        expect(sessionStorage.length).toBe(0);
    });

    it('does not reload where sessionStorage refuses the guard, since an unguarded reload could loop', async () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        const { fixture, reload } = setup({ worker: true });
        await settle(fixture);
        expect(reload).not.toHaveBeenCalled();
        expect(shown(fixture.nativeElement as HTMLElement)).toBe(enText('static_page.not_found.title'));
    });

    it('takes its noindex and title away when the route is left', async () => {
        document.title = 'Before';
        const { fixture } = setup({ worker: false });
        await settle(fixture);
        expect(document.title).not.toBe('Before');
        fixture.destroy();
        expect(robots()).toBeNull();
        expect(document.title).toBe('Before');
    });
});
