import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import en from '../../../../../../public/i18n/en.json';
import es from '../../../../../../public/i18n/es.json';
import ja from '../../../../../../public/i18n/ja.json';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { LANTERN_DIALOG } from '../../../../core/dialogs/lantern.dialog';
import { ACT2_FESTIVAL_CAST } from './act2-festival-cutscene';
import { LANDING_FESTIVAL_POINT } from './landing-stations';
import { LandingScene, ownFestivalLantern } from './landing.scene';

/**
 * The festival's lantern offer (doc 92 §2.2, §2.3): after the beat is
 * recorded, Whiscash asks for one name and the picker opens; picking puts the
 * player's lantern on the pond with the town's, closing writes nothing, and
 * the festival is finished either way.
 */

const POND = { x: 300, y: 200 };

function lookup(pack: unknown, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

describe('ownFestivalLantern', () => {
    it("sets the player's lantern into the open water beside the pier, drifting out", () => {
        const launch = ownFestivalLantern(POND, false);
        expect(Math.abs(launch.x - POND.x)).toBeGreaterThan(48); // clear of the boards
        expect(launch.y).toBeGreaterThan(POND.y);
        expect(launch.drift?.y).toBeGreaterThan(0);
        expect(launch.blank).toBeUndefined();
    });

    it("is blank paper for `blank`, Jirachi's", () => {
        expect(ownFestivalLantern(POND, true).blank).toBe(true);
    });
});

describe("LandingScene: Whiscash's lantern offer", () => {
    const call = (scene: object, method: string, ...args: unknown[]) =>
        (LandingScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

    function makeScene(options: { canWrite?: boolean | (() => Promise<boolean>); active?: () => boolean } = {}) {
        const crashReports = fakeCrashReports();
        const closed = new Subject<string | null>();
        const openDialog = vi.fn(() => ({ closed }));
        const said: unknown[][] = [];
        const launched: unknown[] = [];
        const refresh = vi.fn(async () => {});
        const canWrite = options.canWrite ?? true;
        const scene = Object.assign(Object.create(LandingScene.prototype) as object, {
            scene: { isActive: options.active ?? (() => true) },
            crashReports,
            dialogService: { openDialog },
            storyState: { speciesName: (species: string) => `name:${species}` },
            lanternWall: { canWriteToday: typeof canWrite === 'function' ? canWrite : async () => canWrite },
            sayStory: async (lines: unknown[]) => {
                said.push(lines);
            },
            lanternStand: { refresh },
            stationAt: (key: string) => (key === 'pond' ? POND : null),
            afterglow: { launch: async (lanterns: unknown[]) => void launched.push(...lanterns) },
        }) as Record<string, unknown>;
        const script = {
            as: (speaker: unknown) => (key: string, emotion: string) => ({ speaker, key, emotion }),
        };
        return {
            scene,
            closed,
            openDialog,
            said,
            launched,
            refresh,
            crashReports,
            offer: () => call(scene, 'offerFestivalLantern', script) as Promise<void>,
        };
    }

    it('Whiscash asks, the picker opens, and the written lantern goes out on the pond', async () => {
        const h = makeScene();
        const offered = h.offer();
        await vi.waitFor(() => expect(h.openDialog).toHaveBeenCalledWith(LANTERN_DIALOG, { data: { mode: 'pick' } }));
        expect(h.said).toEqual([
            [
                {
                    speaker: { ...ACT2_FESTIVAL_CAST.whiscash, name: `name:${ACT2_FESTIVAL_CAST.whiscash.species}` },
                    key: 'story.lanterns.offer.whiscash',
                    emotion: 'Happy',
                },
            ],
        ]);
        h.closed.next('blank');
        h.closed.complete();
        await offered;
        expect(h.launched).toEqual([ownFestivalLantern(LANDING_FESTIVAL_POINT, true)]);
        // …and up on the wall on the shore.
        expect(h.refresh).toHaveBeenCalledOnce();
    });

    it('closing the picker writes nothing and puts nothing on the pond', async () => {
        const h = makeScene();
        const offered = h.offer();
        await vi.waitFor(() => expect(h.openDialog).toHaveBeenCalled());
        h.closed.next(null);
        h.closed.complete();
        await offered;
        expect(h.launched).toEqual([]);
    });

    it('is not offered on a game day this save already wrote one (the wall counts)', async () => {
        const h = makeScene({ canWrite: false });
        await h.offer();
        expect(h.said).toEqual([]);
        expect(h.openDialog).not.toHaveBeenCalled();
    });

    it('a failure is reported as landing/lantern-offer and never rejects (the beat is already recorded)', async () => {
        const h = makeScene({ canWrite: () => Promise.reject(new Error('save closed')) });
        await expect(h.offer()).resolves.toBeUndefined();
        expect(h.crashReports.wheres()).toEqual(['landing/lantern-offer']);
    });

    it('offers nothing to a scene the player already left', async () => {
        const h = makeScene({ active: () => false });
        await h.offer();
        expect(h.openDialog).not.toHaveBeenCalled();
    });

    it("Whiscash's line is in all three packs", () => {
        for (const pack of [en, es, ja]) expect(typeof lookup(pack, 'story.lanterns.offer.whiscash')).toBe('string');
    });
});
