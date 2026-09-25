import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PartySessionService } from './party-session.service';
import { SharedCutsceneService } from './shared-cutscene.service';
import type { SharedCutsceneState } from '../../../shared/lib/multiplayer/cutscene-barrier';

const OPEN = {
    instanceId: '7:6:boss:intro', scriptId: 'boss:intro', floor: 6,
    hostId: 'host', participants: ['host', 'guest'],
};
const STATE: SharedCutsceneState = {
    ...OPEN, participants: [...OPEN.participants], step: 0, phase: 'active', ready: [],
};

describe('shared cutscene scene lifetime', () => {
    let session: PartySessionService;
    let service: SharedCutsceneService;
    beforeEach(() => {
        session = {
            selfId: 'host', sendCutsceneState: vi.fn(),
            requestCutsceneState: vi.fn(), sendCutsceneSignal: vi.fn(),
        } as unknown as PartySessionService;
        TestBed.configureTestingModule({
            providers: [{ provide: PartySessionService, useValue: session }],
        });
        service = TestBed.inject(SharedCutsceneService);
    });

    it('ignores old-floor announcements and clears pre-lock on teardown', () => {
        service.prepareFloor('7:6:');
        session.onCutsceneState?.({ ...STATE, instanceId: '7:5:boss:intro', floor: 5 }, 'host');
        expect(service.blocking()).toBe(false);
        session.onCutsceneState?.(STATE, 'host');
        expect(service.blocking()).toBe(true);
        service.reset();
        session.onCutsceneState?.(STATE, 'host');
        expect(service.blocking()).toBe(false);
    });

    it('releases a pending final barrier when the local party session leaves', async () => {
        const run = service.begin(OPEN);
        const finished = run.complete();
        expect(service.blocking()).toBe(true);
        session.onCutsceneSessionLeave?.();
        await finished;
        expect(service.blocking()).toBe(false);
    });

    it('replays completion to a joiner after the original handle was released', async () => {
        const run = service.begin({ ...OPEN, participants: ['host'] });
        await run.complete();
        session.onCutsceneRequest?.(OPEN, 'late');
        expect(session.sendCutsceneState).toHaveBeenLastCalledWith(
            expect.objectContaining({ instanceId: OPEN.instanceId, phase: 'complete' }), 'late',
        );
    });

    it('does not re-lock a completed script when an old active state arrives', async () => {
        const run = service.begin({ ...OPEN, participants: ['host'] });
        await run.complete();
        session.onCutsceneState?.(STATE, 'host');
        expect(service.blocking()).toBe(false);
    });
});
