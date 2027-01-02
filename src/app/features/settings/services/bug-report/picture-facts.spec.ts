import { EventEmitter } from 'node:events';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BUG_REPORT_LIMITS, scrubReportText } from '@singularity/pmd-contracts';
import { FailedRequestsService } from '../../../../core/services/failed-requests/failed-requests.service';
import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneLoadingService } from '../../../../core/services/scene/scene-loading.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import { GENERATOR_VERSION } from '../../../dungeon/lib/dungeon-generator/generator-version';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { pictureLine, playerLine, type PictureReading } from './picture-facts';
import { PictureFactsService } from './picture-facts.service';

const PHONE: PictureReading = {
    gpu: { name: 'ANGLE (Imagination Technologies, PowerVR Rogue GE8100, OpenGL ES 3.2)', textureMax: 4096, renderbufferMax: 4096, textureUnits: 16, highp: true },
    canvas2d: false, contextLost: false, frames: 9, loopMs: 250, cameraAlpha: 0, cameraFade: 0, black: true,
    canvas: { width: 719, height: 998, hidden: false }, video: 'auto low',
    curtain: { target: 'HubWorldScene', stalled: true, revealing: false, slow: true }, waiting: [],
};

describe('the report’s two lines about the picture', () => {
    it('tell a shut camera on a healthy GPU', () => {
        expect(pictureLine(PHONE)).toBe(
            'webgl ANGLE (Imagination Technologies, PowerVR Rogue GE8100, OpenGL ES 3.2); max 4096/4096, units 16, highp yes; ' +
            'context ok; loop 9 in 250 ms; picture BLACK; camera 0, fade 0; canvas 719x998; curtain HubWorldScene stalled; video auto low');
    });

    it('tell a lost context, a still loop, a hidden canvas and a parked loop apart', () => {
        const line = pictureLine({ ...PHONE, contextLost: true, frames: 0, black: null, curtain: null, canvas: { width: 1, height: 1, hidden: true } });
        expect(line).toContain('context LOST; loop 0 in 250 ms; picture unread');
        expect(line).toContain('canvas 1x1 hidden; curtain up');
        expect(pictureLine({ ...PHONE, frames: null })).toContain('loop parked');
    });

    it('name the leader, the last story beat and the newest files that never came', () => {
        expect(playerLine(
            { leader: { dexNo: 4, form: 'shiny' }, town: { dexNo: 25, form: 'base' }, story: { last: 'spine.act1.tutorial', seen: 2 } },
            { total: 9, newest: ['/a.json', '/b.json', '/c.json', '/version.json'] },
            ['/feature/hub-world/5327.png'],
        )).toBe('leader 0004 shiny, town 0025 base; story spine.act1.tutorial (2 seen); no answer 9: /version.json, /c.json, /b.json; waiting 1: /feature/hub-world/5327.png');
        expect(playerLine({ leader: null, town: null, story: null }, { total: 0, newest: [] }, []))
            .toBe('leader unknown; story unknown; no answer 0; waiting 0');
    });

    it('open with the dungeon floor when there is one, and say nothing of it otherwise', () => {
        const player = { leader: { dexNo: 4, form: 'base' }, town: null, story: null };
        const none = { total: 0, newest: [] };
        const town = 'leader 0004 base; story unknown; no answer 0; waiting 0';
        expect(playerLine(player, none, [], { seed: -2147483648, generator: 23, tile: { x: 55, y: 31 } }))
            .toBe(`floor seed -2147483648, generator 23, tile 55,31; ${town}`);
        expect(playerLine(player, none, [], { seed: 7, generator: 23, tile: null })).toBe(`floor seed 7, generator 23, tile unknown; ${town}`);
        expect(playerLine(player, none, [], null)).toBe(town);
    });

    it('keep the floor whole when the line is cut and redacted', () => {
        const long = Array.from({ length: 3 }, (_, i) => `/feature/hub-world/${'x'.repeat(90)}${i}.png`);
        const line = playerLine({ leader: null, town: null, story: null }, { total: 3, newest: long }, long, { seed: -1234567890, generator: 23, tile: { x: 12, y: 30 } });
        expect(line.length).toBeGreaterThan(BUG_REPORT_LIMITS.errorMessageMaxChars);
        expect(scrubReportText(line, BUG_REPORT_LIMITS.errorMessageMaxChars)).toMatch(/^floor seed -1234567890, generator 23, tile 12,30; /);
    });

    it('fit the contract’s message whole, and lose nothing to its redaction', () => {
        const long = pictureLine({ ...PHONE, gpu: { ...PHONE.gpu!, name: 'x'.repeat(300) }, curtain: { ...PHONE.curtain!, target: 'DistrictNorthScene' } });
        expect(long.length).toBeLessThanOrEqual(BUG_REPORT_LIMITS.errorMessageMaxChars);
        expect(scrubReportText(pictureLine(PHONE), BUG_REPORT_LIMITS.errorMessageMaxChars)).toBe(pictureLine(PHONE));
    });
});

describe('PictureFactsService', () => {
    function setup(opts: { save?: () => Promise<unknown>; scene?: object | null; sceneKey?: Scenes; runActive?: boolean } = {}) {
        const events = new EventEmitter();
        const loop = { frame: 100, running: true };
        const game = { loop, events, canvas: { width: 719, height: 998, style: { visibility: '' } }, renderer: { contextLost: true, gl: { isContextLost: () => true } } };
        const scene = {
            scene: { key: opts.sceneKey ?? Scenes.HubWorld }, game,
            cameras: { main: { alpha: 0, fadeEffect: { alpha: 0 } } },
            load: { inflight: new Set([{ url: 'https://cdn.test/sprites/0004/manifest.json?v=2' }]) },
        };
        TestBed.configureTestingModule({ providers: [
            { provide: SceneService, useValue: { getCurrentScene: () => (opts.scene === undefined ? scene : opts.scene) } },
            { provide: SceneLoadingService, useValue: { curtain: () => null } },
            { provide: GraphicsSettingsService, useValue: { preset: signal('low'), mode: signal('auto') } },
            { provide: FailedRequestsService, useValue: { summary: () => ({ total: 1, newest: ['/version.json'] }) } },
            { provide: SaveService, useValue: { getTownLook: opts.save ?? (async () => ({ leader: LEADER, look: LEADER })) } },
            { provide: StoryStateService, useValue: { beatsSeen: async () => ({ last: 'spine.square.pond', seen: 3 }) } },
            { provide: DungeonRunService, useValue: { isActive: () => opts.runActive ?? false, floorSeed: (floor: number) => floorSeedFrom(RUN_SEED, floor) } },
            // The store keeps the last run's floor and leader while the player is in town.
            { provide: DungeonTurnStore, useValue: { floorNumber: () => 5, playerEntity: () => ({ id: 'SECRET ID', speciesName: 'Charmander', position: { x: 12, y: 30 } }) } },
        ] });
        return { service: TestBed.inject(PictureFactsService), loop, events };
    }
    const RUN_SEED = 12345;
    const LEADER = { id: 'a', species: 'Charmander', dexNo: 4, shiny: true, nickname: 'SECRET NAME', partySlot: 0 };

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('reads the running game, the save and the requests, and no nickname', async () => {
        const { service, loop, events } = setup();
        const reading = service.read();
        loop.frame += 12;
        await vi.advanceTimersByTimeAsync(BALANCE.bugReport.loopReadMs);
        const rows = await reading;
        expect(rows.map(row => row.where)).toEqual(['state/picture', 'state/player']);
        expect(rows[0].message).toContain('context LOST; loop 12 in 250 ms; picture unread; camera 0, fade 0');
        expect(rows[1].message).toBe('leader 0004 shiny; story spine.square.pond (3 seen); no answer 1: /version.json; waiting 1: /sprites/0004/manifest.json');
        expect(JSON.stringify(rows)).not.toContain('SECRET');
        expect(events.listenerCount('postrender')).toBe(0);
    });

    const playerRow = async (opts: Parameters<typeof setup>[0]) => {
        const reading = setup(opts).service.read();
        await vi.advanceTimersByTimeAsync(BALANCE.bugReport.loopReadMs);
        return (await reading).find(row => row.where === 'state/player')?.message ?? '';
    };

    it('on a dungeon floor, gives the seed the floor was built from, the generator and the leader’s tile', async () => {
        const line = await playerRow({ sceneKey: Scenes.Dungeon, runActive: true });
        expect(line).toContain(`floor seed ${floorSeedFrom(RUN_SEED, 5)}, generator ${GENERATOR_VERSION}, tile 12,30; leader 0004 shiny`);
        expect(line).not.toContain('SECRET');
    });

    it.each([
        ['in town', false],
        ['in town while the next run starts, with the last floor still in the store', true],
    ])('%s, adds nothing', async (_, runActive) => {
        expect(await playerRow({ runActive })).toBe(
            'leader 0004 shiny; story spine.square.pond (3 seen); no answer 1: /version.json; waiting 1: /sprites/0004/manifest.json');
    });

    it('is never held up or failed by a save that does not answer, or a game that is not there', async () => {
        const hung = setup({ save: () => new Promise(() => undefined), scene: null });
        const reading = hung.service.read();
        await vi.advanceTimersByTimeAsync(BALANCE.bugReport.saveReadMs);
        const rows = await reading;
        expect(rows.map(row => row.where)).toEqual(['state/player']);
        expect(rows[0].message).toMatch(/^leader unknown; story spine/);
    });
});
