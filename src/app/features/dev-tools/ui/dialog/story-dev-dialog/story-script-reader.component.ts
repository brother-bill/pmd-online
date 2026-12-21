import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { partnerVariantKeys } from '../../../../story/lib/story-script';
import { STORY_SCRIPT, scriptRows } from '../../../../town/lib/story-script/story-script-catalog';
import { pointForScene } from '../../../lib/story-script/script-points';
import type { ScriptRow, ScriptSection, ScriptSpeaker } from '../../../../town/lib/story-script/story-script-catalog';
import type { StoryStep } from '../../../../town/lib/story-stage/story-timeline';
import { plainStoryText } from '../../../../story/ui/dialog/story-text-dialog/story-markup';

/** One row as the reader shows it: the speaker resolved, the text resolved or the raw key. */
interface ReaderRow {
    kind: ScriptRow['kind'];
    depth: number;
    who: string | null;
    text: string;
    /** The key the text came from, for the row's tooltip and the missing marker. */
    key: string | null;
    missing: boolean;
    /** Said in an overhead bubble on the map, not in the dialog box. */
    bubble: boolean;
    /** Thought, not said (`StoryLine.thought`): the box draws it apart from speech. */
    thought: boolean;
}

interface ReaderScene {
    id: string;
    title: string;
    where: string;
    planned: boolean;
    synopsis: string | null;
    point: number | null;
    rows: ReaderRow[];
}

interface ReaderSection {
    id: string;
    title: string;
    scenes: ReaderScene[];
}

/** The save's hero and Partner, by name and species; null until read (or with no save). */
interface CastNames {
    player: string;
    partner: string;
    partnerSpecies: string | null;
}

/**
 * The story browser's Script tab: the whole story as a screenplay (owner,
 * 2026-11-03: "showcase the entire story for me from start to finish").
 *
 * Read-only. Each scene of `STORY_SCRIPT` with where it plays, every line
 * with its speaker, choices indented under their prompt with each option's
 * replies, and lines only some saves hear under their condition. Text goes
 * through the live pack with the cast params the scenes use; a key the pack
 * lacks shows as the raw key, marked, never a blank or a throw. Play on a
 * scene emits the story line's point (the Story tab's Play).
 *
 * Developer-only, English inline like the rest of the browser.
 */
@Component({
    selector: 'app-story-script-reader',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        <div class="toolbar">
            <button
                type="button"
                libGameBtn variant="secondary"
                data-testid="story-script-names"
                [attr.aria-pressed]="useSaveNames()"
                (click)="useSaveNames.set(!useSaveNames())">
                Names from this save
            </button>
            <button
                type="button"
                libGameBtn variant="secondary"
                data-testid="story-script-expand"
                [attr.aria-pressed]="allOpen()"
                (click)="allOpen.set(!allOpen())">
                {{ allOpen() ? 'Collapse all' : 'Expand all' }}
            </button>
            <span class="note">{{ sceneCount }} scenes, {{ lineCount }} lines</span>
        </div>
        @for (section of view(); track section.id) {
            <details class="ov-section" [attr.data-script-section]="section.id" [open]="allOpen() || $first">
                <summary>
                    <span class="section-title">{{ section.title }} ({{ section.scenes.length }})</span>
                </summary>
                @for (scene of section.scenes; track scene.id) {
                    <details class="scene" [attr.data-script-scene]="scene.id" [open]="allOpen()">
                        <summary>
                            <span class="row-name">{{ scene.title }}</span>
                            @if (scene.planned) {
                                <span class="tag">planned</span>
                            }
                        </summary>
                        <div class="scene-head">
                            <p class="note where">{{ scene.where }}</p>
                            @if (scene.point !== null) {
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="pick"
                                    [attr.data-script-play]="scene.id"
                                    [attr.aria-label]="'Play ' + scene.title + ' (point ' + (scene.point + 1) + ' of the story line)'"
                                    (click)="jump.emit(scene.point)">
                                    Play
                                </button>
                            }
                        </div>
                        @if (scene.planned) {
                            <p class="note">{{ scene.synopsis }}</p>
                        }
                        <ol class="script">
                            @for (row of scene.rows; track $index) {
                                <li
                                    [class]="'script-row ' + row.kind"
                                    [class.missing]="row.missing"
                                    [style.margin-inline-start.em]="row.depth * 1.5"
                                    [attr.title]="row.key">
                                    @switch (row.kind) {
                                        @case ('condition') {
                                            <span class="cond">{{ row.text }}:</span>
                                        }
                                        @case ('direction') {
                                            <span class="dir">({{ row.text }})</span>
                                        }
                                        @case ('option') {
                                            <span class="opt"><span aria-hidden="true">▸ </span>Option: “{{ row.text }}”</span>
                                        }
                                        @default {
                                            @if (row.who) {
                                                <span class="who">{{ row.who + ': ' }}</span>
                                            }
                                            <span class="line">{{ row.text }}</span>
                                            @if (row.bubble) {
                                                {{ ' ' }}<span class="tag">bubble</span>
                                            }
                                            @if (row.thought) {
                                                {{ ' ' }}<span class="tag">thought</span>
                                            }
                                            @if (row.kind === 'prompt') {
                                                {{ ' ' }}<span class="tag">choice</span>
                                            }
                                        }
                                    }
                                    @if (row.missing) {
                                        {{ ' ' }}<span class="tag warn">missing key</span>
                                    }
                                </li>
                            }
                        </ol>
                    </details>
                }
            </details>
        }
    `,
    styles: `
        :host {
            display: block;
        }
        .toolbar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 6px 8px;
            margin-bottom: 6px;
        }
        .note {
            font-size: 13px;
            line-height: 1.3;
            margin: 0;
            opacity: 0.85;
        }
        .ov-section {
            margin: 4px 0;
        }
        .ov-section > summary {
            cursor: pointer;
        }
        .section-title {
            font-size: 15px;
            line-height: 1.3;
            color: var(--pmd-gold);
        }
        .row-name {
            font-weight: bold;
        }
        .pick {
            font-size: 12px;
            line-height: 1.2;
        }
        .scene {
            margin: 4px 0 8px 8px;
        }
        .scene > summary {
            cursor: pointer;
        }
        .scene-head {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px 8px;
            margin: 2px 0 4px;
        }
        .script {
            list-style: none;
            margin: 0;
            padding: 0;
            font-size: 13px;
            line-height: 1.4;
        }
        .script-row {
            margin: 2px 0;
        }
        .who {
            font-weight: 700;
            color: var(--pmd-gold);
        }
        .cond {
            font-style: italic;
            color: var(--pmd-info);
        }
        .dir {
            font-style: italic;
            opacity: 0.85;
        }
        .opt {
            font-weight: 700;
        }
        /* A newline in the pack is a line break, as in the story box
           (Alakazam's haiku, #5072 R33). */
        .line {
            white-space: pre-line;
        }
        .missing .line,
        .missing .opt {
            font-family: monospace;
            color: var(--pmd-warn);
        }
        .tag {
            font-size: max(var(--ui-text-floor, 0px), 11px);
            color: var(--pmd-info);
            border: 1px solid currentColor;
            border-radius: 3px;
            padding: 0 4px;
            margin-inline-start: 6px;
        }
        .warn {
            color: var(--pmd-warn);
        }
    `,
})
export class StoryScriptReaderComponent {
    private readonly trans = inject(TranslationService);
    private readonly storyState = inject(StoryStateService);

    /** The story line, for each scene's Play. */
    readonly steps = input<readonly StoryStep[]>([]);
    /** The script to read; the whole story unless a spec narrows it. */
    readonly sections = input<readonly ScriptSection[]>(STORY_SCRIPT);
    /** Play pressed on a scene: the story line's point index. */
    readonly jump = output<number>();

    /** Hero/Partner lines named from the save's cast, or as the words Hero and Partner. */
    protected readonly useSaveNames = signal(true);
    protected readonly allOpen = signal(false);
    private readonly cast = signal<CastNames | null>(null);

    protected readonly sceneCount = STORY_SCRIPT.reduce((n, section) => n + section.scenes.length, 0);
    protected readonly lineCount = STORY_SCRIPT.flatMap(s => s.scenes).reduce(
        (n, scene) => n + scriptRows(scene.entries).filter(row => row.kind === 'line' || row.kind === 'prompt').length,
        0,
    );

    constructor() {
        void this.storyState
            .cast()
            .then(cast => {
                if (cast) {
                    this.cast.set({
                        player: cast.current.hero.name,
                        partner: cast.current.partner.name,
                        partnerSpecies: cast.current.partner.species,
                    });
                }
            })
            .catch(() => undefined);
    }

    protected readonly view = computed<ReaderSection[]>(() => {
        const cast = this.useSaveNames() ? this.cast() : null;
        const names = { player: cast?.player ?? 'Hero', partner: cast?.partner ?? 'Partner', team: 'Team' };
        const steps = this.steps();
        return this.sections().map(section => ({
            id: section.id,
            title: section.title,
            scenes: section.scenes.map(scene => {
                const params = { ...names, ...scene.params };
                return {
                    id: scene.id,
                    title: scene.title,
                    where: scene.where,
                    planned: scene.status === 'planned',
                    synopsis: scene.synopsis ?? null,
                    point: pointForScene(steps, scene),
                    rows: scriptRows(scene.entries).map(row => this.resolve(row, params, names, cast?.partnerSpecies ?? null)),
                };
            }),
        }));
    });

    private resolve(
        row: ScriptRow,
        params: Record<string, string>,
        names: { player: string; partner: string },
        partnerSpecies: string | null,
    ): ReaderRow {
        if (row.kind === 'condition' || row.kind === 'direction') {
            return { kind: row.kind, depth: row.depth, who: null, text: row.text, key: null, missing: false, bubble: false, thought: false };
        }
        const speaker: ScriptSpeaker | null = row.kind === 'option' ? null : row.speaker;
        const lineParams = row.kind === 'line' && row.params ? { ...params, ...row.params } : params;
        // A Partner line tries the species variant first, like StoryScript.partner.
        const variant =
            speaker === 'partner' && partnerSpecies
                ? partnerVariantKeys(row.key, partnerSpecies).reduce<string | null>((found, key) => found ?? this.lookup(key, lineParams), null)
                : null;
        const text = variant ?? this.lookup(row.key, lineParams);
        return {
            kind: row.kind,
            depth: row.depth,
            who: speaker === null ? null : this.speakerName(speaker, names),
            // The box's markup tags (story-markup.ts) come out: the reader
            // prints the line as the player reads it.
            text: text === null ? row.key : plainStoryText(text),
            key: row.key,
            missing: text === null,
            bubble: row.kind === 'line' && row.bubble === true,
            thought: row.kind === 'line' && row.thought === true,
        };
    }

    private speakerName(speaker: ScriptSpeaker, names: { player: string; partner: string }): string | null {
        switch (speaker) {
            case 'hero':
                return names.player;
            case 'partner':
                return names.partner;
            case 'narrator':
                return null;
            default:
                return this.storyState.speciesName(speaker);
        }
    }

    /** The key's sentence, or null when the pack has none (a missing key, a namespace, a throwing double). */
    private lookup(key: string, params: Record<string, string>): string | null {
        try {
            const value: unknown = this.trans.instant(key, params);
            return typeof value === 'string' && value !== key ? value : null;
        } catch {
            return null;
        }
    }
}
