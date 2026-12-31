import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmDialogComponent } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { BALANCE } from '../../../shared/config/balance.config';
import { allyRevivePrompt } from '../../../features/dungeon/scenes/ally-revive-prompt';
import { DialogService } from './dialog.service';
import { enInstant } from '../../../../testing/en-pack';

/**
 * A yes/no prompt that opens in the middle of play cannot be answered by the
 * input that was already in flight (owner 2026-09-23).
 *
 * The partner fainted, the game asked whether to spend a Reviver Seed, and
 * the seed was gone before the question had been read: focus opened on "Use
 * the seed", and the attack button — the pad's A, Enter, Space — is the
 * dialog's confirm too. These are that sequence through the real
 * `DialogService.confirm` and the real prompt the dungeon opens
 * (`allyRevivePrompt`). The arithmetic is `confirm-grace.spec.ts`.
 *
 * The pad action names are the service's own; emitting them is what
 * LibGamepadService's poll loop does, auto-repeat included — a held button
 * re-emits "down" on a timer, which is exactly the press being refused.
 */

const CONFIRM = 'pmdDialogConfirm';
const GRACE = BALANCE.confirmGraceMs;
const OPENED = 50_000;

describe('DialogService.confirm — safe default and input grace', () => {
    const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let service: DialogService;
    let now = OPENED;
    const restore: (() => void)[] = [];

    /**
     * jsdom lays nothing out, so the CDK's focus trap reads every button as
     * invisible and focuses the container instead — the spec would pass
     * "Save it has focus" vacuously false. One pixel of width is all its
     * visibility test asks for. Restored after: a prototype patch is
     * worker-wide, and specs share workers.
     */
    function giveElementsGeometry(): void {
        const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
            configurable: true,
            get: () => 1,
        });
        restore.push(() => {
            if (original) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', original);
        });
    }

    function pad(type: 'down' | 'up'): void {
        buttons.next({ action: CONFIRM, type });
    }

    function key(type: 'keydown' | 'keyup', k: string, repeat = false): KeyboardEvent {
        const event = new KeyboardEvent(type, { key: k, repeat, bubbles: true, cancelable: true });
        (document.activeElement ?? document.body).dispatchEvent(event);
        return event;
    }

    function buttonsInPane(): HTMLButtonElement[] {
        return Array.from(
            document.querySelectorAll<HTMLButtonElement>('cdk-dialog-container button'),
        );
    }

    /** Open the dungeon's revive prompt and let the focus trap run. */
    async function openRevivePrompt(): Promise<{ answer: Promise<boolean> }> {
        const answer = service.confirm(allyRevivePrompt('Bulbasaur', enInstant));
        await settle();
        return { answer };
    }

    async function settle(): Promise<void> {
        TestBed.tick();
        await new Promise(resolve => setTimeout(resolve, 0));
        TestBed.tick();
    }

    beforeEach(() => {
        now = OPENED;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => buttons.asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                // A dialog opened without disableClose draws the frame's X.
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
        service = TestBed.inject(DialogService);
        giveElementsGeometry();
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
        while (restore.length) restore.pop()!();
        vi.restoreAllMocks();
    });

    it('opens the revive prompt on "Save it", both answers still there in reading order', async () => {
        await openRevivePrompt();

        const [use, save] = buttonsInPane();
        expect(use.textContent?.trim()).toBe('Use the seed');
        expect(save.textContent?.trim()).toBe('Save it');
        expect(document.activeElement).toBe(save);
        // A question that must be answered, announced as one, with the
        // question as its name — unchanged by where focus starts.
        const container = document.querySelector('cdk-dialog-container')!;
        expect(container.getAttribute('role')).toBe('alertdialog');
    });

    it('still opens an ordinary prompt on its confirm button', async () => {
        void service.confirm({ title: 'Go down?', body: 'A hidden staircase.' });
        await settle();
        expect(document.activeElement).toBe(buttonsInPane()[0]);
    });

    it('ignores the pad A pressed inside the grace window', async () => {
        const { answer } = await openRevivePrompt();
        buttonsInPane()[0].focus(); // the worst case: focus on "Use the seed"
        const resolved = vi.fn();
        void answer.then(resolved);

        now = OPENED + GRACE - 1;
        pad('down');
        pad('up');
        await settle();
        expect(resolved).not.toHaveBeenCalled();

        now = OPENED + GRACE + 50;
        pad('down');
        await expect(answer).resolves.toBe(true);
    });

    it('ignores an A held from the fight, and answers the fresh press after it', async () => {
        // The attack press: A is down before the prompt exists.
        pad('down');
        const { answer } = await openRevivePrompt();
        const resolved = vi.fn();
        void answer.then(resolved);

        // LibGamepadService's auto-repeat, well past the grace window.
        now = OPENED + GRACE * 3;
        pad('down');
        pad('down');
        await settle();
        expect(resolved).not.toHaveBeenCalled();

        // Let go, press again: that one is the player's — and it lands on
        // the safe answer, because that is where focus opened.
        pad('up');
        pad('down');
        await expect(answer).resolves.toBe(false);
    });

    it('refuses Enter held from the fight (auto-repeat) and one pressed too soon', async () => {
        await openRevivePrompt();
        buttonsInPane()[0].focus();

        // Pressed the instant the panel appeared: a mash aimed at the fight.
        now = OPENED + 10;
        expect(key('keydown', 'Enter').defaultPrevented).toBe(true);

        // Still held long after: the OS repeats it, and a repeat is never new.
        now = OPENED + GRACE * 3;
        expect(key('keydown', 'Enter', true).defaultPrevented).toBe(true);

        // Let go and pressed again: the player's answer.
        expect(key('keydown', 'Enter').defaultPrevented).toBe(false);
    });

    it('refuses the keyup of a Space that went down before the prompt (Space clicks on keyup)', async () => {
        await openRevivePrompt();
        buttonsInPane()[0].focus();
        now = OPENED + GRACE * 3;

        expect(key('keyup', ' ').defaultPrevented).toBe(true);

        expect(key('keydown', ' ').defaultPrevented).toBe(false);
        expect(key('keyup', ' ').defaultPrevented).toBe(false);
    });

    it('leaves every other key alone — Tab and the arrows still move between the answers', async () => {
        await openRevivePrompt();
        now = OPENED + 1;
        expect(key('keydown', 'Tab').defaultPrevented).toBe(false);
    });

    it('does not gate a dialog that is not a prompt', async () => {
        service.open(ConfirmDialogComponent, { data: { title: 'Soon', body: 'Not yet.' } });
        await settle();
        buttonsInPane()[0].focus();
        now = OPENED + 1;
        expect(key('keydown', 'Enter').defaultPrevented).toBe(false);
        expect(key('keydown', 'Enter', true).defaultPrevented).toBe(false);
    });
});
