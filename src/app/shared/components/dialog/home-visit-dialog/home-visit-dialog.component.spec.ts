import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HomeService } from '../../../../core/services/home/home.service';
import { HomeVisitStore } from '../../../../core/services/home/home-visit.store';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { HomeVisitDialogComponent } from './home-visit-dialog.component';

/**
 * UI audit 2026-09-11 #2: the road sign was the one dialog left writing
 * `role="dialog"` onto its frame, so a screen reader met a nameless modal
 * wrapping a second, nested dialog. The name belongs on the CDK container
 * (via the frame's `label`), and there must be exactly one dialog role.
 */
describe('home-visit dialog accessible name', () => {
    let pad: Subject<{ type: string; action: string }>;

    async function settle(): Promise<void> {
        for (let i = 0; i < 8; i++) await Promise.resolve();
        TestBed.inject(ApplicationRef).tick();
    }

    beforeEach(async () => {
        pad = new Subject();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: HomeService,
                    useValue: {
                        lastDirectory: signal(null),
                        friendsAvailable: false,
                        directory: async () => ({ source: 'local', entries: [] }),
                        visibility: async () => 'private',
                        setVisibility: async () => undefined,
                    },
                },
                { provide: HomeVisitStore, useValue: { visit: signal(null) } },
                { provide: PartySessionService, useValue: { peers: signal([]), selfId: 'me' } },
                { provide: PmdAuthService, useValue: { isSignedIn: signal(false) } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad },
                },
            ],
        });
        TestBed.inject(DialogService).open(HomeVisitDialogComponent);
        await settle();
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        pad.complete();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('exposes exactly one dialog role, and it carries the name', () => {
        const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
        expect(dialogs).toHaveLength(1);
        const container = document.querySelector('cdk-dialog-container');
        expect(dialogs[0]).toBe(container);
        expect(container!.getAttribute('aria-label')).toBe('story.home.visit.title');
    });

    it('leaves no label stranded on the frame inside the container', () => {
        const frame = document.querySelector('app-pmd-dialog-frame')!;
        expect(frame.hasAttribute('role')).toBe(false);
        expect(frame.hasAttribute('aria-label')).toBe(false);
    });
});
