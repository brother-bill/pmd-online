import { describe, expect, it, vi } from 'vitest';
import { removeAnimation } from './remove-animation';

/** Phaser 4.2.1's manager and animation, as far as `remove` goes: the key is forgotten, the listeners stay. */
function manager() {
    const anims = new Map<string, { pause(): void; resume(): void; frames: string[] }>();
    let listeners: { event: string; listener: unknown; context: unknown }[] = [];
    return {
        count: () => listeners.length,
        emit: (event: string) => listeners.filter(l => l.event === event).forEach(l => (l.listener as () => void).call(l.context)),
        off: (event: string, listener: unknown, context: unknown) => {
            listeners = listeners.filter(l => !(l.event === event && l.listener === listener && l.context === context));
        },
        add(key: string) {
            const animation = { pause: vi.fn(), resume: vi.fn(), frames: ['a', 'b'] };
            listeners.push({ event: 'pauseall', listener: animation.pause, context: animation }, { event: 'resumeall', listener: animation.resume, context: animation });
            anims.set(key, animation);
            return animation;
        },
        remove(key: string) {
            const animation = anims.get(key);
            anims.delete(key);
            return animation;
        },
    };
}

describe('removeAnimation', () => {
    it('leaves nothing of the animation on the manager, and the others alone', () => {
        const anims = manager();
        const gone = anims.add('Walk');
        const kept = anims.add('Idle');
        removeAnimation(anims, 'Walk');
        expect(anims.count()).toBe(2);
        anims.emit('pauseall');
        expect(gone.pause).not.toHaveBeenCalled();
        expect(kept.pause).toHaveBeenCalledOnce();
        // A sprite that stopped on it still reads its frames.
        expect(gone.frames).toEqual(['a', 'b']);
    });

    it('takes a key that is not there, and a manager with no events', () => {
        expect(() => removeAnimation(manager(), 'Walk')).not.toThrow();
        expect(() => removeAnimation({ remove: () => ({}) }, 'Walk')).not.toThrow();
    });
});
