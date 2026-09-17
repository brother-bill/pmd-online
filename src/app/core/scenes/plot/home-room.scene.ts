import { PlotScene } from './plot.scene';

/** Dedicated room scene; home verbs and district movement stay shared. */
export class HomeRoomScene extends PlotScene {
    constructor() {
        super(true);
    }
}
