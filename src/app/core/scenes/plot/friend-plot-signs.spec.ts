import { Subject } from 'rxjs';
import { PlotScene } from './plot.scene';
import { FriendPlotSignDialogComponent } from '../../../shared/components/dialog/friend-plot-sign-dialog/friend-plot-sign-dialog.component';
import type { FriendPlotsRead } from '../../services/home/friend-plots.service';
import { CELL_PX } from './interior-set';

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
        editor: { tier: () => 1 },
        anchors: {} as Record<string, { x: number; y: number }>,
        plotSigns: new Map(),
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
        friendPlots: { plots: vi.fn(async () => read(null)) },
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

const map = (...names: string[]) => ({
    stations: [
        { name: 'house', x: 100, y: 100 },
        { name: 'sign', x: 200, y: 200 },
        ...names.map((name, index) => ({ name, x: 300 + index * 24, y: 150 })),
    ],
});

describe('friend-plot signs on the plot scene', () => {
    it('reads each slot\'s sign off the map\'s plot_<n> points, and nothing else', () => {
        const { scene } = subject();
        call(scene, 'onMapRead', map('plot_0', 'plot_2', 'plot_9', 'plotted'));
        expect(Object.keys(scene.anchors).sort()).toEqual(['door', 'plot-0', 'plot-2', 'sign']);
        expect(scene.anchors['plot-2']).toEqual({ x: 324, y: 150 });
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
        call(scene, 'onMapRead', map('plot_0', 'plot_1'));
        await call(scene, 'loadFriendPlots');
        expect(scene.friendPlots.plots).toHaveBeenCalledWith('mine');
        expect(images.map(image => [image.x, image.y])).toEqual([[300, 150], [324, 150]]);
        expect(labels.map(label => label.text)).toEqual([
            'story.home.plots.sign.for-sale|1', 'story.home.plots.sign.for-sale|2',
        ]);
        // Graded like the road sign, so it does not stand in daylight at night.
        expect(scene.registerLightingArt).toHaveBeenCalledWith({ sprite: images[0], kind: 'surface' });
        const keys = () => (call(scene, 'promptTargets') as { key: string }[]).map(target => target.key).sort();
        expect(keys()).toEqual(['door', 'plot-0', 'plot-1', 'sign']);
        expect(call(scene, 'promptLabel', 'plot-1')).toBe('story.home.plots.sign.for-sale|2');

        scene.friendPlots.plots.mockResolvedValueOnce(read(5));
        await call(scene, 'loadFriendPlots');
        expect(images).toHaveLength(2);
        expect(labels.map(label => label.text)).toEqual([
            'story.home.plots.sign.for-sale|1', 'story.home.plots.sign.owned|Team 5',
        ]);
        expect(call(scene, 'promptLabel', 'plot-1')).toBe('story.home.plots.sign.owned|Team 5');
    });

    it('a live visit takes the signs down and the walk-ups with them', async () => {
        const { scene, images } = subject();
        call(scene, 'onMapRead', map('plot_0'));
        await call(scene, 'loadFriendPlots');
        scene.visits.visit = () => ({ kind: 'live', plotKey: 'peer-9', teamName: 'Team 9' });
        await call(scene, 'loadFriendPlots');
        expect(images[0].destroy).toHaveBeenCalled();
        expect((call(scene, 'promptTargets') as { key: string }[]).map(target => target.key)).not.toContain('plot-0');
        expect(call(scene, 'openAnchor', 'plot-0')).toBe(false);
    });

    it('an older read never overwrites a newer one', async () => {
        const { scene, labels } = subject();
        call(scene, 'onMapRead', map('plot_1'));
        let first!: (value: FriendPlotsRead) => void;
        scene.friendPlots.plots.mockImplementationOnce(() => new Promise(resolve => { first = resolve; }));
        const older = call(scene, 'loadFriendPlots') as Promise<void>;
        scene.friendPlots.plots.mockResolvedValueOnce(read(5));
        await call(scene, 'loadFriendPlots');
        first(read(null));
        await older;
        expect(labels.at(-1)!.text).toBe('story.home.plots.sign.owned|Team 5');
    });

    it('walking up opens that slot\'s sign; a change is read back and its line said', async () => {
        const host = { kind: 'async', plotKey: 'async:328', teamName: 'Team 328', owner: card(328) };
        const { scene, closed } = subject(host);
        call(scene, 'onMapRead', map('plot_0', 'plot_1'));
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

    it('a sign closed with nothing changed reads nothing and says nothing', async () => {
        const { scene, closed } = subject();
        call(scene, 'onMapRead', map('plot_0'));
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
        call(scene, 'onMapRead', map('plot_0', 'plot_1', 'plot_2'));
        call(scene, 'arriveAtPlotSign');
        expect(scene.placeLeader).toHaveBeenCalledExactlyOnceWith(348, 150 + CELL_PX);
        expect(scene.player.face).toHaveBeenCalledWith('up');
        // Back out of the host's house, or a second staging: not another arrival.
        call(scene, 'arriveAtPlotSign');
        expect(scene.placeLeader).toHaveBeenCalledOnce();
    });

    it('an ordinary visit, a map with no such sign, or a walk out of the house arrives as before', () => {
        const plain = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328' });
        call(plain.scene, 'onMapRead', map('plot_0'));
        call(plain.scene, 'arriveAtPlotSign');
        const unmapped = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', plotSlot: 1 });
        call(unmapped.scene, 'onMapRead', map('plot_0'));
        call(unmapped.scene, 'arriveAtPlotSign');
        const fromRoom = subject({ kind: 'async', plotKey: 'async:328', teamName: 'Team 328', plotSlot: 0 });
        fromRoom.scene.arrivedFrom = 'room';
        call(fromRoom.scene, 'onMapRead', map('plot_0'));
        call(fromRoom.scene, 'arriveAtPlotSign');
        for (const { scene } of [plain, unmapped, fromRoom]) expect(scene.placeLeader).not.toHaveBeenCalled();
    });
});
