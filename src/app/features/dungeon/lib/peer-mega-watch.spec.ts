import { describe, expect, it } from 'vitest';
import { PeerMegaWatch } from './peer-mega-watch';

const zard = (mega?: string, species = 'Charizard') => ({ peerId: 'p1', species, ...(mega !== undefined ? { mega } : {}) });

describe('PeerMegaWatch: a teammate\'s Mega ending, read off presence', () => {
    it('a Mega then the base forme, on our floor, is an end, named by its display name, once', () => {
        const watch = new PeerMegaWatch();
        expect(watch.observe([zard('Mega-X')])).toEqual([]);
        expect(watch.observe([zard('Mega-X')])).toEqual([]);
        expect(watch.observe([zard('')])).toEqual([{ peerId: 'p1', forme: 'Mega Charizard X', suffix: 'Mega-X' }]);
        expect(watch.observe([zard('')])).toEqual([]);
    });

    it('a teammate who left our floor is forgotten: back in the base forme is no end', () => {
        const watch = new PeerMegaWatch();
        watch.observe([zard('Mega-Y')]);
        watch.observe([]);
        expect(watch.observe([zard('')])).toEqual([]);
    });

    it('a sample with no mega field (an older build) neither ends nor forgets a Mega', () => {
        const watch = new PeerMegaWatch();
        watch.observe([zard('Mega-X')]);
        expect(watch.observe([zard()])).toEqual([]);
        expect(watch.observe([zard('')])).toEqual([{ peerId: 'p1', forme: 'Mega Charizard X', suffix: 'Mega-X' }]);
    });

    it('another species (an identity that arrived late) is no end', () => {
        const watch = new PeerMegaWatch();
        watch.observe([zard('Mega', 'Unknown')]);
        expect(watch.observe([zard('', 'Charizard')])).toEqual([]);
    });

    it('a suffix this build does not know is named as sent', () => {
        const watch = new PeerMegaWatch();
        watch.observe([zard('Mega-Z')]);
        expect(watch.observe([zard('')])).toEqual([{ peerId: 'p1', forme: 'Mega-Z', suffix: 'Mega-Z' }]);
    });

    it('clear forgets everyone', () => {
        const watch = new PeerMegaWatch();
        watch.observe([zard('Mega-X')]);
        watch.clear();
        expect(watch.observe([zard('')])).toEqual([]);
    });
});
