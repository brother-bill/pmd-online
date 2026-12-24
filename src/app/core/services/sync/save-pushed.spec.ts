import { SavePushedEvents } from './save-pushed';

describe('SavePushedEvents', () => {
    it('reaches every listener, past one that throws, until it unsubscribes', () => {
        const events = new SavePushedEvents();
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const second = vi.fn();
        const stop = events.listen(() => { throw new Error('boom'); });
        events.listen(second);
        events.emit();
        expect(second).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalledTimes(1);
        stop();
        events.emit();
        expect(second).toHaveBeenCalledTimes(2);
        expect(error).toHaveBeenCalledTimes(1);
        error.mockRestore();
    });

    it('tells the mirror of a landed PUT and of a row push, and what waits on the save only of the PUT', () => {
        const events = new SavePushedEvents();
        const save = vi.fn();
        const mirror = vi.fn();
        events.listen(save);
        const stop = events.listenMirror(mirror);
        events.emitMirror();
        expect([save.mock.calls.length, mirror.mock.calls.length]).toEqual([0, 1]);
        events.emit();
        expect([save.mock.calls.length, mirror.mock.calls.length]).toEqual([1, 2]);
        stop();
        events.emitMirror();
        expect(mirror).toHaveBeenCalledTimes(2);
    });
});
