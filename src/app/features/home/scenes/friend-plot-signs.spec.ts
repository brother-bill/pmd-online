import { Subject } from 'rxjs';
import { houseModelSetbackWorld } from '../lib/house-model-footprint';
import { PlotScene } from './plot.scene';
import { FriendPlotSignDialogComponent } from '../ui/dialog/friend-plot-sign-dialog/friend-plot-sign-dialog.component';
import type { FriendPlotsRead } from '../services/friend-plots.service';
import { CELL_PX } from './interior-set';
import { FRIEND_PLOT_SIGNS, friendLotRoom, showHouseFor } from '../config/friend-plots';
import { signal } from '@angular/core';
import { WARES_STALLS } from '../config/wares-stall';

/**
 * The plot scene's half of the friend plots (doc 22 §6.4, ticket #2018):
 * where the slots' signs come from, whose road they are, what a walk-up
 * opens, and where a deed holder arriving from My deeds is put down.
 */
type Methods = Record<string, (...args: unknown[]) => unknown>;
const methods = PlotScene.prototype as unknown as Methods;
const call = (subject: object, name: string, ...args: unknown[]) => methods[name].call(subject, ...args);

const card = (userId: number) => ({
    userId, teamName: `Team ${userId}`, alias: `Calm Eevee #${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 2,
});
const read = (owner: number | null): FriendPlotsRead => ({
    ok: true,
    plots: [0, 1, 2].map(slot => ({
        slot, owner: slot === 1 && owner !== null ? card(owner) : null, mayDecorate: false,
        placed: [], version: 0, updatedAt: '2026-10-16T00:00:00Z',
    })),
    viewer: { isFriend: true, canBuy: true, ownedSlot: null },
});

function subject(visit: Record<string, unknown> | null = null) {
    const images: { x: number; y: number; destroy: ReturnType<typeof vi.fn> }[] = [];
    const labels: { text: string; setText: (text: string) => unknown; destroy: ReturnType<typeof vi.fn> }[] = [];
    const chain = <T extends object>(target: T) => Object.assign(target, {
        setOrigin: () => target, setDepth: () => target,
    });
    const closed = new Subject<unknown>();
    const fields = {
        roomScene: false,
        arrivedFrom: 'hub',
        terrain: { id: 'forest', water: false, descriptor: { mapJson: 'maps/forest.json' } },
        editor: { tier: () => 1, plotView: () => null },
        // Forest's 3D view is the camp lane's to switch on: none here, so no camp is lent.
        camp3dWalk: { pilots: () => false },
        anchors: {} as Record<string, { x: number; y: number }>,
        plotSigns: new Map(),
        // No ground pickups drawn: the walk-ups here are the signs' alone.
        pickupSprites: new Map(),
        plotRead: null as FriendPlotsRead | null,
        plotReadTicket: 0,
        plotArrivalOperation: -1,
        dialogBusy: false,
        visitBusy: false,
        visits: { visit: () => visit, operation: () => 3 },
        scene: { isActive: () => true },
        stageOwns: () => true,
        textures: { exists: () => true },
        add: { image: (x: number, y: number) => {
            const image = chain({ x, y, destroy: vi.fn() });
            images.push(image);
            return image;
        } },
        addDistrictText: (_x: number, _y: number, text: string) => {
            const label = chain({ text, setText(next: string) { label.text = next; return label; }, destroy: vi.fn() });
            labels.push(label);
            return label;
        },
        registerLightingArt: vi.fn(),
        storyText: (key: string, params?: Record<string, string>) => (params ? `${key}|${Object.values(params).join('|')}` : key),
        friendPlots: {
            plots: vi.fn(async () => read(null)),
            lot: signal<unknown>(null),
            viewerId: signal<number | null>(null),
        },
        dialogService: { open: vi.fn(() => ({ closed })) },
        sayLines: vi.fn(async () => undefined),
        placeLeader: vi.fn(),
        player: { face: vi.fn() },
        yardSize: () => ({ w: 5, h: 5 }),
        spawnPoint: { x: 0, y: 0 },
    };
    // The real prototype under the fixture, so the methods call each other.
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, fields) as typeof fields;
    return { scene, images, labels, closed };
}

const map = () => ({
    stations: [
        { name: 'house', x: 100, y: 100 },
        { name: 'sign', x: 200, y: 200 },
        // A station named like a slot is NOT a slot: the table is.
        { name: 'plot_0', x: 1, y: 1 },
    ],
});
const FOREST = FRIEND_PLOT_SIGNS.forest;

/** The scene's `enterInterior` as a walk that got through: it leaves `departing` set, as the real one does. */
function walkIn() {
    return vi.fn(async function (this: { departing: boolean }) {
        this.departing = true;
    });
}

describe('friend-plot signs on the plot scene', () => {
    it('stands each slot\'s sign where the terrain\'s row in FRIEND_PLOT_SIGNS says', () => {
        const { scene } = subject();
        call(scene, 'onMapRead', map());
        // …and Sudowoodo's stall, on the owner's own camp (`wares-stall.ts`).
        expect(Object.keys(scene.anchors).sort()).toEqual(['door', 'plot-0', 'plot-1', 'plot-2', 'sign', 'wares']);
        expect([0, 1, 2].map(slot => scene.anchors[`plot-${slot}`])).toEqual(FOREST);
        expect(scene.anchors['wares']).toEqual(WARES_STALLS.forest);
    });

    it("stands no stall on a visit: Sudowoodo's Wares are the owner's own camp's", () => {
        const { scene } = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', owner: card(328) });
        call(scene, 'onMapRead', map());
        expect(scene.anchors['wares']).toBeUndefined();
    });

    it('at home the road is mine; on an account visit it is the host\'s; a live or model visit has none', () => {
        expect(call(subject().scene, 'plotHost')).toEqual({ mine: true });
        expect(call(subject({ kind: 'async', plotKey: 'async:328', teamName: 'Old name', owner: card(328) }).scene, 'plotHost'))
            .toEqual({ mine: false, userId: 328, teamName: 'Team 328' });
        expect(call(subject({ kind: 'async', plotKey: 'async:41', teamName: 'Team 41' }).scene, 'plotHost'))
            .toEqual({ mine: false, userId: 41, teamName: 'Team 41' });
        expect(call(subject({ kind: 'live', plotKey: 'peer-9', teamName: 'Team 9' }).scene, 'plotHost')).toBeNull();
        expect(call(subject({ kind: 'model', plotKey: 'model:bidoof', teamName: 'Team Bidoof' }).scene, 'plotHost')).toBeNull();
    });

    it('stands a For sale sign on every slot the map carries, then the holder\'s name once sold', async () => {
        const { scene, images, labels } = subject();
        call(scene, 'onMapRead', map());
        await call(scene, 'loadFriendPlots');
        expect(scene.friendPlots.plots).toHaveBeenCalledWith('mine');
        expect(images.map(image => ({ x: image.x, y: image.y }))).toEqual(FOREST);
        expect(labels.map(label => label.text)).toEqual([
            'story.home.plots.sign.for-sale|1', 'story.home.plots.sign.for-sale|2', 'story.home.plots.sign.for-sale|3',
        ]);
        // Graded like the road sign, so it does not stand in daylight at night.
        expect(scene.registerLightingArt).toHaveBeenCalledWith({ sprite: images[0], kind: 'surface' });
        const keys = () => (call(scene, 'promptTargets') as { key: string }[]).map(target => target.key).sort();
        expect(keys()).toEqual(['door', 'plot-0', 'plot-1', 'plot-2', 'sign', 'wares']);
        expect(call(scene, 'promptLabel', 'plot-1')).toBe('story.home.plots.sign.for-sale|2');

        scene.friendPlots.plots.mockResolvedValueOnce(read(5));
        await call(scene, 'loadFriendPlots');
        expect(images).toHaveLength(3);
        expect(labels.map(label => label.text)).toEqual([
            'story.home.plots.sign.for-sale|1', 'story.home.plots.sign.owned|Team 5', 'story.home.plots.sign.for-sale|3',
        ]);
        expect(call(scene, 'promptLabel', 'plot-1')).toBe('story.home.plots.sign.owned|Team 5');
    });

    it('hands the 3D camp each slot\'s point and the words its sign reads, then the words as they change (doc 76 P4)', async () => {
        const { scene } = subject();
        call(scene, 'onMapRead', map());
        // Before the road is read: every slot placed, none standing.
        expect(call(scene, 'lotSignFacts')).toEqual(FOREST.map((point, slot) => ({ slot, ...point, label: null })));
        expect(call(scene, 'lotSignFrames')).toEqual([]);
        await call(scene, 'loadFriendPlots');
        const forSale = (slot: number) => `story.home.plots.sign.for-sale|${slot + 1}`;
        expect(call(scene, 'lotSignFacts')).toEqual(FOREST.map((point, slot) => ({ slot, ...point, label: forSale(slot) })));
        expect(call(scene, 'lotSignFrames')).toEqual([0, 1, 2].map(slot => ({ slot, label: forSale(slot) })));
        // A slot sold under an open view: the frame says so.
        scene.friendPlots.plots.mockResolvedValueOnce(read(5));
        await call(scene, 'loadFriendPlots');
        expect(call(scene, 'lotSignFrames')).toEqual([
            { slot: 0, label: forSale(0) }, { slot: 1, label: 'story.home.plots.sign.owned|Team 5' }, { slot: 2, label: forSale(2) },
        ]);
        // A live visit's road has no signs: none stand in 3D either.
        scene.visits.visit = () => ({ kind: 'live', plotKey: 'peer-9', teamName: 'Team 9' });
        await call(scene, 'loadFriendPlots');
        expect(call(scene, 'lotSignFrames')).toEqual([]);
        expect((call(scene, 'lotSignFacts') as { label: string | null }[]).map(sign => sign.label)).toEqual([null, null, null]);
    });

    it('a live visit takes the signs down and the walk-ups with them', async () => {
        const { scene, images } = subject();
        call(scene, 'onMapRead', map());
        await call(scene, 'loadFriendPlots');
        scene.visits.visit = () => ({ kind: 'live', plotKey: 'peer-9', teamName: 'Team 9' });
        await call(scene, 'loadFriendPlots');
        expect(images[0].destroy).toHaveBeenCalled();
        expect((call(scene, 'promptTargets') as { key: string }[]).map(target => target.key)).not.toContain('plot-0');
        expect(call(scene, 'openAnchor', 'plot-0')).toBe(false);
    });

    it('an older read never overwrites a newer one', async () => {
        const { scene, labels } = subject();
        call(scene, 'onMapRead', map());
        let first!: (value: FriendPlotsRead) => void;
        scene.friendPlots.plots.mockImplementationOnce(() => new Promise(resolve => { first = resolve; }));
        const older = call(scene, 'loadFriendPlots') as Promise<void>;
        scene.friendPlots.plots.mockResolvedValueOnce(read(5));
        await call(scene, 'loadFriendPlots');
        first(read(null));
        await older;
        expect(labels[1].text).toBe('story.home.plots.sign.owned|Team 5');
    });

    it('walking up opens that slot\'s sign; a change is read back and its line said', async () => {
        const host = { kind: 'async', plotKey: 'async:328', teamName: 'Team 328', owner: card(328) };
        const { scene, closed } = subject(host);
        call(scene, 'onMapRead', map());
        await call(scene, 'loadFriendPlots');
        expect(scene.friendPlots.plots).toHaveBeenLastCalledWith(328);
        expect(call(scene, 'openAnchor', 'plot-1')).toBe(true);
        await vi.waitFor(() => expect(scene.dialogService.open).toHaveBeenCalled());
        expect(scene.dialogService.open).toHaveBeenCalledWith(FriendPlotSignDialogComponent, expect.objectContaining({
            data: { host: { mine: false, userId: 328, teamName: 'Team 328' }, slot: 1, read: read(null) },
        }));
        expect(scene.dialogBusy).toBe(true);
        closed.next({ changed: true, doneKey: 'story.home.plots.done.bought' });
        closed.complete();
        await vi.waitFor(() => expect(scene.sayLines).toHaveBeenCalledWith(['story.home.plots.done.bought']));
        expect(scene.friendPlots.plots).toHaveBeenCalledTimes(2);
        expect(scene.dialogBusy).toBe(false);
    });

    it('a sign closed by its X after a change still reads the slots back', async () => {
        const { scene, closed } = subject();
        const ref = { closed, componentInstance: { changed: true } };
        scene.dialogService.open.mockImplementationOnce(() => ref);
        call(scene, 'onMapRead', map());
        await call(scene, 'loadFriendPlots');
        call(scene, 'openAnchor', 'plot-0');
        await vi.waitFor(() => expect(scene.dialogService.open).toHaveBeenCalled());
        closed.complete();
        await vi.waitFor(() => expect(scene.dialogBusy).toBe(false));
        expect(scene.friendPlots.plots).toHaveBeenCalledTimes(2);
        expect(scene.sayLines).not.toHaveBeenCalled();
    });

    it('a sign closed with nothing changed reads nothing and says nothing', async () => {
        const { scene, closed } = subject();
        call(scene, 'onMapRead', map());
        await call(scene, 'loadFriendPlots');
        call(scene, 'openAnchor', 'plot-0');
        await vi.waitFor(() => expect(scene.dialogService.open).toHaveBeenCalled());
        closed.next({ changed: false });
        closed.complete();
        await vi.waitFor(() => expect(scene.dialogBusy).toBe(false));
        expect(scene.friendPlots.plots).toHaveBeenCalledTimes(1);
        expect(scene.sayLines).not.toHaveBeenCalled();
    });

    it('My deeds → Visit puts the deed holder below their own sign, once per visit', () => {
        const { scene } = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', plotSlot: 2 });
        call(scene, 'onMapRead', map());
        call(scene, 'arriveAtPlotSign');
        expect(scene.placeLeader).toHaveBeenCalledExactlyOnceWith(FOREST[2].x, FOREST[2].y + CELL_PX);
        expect(scene.player.face).toHaveBeenCalledWith('up');
        // Back out of the host's house, or a second staging: not another arrival.
        call(scene, 'arriveAtPlotSign');
        expect(scene.placeLeader).toHaveBeenCalledOnce();
    });

    it('an ordinary visit, a slot with no sign, or a walk out of the house arrives as before', () => {
        const plain = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328' });
        call(plain.scene, 'onMapRead', map());
        call(plain.scene, 'arriveAtPlotSign');
        const unmapped = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', plotSlot: 1 });
        call(unmapped.scene, 'onMapRead', map());
        delete unmapped.scene.anchors['plot-1'];
        call(unmapped.scene, 'arriveAtPlotSign');
        const fromRoom = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', plotSlot: 0 });
        fromRoom.scene.arrivedFrom = 'room';
        call(fromRoom.scene, 'onMapRead', map());
        call(fromRoom.scene, 'arriveAtPlotSign');
        for (const { scene } of [plain, unmapped, fromRoom]) expect(scene.placeLeader).not.toHaveBeenCalled();
    });
    describe('a slot\'s own view (option A)', () => {
        it('Look around hands the room scene the slot: the show home while unsold', async () => {
            const { scene, closed } = subject();
            const enterInterior = walkIn();
            Object.assign(scene, { enterInterior, departing: false, player: { face: vi.fn(), sprite: {} } });
            call(scene, 'onMapRead', map());
            await call(scene, 'loadFriendPlots');
            call(scene, 'openAnchor', 'plot-2');
            await vi.waitFor(() => expect(scene.dialogService.open).toHaveBeenCalled());
            closed.next({ changed: false, enter: true });
            closed.complete();
            await vi.waitFor(() => expect(enterInterior).toHaveBeenCalled());
            expect(scene.friendPlots.lot()).toEqual({ slot: 2, room: friendLotRoom(2, null), sold: false, operation: 3, edit: null });
        });

        it('lends the slot the camp its sign stands on, on a camp the 3D view draws (owner 2026-11-05)', async () => {
            const { scene } = subject();
            const painting = { key: 'below-snow', image: 'maps/snow.png', w: 640, h: 480 };
            Object.assign(scene, {
                enterInterior: walkIn(), departing: false, player: { face: vi.fn(), sprite: {} },
                terrain: { id: 'snow', water: false, descriptor: {} },
                camp3dWalk: { pilots: (id: string) => id === 'snow' },
                campFacts: () => ({ painting }),
                doorPoint: () => ({ x: 312, y: 200 }),
            });
            await call(scene, 'enterLot', 2);
            expect(scene.friendPlots.lot()).toMatchObject({ slot: 2, camp: { terrainId: 'snow', painting, door: { x: 312, y: 200 } } });
        });

        it('a walk in that is called off takes the slot\'s view with it, so the house\'s door leads home', async () => {
            const { scene } = subject();
            // The real `enterInterior` leaves `departing` false when it bails
            // (a failed handoff, a visit that moved): nothing walked in.
            Object.assign(scene, { enterInterior: vi.fn(async () => undefined), departing: false, player: { face: vi.fn(), sprite: {} } });
            await call(scene, 'enterLot', 2);
            expect(scene.friendPlots.lot()).toBeNull();
        });

        it('…and the holder\'s lot once sold', async () => {
            const { scene } = subject();
            Object.assign(scene, { enterInterior: walkIn(), departing: false, player: { face: vi.fn(), sprite: {} } });
            scene.plotRead = read(5);
            await call(scene, 'enterLot', 1);
            expect(scene.friendPlots.lot()).toMatchObject({ slot: 1, sold: true, room: { w: 9, h: 9, placed: [] } });
        });

        it('only the room scene, under the same visit, draws a slot instead of the house', () => {
            const { scene } = subject();
            const lot = { slot: 0, room: friendLotRoom(0, null), sold: false, operation: 3 };
            scene.friendPlots.lot.set(lot);
            expect(call(scene, 'lotView')).toBeNull();
            scene.roomScene = true;
            expect(call(scene, 'lotView')).toBe(lot);
            expect(call(scene, 'viewRoom')).toBe(lot.room);
            expect(call(scene, 'presenceRoom')).toBe('lot-0');
            scene.visits.operation = () => 4;
            expect(call(scene, 'lotView')).toBeNull();
        });

        it('stands the show house on the centre cell while unsold, and nothing once sold', () => {
            // Show home 0's yard is the 7×7 default (#4606): its centre cell is (3,3).
            const { scene } = subject();
            Object.assign(scene, { roomScene: true, sheetLoader: { textureKey: (_kind: string, sheet: string) => `objects-${sheet}`, get: () => undefined } });
            const room = friendLotRoom(0, null);
            scene.friendPlots.lot.set({ slot: 0, room, sold: false, operation: 3 });
            const art = call(scene, 'yardGroundArt', room) as { ground: unknown; house: { door: { x: number; y: number } } | null };
            expect(art.ground).toBeNull();
            expect(art.house?.door).toEqual({ x: 3 * CELL_PX + CELL_PX / 2, y: 3 * CELL_PX + CELL_PX / 2 });
            scene.friendPlots.lot.set({ slot: 0, room, sold: true, operation: 3 });
            expect((call(scene, 'yardGroundArt', room) as { house: unknown }).house).toBeNull();
        });

        it('hands the 3D view the same ground: the show home on its centre cell while unsold, bare once sold', () => {
            const { scene } = subject();
            Object.assign(scene, {
                roomScene: true,
                sheetLoader: { exists: () => true },
                loadedHouseVisual: () => null,
                // Visiting is read-only, and the own yard's facts are withheld then — a slot's are not.
                visits: { ...scene.visits, readOnly: () => true },
            });
            const room = friendLotRoom(0, null);
            scene.friendPlots.lot.set({ slot: 0, room, sold: false, operation: 3 });
            const house = showHouseFor(0);
            expect(call(scene, 'home3dYardFacts')).toEqual({
                ground: null,
                supports: [],
                house: { structure: house.id, sheet: house.sheet, w: house.art.w, h: house.art.h, door: { x: 3 * CELL_PX + CELL_PX / 2, y: 3 * CELL_PX + CELL_PX / 2 },
                    modelSetbacks: { [`house_${house.id}`]: houseModelSetbackWorld(`house_${house.id}`) } },
            });
            scene.friendPlots.lot.set({ slot: 0, room, sold: true, operation: 3 });
            expect(call(scene, 'home3dYardFacts')).toEqual({ ground: null, supports: [], house: null });
        });

        it('names a sold slot\'s holder on its 3D sign once read, for that slot view only', async () => {
            const { scene } = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', owner: card(328) });
            Object.assign(scene, { roomScene: true, lotHolder: signal(null) });
            scene.friendPlots.plots.mockResolvedValue(read(5));
            const lot = { slot: 1, room: friendLotRoom(1, null), sold: true, operation: 3 };
            scene.friendPlots.lot.set(lot);
            expect(call(scene, 'home3dLot')).toEqual({ slot: 1, sold: true, holder: null });
            await call(scene, 'loadLotHolder', lot);
            expect(scene.friendPlots.plots).toHaveBeenCalledWith(328);
            expect(call(scene, 'home3dLot')).toEqual({ slot: 1, sold: true, holder: 'Team 5' });
            // The next slot view this scene shows starts unnamed, and a late
            // answer for a slot view no longer on screen names nothing.
            const next = { ...lot, slot: 1 };
            scene.friendPlots.lot.set(next);
            expect(call(scene, 'home3dLot')).toEqual({ slot: 1, sold: true, holder: null });
            await call(scene, 'loadLotHolder', lot);
            expect(call(scene, 'home3dLot')).toEqual({ slot: 1, sold: true, holder: null });
            // Unsold names no holder; the road outside shows no slot at all.
            scene.friendPlots.lot.set({ ...lot, sold: false });
            expect(call(scene, 'home3dLot')).toEqual({ slot: 1, sold: false, holder: null });
            scene.roomScene = false;
            expect(call(scene, 'home3dLot')).toBeNull();
        });

        describe('the decorate gate (doc 22 §6.4)', () => {
            const enterable = (scene: object) => Object.assign(scene, {
                enterInterior: walkIn(), departing: false, player: { face: vi.fn(), sprite: {} },
            });
            const edit = (scene: { friendPlots: { lot: () => unknown } }) => (scene.friendPlots.lot() as { edit: unknown }).edit;
            /** Slot 1 held by `owner`, with or without "May decorate". */
            const held = (owner: number, mayDecorate: boolean) => {
                const plots = (read(owner) as Extract<FriendPlotsRead, { ok: true }>).plots
                    .map(plot => (plot.slot === 1 ? { ...plot, mayDecorate } : plot));
                return { ok: true as const, plots, viewer: { isFriend: true, canBuy: false, ownedSlot: 1 } };
            };
            const host = { kind: 'async', plotKey: 'async:328', teamName: 'Old name', owner: card(328) };

            it('opens on my own deed on a friend\'s road, frozen until the host says yes', async () => {
                const { scene } = subject(host);
                enterable(scene);
                scene.friendPlots.viewerId.set(5);
                scene.plotRead = held(5, false);
                await call(scene, 'enterLot', 1);
                expect(edit(scene)).toEqual({ host: 328, hostName: 'Team 328', slot: 1, mayDecorate: false });
                scene.plotRead = held(5, true);
                // Back out at the sign, as the next walk would be.
                Object.assign(scene, { departing: false });
                await call(scene, 'enterLot', 1);
                expect(edit(scene)).toEqual({ host: 328, hostName: 'Team 328', slot: 1, mayDecorate: true });
            });

            it('stays shut everywhere else: another holder, an unsold slot, a guest, my own road, a model home', async () => {
                const someoneElse = subject(host).scene;
                enterable(someoneElse);
                someoneElse.friendPlots.viewerId.set(6);
                someoneElse.plotRead = held(5, true);
                await call(someoneElse, 'enterLot', 1);
                expect(edit(someoneElse)).toBeNull();
                await call(someoneElse, 'enterLot', 0);
                expect(edit(someoneElse)).toBeNull();

                const guest = subject(host).scene;
                enterable(guest);
                guest.plotRead = held(5, true);
                await call(guest, 'enterLot', 1);
                expect(edit(guest)).toBeNull();

                // At home every slot is a friend's, even one naming my own id.
                const home = subject().scene;
                enterable(home);
                home.friendPlots.viewerId.set(5);
                home.plotRead = held(5, true);
                await call(home, 'enterLot', 1);
                expect(edit(home)).toBeNull();

                const model = subject({ kind: 'model', plotKey: 'model:bidoof', teamName: 'Team Bidoof' }).scene;
                enterable(model);
                model.friendPlots.viewerId.set(5);
                model.plotRead = held(5, true);
                await call(model, 'enterLot', 1);
                expect(edit(model)).toBeNull();
            });

            it('a live host\'s road comes from its homeSnap: the signs, the gate, and the lot every peer draws', async () => {
                const plots = held(5, true).plots;
                const visit = { kind: 'live', plotKey: 'peer-9', teamName: 'Team 9', snapshot: { plots: { host: 328, plots } } };
                const { scene, labels } = subject(visit);
                enterable(scene);
                scene.friendPlots.viewerId.set(5);
                call(scene, 'onMapRead', map());
                await call(scene, 'loadFriendPlots');
                expect(call(scene, 'plotHost')).toEqual({ mine: false, userId: 328, teamName: 'Team 9' });
                expect(labels[1].text).toBe('story.home.plots.sign.owned|Team 5');
                // Only for the viewer block — the slots drawn are the snapshot's.
                expect(scene.friendPlots.plots).toHaveBeenCalledWith(328);
                await call(scene, 'enterLot', 1);
                expect(edit(scene)).toEqual({ host: 328, hostName: 'Team 9', slot: 1, mayDecorate: true });

                // The host re-read after a save and re-sent: the lot follows the
                // snapshot, never the copy the view was entered with.
                scene.roomScene = true;
                const crate = { instanceId: 'crate-1', furnitureId: 'crate', x: 2, y: 3, rot: 0, layer: 'object' };
                const saved = plots.map(plot => (plot.slot === 1 ? { ...plot, placed: [crate], version: 1 } : plot));
                visit.snapshot = { plots: { host: 328, plots: saved } };
                expect((call(scene, 'viewRoom') as { placed: unknown[] }).placed).toEqual(friendLotRoom(1, saved[1]).placed);
                expect((call(scene, 'viewRoom') as { placed: unknown[] }).placed).toHaveLength(1);
            });
        });

        it('coming back out puts the walker at that slot\'s sign and forgets the slot', async () => {
            const { scene } = subject();
            call(scene, 'onMapRead', map());
            scene.friendPlots.lot.set({ slot: 1, room: friendLotRoom(1, null), sold: false, operation: 3 });
            Object.assign(scene, {
                arrivedFrom: 'room',
                stillStaging: () => true,
                resumeOutdoorLighting: vi.fn(),
                editor: { tier: () => 1, loadForView: async () => undefined },
                refreshYardGeometry: vi.fn(),
                createSignpost: vi.fn(),
                createWaresStall: vi.fn(async () => undefined),
                createStructure: vi.fn(async () => undefined),
            });
            await call(scene, 'onDistrictCreate');
            expect(scene.placeLeader).toHaveBeenCalledExactlyOnceWith(FOREST[1].x, FOREST[1].y + CELL_PX);
            expect(scene.friendPlots.lot()).toBeNull();
        });
    });
});
