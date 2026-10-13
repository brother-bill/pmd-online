import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { WorldMapOverlayComponent } from './world-map-overlay.component';
import { WorldMapService } from '../../../../core/services/world-map/world-map.service';
import { WorldMapArtService } from '../../../../core/services/world-map/world-map-art.service';
import type {
    WorldMapArtStatus,
    WorldMapArtUrls,
} from '../../../../core/services/world-map/world-map-art.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../../core/services/progression/progression.service';
import { RaidScheduleService } from '../../../../core/services/raid/raid-schedule.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DungeonSelectDialogComponent } from '../../dialog/dungeon-select-dialog/dungeon-select-dialog.component';
import { DUNGEON_REGISTRY } from '../../../config/dungeon-registry';
import type { DungeonDef } from '../../../config/dungeon-registry';
import { PIT_ID, PIT_NAME } from '../../../config/pit-config';
import { RAID_FLOORS, raidBossLevel, raidEnemyLevel } from '../../../config/raid-config';
import { REGIONS, dungeonIdsInRegion } from '../../../config/regions.config';
import { BALANCE } from '../../../config/balance.config';
import {
    WORLD_MAP_ART,
    WORLD_MAP_EMBLEM_KEYS,
    WORLD_MAP_NODES,
    worldMapEmblemPath,
} from '../../../config/world-map.config';
import { enInstant, enText } from '../../../../../testing/en-pack';

/**
 * The world map overlay (doc 41 §9 W1's component spec): focus order, the
 * four states, a shut node staying an enabled button, and the one input
 * contract across keyboard, pad and pointer — including the second level,
 * which is a real dialog the map must defer to.
 */

/** The real en.json, so a key the map names but the pack lacks fails here. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => enInstant(key, params),
};

const HOME = 'the-hometown-wilds';
const COAST = 'the-sealed-coast';
const SPINE = 'the-spine-of-the-sky';

interface Save {
    arrived: string[];
    cleared: string[];
}

/**
 * The art service as the overlay reads it: a status and what has decoded.
 * Defaults to `missing` — the placeholder, drawn at once — so the specs
 * about input and state need not wait on a painting.
 */
function fakeArt(initial: WorldMapArtStatus = 'missing') {
    const status = signal<WorldMapArtStatus>(initial);
    const urls = signal<WorldMapArtUrls>({});
    return {
        status,
        snapshot: () => urls(),
        url: (path: string) => urls()[path] ?? null,
        ensureLoaded: vi.fn(),
        /** Everything the reveal waits on has decoded. */
        decode(): void {
            const out: Record<string, string> = {
                [WORLD_MAP_ART.backdrop]: 'cdn/backdrop.png',
                [WORLD_MAP_ART.nodeFrame]: 'cdn/node-frame.png',
            };
            for (const key of WORLD_MAP_EMBLEM_KEYS) out[worldMapEmblemPath(key)] = `cdn/${key}.png`;
            urls.set(out);
            status.set('ready');
        },
    };
}

function harness(save: Save, art = fakeArt()) {
    const pad = new Subject<{ type: string; action: string }>();
    const openDialogs = signal(0);
    const dialogClosed: Subject<unknown>[] = [];
    const dialogOpen = vi.fn((_component: unknown, _config: unknown) => {
        const closed = new Subject<unknown>();
        dialogClosed.push(closed);
        openDialogs.update(n => n + 1);
        closed.subscribe(() => openDialogs.update(n => n - 1));
        return { closed };
    });
    const scene = new BehaviorSubject<unknown>({ scene: { key: 'HubWorldScene' } });
    const week = {
        weekKey: '2026-W38',
        raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: DUNGEON_REGISTRY[0].id },
        source: 'local' as const,
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: WorldMapArtService, useValue: art },
            {
                provide: DialogService,
                useValue: {
                    hasOpenDialogs: () => openDialogs() > 0,
                    open: dialogOpen,
                    walkFocus: vi.fn(),
                },
            },
            {
                provide: ProgressService,
                useValue: {
                    isRegionArrived: (id: string) => save.arrived.includes(id),
                    isCleared: (id: string) => save.cleared.includes(id),
                    isUnlocked: (id: string) => save.cleared.includes(id),
                },
            },
            {
                provide: ProgressionService,
                useValue: {
                    refresh: async () => undefined,
                    whyRegionLocked: () => ({ kind: 'region' as const, regionId: HOME }),
                },
            },
            {
                provide: RaidScheduleService,
                useValue: { current: () => week, localWeek: () => week, resolve: async () => week },
            },
            { provide: SaveService, useValue: { hasClaimedRaid: async () => false } },
            {
                provide: SceneService,
                useValue: { getCurrentScene: () => scene.value, getSceneChanges: () => scene },
            },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const map = TestBed.inject(WorldMapService);
    const fixture = TestBed.createComponent(WorldMapOverlayComponent);
    document.body.appendChild(fixture.nativeElement);
    return { fixture, map, pad, dialogOpen, dialogClosed, scene };
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

function nodeButtons(root: HTMLElement): HTMLButtonElement[] {
    return [...root.querySelectorAll<HTMLButtonElement>('button.node')];
}

function key(
    fixture: ComponentFixture<WorldMapOverlayComponent>,
    value: string,
    init: KeyboardEventInit = {},
): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: value, cancelable: true, ...init });
    fixture.componentInstance.onKeydown(event);
    fixture.detectChanges();
    return event;
}

describe('WorldMapOverlayComponent', () => {
    let cleanup: (() => void) | undefined;
    afterEach(() => {
        cleanup?.();
        cleanup = undefined;
        TestBed.resetTestingModule();
    });

    function setup(save: Save, art?: ReturnType<typeof fakeArt>) {
        const h = harness(save, art);
        cleanup = () => {
            h.fixture.destroy();
            h.fixture.nativeElement.remove();
        };
        return h;
    }

    it('renders nothing until the gate asks for it', async () => {
        const { fixture } = setup({ arrived: [HOME], cleared: [] });
        await settle(fixture);
        expect((fixture.nativeElement as HTMLElement).querySelector('.world-map')).toBeNull();
    });

    it('draws every region as a node in road order, and opens with focus on "you are here"', async () => {
        const { fixture, map } = setup({ arrived: [HOME, COAST], cleared: [] });
        void map.open();
        await settle(fixture);
        const root = fixture.nativeElement as HTMLElement;
        const ids = nodeButtons(root).map(b => b.dataset['node']);
        // A fresh-ish save: no Pit/Raid yet (they open on the first clear,
        // exactly when their rows did), then the ten regions in road order.
        expect(ids).toEqual(REGIONS.map(r => r.id));
        expect(ids).toEqual(WORLD_MAP_NODES.filter(n => n.kind === 'region').map(n => n.id));
        const current = root.querySelector<HTMLButtonElement>('[aria-current="location"]');
        expect(current?.dataset['node']).toBe(COAST);
        expect(document.activeElement).toBe(current);
        // One tab stop, on the cursor.
        expect(root.querySelectorAll('button.node[tabindex="0"]')).toHaveLength(1);
    });

    it('states shut, open, cleared and current as different silhouettes AND words', async () => {
        const home = dungeonIdsInRegion(HOME);
        const { fixture, map } = setup({ arrived: [HOME, COAST], cleared: [...home] });
        void map.open();
        await settle(fixture);
        const root = fixture.nativeElement as HTMLElement;
        // Clearing the whole Wilds clears Tiny Woods, so the Pit and the Raid
        // are on the map too — look nodes up by id, never by position.
        const classOf = (id: string) =>
            root.querySelector<HTMLElement>(`.marker[data-node="${id}"]`)!.className;
        expect(classOf(HOME)).toContain('marker-cleared');
        expect(classOf(COAST)).toContain('marker-open');
        expect(classOf(COAST)).toContain('current');
        expect(classOf(SPINE)).toContain('marker-shut');
        // …and each state is a WORD in the accessible name, not a colour.
        const button = (id: string) => nodeButtons(root).find(b => b.dataset['node'] === id)!;
        const [homeBtn, coastBtn, spineBtn] = [button(HOME), button(COAST), button(SPINE)];
        expect(homeBtn.textContent).toContain(enText('world_map.state.cleared'));
        expect(coastBtn.textContent).toContain(enText('world_map.state.current'));
        expect(spineBtn.textContent).toContain(enText('dungeon_select.region_band_shut'));
        expect(spineBtn.textContent).toContain('Travel to Hometown Wilds first');
    });

    it('keeps a shut region an ENABLED button that opens its list', async () => {
        const { fixture, map, dialogOpen } = setup({ arrived: [HOME], cleared: [] });
        void map.open();
        await settle(fixture);
        const spine = nodeButtons(fixture.nativeElement).find(b => b.dataset['node'] === SPINE)!;
        expect(spine.disabled).toBe(false);
        expect(spine.getAttribute('aria-disabled')).toBeNull();
        spine.click();
        expect(dialogOpen).toHaveBeenCalledWith(
            DungeonSelectDialogComponent,
            expect.objectContaining({ data: { regionId: SPINE } }),
        );
    });

    it('names each node by its visible label first (2.5.3), then the whole fact', async () => {
        const { fixture, map } = setup({ arrived: [HOME], cleared: [] });
        void map.open();
        await settle(fixture);
        const home = nodeButtons(fixture.nativeElement)[0];
        const name = home.textContent!.replace(/\s+/g, ' ').trim();
        expect(name.startsWith(enText(`dungeon_select.region.${HOME}.short`))).toBe(true);
        expect(name).toContain(enText(`dungeon_select.region.${HOME}.name`));
    });

    it('puts the Pit and the Raid first once the first dungeon is cleared', async () => {
        const { fixture, map } = setup({ arrived: [HOME], cleared: ['tiny-woods'] });
        void map.open();
        await settle(fixture);
        const buttons = nodeButtons(fixture.nativeElement);
        expect(buttons.slice(0, 2).map(b => b.dataset['node'])).toEqual(['pit', 'raid']);
        expect(buttons[0].textContent).toContain(PIT_NAME);
    });

    /**
     * Player feedback 2026-09-24: a node that entered on the press that
     * selected it was the misclick that sent a team into the raid. Both
     * specials open their info pane now; the pane's Enter is the second,
     * explicit press (dungeon-select-entry.spec.ts), and its answer closes
     * the map exactly as a region's list does.
     */
    it('opens the Pit’s and the Raid’s info pane rather than entering on one press', async () => {
        const { fixture, map, dialogOpen, dialogClosed } = setup({
            arrived: [HOME],
            cleared: ['tiny-woods'],
        });
        const answer = map.open();
        await settle(fixture);
        const [pit, raid] = nodeButtons(fixture.nativeElement);
        raid.click();
        expect(dialogOpen).toHaveBeenLastCalledWith(
            DungeonSelectDialogComponent,
            expect.objectContaining({ data: { entry: 'raid' } }),
        );
        expect(map.isOpen()).toBe(true);
        dialogClosed[0].next(undefined);
        await new Promise(resolve => setTimeout(resolve, 0));
        pit.click();
        expect(dialogOpen).toHaveBeenLastCalledWith(
            DungeonSelectDialogComponent,
            expect.objectContaining({ data: { entry: 'pit' } }),
        );
        dialogClosed[1].next({ id: PIT_ID });
        expect(((await answer) as DungeonDef).id).toBe(PIT_ID);
        expect(map.isOpen()).toBe(false);
    });

    it('states the raid’s level wall on its node, not only one press in', async () => {
        const { fixture, map } = setup({ arrived: [HOME], cleared: ['tiny-woods'] });
        void map.open();
        await settle(fixture);
        const raid = nodeButtons(fixture.nativeElement)[1];
        const levels = enText('dungeon_select.level_range')
            .replace('{{min}}', String(raidEnemyLevel(1)))
            .replace('{{max}}', String(raidEnemyLevel(RAID_FLOORS)))
            .replace('{{boss}}', String(raidBossLevel()));
        expect(raid.textContent).toContain(levels);
    });

    it('moves with the arrows and opens the node with Enter; Escape backs out', async () => {
        const { fixture, map, dialogOpen } = setup({ arrived: [HOME], cleared: [] });
        const answer = map.open();
        await settle(fixture);
        const buttons = nodeButtons(fixture.nativeElement);
        // The arrows are passed by the list and land here.
        expect(key(fixture, 'ArrowRight').defaultPrevented).toBe(true);
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[1]);
        key(fixture, 'ArrowLeft');
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[0]);
        key(fixture, 'Enter');
        expect(dialogOpen).toHaveBeenCalledTimes(1);
        expect((dialogOpen.mock.calls[0][1] as { data: unknown }).data).toEqual({ regionId: HOME });
        // A left-half node docks its panel on the RIGHT, so the node stays seen.
        expect((dialogOpen.mock.calls[0][1] as { panelClass: string }).panelClass).toBe(
            'pmd-dialog-pane--dock-right',
        );
        // …but while that dialog is up, the map answers nothing.
        expect(key(fixture, 'Escape').defaultPrevented).toBe(false);
        expect(map.isOpen()).toBe(true);
        void answer;
    });

    it('does not let the press that closes the panel also close the map behind it', async () => {
        vi.useFakeTimers();
        try {
            const { fixture, map, dialogClosed } = setup({ arrived: [HOME], cleared: [] });
            void map.open();
            fixture.detectChanges();
            await vi.runAllTimersAsync();
            fixture.detectChanges();
            nodeButtons(fixture.nativeElement)[0].click();
            // Escape: the CDK closes the dialog first, then the same keydown
            // reaches the document — where the map must still stand down.
            dialogClosed[0].next(undefined);
            key(fixture, 'Escape');
            expect(map.isOpen()).toBe(true);
            await vi.runAllTimersAsync();
            // The NEXT Escape is the map's.
            key(fixture, 'Escape');
            expect(map.isOpen()).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('closes with the dungeon the panel chose — the gate’s own answer', async () => {
        const { fixture, map, dialogClosed } = setup({ arrived: [HOME], cleared: [] });
        const answer = map.open();
        await settle(fixture);
        nodeButtons(fixture.nativeElement)[0].click();
        dialogClosed[0].next(DUNGEON_REGISTRY[0]);
        expect(await answer).toBe(DUNGEON_REGISTRY[0]);
        expect(map.isOpen()).toBe(false);
    });

    /**
     * Owner, 2026-10-05: the top row's road runs right-to-left, so when the
     * arrows stepped along the road, Right moved the cursor LEFT there. They
     * point at the screen now (`nearest-in-direction.spec.ts` holds the
     * geometry against the real layout); this holds the wiring.
     */
    it('arrows go where they point on screen, even where the road runs backwards', async () => {
        const { fixture, map } = setup({ arrived: [HOME], cleared: [] });
        void map.open();
        await settle(fixture);
        const byId = (id: string) => nodeButtons(fixture.nativeElement).find(b => b.dataset['node'] === id)!;
        byId('the-sunless-span').focus();
        key(fixture, 'ArrowLeft');
        await settle(fixture);
        expect(document.activeElement).toBe(byId('the-hollow-crown'));
        key(fixture, 'ArrowRight');
        key(fixture, 'ArrowRight');
        await settle(fixture);
        expect(document.activeElement).toBe(byId('the-riftfall-isles'));
        key(fixture, 'ArrowDown');
        await settle(fixture);
        expect(document.activeElement).toBe(byId('the-northern-reach'));
        // WASD too.
        key(fixture, 'w');
        await settle(fixture);
        expect(document.activeElement).toBe(byId('the-riftfall-isles'));
    });

    it('stays put when nothing lies that way — still the map’s key, never a wrap', async () => {
        const { fixture, map } = setup({ arrived: [HOME], cleared: [] });
        void map.open();
        await settle(fixture);
        const buttons = nodeButtons(fixture.nativeElement);
        expect(document.activeElement).toBe(buttons[0]);
        // Nothing lies left of the Wilds on a fresh save (no Pit yet).
        expect(key(fixture, 'ArrowLeft').defaultPrevented).toBe(true);
        expect(key(fixture, 'a').defaultPrevented).toBe(true);
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[0]);
    });

    it('gets Up and Down through the cursor list from a focused node (pass-all)', async () => {
        const { fixture, map } = setup({ arrived: [HOME], cleared: [] });
        void map.open();
        await settle(fixture);
        const byId = (id: string) => nodeButtons(fixture.nativeElement).find(b => b.dataset['node'] === id)!;
        const spine = byId('the-spine-of-the-sky');
        spine.focus();
        // A real keydown on the row: before, the list ate Up as "previous
        // along the road" and stopped it before the map ever heard it.
        const event = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
        spine.dispatchEvent(event);
        await settle(fixture);
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('the-sunless-span'));
    });

    it('keeps the road order on Tab / Shift+Tab, and lets Tab leave at either end', async () => {
        const { fixture, map } = setup({ arrived: [HOME], cleared: [] });
        void map.open();
        await settle(fixture);
        const buttons = nodeButtons(fixture.nativeElement);
        // Back from the first node: not ours — the browser moves focus on.
        expect(key(fixture, 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
        expect(key(fixture, 'Tab').defaultPrevented).toBe(true);
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[1]);
        key(fixture, 'Tab', { shiftKey: true });
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[0]);
        // From the road's last node Tab goes on to the close button.
        buttons[buttons.length - 1].focus();
        expect(key(fixture, 'Tab').defaultPrevented).toBe(false);
        // And from off the road (the close button), Tab is the browser's.
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.close')!.focus();
        expect(key(fixture, 'Tab').defaultPrevented).toBe(false);
    });

    it('names Tab in the hint row', async () => {
        const { fixture, map } = setup({ arrived: [HOME], cleared: [] });
        void map.open();
        await settle(fixture);
        const hints = (fixture.nativeElement as HTMLElement).querySelector('.card-hints')!.textContent!;
        expect(hints).toContain(enText('world_map.hint.move'));
        expect(hints).toContain(enText('world_map.hint.road'));
    });

    it('takes the pad: the d-pad points, LB/RB jump to the ends, A opens, B backs out', async () => {
        const { fixture, map, pad, dialogOpen } = setup({ arrived: [HOME], cleared: [] });
        const answer = map.open();
        await settle(fixture);
        const buttons = nodeButtons(fixture.nativeElement);
        // Nothing left of the Wilds: Left stays put, Right moves on.
        pad.next({ type: 'down', action: 'worldMapLeft' });
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[0]);
        pad.next({ type: 'down', action: 'worldMapRight' });
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[1]);
        // Nothing below the Coast; up and to the left is the Wilds.
        pad.next({ type: 'down', action: 'worldMapDown' });
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[1]);
        pad.next({ type: 'down', action: 'worldMapUp' });
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[0]);
        pad.next({ type: 'down', action: 'worldMapFirst' });
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[0]);
        pad.next({ type: 'down', action: 'worldMapLast' });
        await settle(fixture);
        expect(document.activeElement).toBe(buttons[buttons.length - 1]);
        pad.next({ type: 'down', action: 'worldMapConfirm' });
        expect((dialogOpen.mock.calls[0][1] as { data: unknown }).data).toEqual({
            regionId: 'the-worlds-edge',
        });
        // The World's Edge sits in the LEFT half too, so it docks right.
        expect((dialogOpen.mock.calls[0][1] as { panelClass: string }).panelClass).toBe(
            'pmd-dialog-pane--dock-right',
        );
        void answer;
    });

    it('B backs out to the square with nothing chosen', async () => {
        const { fixture, map, pad } = setup({ arrived: [HOME], cleared: [] });
        const answer = map.open();
        await settle(fixture);
        pad.next({ type: 'down', action: 'worldMapBack' });
        expect(await answer).toBeUndefined();
        expect(map.isOpen()).toBe(false);
    });

    it('docks a right-half node’s panel on the left', async () => {
        const { fixture, map, dialogOpen } = setup({ arrived: [HOME], cleared: [] });
        void map.open();
        await settle(fixture);
        nodeButtons(fixture.nativeElement)
            .find(b => b.dataset['node'] === 'the-lantern-marches')!
            .click();
        expect((dialogOpen.mock.calls[0][1] as { panelClass: string }).panelClass).toBe(
            'pmd-dialog-pane--dock-left',
        );
    });

    it('comes down on a scene handoff rather than floating over the next scene', async () => {
        const { fixture, map, scene } = setup({ arrived: [HOME], cleared: [] });
        const answer = map.open();
        await settle(fixture);
        scene.next({ scene: { key: 'DungeonScene' } });
        await settle(fixture);
        expect(await answer).toBeUndefined();
        expect(map.isOpen()).toBe(false);
    });
    describe('the painting (owner, 2026-10-13: no placeholder before the art)', () => {
        const drawn = (root: HTMLElement) => ({
            loading: root.querySelector('.stage-loading'),
            placeholder: root.querySelector('.placeholder-void, .placeholder-sky, .land, .land-rim'),
            backdrop: root.querySelector<HTMLImageElement>('img.backdrop'),
            nodes: nodeButtons(root).length,
        });

        it('opens on a loading panel with nothing drawn, then reveals the painting whole, in one fade', async () => {
            const art = fakeArt('loading');
            const { fixture, map, dialogOpen } = setup({ arrived: [HOME, COAST], cleared: [] }, art);
            void map.open();
            await settle(fixture);
            const root = fixture.nativeElement as HTMLElement;
            expect(art.ensureLoaded).toHaveBeenCalled();
            let now = drawn(root);
            expect(now.loading?.getAttribute('role')).toBe('status');
            expect(now.loading?.textContent).toContain(enText('world_map.loading'));
            expect(root.querySelector('.world-map')?.getAttribute('aria-busy')).toBe('true');
            expect(now.placeholder).toBeNull();
            expect(now.backdrop).toBeNull();
            expect(now.nodes).toBe(0);
            expect(root.querySelector('.card')).toBeNull();
            // Nothing is drawn, so Enter has no node to open.
            key(fixture, 'Enter');
            expect(dialogOpen).not.toHaveBeenCalled();

            art.decode();
            await settle(fixture);
            now = drawn(root);
            expect(now.loading).toBeNull();
            expect(now.placeholder).toBeNull();
            expect(now.backdrop?.getAttribute('src')).toBe('cdn/backdrop.png');
            expect(root.querySelector('.emblem-placeholder')).toBeNull();
            expect(root.querySelector('.world-map')?.getAttribute('aria-busy')).toBe('false');
            // Art layer, nodes and card fade together; focus lands on "you are here".
            expect(root.querySelector('.stage')?.classList).toContain('reveal');
            expect(root.querySelector('.nodes')?.classList).toContain('reveal');
            expect(root.querySelector('.card')?.classList).toContain('reveal');
            expect((document.activeElement as HTMLElement | null)?.dataset['node']).toBe(COAST);
        });

        it('is simply there, with no fade, when the square already decoded it', async () => {
            const art = fakeArt('loading');
            art.decode();
            const { fixture, map } = setup({ arrived: [HOME], cleared: [] }, art);
            void map.open();
            await settle(fixture);
            const root = fixture.nativeElement as HTMLElement;
            const now = drawn(root);
            expect(now.loading).toBeNull();
            expect(now.placeholder).toBeNull();
            expect(now.backdrop).not.toBeNull();
            expect(root.querySelector('.stage')?.classList).not.toContain('reveal');
        });

        it('draws the placeholder at once when the painting is missing', async () => {
            const { fixture, map } = setup({ arrived: [HOME], cleared: [] }, fakeArt('missing'));
            void map.open();
            await settle(fixture);
            const now = drawn(fixture.nativeElement);
            expect(now.loading).toBeNull();
            expect(now.placeholder).not.toBeNull();
            expect(now.backdrop).toBeNull();
            expect(now.nodes).toBeGreaterThan(0);
        });

        it('stops waiting after worldMapArtWaitMs, and never swaps late art in under the player', async () => {
            vi.useFakeTimers();
            try {
                const art = fakeArt('loading');
                const { fixture, map } = setup({ arrived: [HOME], cleared: [] }, art);
                void map.open();
                await settle(fixture);
                const root = fixture.nativeElement as HTMLElement;
                vi.advanceTimersByTime(BALANCE.worldMapArtWaitMs - 1);
                await settle(fixture);
                expect(drawn(root).loading).not.toBeNull();
                vi.advanceTimersByTime(1);
                await settle(fixture);
                expect(drawn(root).loading).toBeNull();
                expect(drawn(root).placeholder).not.toBeNull();

                // The painting lands mid-view: this open keeps what it drew.
                art.decode();
                await settle(fixture);
                expect(drawn(root).placeholder).not.toBeNull();
                expect(drawn(root).backdrop).toBeNull();
                expect(root.querySelector('.marker.framed')).toBeNull();

                // …and the next open is the painting.
                map.close(undefined);
                await settle(fixture);
                void map.open();
                await settle(fixture);
                expect(drawn(root).placeholder).toBeNull();
                expect(drawn(root).backdrop).not.toBeNull();
            } finally {
                vi.useRealTimers();
            }
        });

        it('still backs out with Escape while it waits', async () => {
            const { fixture, map } = setup({ arrived: [HOME], cleared: [] }, fakeArt('loading'));
            const answer = map.open();
            await settle(fixture);
            expect(key(fixture, 'Escape').defaultPrevented).toBe(true);
            expect(map.isOpen()).toBe(false);
            await expect(answer).resolves.toBeUndefined();
        });
    });
});
