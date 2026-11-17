import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { StorySayService } from './story-say.service';
import type { StoryTextResult } from '../ui/dialog/story-text-dialog/story-text-dialog.component';

function setup() {
    const refs: { close: ReturnType<typeof vi.fn>; finish(): void; idle: ReturnType<typeof signal<boolean>> }[] = [];
    const data: unknown[] = [];
    const open = vi.fn((_component, config) => {
        data.push(config.data);
        const closed = new Subject<StoryTextResult | undefined>();
        const idle = signal(false); let resolve!: (value: StoryTextResult) => void;
        let batch = new Promise<StoryTextResult>(r => { resolve = r; });
        const box = { idle, speaker: () => null, batch: () => batch,
            play: () => { idle.set(false); batch = new Promise(r => { resolve = r; }); return batch; } };
        const finish = () => { idle.set(true); resolve({}); };
        const close = vi.fn(() => { finish(); closed.next(undefined); closed.complete(); });
        refs.push({ close, finish, idle });
        return { closed, close, componentInstance: box };
    });
    TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { open } }] });
    return { service: TestBed.inject(StorySayService), refs, data };
}
afterEach(() => TestBed.resetTestingModule());
describe('explicit owned story sessions', () => {
    it('retires only its managed and stacked one-shot refs, preserving another story', async () => {
        const h = setup();
        let unrelatedSettled = false;
        const unrelated = h.service.say(['other']).then(() => { unrelatedSettled = true; });
        const owner = h.service.createSession();
        const managed = owner.say(['owned']);
        const stacked = owner.say(['owned overlap']);
        owner.retire(); await Promise.all([managed, stacked]);
        expect(h.refs[0].close).not.toHaveBeenCalled(); expect(unrelatedSettled).toBe(false);
        expect(h.refs[1].close).toHaveBeenCalledTimes(1); expect(h.refs[2].close).toHaveBeenCalledTimes(1);
        h.refs[0].finish(); await unrelated;
        await expect(owner.say(['late'])).rejects.toThrow('retired');
    });
    it('an old held passage finally cannot close a replacement owner channel', async () => {
        const h = setup(), old = h.service.createSession();
        let release!: () => void; const wait = new Promise<void>(r => { release = r; });
        const held = old.hold(async () => { await old.say(['old']); await wait; });
        old.retire(); const next = h.service.createSession(); const speaking = next.say(['next']);
        release(); await held;
        expect(h.refs[1].close).not.toHaveBeenCalled(); next.retire(); await speaking;
    });
    it('supplies the same owned action only to its own managed and one-shot boxes', async () => {
        const h = setup();
        const action = { eligible: () => true, busy: () => false, request: async () => {}, openMenu: () => {}, closeMenu: () => {}, menuOpen: () => false };
        const owned = h.service.createSession(action);
        const first = owned.say(['first']), second = owned.say(['overlap']);
        expect(h.data[0]).toMatchObject({ tutorialSkip: action }); expect(h.data[1]).toMatchObject({ tutorialSkip: action });
        owned.retire(); await Promise.all([first, second]);
    });
    it('offers the skip in a session\'s first box only, and again in the next session', async () => {
        const h = setup();
        const action = { eligible: () => true, busy: () => false, request: async () => {}, openMenu: () => {}, closeMenu: () => {}, menuOpen: () => false };
        const scene = h.service.createSession(action);
        const first = scene.say(['opening', 'line two']);
        h.refs[0].finish(); await first;
        // Staging yields to a task: the box closes, and the next beat reopens one.
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(h.refs[0].close).toHaveBeenCalled();
        const second = scene.say(['after the staging']);
        expect(h.data[0]).toMatchObject({ tutorialSkip: action, tutorialSkipOffered: false });
        expect(h.data[1]).toMatchObject({ tutorialSkip: action, tutorialSkipOffered: true });
        scene.retire(); await second;
        const next = h.service.createSession(action);
        const fresh = next.say(['a new scene']);
        expect(h.data[2]).toMatchObject({ tutorialSkip: action, tutorialSkipOffered: false });
        next.retire(); await fresh;
    });
});
