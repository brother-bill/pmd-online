import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { decodeRuns, loadPixelFixture, paintingFacts } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import {
    GUILD_INTERIOR_MARKS,
    GUILD_INTERIOR_ROOM,
    GUILD_INTERIOR_SURROUND,
    GUILD_INTERIOR_ZONE,
    frameGuildHall,
    guildInteriorZoom,
    playGuildInduction,
    type GuildInductionContext,
} from './guild-induction-cutscene';
import { StoryScript } from '../../../story/lib/story-script';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

const ZONE = ZONE_REGISTRY.find(row => row.slug === GUILD_INTERIOR_ZONE)!;
const APP_ROOT = ['.', 'apps/pmd-online'].map(base => join(process.cwd(), base)).find(root => existsSync(join(root, 'angular.json')))!;
const IMAGE = paintingFacts(ZONE.image);

/**
 * What the zone pixel generator read off the guild hall painting
 * (`src/testing/zone-pixels/guild-induction-cutscene.derive.ts`): the
 * surround's color at (0, 0), the box of everything that is not it, and
 * which pixels are the hall floor's palette (the grass's three greens and
 * the cobbled ring's faces and joints; walls, boards, the ladder, plants,
 * flowers and the sandy rim under the walls use none of them), as runs.
 */
const HALL = loadPixelFixture<{
    width: number;
    height: number;
    corner: number;
    room: { x: number; y: number; width: number; height: number };
    floor: number[];
}>('guild-induction-cutscene');
const FLOOR = decodeRuns(HALL.floor);
const onFloor = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < HALL.width && y < HALL.height && FLOOR[y * HALL.width + x] === 1;

/** A stand point's footprint: a body's width either side, a few px of ground behind and in front. */
const FOOT = { dx: 6, up: 4, down: 2 };

/** Screens the induction is seen on, in camera px (landscape, ultrawide, a phone held upright, 4K). */
const VIEWS = [
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1080 },
    { width: 3840, height: 2160 },
    { width: 1170, height: 2532 },
    { width: 640, height: 360 },
];

describe('guild induction interior painting', () => {
    it('is the hosted Explorers guild hall, credited in the zone manifest', () => {
        expect(ZONE).toBeDefined();
        expect(ZONE.name).toBe('Guild middle level');
        expect(ZONE.image).toBe('feature/zone/eos/g01p03a-png-878/frame0.png');
        expect([IMAGE.width, IMAGE.height]).toEqual([696, 456]);
        expect([HALL.width, HALL.height]).toEqual([IMAGE.width, IMAGE.height]);
        const manual = JSON.parse(readFileSync(join(APP_ROOT, 'public/asset-attribution/manual.json'), 'utf8')) as {
            assets: { path: string; contributors: unknown[] }[];
        };
        expect(manual.assets.find(row => row.path === ZONE.image)?.contributors.length).toBeGreaterThan(0);
    });

    it('measures the room box off the PNG: everything that is not the surround', () => {
        expect(HALL.corner).toBe(GUILD_INTERIOR_SURROUND);
        expect(GUILD_INTERIOR_ROOM).toEqual(HALL.room);
    });

    for (const [who, mark] of Object.entries(GUILD_INTERIOR_MARKS)) {
        it(`stands the ${who} on floor-coloured pixels`, () => {
            const off: string[] = [];
            for (let dy = -FOOT.up; dy <= FOOT.down; dy++) {
                for (let dx = -FOOT.dx; dx <= FOOT.dx; dx++) {
                    if (!onFloor(mark.x + dx, mark.y + dy)) off.push(`${mark.x + dx},${mark.y + dy}`);
                }
            }
            expect(off).toEqual([]);
        });
    }

    it('keeps the cast clear of one another', () => {
        const marks = Object.values(GUILD_INTERIOR_MARKS);
        for (const a of marks) {
            for (const b of marks) {
                if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(24);
            }
        }
    });

    for (const view of VIEWS) {
        it(`shows the whole room and keeps the cast above the story box at ${view.width}x${view.height}`, () => {
            const zoom = guildInteriorZoom(view);
            if (zoom >= 1) expect(Number.isInteger(zoom)).toBe(true);
            const seen = { width: view.width / zoom, height: view.height / zoom };
            expect(seen.width).toBeGreaterThanOrEqual(GUILD_INTERIOR_ROOM.width);
            expect(seen.height).toBeGreaterThanOrEqual(GUILD_INTERIOR_ROOM.height);
            const centreY = GUILD_INTERIOR_ROOM.y + GUILD_INTERIOR_ROOM.height / 2;
            const storyBoxTop = centreY + seen.height / 4;
            for (const mark of Object.values(GUILD_INTERIOR_MARKS)) {
                expect(mark.y + FOOT.down).toBeLessThan(storyBoxTop);
            }
        });
    }
});

function fakeCamera(width = 1920, height = 1080) {
    const camera = {
        width, height, zoom: 3, useBounds: true,
        backgroundColor: { red: 1, green: 2, blue: 3, alpha: 255 },
        background: null as unknown,
        centred: null as { x: number; y: number } | null,
        stopFollow: vi.fn(),
        setZoom(z: number) { camera.zoom = z; return camera; },
        setBackgroundColor(color: unknown) { camera.background = color; return camera; },
        centerOn(x: number, y: number) { camera.centred = { x, y }; return camera; },
        // A fade-out completes as it starts.
        pending: [] as (() => void)[],
        once: vi.fn((event: string, fn: () => void) => {
            if (event === CAMERA_FADE_EVENTS.outComplete) camera.pending.push(fn);
        }),
        off: vi.fn(),
        fadeOut: vi.fn(() => {
            for (const fn of camera.pending.splice(0)) fn();
        }),
        fadeIn: vi.fn(),
    };
    return camera;
}

describe('frameGuildHall', () => {
    it("frames the whole room on the hall's own painting, over the surround, and gives the hall's camera back", () => {
        const camera = fakeCamera();
        const frame = frameGuildHall(camera as unknown as Phaser.Cameras.Scene2D.Camera);
        expect(camera.stopFollow).toHaveBeenCalled();
        expect(camera.zoom).toBe(guildInteriorZoom(camera));
        expect(camera.useBounds).toBe(false);
        // The hall's painting is drawn at the world's origin, 1:1.
        expect(camera.centred).toEqual({
            x: GUILD_INTERIOR_ROOM.x + GUILD_INTERIOR_ROOM.width / 2,
            y: GUILD_INTERIOR_ROOM.y + GUILD_INTERIOR_ROOM.height / 2,
        });
        expect(camera.background).toBe(GUILD_INTERIOR_SURROUND);

        frame.release();
        frame.release();
        expect(camera.zoom).toBe(3);
        expect(camera.useBounds).toBe(true);
        expect(camera.background).toEqual({ r: 1, g: 2, b: 3, a: 255 });
    });
});

describe('playGuildInduction in the hall (R84)', () => {
    function context(options: { failAt?: string } = {}) {
        const events: string[] = [];
        const camera = fakeCamera();
        const spawned: { species: string; at: { x: number; y: number }; opts: Record<string, unknown> }[] = [];
        const script = new StoryScript(
            { instant: (key: string) => key },
            {
                hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
                partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
            },
        );
        const ctx: GuildInductionContext = {
            scene: { cameras: { main: camera } } as unknown as Phaser.Scene,
            stage: {
                spotFor: (at: { x: number; y: number }) => ({ x: at.x, y: at.y + 1 }),
                spawn: vi.fn(async (species: string, at: { x: number; y: number }, opts: Record<string, unknown>) => {
                    spawned.push({ species, at, opts });
                    events.push(`spawn ${species}`);
                    return { sprite: {} };
                }),
                destroyAll: vi.fn(() => void events.push('destroy')),
            } as unknown as GuildInductionContext['stage'],
            director: {
                wait: vi.fn(async () => undefined),
                flashWhite: vi.fn(async () => undefined),
                exclaim: vi.fn(async () => undefined),
            } as unknown as GuildInductionContext['director'],
            script,
            speciesName: species => species,
            say: vi.fn(async (lines: (string | StoryLine)[]) => {
                const first = lines[0];
                const text = typeof first === 'string' ? first : first.text;
                events.push(`say ${text}`);
                if (options.failAt === text) throw new Error('box gone');
                return {};
            }),
            setPlayerVisible: visible => void events.push(`player ${visible}`),
            setKeeperVisible: visible => void events.push(`keeper ${visible}`),
            standPlayer: (at, facing) => void events.push(`stand ${at.x},${at.y} ${facing}`),
            playSfx: vi.fn(),
            restoreCamera: () => void events.push('restore'),
            staged: () => void events.push('staged'),
        };
        return { ctx, events, camera, spawned };
    }

    it('sets the room before the hall fades in, on its own floor, and hands the hall back with the team where it stood', async () => {
        const { ctx, events, camera, spawned } = context();
        await playGuildInduction(ctx);

        // The walker and the hall's Ampharos step aside, the cast is placed,
        // and only then does the hall reveal: nothing pops in after it.
        expect(events.slice(0, 6)).toEqual([
            'player false', 'keeper false', 'spawn Sentret', 'spawn Pikachu', 'spawn Eevee', 'staged',
        ]);
        expect(events[6]).toBe('say story.act1.guild.forms.1');
        // On the hall's floor, in painting px (= world px): posts sorted with the room, not 'air' over it.
        expect(spawned.map(s => s.at)).toEqual([
            GUILD_INTERIOR_MARKS.clerk, GUILD_INTERIOR_MARKS.hero, GUILD_INTERIOR_MARKS.partner, GUILD_INTERIOR_MARKS.master,
        ]);
        for (const s of spawned) expect(s.opts['footing']).toBe('post');
        // Ampharos makes his entrance at the foot of the ladder, where his post is.
        expect(spawned[3].species).toBe('Ampharos');
        expect(events.indexOf('spawn Ampharos')).toBeGreaterThan(events.indexOf('say story.act1.guild.forms.1'));
        // The badge is the last line, then the hall is the player's again.
        expect(events.slice(-6)).toEqual([
            'destroy', 'staged', `stand ${GUILD_INTERIOR_MARKS.hero.x},${GUILD_INTERIOR_MARKS.hero.y + 1} up`,
            'player true', 'keeper true', 'restore',
        ]);
        expect(events).toContain('say story.act1.guild.badge.1');
        expect(camera.zoom).toBe(3);
        expect(camera.fadeIn).toHaveBeenCalledOnce();
    });

    it('a scene that fails still gives the hall back (and lets it fade in), and throws for the hall to record nothing', async () => {
        const { ctx, events, camera } = context({ failAt: 'story.act1.guild.master.3' });
        await expect(playGuildInduction(ctx)).rejects.toThrow('box gone');
        expect(events).not.toContain('say story.act1.guild.badge.1');
        expect(events.slice(-5)).toEqual(['staged', `stand ${GUILD_INTERIOR_MARKS.hero.x},${GUILD_INTERIOR_MARKS.hero.y + 1} up`, 'player true', 'keeper true', 'restore']);
        expect(camera.useBounds).toBe(true);
    });
});
