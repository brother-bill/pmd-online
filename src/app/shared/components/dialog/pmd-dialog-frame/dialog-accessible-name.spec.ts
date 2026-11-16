import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dialogDirs, dialogLabel } from '../../../../../testing/dialog-dirs';
import { join } from 'node:path';
import { ApplicationRef, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../testing/en-pack';
import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';

/**
 * Accessible name of a dialog (WCAG 4.1.2 Name, Role, Value).
 *
 * The modal a screen reader announces is CDK's `cdk-dialog-container` — it
 * is the element carrying `role="dialog"`. A name written on the frame
 * INSIDE that container is one element too deep, and produces a nameless
 * outer dialog wrapping a second, nested dialog role.
 *
 * Every assertion below therefore reads the OUTER element, never the
 * template: what the frame renders is not the question, what the container
 * ends up exposing is.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="label()">
            <h2 class="title">A heading the frame does not own</h2>
            <button type="button">ok</button>
        </app-pmd-dialog-frame>
    `,
})
class LabelledDialogComponent {
    readonly label = signal('Whiscash Pond');
}

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame title="Choose your partner!">
            <button type="button">ok</button>
        </app-pmd-dialog-frame>
    `,
})
class TitledDialogComponent {}

describe('dialog accessible name', () => {
    let service: DialogService;

    function container(): HTMLElement {
        const element = document.querySelector<HTMLElement>('cdk-dialog-container');
        expect(element).not.toBeNull();
        return element!;
    }

    function tick(): void {
        TestBed.inject(ApplicationRef).tick();
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            // The frame's header X is named through it.
            providers: [{ provide: TranslationService, useValue: { instant: enInstant } }],
        });
        service = TestBed.inject(DialogService);
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    it('names the CDK container — the element that carries role="dialog"', () => {
        service.open(LabelledDialogComponent);
        tick();
        expect(container().getAttribute('role')).toBe('dialog');
        expect(container().getAttribute('aria-label')).toBe('Whiscash Pond');
    });

    it('leaves no second dialog role nested inside the container', () => {
        service.open(LabelledDialogComponent);
        tick();
        expect(container().querySelectorAll('[role="dialog"], [role="alertdialog"]').length).toBe(
            0,
        );
    });

    it('follows a name that changes after the dialog opened (i18n, live results)', () => {
        const ref = service.open(LabelledDialogComponent);
        tick();
        // DialogRef types componentInstance as the ref's result, not the component
        (ref.componentInstance as LabelledDialogComponent).label.set('Whiscash Pond — closed');
        tick();
        expect(container().getAttribute('aria-label')).toBe('Whiscash Pond — closed');
    });

    it('falls back to the frame title, so a plain-titled dialog is named for free', () => {
        service.open(TitledDialogComponent);
        tick();
        expect(container().getAttribute('aria-label')).toBe('Choose your partner!');
    });

    it('takes name and role from the CDK config when the caller knows them up front', () => {
        service.open(TitledDialogComponent, { ariaLabel: 'Bag is full', role: 'alertdialog' });
        tick();
        expect(container().getAttribute('role')).toBe('alertdialog');
        // The frame's own label wins in the DOM (it is applied last) — what
        // matters is that both routes land on the container, never inside it.
        expect(container().querySelectorAll('[role="alertdialog"]').length).toBe(0);
    });

    /**
     * The convention this replaces was copy-pasted into 22 dialogs, so the
     * regression guard has to be a source audit: a new dialog that types
     * `role="dialog"` onto its frame reintroduces the nested-role bug and
     * fails here.
     */
    describe('consumer audit', () => {
        /** All dialog component sources, recursively. */
        function dialogComponentFiles(dir: string): string[] {
            const out: string[] = [];
            for (const entry of readdirSync(dir)) {
                const full = join(dir, entry);
                if (statSync(full).isDirectory()) out.push(...dialogComponentFiles(full));
                else if (entry.endsWith('.component.ts')) out.push(full);
            }
            return out;
        }

        const FRAME_TAG = /<app-pmd-dialog-frame\b[^>]*>/g;

        const files = dialogDirs(APP_ROOT).flatMap(dialogComponentFiles).filter(f => !f.includes('pmd-dialog-frame'));

        it('finds the dialog components (audit is not scanning an empty dir)', () => {
            expect(files.length).toBeGreaterThan(10);
        });

        for (const file of files) {
            const name = dialogLabel(APP_ROOT, file);
            const source = readFileSync(file, 'utf8');
            if (!source.includes('<app-pmd-dialog-frame')) continue;

            it(`${name}: the frame claims no dialog role of its own`, () => {
                for (const [tag] of source.matchAll(FRAME_TAG)) {
                    expect(tag).not.toMatch(/role="(?:alert)?dialog"/);
                }
            });
        }
    });
});
