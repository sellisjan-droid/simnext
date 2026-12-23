import { BALANCE, GOALS } from '../config/balance';
import { audio } from '../audio/audio';
import type { GameMessage, Simulation } from '../game/sim';
import { liftStats } from '../game/world';
import { floorName, REQUEST_TEXTS, tenantName, EVENT_CHIPS, GOAL_TEXTS, STAR_NEEDS, STAR_TITLES, STAR_UNLOCKS, TOOL_HINTS, TOOL_ICONS, TOOL_NAMES, WEEKDAYS, clock, money } from './strings';

export type Tool = keyof typeof TOOL_NAMES;

/** Tool bar layout; null draws a separator. */
const LAYOUT: (Tool | null)[] = [
  'inspect',
  null,
  'lobby',
  'floor',
  'stairs',
  'elevator',
  'express',
  null,
  'office',
  'apartment',
  'shop',
  'restaurant',
  'hotel',
  'security',
  'housekeeping',
  'parking',
  'metro',
  null,
  'demolish',
];

export const TOOL_KEYS: Partial<Record<string, Tool>> = {
  '1': 'inspect',
  '2': 'lobby',
  '3': 'floor',
  '4': 'stairs',
  '5': 'elevator',
  '6': 'office',
  '7': 'apartment',
  '8': 'shop',
  '9': 'restaurant',
  '0': 'hotel',
  e: 'express',
  m: 'metro',
  b: 'security',
  c: 'housekeeping',
  p: 'parking',
  x: 'demolish',
  Delete: 'demolish',
};

/** Stars needed before a tool can be used. */
export function toolStars(tool: Tool): number {
  if (tool in BALANCE.rooms) return BALANCE.rooms[tool as keyof typeof BALANCE.rooms].stars;
  if (tool in BALANCE.transport) return BALANCE.transport[tool as keyof typeof BALANCE.transport].stars;
  return 1;
}

const textCache = new Map<string, string>();

/** Set text only when it changed, to keep per-frame DOM work low. */
function setText(id: string, text: string, html = false): void {
  if (textCache.get(id) === text) return;
  textCache.set(id, text);
  const el = $(id);
  if (html) el.innerHTML = text;
  else el.textContent = text;
}

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}

function toolCost(tool: Tool): string {
  const t = BALANCE.transport;
  switch (tool) {
    case 'lobby':
      return `${money(BALANCE.lobbyCostPerCell)}/vak`;
    case 'floor':
      return `${money(BALANCE.floorCostPerCell)}/vak`;
    case 'stairs':
      return money(t.stairs.cost);
    case 'elevator':
    case 'express':
      return `${money(t[tool].baseCost)}+`;
    case 'office':
    case 'apartment':
    case 'shop':
    case 'restaurant':
    case 'hotel':
    case 'security':
    case 'housekeeping':
    case 'parking':
    case 'metro':
      return money(BALANCE.rooms[tool].cost);
    default:
      return '';
  }
}

function keyFor(tool: Tool): string {
  const k = Object.entries(TOOL_KEYS).find(([, t]) => t === tool)?.[0];
  return k === 'Delete' ? 'X' : (k ?? '').toUpperCase();
}

/** The HTML overlay: top bar, tool buttons, messages, tooltip, banners and dialogs. */
export class Hud {
  private readonly sim: Simulation;
  private readonly toolButtons = new Map<Tool, HTMLButtonElement>();
  private readonly speedButtons: { speed: number; el: HTMLButtonElement }[] = [];
  private readonly tooltip = $('tooltip');
  private shownMessages: number;
  private shownStars: number;
  private lastSpeed = 1;
  private bannerTimer = 0;
  private lastMoney: number;
  onToolChange: (tool: Tool) => void = () => {};
  onSave: () => void = () => {};
  onNewGame: () => void = () => {};

  constructor(sim: Simulation) {
    this.sim = sim;
    this.shownMessages = sim.messageCount;
    this.shownStars = sim.stars;
    this.lastMoney = sim.world.money;

    const tools = $('tools');
    for (const tool of LAYOUT) {
      if (!tool) {
        const sep = document.createElement('div');
        sep.className = 'sep';
        tools.appendChild(sep);
        continue;
      }
      const b = document.createElement('button');
      b.innerHTML = `<span class="key">${keyFor(tool)}</span><span class="icon">${TOOL_ICONS[tool]}</span><span class="name">${TOOL_NAMES[tool]}</span><span class="cost">${toolCost(tool)}</span>`;
      b.addEventListener('click', () => this.onToolChange(tool));
      tools.appendChild(b);
      this.toolButtons.set(tool, b);
    }

    const speed = $('speed');
    for (const s of [0, ...BALANCE.time.speeds]) {
      const b = document.createElement('button');
      b.textContent = s === 0 ? '❚❚' : `${'▶'.repeat(BALANCE.time.speeds.indexOf(s as never) + 1)}`;
      b.title = s === 0 ? 'Pauze (spatiebalk)' : `Snelheid ${s}×`;
      b.addEventListener('click', () => this.setSpeed(s));
      speed.appendChild(b);
      this.speedButtons.push({ speed: s, el: b });
    }

    // Menu.
    const menu = $('menu');
    $('menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    });
    window.addEventListener('click', () => (menu.hidden = true));
    menu.addEventListener('click', (e) => {
      const action = (e.target as HTMLElement).closest('button')?.dataset.action;
      if (action === 'help') this.openHelp();
      if (action === 'finance') this.openFinance();
      if (action === 'save') this.onSave();
      if (action === 'music') {
        e.stopPropagation();
        audio.setMusic(!audio.musicOn);
        this.refreshAudioButtons();
      }
      if (action === 'sound') {
        e.stopPropagation();
        audio.setSound(!audio.soundOn);
        this.refreshAudioButtons();
      }
      if (action === 'new') this.openDialog($('confirm'));
    });
    $('confirm-no').addEventListener('click', () => this.closeDialog($('confirm')));
    $('confirm-yes').addEventListener('click', () => this.onNewGame());

    // Bank buttons live inside the money overview.
    $('finance-body').addEventListener('click', (e) => {
      const action = (e.target as HTMLElement).closest('button')?.dataset.bank;
      if (!action) return;
      const ok = action === 'borrow' ? sim.borrow() : sim.repay();
      audio.play(ok ? 'click' : 'error');
      this.renderFinance();
    });

    // Questions from tenants.
    $('request').addEventListener('click', (e) => {
      const answer = (e.target as HTMLElement).closest('button')?.dataset.answer;
      if (!answer) return;
      if (sim.answerRequest(answer === 'yes')) audio.play('click');
      else {
        this.toast('Niet genoeg geld', 'bad');
        audio.play('error');
      }
    });

    // The end: broke or won.
    $('over-new').addEventListener('click', () => this.onNewGame());
    $('over-rescue').addEventListener('click', () => {
      if (sim.rescue()) this.closeDialog($('gameover'));
    });
    $('won-new').addEventListener('click', () => this.onNewGame());
    $('won-on').addEventListener('click', () => this.closeDialog($('won')));
    this.wonShown = sim.wonOnDay > 0;

    // On a phone the goals are folded up until you tap them.
    $('goals').addEventListener('click', () => $('goals').classList.toggle('open'));

    // Money overview, also opened by clicking the money in the top bar.
    $('money-stat').addEventListener('click', () => this.openFinance());
    $('finance-close').addEventListener('click', () => this.closeDialog($('finance')));

    // Help screen; shown the first time.
    $('help-close').addEventListener('click', () => this.closeDialog($('help')));
    let seen = false;
    try {
      seen = !!localStorage.getItem('simnext.helpSeen');
      localStorage.setItem('simnext.helpSeen', '1');
    } catch {
      // Storage can be blocked; just show the help.
    }
    if (!seen) this.openHelp();
    this.refreshLocks();
    this.refreshAudioButtons();
  }

  private refreshAudioButtons(): void {
    $('music-btn').textContent = `🎵 Muziek: ${audio.musicOn ? 'aan' : 'uit'}`;
    $('sound-btn').textContent = `${audio.soundOn ? '🔊' : '🔇'} Geluid: ${audio.soundOn ? 'aan' : 'uit'}`;
  }

  private speedBeforeDialog = 1;
  private dialogsOpen = 0;

  /** Open an overlay and pause the game while it's open. */
  private openDialog(el: HTMLElement): void {
    if (!el.hidden) return;
    if (this.dialogsOpen++ === 0) {
      this.speedBeforeDialog = this.sim.speed;
      this.sim.speed = 0;
    }
    el.hidden = false;
  }

  private closeDialog(el: HTMLElement): void {
    if (el.hidden) return;
    el.hidden = true;
    if (--this.dialogsOpen === 0) this.setSpeed(this.speedBeforeDialog);
  }

  /** The goals panel on the left: what to do next, with progress and reward. */
  private updateGoals(): void {
    const sim = this.sim;
    const first = this.firstStep();
    for (const [t, b] of this.toolButtons) b.classList.toggle('guide', first?.tool === t);
    if (first) {
      setText('goal-list', `<div class="goal first">👉 ${first.text}</div>`, true);
      setText('goal-count', 'Eerste stap');
      return;
    }
    if (sim.stars === 5 && !sim.wonOnDay) {
      const c = sim.finaleChecks;
      const line = (ok: boolean, text: string) => `<div class="goal">${ok ? '✅' : '❌'} ${text}</div>`;
      const f = BALANCE.finale;
      setText(
        'goal-list',
        `<div class="goal first">🏆 Laatste proef: ${sim.finaleDays} van ${f.days} goede dagen</div>` +
          line(c.mood, `Tevredenheid minstens ${f.mood} (nu ${Math.round(sim.averageMood ?? 0)})`) +
          line(c.wait, `Gemiddeld wachten hoogstens ${f.waitMinutes} min (nu ${sim.averageWait.toFixed(1).replace('.', ',')})`) +
          line(c.debt, 'Geen schuld en niet rood'),
        true,
      );
      setText('goal-count', '');
      return;
    }
    const goals = sim.activeGoals;
    const html = goals.length
      ? goals
          .map((g) => {
            const [now, target] = sim.goalProgress(g);
            const pct = Math.round((now / target) * 100);
            const count = target > 1 && g.type !== 'dailyNet' ? ` <span class="count">${now.toLocaleString('nl-NL')} / ${target.toLocaleString('nl-NL')}</span>` : '';
            return `<div class="goal"><div class="goal-text">${GOAL_TEXTS[g.id] ?? g.id}${count}</div><div class="goal-reward">${money(g.reward)}</div><div class="bar"><div style="width:${pct}%"></div></div></div>`;
          })
          .join('')
      : '<div class="goal">🏆 Alle doelen gehaald!</div>';
    setText('goal-list', html, true);
    setText('goal-count', `${sim.goalsDone.size} / ${GOALS.length}`);
  }

  private wonShown = false;

  /** Show the end screens when the game is lost or won. */
  private updateEnd(): void {
    const sim = this.sim;
    if (sim.bankrupt && $('gameover').hidden) {
      $('over-rescue').hidden = sim.rescued;
      $('over-text').textContent = sim.rescued
        ? 'Je stond weer drie nachten rood. Deze keer is het echt voorbij.'
        : `Je stond drie nachten rood. De bank wil je één keer helpen: je schuld is weg en je krijgt ${money(BALANCE.bank.rescueMoney)}.`;
      this.openDialog($('gameover'));
    }
    if (sim.wonOnDay && !this.wonShown) {
      this.wonShown = true;
      $('won-stats').innerHTML = [
        ['Gewonnen op', `dag ${sim.wonOnDay}`],
        ['Mensen in de toren', sim.population.toLocaleString('nl-NL')],
        ['Hoogte', `${sim.world.topFloor()} verdiepingen`],
        ['Tevredenheid', `${Math.round(sim.averageMood ?? 0)} van 100`],
        ['Liftritten', sim.served.toLocaleString('nl-NL')],
        ['Geld', money(sim.world.money)],
        ['Doelen', `${sim.goalsDone.size} van ${GOALS.length}`],
      ]
        .map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`)
        .join('');
      this.openDialog($('won'));
    }
  }

  private updateRequest(): void {
    const q = this.sim.request;
    const room = q ? this.sim.world.rooms.get(q.roomId) : undefined;
    $('request').hidden = !q || !room;
    if (!q || !room) return;
    const t = REQUEST_TEXTS[q.kind];
    setText(
      'request-body',
      `<div class="who">💬 ${tenantName(room.kind, room.tenant?.name ?? 0)} <span>${floorName(room.floor)}</span></div><p>${t.ask}</p><div class="row"><button data-answer="no">${t.no}</button><button data-answer="yes" class="primary">${t.yes}</button></div>`,
      true,
    );
  }

  /** The very first steps, worked out from what is still missing. */
  private firstStep(): { text: string; tool: Tool } | null {
    const w = this.sim.world;
    if (!w.cells[0].some((c) => c.base === 'lobby')) return { text: 'Kies 🚪 Lobby en sleep over de begane grond.', tool: 'lobby' };
    if (!w.shafts.size && !w.stairs.size) return { text: 'Kies 🛗 Lift en sleep vanaf de lobby omhoog.', tool: 'elevator' };
    if (![...w.rooms.values()].some((r) => r.kind === 'office' || r.kind === 'apartment')) return { text: 'Zet een 💼 Kantoor naast de lift, op verdieping 1.', tool: 'office' };
    return null;
  }

  /** Ask before doing something that can't be undone. */
  ask(title: string, text: string, onYes: () => void): void {
    $('ask-title').textContent = title;
    $('ask-text').textContent = text;
    $('ask-yes').onclick = () => {
      this.closeDialog($('ask'));
      onYes();
    };
    $('ask-no').onclick = () => this.closeDialog($('ask'));
    this.openDialog($('ask'));
  }

  openFinance(): void {
    this.renderFinance();
    this.openDialog($('finance'));
  }

  private renderFinance(): void {
    const sim = this.sim;
    const days = sim.history.slice(-7).reverse();
    const row = (cells: string[], cls = '') => `<tr class="${cls}">${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    const signed = (n: number) => `<span class="${n < 0 ? 'neg' : 'pos'}">${n > 0 ? '+' : ''}${money(n)}</span>`;
    const rows = days.map((d) => row([`Dag ${d.day}`, money(d.rent), money(d.sales), money(-d.upkeep), signed(d.rent + d.sales - d.upkeep)]));
    // What each kind of room brings in per day right now.
    const byKind = new Map<string, { n: number; rent: number; upkeep: number }>();
    for (const room of sim.world.rooms.values()) {
      const spec = BALANCE.rooms[room.kind];
      const e = byKind.get(room.kind) ?? { n: 0, rent: 0, upkeep: 0 };
      e.n++;
      if (room.rented && room.kind !== 'hotel') e.rent += sim.rentOf(room);
      if ('upkeepPerDay' in spec) e.upkeep += spec.upkeepPerDay;
      byKind.set(room.kind, e);
    }
    let lifts = 0;
    for (const s of sim.world.shafts.values()) lifts += liftStats(s).upkeepPerDay;
    const kinds = [...byKind.entries()].map(([k, e]) =>
      row([`${TOOL_ICONS[k as Tool]} ${TOOL_NAMES[k as Tool]} (${e.n})`, e.rent ? money(e.rent) : '', e.upkeep ? money(-e.upkeep) : '']),
    );
    if (lifts) kinds.push(row(['🛗 Liften', '', money(-lifts)]));
    const park = sim.parking;
    if (park.have || park.want) kinds.push(row([`🅿️ Parkeerplekken (${park.used} van ${park.have}, gewenst ${park.want})`, park.used ? money(park.used * BALANCE.rooms.parking.feePerSpace) : '', '']));
    const taxPercent = Math.round(sim.taxRate * 100);
    let homeRent = 0;
    for (const e of byKind.values()) homeRent += e.rent;
    if (taxPercent) kinds.push(row([`🏛️ Stadsbelasting over huur (${taxPercent}%, ook over verkoop)`, '', money(-homeRent * sim.taxRate)]));
    if (sim.loan) kinds.push(row(['🏦 Rente', '', money(-sim.interest)]));
    let deposits = 0;
    for (const r of sim.world.rooms.values()) deposits += r.tenant?.deposit ?? 0;
    const step = BALANCE.bank.step;
    const canBorrow = sim.loan + step <= sim.loanLimit;
    const canRepay = sim.loan > 0 && sim.world.money >= Math.min(step, sim.loan);
    $('finance-body').innerHTML =
      `<h3>🏦 Bank</h3><p>Schuld ${money(sim.loan)} van maximaal ${money(sim.loanLimit)}. Rente: ${BALANCE.bank.interestPerDay * 100}% per dag. Sta je ${BALANCE.bank.redNights} nachten rood, dan neemt de bank je toren over.</p>` +
      `<div class="row left"><button data-bank="borrow" ${canBorrow ? '' : 'disabled'}>Leen ${money(step)}</button><button data-bank="repay" ${canRepay ? '' : 'disabled'}>Los ${money(Math.min(step, sim.loan || step))} af</button></div>` +
      `<p class="keys">Borg van huurders: ${money(deposits)}. Die gaat terug als ze vertrekken.</p>` +
      `<p>Vannacht verwacht: ${signed(sim.dailyBalance)} (huur min kosten, zonder verkoop).</p>` +
      `<h3>Laatste dagen</h3>` +
      (rows.length
        ? `<table><tr><th></th><th>Huur</th><th>Verkoop</th><th>Kosten</th><th>Netto</th></tr>${rows.join('')}</table>`
        : '<p class="keys">Na de eerste nacht zie je hier je inkomsten per dag.</p>') +
      `<h3>Per soort, per dag</h3><table><tr><th></th><th>Huur</th><th>Kosten</th></tr>${kinds.join('')}</table>`;
  }

  openHelp(): void {
    this.openDialog($('help'));
  }

  get dialogOpen(): boolean {
    return this.dialogsOpen > 0;
  }

  setSpeed(s: number): void {
    if (s > 0) this.lastSpeed = s;
    this.sim.speed = s;
  }

  togglePause(): void {
    this.setSpeed(this.sim.speed === 0 ? this.lastSpeed : 0);
  }

  setTool(tool: Tool): void {
    for (const [t, b] of this.toolButtons) b.classList.toggle('active', t === tool);
    $('hint').textContent = TOOL_HINTS[tool];
  }

  isLocked(tool: Tool): boolean {
    return !this.sim.isUnlocked(toolStars(tool));
  }

  private refreshLocks(): void {
    for (const [tool, b] of this.toolButtons) {
      const need = toolStars(tool);
      const locked = !this.sim.isUnlocked(need);
      b.classList.toggle('locked', locked);
      b.title = locked ? `Vrij bij ${'★'.repeat(need)}` : TOOL_HINTS[tool];
      const cost = b.querySelector('.cost')!;
      cost.textContent = locked ? `🔒 ${'★'.repeat(need)}` : toolCost(tool);
    }
  }

  showTooltip(text: string | null, x = 0, y = 0, bad = false): void {
    if (!text) {
      this.tooltip.hidden = true;
      return;
    }
    this.tooltip.hidden = false;
    this.tooltip.textContent = text;
    this.tooltip.classList.toggle('bad', bad);
    const pad = 16;
    const w = this.tooltip.offsetWidth;
    const h = this.tooltip.offsetHeight;
    const left = x + pad + w > window.innerWidth ? x - pad - w : x + pad;
    const top = y + pad + h > window.innerHeight - 110 ? y - pad - h : y + pad;
    this.tooltip.style.left = `${Math.max(4, left)}px`;
    this.tooltip.style.top = `${Math.max(4, top)}px`;
  }

  /** Show a short message in the message column. */
  toast(text: string, kind: GameMessage['kind'] = 'info'): void {
    const box = $('messages');
    const el = document.createElement('div');
    el.className = `msg ${kind}`;
    el.textContent = text;
    box.prepend(el);
    while (box.children.length > 5) box.lastElementChild?.remove();
    setTimeout(() => (el.style.opacity = '0'), 6000);
    setTimeout(() => el.remove(), 6700);
  }

  flashSaved(): void {
    const el = $('saved');
    el.hidden = false;
    el.style.opacity = '1';
    setTimeout(() => (el.style.opacity = '0'), 1200);
    setTimeout(() => (el.hidden = true), 1800);
  }

  private showStarBanner(stars: number): void {
    $('banner-stars').textContent = '★'.repeat(stars);
    $('banner-title').textContent = STAR_TITLES[stars];
    $('banner-text').textContent = STAR_UNLOCKS[stars] ?? '';
    const banner = $('banner');
    banner.hidden = true;
    void banner.offsetWidth; // restart the animation
    banner.hidden = false;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => (banner.hidden = true), 5000);
    for (const [tool, b] of this.toolButtons) {
      if (toolStars(tool) === stars) b.classList.add('new-unlock');
    }
  }

  update(): void {
    const sim = this.sim;
    const m = $('money');
    setText('money', money(sim.world.money));
    m.classList.toggle('negative', sim.world.money < 0);
    m.classList.toggle('flash-up', sim.world.money > this.lastMoney && sim.world.money >= 0);
    this.lastMoney = sim.world.money;
    const daily = sim.dailyBalance;
    setText('daily', `${daily >= 0 ? '+' : ''}${money(daily)}/dag`);
    $('daily').classList.toggle('negative', daily < 0);

    setText('date', `Dag ${sim.day}, ${WEEKDAYS[(sim.day - 1) % 7]}`);
    const h = sim.hourOfDay;
    setText('clock', `${h >= 6.5 && h < 20 ? '☀️' : '🌙'} ${clock(h)}`);
    const pop = sim.population;
    setText('population', pop.toLocaleString('nl-NL'));

    const mood = sim.averageMood;
    setText('mood', mood === null ? '–' : `${mood >= 65 ? '😊' : mood >= 45 ? '😐' : '😠'} ${Math.round(mood)}`);
    this.updateRequest();
    this.updateEnd();

    // Star rating and progress to the next star.
    setText('stars', [1, 2, 3, 4, 5].map((i) => (i <= sim.stars ? '★' : '<span class="off">★</span>')).join(''), true);
    setText('star-title', STAR_TITLES[sim.stars]);
    const next = sim.nextStarAt;
    const prev = BALANCE.stars.find((s) => s.stars === sim.stars)?.population ?? 0;
    this.updateGoals();
    const need = next && pop >= next ? sim.missingForNextStar : null;
    setText(
      'star-next',
      need ? `Nog nodig: ${STAR_NEEDS[need]}` : next ? `${pop} / ${next} mensen voor ${'★'.repeat(sim.stars + 1)}` : 'Hoogste waardering!',
    );
    ($('star-bar') as HTMLElement).style.width = next ? `${Math.max(0, Math.min(100, ((pop - prev) / (next - prev)) * 100))}%` : '100%';
    if (sim.stars !== this.shownStars) {
      if (sim.stars > this.shownStars) this.showStarBanner(sim.stars);
      this.shownStars = sim.stars;
      this.refreshLocks();
    }

    for (const { speed, el } of this.speedButtons) el.classList.toggle('active', speed === sim.speed);

    // Running events as little chips in the top bar.
    const chips = sim.activeEvents
      .map((e) => {
        const until = e.until && e.kind !== 'vip' ? ` tot ${clock((e.until % 1440) / 60)}` : e.kind === 'vip' && e.until ? ` om ${clock((e.until % 1440) / 60)}` : '';
        return `<span class="chip ${e.kind}">${EVENT_CHIPS[e.kind]}${until}</span>`;
      })
      .join('');
    setText('events', chips, true);

    // New simulation messages become toasts.
    const fresh = Math.min(sim.messageCount - this.shownMessages, sim.messages.length);
    for (const msg of sim.messages.slice(sim.messages.length - fresh)) this.toast(msg.text, msg.kind);
    this.shownMessages = sim.messageCount;
  }
}
