import {
    ChangeDetectionStrategy,
    Component,
    DOCUMENT,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective, LibGameSearchComponent, copyText } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SCENE_PACK_LIMITS, checkScenePack } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock, ScenePackCastMember, ScenePackCondition, ScenePackSpeaker, ScenePackText } from '@singularity/pmd-contracts';
import { SCENE_EDITOR_DIALOG, type SceneEditorDialogData } from '../../../../../core/dialogs/scene-editor.dialog';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { injectDialogData } from '../../../../../core/services/dialog/dialog-key';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { MusicService } from '../../../../../core/services/music/music.service';
import { TouchDeviceService } from '../../../../../core/services/touch-device/touch-device.service';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { SpeciesArtNoteComponent } from '../../../../../shared/components/species-art-note/species-art-note.component';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { downloadTextFile } from '../../../../../shared/lib/page/download-text-file';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesArt, portraitOf, portraitSubjectKey, type SpeciesArt } from '../../../../../shared/lib/portraits/species-portrait';
import {
    ANCHOR_CHOICES,
    ANIM_CHOICES,
    BACKDROP_CHOICES,
    CONDITION_KINDS,
    EMOTION_CHOICES,
    FACING_CHOICES,
    GLYPH_CHOICES,
    SOUND_CHOICES,
    bodyChoices,
    castChoices,
    choiceChoices,
    conditionKind,
    newCondition,
    sceneChoices,
    speakerChoiceOf,
    speakerChoices,
    speciesChoices,
    trackChoices,
    type ConditionKind,
} from '../../../lib/editor-choices';
import type { EditorFinding } from '../../../lib/editor-check';
import {
    PACK_ROW_ID,
    blockRowId,
    conditionReading,
    listRowId,
    outlineRows,
    rowLabel,
    rowReading,
    rowsHolding,
    trackName,
    type FindingPlace,
    type OutlineRow,
    type OutlineWords,
} from '../../../lib/editor-outline';
import {
    ADDABLE_BLOCK_KINDS,
    EDITABLE_DIRECTION_KINDS,
    addAct,
    addCast,
    addScene,
    blockAt,
    blockList,
    flagIds,
    insertBlock,
    isEditableDirection,
    moveBlock,
    moveScene,
    newBlock,
    newDirection,
    removeAct,
    removeBlock,
    removeCast,
    removeScene,
    replaceBlock,
    setStart,
    startingAt,
    typedText,
    updateAct,
    updateCast,
    updateScene,
    type AddableBlockKind,
    type BlockListRef,
    type BlockRef,
    type EditableDirectionKind,
} from '../../../lib/pack-editing';
import { writeStoryFile, type StoryFileWrite } from '../../../lib/pack-file';
import { SceneEditorSession, type SceneEditorSaveState } from '../../../services/scene-editor-session';
import { ScenePackPlayerService } from '../../../services/scene-pack-player.service';
import { ScenePicturesComponent } from './scene-pictures.component';

/** The editor's keys: every one lives under this namespace in en, es and ja (doc 90 §4.6). */
const K = 'story.playerStories.editor';

type EditorTab = 'script' | 'cast' | 'pictures' | 'check';
type PhoneColumn = 'outline' | 'entry' | 'preview';
type Direction = Extract<ScenePackBlock, { kind: 'direction' }>;
type LineBlock = Extract<ScenePackBlock, { kind: 'line' }>;
type ChoiceBlock = Extract<ScenePackBlock, { kind: 'choice' }>;
type BranchBlock = Extract<ScenePackBlock, { kind: 'branch' }>;
type GotoBlock = Extract<ScenePackBlock, { kind: 'goto' }>;

/** One row of a picker: what it writes, and its words. */
interface PickerRow {
    readonly id: string;
    readonly label: string;
}

/** A picker open in the entry column (doc 90 §4.3): a text list the player chooses one row of. */
interface Picker {
    /** The `data-field` of the control that opened it, which gets focus back when it closes. */
    readonly field: string;
    readonly title: string;
    readonly rows: readonly PickerRow[];
    readonly current: string | null;
    /** Narrowed by a search field: `species` asks the catalog, `filter` narrows `rows`. */
    readonly search: 'species' | 'filter' | null;
    /** A music list: a Preview action plays the row under the cursor. */
    readonly music: boolean;
    readonly choose: (id: string) => void;
}

/** A field the editor writes the player's words into. */
type TextField = 'packTitle' | 'actTitle' | 'sceneTitle' | 'lineSay' | 'choicePrompt' | `option${number}` | 'flag' | 'castName';

/**
 * The scene editor (doc 90 §4, PS-8): the player's own scene pack, written
 * as an outline, edited one row at a time, previewed in the story box and
 * played on the game's canvas. It is loaded on demand, inside
 * `SceneEditorDialogComponent` (the dialog its key opens), so none of it is
 * in the boot closure.
 *
 * **Layout** (§4.1). Tabs across the top: Script, Cast and Check. Script is
 * three columns: the outline (a cursor list of the pack's rows, which read
 * like the story), the entry (a form for the row under the cursor) and the
 * preview (the row in the story box, or Play from here). A portrait phone
 * (`TouchDeviceService.isPortraitTouch`) shows one column at a time with a
 * Back row on each, 44px rows and 14px text (§4.5), in the frame's phone
 * fill mode: the whole screen, not the band under the canvas. Measured on
 * the e2e build at 390x844 (2026-12-14), the portrait canvas is a fill scene
 * 494px tall, so the band held a 285px editor whose outline showed one row
 * a page; and the Team Log and the ledger it opens from fill the screen
 * under it anyway, so a docked editor kept no canvas in view.
 *
 * **Input** (§4.2). The outline is one Tab stop, with roving focus: arrows,
 * Home and End walk it, Enter, Space or A open the row's entry, Escape or B
 * go back (a picker, then the entry, then the editor). Alt+↑/↓ move the row,
 * and Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) undo and redo; each also has a
 * button, so a pad or a pointer reaches all of them. Those are modifier
 * chords the binding table (`input-bindings.config.ts`) cannot express, so
 * they live here; the pad's path is the buttons.
 *
 * **Closing.** Autosave writes every draft the contract accepts
 * (`SceneEditorSession`). One it does not (a line left empty) is never
 * written, so closing then asks first (`mayClose`, the dialog's
 * `closePredicate`), and Yes leaves without it.
 *
 * The player's own words reach the template only as bound values, with
 * their language (`lang`, WCAG 3.1.2); every word of ours is a key (§4.6).
 * Nothing here touches the save (doc 90 §2).
 */
@Component({
    selector: 'app-scene-editor',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [SceneEditorSession],
    imports: [
        NgTemplateOutlet,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        PmdScrollShellComponent,
        PmdDialogScrollDirective,
        AutoScrollOverflowDirective,
        LibGameButtonDirective,
        LibGameSearchComponent,
        SpeciesArtNoteComponent,
        ScenePicturesComponent,
    ],
    host: {
        '[class.phone]': 'sheet()',
        '(keydown)': 'onKeydown($event)',
    },
    template: `
        <app-pmd-dialog-frame [label]="t(K + '.title')" scroll="none" size="full">
            <h2 class="title" pmdDialogHeader>{{ packTitle() }}</h2>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                pmdDialogHeader
                [tabs]="tabs()"
                [selected]="tab()"
                [ariaLabel]="t(K + '.tabs')"
                (selectedChange)="switchTab($event)" />
            <div class="editor" data-testid="scene-editor" [attr.data-state]="loadState()">
                @if (loadState() === 'loading') {
                    <p class="note">{{ t(K + '.loading') }}</p>
                } @else if (loadState() !== 'opened') {
                    <p class="note" role="alert">{{ t(K + '.open.' + loadState()) }}</p>
                } @else if (pack(); as pack) {
                    <div class="pane" role="tabpanel" [id]="strip.panelId(tab())" [attr.aria-labelledby]="strip.tabId(tab())">
                        @switch (tab()) {
                            @case ('script') {
                                <div class="columns" [class.phone]="sheet()" [attr.data-column]="column()">
                                    <section class="outline-col" [hidden]="sheet() && column() !== 'outline'" [attr.aria-label]="t(K + '.column.outline')">
                                        <div class="toolbar">
                                            <button type="button" libGameBtn variant="secondary" class="tool" data-tool="undo"
                                                [disabled]="!session.canUndo()" (click)="undo()">{{ t(K + '.undo') }}</button>
                                            <button type="button" libGameBtn variant="secondary" class="tool" data-tool="redo"
                                                [disabled]="!session.canRedo()" (click)="redo()">{{ t(K + '.redo') }}</button>
                                        </div>
                                        <ul class="outline" [appPmdCursorList]="rows()" pageSize="auto" #outline="appPmdCursorList"
                                            [ariaLabel]="t(K + '.column.outline')">
                                            @for (slot of outline.window(); track slot.item.id) { @let row = slot.item;
                                                <li class="outline-item" [appPmdCursorRow]="slot">
                                                    <button type="button" libGameBtn variant="secondary" class="outline-row"
                                                        [class.add-row]="row.kind === 'add'"
                                                        [attr.data-row]="row.id"
                                                        [attr.data-kind]="row.kind"
                                                        [attr.aria-label]="label(row)"
                                                        [attr.aria-expanded]="expandedOf(row)"
                                                        [attr.aria-current]="row.id === cursorId() ? 'true' : null"
                                                        [attr.tabindex]="slot.active ? 0 : -1"
                                                        (focus)="outline.pointTo(slot.index); point(row)"
                                                        (keydown)="onRowKeydown($event, row)"
                                                        (click)="openRow(row)">
                                                        <span class="indent" aria-hidden="true" [style.width.px]="row.depth * outlineIndentPx"></span>
                                                        @if (expandedOf(row) !== null) {
                                                            <span class="chevron" aria-hidden="true">{{ expandedOf(row) === 'true' ? '▾' : '▸' }}</span>
                                                        }
                                                        <span class="row-text" [attr.lang]="rowLang(row)">{{ reading(row) }}</span>
                                                    </button>
                                                </li>
                                            }
                                        </ul>
                                        <app-pmd-cursor-rail [list]="outline" />
                                    </section>

                                    <section class="entry-col" [hidden]="sheet() && column() !== 'entry'" [attr.aria-label]="t(K + '.column.entry')">
                                        @if (sheet()) {
                                            <button type="button" libGameBtn variant="secondary" class="back" data-back="outline"
                                                (click)="showColumn('outline')">{{ t(K + '.back.outline') }}</button>
                                        }
                                        @if (picker()) {
                                            <ng-container [ngTemplateOutlet]="pickerView" />
                                        } @else {
                                            <ng-container [ngTemplateOutlet]="scrollRegion" />
                                        }
                                    </section>

                                    <section class="preview-col" [hidden]="sheet() && column() !== 'preview'" [attr.aria-label]="t(K + '.column.preview')">
                                        @if (sheet()) {
                                            <button type="button" libGameBtn variant="secondary" class="back" data-back="entry"
                                                (click)="showColumn('entry')">{{ t(K + '.back.entry') }}</button>
                                        }
                                        <ng-container [ngTemplateOutlet]="previewView" />
                                    </section>
                                </div>
                            }
                            @case ('cast') {
                                <div class="cast-pane">
                                    @if (picker()) {
                                        <ng-container [ngTemplateOutlet]="pickerView" />
                                    } @else {
                                        <ng-container [ngTemplateOutlet]="scrollRegion" />
                                    }
                                </div>
                            }
                            @case ('pictures') {
                                <ng-container [ngTemplateOutlet]="scrollRegion" />
                            }
                            @case ('check') {
                                <ng-container [ngTemplateOutlet]="scrollRegion" />
                            }
                        }
                    </div>
                }
            </div>
            <p class="status" pmdDialogFooter role="status" data-testid="scene-editor-status">{{ statusText() }}</p>
        </app-pmd-dialog-frame>

        <!-- The editor's one scroll region (a windowed dialog keeps one): the
             entry on Script, the cast on Cast, the findings on Check. Named by
             reference, since the region directive keeps only a static name. -->
        <ng-template #scrollRegion>
            <app-pmd-scroll-shell class="entry-shell">
                <div class="entry" id="scene-editor-entry" role="region" [attr.aria-labelledby]="regionLabelId"
                    [attr.data-testid]="tab() === 'check' ? 'scene-editor-check' : null"
                    appAutoScrollOverflow autoScrollAxis="y" appPmdDialogScroll>
                    @switch (tab()) {
                        @case ('script') {
                            <h3 class="entry-head" [id]="regionLabelId" [attr.lang]="rowLang(current())">{{ reading(current()) }}</h3>
                            <ng-container [ngTemplateOutlet]="entryView" />
                        }
                        @case ('cast') {
                            <span hidden [id]="regionLabelId">{{ t(K + '.tab.cast') }}</span>
                            @if (pack(); as pack) {
                                <p class="note">{{ t(K + '.cast.hint') }}</p>
                                <button type="button" libGameBtn class="wide" data-field="castAdd"
                                    [disabled]="pack.cast.length >= castLimit"
                                    (click)="pickSpecies(null)">{{ t(K + '.cast.add') }}</button>
                                <ul class="cast-list">
                                    @for (member of pack.cast; track member.id; let i = $index) {
                                        <li class="cast-member" [attr.data-cast]="member.id">
                                            <div class="cast-head">
                                                @if (artOf(member)?.url; as url) {
                                                    <img class="portrait" [src]="url" alt="" width="40" height="40" />
                                                }
                                                <span class="cast-species">{{ member.species }}</span>
                                                <app-species-art-note [status]="artOf(member)?.status" />
                                            </div>
                                            <label class="field-label" [for]="'cast-name-' + i">{{ t(K + '.cast.name') }}</label>
                                            <input type="text" class="text-field" [id]="'cast-name-' + i" [attr.data-field]="'castName' + i"
                                                [value]="plain(member.name)" [attr.lang]="textLang(member.name)"
                                                [attr.placeholder]="member.species" [attr.maxlength]="nameChars"
                                                (input)="setCastName(member.id, $event)" (blur)="session.seal()" />
                                            <div class="actions">
                                                <button type="button" libGameBtn variant="secondary" [attr.data-field]="'castSpecies' + i"
                                                    (click)="pickSpecies(member.id)">{{ t(K + '.cast.change') }}</button>
                                                <button type="button" libGameBtn variant="secondary" [attr.data-field]="'castRemove' + i"
                                                    (click)="dropCast(member.id)">{{ t(K + '.cast.remove') }}</button>
                                            </div>
                                        </li>
                                    } @empty {
                                        <li class="note">{{ t(K + '.cast.empty') }}</li>
                                    }
                                </ul>
                            }
                        }
                        @case ('pictures') {
                            <span hidden [id]="regionLabelId">{{ t(K + '.tab.pictures') }}</span>
                            <app-scene-pictures />
                        }
                        @case ('check') {
                            <span hidden [id]="regionLabelId">{{ t(K + '.tab.check') }}</span>
                            @if (findings().length === 0) {
                                <p class="note">{{ t(K + '.check.clear') }}</p>
                            } @else {
                                <p class="note">{{ t(K + '.check.count', { n: '' + findings().length }) }}</p>
                                <ul class="findings">
                                    @for (finding of findings(); track $index) {
                                        <li>
                                            <button type="button" libGameBtn variant="secondary" class="finding"
                                                [attr.data-finding]="finding.code" (click)="goTo(finding.place)">
                                                {{ findingText(finding) }}
                                            </button>
                                        </li>
                                    }
                                </ul>
                            }
                        }
                    }
                </div>
            </app-pmd-scroll-shell>
        </ng-template>

        <!-- The picker (doc 90 §4.3): a text list in the column that opened it. -->
        <ng-template #pickerView>
            @if (picker(); as picker) {
                <div class="picker" data-testid="scene-editor-picker">
                    <h3 class="entry-head">{{ picker.title }}</h3>
                    @if (picker.search) {
                        <lib-game-search class="picker-search" [(value)]="query" [label]="t(K + '.picker.search')"
                            [clearLabel]="t(K + '.picker.clear')" controls="scene-editor-picker-list" />
                    }
                    <ul class="picker-list" id="scene-editor-picker-list" [appPmdCursorList]="pickerRows()" pageSize="auto"
                        #pick="appPmdCursorList" [ariaLabel]="picker.title">
                        @for (slot of pick.window(); track slot.item.id) {
                            <li [appPmdCursorRow]="slot">
                                <button type="button" libGameBtn variant="secondary" class="picker-row"
                                    [attr.data-pick]="slot.item.id"
                                    [attr.aria-pressed]="slot.item.id === picker.current"
                                    [attr.tabindex]="slot.active ? 0 : -1"
                                    (focus)="pick.pointTo(slot.index); pickerCursor.set(slot.item.id)"
                                    (click)="choose(slot.item.id)">{{ slot.item.label }}</button>
                            </li>
                        } @empty {
                            <li class="note">{{ t(K + '.picker.none') }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="pick" />
                    <div class="actions">
                        @if (picker.music) {
                            <button type="button" libGameBtn variant="secondary" data-field="musicPreview"
                                [disabled]="!pickerCursor()" (click)="previewTrack()">{{ t(K + '.music.preview') }}</button>
                        }
                        <button type="button" libGameBtn variant="secondary" data-field="pickerBack" (click)="closePicker()">{{ t(K + '.picker.back') }}</button>
                    </div>
                </div>
            }
        </ng-template>

        <!-- The entry: the form for the row under the cursor. -->
        <ng-template #entryView>
            @let row = current();
            @switch (row.kind) {
                @case ('pack') {
                    <ng-container [ngTemplateOutlet]="textInput"
                        [ngTemplateOutletContext]="{ field: 'packTitle', label: K + '.field.packTitle', text: pack()!.title, max: nameChars }" />
                    <h3 class="entry-head">{{ t(K + '.export.heading') }}</h3>
                    <div class="actions">
                        <button type="button" libGameBtn variant="secondary" data-field="exportFile" [disabled]="!exportable()"
                            aria-describedby="scene-editor-export-note" (click)="exportFile()">{{ t(K + '.export.file') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="exportCopy" [disabled]="!exportable()"
                            aria-describedby="scene-editor-export-note" (click)="exportCopy()">{{ t(K + '.export.copy') }}</button>
                    </div>
                    <p class="note" id="scene-editor-export-note">{{ exportNote() }}</p>
                }
                @case ('act') {
                    <ng-container [ngTemplateOutlet]="textInput"
                        [ngTemplateOutletContext]="{ field: 'actTitle', label: K + '.field.actTitle', text: actOf(row)?.title, max: nameChars }" />
                    <div class="actions">
                        <ng-container [ngTemplateOutlet]="foldButton" [ngTemplateOutletContext]="{ row }" />
                        <button type="button" libGameBtn variant="secondary" data-field="sceneAdd" (click)="addSceneTo(row.act)">{{ t(K + '.scene.add') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="actAdd" (click)="addActAfter()">{{ t(K + '.act.add') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="actRemove" [disabled]="pack()!.acts.length <= 1"
                            (click)="dropAct(row.act)">{{ t(K + '.act.remove') }}</button>
                    </div>
                }
                @case ('scene') {
                    <ng-container [ngTemplateOutlet]="textInput"
                        [ngTemplateOutletContext]="{ field: 'sceneTitle', label: K + '.field.sceneTitle', text: sceneOf(row)?.title, max: nameChars }" />
                    <div class="pickers">
                        <button type="button" libGameBtn variant="secondary" data-field="stage" (click)="pickStage(row)">
                            {{ t(K + '.field.stage', { stage: stageWords(row) }) }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="sceneMusic" (click)="pickSceneMusic(row)">
                            {{ t(K + '.field.music', { track: sceneMusicWords(row) }) }}</button>
                    </div>
                    <div class="actions">
                        <ng-container [ngTemplateOutlet]="foldButton" [ngTemplateOutletContext]="{ row }" />
                        <button type="button" libGameBtn variant="secondary" data-field="sceneStart" [attr.aria-pressed]="row.start"
                            (click)="makeStart(row)">{{ t(K + '.scene.start') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="sceneUp" (click)="shiftScene(row, -1)">{{ t(K + '.move.up') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="sceneDown" (click)="shiftScene(row, 1)">{{ t(K + '.move.down') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="sceneAddAfter" (click)="addSceneTo(row.act, row.scene)">{{ t(K + '.scene.addAfter') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="sceneRemove" [disabled]="(actOf(row)?.scenes?.length ?? 0) <= 1"
                            (click)="dropScene(row)">{{ t(K + '.scene.remove') }}</button>
                    </div>
                }
                @case ('add') {
                    <p class="note">{{ t(K + '.add.hint') }}</p>
                    <div class="kinds" role="group" [attr.aria-label]="t(K + '.add.kinds')">
                        @for (kind of addKinds; track kind) {
                            <button type="button" libGameBtn variant="secondary" class="kind" [attr.data-add]="kind"
                                (click)="add(kind)">{{ t(K + '.add.' + kind) }}</button>
                        }
                    </div>
                }
                @case ('arm') {
                    <p class="note">{{ t(K + '.arm.hint') }}</p>
                }
                @case ('block') {
                    @if (selLine(); as line) {
                        <div class="pickers">
                            <button type="button" libGameBtn variant="secondary" data-field="speaker" (click)="pickSpeaker()">
                                {{ t(K + '.field.speaker', { who: words.speaker(line.who) }) }}</button>
                            <button type="button" libGameBtn variant="secondary" data-field="emotion" (click)="pickEmotion()">
                                {{ t(K + '.field.emotion', { emotion: line.emotion ?? plainEmotion }) }}</button>
                        </div>
                        <ng-container [ngTemplateOutlet]="textInput"
                            [ngTemplateOutletContext]="{ field: 'lineSay', label: K + '.field.say', text: line.say, max: lineChars, area: true }" />
                        <button type="button" libGameBtn variant="secondary" data-field="thought" [attr.aria-pressed]="line.thought === true"
                            (click)="toggleThought(line)">{{ t(K + '.field.thought') }}</button>
                    }
                    @if (selChoice(); as choice) {
                        <ng-container [ngTemplateOutlet]="textInput"
                            [ngTemplateOutletContext]="{ field: 'choicePrompt', label: K + '.field.prompt', text: choice.prompt, max: lineChars, area: true }" />
                        @for (option of choice.options; track option.id; let i = $index) {
                            <ng-container [ngTemplateOutlet]="textInput"
                                [ngTemplateOutletContext]="{ field: 'option' + i, label: K + '.field.option', params: { n: '' + (i + 1) }, text: option.label, max: nameChars }" />
                        }
                        <div class="actions">
                            <button type="button" libGameBtn variant="secondary" data-field="optionAdd" [disabled]="choice.options.length >= optionLimit"
                                (click)="addOption(choice)">{{ t(K + '.option.add') }}</button>
                            <button type="button" libGameBtn variant="secondary" data-field="optionRemove" [disabled]="choice.options.length <= 2"
                                (click)="dropOption(choice)">{{ t(K + '.option.remove') }}</button>
                        </div>
                    }
                    @if (selBranch(); as branch) {
                        <p class="note">{{ t(K + '.branch.when', { when: conditionWords(branch.when) }) }}</p>
                        <div class="kinds" role="group" [attr.aria-label]="t(K + '.branch.kind')">
                            @for (kind of conditionKinds; track kind) {
                                <button type="button" libGameBtn variant="secondary" [attr.data-field]="'when-' + kind"
                                    [attr.aria-pressed]="whenKind(branch) === kind" (click)="setWhenKind(kind)">{{ t(K + '.branch.' + kind) }}</button>
                            }
                        </div>
                        @if (whenKind(branch); as kind) {
                            <button type="button" libGameBtn variant="secondary" data-field="whenTarget" (click)="pickWhenTarget(branch, kind)">
                                {{ t(K + '.branch.pick') }}</button>
                        }
                    }
                    @if (selGoto(); as go) {
                        <button type="button" libGameBtn variant="secondary" data-field="gotoScene" (click)="pickGoto(go)">
                            {{ t(K + '.field.gotoScene', { scene: sceneName(go.scene) }) }}</button>
                    }
                    @if (selDirection(); as d) {
                        <ng-container [ngTemplateOutlet]="directionEntry" [ngTemplateOutletContext]="{ d }" />
                    }
                    <div class="actions">
                        @if (expandedOf(row) !== null) {
                            <ng-container [ngTemplateOutlet]="foldButton" [ngTemplateOutletContext]="{ row }" />
                        }
                        <button type="button" libGameBtn variant="secondary" data-field="blockUp" (click)="shiftBlock(-1)">{{ t(K + '.move.up') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="blockDown" (click)="shiftBlock(1)">{{ t(K + '.move.down') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-field="blockRemove" (click)="dropBlock()">{{ t(K + '.block.remove') }}</button>
                    </div>
                }
            }
            @if (sheet()) {
                <button type="button" libGameBtn class="wide" data-field="toPreview" (click)="showColumn('preview')">{{ t(K + '.toPreview') }}</button>
            }
        </ng-template>

        <!-- A stage direction's fields: one picker or switch per field its kind has. -->
        <ng-template #directionEntry let-d="d">
            @if (editable(d)) {
                <button type="button" libGameBtn variant="secondary" data-field="directionKind" (click)="pickDirectionKind()">
                    {{ t(K + '.field.direction', { kind: t(K + '.direction.kind.' + d.do) }) }}</button>
                @if (has(d, 'who')) {
                    <button type="button" libGameBtn variant="secondary" data-field="who" (click)="pickBody(d)">
                        {{ t(K + '.field.who', { who: words.body(d.who) }) }}</button>
                }
                @switch (d.do) {
                    @case ('walk') {
                        <button type="button" libGameBtn variant="secondary" data-field="to" (click)="pickAnchor(d)">
                            {{ t(K + '.field.to', { to: words.named('anchor', d.to.at) }) }}</button>
                    }
                    @case ('face') {
                        <button type="button" libGameBtn variant="secondary" data-field="facing" (click)="pickFacing(d)">
                            {{ t(K + '.field.facing', { to: facingWords(d.to) }) }}</button>
                    }
                    @case ('emote') {
                        <button type="button" libGameBtn variant="secondary" data-field="glyph" (click)="pickGlyph(d)">
                            {{ t(K + '.field.glyph', { glyph: d.glyph }) }}</button>
                    }
                    @case ('anim') {
                        <button type="button" libGameBtn variant="secondary" data-field="anim" (click)="pickAnim(d)">
                            {{ t(K + '.field.anim', { name: d.name }) }}</button>
                    }
                    @case ('pause') {
                        <div class="kinds" role="group" [attr.aria-label]="t(K + '.field.pause')">
                            @for (ms of pauses; track ms) {
                                <button type="button" libGameBtn variant="secondary" [attr.data-field]="'pause-' + ms" [attr.aria-pressed]="d.ms === ms"
                                    (click)="patchDirection({ ms })">{{ t(K + '.seconds', { seconds: (ms / 1000).toFixed(1) }) }}</button>
                            }
                        </div>
                    }
                    @case ('black') {
                        <ng-container [ngTemplateOutlet]="onOff" [ngTemplateOutletContext]="{ d }" />
                    }
                    @case ('white') {
                        <ng-container [ngTemplateOutlet]="onOff" [ngTemplateOutletContext]="{ d }" />
                    }
                    @case ('flash') {
                        <div class="kinds" role="group" [attr.aria-label]="t(K + '.field.flash')">
                            @for (times of [1, 2]; track times) {
                                <button type="button" libGameBtn variant="secondary" [attr.data-field]="'flash-' + times" [attr.aria-pressed]="d.times === times"
                                    (click)="patchDirection({ times })">{{ t(K + '.times', { n: '' + times }) }}</button>
                            }
                        </div>
                    }
                    @case ('shake') {
                        <div class="kinds" role="group" [attr.aria-label]="t(K + '.field.shake')">
                            @for (strength of ['light', 'heavy']; track strength) {
                                <button type="button" libGameBtn variant="secondary" [attr.data-field]="'shake-' + strength"
                                    [attr.aria-pressed]="d.strength === strength"
                                    (click)="patchDirection({ strength })">{{ t(K + '.shake.' + strength) }}</button>
                            }
                        </div>
                    }
                    @case ('music') {
                        <button type="button" libGameBtn variant="secondary" data-field="directionMusic" (click)="pickDirectionMusic(d)">
                            {{ t(K + '.field.music', { track: d.track === null ? t(K + '.music.silence') : trackWords(d.track) }) }}</button>
                    }
                    @case ('sfx') {
                        <button type="button" libGameBtn variant="secondary" data-field="sound" (click)="pickSound(d)">
                            {{ t(K + '.field.sound', { sound: d.sound }) }}</button>
                    }
                    @case ('set') {
                        <ng-container [ngTemplateOutlet]="idInput" [ngTemplateOutletContext]="{ field: 'flag', label: K + '.field.flag', value: d.flag }" />
                    }
                }
            } @else {
                <p class="note">{{ t(K + '.direction.fixed') }}</p>
            }
        </ng-template>

        <ng-template #onOff let-d="d">
            <div class="kinds" role="group" [attr.aria-label]="t(K + '.direction.kind.' + d.do)">
                @for (on of [true, false]; track on) {
                    <button type="button" libGameBtn variant="secondary" [attr.data-field]="on ? 'on' : 'off'" [attr.aria-pressed]="d.on === on"
                        (click)="patchDirection({ on })">{{ t(K + (on ? '.switch.on' : '.switch.off')) }}</button>
                }
            </div>
        </ng-template>

        <ng-template #foldButton let-row="row">
            <button type="button" libGameBtn variant="secondary" data-field="fold" [attr.aria-expanded]="expandedOf(row)"
                (click)="toggleFold(row)">{{ t(K + (expandedOf(row) === 'true' ? '.fold' : '.unfold')) }}</button>
        </ng-template>

        <!-- The player's words: their text, in their language. A key we wrote is shown as its words, as the placeholder. -->
        <ng-template #textInput let-field="field" let-label="label" let-params="params" let-text="text" let-max="max" let-area="area">
            <label class="field-label" [for]="'scene-editor-' + field">{{ t(label, params) }}</label>
            @if (area) {
                <textarea class="text-field" rows="3" [id]="'scene-editor-' + field" [attr.data-field]="field"
                    [value]="plain(text)" [attr.lang]="textLang(text)" [attr.placeholder]="keyWords(text)" [attr.maxlength]="max"
                    (input)="writeText(field, $event)" (blur)="session.seal()"></textarea>
            } @else {
                <input type="text" class="text-field" [id]="'scene-editor-' + field" [attr.data-field]="field"
                    [value]="plain(text)" [attr.lang]="textLang(text)" [attr.placeholder]="keyWords(text)" [attr.maxlength]="max"
                    (input)="writeText(field, $event)" (blur)="session.seal()" />
            }
        </ng-template>

        <ng-template #idInput let-field="field" let-label="label" let-value="value">
            <label class="field-label" [for]="'scene-editor-' + field">{{ t(label) }}</label>
            <input type="text" class="text-field" [id]="'scene-editor-' + field" [attr.data-field]="field" [value]="value"
                spellcheck="false" autocomplete="off" [attr.maxlength]="idChars"
                (input)="writeText(field, $event)" (blur)="session.seal()" />
        </ng-template>

        <!-- The preview: the row in the story box, or the scene played on the canvas. -->
        <ng-template #previewView>
            @let row = current();
            <div class="preview" data-testid="scene-editor-preview">
                @if (previewable()) {
                    <button type="button" libGameBtn class="wide" data-field="previewLine" [disabled]="busy()" (click)="previewRow()">
                        {{ t(K + '.preview.line') }}</button>
                }
                @if (playTarget(row); as target) {
                    <button type="button" libGameBtn class="wide" data-play [disabled]="busy() || findings().length > 0"
                        (click)="playFrom(target.act, target.scene)">
                        {{ t(row.kind === 'pack' ? K + '.preview.playStory' : K + '.preview.playScene') }}</button>
                    @if (findings().length > 0) {
                        <p class="note">{{ t(K + '.preview.fixFirst', { n: '' + findings().length }) }}</p>
                    }
                }
                @if (!previewable() && !playTarget(row)) {
                    <p class="note">{{ t(K + '.preview.none') }}</p>
                }
            </div>
        </ng-template>
    `,
    styles: [
        `
            /* A portrait phone (doc 90 §4.5): one column at a time, rows a finger can take. */
            :host(.phone) app-pmd-dialog-frame {
                --lib-game-btn-min-height: 44px;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .editor,
            .pane,
            .cast-pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-height: 0;
                height: 100%;
            }

            .columns {
                display: grid;
                grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 0.7fr);
                gap: 10px;
                flex: 1 1 auto;
                min-height: 0;
            }

            .columns.phone {
                grid-template-columns: minmax(0, 1fr);
            }

            .outline-col,
            .entry-col,
            .preview-col {
                display: flex;
                flex-direction: column;
                gap: 6px;
                min-height: 0;
            }

            .outline-col[hidden],
            .entry-col[hidden],
            .preview-col[hidden] {
                display: none;
            }

            .toolbar,
            .actions,
            .pickers,
            .kinds {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
            }

            .outline,
            .picker-list,
            .cast-list,
            .findings {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .outline,
            .picker-list {
                display: flex;
                flex-direction: column;
                gap: 2px;
            }

            .outline-row,
            .picker-row {
                display: flex;
                align-items: center;
                gap: 6px;
                width: 100%;
                min-height: var(--ui-target-min, 24px);
                padding: 6px 8px;
                text-align: left;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .indent {
                flex: 0 0 auto;
            }

            .row-text {
                flex: 1 1 auto;
                min-width: 0;
                overflow: hidden;
                white-space: nowrap;
                text-overflow: ellipsis;
            }

            .add-row {
                color: var(--pmd-info);
            }

            .chevron {
                flex: 0 0 auto;
                color: var(--pmd-gold);
            }

            .entry-shell {
                flex: 1 1 auto;
                min-height: 0;
            }

            .entry {
                display: flex;
                flex-direction: column;
                gap: 6px;
                height: 100%;
                padding-right: 4px;
            }

            /* The region scrolls: what is in it keeps its own height rather than shrink to fit. */
            .entry > *,
            .preview > *,
            .picker > :not(.picker-list) {
                flex-shrink: 0;
            }

            .entry .actions > button,
            .entry .pickers > button,
            .entry .kinds > button {
                flex: 0 1 auto;
            }

            .entry-head {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: var(--pmd-gold);
            }

            .picker {
                display: flex;
                flex-direction: column;
                gap: 6px;
                flex: 1 1 auto;
                min-height: 0;
            }

            .field-label {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.85;
            }

            .text-field {
                box-sizing: border-box;
                width: 100%;
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.35;
                padding: 6px 8px;
            }

            textarea.text-field {
                resize: vertical;
            }

            .note {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.5;
                opacity: 0.85;
            }

            .wide,
            .back {
                width: 100%;
            }

            .preview {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .cast-list {
                display: flex;
                flex-direction: column;
                gap: 10px;
            }

            .cast-member {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .cast-head {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .cast-species {
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .portrait {
                width: 40px;
                height: 40px;
                image-rendering: pixelated;
            }

            .findings {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .finding {
                width: 100%;
                text-align: left;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .status {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.5;
                color: var(--pmd-info);
            }

            /* The band sheet's own floor: rows of 44px and text of 14px or more (doc 90 §4.5). */
            :host(.phone) .outline-row,
            :host(.phone) .picker-row,
            :host(.phone) .finding,
            :host(.phone) .text-field,
            :host(.phone) .note,
            :host(.phone) .field-label,
            :host(.phone) .status {
                font-size: max(14px, calc(14px * var(--ui-font-scale, 1)));
            }

            :host(.phone) .outline-row,
            :host(.phone) .picker-row {
                min-height: 44px;
            }
        `,
    ],
})
export class SceneEditorComponent {
    protected readonly K = K;
    protected readonly session = inject(SceneEditorSession);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly ref = inject<DialogRef<void>>(DialogRef, { optional: true });
    private readonly music = inject(MusicService);
    private readonly player = inject(ScenePackPlayerService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly crashReports = inject(CrashReportService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly data = injectDialogData(SCENE_EDITOR_DIALOG);

    protected readonly sheet = inject(TouchDeviceService).isPortraitTouch;
    protected readonly pack = this.session.pack;
    protected readonly loadState = signal<'loading' | 'opened' | 'missing' | 'unreadable' | 'unavailable'>('loading');
    protected readonly tab = signal<EditorTab>('script');
    protected readonly column = signal<PhoneColumn>('outline');
    protected readonly collapsed = signal<ReadonlySet<string>>(new Set());
    protected readonly cursorId = signal<string>(PACK_ROW_ID);
    protected readonly picker = signal<Picker | null>(null);
    protected readonly pickerCursor = signal<string | null>(null);
    protected readonly query = signal('');
    protected readonly busy = signal(false);
    private readonly message = signal('');
    protected readonly art = signal<Readonly<Record<string, SpeciesArt>>>({});

    protected readonly addKinds = ADDABLE_BLOCK_KINDS;
    protected readonly conditionKinds = CONDITION_KINDS;
    protected readonly pauses = [500, 1000, 2000, 3000];
    protected readonly castLimit = SCENE_PACK_LIMITS.cast;
    protected readonly optionLimit = SCENE_PACK_LIMITS.options;
    protected readonly nameChars = SCENE_PACK_LIMITS.nameChars;
    protected readonly lineChars = SCENE_PACK_LIMITS.lineChars;
    protected readonly idChars = SCENE_PACK_LIMITS.idChars;
    /** The plain face, which a line leaves unnamed. */
    protected readonly plainEmotion = EMOTION_CHOICES[0]!;
    protected readonly regionLabelId = 'scene-editor-region-label';
    /** How far each level of the outline is set in, in pane px. */
    protected readonly outlineIndentPx = 10;

    private readonly outlineList = viewChild<PmdCursorListDirective<OutlineRow>>('outline');
    /** Whether the player said Yes to leaving a draft that cannot be saved, or the editor is closing to play. */
    private leaving = false;
    /** What was playing before a music picker previewed a track, to put back when it closes. */
    private musicBefore: { readonly track: string | null } | null = null;

    protected readonly tabs = computed<PmdTab<EditorTab>[]>(() => [
        { key: 'script', label: this.t(`${K}.tab.script`) },
        { key: 'cast', label: this.t(`${K}.tab.cast`), badge: this.pack()?.cast.length ?? 0 },
        { key: 'pictures', label: this.t(`${K}.tab.pictures`), badge: this.pack()?.images.length ?? 0 },
        { key: 'check', label: this.t(`${K}.tab.check`), badge: this.findings().length },
    ]);

    protected readonly rows = computed(() => {
        const pack = this.pack();
        return pack ? outlineRows(pack, this.collapsed()) : [];
    });

    /** The row under the cursor; the pack's row when the cursor's row is gone. */
    protected readonly current = computed<OutlineRow>(() => {
        const rows = this.rows();
        return rows.find(row => row.id === this.cursorId()) ?? rows[0] ?? { kind: 'pack', id: PACK_ROW_ID, depth: 0 };
    });

    private readonly currentBlock = computed(() => {
        const row = this.current();
        const pack = this.pack();
        return row.kind === 'block' && pack ? blockAt(pack, row.ref) : null;
    });

    protected readonly selLine = computed(() => narrow<LineBlock>(this.currentBlock(), 'line'));
    protected readonly selChoice = computed(() => narrow<ChoiceBlock>(this.currentBlock(), 'choice'));
    protected readonly selBranch = computed(() => narrow<BranchBlock>(this.currentBlock(), 'branch'));
    protected readonly selGoto = computed(() => narrow<GotoBlock>(this.currentBlock(), 'goto'));
    protected readonly selDirection = computed(() => narrow<Direction>(this.currentBlock(), 'direction'));

    protected readonly findings = computed<readonly EditorFinding[]>(() => this.session.check()?.findings ?? []);

    protected readonly previewable = computed(() => {
        const block = this.currentBlock();
        return block?.kind === 'line' || block?.kind === 'choice' || (block?.kind === 'direction' && block.do === 'prompt');
    });

    protected readonly pickerRows = computed<readonly PickerRow[]>(() => {
        const picker = this.picker();
        if (!picker) return [];
        const query = this.query().trim().toLowerCase();
        if (picker.search === 'species') return speciesChoices(query).map(name => ({ id: name, label: name }));
        if (picker.search === 'filter' && query) return picker.rows.filter(row => row.label.toLowerCase().includes(query));
        return picker.rows;
    });

    protected readonly statusText = computed(() => this.message() || this.saveWords(this.session.saveState()));

    /** Export is offered once Check has run and found nothing: a file the game would refuse to import helps nobody. */
    protected readonly exportable = computed(() => {
        const check = this.session.check();
        return check !== null && check.findings.length === 0;
    });

    protected readonly exportNote = computed(() => {
        const check = this.session.check();
        if (!check) return this.t(`${K}.export.checking`);
        if (check.findings.length > 0) return this.t(`${K}.export.fixFirst`, { n: String(check.findings.length) });
        return this.t(`${K}.export.hint`);
    });

    /** The outline's words, in the reader's language (`OutlineWords`). */
    protected readonly words: OutlineWords = {
        t: (key, params) => this.t(key, params),
        text: text => this.textWords(text),
        speaker: who => this.speakerWords(who),
        body: id => this.bodyWords(id),
        named: (family, name) => (family === 'anchor' ? this.optionalT(`${K}.anchor.${name}`) ?? name : name),
    };

    constructor() {
        const open = this.data?.packId ?? null;
        void this.session
            .open(open, this.trans.getCurrentLang() || 'en', this.data?.startFrom ?? null)
            .then(state => {
                this.loadState.set(state);
                const resume = this.session.resumeRow();
                if (resume) this.cursorId.set(resume);
            })
            .catch(this.crashReports.reportRejection('player-stories/editor-open'));
        const note = this.data?.played;
        if (note) this.message.set(this.t(`${K}.played.${note}`));

        // Keep the outline's cursor on the row the editor means, as rows come and go.
        effect(() => {
            const index = this.rows().findIndex(row => row.id === this.cursorId());
            const list = this.outlineList();
            if (list && index >= 0) untracked(() => list.moveTo(index));
        });

        // The Cast tab's faces: each member's own, fetched when the tab shows them.
        effect(() => {
            const cast = this.tab() === 'cast' ? (this.pack()?.cast ?? []) : [];
            untracked(() => cast.forEach(member => this.loadArt(member)));
        });

        // B on a pad goes back a level, as Escape does, before it closes anything.
        const release = this.dialogs.claimInput({ element: this.host.nativeElement, cancel: () => this.back() });
        inject(DestroyRef).onDestroy(() => {
            release();
            this.restoreMusic();
            if (!this.leaving && this.session.unsaved()) void this.session.saveNow().catch(this.crashReports.reportRejection('player-stories/editor-close'));
        });
    }

    // ── closing ───────────────────────────────────────────────────────────

    /**
     * The dialog's close check (`closePredicate`, through the dialog shell): a draft the store holds,
     * or one it can still write, closes at once (the write finishes after);
     * one it cannot write asks first.
     */
    mayClose(): boolean {
        const pack = this.pack();
        if (this.leaving || !pack || !this.session.unsaved()) return true;
        // The contract is asked here, not the save state: an edit made a
        // moment ago is still waiting out the autosave ('pending').
        const state = this.session.saveState();
        const reason = !checkScenePack(pack).ok ? 'blocked' : state === 'conflict' || state === 'full' ? state : null;
        if (!reason) return true;
        void this.dialogs
            .confirm({
                title: this.t(`${K}.leave.title`),
                body: this.t(`${K}.leave.${reason}`, { n: String(Math.max(1, this.findings().length)) }),
                confirmLabel: this.t(`${K}.leave.yes`),
                cancelLabel: this.t(`${K}.leave.no`),
                defaultTo: 'cancel',
            })
            .then(yes => {
                if (!yes) return;
                this.leaving = true;
                this.ref?.close();
            });
        return false;
    }

    // ── keys ──────────────────────────────────────────────────────────────

    protected onKeydown(event: KeyboardEvent): void {
        const key = event.key.toLowerCase();
        if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
            event.preventDefault();
            event.stopPropagation();
            if (key === 'y' || event.shiftKey) this.redo();
            else this.undo();
            return;
        }
        if (event.key === 'Escape' && this.backOne()) {
            event.preventDefault();
            event.stopPropagation();
        }
    }

    protected onRowKeydown(event: KeyboardEvent, row: OutlineRow): void {
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        event.preventDefault();
        event.stopPropagation();
        const delta = event.key === 'ArrowUp' ? -1 : 1;
        if (row.kind === 'block') this.shiftBlock(delta, true);
        else if (row.kind === 'scene') this.shiftScene(row, delta, true);
    }

    /** B: one level back, or the editor's close when there is none. */
    private back(): void {
        if (!this.backOne()) this.ref?.close();
    }

    /** Escape or B one level: a picker, then the entry or preview, then nothing (the dialog's own close). */
    private backOne(): boolean {
        if (this.picker()) {
            this.closePicker();
            return true;
        }
        if (this.tab() !== 'script') return false;
        if (this.sheet() && this.column() !== 'outline') {
            this.showColumn(this.column() === 'preview' ? 'entry' : 'outline');
            return true;
        }
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.closest('.entry-col, .preview-col')) {
            this.focusOutline();
            return true;
        }
        return false;
    }

    // ── tabs, columns, rows ───────────────────────────────────────────────

    protected switchTab(tab: EditorTab): void {
        this.closePicker(false);
        this.tab.set(tab);
    }

    protected showColumn(column: PhoneColumn): void {
        this.column.set(column);
        if (column === 'outline') this.focusOutline();
        else this.focusFirstIn(column === 'entry' ? '.entry-col' : '.preview-col');
    }

    /** The cursor moved onto a row: the entry follows it. */
    protected point(row: OutlineRow): void {
        if (row.id === this.cursorId()) return;
        this.closePicker(false);
        this.session.seal();
        this.cursorId.set(row.id);
    }

    /** Enter, Space, A or a click: open the row's entry. */
    protected openRow(row: OutlineRow): void {
        this.point(row);
        if (this.sheet()) this.column.set('entry');
        this.focusFirstIn('.entry-col', row.kind === 'add' ? '[data-add]' : '[data-field]');
    }

    protected expandedOf(row: OutlineRow): 'true' | 'false' | null {
        if (row.kind === 'act' || row.kind === 'scene') return row.expanded ? 'true' : 'false';
        if (row.kind === 'block' && row.expanded !== null) return row.expanded ? 'true' : 'false';
        return null;
    }

    protected toggleFold(row: OutlineRow): void {
        const next = new Set(this.collapsed());
        if (next.has(row.id)) next.delete(row.id);
        else next.add(row.id);
        this.collapsed.set(next);
    }

    protected reading(row: OutlineRow): string {
        const pack = this.pack();
        return pack ? rowReading(pack, row, this.words) : '';
    }

    protected label(row: OutlineRow): string {
        const pack = this.pack();
        return pack ? rowLabel(pack, row, this.words) : '';
    }

    /** A row whose reading is mostly the player's words carries their language. */
    protected rowLang(row: OutlineRow): string | null {
        const pack = this.pack();
        if (!pack || row.kind !== 'block' || row.block.kind !== 'line') return null;
        return this.textLang(row.block.say);
    }

    private focusOutline(): void {
        afterNextRender(() => this.outlineList()?.focusCursor(), { injector: this.injector });
    }

    private focusFirstIn(column: string, selector = 'button:not([disabled]), input, textarea'): void {
        afterNextRender(
            () => {
                const root = this.host.nativeElement.querySelector<HTMLElement>(column);
                const target = root?.querySelector<HTMLElement>(selector) ?? root?.querySelector<HTMLElement>('button:not([disabled]), input, textarea');
                target?.focus();
            },
            { injector: this.injector },
        );
    }

    private focusField(field: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus(), { injector: this.injector });
    }

    // ── undo ──────────────────────────────────────────────────────────────

    protected undo(): void {
        if (this.session.undo()) this.message.set('');
    }

    protected redo(): void {
        if (this.session.redo()) this.message.set('');
    }

    // ── text ──────────────────────────────────────────────────────────────

    /** The player's words as typed; '' for one of our keys, which shows as the placeholder. */
    protected plain(text: ScenePackText | undefined): string {
        return text && 'text' in text ? text.text : '';
    }

    protected keyWords(text: ScenePackText | undefined): string | null {
        return text && 'key' in text ? this.t(text.key) : null;
    }

    protected textLang(text: ScenePackText | undefined): string | null {
        if (!text || !('text' in text)) return null;
        return text.lang ?? this.pack()?.lang ?? null;
    }

    protected writeText(field: TextField, event: Event): void {
        const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
        const pack = this.pack();
        if (!pack) return;
        const typed = typedText(value, pack.lang);
        const row = this.current();
        this.message.set('');
        this.session.apply(p => {
            switch (field) {
                case 'packTitle':
                    return { ...p, title: typed };
                case 'actTitle':
                    return row.kind === 'act' ? updateAct(p, row.act, { title: typed }) : null;
                case 'sceneTitle':
                    return row.kind === 'scene' ? updateScene(p, row.act, row.scene, { title: typed }) : null;
                case 'lineSay':
                    return this.editBlockIn(p, block => (block.kind === 'line' ? { ...block, say: typed } : block));
                case 'choicePrompt':
                    return this.editBlockIn(p, block => (block.kind === 'choice' ? { ...block, prompt: typed } : block));
                case 'flag':
                    return this.editBlockIn(p, block => (block.kind === 'direction' && block.do === 'set' ? { ...block, flag: value } : block));
                default: {
                    const option = /^option(\d+)$/.exec(field);
                    if (!option) return null;
                    const index = Number(option[1]);
                    return this.editBlockIn(p, block =>
                        block.kind === 'choice' ? { ...block, options: block.options.map((o, i) => (i === index ? { ...o, label: typed } : o)) } : block,
                    );
                }
            }
        }, `${row.id}:${field}`);
    }

    protected setCastName(id: string, event: Event): void {
        const value = (event.target as HTMLInputElement).value;
        const pack = this.pack();
        if (!pack) return;
        this.session.apply(p => updateCast(p, id, { name: value ? typedText(value, pack.lang) : undefined }), `cast:${id}:name`);
    }

    // ── block edits ───────────────────────────────────────────────────────

    private editBlockIn(pack: ScenePack, edit: (block: ScenePackBlock) => ScenePackBlock): ScenePack | null {
        const row = this.current();
        if (row.kind !== 'block') return null;
        const block = blockAt(pack, row.ref);
        return block ? replaceBlock(pack, row.ref, edit(block)) : null;
    }

    private editBlock(edit: (block: ScenePackBlock) => ScenePackBlock): void {
        this.session.seal();
        this.session.apply(pack => this.editBlockIn(pack, edit));
    }

    protected add(kind: AddableBlockKind): void {
        const row = this.current();
        if (row.kind !== 'add') return;
        const pack = this.pack();
        if (!pack) return;
        const list: BlockListRef = row.list;
        const index = blockList(pack, list)?.length ?? 0;
        this.session.seal();
        if (!this.session.apply(p => insertBlock(p, list, index, newBlock(kind, p, list)))) return;
        const id = blockRowId({ list, index });
        this.cursorId.set(id);
        this.focusFirstIn('.entry-col', kind === 'line' ? 'textarea' : '[data-field]');
    }

    protected shiftBlock(delta: 1 | -1, keepFocusOnRow = false): void {
        const row = this.current();
        if (row.kind !== 'block') return;
        let landed: BlockRef | null = null;
        this.session.seal();
        this.session.apply(pack => {
            const moved = moveBlock(pack, row.ref, delta);
            landed = moved?.ref ?? null;
            return moved?.pack ?? null;
        });
        if (!landed) {
            this.message.set(this.t(`${K}.move.edge`));
            return;
        }
        this.cursorId.set(blockRowId(landed));
        if (keepFocusOnRow) this.focusOutline();
    }

    protected dropBlock(): void {
        const row = this.current();
        if (row.kind !== 'block') return;
        this.session.seal();
        this.session.apply(pack => removeBlock(pack, row.ref));
        const siblings = row.siblings - 1;
        this.cursorId.set(siblings > 0 ? blockRowId({ list: row.ref.list, index: Math.min(row.ref.index, siblings - 1) }) : `${listRowId(row.ref.list)}+`);
        this.message.set(this.t(`${K}.block.removed`));
        this.focusOutline();
    }

    protected toggleThought(line: LineBlock): void {
        this.editBlock(block => (block.kind === 'line' ? withFlag(block, 'thought', !line.thought) : block));
    }

    protected addOption(choice: ChoiceBlock): void {
        const taken = new Set(choice.options.map(option => option.id));
        let n = choice.options.length + 1;
        while (taken.has(`option-${n}`)) n++;
        this.editBlock(block =>
            block.kind === 'choice' ? { ...block, options: [...block.options, { id: `option-${n}`, label: { key: `${K}.new.option` }, replies: [] }] } : block,
        );
    }

    protected dropOption(choice: ChoiceBlock): void {
        if (choice.options.length <= 2) return;
        this.editBlock(block => (block.kind === 'choice' ? { ...block, options: block.options.slice(0, -1) } : block));
    }

    protected patchDirection(patch: Record<string, unknown>): void {
        this.editBlock(block => (block.kind === 'direction' ? ({ ...block, ...patch } as ScenePackBlock) : block));
    }

    protected editable(d: Direction): boolean {
        return isEditableDirection(d);
    }

    protected has(d: Direction, field: 'who'): d is Extract<Direction, { who: string }> {
        return field in d;
    }

    protected whenKind(branch: BranchBlock): ConditionKind | null {
        return conditionKind(branch.when);
    }

    protected setWhenKind(kind: ConditionKind): void {
        const pack = this.pack();
        const row = this.current();
        if (!pack || row.kind !== 'block') return;
        const sceneId = pack.acts[row.ref.list.act]?.scenes[row.ref.list.scene]?.id ?? '';
        this.editBlock(block => (block.kind === 'branch' && conditionKind(block.when) !== kind ? { ...block, when: newCondition(kind, pack, sceneId) } : block));
    }

    // ── acts and scenes ───────────────────────────────────────────────────

    protected actOf(row: OutlineRow): ScenePack['acts'][number] | undefined {
        return row.kind === 'act' || row.kind === 'scene' ? this.pack()?.acts[row.act] : undefined;
    }

    protected sceneOf(row: OutlineRow): ScenePack['acts'][number]['scenes'][number] | undefined {
        return row.kind === 'scene' ? this.pack()?.acts[row.act]?.scenes[row.scene] : undefined;
    }

    protected addSceneTo(act: number, after?: number): void {
        let landed: number | null = null;
        this.session.seal();
        this.session.apply(pack => {
            const added = addScene(pack, act, after);
            landed = added?.scene ?? null;
            return added?.pack ?? null;
        });
        if (landed === null) {
            this.message.set(this.t(`${K}.scene.full`));
            return;
        }
        this.openNew(listRowId({ act, scene: landed, nest: [] }), `a${act}`);
    }

    protected addActAfter(): void {
        let landed: number | null = null;
        this.session.seal();
        this.session.apply(pack => {
            const added = addAct(pack);
            landed = added?.act ?? null;
            return added?.pack ?? null;
        });
        if (landed === null) {
            this.message.set(this.t(`${K}.act.full`));
            return;
        }
        this.openNew(`a${landed}`);
    }

    private openNew(rowId: string, ...open: string[]): void {
        if (open.length) {
            const next = new Set(this.collapsed());
            for (const id of open) next.delete(id);
            this.collapsed.set(next);
        }
        this.cursorId.set(rowId);
        this.focusFirstIn('.entry-col', '[data-field]');
    }

    protected dropAct(act: number): void {
        this.session.seal();
        if (this.session.apply(pack => removeAct(pack, act))) {
            this.cursorId.set(`a${Math.max(0, act - 1)}`);
            this.message.set(this.t(`${K}.act.removed`));
            this.focusOutline();
        }
    }

    protected dropScene(row: OutlineRow): void {
        if (row.kind !== 'scene') return;
        this.session.seal();
        if (this.session.apply(pack => removeScene(pack, row.act, row.scene))) {
            this.cursorId.set(listRowId({ act: row.act, scene: Math.max(0, row.scene - 1), nest: [] }));
            this.message.set(this.t(`${K}.scene.removed`));
            this.focusOutline();
        }
    }

    protected shiftScene(row: OutlineRow, delta: 1 | -1, keepFocusOnRow = false): void {
        if (row.kind !== 'scene') return;
        let landed: number | null = null;
        this.session.seal();
        this.session.apply(pack => {
            const moved = moveScene(pack, row.act, row.scene, delta);
            landed = moved?.scene ?? null;
            return moved?.pack ?? null;
        });
        if (landed === null) {
            this.message.set(this.t(`${K}.move.edge`));
            return;
        }
        this.cursorId.set(listRowId({ act: row.act, scene: landed, nest: [] }));
        if (keepFocusOnRow) this.focusOutline();
    }

    protected makeStart(row: OutlineRow): void {
        if (row.kind !== 'scene') return;
        this.session.seal();
        this.session.apply(pack => setStart(pack, row.act, row.scene));
    }

    protected stageWords(row: OutlineRow): string {
        const stage = this.sceneOf(row)?.stage;
        if (!stage || 'blank' in stage) return this.t(`${K}.stage.blank`);
        if ('backdrop' in stage) return stage.backdrop;
        if ('image' in stage) return this.pictureWords(stage.image);
        return stage.map;
    }

    protected sceneMusicWords(row: OutlineRow): string {
        const music = this.sceneOf(row)?.music;
        if (music === undefined) return this.t(`${K}.music.keep`);
        return music === null ? this.t(`${K}.music.silence`) : this.trackWords(music);
    }

    protected trackWords(id: string): string {
        return trackName(id);
    }

    protected sceneName(sceneId: string): string {
        const pack = this.pack();
        for (const act of pack?.acts ?? []) {
            const scene = act.scenes.find(s => s.id === sceneId);
            if (scene) return this.textWords(scene.title);
        }
        return sceneId;
    }

    protected conditionWords(condition: ScenePackCondition): string {
        return conditionReading(condition, this.words);
    }

    protected facingWords(to: string): string {
        return (FACING_CHOICES as readonly string[]).includes(to) ? this.words.named('anchor', to) : this.bodyWords(to);
    }

    // ── pickers ───────────────────────────────────────────────────────────

    private openPicker(picker: Picker): void {
        this.query.set('');
        this.pickerCursor.set(picker.current);
        this.picker.set(picker);
        afterNextRender(
            () => {
                const host = this.host.nativeElement;
                const current = [...host.querySelectorAll<HTMLElement>('[data-pick]')].find(row => row.dataset['pick'] === picker.current);
                (current ?? host.querySelector<HTMLElement>('.picker-search input, [data-pick]'))?.focus();
            },
            { injector: this.injector },
        );
    }

    protected closePicker(refocus = true): void {
        const picker = this.picker();
        if (!picker) return;
        this.picker.set(null);
        this.restoreMusic();
        if (refocus) this.focusField(picker.field);
    }

    protected choose(id: string): void {
        const picker = this.picker();
        if (!picker) return;
        picker.choose(id);
        this.closePicker();
    }

    private rowsOf(ids: readonly string[], words: (id: string) => string): PickerRow[] {
        return ids.map(id => ({ id, label: words(id) }));
    }

    protected pickSpeaker(): void {
        const line = this.selLine();
        const pack = this.pack();
        if (!line || !pack) return;
        this.openPicker({
            field: 'speaker',
            title: this.t(`${K}.picker.speaker`),
            rows: this.rowsOf(speakerChoices(pack), id => this.speakerWords(id as ScenePackSpeaker)),
            current: speakerChoiceOf(line.who),
            search: null,
            music: false,
            choose: id => this.editBlock(block => (block.kind === 'line' ? { ...block, who: id as ScenePackSpeaker } : block)),
        });
    }

    protected pickEmotion(): void {
        const line = this.selLine();
        if (!line) return;
        this.openPicker({
            field: 'emotion',
            title: this.t(`${K}.picker.emotion`),
            rows: this.rowsOf(EMOTION_CHOICES, id => id),
            current: line.emotion ?? EMOTION_CHOICES[0]!,
            search: 'filter',
            music: false,
            choose: id => this.editBlock(block => (block.kind === 'line' ? withValue(block, 'emotion', id === EMOTION_CHOICES[0] ? undefined : id) : block)),
        });
    }

    protected pickGoto(go: GotoBlock): void {
        const pack = this.pack();
        if (!pack) return;
        const scenes = sceneChoices(pack);
        this.openPicker({
            field: 'gotoScene',
            title: this.t(`${K}.picker.scene`),
            rows: scenes.map(s => ({ id: s.sceneId, label: this.sceneName(s.sceneId) })),
            current: go.scene,
            search: null,
            music: false,
            choose: id => {
                const target = scenes.find(s => s.sceneId === id);
                if (target) this.editBlock(block => (block.kind === 'goto' ? { ...block, act: target.actId, scene: target.sceneId } : block));
            },
        });
    }

    protected pickWhenTarget(branch: BranchBlock, kind: ConditionKind): void {
        const pack = this.pack();
        if (!pack) return;
        const when = branch.when;
        if (kind === 'seen') {
            this.openPicker({
                field: 'whenTarget',
                title: this.t(`${K}.picker.scene`),
                rows: sceneChoices(pack).map(s => ({ id: s.sceneId, label: this.sceneName(s.sceneId) })),
                current: 'seen' in when ? when.seen : null,
                search: null,
                music: false,
                choose: id => this.editBlock(block => (block.kind === 'branch' ? { ...block, when: { seen: id } } : block)),
            });
            return;
        }
        if (kind === 'flag') {
            const flags = flagIds(pack);
            this.openPicker({
                field: 'whenTarget',
                title: this.t(`${K}.picker.flag`),
                rows: this.rowsOf([...flags], id => id),
                current: 'flag' in when ? when.flag : null,
                search: null,
                music: false,
                choose: id => this.editBlock(block => (block.kind === 'branch' ? { ...block, when: { flag: id } } : block)),
            });
            return;
        }
        const rows = choiceChoices(pack).flatMap(choice =>
            choice.options.map(option => ({ id: `${choice.id}\u0000${option}`, label: this.t(`${K}.condition.choice`, { choice: choice.id, option }) })),
        );
        this.openPicker({
            field: 'whenTarget',
            title: this.t(`${K}.picker.answer`),
            rows,
            current: 'choice' in when ? `${when.choice}\u0000${when.is}` : null,
            search: null,
            music: false,
            choose: id => {
                const [choice, is] = id.split('\u0000');
                if (choice && is) this.editBlock(block => (block.kind === 'branch' ? { ...block, when: { choice, is } } : block));
            },
        });
    }

    protected pickDirectionKind(): void {
        const d = this.selDirection();
        const pack = this.pack();
        if (!d || !pack) return;
        this.openPicker({
            field: 'directionKind',
            title: this.t(`${K}.picker.direction`),
            rows: this.rowsOf(EDITABLE_DIRECTION_KINDS, kind => this.t(`${K}.direction.kind.${kind}`)),
            current: d.do,
            search: null,
            music: false,
            choose: id => this.editBlock(block => (block.kind === 'direction' && block.do !== id ? newDirection(id as EditableDirectionKind, pack) : block)),
        });
    }

    protected pickBody(d: Direction): void {
        const pack = this.pack();
        if (!pack || !('who' in d)) return;
        const ids = d.do === 'enter' ? castChoices(pack) : bodyChoices(pack);
        this.openPicker({
            field: 'who',
            title: this.t(`${K}.picker.who`),
            rows: this.rowsOf(ids, id => this.bodyWords(id)),
            current: d.who,
            search: null,
            music: false,
            choose: id => this.patchDirection({ who: id }),
        });
    }

    protected pickAnchor(d: Extract<Direction, { do: 'walk' }>): void {
        this.openPicker({
            field: 'to',
            title: this.t(`${K}.picker.anchor`),
            rows: this.rowsOf(ANCHOR_CHOICES, id => this.words.named('anchor', id)),
            current: d.to.at,
            search: null,
            music: false,
            choose: id => this.patchDirection({ to: { at: id } }),
        });
    }

    protected pickFacing(d: Extract<Direction, { do: 'face' }>): void {
        const pack = this.pack();
        if (!pack) return;
        this.openPicker({
            field: 'facing',
            title: this.t(`${K}.picker.facing`),
            rows: this.rowsOf([...FACING_CHOICES, ...bodyChoices(pack).filter(id => id !== d.who)], id => this.facingWords(id)),
            current: d.to,
            search: null,
            music: false,
            choose: id => this.patchDirection({ to: id }),
        });
    }

    protected pickGlyph(d: Extract<Direction, { do: 'emote' }>): void {
        this.openPicker({
            field: 'glyph',
            title: this.t(`${K}.picker.glyph`),
            rows: this.rowsOf(GLYPH_CHOICES, id => id),
            current: d.glyph,
            search: null,
            music: false,
            choose: id => this.patchDirection({ glyph: id }),
        });
    }

    protected pickAnim(d: Extract<Direction, { do: 'anim' }>): void {
        this.openPicker({
            field: 'anim',
            title: this.t(`${K}.picker.anim`),
            rows: this.rowsOf(ANIM_CHOICES, id => id),
            current: d.name,
            search: 'filter',
            music: false,
            choose: id => this.patchDirection({ name: id }),
        });
    }

    protected pickSound(d: Extract<Direction, { do: 'sfx' }>): void {
        this.openPicker({
            field: 'sound',
            title: this.t(`${K}.picker.sound`),
            rows: this.rowsOf(SOUND_CHOICES, id => id),
            current: d.sound,
            search: 'filter',
            music: false,
            choose: id => this.patchDirection({ sound: id }),
        });
    }

    protected pickStage(row: OutlineRow): void {
        if (row.kind !== 'scene') return;
        const stage = this.sceneOf(row)?.stage;
        const blank = '\u0000blank';
        // The pack's own pictures (PS-11) come after the blank stage, by their words; ids no painting can take.
        const picture = (slot: string): string => `\u0000picture:${slot}`;
        const pictures = (this.pack()?.images ?? []).map(slot => ({ id: picture(slot.id), label: this.pictureWords(slot.id) }));
        const current = !stage || 'blank' in stage ? blank : 'backdrop' in stage ? stage.backdrop : 'image' in stage ? picture(stage.image) : null;
        this.openPicker({
            field: 'stage',
            title: this.t(`${K}.picker.stage`),
            rows: [{ id: blank, label: this.t(`${K}.stage.blank`) }, ...pictures, ...this.rowsOf(BACKDROP_CHOICES, id => id)],
            current,
            search: 'filter',
            music: false,
            choose: id => {
                const next = id === blank ? { blank: true as const } : id.startsWith(picture('')) ? { image: id.slice(picture('').length) } : { backdrop: id };
                this.session.seal();
                this.session.apply(pack => updateScene(pack, row.act, row.scene, { stage: next }));
            },
        });
    }

    protected pickSceneMusic(row: OutlineRow): void {
        if (row.kind !== 'scene') return;
        const music = this.sceneOf(row)?.music;
        this.openMusic('sceneMusic', music, track => {
            this.session.seal();
            this.session.apply(pack => updateScene(pack, row.act, row.scene, { music: track }));
        }, true);
    }

    protected pickDirectionMusic(d: Extract<Direction, { do: 'music' }>): void {
        this.openMusic('directionMusic', d.track, track => this.patchDirection({ track: track ?? null }), false);
    }

    /**
     * The music picker (doc 90 §4.3): the catalog by use, silence first, and
     * for a scene "leave it as it is" too. Nothing plays on focus: Preview
     * plays the row under the cursor through `MusicService` (the player's
     * music volume), and closing the picker puts back what was playing.
     */
    private openMusic(field: string, current: string | null | undefined, write: (track: string | null | undefined) => void, keep: boolean): void {
        const silence = '\u0000silence';
        const keepId = '\u0000keep';
        const rows: PickerRow[] = [
            ...(keep ? [{ id: keepId, label: this.t(`${K}.music.keep`) }] : []),
            { id: silence, label: this.t(`${K}.music.silence`) },
            ...trackChoices().map(track => ({ id: track.id, label: this.t(`${K}.music.row`, { track: trackName(track.id), use: this.t(`${K}.music.use.${track.use}`) }) })),
        ];
        this.openPicker({
            field,
            title: this.t(`${K}.picker.music`),
            rows,
            current: current === undefined ? (keep ? keepId : silence) : current === null ? silence : current,
            search: 'filter',
            music: true,
            choose: id => write(id === keepId ? undefined : id === silence ? null : id),
        });
    }

    protected previewTrack(): void {
        const id = this.pickerCursor();
        if (!id || id.startsWith('\u0000')) return;
        if (!this.musicBefore) this.musicBefore = { track: this.music.current() };
        void this.music.play(id).catch(this.crashReports.reportRejection('player-stories/music-preview'));
    }

    private restoreMusic(): void {
        const before = this.musicBefore;
        if (!before) return;
        this.musicBefore = null;
        const done = before.track ? this.music.play(before.track) : this.music.stop();
        void done.catch(this.crashReports.reportRejection('player-stories/music-restore'));
    }

    // ── cast ──────────────────────────────────────────────────────────────

    /** The Pokémon picker: a text list, searched; `id` null adds a new member. */
    protected pickSpecies(id: string | null): void {
        const pack = this.pack();
        if (!pack) return;
        const member = id === null ? null : pack.cast.find(m => m.id === id);
        const index = member ? pack.cast.indexOf(member) : -1;
        this.openPicker({
            field: member ? castSpeciesField(index) : 'castAdd',
            title: this.t(member ? `${K}.picker.species` : `${K}.cast.add`),
            rows: [],
            current: member?.species ?? null,
            search: 'species',
            music: false,
            choose: species => {
                this.session.seal();
                if (member) this.session.apply(p => updateCast(p, member.id, { species }));
                else if (!this.session.apply(p => addCast(p, species)?.pack ?? null)) this.message.set(this.t(`${K}.cast.full`));
            },
        });
    }

    protected dropCast(id: string): void {
        this.session.seal();
        this.session.apply(pack => removeCast(pack, id));
        this.message.set(this.t(`${K}.cast.removed`));
        this.focusField('castAdd');
    }

    /** A cast member's portrait and art status, once fetched. */
    protected artOf(member: ScenePackCastMember): SpeciesArt | undefined {
        return this.art()[portraitSubjectKey(portraitOf(member))];
    }

    /**
     * A cast member's portrait and art status (doc 90 §4.3): fetched only for
     * a Pokémon in the cast, never for a row of the picker passed over. The
     * face is that member's, coat included (a pack's cast may be shiny), so it
     * is `portraitOf`, never the species' plain face.
     */
    private loadArt(member: ScenePackCastMember): void {
        const subject = portraitOf(member);
        const key = portraitSubjectKey(subject);
        if (this.art()[key]) return;
        this.art.update(all => ({ ...all, [key]: { url: null, status: null } }));
        void loadSpeciesArt(this.portraits, subject)
            .then(art => this.art.update(all => ({ ...all, [key]: art })))
            .catch(() => undefined);
    }

    // ── check ─────────────────────────────────────────────────────────────

    protected findingText(finding: EditorFinding): string {
        return this.t(`${K}.check.finding`, { where: this.placeWords(finding.place), what: this.t(`${K}.check.code.${finding.code}`, { name: finding.subject }) });
    }

    private placeWords(place: FindingPlace): string {
        const pack = this.pack();
        if (!pack) return '';
        if (place.tab === 'cast') {
            const member = pack.cast[place.member];
            return this.t(`${K}.check.castPlace`, { who: member ? this.bodyWords(member.id) : String(place.member + 1) });
        }
        if (place.tab === 'pictures') return this.t(`${K}.check.picturePlace`, { n: String(place.slot + 1) });
        const row = outlineRows(pack, new Set()).find(r => r.id === place.rowId);
        return row ? rowLabel(pack, row, this.words) : this.t(`${K}.row.pack`, { title: this.textWords(pack.title) });
    }

    /** Take the player to where a finding is: its tab, its row opened, the cursor on it. */
    protected goTo(place: FindingPlace): void {
        if (place.tab === 'cast') {
            this.tab.set('cast');
            this.focusField(castSpeciesField(place.member));
            return;
        }
        if (place.tab === 'pictures') {
            this.tab.set('pictures');
            this.focusField('pictureAlt' + String(place.slot));
            return;
        }
        const open = rowsHolding(place);
        if (open.length) {
            const next = new Set(this.collapsed());
            for (const id of open) next.delete(id);
            this.collapsed.set(next);
        }
        this.tab.set('script');
        this.cursorId.set(place.rowId);
        if (this.sheet()) this.column.set('outline');
        this.focusOutline();
    }

    // ── preview and play ──────────────────────────────────────────────────

    protected playTarget(row: OutlineRow): { act: number; scene: number } | null {
        const pack = this.pack();
        if (!pack) return null;
        if (row.kind === 'pack') {
            const act = pack.acts.findIndex(a => a.id === pack.start.act);
            const scene = act >= 0 ? pack.acts[act]!.scenes.findIndex(s => s.id === pack.start.scene) : -1;
            return act >= 0 && scene >= 0 ? { act, scene } : null;
        }
        if (row.kind === 'act') return { act: row.act, scene: 0 };
        if (row.kind === 'scene') return { act: row.act, scene: row.scene };
        if (row.kind === 'block' || row.kind === 'add' || row.kind === 'arm') {
            const list = row.kind === 'block' ? row.ref.list : row.list;
            return { act: list.act, scene: list.scene };
        }
        return null;
    }

    /** The row in the story box, over the editor (doc 90 §4.1). */
    protected previewRow(): void {
        const pack = this.pack();
        const block = this.currentBlock();
        if (!pack || !block || this.busy()) return;
        this.busy.set(true);
        this.message.set('');
        void this.player
            .preview(pack, [block])
            .then(outcome => {
                if (outcome === 'noCast') this.message.set(this.t(`${K}.played.noCast`));
            })
            .catch(this.crashReports.reportRejection('player-stories/preview'))
            .finally(() => this.busy.set(false));
    }

    /**
     * Play the pack from a scene on the game's canvas (doc 90 §4.1). The
     * painted stage draws under every dialog, so the editor closes for it:
     * the draft is written if it can be, parked either way
     * (`SceneEditorDrafts`), and the editor opens again on it afterwards,
     * with the cursor where it was.
     */
    protected async playFrom(act: number, scene: number): Promise<void> {
        const pack = this.pack();
        if (!pack || this.busy() || this.findings().length > 0) return;
        this.busy.set(true);
        await this.session.saveNow().catch(this.crashReports.reportRejection('player-stories/save-before-play'));
        this.session.park(this.cursorId());
        this.leaving = true;
        this.dialogs.closeAll();
        const dialogs = this.dialogs;
        let played: SceneEditorDialogData['played'] = 'noScene';
        try {
            const outcome = await this.player.play(startingAt(pack, act, scene));
            played = outcome.ok ? 'played' : outcome.reason;
        } finally {
            dialogs.openDialog(SCENE_EDITOR_DIALOG, { data: { packId: pack.id, played } });
        }
    }

    // ── export ────────────────────────────────────────────────────────────

    /**
     * Write the draft as a story file (doc 90 §7, PS-10): `<title>.pmdstory.json`,
     * downloaded the way Settings downloads a save. It is the draft as shown,
     * saved or not, and only once Check is clear.
     */
    protected exportFile(): void {
        this.exportWith(async written => {
            downloadTextFile(this.document, written.text, written.name, BALANCE.saveFileUrlRevokeMs);
            return this.t(`${K}.export.done`, { name: written.name });
        }, 'player-stories/export-file');
    }

    /** The same file's text on the clipboard, for a message or a note; said when the browser refuses. */
    protected exportCopy(): void {
        this.exportWith(
            async written => this.t((await copyText(written.text, this.document)) ? `${K}.export.copied` : `${K}.export.copyRefused`),
            'player-stories/export-copy',
        );
    }

    private exportWith(use: (written: Extract<StoryFileWrite, { ok: true }>) => Promise<string>, where: string): void {
        const pack = this.pack();
        if (!pack || this.busy() || !this.exportable()) return;
        this.busy.set(true);
        void writeStoryFile(pack, this.textWords(pack.title), new Date())
            .then(async written => this.message.set(written.ok ? await use(written) : this.t(`${K}.export.refused`)))
            .catch(this.crashReports.reportRejection(where))
            .finally(() => this.busy.set(false));
    }

    // ── words ─────────────────────────────────────────────────────────────

    protected packTitle(): string {
        const pack = this.pack();
        return pack ? this.textWords(pack.title) : this.t(`${K}.title`);
    }

    private textWords(text: ScenePackText): string {
        return 'key' in text ? this.t(text.key) : text.text;
    }

    /** A picture slot's words, as a stage is named by them; "your picture" when the slot is gone or has none yet. */
    private pictureWords(slotId: string): string {
        const slot = this.pack()?.images.find(candidate => candidate.id === slotId);
        const words = slot ? this.textWords(slot.alt).trim() : '';
        return words ? this.t(`${K}.stage.imageWords`, { words }) : this.t(`${K}.stage.image`);
    }

    private speakerWords(who: ScenePackSpeaker): string {
        if (typeof who !== 'string') return this.textWords(who.voice);
        if (who === 'narrator' || who === 'hero' || who === 'partner') return this.t(`${K}.speaker.${who}`);
        return this.bodyWords(who.startsWith('cast:') ? who.slice('cast:'.length) : who);
    }

    private bodyWords(id: string): string {
        if (id === 'hero' || id === 'partner') return this.t(`${K}.speaker.${id}`);
        const member = this.pack()?.cast.find(m => m.id === id);
        if (!member) return id;
        return member.name ? this.textWords(member.name) : member.species;
    }

    private saveWords(state: SceneEditorSaveState): string {
        if (this.loadState() !== 'opened') return '';
        return this.t(`${K}.save.${state}`, { n: String(this.findings().length) });
    }

    /** Key → words; a missing key renders AS the key (authors see gaps). */
    protected t(key: string, params?: Record<string, string>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** A key's words, or null when the pack has none (an anchor we have no name for). */
    private optionalT(key: string): string | null {
        const value = this.t(key);
        return value === key ? null : value;
    }
}

function narrow<T extends ScenePackBlock>(block: ScenePackBlock | null, kind: T['kind']): T | null {
    return block?.kind === kind ? (block as T) : null;
}

/** A line with an optional `true` flag set or taken away (the contract has no `false`). */
function withFlag(block: LineBlock, flag: 'thought' | 'offstage', on: boolean): LineBlock {
    const { [flag]: _dropped, ...rest } = block;
    return on ? { ...rest, [flag]: true } : rest;
}

/** A line with an optional field set, or taken away when `value` is undefined. */
function withValue(block: LineBlock, field: 'emotion', value: string | undefined): LineBlock {
    const { [field]: _dropped, ...rest } = block;
    return value === undefined ? rest : { ...rest, [field]: value };
}

/** The `data-field` of a cast member's Change button, which a picker and a finding take focus back to. */
function castSpeciesField(index: number): string {
    return 'castSpecies' + String(index);
}
