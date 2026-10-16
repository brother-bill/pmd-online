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
});
