import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { LibGameButtonDirective, LibRovingToolbarItemDirective, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { HudIconComponent, type HudIconName } from '../../../../../shared/components/hud-icon/hud-icon.component';

type ViewAct = 'turnLeft' | 'turnRight' | 'zoomIn' | 'zoomOut' | 'reset';

const BUTTONS: readonly { readonly act: ViewAct; readonly label: string; readonly icon: HudIconName; readonly test: string }[] = [
    { act: 'turnLeft', label: 'devTools.modelViewer.turnLeft', icon: 'camera-left', test: 'turn-left' },
    { act: 'turnRight', label: 'devTools.modelViewer.turnRight', icon: 'camera-right', test: 'turn-right' },
    { act: 'zoomIn', label: 'devTools.modelViewer.zoomIn', icon: 'zoom-in', test: 'zoom-in' },
    { act: 'zoomOut', label: 'devTools.modelViewer.zoomOut', icon: 'zoom-out', test: 'zoom-out' },
    { act: 'reset', label: 'devTools.modelViewer.reset', icon: 'whole', test: 'reset' },
];

/** Turn, zoom and reset for a 3D preview, as icons for the row of buttons they stand in (`libRovingToolbar`). */
@Component({
    selector: 'app-view-buttons',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, LibRovingToolbarItemDirective, LibToolTipDirective],
    template: `
        @for (button of buttons; track button.act) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                libRovingToolbarItem
                [attr.data-testid]="prefix() + '-' + button.test"
                [attr.aria-label]="t(button.label)"
                [libTooltip]="t(button.label)"
                libTooltipPosition="above"
                (click)="press(button.act)">
                <app-hud-icon [name]="button.icon" />
            </button>
        }
    `,
    styles: [':host { display: contents; } button { align-self: stretch; }'],
})
export class ViewButtonsComponent {
    /** Begins each button's test id. */
    readonly prefix = input.required<string>();
    readonly turned = output<-1 | 1>();
    readonly zoomed = output<-1 | 1>();
    readonly wasReset = output<void>();

    protected readonly buttons = BUTTONS;
    private readonly translations = inject(TranslationService);

    protected t(key: string): string {
        return this.translations.instant(key) as string;
    }

    protected press(act: ViewAct): void {
        switch (act) {
            case 'turnLeft': return this.turned.emit(-1);
            case 'turnRight': return this.turned.emit(1);
            case 'zoomIn': return this.zoomed.emit(-1);
            case 'zoomOut': return this.zoomed.emit(1);
            case 'reset': return this.wasReset.emit();
        }
    }
}
