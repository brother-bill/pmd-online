import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import type Phaser from 'phaser';
import type { PlayerNotice } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import type { SaveCorrection } from '../../../core/services/sync/save-correction';
import { SyncService } from '../../../core/services/sync/sync.service';
import { Scenes } from '../../../shared/enums/scenes';
import type { PlayerStanding } from '../lib/restriction';
import { PlayerNoticeDialogComponent, type PlayerNoticeDialogData } from '../ui/dialog/player-notice-dialog/player-notice-dialog.component';
import { SaveCorrectionDialogComponent } from '../ui/dialog/save-correction-dialog/save-correction-dialog.component';
import { PlayerNoticesHostService } from './player-notices-host.service';
import { PlayerNoticesService } from './player-notices.service';

const NOTE_ID = '11111111-1111-4111-8111-111111111111';
const WARNING_ID = '22222222-2222-4222-8222-222222222222';
const BAN_ID = '33333333-3333-4333-8333-333333333333';

function playerNotice(over: Partial<PlayerNotice> = {}): PlayerNotice {
    return {
        id: NOTE_ID,
        level: 'note',
        createdAt: '2026-12-10T10:00:00.000Z',
        summary: 'Thanks for the report.',
        changes: [],
        mustAcknowledge: false,
        acknowledgedAt: null,
        ...over,
    };
}

const WARNING = playerNotice({ id: WARNING_ID, level: 'warning', mustAcknowledge: true });

interface Opened {
    readonly component: unknown;
    readonly config: { role?: string; disableClose?: boolean; data?: unknown };
    readonly closed: Subject<unknown>;
}

describe('PlayerNoticesHostService', () => {
    let opened: Opened[];
    const standing = signal<PlayerStanding | null>(null);
    const putOff = signal<ReadonlySet<string>>(new Set());
    const explainAsked = signal(0);
    const restrictionAsked = signal(0);
    const correction = signal<SaveCorrection | null>(null);
    const acknowledge = vi.fn(async () => true);
    const putOffNotice = vi.fn((id: string) => putOff.update(ids => new Set([...ids, id])));
    const dismissSaveCorrection = vi.fn(() => correction.set(null));

    function host(): PlayerNoticesHostService {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: DialogService,
                    useValue: {
                        open: (component: unknown, config: Opened['config']) => {
                            const closed = new Subject<unknown>();
                            opened.push({ component, config, closed });
                            return { closed };
                        },
                    },
                },
                {
                    provide: PlayerNoticesService,
                    useValue: {
                        start: vi.fn(),
                        standing,
                        pending: computed(() => (standing()?.notices ?? []).filter(n => n.acknowledgedAt === null)),
                        putOff,
                        explainAsked,
                        restrictionAsked,
                        acknowledge,
                        putOffNotice,
                    },
                },
                { provide: SyncService, useValue: { saveCorrection: correction, dismissSaveCorrection } },
                { provide: PmdAuthService, useValue: { user: () => ({ id: 7 }) } },
            ],
        });
        const service = TestBed.inject(PlayerNoticesHostService);
        service.installHost();
        return service;
    }

    function enter(key: string): void {
        TestBed.inject(SceneService).setCurrentScene({ scene: { key } } as unknown as Phaser.Scene);
        TestBed.tick();
    }

    function close(index: number, result?: unknown): void {
        opened[index].closed.next(result);
        opened[index].closed.complete();
        TestBed.tick();
    }

    function withNotices(...notices: PlayerNotice[]): void {
        standing.set({ consent: null, currentConsentVersion: 1, notices, ban: null, appealUrl: null });
    }

    beforeEach(() => {
        opened = [];
        standing.set(null);
        putOff.set(new Set());
        explainAsked.set(0);
        restrictionAsked.set(0);
        correction.set(null);
        acknowledge.mockClear();
        putOffNotice.mockClear();
        dismissSaveCorrection.mockClear();
    });

    it('waits until the game is past the title', () => {
        withNotices(playerNotice());
        host();
        enter(Scenes.Title);
        expect(opened).toHaveLength(0);

        enter(Scenes.HubWorld);
        expect(opened).toHaveLength(1);
        expect(opened[0].component).toBe(PlayerNoticeDialogComponent);
    });

    it('a dismissible notice closes freely and is acknowledged on close', () => {
        withNotices(playerNotice());
        host();
        enter(Scenes.HubWorld);
        expect(opened[0].config.disableClose).toBe(false);
        expect((opened[0].config.data as PlayerNoticeDialogData).acknowledge).toBeNull();

        close(0);
        expect(putOffNotice).toHaveBeenCalledWith(NOTE_ID);
        expect(acknowledge).toHaveBeenCalledWith(NOTE_ID);
        expect(opened).toHaveLength(1);
    });

    it('a must-acknowledge notice cannot be dismissed, and its action acknowledges', async () => {
        withNotices(WARNING);
        host();
        enter(Scenes.HubWorld);
        const { config } = opened[0];
        expect(config.disableClose).toBe(true);
        expect(config.role).toBe('alertdialog');

        await (config.data as PlayerNoticeDialogData).acknowledge?.();
        expect(acknowledge).toHaveBeenCalledWith(WARNING_ID);
        close(0, 'acknowledged');
        expect(putOffNotice).not.toHaveBeenCalled();
    });

    it('a must-acknowledge notice put off stays pending, held back until asked again', () => {
        withNotices(WARNING);
        host();
        enter(Scenes.HubWorld);
        close(0, 'later');
        expect(putOffNotice).toHaveBeenCalledWith(WARNING_ID);
        expect(opened).toHaveLength(1);
    });

    it('shows one dialog at a time, the next once the first closes', () => {
        withNotices(WARNING, playerNotice());
        host();
        enter(Scenes.HubWorld);
        expect(opened).toHaveLength(1);
        expect((opened[0].config.data as PlayerNoticeDialogData).notice?.id).toBe(WARNING_ID);

        close(0, 'later');
        expect(opened).toHaveLength(2);
        expect((opened[1].config.data as PlayerNoticeDialogData).notice?.id).toBe(NOTE_ID);
    });

    it('tells the save corrections first, and forgets them on close', () => {
        withNotices(playerNotice());
        correction.set({ userId: 7, clamps: [{ path: 'profile.money', before: -5, after: 0, subject: null }] });
        host();
        enter(Scenes.HubWorld);
        expect(opened[0].component).toBe(SaveCorrectionDialogComponent);

        close(0);
        expect(dismissSaveCorrection).toHaveBeenCalledTimes(1);
        expect(opened[1].component).toBe(PlayerNoticeDialogComponent);
    });

    it('does not tell another account\'s save corrections', () => {
        correction.set({ userId: 8, clamps: [{ path: 'profile.money', before: -5, after: 0, subject: null }] });
        host();
        enter(Scenes.HubWorld);
        expect(opened).toHaveLength(0);
    });

    it('explains a refused join under a ban with the notice that announced it, nothing to acknowledge', () => {
        const ban = playerNotice({ id: BAN_ID, level: 'ban', mustAcknowledge: true, acknowledgedAt: '2026-12-11T00:00:00.000Z' });
        standing.set({
            consent: null,
            currentConsentVersion: 1,
            notices: [ban],
            ban: { since: '2026-12-11T00:00:00.000Z', until: '2027-01-11T00:00:00.000Z' },
            appealUrl: 'https://discord.gg/example',
        });
        host();
        enter(Scenes.HubWorld);
        expect(opened).toHaveLength(0);

        explainAsked.set(1);
        TestBed.tick();
        expect(opened).toHaveLength(1);
        const data = opened[0].config.data as PlayerNoticeDialogData;
        expect(data.notice?.id).toBe(BAN_ID);
        expect(data.acknowledge).toBeNull();
        expect(data.ban?.until).toBe('2027-01-11T00:00:00.000Z');
        expect(opened[0].config.disableClose).toBe(false);

        close(0);
        expect(acknowledge).not.toHaveBeenCalled();
    });

    describe('a restriction', () => {
        const dataOf = (index: number) => opened[index].config.data as PlayerNoticeDialogData;
        const restrict = (noticeId: string | null, ...notices: PlayerNotice[]) => {
            withNotices(...notices);
            standing.update(now => now && { ...now, restriction: { since: null, noticeId } });
        };
        const askWhy = () => {
            restrictionAsked.update(count => count + 1);
            TestBed.tick();
        };

        it('marks its own notice as one, and no other', () => {
            restrict(WARNING_ID, WARNING, playerNotice());
            host();
            enter(Scenes.HubWorld);
            expect(dataOf(0)).toMatchObject({ notice: { id: WARNING_ID }, restricted: true });
            expect(opened[0].config).toMatchObject({ role: 'alertdialog', disableClose: true });
            close(0, 'later');
            expect(dataOf(1)).toMatchObject({ notice: { id: NOTE_ID }, restricted: false });
        });

        it('shows the notice again when asked why, to read and close', () => {
            restrict(WARNING_ID, { ...WARNING, acknowledgedAt: '2026-12-29T13:00:00.000Z' });
            host();
            enter(Scenes.HubWorld);
            expect(opened).toHaveLength(0);
            askWhy();
            expect(dataOf(0)).toMatchObject({ notice: { id: WARNING_ID }, restricted: true, acknowledge: null });
            expect(opened[0].config.disableClose).toBe(false);
            close(0, 'closed');
            expect(acknowledge).not.toHaveBeenCalled();
        });

        it('set without a notice, is told once a visit, and again only when asked', () => {
            restrict(null);
            host();
            enter(Scenes.HubWorld);
            expect(dataOf(0)).toMatchObject({ notice: null, restricted: true });
            close(0, 'closed');
            restrict(null);
            TestBed.tick();
            expect(opened).toHaveLength(1);
            askWhy();
            expect(opened).toHaveLength(2);
        });
    });
});
