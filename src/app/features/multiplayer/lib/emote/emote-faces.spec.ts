import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import { shopEmotes } from '../../../../shared/config/emotes/emote-registry';
import { PORTRAIT_FORMS } from '../../../../shared/lib/pokemon-data/portrait-forms.generated';
import { PORTRAIT_OWN_FACES } from '../../../../shared/lib/pokemon-data/portrait-own-faces.generated';
import {
    FACES_SETTLED_SETTING,
    FACE_BITS,
    faceKeyOf,
    facePageOf,
    facesForAnyone,
    hasFace,
    isSoldFace,
    readFaces,
    settledFaces,
    withFaces,
} from './emote-faces';

/** Faces are bought per Pokémon (owner, 2026-12-21). */
describe('whose face it is', () => {
    it('is the species, for its ordinary coats: shiny, gender, a recolored look or form', () => {
        for (const coat of [{}, { shiny: true }, { gender: 'F' }, { look: 1 }, { shiny: true, look: 1 }]) {
            expect(faceKeyOf({ species: 'Pikachu', ...coat }), JSON.stringify(coat)).toBe('25');
        }
        // Blue is the green bird's own drawing in blue.
        expect(faceKeyOf({ species: 'Squawkabilly-Blue' })).toBe('931');
    });

    it('is the form’s own where its portraits are other art: a region, a form it arrived as', () => {
        expect(faceKeyOf({ species: 'Rattata' })).toBe('19');
        expect(faceKeyOf({ species: 'Rattata-Alola' })).toBe('19.0001');
        expect(faceKeyOf({ species: 'Rattata-Alola', shiny: true })).toBe('19.0001');
        expect(faceKeyOf({ species: 'Unown', arrivedAs: { name: 'Unown-B' } })).toBe('201.0001');
    });

    it('is another Pokémon’s after evolving, and nobody’s for a name no dex knows', () => {
        expect(faceKeyOf({ species: 'Raichu' })).toBe('26');
        expect(faceKeyOf({ species: 'Missingno' })).toBeNull();
        expect(faceKeyOf(null)).toBeNull();
    });
});

describe('the faces on the save', () => {
    it('gives a face to the Pokémon it was bought for, and to no other', () => {
        const settings = withFaces({}, ['25'], ['portrait.happy']);
        expect(settings).toEqual({ 'emoteFaces.0': '25=1' });
        const faces = readFaces(settings);
        expect(hasFace(faces, '25', 'portrait.happy')).toBe(true);
        expect(hasFace(faces, '25', 'portrait.sad')).toBe(false);
        expect(hasFace(faces, '26', 'portrait.happy')).toBe(false);
        expect(hasFace(faces, '19.0001', 'portrait.happy')).toBe(false);
        expect(hasFace(faces, null, 'portrait.happy')).toBe(false);
    });

    it('adds to a page without losing what it holds, and writes nothing for nothing new', () => {
        const first = withFaces({}, ['25', '19.0001'], ['portrait.happy']);
        const second = { ...first, ...withFaces(first, ['25'], ['portrait.worried']) };
        expect(second).toEqual({ 'emoteFaces.0': '19.0001=1,25=101' });
        expect(facesForAnyone(readFaces(second))).toEqual(['portrait.happy', 'portrait.worried']);
        expect(withFaces(second, ['25'], ['portrait.happy'])).toEqual({});
    });

    it('skips a malformed row and keeps the rest', () => {
        const faces = readFaces({ 'emoteFaces.0': 'x=1,25=1,=,7=zz', 'emoteFaces.1': true, other: '30=1' });
        expect([...faces]).toEqual([['25', 1]]);
    });

    it('has one fixed place for every face the Wares sell', () => {
        const sold = shopEmotes().filter(def => def.kind === 'portrait').map(def => def.id);
        expect([...FACE_BITS].sort()).toEqual([...sold].sort());
        // Saves hold these places: a new face goes at the END.
        expect(FACE_BITS.slice(0, 9)).toEqual([
            'portrait.happy', 'portrait.sad', 'portrait.angry', 'portrait.surprised', 'portrait.crying',
            'portrait.determined', 'portrait.dizzy', 'portrait.inspired', 'portrait.worried',
        ]);
        expect(isSoldFace('portrait.joyous')).toBe(false);
        expect(isSoldFace('emoji.angry')).toBe(false);
    });
});

describe('a save from before faces were per Pokémon', () => {
    const roster = [{ species: 'Pikachu' }, { species: 'Pikachu', shiny: true }, { species: 'Rattata-Alola' }];

    it('keeps every face it bought, for every Pokémon on the roster that day', () => {
        const patch = settledFaces({}, ['anim.nod', 'portrait.happy', 'portrait.sad'], roster)!;
        const faces = readFaces(patch as Record<string, string>);
        expect([...faces.keys()].sort()).toEqual(['19.0001', '25']);
        for (const key of faces.keys()) {
            expect(hasFace(faces, key, 'portrait.happy')).toBe(true);
            expect(hasFace(faces, key, 'portrait.sad')).toBe(true);
            expect(hasFace(faces, key, 'portrait.angry')).toBe(false);
        }
        expect(patch[FACES_SETTLED_SETTING]).toBe(true);
    });

    it('is moved once, so a Pokémon that joins later needs its own', () => {
        const settings = settledFaces({}, ['portrait.happy'], roster)! as Record<string, string | boolean>;
        expect(settledFaces(settings, ['portrait.happy'], [...roster, { species: 'Eevee' }])).toBeNull();
        expect(hasFace(readFaces(settings), '133', 'portrait.happy')).toBe(false);
    });

    it('is not marked moved while it has no roster, or no face to move', () => {
        expect(settledFaces({}, ['portrait.happy'], [])).toBeNull();
        expect(settledFaces({}, ['anim.nod', 'portrait.joyous'], roster)).toBeNull();
    });
});

/**
 * The keeper (save-list-keepers.spec.ts's rule b): a catalog the bound holds
 * twice. Every species and every form with faces of its own, each with every
 * face there could be a bit for.
 */
describe('the save keeper', () => {
    const LAST_DEX = 1025;
    const keys = Array.from({ length: LAST_DEX }, (_, i) => String(i + 1)).concat(
        Object.entries(PORTRAIT_OWN_FACES).flatMap(([dex, forms]) => forms.split(' ').map(form => `${dex}.${form}`)),
    );

    it('fits every face of every Pokémon in half of a setting’s length, on a few pages', () => {
        const all = withFaces({}, keys, FACE_BITS);
        expect(readFaces(all).size).toBe(keys.length);
        const longest = Math.max(...Object.values(all).map(value => value.length));
        expect(longest * 2).toBeLessThanOrEqual(SAVE_LIMITS.settingValueMax);
        expect(Object.keys(all).length).toBeLessThanOrEqual(21);
        expect(JSON.stringify(all).length).toBeLessThan(16 * 1024);
        expect(facePageOf('1025')).toBe('emoteFaces.20');
    });

    it('covers every dex number the portraits do', () => {
        const last = Math.max(...Object.keys(PORTRAIT_FORMS).concat(Object.keys(PORTRAIT_OWN_FACES)).map(Number));
        expect(last).toBeLessThanOrEqual(LAST_DEX);
    });
});
