import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Scenes } from '../../../../shared/enums/scenes';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { FakeDatabaseService } from '../../../../core/services/sync/restore-db.testing';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { MapPreviewStateService } from '../../../../core/services/dev-state/map-preview-state.service';
import { STORY_DEV_BACKUP_KEY, StoryDevStateService } from '../../../../core/services/dev-state/story-dev-state.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { FeatureGateService } from '../feature-gate.service';
import { StoryStageService } from './story-stage.service';
import { SceneLedgerStageService } from './scene-ledger-stage.service';

/**
 * PS-6's second acceptance (doc 90 §1.4, §2): a player's story played on a
 * map stage leaves the real save byte-identical.
 *
 * The real `SaveService` and `SyncService` over the in-memory database the
 * restore specs use, and the real `SceneLedgerStageService.openMapStage`
 * around a sitting that travels to two maps and writes to the save the way
 * a map can on arrival (money from a gift, a story flag, a beat, a bag row,
 * the profile's team name). Only the travel itself is a stand-in: no Phaser.
 * After `close`, the save blob is the parked one to the byte, apart from
 * the build stamp `buildSaveBlob` puts on every blob it builds (`savedAt`),
 * and every row of every collection holds the same fields with the same
 * values (an import may write a row's fields in another order).
 *
 * The hero below carries the quiz's nature on its roster entry, which the
 * save contract did not declare until this ticket: every park and put back
 * (and every cloud round trip) dropped it.
 */

const ORIGIN = { x: 412, y: 300 };

function setup(opts: { company?: boolean } = {}) {
    const db = new FakeDatabaseService();
    const entered: string[] = [];
    const reset = vi.fn();
    const scene = {
        scene: { key: Scenes.DistrictSouth as string },
        sys: { settings: { data: { from: 'south-gate' } } },
        player: { inputLocked: false, sprite: { ...ORIGIN, body: { reset } } },
        cutsceneActive: false,
    };
    const stage = {
        withLoopAsleep: async <T>(work: () => Promise<T>) => work(),
        leaveDungeonIfIn: async () => undefined,
        enterScene: vi.fn(async (key: string, _watch: unknown, data: object) => {
            entered.push(`${key} ${JSON.stringify(data)}`);
            scene.scene.key = key;
            return true;
        }),
        waitForControl: vi.fn(async () => true),
        hasControl: () => true,
        currentScene: () => scene,
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: db },
            { provide: StoryStageService, useValue: stage },
            { provide: UnlockLedgerStore, useValue: { queued: async () => [], settle: async () => undefined } },
            { provide: ProgressService, useValue: { whenLoaded: async () => undefined } },
            { provide: ProgressionService, useValue: { refresh: async () => ({ dungeons: new Set() }) } },
            { provide: FeatureGateService, useValue: { refresh: async () => ({}) } },
            { provide: StoryStateService, useValue: { hasBeat: async () => false } },
            { provide: DialogService, useValue: { closeAll: vi.fn(), hasOpenDialogs: () => false } },
            { provide: PartySessionService, useValue: { hasCompany: signal(opts.company ?? false) } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
        ],
    });
    return {
        db,
        save: TestBed.inject(SaveService),
        sync: TestBed.inject(SyncService),
        service: TestBed.inject(SceneLedgerStageService),
        preview: TestBed.inject(MapPreviewStateService),
        parked: TestBed.inject(StoryDevStateService),
        entered,
        reset,
    };
}

/** A blob without the build stamp every `buildSaveBlob` puts on (`savedAt`, the clock's now). */
function content(blob: object): string {
    const { savedAt: _stamp, ...rest } = blob as { savedAt?: unknown };
    return JSON.stringify(rest);
}

/** A value with every object's keys in order: a row's fields, whatever order a write left them in. */
function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]));
    }
    return value;
}

/** Every row of every collection, field by field. */
async function rows(db: FakeDatabaseService): Promise<string> {
    const out: Record<string, unknown[]> = {};
    for (const [name, collection] of Object.entries(await db.collections())) {
        out[name] = (await collection.find().exec()).map(doc => canonical(doc.toJSON()));
    }
    return JSON.stringify(out);
}

describe('a map-stage play leaves the real save byte-identical (doc 90 PS-6)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem(STORY_DEV_BACKUP_KEY);
    });

    it('parks the save, lets the maps write to a copy, and puts it back to the byte', async () => {
        const t = setup();
        await t.save.updateProfile({ teamName: 'Team Wire', money: 400, bankMoney: 1200, rankPoints: 90, storyFlags: { 'act1-awakening': true } });
        await t.save.completeQuiz('Calm', 'Cyndaquil');
        expect((await t.save.getRoster())[0]?.quizNature, 'the hero carries its own nature').toBe('Calm');
        await t.save.recruitPartner('Totodile');
        await t.save.addToBag('oran_berry', 2);
        const before = await t.sync.buildSaveBlob();
        const beforeRows = await rows(t.db);

        const opened = await t.service.openMapStage();
        expect(opened.ok).toBe(true);
        if (!opened.ok) return;
        expect(t.parked.replaying(), 'the real save is parked as a replay').toBe(true);
        expect(t.service.status()).toMatchObject({ phase: 'playing', story: true });

        expect(await opened.visit.goTo('town:square')).toBe(true);
        expect(t.preview.active(), 'the map is entered in quiet: no beat, no checkpoint').toBe(true);
        // What a map may write on arrival or while it stands there.
        await t.save.updateProfile({ money: 9_999, teamName: 'Someone Else' });
        await t.save.setStoryFlag('square-gift-given');
        await t.save.addToBag('reviver_seed', 1);
        expect(await opened.visit.goTo('camps:cliff')).toBe(true);
        expect(t.preview.terrain(), 'a camp stands on its own ground').toBe('cliff');
        await t.save.updateProfile({ rankPoints: 5_000 });

        await opened.visit.close();
        expect(t.entered).toEqual([`${Scenes.HubWorld} {}`, `${Scenes.Plot} {}`, `${Scenes.DistrictSouth} {"from":"south-gate"}`]);
        expect(t.reset).toHaveBeenCalledWith(ORIGIN.x, ORIGIN.y);
        expect(t.preview.active()).toBe(false);
        expect(t.parked.active()).toBe(false);
        expect(t.service.status()).toBeNull();

        const after = await t.sync.buildSaveBlob();
        expect(content(after)).toBe(content(before));
        expect(await rows(t.db)).toBe(beforeRows);
    });

    it('is refused in company, and over a replay or a preview already up', async () => {
        expect(await setup({ company: true }).service.openMapStage()).toEqual({ ok: false, reason: 'company' });
        TestBed.resetTestingModule();
        const t = setup();
        t.preview.begin('town:square');
        expect(await t.service.openMapStage()).toEqual({ ok: false, reason: 'busy' });
        t.preview.end();
        const first = await t.service.openMapStage();
        expect(first.ok).toBe(true);
        expect(await t.service.openMapStage()).toEqual({ ok: false, reason: 'busy' });
        if (first.ok) await first.visit.close();
    });

    it('goes only to a map stage, and nowhere once Leave was pressed', async () => {
        const t = setup();
        const opened = await t.service.openMapStage();
        if (!opened.ok) throw new Error('not opened');
        expect(await opened.visit.goTo('town:cafe')).toBe(false);
        expect(await opened.visit.goTo('boss:mt-thunder')).toBe(false);
        t.service.leave();
        expect(opened.visit.left()).toBe(true);
        expect(await opened.visit.goTo('town:square')).toBe(false);
        expect(t.entered).toEqual([]);
        await opened.visit.close();
        expect(t.parked.active()).toBe(false);
    });
});
