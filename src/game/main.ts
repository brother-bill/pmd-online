import { AUTO, Game, Scale } from 'phaser';

import { Boot } from './scenes/Boot';
import { Game as MainGame } from './scenes/Game';
import { GameOver } from './scenes/GameOver';
import { MainMenu } from './scenes/MainMenu';
import { Preloader } from './scenes/Preloader';

//  Find out more information about the Game Config at:
//  https://newdocs.phaser.io/docs/3.70.0/Phaser.Types.Core.GameConfig
const config: Phaser.Types.Core.GameConfig = {
    type: AUTO,
    scale: {
        width: 1920,
        height: 1080,
        mode: Phaser.Scale.FIT,
    },
    parent: 'game-container',
    backgroundColor: '#FFFFFF',
    scene: [Boot, Preloader, MainMenu, MainGame, GameOver],
    render: {
        pixelArt: true,
        // roundPixels: true,
    },
};

const StartGame = (parent: string) => {
    return new Game({ ...config, parent });
};

export default StartGame;
