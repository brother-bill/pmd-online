import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { PlayerLifetime } from './player-lifetime';

function mount(events = new EventEmitter()) {
    const key = new EventEmitter();
    const sprite = Object.assign(new EventEmitter(), {
        data: { sourceSize: { w: 24 } } as { sourceSize: { w: number } } | null,
        playAttack: vi.fn(() => sprite.data!.sourceSize.w),
    });
    const release = vi.fn(() => { sprite.data = null; });
    const lifetime = new PlayerLifetime(events, release);
    const update = vi.fn(() => sprite.playAttack());
    const follow = vi.fn();
    lifetime.listen(events, 'update', update);
    lifetime.listen(events, 'postupdate', follow);
    lifetime.listen(key, 'down', () => sprite.playAttack());
    lifetime.listen(sprite, 'destroy', () => lifetime.release());
    return { events, key, sprite, release, lifetime, update, follow };
}

describe('player lifetime', () => {
    it('runs the live walker and its keyboard and shadow callbacks', () => {
        const f = mount();
        f.events.emit('update');
        f.events.emit('postupdate');
        f.key.emit('down');
        expect(f.sprite.playAttack).toHaveBeenCalledTimes(2);
        expect(f.follow).toHaveBeenCalledOnce();
    });

    it.each(['shutdown', 'destroy'])('retires all callbacks on scene %s', event => {
        const f = mount();
        const unrelated = vi.fn();
        f.events.on('update', unrelated);
        f.events.emit(event);
        expect(() => f.sprite.playAttack()).toThrow(TypeError);
        f.sprite.playAttack.mockClear();
        expect(() => f.events.emit('update')).not.toThrow();
        f.events.emit('postupdate');
        f.key.emit('down');
        f.lifetime.release();
        expect(f.update).not.toHaveBeenCalled();
        expect(f.follow).not.toHaveBeenCalled();
        expect(f.sprite.playAttack).not.toHaveBeenCalled();
        expect(f.release).toHaveBeenCalledOnce();
        expect(f.events.listenerCount('update')).toBe(1);
        expect(unrelated).toHaveBeenCalledOnce();
        expect(f.key.eventNames()).toEqual([]);
        expect(f.sprite.eventNames()).toEqual([]);
    });

    it('stops a callback already captured by an emit before sprite destruction', () => {
        const events = new EventEmitter();
        events.on('update', () => f.sprite.emit('destroy'));
        const f = mount(events);
        expect(() => events.emit('update')).not.toThrow();
        expect(f.update).not.toHaveBeenCalled();
        expect(f.release).toHaveBeenCalledOnce();
    });

    it('cannot reattach after a load finishes on a later scene visit', async () => {
        const f = mount();
        let complete!: () => void;
        const load = new Promise<void>(resolve => { complete = resolve; });
        const lateUpdate = vi.fn();
        const continuation = load.then(() => f.lifetime.listen(f.events, 'update', lateUpdate));
        f.events.emit('shutdown');
        const next = mount(f.events);
        complete();
        await continuation;
        f.events.emit('update');
        expect(f.lifetime.active).toBe(false);
        expect(lateUpdate).not.toHaveBeenCalled();
        expect(f.update).not.toHaveBeenCalled();
        expect(next.update).toHaveBeenCalledOnce();
        expect(f.events.listenerCount('update')).toBe(1);
    });

    it('unbinds a replaced sprite without ending the player lifetime', () => {
        const f = mount();
        const oldSprite = new EventEmitter();
        const unbind = f.lifetime.listen(oldSprite, 'destroy', () => f.lifetime.release());
        unbind();
        oldSprite.emit('destroy');
        f.events.emit('update');
        expect(f.lifetime.active).toBe(true);
        expect(f.update).toHaveBeenCalledOnce();
    });
});
