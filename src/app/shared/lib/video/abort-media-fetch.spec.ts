import { abortMediaFetch } from './abort-media-fetch';

describe('abortMediaFetch', () => {
    it('pauses, takes src off and reruns the load algorithm, in that order', () => {
        const video = document.createElement('video');
        video.setAttribute('src', 'https://assets.example/video/loop.mp4');
        const calls: string[] = [];
        vi.spyOn(video, 'pause').mockImplementation(() => calls.push('pause'));
        vi.spyOn(video, 'load').mockImplementation(() => {
            calls.push(`load:${video.hasAttribute('src') ? 'with src' : 'no src'}`);
        });

        abortMediaFetch(video);

        expect(calls).toEqual(['pause', 'load:no src']);
        expect(video.hasAttribute('src')).toBe(false);
    });

    it('does nothing without an element', () => {
        expect(() => abortMediaFetch(null)).not.toThrow();
        expect(() => abortMediaFetch(undefined)).not.toThrow();
    });
});
