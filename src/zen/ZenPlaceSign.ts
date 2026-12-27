/**
 * The sign that names a place in Zen: it comes up over the empty ground under the car when the
 * player gets somewhere, says how many places they have found when it is a new one, and goes.
 */

import { ZEN_PLACES, ZEN_PLACE_SIGN, type ZenPlaceId } from '../utils/constants';
import { zenPlaces } from '../state/ZenPlacesStore';

export class ZenPlaceSign {
  private readonly root = document.createElement('div');
  private readonly name = document.createElement('p');
  private readonly note = document.createElement('p');
  private readonly store = zenPlaces;
  /** Seconds the sign still shows. */
  private left = 0;
  /** The world the player is in, as last named; and the one they may be entering, for how long. */
  private world: ZenPlaceId | null = null;
  private entering: ZenPlaceId | null = null;
  private enteringFor = 0;

  constructor(parent: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = `
      .zen-place {
        position: absolute; bottom: 19%; left: 50%; transform: translateX(-50%); padding: 18px 56px;
        text-align: center; white-space: nowrap; pointer-events: none;
        background: radial-gradient(closest-side, rgba(8, 0, 20, 0.85) 40%, transparent);
        opacity: 0; transition: opacity ${ZEN_PLACE_SIGN.fadeSeconds}s;
        text-shadow: 0 0 12px rgba(8, 0, 20, 0.9), 0 1px 3px rgba(0, 0, 0, 0.9);
      }
      .zen-place.on { opacity: 1; }
      .zen-place p { margin: 0; }
      .zen-place p:first-child { font-size: 22px; font-weight: 700; letter-spacing: 0.3em; text-indent: 0.3em; text-transform: uppercase; color: #f3ecff; }
      .zen-place p:last-child { margin-top: 6px; font-size: 14px; color: #c9a8ff; }`;
    this.root.className = 'zen-place';
    this.root.setAttribute('role', 'status');
    this.root.append(this.name, this.note);
    parent.append(style, this.root);
  }

  /** Once a frame, with the world the car is in. A world is named once the car has stayed a
   *  moment, so driving along a border does not keep changing the sign. */
  update(world: ZenPlaceId, dt: number): void {
    if (this.left > 0) {
      this.left -= dt;
      if (this.left <= 0) this.root.classList.remove('on');
    }
    if (world !== this.entering) {
      this.entering = world;
      this.enteringFor = 0;
    }
    this.enteringFor += dt;
    if (world !== this.world && this.enteringFor >= ZEN_PLACE_SIGN.settleSeconds && this.left <= 0) {
      this.world = world;
      this.show(world, true);
    }
  }

  /** The player reached a ring, an arch or a slide: named only the first time. */
  reach(id: ZenPlaceId): void {
    this.show(id, false);
  }

  /** Say something about a place. */
  tell(name: string, note: string): void {
    this.name.textContent = name;
    this.note.textContent = note;
    this.root.classList.add('on');
    this.left = ZEN_PLACE_SIGN.showSeconds;
  }

  private show(id: ZenPlaceId, always: boolean): void {
    const isNew = this.store.find(id);
    if (!isNew && !always) return;
    const total = Object.keys(ZEN_PLACES).length;
    this.tell(ZEN_PLACES[id], isNew ? `new place · ${this.store.count} of ${total} found` : '');
  }
}
