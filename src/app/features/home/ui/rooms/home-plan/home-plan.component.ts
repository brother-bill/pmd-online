import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import type { HomeLooks } from '../../../view-3d/rooms/home-looks';
import { PACK_ROOM_ROOMS } from '../../../view-3d/rooms/pack-room';
import {
    HOME_KINDS, HOME_SIDES, HOME_STEP, addRoom, boundsOf, changeRoom, removeRoom, roomById, shiftAsFar, shiftSide, sideSeen, stretches, stretchesOf,
    type HomePlan, type HomeRoom, type HomeSide, type HomeStretch,
} from '../../../view-3d/rooms/home-plan';
import { HomeWallComponent } from '../home-wall/home-wall.component';
import { LookPickerComponent } from '../look-picker/look-picker.component';
import { PanelSectionComponent } from '../panel-section/panel-section.component';
import { RoomIconComponent } from '../room-icon/room-icon.component';
import { roomPicture } from '../room-view/room-view.component';

/** What of the home is chosen: a room, and perhaps one of its walls. */
export interface HomeSpot {
    readonly room: number;
    readonly wall: string | null;
}

/** Ground left round the home on the drawing, for the buttons that build on it, meters. */
const MARGIN = 2;
/** Every kind of room, with a room of the packs as its picture. */
const KINDS = HOME_KINDS.map(key => {
    const like = PACK_ROOM_ROOMS.find(({ labelKey }) => labelKey.endsWith(`.${key}`));
    return { key, picture: like ? roomPicture(like) : '' };
});
/** How much of a wall is drawn as its window or its way through, meters. */
const OPENING = { window: 1.8, door: 1.4, arch: 3 } as const;

/**
 * A home's floor plan, drawn to scale with its back at the top, as the view
 * opens. Press a room to choose it, drag its edges or press the size buttons
 * to make it larger or smaller, press + beside it to build another there.
 * Under it: what the room is, its size, its walls and its floor.
 */
@Component({
    selector: 'app-home-plan',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HomeWallComponent, LibGameButtonDirective, LookPickerComponent, PanelSectionComponent, PmdDialogScrollDirective, RoomIconComponent],
    template: `
        <div class="scroll" appPmdDialogScroll>
            <div class="plan" #drawing role="group" [attr.aria-label]="t('label')" [style.aspect-ratio]="ground().w / ground().d">
                @for (room of rooms(); track room.id) {
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="room"
                        [attr.data-room]="room.id"
                        [attr.aria-pressed]="room.id === spot().room"
                        [attr.aria-label]="room.name + ', ' + room.size"
                        [style]="room.box"
                        (click)="chosen.emit({ room: room.id, wall: null })">
                        <span>{{ room.name }}</span>
                        <span>{{ room.size }}</span>
                    </button>
                }
                @for (wall of walls(); track wall.key) {
                    <span class="wall" aria-hidden="true" [class.lit]="wall.key === spot().wall" [attr.data-kind]="wall.kind" [style]="wall.box"></span>
                    @if (wall.opening; as opening) {
                        <span class="wall" aria-hidden="true" [attr.data-opening]="wall.kind" [style]="opening"></span>
                    }
                }
                @for (edge of edges(); track edge.side) {
                    <span
                        class="edge"
                        aria-hidden="true"
                        [attr.data-edge]="edge.side"
                        [class.level]="edge.side === 'left' || edge.side === 'right'"
                        [style]="edge.box"
                        (pointerdown)="grab($event, edge.side)"
                        (pointermove)="pull($event)"
                        (pointerup)="release()"
                        (pointercancel)="dragged.set(null)"></span>
                }
                @for (more of mores(); track more.side) {
                    <button type="button" libGameBtn variant="secondary" class="more" [attr.data-add]="more.side" [attr.aria-label]="t('add.' + more.side)" [style]="more.box" (click)="add(more.side)">+</button>
                }
            </div>
            <p class="note hint">{{ t('hint') }}</p>

            @if (room(); as chosen) {
                <app-panel-section icon="kind" [label]="t('roomIs', { room: nameOf(chosen) })" [info]="t('kindInfo')">
                    <div class="kinds" role="group" [attr.aria-label]="t('kind')">
                        @for (kind of kinds; track kind.key) {
                            <button type="button" libGameBtn variant="secondary" class="tile" [attr.data-kind]="kind.key" [attr.aria-pressed]="chosen.kind === kind.key" (click)="be(kind.key)">
                                <img alt="" loading="lazy" [src]="kind.picture" /><span>{{ kindName(kind.key) }}</span>
                            </button>
                        }
                    </div>
                </app-panel-section>
                <app-panel-section icon="size" [label]="t('size')" [info]="t('sizeInfo')">
                    @for (across of sizes; track across) {
                        <div class="line" role="group" [attr.aria-label]="t(across)">
                            <span>{{ t(across) }}</span>
                            <button type="button" libGameBtn variant="secondary" [attr.data-size]="across + '-less'" [attr.aria-label]="t('less.' + across)" [attr.aria-disabled]="!sized(across, -1) || null" (click)="resize(across, -1)">−</button>
                            <span class="number" role="status">{{ t('meters', { size: across === 'wide' ? chosen.w : chosen.d }) }}</span>
                            <button type="button" libGameBtn variant="secondary" [attr.data-size]="across + '-more'" [attr.aria-label]="t('more.' + across)" [attr.aria-disabled]="!sized(across, 1) || null" (click)="resize(across, 1)">+</button>
                        </div>
                    }
                </app-panel-section>
                <app-panel-section data-part="walls" icon="walls" [label]="t('walls')" [info]="t('wallsInfo')">
                    <div class="pairs" role="group" [attr.aria-label]="t('walls')">
                        @for (wall of own(); track wall.key) {
                            <button type="button" libGameBtn variant="secondary" [attr.data-wall]="wall.key" [attr.aria-pressed]="wall.key === spot().wall" (click)="chosenWall(wall.key)">{{ wall.name }}</button>
                        }
                    </div>
                    @if (spot().wall; as key) {
                        <app-home-wall [plan]="plan()" [key]="key" [room]="chosen.id" [looks]="looks()" (changed)="changed.emit($event)" />
                    }
                </app-panel-section>
                <app-panel-section data-part="floor" icon="floor" [label]="t('floor')">
                    <app-look-picker kind="Floor" [label]="t('floor')" [looks]="floors()" [chosen]="chosen.floor" (picked)="lay($event)" />
                </app-panel-section>
                @if (plan().rooms.length > 1) {
                    <button type="button" libGameBtn variant="secondary" class="remove" data-testid="home-remove" [attr.aria-disabled]="!without() || null" (click)="remove()"><app-room-icon name="remove" />{{ t('remove') }}</button>
                    @if (!without()) {
                        <p class="note">{{ t('kept') }}</p>
                    }
                }
            }
        </div>
    `,
    styles: [
        `
            :host { flex: 1 1 auto; min-height: 0; display: flex; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .scroll { flex: 1 1 auto; min-width: 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; align-items: stretch; gap: var(--ui-space-2); padding: 4px; --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); }
            .scroll button { font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .note { margin: 0; }
            .plan { position: relative; flex-shrink: 0; border: 1px solid rgb(140 176 255 / 0.22); background-color: rgb(16 26 62); background-image: linear-gradient(rgb(140 176 255 / 0.1) 1px, transparent 1px), linear-gradient(90deg, rgb(140 176 255 / 0.1) 1px, transparent 1px); background-size: 12px 12px; border-radius: var(--ui-radius-sm); touch-action: none; }
            .room { position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box; min-height: 0; padding: 1px; overflow: hidden; overflow-wrap: anywhere; border-radius: 0; border-style: dashed; }
            .room span { display: block; }
            .wall { position: absolute; background: #e8e2d8; pointer-events: none; }
            .wall[data-opening='window'] { background: #5cb8ea; }
            .wall[data-opening='door'], .wall[data-opening='arch'] { background: #2a3560; }
            .wall[data-kind='none'] { background: none; }
            .wall.lit { outline: 2px solid var(--pmd-gold); }
            .edge { position: absolute; height: 14px; transform: translateY(-50%); cursor: ns-resize; touch-action: none; }
            .edge.level { width: 14px; height: auto; transform: translateX(-50%); cursor: ew-resize; }
            .edge::after { content: ''; position: absolute; inset: 5px 35%; border-radius: 2px; background: var(--pmd-gold); }
            .edge.level::after { inset: 35% 5px; }
            .more { position: absolute; display: flex; align-items: center; justify-content: center; width: max(16px, var(--ui-target-min)); height: max(16px, var(--ui-target-min)); padding: 0; line-height: 1; transform: translate(-50%, -50%); }
            .hint { font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1))); opacity: 0.85; }
            .kinds { display: grid; grid-template-columns: repeat(auto-fill, minmax(56px, 1fr)); gap: 4px; --lib-game-btn-padding: 2px; }
            .tile { display: flex; flex-direction: column; align-items: stretch; gap: 2px; min-width: 0; }
            .scroll .tile { font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1))); }
            .tile img { display: block; width: 100%; aspect-ratio: 10 / 7; object-fit: cover; border-radius: 3px; background: #66adb8; }
            .pairs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
            .line { display: grid; grid-template-columns: 1fr 30px 44px 30px; align-items: center; gap: 4px; text-align: start; }
            .number { text-align: center; }
            .remove { display: flex; align-items: center; justify-content: center; gap: 5px; flex-shrink: 0; }
        `,
    ],
})
export class HomePlanComponent {
    readonly plan = input.required<HomePlan>();
    readonly looks = input.required<HomeLooks>();
    readonly spot = input.required<HomeSpot>();
    /** As many rooms as the home may have. */
    readonly most = input(Infinity);
    readonly changed = output<HomePlan>();
    readonly chosen = output<HomeSpot>();

    protected readonly kinds = KINDS;
    protected readonly sizes = ['wide', 'deep'] as const;
    /** The plan as it would be were the edge in hand let go here. */
    protected readonly dragged = signal<HomePlan | null>(null);
    private readonly drawing = viewChild.required<ElementRef<HTMLElement>>('drawing');
    private hand: { readonly side: HomeSide; readonly at: number; readonly perMeter: number } | null = null;

    private readonly drawn = computed(() => this.dragged() ?? this.plan());
    /** Of the plan itself, so the drawing does not run from under a hand. */
    protected readonly ground = computed(() => {
        const { x, z, w, d } = boundsOf(this.plan());
        return { x: x - MARGIN, z: z - MARGIN, w: w + 2 * MARGIN, d: d + 2 * MARGIN };
    });
    protected readonly room = computed(() => roomById(this.drawn(), this.spot().room));
    protected readonly rooms = computed(() => this.drawn().rooms.map(room => ({ id: room.id, name: this.nameOf(room), size: `${room.w} × ${room.d}`, box: this.place(room.x, room.z, room.w, room.d) })));
    protected readonly walls = computed(() => stretches(this.drawn()).map(({ key, side, from, to, line, way }) => {
        const box = (a: number, b: number): Record<string, string> => (side === 'left' ? this.place(line, a, 0.3, b - a) : this.place(a, line, b - a, 0.3));
        const wide = way.kind === 'whole' || way.kind === 'none' ? 0 : Math.min(OPENING[way.kind], to - from - 0.5);
        const at = Math.max(from + 0.2, Math.min(to - 0.2 - wide, (from + to - wide) / 2 + way.at));
        return { key, kind: way.kind, box: box(from, to), opening: wide > 0 ? box(at, at + wide) : null };
    }));
    protected readonly edges = computed(() => {
        const room = this.room();
        return !room ? [] : HOME_SIDES.map(side => ({ side, box: this.edge(room, side, 0) }));
    });
    protected readonly full = computed(() => this.plan().rooms.length >= this.most());
    protected readonly mores = computed(() => {
        const room = this.room();
        return !room || this.dragged() || this.full() ? [] : HOME_SIDES.filter(side => addRoom(this.plan(), room.id, side)).map(side => ({ side, box: this.middle(room, side) }));
    });
    protected readonly own = computed(() => {
        const { room } = this.spot();
        const count = new Map<string, number>();
        return stretchesOf(this.plan(), room).map(stretch => {
            const name = wallName((key, params) => this.t(key, params), this.plan(), stretch, room, each => this.nameOf(each));
            count.set(name, (count.get(name) ?? 0) + 1);
            return { key: stretch.key, name: count.get(name)! > 1 ? `${name} ${count.get(name)}` : name };
        });
    });
    protected readonly floors = computed(() => this.looks().floors.map(({ file }, i) => ({ id: file, name: this.t('nth.floor', { number: i + 1 }) })));
    protected readonly without = computed(() => removeRoom(this.plan(), this.spot().room));
    private readonly translations = inject(TranslationService);

    constructor() {
        // A wall chosen in the room itself is brought into view here, so what is changed stays in sight there.
        const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
        const injector = inject(Injector);
        effect(() => {
            if (this.spot().wall) afterNextRender(() => host.querySelector('[data-part=walls]')?.scrollIntoView?.({ block: 'start' }), { injector });
        });
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(`packRooms.home.${key}`, params) as string;
    }

    protected kindName(kind: string): string {
        return this.translations.instant(`packRooms.name.${kind}`) as string;
    }

    protected nameOf({ kind }: HomeRoom): string {
        return this.kindName(kind);
    }

    private place(x: number, z: number, w: number, d: number): Record<string, string> {
        const { x: left, z: top, w: wide, d: deep } = this.ground();
        const of = (value: number, all: number): string => `${((value / all) * 100).toFixed(3)}%`;
        return { left: of(x - left, wide), top: of(z - top, deep), width: of(w, wide), height: of(d, deep) };
    }

    private edge({ x, z, w, d }: HomeRoom, side: HomeSide, off: number): Record<string, string> {
        const level = side === 'left' || side === 'right';
        const { left, top, width, height } = this.place(side === 'right' ? x + w + off : x - (side === 'left' ? off : 0), side === 'front' ? z + d + off : z - (side === 'back' ? off : 0), w, d);
        return level ? { left, top, height } : { left, top, width };
    }

    private middle(room: HomeRoom, side: HomeSide): Record<string, string> {
        const level = side === 'left' || side === 'right';
        const { left, top } = this.place(
            side === 'left' ? room.x - MARGIN / 2 : side === 'right' ? room.x + room.w + MARGIN / 2 : room.x + room.w / 2,
            level ? room.z + room.d / 2 : side === 'back' ? room.z - MARGIN / 2 : room.z + room.d + MARGIN / 2, 1, 1);
        return { left, top };
    }

    protected chosenWall(key: string): void {
        const { room, wall } = this.spot();
        this.chosen.emit({ room, wall: wall === key ? null : key });
    }

    protected grab(event: PointerEvent, side: HomeSide): void {
        const box = this.drawing().nativeElement.getBoundingClientRect();
        const level = side === 'left' || side === 'right';
        this.hand = { side, at: level ? event.clientX : event.clientY, perMeter: level ? box.width / this.ground().w : box.height / this.ground().d };
        (event.target as Element).setPointerCapture?.(event.pointerId);
        event.preventDefault();
    }

    protected pull(event: PointerEvent): void {
        const { hand } = this;
        if (!hand) return;
        const { side, at, perMeter } = hand;
        const far = ((side === 'left' || side === 'right' ? event.clientX : event.clientY) - at) / perMeter;
        const by = side === 'left' || side === 'back' ? -far : far;
        this.dragged.set(shiftAsFar(this.plan(), this.spot().room, side, by));
    }

    protected release(): void {
        this.hand = null;
        const next = this.dragged();
        this.dragged.set(null);
        if (next) this.changed.emit(next);
    }

    /** The room one step larger or smaller, by its front or right side, else by the one across from it. */
    protected sized(across: 'wide' | 'deep', by: -1 | 1): HomePlan | null {
        const sides: readonly HomeSide[] = across === 'wide' ? ['right', 'left'] : ['front', 'back'];
        for (const side of sides) {
            const next = shiftSide(this.plan(), this.spot().room, side, by * HOME_STEP);
            if (next) return next;
        }
        return null;
    }

    protected resize(across: 'wide' | 'deep', by: -1 | 1): void {
        const next = this.sized(across, by);
        if (next) this.changed.emit(next);
    }

    protected add(side: HomeSide): void {
        const more = addRoom(this.plan(), this.spot().room, side);
        if (!more) return;
        this.changed.emit(more.plan);
        this.chosen.emit({ room: more.id, wall: null });
    }

    protected lay(floor: number | string): void {
        this.changed.emit(changeRoom(this.plan(), this.spot().room, { floor: Number(floor) }));
    }

    protected be(kind: string): void {
        this.changed.emit(changeRoom(this.plan(), this.spot().room, { kind }));
    }

    protected remove(): void {
        const next = this.without();
        if (!next) return;
        this.changed.emit(next);
        this.chosen.emit({ room: next.rooms[0].id, wall: null });
    }
}

/** A wall by the side of the room it is on, and what is behind it. */
export function wallName(t: (key: string, params?: Record<string, unknown>) => string, plan: HomePlan, stretch: HomeStretch, room: number, nameOf: (room: HomeRoom) => string): string {
    const other = stretch.room.id === room ? stretch.beyond : stretch.room;
    const side = t(`side.${sideSeen(stretch, room)}`);
    return other ? t('toRoom', { side, room: nameOf(other) }) : side;
}
