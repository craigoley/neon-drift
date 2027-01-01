import { type GameState, Phase } from '../game/GameState';
import { roadCenterAt } from '../game/Road';
import type { DrawnGame } from './DrawnGame';

export class MenuDrive {
  private distance = 0;

  apply(drawn: DrawnGame, game: GameState, dt: number, lessMotion: boolean): void {
    if (game.phase !== Phase.Menu || lessMotion) {
      this.distance = 0;
      return;
    }

    this.distance += game.vehicle.speed * dt;
    drawn.distance = this.distance;
    drawn.vehicle.lateral = roadCenterAt(game.seed, this.distance);
  }
}
