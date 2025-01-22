import { InputService } from '../input/input-manager/input.service';
import { MenuInputService } from '../input/input-manager/menu-input.service';
import { Injectable } from '@angular/core';
import { UserService } from '../user/user.service';
import { DialogService } from '../dialog/dialog.service';
import { MainMenuScene } from '../../../feature/main-menu/main-menu-scene';
import { DungeonScene } from '../../../feature/dungeon/dungeon-scene';
import { PersonalityQuizScene } from '../../../feature/personality-quiz/personality-quiz-scene';
import { HubWorldScene } from '../../../feature/hub-world/hub-world-scene';

@Injectable({
    providedIn: 'root',
})
export class SceneFactoryService {
    constructor(
        private inputService: InputService,
        private menuInputService: MenuInputService,
        private userService: UserService,
        private dialogService: DialogService,
    ) {}

    createMainMenuScene(): MainMenuScene {
        return new MainMenuScene(
            this.inputService,
            this.menuInputService,
            this.userService,
        );
    }

    createDungeonScene(): DungeonScene {
        return new DungeonScene(
            this.inputService,
            this.menuInputService,
            this.dialogService,
        );
    }

    createPersonalityQuizScene(): PersonalityQuizScene {
        return new PersonalityQuizScene(
            this.inputService,
            this.menuInputService,
        );
    }

    createHubWorldScene(): HubWorldScene {
        return new HubWorldScene(this.inputService, this.menuInputService);
    }
}
