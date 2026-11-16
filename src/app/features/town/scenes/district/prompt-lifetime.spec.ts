import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { bindPromptUpdates } from './prompt-lifetime';

/** Text.preDestroy destroys its frame before GameObject emits destroy. */
function text() {
    const prompt = Object.assign(new EventEmitter(), {
        scene: {} as object | undefined,
        frame: { source: { drawImage: vi.fn() } as { drawImage(): void } | null },
        setText: vi.fn(() => prompt.frame.source!.drawImage()),
        destroy: () => {
            prompt.frame.source = null;
            prompt.emit('destroy');
            prompt.removeAllListeners();
            prompt.scene = undefined;
        },
    });
    return prompt;
}

function mount(events = new EventEmitter()) {
    const prompt = text();
    const callbacks = {
        update: vi.fn(() => prompt.setText()),
        follow: vi.fn(),
        release: vi.fn(),
    };
    bindPromptUpdates(events, prompt, callbacks);
    return { events, prompt, callbacks };
}

describe('prompt lifetime', () => {
    it('updates and follows a live Text', () => {
        const { events, prompt, callbacks } = mount();
        events.emit('update');
        events.emit('postupdate');
        expect(prompt.setText).toHaveBeenCalledOnce();
        expect(callbacks.follow).toHaveBeenCalledOnce();
        expect(callbacks.release).not.toHaveBeenCalled();
    });

    it('removes both frame listeners when the Text is destroyed', () => {
        const { events, prompt, callbacks } = mount();
        prompt.destroy();
        expect(() => events.emit('update')).not.toThrow();
        events.emit('postupdate');
        expect(events.eventNames()).toEqual([]);
        expect(callbacks.update).not.toHaveBeenCalled();
        expect(callbacks.follow).not.toHaveBeenCalled();
        expect(callbacks.release).toHaveBeenCalledOnce();
    });

    it.each(['shutdown', 'destroy'])('releases on scene %s without removing other listeners', event => {
        const { events, prompt, callbacks } = mount();
        const unrelated = vi.fn();
        events.on('update', unrelated);
        events.emit(event);
        events.emit('update');
        events.emit('postupdate');
        expect(events.listenerCount('update')).toBe(1);
        expect(events.listenerCount('postupdate')).toBe(0);
        expect(prompt.listenerCount('destroy')).toBe(0);
        expect(unrelated).toHaveBeenCalledOnce();
        expect(callbacks.update).not.toHaveBeenCalled();
        expect(callbacks.follow).not.toHaveBeenCalled();
        prompt.destroy();
        expect(callbacks.release).toHaveBeenCalledOnce();
    });

    it('does not call a listener captured before an earlier listener destroys the Text', () => {
        const events = new EventEmitter();
        events.on('update', () => prompt.destroy());
        const { prompt, callbacks } = mount(events);
        expect(() => events.emit('update')).not.toThrow();
        expect(callbacks.update).not.toHaveBeenCalled();
        expect(callbacks.release).toHaveBeenCalledOnce();
    });

    it.each(['update', 'postupdate'])('guards %s when only the texture was destroyed', event => {
        const { events, prompt, callbacks } = mount();
        // Text.scene still exists; checking only the scene would miss this.
        prompt.frame.source = null;
        expect(() => events.emit(event)).not.toThrow();
        expect(callbacks.update).not.toHaveBeenCalled();
        expect(callbacks.follow).not.toHaveBeenCalled();
        expect(callbacks.release).toHaveBeenCalledOnce();
        expect(events.eventNames()).toEqual([]);
        expect(prompt.listenerCount('destroy')).toBe(0);
    });

    it('guards a Text whose scene has already gone', () => {
        const { events, prompt, callbacks } = mount();
        prompt.scene = undefined;
        events.emit('update');
        expect(callbacks.update).not.toHaveBeenCalled();
        expect(callbacks.release).toHaveBeenCalledOnce();
    });

    it('does not retain a previous visit during async creation or stack listeners on restart', () => {
        const events = new EventEmitter();
        const first = mount(events);
        first.prompt.destroy();
        events.emit('shutdown');
        // The next visit emits updates before its async create makes a Text.
        expect(() => events.emit('update')).not.toThrow();
        const second = mount(events);
        events.emit('update');
        events.emit('postupdate');
        expect(first.callbacks.update).not.toHaveBeenCalled();
        expect(first.callbacks.follow).not.toHaveBeenCalled();
        expect(first.callbacks.release).toHaveBeenCalledOnce();
        expect(second.callbacks.update).toHaveBeenCalledOnce();
        expect(second.callbacks.follow).toHaveBeenCalledOnce();
        expect(events.listenerCount('update')).toBe(1);
        expect(events.listenerCount('postupdate')).toBe(1);
    });
});
