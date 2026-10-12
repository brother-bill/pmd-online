import { afterEach, describe, expect, it } from 'vitest';
import { debugQuery } from './debug-query';

describe('debugQuery', () => {
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('is true for a bare ?debug, a valued one and one among other params', () => {
        expect(debugQuery('?debug')).toBe(true);
        expect(debugQuery('?debug=1')).toBe(true);
        expect(debugQuery('?assets=http://localhost:8788&debug')).toBe(true);
        expect(debugQuery('debug')).toBe(true);
    });

    it('is false without the param, including look-alikes', () => {
        expect(debugQuery('')).toBe(false);
        expect(debugQuery('?')).toBe(false);
        expect(debugQuery('?debugger')).toBe(false);
        expect(debugQuery('?nodebug=1')).toBe(false);
        expect(debugQuery('?x=debug')).toBe(false);
    });

    it('reads the live URL when no search is passed, on every call', () => {
        window.history.replaceState(null, '', '/?debug');
        expect(debugQuery()).toBe(true);
        window.history.replaceState(null, '', '/?seed=4');
        expect(debugQuery()).toBe(false);
    });
});
