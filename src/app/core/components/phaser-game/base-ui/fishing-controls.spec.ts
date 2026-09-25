import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Scenes } from '../../../../shared/enums/scenes';
import { SceneService } from '../../../services/scene/scene.service';
import { BaseUiOverlayComponent } from './base-ui-overlay.component';

describe('base scene overlay fishing entry point', () => {
    beforeEach(async () => {
        vi.stubGlobal('ResizeObserver', class {
            observe() {}
            disconnect() {}
        });
        TestBed.configureTestingModule({
            providers: [
                { provide: SceneService, useValue: { getSceneChanges: () => new BehaviorSubject({ scene: { key: Scenes.DistrictSouth } }) } },
            ],
        });
        TestBed.overrideComponent(BaseUiOverlayComponent, {
            set: { imports: [CommonModule], schemas: [NO_ERRORS_SCHEMA] },
        });
        await TestBed.compileComponents();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
    });

    it('does not mount the retired 2D fishing overlay in town scenes', () => {
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('app-fishing-overlay')).toBeNull();
        expect(fixture.nativeElement.querySelector('.pond-stage')).toBeNull();
        fixture.destroy();
    });
});
