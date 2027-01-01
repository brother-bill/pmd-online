import { Component, signal } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslateModule } from '@ngx-translate/core';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { Subject } from 'rxjs';

import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { MenuOverlayComponent } from '../../../shared/components/menu/menu-overlay/menu-overlay.component';
import { BALANCE } from '../../../shared/config/balance.config';
import { DatabaseService } from '../database/database.service';
import { SaveDatabaseClosedService } from '../database/save-database-closed';
import { SaveDatabaseFailureHostService } from '../database/save-database-failure-host.service';
import { SaveDatabaseOpenError } from '../database/open-save-database';
import { DialogService } from '../dialog/dialog.service';
import { SaveQuestionLayer } from '../dialog/save-question-layer';
import { MenuControllerService } from '../menu/menu-controller.service';
import { TouchDeviceService } from '../touch-device/touch-device.service';
import { SaveConflictHostService } from './save-conflict-host.service';
import { SyncService } from './sync.service';
import type { ForeignSaveOffer, SaveConflict } from './sync.service';

/**
 * A question about the save is the top layer and has the focus, whatever
 * opens after it (ticket from #8379).
 *
 * On a phone held upright the main menu is a sheet in a CDK overlay of its
 * own, and overlays paint in the order they opened: a save question raised
 * while the menu was still loading was covered by the menu's rows, and its
 * answers could not be tapped. The real host, menu and dialogs run here.
 * jsdom has no Popover API, so `popovers()` stands one in for the browsers
 * that have it, and the plain runs are the ones that do not (iOS 16).
 */

function blob(teamName: string): PmdSaveBlob {
    const updatedAt = '2026-12-01T10:00:00.000Z';
    return {
        profile: { id: 'profile', teamName, money: 120, rankPoints: 0, storyFlags: {}, updatedAt },
        roster: [],
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt },
        missions: [],
        savedAt: updatedAt,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

const CONFLICT: SaveConflict = {
    server: blob('Team Cloud'),
    local: blob('Team Device'),
    deviceKept: true,
    localPlayedAt: '2026-12-01T10:00:00.000Z',
};
const FOREIGN: ForeignSaveOffer = { local: blob('Team Elsewhere'), kept: true };

@Component({
    standalone: true,
    template: `<button type="button" class="late-one">one</button><button type="button" class="late-two">two</button>`,
})
class LateDialogComponent {}

const settle = async () => {
    for (let i = 0; i < 3; i++) {
        TestBed.tick();
        await new Promise<void>(resolve => setTimeout(resolve));
    }
};

describe('a save question stays on top', () => {
    const conflict = signal<SaveConflict | null>(null);
    const foreign = signal<ForeignSaveOffer | null>(null);
    const openFailure = signal<SaveDatabaseOpenError | null>(null);
    const closedState = signal<'open' | 'closed'>('open');
    const portrait = signal(true);
    const answers: string[] = [];
    let pad: Subject<{ action: string; type: 'down' | 'up' }>;
    let dialogs: DialogService;
    let undoVisible: () => void;

    /** The top layer as a browser keeps it: shown last is painted last, and hiding or removing leaves it. */
    function popovers(): void {
        const layer: HTMLElement[] = [];
        const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
        const leave = (host: HTMLElement) => {
            if (layer.includes(host)) layer.splice(layer.indexOf(host), 1);
        };
        proto['showPopover'] = function (this: HTMLElement) {
            if (layer.includes(this)) throw new DOMException('already open', 'InvalidStateError');
            layer.push(this);
        };
        proto['hidePopover'] = function (this: HTMLElement) {
            leave(this);
            if (this.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
        };
        // A node taken out of the page, or moved in it, leaves the top layer.
        const before = Element.prototype.before;
        Element.prototype.before = function (this: Element, ...nodes: (Node | string)[]) {
            for (const node of nodes) if (node instanceof HTMLElement) leave(node);
            before.apply(this, nodes);
        };
        topLayer = () => layer.filter(host => host.isConnected);
        undoPopovers = () => {
            delete proto['showPopover'];
            delete proto['hidePopover'];
            Element.prototype.before = before;
        };
    }
    let topLayer: (() => HTMLElement[]) | null = null;
    let undoPopovers: (() => void) | null = null;

    const hosts = () => [...document.querySelectorAll<HTMLElement>('.cdk-overlay-container > :not(.cdk-overlay-backdrop)')];
    /** What is painted last. */
    const top = () => (topLayer?.() ?? hosts()).at(-1);
    const expectOnTop = (selector: string) => {
        expect(top()?.querySelector(selector), `${selector} is not the top layer`).toBeTruthy();
        // Full screen puts the open popovers back in document order.
        expect(hosts().at(-1)).toBe(top());
        expect(top()?.contains(document.activeElement), 'the question does not have the focus').toBe(true);
    };
    const buttonsIn = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(`${selector} button.action`)];
    const press = (action: string) => {
        pad.next({ action, type: 'down' });
        pad.next({ action, type: 'up' });
    };
    /** Past the moment a question that has just come up takes no answer. */
    const readTheQuestion = () => {
        const later = Date.now() + BALANCE.confirmGraceMs;
        vi.spyOn(Date, 'now').mockReturnValue(later);
    };
    /** The main menu arrives, as it does once its scene has loaded. */
    const openMenu = async () => {
        const fixture = TestBed.createComponent(MenuOverlayComponent);
        TestBed.inject(MenuControllerService).openMenu([
            { label: 'Play', description: 'Start', action: () => answers.push('play') },
            { label: 'Settings', description: 'Tune', action: () => answers.push('settings') },
        ]);
        fixture.detectChanges();
        await settle();
        fixture.detectChanges();
        expect(document.querySelector('.pmd-band-sheet-pane .menu-sheet') !== null).toBe(portrait());
        return fixture;
    };

    beforeEach(() => {
        undoVisible = makeElementsVisible();
        conflict.set(null);
        foreign.set(null);
        openFailure.set(null);
        closedState.set('open');
        portrait.set(true);
        answers.length = 0;
        pad = new Subject();
        const answer = (name: string, offer: typeof conflict | typeof foreign) => () => {
            answers.push(name);
            offer.set(null);
            return Promise.resolve(true);
        };
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [
                {
                    provide: SyncService,
                    useValue: {
                        conflict,
                        foreignSave: foreign,
                        keepServerSave: answer('cloud', conflict),
                        keepLocalSave: answer('device', conflict),
                        adoptForeignSave: answer('adopt', foreign),
                        startNewSave: answer('new', foreign),
                    },
                },
                { provide: DatabaseService, useValue: { openFailure } },
                { provide: SaveDatabaseClosedService, useValue: { state: closedState, closedAt: signal(1) } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        armConfirmGrace: () => undefined,
                        buttonEvents: () => pad.asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TouchDeviceService, useValue: { isTouchDevice: portrait, isPortraitTouch: portrait } },
            ],
        });
        dialogs = TestBed.inject(DialogService);
        TestBed.inject(SaveConflictHostService).installHost();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        conflict.set(null);
        foreign.set(null);
        dialogs.closeAll();
        TestBed.inject(MenuControllerService).clear();
        TestBed.resetTestingModule();
        undoPopovers?.();
        undoPopovers = topLayer = null;
        undoVisible();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    const QUESTIONS = [
        ['the save conflict', 'app-save-conflict-dialog', () => conflict.set(CONFLICT), ['cloud', 'device']],
        ['another account’s save', 'app-foreign-save-dialog', () => foreign.set(FOREIGN), ['adopt', 'new']],
        ['the guest’s save', 'app-foreign-save-dialog', () => foreign.set({ ...FOREIGN, guest: true }), ['adopt', 'new']],
    ] as const;

    describe.each([
        ['popovers', popovers],
        ['no Popover API', () => undefined],
    ])('%s', (_api, install) => {
        beforeEach(() => install());

        it.each(QUESTIONS)('%s, asked before the upright phone’s menu loaded', async (_name, selector, ask, outcomes) => {
            ask();
            await settle();
            const fixture = await openMenu();
            expectOnTop(selector);

            // The pad walks and presses the question's own answers, not the menu's rows.
            const [first, second] = buttonsIn(selector);
            first.focus();
            press('pmdDialogDown');
            expect(document.activeElement).toBe(second);
            readTheQuestion();
            press('pmdDialogConfirm');
            await settle();
            expect(answers).toEqual([outcomes[1]]);

            // Answered: the menu has the focus it gave way to.
            await settle();
            fixture.detectChanges();
            await settle();
            expect(document.activeElement?.closest('.menu-sheet'), 'the menu has no focus').not.toBeNull();
            fixture.destroy();
        });

        it('and the phone turned upright under it', async () => {
            portrait.set(false);
            const fixture = await openMenu();
            conflict.set(CONFLICT);
            await settle();
            portrait.set(true);
            fixture.detectChanges();
            await settle();
            expect(document.querySelector('.pmd-band-sheet-pane')).not.toBeNull();
            expectOnTop('app-save-conflict-dialog');
            fixture.destroy();
        });

        it('a dialog opened after it waits underneath, and gets the focus once it is answered', async () => {
            conflict.set(CONFLICT);
            await settle();
            const late = dialogs.open(LateDialogComponent);
            await settle();
            expectOnTop('app-save-conflict-dialog');

            // B and Escape are the question's, and close nothing under it.
            const closed = vi.fn();
            late.closed.subscribe(closed);
            press('pmdDialogCancel');
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
            expect(closed).not.toHaveBeenCalled();
            expect(dialogs.drivesInput(document.querySelector('.late-one'))).toBe(false);

            buttonsIn('app-save-conflict-dialog')[0].click();
            await settle();
            expect(answers).toEqual(['cloud']);
            expect((document.activeElement as HTMLElement).className).toBe('late-one');
            press('pmdDialogDown');
            expect((document.activeElement as HTMLElement).className).toBe('late-two');
            press('pmdDialogCancel');
            expect(closed).toHaveBeenCalledTimes(1);
        });
    });

    it('focus that lands anywhere else comes back to the answer it was on', async () => {
        const outside = document.body.appendChild(document.createElement('button'));
        conflict.set(CONFLICT);
        await settle();
        const second = buttonsIn('app-save-conflict-dialog')[1];
        second.focus();
        outside.focus();
        expect(document.activeElement).toBe(second);

        second.click();
        await settle();
        outside.focus();
        expect(document.activeElement, 'nothing is held once it is answered').toBe(outside);
        outside.remove();
    });

    it('gives the focus back to what had it before the question, in a dialog or not', async () => {
        const before = document.body.appendChild(document.createElement('button'));
        before.focus();
        conflict.set(CONFLICT);
        await settle();
        buttonsIn('app-save-conflict-dialog')[1].click();
        await settle();
        expect(document.activeElement).toBe(before);

        dialogs.open(LateDialogComponent);
        await settle();
        const second = document.querySelector<HTMLElement>('.late-two')!;
        second.focus();
        conflict.set(CONFLICT);
        await settle();
        buttonsIn('app-save-conflict-dialog')[1].click();
        await settle();
        expect(document.activeElement).toBe(second);
        before.remove();
    });

    it('a surface that claims the pad after it does not take it', async () => {
        conflict.set(CONFLICT);
        await settle();
        const panel = document.body.appendChild(document.createElement('div'));
        const cancel = vi.fn();
        const release = dialogs.claimInput({ element: panel, cancel });
        press('pmdDialogCancel');
        expect(cancel).not.toHaveBeenCalled();
        expect(dialogs.inputPane()?.querySelector('app-save-conflict-dialog')).toBeTruthy();
        release();
        panel.remove();
    });

    it('the save that would not open, and the one that closed, are the same kind of question', async () => {
        const open = vi.spyOn(dialogs, 'open').mockReturnValue({ closed: new Subject() } as unknown as DialogRef<unknown, unknown>);
        TestBed.inject(SaveDatabaseFailureHostService).installHost();
        closedState.set('closed');
        TestBed.tick();
        openFailure.set(new SaveDatabaseOpenError('DM4', 'pmdProfile', 'x'));
        TestBed.tick();
        expect(open.mock.calls.map(call => call[2]?.saveQuestion)).toEqual([true, true]);
    });

    it('holds nothing once every question is answered', async () => {
        conflict.set(CONFLICT);
        await settle();
        const layer = TestBed.inject(SaveQuestionLayer);
        expect(layer.count).toBe(1);
        conflict.set(null);
        await settle();
        expect(layer.count).toBe(0);
    });
});
