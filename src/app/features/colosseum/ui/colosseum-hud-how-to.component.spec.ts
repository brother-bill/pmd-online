import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHudActions, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { HANDBOOK } from '../../../core/services/handbook/handbook';
import { JOURNAL_DIALOG_LOADER, provideHandbook } from '../../wiki/services/journal/journal.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The top bar's How to play (doc 64 §10.6): the wiki's Colosseum section in
 * the Journal dialog. The dialog has to take the pad and the keys from the
 * HUD's own input claim while it is up, a bout playing waits for it, and
 * closing it puts focus back on the button.
 */

const SIDE = { standing: 3, total: 3, hp: 90, maxHp: 90 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 4, turnLimit: 40, backed: 'red', red: SIDE, blue: SIDE, speed: 1, exhibition: false };

/** The Journal's stand-in: a dialog with its Close, the frame's X in the real one. */
@Component({
    selector: 'app-fake-journal',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<button type="button" data-pmd-frame-close (click)="ref.close()">Close</button>`,
})
class FakeJournalComponent {
    protected readonly ref = inject(DialogRef);
}

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function mount(providers: unknown[]): {
    fixture: ComponentFixture<ColosseumHudComponent>;
    store: ColosseumHudStore;
    asked: boolean[];
    root: HTMLElement;
} {
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            {
                provide: ColosseumRunService,
                useValue: {
                    receipt: signal(null), money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'open', refusal: () => null,
                    gateOpen: () => true, dailyStatus: () => 'open', dailyToday: () => null, dailyLatest: () => null, dailyBest: () => null,
                },
            },
            ...(providers as never[]),
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    const asked: boolean[] = [];
    store.bind({
        setPaused: (paused: boolean) => {
            asked.push(paused);
            store.setPaused(paused);
        },
    } as Partial<ColosseumHudActions> as ColosseumHudActions);
    store.setStage('watching');
    store.setWatch(WATCH);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    return { fixture, store, asked, root: fixture.nativeElement as HTMLElement };
}

const howTo = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid=colosseum-how-to]')!;

describe('ColosseumHudComponent — How to play', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('opens the Colosseum section, pauses the bout without stealing focus, and hands focus back', async () => {
        let finish = (): void => undefined;
        const openJournal = vi.fn(() => new Promise<void>(resolve => (finish = resolve)));
        const { fixture, asked, root } = mount([{ provide: HANDBOOK, useValue: { openJournal } }]);
        expect(howTo(root).textContent?.trim()).toBe('How to play');
        expect(howTo(root).classList).toContain('lib-game-btn');

        howTo(root).focus();
        howTo(root).click();
        fixture.detectChanges();
        expect(openJournal).toHaveBeenCalledWith('colosseum');
        expect(asked).toEqual([true]);
        expect(howTo(root).getAttribute('aria-expanded')).toBe('true');
        // The PAUSED card shows, but its Resume does not take focus from under the manual.
        expect(root.querySelector('[data-testid=colosseum-paused]')).not.toBeNull();
        expect(document.activeElement).not.toBe(root.querySelector('[data-testid=colosseum-resume]'));

        // A second press while it is up opens nothing more.
        howTo(root).click();
        expect(openJournal).toHaveBeenCalledTimes(1);

        (document.activeElement as HTMLElement | null)?.blur();
        finish();
        await settle();
        fixture.detectChanges();
        expect(document.activeElement).toBe(howTo(root));
        expect(howTo(root).getAttribute('aria-expanded')).toBe('false');
        // The bout stays paused for the player to resume.
        expect(asked).toEqual([true]);
    });

    it('between bouts it opens the manual and pauses nothing', async () => {
        const openJournal = vi.fn(() => Promise.resolve());
        const { fixture, store, asked, root } = mount([{ provide: HANDBOOK, useValue: { openJournal } }]);
        store.setStage('placing');
        fixture.detectChanges();
        howTo(root).click();
        await settle();
        expect(openJournal).toHaveBeenCalledWith('colosseum');
        expect(asked).toEqual([]);
    });

    it('the Journal dialog takes input over the HUD’s claim, and Escape closes only it', async () => {
        const owner = { scene: { key: 'Colosseum' }, events: { on: () => undefined, off: () => undefined } };
        const { fixture, store, root } = mount([
            { provide: SceneService, useValue: { getCurrentScene: () => owner, currentScene: signal(owner) } },
            provideHandbook(),
            { provide: JOURNAL_DIALOG_LOADER, useValue: () => Promise.resolve({ JournalDialogComponent: FakeJournalComponent }) },
        ]);
        const dialogs = TestBed.inject(DialogService);
        store.setStage('placing');
        fixture.detectChanges();
        // Before: the HUD's claim is what the pad and the arrows drive.
        expect(dialogs.drivesInput(howTo(root))).toBe(true);

        howTo(root).focus();
        howTo(root).click();
        await settle();
        fixture.detectChanges();
        const close = document.querySelector<HTMLElement>('[data-pmd-frame-close]')!;
        expect(close).not.toBeNull();
        expect(dialogs.hasOpenDialogs()).toBe(true);
        // The dialog opened after the claim, so it is on top: the HUD under it is inert.
        expect(dialogs.drivesInput(close)).toBe(true);
        expect(dialogs.drivesInput(howTo(root))).toBe(false);
        expect(document.activeElement).toBe(close);

        // The HUD's own keys stand down while it is up.
        close.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true }));
        expect(store.panel()).toBeNull();

        const escape = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true });
        close.dispatchEvent(escape);
        await settle();
        fixture.detectChanges();
        expect(dialogs.hasOpenDialogs()).toBe(false);
        // Handled, so the arena's own Escape (leave) never sees it: Phaser drops a prevented key.
        expect(escape.defaultPrevented).toBe(true);
        expect(store.panel()).toBeNull();
        expect(document.activeElement).toBe(howTo(root));
        expect(dialogs.drivesInput(howTo(root))).toBe(true);
    });
});
