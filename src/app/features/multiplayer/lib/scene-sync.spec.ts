import {
    advanceScene,
    bossSceneId,
    scenePhaseCheck,
    sceneVerdict,
    sceneWaitNotice,
    type FloorSceneState,
} from './scene-sync';

const SCENE = bossSceneId(6);
const at = (phase: FloorSceneState['phase'], step = 0, sceneId = SCENE): FloorSceneState => ({ sceneId, phase, step });

describe('scene-sync: the party scene is the floor host’s to move (owner report 2026-11-28)', () => {
    describe('advanceScene, the reducer’s rule', () => {
        it('records the first order of a scene', () => {
            expect(advanceScene(undefined, at('intro'))).toEqual(at('intro'));
        });

        it('moves forward a step at a time and a phase at a time', () => {
            expect(advanceScene(at('intro', 2), at('intro', 3))).toEqual(at('intro', 3));
            expect(advanceScene(at('intro', 7), at('battle', 0))).toEqual(at('battle', 0));
            expect(advanceScene(at('battle'), at('outro'))).toEqual(at('outro'));
        });

        it('never moves back: a repeat or a delayed older order leaves the same record', () => {
            const battle = at('battle', 0);
            expect(advanceScene(battle, at('battle', 0))).toBe(battle);
            expect(advanceScene(battle, at('intro', 9))).toBe(battle);
            const outro = at('outro', 3);
            expect(advanceScene(outro, at('outro', 2))).toBe(outro);
        });

        it('walks a Hiding floor a peek at a time, then opens the intro (doc 71 §15 item 7)', () => {
            expect(advanceScene(undefined, at('hiding'))).toEqual(at('hiding'));
            expect(advanceScene(at('hiding', 1), at('hiding', 2))).toEqual(at('hiding', 2));
            expect(advanceScene(at('hiding', 3), at('intro', 0))).toEqual(at('intro', 0));
            const intro = at('intro', 0);
            expect(advanceScene(intro, at('hiding', 3))).toBe(intro);
            expect(advanceScene(at('hiding', 2), at('hiding', 1))).toEqual(at('hiding', 2));
        });

        it('starts over for another scene', () => {
            expect(advanceScene(at('done', 4), at('intro', 0, bossSceneId(12)))).toEqual(at('intro', 0, bossSceneId(12)));
        });
    });

    describe('sceneVerdict, the gate a guest holds at', () => {
        it('lets the host (or a lone player) lead every phase', () => {
            expect(sceneVerdict({ sceneId: SCENE, want: 'battle', shared: null, leading: true })).toBe('lead');
            expect(sceneVerdict({ sceneId: SCENE, want: 'outro', shared: at('intro'), leading: true })).toBe('lead');
        });

        it('holds a guest who skipped the lines until the host’s stream starts the fight', () => {
            // The reported case: the guest is done, the host is still reading.
            expect(sceneVerdict({ sceneId: SCENE, want: 'battle', shared: at('intro', 3), leading: false })).toBe('wait');
            expect(sceneVerdict({ sceneId: SCENE, want: 'battle', shared: at('battle'), leading: false })).toBe('proceed');
        });

        it('never hands a guest the outro while the host is in the fight', () => {
            expect(sceneVerdict({ sceneId: SCENE, want: 'outro', shared: at('battle'), leading: false })).toBe('wait');
            expect(sceneVerdict({ sceneId: SCENE, want: 'outro', shared: at('outro'), leading: false })).toBe('proceed');
            expect(sceneVerdict({ sceneId: SCENE, want: 'outro', shared: at('done'), leading: false })).toBe('proceed');
        });

        it('lets a guest who is behind straight through', () => {
            expect(sceneVerdict({ sceneId: SCENE, want: 'battle', shared: at('outro'), leading: false })).toBe('proceed');
        });

        it('waits on nothing ordered, or another floor’s scene', () => {
            expect(sceneVerdict({ sceneId: SCENE, want: 'battle', shared: null, leading: false })).toBe('wait');
            expect(sceneVerdict({ sceneId: SCENE, want: 'battle', shared: at('done', 0, bossSceneId(5)), leading: false })).toBe('wait');
        });
    });

    describe('scenePhaseCheck, the check every client runs while a scene is open', () => {
        it('is ok in the host’s phase, and always for the leader', () => {
            expect(scenePhaseCheck('battle', SCENE, at('battle', 0), false)).toBe('ok');
            expect(scenePhaseCheck('outro', SCENE, at('intro', 0), true)).toBe('ok');
        });

        it('calls a guest in a phase the host never ordered AHEAD (a split: resync)', () => {
            expect(scenePhaseCheck('battle', SCENE, at('intro', 4), false)).toBe('ahead');
            expect(scenePhaseCheck('outro', SCENE, at('battle'), false)).toBe('ahead');
        });

        it('holds a Hiding floor guest to the host: behind once the host is in its intro, ahead in an intro the host never ordered', () => {
            expect(scenePhaseCheck('hiding', SCENE, at('hiding', 2), false)).toBe('ok');
            expect(scenePhaseCheck('hiding', SCENE, at('intro', 0), false)).toBe('behind');
            expect(scenePhaseCheck('intro', SCENE, at('hiding', 1), false)).toBe('ahead');
            expect(sceneVerdict({ sceneId: SCENE, want: 'intro', shared: at('hiding', 2), leading: false })).toBe('wait');
            expect(sceneVerdict({ sceneId: SCENE, want: 'intro', shared: at('intro', 0), leading: false })).toBe('proceed');
        });

        it('calls a guest still reading what the host finished BEHIND (harmless)', () => {
            expect(scenePhaseCheck('intro', SCENE, at('battle'), false)).toBe('behind');
            expect(scenePhaseCheck('outro', SCENE, at('done'), false)).toBe('behind');
        });

        it('lets every client open its floor on arrival, ordered or not; anything later needs an order', () => {
            expect(scenePhaseCheck('intro', SCENE, null, false)).toBe('ok');
            expect(scenePhaseCheck('hiding', SCENE, null, false)).toBe('ok');
            expect(scenePhaseCheck('battle', SCENE, null, false)).toBe('ahead');
            expect(scenePhaseCheck('battle', SCENE, at('battle', 0, bossSceneId(5)), false)).toBe('ahead');
        });
    });

    describe('sceneWaitNotice, the visible wait', () => {
        const bounds = { leaveAfterMs: 45_000 };

        it('names who a guest waits for, and offers no way out before the bound', () => {
            expect(sceneWaitNotice({ kind: 'host', names: ['Ana'], linkDown: false, elapsedMs: 1_000 }, bounds)).toEqual({
                messageKey: 'story.party.scene-wait.host', names: 'Ana', canLeave: false,
            });
        });

        it('names the readers the host holds the fight for', () => {
            expect(sceneWaitNotice({ kind: 'readers', names: ['Ana', 'Bo'], linkDown: false, elapsedMs: 0 }, bounds)).toEqual({
                messageKey: 'story.party.scene-wait.readers', names: 'Ana, Bo', canLeave: false,
            });
        });

        it('says the link is down rather than blaming a slow reader', () => {
            expect(sceneWaitNotice({ kind: 'host', names: ['Ana'], linkDown: true, elapsedMs: 0 }, bounds).messageKey)
                .toBe('story.party.scene-wait.link');
        });

        it('offers Return to town once the wait is past its bound', () => {
            expect(sceneWaitNotice({ kind: 'host', names: [], linkDown: false, elapsedMs: 45_000 }, bounds).canLeave).toBe(true);
        });
    });
});
