import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { SwUpdate, type UnrecoverableStateEvent, type VersionEvent } from '@angular/service-worker';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { APP_UPDATE_RELOAD, AppUpdateService } from '../../../../core/services/app-update/app-update.service';
import { BuildVersionService } from '../../../../core/services/build-version/build-version.service';
import { AppUpdatePromptComponent } from './app-update-prompt.component';

/**
 * The notice itself, over the real `AppUpdateService`: what a player on an old
 * tab sees, whichever way the tab heard of the update (#8125).
 */
const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const words = (JSON.parse(readFileSync(join(cwd, 'public/i18n/en.json'), 'utf8')) as { app_update: Record<string, string> }).app_update;

function mount() {
    const versionUpdates = new Subject<VersionEvent>();
    const unrecoverable = new Subject<UnrecoverableStateEvent>();
    const reload = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SwUpdate,
                useValue: { isEnabled: true, versionUpdates, unrecoverable, checkForUpdate: async () => false },
            },
            { provide: APP_UPDATE_RELOAD, useValue: reload },
            { provide: TranslationService, useValue: { instant: (key: string) => words[key.replace('app_update.', '')] } },
        ],
    });
    const build = TestBed.inject(BuildVersionService);
    vi.spyOn(build, 'version').mockReturnValue('2026.12.26+0000000');
    vi.spyOn(build, 'load').mockResolvedValue();
    vi.spyOn(build, 'runningMain').mockReturnValue('main-OLD00000.js');
    vi.spyOn(build, 'servedBuild').mockResolvedValue({ version: '2026.12.27+1111111', main: 'main-NEW11111.js' });
    const service = TestBed.inject(AppUpdateService);
    const chunkFailed = vi.spyOn(service, 'chunkFailed');
    service.start();
    const fixture = TestBed.createComponent(AppUpdatePromptComponent);
    const notice = () => {
        fixture.detectChanges();
        return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[role="status"]');
    };
    return { service, versionUpdates, unrecoverable, chunkFailed, reload, notice };
}

describe('AppUpdatePromptComponent', () => {
    afterEach(() => sessionStorage.clear());

    it('shows when the worker has a new version ready, with no failed chunk, and only its button reloads', async () => {
        const { versionUpdates, chunkFailed, reload, notice } = mount();
        expect(notice()).toBeNull();
        versionUpdates.next({
            type: 'VERSION_READY',
            currentVersion: { hash: 'old' },
            latestVersion: { hash: 'new' },
        });
        await vi.waitFor(() => expect(notice()).not.toBeNull());
        expect(notice()?.querySelector('.title')?.textContent).toBe(words['title']);
        expect(notice()?.querySelector('.description')?.textContent).toBe(words['description']);
        expect(chunkFailed).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();

        const [reloadNow] = Array.from(notice()?.querySelectorAll('button') ?? []);
        expect(reloadNow.textContent?.trim()).toBe(words['reload']);
        reloadNow.click();
        await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    });

    it('shows after a failed chunk on a dungeon floor, which holds the reload', async () => {
        const { service, reload, notice } = mount();
        service.reloadForStaleChunksWith({ held: () => true, save: async () => undefined });
        await service.chunkFailed();
        expect(notice()).not.toBeNull();
        expect(reload).not.toHaveBeenCalled();
    });

    it('shows after the worker says its cached build is unrecoverable', async () => {
        const { unrecoverable, reload, notice } = mount();
        unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
        await vi.waitFor(() => expect(notice()).not.toBeNull());
        expect(reload).not.toHaveBeenCalled();
    });
});
