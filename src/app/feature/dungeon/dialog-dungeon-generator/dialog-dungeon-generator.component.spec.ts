import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DialogDungeonGeneratorComponent } from './dialog-dungeon-generator.component';

describe('DialogDungeonGeneratorComponent', () => {
    let component: DialogDungeonGeneratorComponent;
    let fixture: ComponentFixture<DialogDungeonGeneratorComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DialogDungeonGeneratorComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(DialogDungeonGeneratorComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
});
