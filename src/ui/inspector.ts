import { audio } from '../audio/audio';
import { BALANCE } from '../config/balance';
import type { Simulation } from '../game/sim';
import { extraCarCost, liftStats, liftUpgradeCost, type Room, type Shaft } from '../game/world';
import { complaintText, floorName, money, moodLabel, RENT_LEVELS, ROOM_NAMES, tenantName, WISH_NAMES } from './strings';

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function minutes(n: number | null): string {
  return n === null ? 'nog geen ritten' : `${n.toFixed(1).replace('.', ',')} min`;
}

/**
 * The panel for one room or lift. Numbers refresh all the time in one part; the buttons
 * sit in a second part that is only rebuilt when they change, so clicks never get lost.
 */
export class Inspector {
  private readonly sim: Simulation;
  private readonly describe: (floor: number, x: number) => string | undefined;
  private readonly toast: (text: string, kind?: 'info' | 'bad') => void;
  /** Id of the room or shaft shown, 0 when closed. */
  private id = 0;
  private live = '';
  private actions = '';

  constructor(sim: Simulation, describe: Inspector['describe'], toast: Inspector['toast']) {
    this.sim = sim;
    this.describe = describe;
    this.toast = toast;
    $('insp-close').addEventListener('click', () => this.close());
    $('insp-actions').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.act) this.act(b.dataset.act, Number(b.dataset.v));
    });
    $('insp-actions').addEventListener('change', (e) => {
      const el = e.target as HTMLSelectElement;
      const shaft = this.sim.world.shafts.get(this.id);
      if (shaft && el.id === 'insp-home') shaft.home = el.value === '' ? null : Number(el.value);
    });
  }

  get openId(): number {
    return this.id;
  }

  open(id: number): void {
    this.id = id;
    this.live = this.actions = '';
    $('inspector').hidden = false;
    document.body.classList.add('inspecting');
    audio.play('click');
    this.update();
  }

  close(): void {
    this.id = 0;
    $('inspector').hidden = true;
    document.body.classList.remove('inspecting');
  }

  update(): void {
    if (!this.id) return;
    const room = this.sim.world.rooms.get(this.id);
    const shaft = this.sim.world.shafts.get(this.id);
    if (room) this.showRoom(room);
    else if (shaft) this.showShaft(shaft);
    else this.close();
  }

  private render(title: string, live: string, actions: string): void {
    if ($('insp-title').textContent !== title) $('insp-title').textContent = title;
    if (live !== this.live) $('insp-live').innerHTML = this.live = live;
    if (actions !== this.actions) $('insp-actions').innerHTML = this.actions = actions;
  }

  private showRoom(room: Room): void {
    const sim = this.sim;
    const priced = room.kind === 'office' || room.kind === 'apartment' || room.kind === 'hotel';
    let title = `${ROOM_NAMES[room.kind]} · ${floorName(room.floor)}`;
    let live: string;
    if (room.kind === 'office' || room.kind === 'apartment') {
      if (room.tenant) {
        title = tenantName(room.kind, room.tenant.name);
        const gripe = sim.topGripe(room);
        live =
          `<p>${ROOM_NAMES[room.kind]} op ${floorName(room.floor)}, huurder sinds dag ${room.tenant.since}</p>` +
          `<div class="moodbar"><div class="${room.mood >= 60 ? 'ok' : room.mood >= 35 ? 'mid' : 'low'}" style="width:${Math.round(room.mood)}%"></div></div>` +
          `<p><b>${moodLabel(room.mood)}</b> (${Math.round(room.mood)} van 100)</p>` +
          (gripe && room.mood < 75 ? `<p class="quote">"${complaintText(gripe)}"</p>` : '') +
          `<h4>Wensen</h4>${room.tenant.wishes.map((w) => `<div>${sim.wishMet(room, w) ? '✅' : '❌'} ${WISH_NAMES[w]}</div>`).join('')}` +
          `<p>Wacht gemiddeld op de lift: ${minutes(room.tenant.wait)}<br />Huur: ${money(sim.rentOf(room))} per dag</p>`;
      } else {
        let why = 'Te huur. Er komt vanzelf een huurder.';
        if (room.unreachable) why = '⚠️ <b>Niemand kan hier komen.</b> Verbind deze verdieping met een lift of trap, en zorg dat de vloer doorloopt.';
        else if (sim.demandFor(room.kind) < 1) why = '⚠️ <b>Weinig vraag naar kantoren.</b> Bouw meer appartementen, zodat er genoeg personeel in de buurt woont.';
        live = `<p>${why}</p><p>Huur: ${money(sim.rentOf(room))} per dag</p>`;
      }
    } else {
      const text = this.describe(room.floor, room.x) ?? '';
      live = `<p>${text.split('\n').slice(1).join('<br />')}</p>`;
      if (room.unreachable) live += '<p>⚠️ <b>Niemand kan hier komen.</b> Verbind deze verdieping met een lift of trap.</p>';
    }
    const actions = priced
      ? `<h4>Prijs</h4><div class="seg">${RENT_LEVELS.map((n, i) => `<button data-act="rent" data-v="${i}" class="${room.rentLevel === i ? 'active' : ''}">${n}</button>`).join('')}</div>`
      : '';
    this.render(title, live, actions);
  }

  private showShaft(s: Shaft): void {
    const stats = liftStats(s);
    const riders = s.cars.reduce((n, c) => n + c.riders.length, 0);
    const live =
      `<p>${s.waiting.length} wachtend, ${riders} onderweg<br />Gemiddeld wachten: <b>${minutes(s.wait)}</b><br />` +
      `${s.cars.length} ${s.cars.length === 1 ? 'cabine' : 'cabines'} voor ${stats.capacity} mensen, niveau ${s.level + 1} van ${BALANCE.liftLevels.length}<br />Kosten: ${money(stats.upkeepPerDay)} per dag</p>`;
    const car = extraCarCost(s);
    const up = liftUpgradeCost(s);
    const floors: string[] = [];
    const homes: string[] = ['<option value="">Blijf staan</option>'];
    for (let f = s.top; f >= s.bottom; f--) {
      const on = !s.skip.includes(f);
      floors.push(`<button data-act="stop" data-v="${f}" class="${on ? 'active' : ''}" title="${floorName(f)}">${f < 0 ? `K${-f}` : f === 0 ? 'BG' : f}</button>`);
      if (on) homes.push(`<option value="${f}" ${s.home === f ? 'selected' : ''}>${floorName(f)}</option>`);
    }
    const actions =
      `<div class="col"><button data-act="car" ${car === null ? 'disabled' : ''}>${car === null ? 'Maximaal aantal cabines' : `➕ Extra cabine (${money(car)})`}</button>` +
      `<button data-act="up" ${up === null ? 'disabled' : ''}>${up === null ? 'Volledig opgewaardeerd' : `⬆️ Sneller en groter (${money(up)})`}</button></div>` +
      `<h4>Stopt op</h4><div class="seg presets"><button data-act="preset" data-v="0">Alles</button><button data-act="preset" data-v="1">Lage helft</button><button data-act="preset" data-v="2">Hoge helft</button></div>` +
      `<div class="stops">${floors.join('')}</div>` +
      `<h4>Lege cabines wachten op</h4><select id="insp-home">${homes.join('')}</select>`;
    this.render(`${s.kind === 'express' ? 'Expreslift' : 'Lift'} · ${floorName(s.bottom)} t/m ${floorName(s.top)}`, live, actions);
  }

  private act(action: string, value: number): void {
    const sim = this.sim;
    const room = sim.world.rooms.get(this.id);
    const shaft = sim.world.shafts.get(this.id);
    let sound: 'click' | 'build' | 'error' = 'click';
    if (action === 'rent' && room) sim.setRentLevel(room, value);
    if (action === 'stop' && shaft && !sim.world.toggleStop(shaft, value)) {
      this.toast('Een lift moet op minstens twee verdiepingen stoppen', 'bad');
      sound = 'error';
    }
    if (action === 'preset' && shaft) this.preset(shaft, value);
    if ((action === 'car' || action === 'up') && shaft) {
      const cost = action === 'car' ? sim.addCar(shaft) : sim.upgradeLift(shaft);
      if (cost === null) {
        this.toast('Niet genoeg geld', 'bad');
        sound = 'error';
      } else {
        this.toast(`${action === 'car' ? 'Extra cabine' : 'Lift verbeterd'} voor ${money(cost)}`);
        sound = 'build';
      }
    }
    audio.play(sound);
    this.update();
  }

  /** Quick choices: every floor, or the ground floor plus the lower or upper half. */
  private preset(s: Shaft, which: number): void {
    const w = this.sim.world;
    const mid = Math.ceil(s.top / 2);
    const wanted = (f: number) => which === 0 || f === 0 || (which === 1 ? f <= mid : f > mid);
    // First add stops, then remove, so the lift never drops below two stops on the way.
    for (let f = s.bottom; f <= s.top; f++) if (wanted(f) && s.skip.includes(f)) w.toggleStop(s, f);
    for (let f = s.bottom; f <= s.top; f++) if (!wanted(f) && !s.skip.includes(f)) w.toggleStop(s, f);
  }
}
