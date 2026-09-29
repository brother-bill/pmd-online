import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { DojoSessionService } from '../../../../core/services/party/dojo-session.service';
import { WorldDirectoryService } from '../../../../core/services/world/world-directory.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { PartyDialogComponent } from './party-dialog.component';
import { environment } from '../../../../../environments/environment';

/**
 * "Play together": creating a party is a LOCAL act.
 *
 * The chat widget's Start Party button opens this dialog, and the Team Talk
 * probe used to walk it in a real browser to put the widget into its party
 * face without a second player: Create a party -> the code is on screen ->
 * Close. That walk is the whole of what this pins — `createParty` answers a
 * share code synchronously (peers arrive later or never), so the dialog shows
 * it as soon as the room has finished opening.
 */

/** Only the surface the dialog reads. */
class FakeSession {
    readonly shareCode = signal<string | null>(null);
    readonly isActive = signal(false);
    readonly unavailable = signal(false);
    readonly peers = signal<unknown[]>([]);
    readonly refusedFull = signal<string | null>(null);
    readonly maxPlayers = 8;
    readonly worldState = signal({ state: 'off' as const });
    readonly worldId = signal<string | null>(null);
    readonly worldRoster = signal<unknown[]>([]);

    async createParty(): Promise<string> {
        this.shareCode.set('QK7PW3');
        this.isActive.set(true);
        return 'QK7PW3';
    }

    async joinParty(): Promise<boolean> {
        return true;
    }

    async leaveParty(): Promise<void> {
        this.shareCode.set(null);
        this.isActive.set(false);
    }
}

async function setup() {
    const session = new FakeSession();
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [PartyDialogComponent],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: DojoSessionService, useValue: { listen: vi.fn(), refreshTickets: vi.fn() } },
            // The Zosma row's services; with no world configured it renders nothing.
            { provide: WorldDirectoryService, useValue: { load: async () => null } },
            { provide: PmdAuthService, useValue: { isSignedIn: () => false } },
            { provide: DialogRef, useValue: { close } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => false } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => new Subject(),
                },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PartyDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = (name: string) =>
        Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
            b => (b.textContent ?? '').trim() === name,
        );
    return { fixture, root, session, close, button };
}

afterEach(() => TestBed.resetTestingModule());

describe('PartyDialogComponent — Create a party', () => {
    it('offers Create a party while there is no session', async () => {
        const ui = await setup();
        expect(ui.button('Create a party')).toBeDefined();
        expect(ui.root.textContent).not.toContain('Party code:');
    });

    it('shows the share code the moment the party is created', async () => {
        const ui = await setup();
        ui.button('Create a party')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();

        expect(ui.session.isActive()).toBe(true);
        expect(ui.root.querySelector('.code-row')?.textContent).toContain('Party code:');
        expect(ui.root.querySelector('.code')?.textContent).toBe('QK7PW3');
        expect(ui.button('Create a party')).toBeUndefined();
    });

    it('closes from its own Close button', async () => {
        const ui = await setup();
        ui.button('Close')!.click();
        expect(ui.close).toHaveBeenCalledTimes(1);
    });
});

describe('PartyDialogComponent — a full party', () => {
    it('replaces the join notice with the keyed full-party message', async () => {
        const ui = await setup();
        ui.fixture.componentInstance['joinCode'].set('QK7PW3');
        ui.button('Join')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.notice')?.textContent).toContain('Joined party QK7PW3');

        // The refusal lands after `joinParty` resolved; the session has left.
        ui.session.refusedFull.set('QK7PW3');
        ui.fixture.detectChanges();

        const notices = ui.root.querySelectorAll('.notice');
        expect(notices).toHaveLength(1);
        expect(notices[0].getAttribute('role')).toBe('alert');
        expect(notices[0].textContent).toContain('story.party.full {"code":"QK7PW3","max":8}');
        expect(ui.button('Join')).toBeDefined();
    });
});

/**
 * The Zosma row (doc 50 §7.3) heads the Party tab and leaves the party
 * section exactly as it was: a player can be in the world, a party, or both.
 */
describe('PartyDialogComponent — the Zosma row', () => {
    const worldUrl = environment.worldUrl;
    afterEach(() => {
        environment.worldUrl = worldUrl;
    });

    it('is absent with no world configured', async () => {
        const ui = await setup();
        expect(ui.root.querySelector('.zosma')).toBeNull();
    });

    it('sits above the party section, which is unchanged beneath it', async () => {
        environment.worldUrl = 'wss://world.test';
        const ui = await setup();
        const row = ui.root.querySelector('.zosma');
        expect(row?.textContent).toContain('story.zosma.row.signed-out');
        const create = ui.button('Create a party')!;
        expect(row!.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(ui.button('Join')).toBeDefined();
    });
});
