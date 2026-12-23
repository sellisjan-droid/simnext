import { ACTIVE_GOALS, BALANCE, EVENTS, GOALS, REQUESTS, WISHES, WISH_KINDS, type RequestKind, type RoomKind, type Wish } from '../config/balance';
import { Router, type Leg, type Spot } from './routing';
import type { Car, Gripe, Room, Shaft, Stairs, Tenant } from './world';
import { World, extraCarCost, liftStats, liftUpgradeCost, newCar } from './world';

const DAY = 24 * 60;

/** Floors with people waiting to go up and down. */
interface Calls {
  up: Set<number>;
  down: Set<number>;
}

export type PersonKind = 'worker' | 'resident' | 'guest' | 'visitor' | 'vip';
export type PersonState = 'away' | 'walking' | 'waiting' | 'riding' | 'climbing' | 'inside';
export type Errand = 'home' | 'out' | 'eat' | 'shop';

export interface Look {
  skin: number;
  hair: number;
  top: number;
  bottom: number;
  /** 0 none, 1 briefcase, 2 suitcase, 3 shopping bag. */
  carry: number;
  /** Children are smaller. */
  small: boolean;
}

export interface Person {
  id: number;
  kind: PersonKind;
  /** Office, apartment or hotel room this person belongs to, 0 for visitors. */
  homeId: number;
  state: PersonState;
  floor: number;
  /** Horizontal position in cells. */
  x: number;
  /** Direction faced: -1 left, 1 right. */
  facing: -1 | 1;
  legs: Leg[];
  /** Room the person is in right now, 0 when not in a room. */
  atRoom: number;
  /** Where the current trip goes: a room id, or 0 for the street. */
  tripTo: number;
  /** Room whose mood this trip affects. */
  moodRoom: number;
  /** Where to go after a visit to a shop or restaurant. */
  returnTo: 'home' | 'out';
  /** When a visit ends (absolute minutes), 0 when not visiting. */
  stayUntil: number;
  waitStart: number;
  /** Progress while on the stairs, 0..1. */
  climb: number;
  climbFrom: number;
  /** Small random offset so people don't stand exactly on top of each other. */
  jitter: number;
  /** Planned errands, sorted by time. */
  todo: { at: number; go: Errand }[];
  /** Visitors and hotel guests disappear once they leave. */
  transient: boolean;
  /** Where someone coming from outside enters (e.g. a metro platform); any entrance when unset. */
  startAt?: Spot;
  /** When the current trip started, for the VIP's verdict. */
  tripStart?: number;
  look: Look;
}

export interface GameMessage {
  text: string;
  time: number;
  kind: 'info' | 'good' | 'bad' | 'star';
}

/** What the next star needs besides people: a security post, a happy VIP, or a metro station. */
export type StarNeed = 'security' | 'vip' | 'metro';

export interface DayReport {
  day: number;
  rent: number;
  upkeep: number;
  sales: number;
  /** Average wait for a lift that day, in minutes. */
  wait?: number;
}

/** A tenant asking the player something. */
export interface TenantRequest {
  kind: RequestKind;
  roomId: number;
  /** Absolute minutes when the tenant gives up waiting for an answer. */
  until: number;
}

/** Text callbacks so the simulation stays independent of the UI language. */
export interface SimTexts {
  movedIn(kind: RoomKind, floor: number, name: number): string;
  movedOut(kind: RoomKind, floor: number, name: number, reason: Gripe | null): string;
  dayReport(r: DayReport): string;
  newStar(stars: number): string;
  event(m: EventMessage): string;
}

/** Things that happen in the tower that the player should hear about. */
export type EventMessage =
  | { type: 'vipComing'; hour: number }
  | { type: 'vipHappy'; reward: number }
  | { type: 'vipUnhappy'; minutes: number }
  | { type: 'fireStart'; kind: RoomKind; floor: number }
  | { type: 'fireOut'; kind: RoomKind; floor: number; cost: number }
  | { type: 'fireLost'; kind: RoomKind; floor: number }
  | { type: 'conventionStart' }
  | { type: 'conventionEnd' }
  | { type: 'blackoutStart' }
  | { type: 'blackoutEnd' }
  | { type: 'broke'; nightsLeft: number }
  | { type: 'bankrupt' }
  | { type: 'complaint'; kind: RoomKind; name: number; floor: number; about: Gripe }
  | { type: 'finaleStart' }
  | { type: 'finaleDay'; done: number; total: number }
  | { type: 'finaleMissed' }
  | { type: 'won' }
  | { type: 'starNeeds'; need: StarNeed }
  | { type: 'goalDone'; id: string; reward: number }
  | { type: 'allGoals' };

/** Sounds the simulation asks for; the audio layer plays and empties the list. */
export type SoundCue = 'cash' | 'ding' | 'star' | 'alarm' | 'event' | 'bad' | 'good' | 'train' | 'moveIn';

/** An event that is running now, for the status chip in the top bar. */
export interface ActiveEvent {
  kind: 'vip' | 'fire' | 'convention' | 'blackout';
  /** Absolute minutes when it ends (or the VIP arrives); 0 when open ended. */
  until: number;
}

/** Money popping up somewhere in the tower, for the floating "+ €" effect. */
export interface MoneyPop {
  amount: number;
  floor: number;
  x: number;
}

export interface SimData {
  minutes: number;
  stars: number;
  nextPersonId: number;
  visitorDebt: number;
  salesToday: number;
  people: Person[];
  events?: EventState;
  vipWins?: number;
  history?: DayReport[];
  goalsDone?: string[];
  loan?: number;
  redNights?: number;
  bankrupt?: boolean;
  rescued?: boolean;
  finaleDays?: number;
  finaleStarted?: boolean;
  wonOnDay?: number;
  request?: TenantRequest | null;
  waitToday?: { sum: number; n: number };
  served?: number;
}

export type Goal = (typeof GOALS)[number];

interface EventState {
  conventionUntil: number;
  blackoutFrom: number;
  blackoutUntil: number;
  vipAt: number;
  vipId: number;
  lastTrain: number;
}

const SKIN = [0xf1c7a0, 0xe0ac7e, 0xc68c5c, 0x9a6640, 0x6e4628];
const HAIR = [0x2b1d14, 0x5a3a22, 0x8a5a2b, 0xd6b25e, 0x1b1b1b, 0xa0a0a0, 0xb4472d];
const TOPS: Record<PersonKind, number[]> = {
  worker: [0x2e3b55, 0x3a3f47, 0x4b5d73, 0x24303f, 0x5b4a3f],
  resident: [0xd9534f, 0x4f81bd, 0x6aa84f, 0xf0a030, 0x8064a2, 0x2aa198],
  guest: [0xffffff, 0xc9b28a, 0x7aa6c2, 0xe6a1a8],
  visitor: [0xe8505b, 0xf9d56e, 0x14b1ab, 0x9b5de5, 0xf15bb5, 0x00bbf9, 0x7bd389],
  vip: [0xd4af37],
};
const BOTTOMS = [0x2c2f3a, 0x3d4a5c, 0x5a4632, 0x22262e, 0x6b7a8f];

/** Rooms with a long-term tenant. */
export function isHome(r: Room): boolean {
  return r.kind === 'office' || r.kind === 'apartment';
}

const pick = <T>(arr: readonly T[], r: number): T => arr[Math.floor(r * arr.length) % arr.length];

/**
 * The running game: clock, people, elevators, stars and money flow on top of a World.
 * Time is measured in game minutes since the start.
 */
export class Simulation {
  readonly world: World;
  readonly router: Router;
  readonly people = new Map<number, Person>();
  readonly messages: GameMessage[] = [];
  /** Total messages ever sent, so the UI can tell which ones are new. */
  messageCount = 0;
  /** Money effects since the renderer last looked; it empties this list. */
  readonly moneyPops: MoneyPop[] = [];
  /** Sounds since the audio layer last looked; it empties this list. */
  readonly sounds: SoundCue[] = [];
  private ev: EventState = { conventionUntil: 0, blackoutFrom: 0, blackoutUntil: 0, vipAt: 0, vipId: 0, lastTrain: 0 };
  minutes: number;
  /** Speed multiplier, 0 means paused. */
  speed = 1;
  stars = 1;
  /** Number of VIP visits that went well. */
  vipWins = 0;
  /** Ids of goals already reached. */
  readonly goalsDone = new Set<string>();
  /** Reports of the last days, newest last. */
  readonly history: DayReport[] = [];
  /** Money owed to the bank. */
  loan = 0;
  /** Midnights in a row with less than zero money. */
  redNights = 0;
  /** The bank took over; the game stands still. */
  bankrupt = false;
  /** The one-time rescue has been used. */
  rescued = false;
  /** Good days in a row during the final exam. */
  finaleDays = 0;
  private finaleStarted = false;
  /** Day the game was won, 0 while it isn't. */
  wonOnDay = 0;
  /** Question from a tenant waiting for an answer. */
  request: TenantRequest | null = null;
  /** Lift rides so far, for the final statistics. */
  served = 0;
  private waitToday = { sum: 0, n: 0 };
  private nextPersonId = 1;
  private lastHour: number;
  private visitorDebt = 0;
  private salesToday = 0;
  private rng: () => number;
  private texts: SimTexts;

  constructor(world: World, texts: SimTexts, rng: () => number = Math.random, data?: SimData) {
    this.world = world;
    this.router = new Router(world);
    this.texts = texts;
    this.rng = rng;
    this.minutes = BALANCE.time.startHour * 60;
    if (data) {
      this.minutes = data.minutes;
      this.stars = data.stars;
      this.nextPersonId = data.nextPersonId;
      this.visitorDebt = data.visitorDebt;
      this.salesToday = data.salesToday;
      for (const p of data.people) this.people.set(p.id, p);
      if (data.events) this.ev = { ...this.ev, ...data.events };
      this.vipWins = data.vipWins ?? 0;
      if (data.history) this.history.push(...data.history);
      for (const id of data.goalsDone ?? []) this.goalsDone.add(id);
      this.loan = data.loan ?? 0;
      this.redNights = data.redNights ?? 0;
      this.bankrupt = data.bankrupt ?? false;
      this.rescued = data.rescued ?? false;
      this.finaleDays = data.finaleDays ?? 0;
      this.finaleStarted = data.finaleStarted ?? false;
      this.wonOnDay = data.wonOnDay ?? 0;
      this.request = data.request ?? null;
      this.waitToday = data.waitToday ?? { sum: 0, n: 0 };
      this.served = data.served ?? 0;
      // Tenants from older saves get a name and wishes too; they never paid a deposit we can trace.
      for (const r of world.rooms.values()) if (r.rented && isHome(r) && !r.tenant) r.tenant = this.newTenant(0);
    }
    this.lastHour = Math.floor(this.minutes / 60);
  }

  toData(): SimData {
    return {
      minutes: this.minutes,
      stars: this.stars,
      nextPersonId: this.nextPersonId,
      visitorDebt: this.visitorDebt,
      salesToday: this.salesToday,
      people: [...this.people.values()],
      events: { ...this.ev },
      vipWins: this.vipWins,
      history: [...this.history],
      goalsDone: [...this.goalsDone],
      loan: this.loan,
      redNights: this.redNights,
      bankrupt: this.bankrupt,
      rescued: this.rescued,
      finaleDays: this.finaleDays,
      finaleStarted: this.finaleStarted,
      wonOnDay: this.wonOnDay,
      request: this.request,
      waitToday: { ...this.waitToday },
      served: this.served,
    };
  }

  get day(): number {
    return Math.floor(this.minutes / DAY) + 1;
  }

  get minuteOfDay(): number {
    return this.minutes % DAY;
  }

  get hourOfDay(): number {
    return this.minuteOfDay / 60;
  }

  /** Tenants plus hotel guests: what counts for the star rating. */
  get population(): number {
    let n = 0;
    for (const r of this.world.rooms.values()) if (r.kind === 'office' || r.kind === 'apartment') n += r.peopleIds.length;
    for (const p of this.people.values()) if (p.kind === 'guest' && p.state !== 'away') n++;
    return n;
  }

  /** Population needed for the next star, or null at the top. */
  get nextStarAt(): number | null {
    const next = BALANCE.stars.find((s) => s.stars === this.stars + 1);
    return next ? next.population : null;
  }

  /** What the next star still needs besides people, or null if nothing (or no next star). */
  get missingForNextStar(): StarNeed | null {
    const next = BALANCE.stars.find((s) => s.stars === this.stars + 1);
    if (!next || !next.needs) return null;
    const has = (kind: RoomKind) => [...this.world.rooms.values()].some((r) => r.kind === kind);
    if (next.needs === 'security' && has('security')) return null;
    if (next.needs === 'metro' && has('metro')) return null;
    if (next.needs === 'vip' && this.vipWins > 0) return null;
    return next.needs;
  }

  get hasSecurity(): boolean {
    for (const r of this.world.rooms.values()) if (r.kind === 'security' && r.fire === 0) return true;
    return false;
  }

  isUnlocked(stars: number): boolean {
    return this.stars >= stars;
  }

  /** Advance the game by a real-time delta in seconds. */
  update(realSeconds: number): void {
    this.refreshReach();
    if (this.speed <= 0 || this.bankrupt) return;
    let total = Math.min(realSeconds, 0.25) * BALANCE.time.minutesPerSecond * this.speed;
    // Small fixed steps keep elevators and walking stable at high speed.
    while (total > 0 && !this.bankrupt) {
      const dt = Math.min(total, 0.25);
      this.step(dt);
      total -= dt;
    }
  }

  step(dt: number): void {
    this.refreshReach();
    const before = this.minutes;
    this.minutes += dt;
    if (Math.floor(before / DAY) !== Math.floor(this.minutes / DAY)) this.onMidnight();
    const hour = Math.floor(this.minutes / 60);
    if (hour !== this.lastHour) {
      this.lastHour = hour;
      this.onHour();
    }
    if (Math.floor(before / 5) !== Math.floor(this.minutes / 5)) this.checkGoals();
    this.stepEvents(dt);
    this.spawnVisitors(dt);
    for (const p of [...this.people.values()]) this.stepPerson(p, dt);
    if (this.request && this.minutes >= this.request.until) this.answerRequest(false);
    if (!this.blackout) for (const s of this.world.shafts.values()) for (const c of s.cars) this.stepCar(s, c, dt);
  }

  /** True while the power is out and elevators stand still. */
  get blackout(): boolean {
    return this.minutes >= this.ev.blackoutFrom && this.minutes < this.ev.blackoutUntil;
  }

  /** Events running now, for the top bar. */
  get activeEvents(): ActiveEvent[] {
    const out: ActiveEvent[] = [];
    if (this.minutes < this.ev.conventionUntil) out.push({ kind: 'convention', until: this.ev.conventionUntil });
    if (this.blackout) out.push({ kind: 'blackout', until: this.ev.blackoutUntil });
    if (this.ev.vipAt || this.ev.vipId) out.push({ kind: 'vip', until: this.ev.vipAt });
    if ([...this.world.rooms.values()].some((r) => r.fire > 0)) out.push({ kind: 'fire', until: 0 });
    return out;
  }

  /** Rent minus upkeep that midnight will bring, at the current occupancy. */
  get dailyBalance(): number {
    let total = 0;
    let rent = 0;
    for (const room of this.world.rooms.values()) {
      const spec = BALANCE.rooms[room.kind];
      if (room.rented) rent += this.rentOf(room);
      if ('upkeepPerDay' in spec) total -= spec.upkeepPerDay;
    }
    for (const s of this.world.shafts.values()) total -= liftStats(s).upkeepPerDay;
    total += rent - Math.round(rent * this.taxRate) - this.interest;
    return total + this.parking.used * BALANCE.rooms.parking.feePerSpace;
  }

  get taxRate(): number {
    return BALANCE.taxRate[this.stars];
  }

  // ---- Bank -------------------------------------------------------------

  /** Interest due every midnight. */
  get interest(): number {
    return Math.round(this.loan * BALANCE.bank.interestPerDay);
  }

  get loanLimit(): number {
    return BALANCE.bank.limitPerStar * this.stars;
  }

  borrow(): boolean {
    const step = BALANCE.bank.step;
    if (this.loan + step > this.loanLimit) return false;
    this.loan += step;
    this.world.money += step;
    return true;
  }

  repay(): boolean {
    const amount = Math.min(BALANCE.bank.step, this.loan);
    if (amount <= 0 || this.world.money < amount) return false;
    this.loan -= amount;
    this.world.money -= amount;
    return true;
  }

  /** Once per game the bank lets the player carry on: debts are gone and there is a little money. */
  rescue(): boolean {
    if (!this.bankrupt || this.rescued) return false;
    this.rescued = true;
    this.bankrupt = false;
    this.redNights = 0;
    this.loan = 0;
    this.world.money = BALANCE.bank.rescueMoney;
    return true;
  }

  // ---- Satisfaction and the final exam ----------------------------------

  /** Average mood of all tenants, or null without tenants. */
  get averageMood(): number | null {
    let sum = 0;
    let n = 0;
    for (const r of this.world.rooms.values()) {
      if (!r.rented || !isHome(r)) continue;
      sum += r.mood;
      n++;
    }
    return n ? sum / n : null;
  }

  /** Average wait for a lift today, or yesterday's while today has no rides yet. */
  get averageWait(): number {
    if (this.waitToday.n) return this.waitToday.sum / this.waitToday.n;
    return this.history[this.history.length - 1]?.wait ?? 0;
  }

  /** The three things the final exam looks at. */
  get finaleChecks(): { mood: boolean; wait: boolean; debt: boolean } {
    const f = BALANCE.finale;
    return { mood: (this.averageMood ?? 0) >= f.mood, wait: this.averageWait <= f.waitMinutes, debt: this.loan === 0 && this.world.money >= 0 };
  }

  private checkFinale(): void {
    if (this.stars < 5 || this.wonOnDay) return;
    if (!this.finaleStarted) return;
    const c = this.finaleChecks;
    if (!c.mood || !c.wait || !c.debt) {
      if (this.finaleDays) this.tell({ type: 'finaleMissed' }, 'bad', 'bad');
      this.finaleDays = 0;
      return;
    }
    this.finaleDays++;
    if (this.finaleDays >= BALANCE.finale.days) {
      this.wonOnDay = this.day - 1;
      this.tell({ type: 'won' }, 'star', 'star');
    } else this.tell({ type: 'finaleDay', done: this.finaleDays, total: BALANCE.finale.days }, 'good', 'good');
  }

  // ---- Lifts ------------------------------------------------------------

  /** Put one more car in a shaft. Returns the cost paid, or null if full or too expensive. */
  addCar(shaft: Shaft): number | null {
    const cost = extraCarCost(shaft);
    if (cost === null || this.world.money < cost) return null;
    this.world.money -= cost;
    shaft.cars.push(newCar(shaft.home ?? shaft.bottom));
    this.world.version++;
    return cost;
  }

  /** What one night in this hotel room costs at its rent level. */
  hotelPriceOf(room: Room): number {
    return Math.round((BALANCE.rooms.hotel.incomePerNight * BALANCE.rentLevels[room.rentLevel ?? 1].price) / 10) * 10;
  }

  /** Buy the next upgrade for a lift. Returns the cost paid, or null if maxed out or too expensive. */
  upgradeLift(shaft: Shaft): number | null {
    const cost = liftUpgradeCost(shaft);
    if (cost === null || this.world.money < cost) return null;
    this.world.money -= cost;
    shaft.level++;
    this.world.version++;
    return cost;
  }

  /** The goals the player is working on now. */
  get activeGoals(): Goal[] {
    return GOALS.filter((g) => !this.goalsDone.has(g.id)).slice(0, ACTIVE_GOALS);
  }

  /** How far along a goal is, as [current, target]. */
  goalProgress(goal: Goal): [number, number] {
    const rooms = [...this.world.rooms.values()];
    let now = 0;
    switch (goal.type) {
      case 'rented':
        now = rooms.filter((r) => r.kind === goal.kind && r.rented).length;
        break;
      case 'rooms':
        now = rooms.filter((r) => r.kind === goal.kind).length;
        break;
      case 'height':
        now = Math.max(0, ...this.world.floors().filter((f) => this.world.cells[f].some((c) => c.base !== 'none')));
        break;
      case 'population':
        now = this.population;
        break;
      case 'dailyNet': {
        const d = this.history[this.history.length - 1];
        now = d ? d.rent + d.sales - d.upkeep : 0;
        break;
      }
      case 'parking': {
        const p = this.parking;
        now = p.want > 0 && p.have >= p.want ? 1 : 0;
        break;
      }
      case 'stars':
        now = this.stars;
        break;
      case 'liftLevel':
        now = Math.max(0, ...[...this.world.shafts.values()].map((s) => s.level));
        break;
      case 'vipWins':
        now = this.vipWins;
        break;
    }
    return [Math.min(now, goal.target), goal.target];
  }

  /** Pay out every active goal that has been reached. */
  private checkGoals(): void {
    for (const goal of this.activeGoals) {
      const [now, target] = this.goalProgress(goal);
      if (now < target) continue;
      this.goalsDone.add(goal.id);
      this.world.money += goal.reward;
      this.tell({ type: 'goalDone', id: goal.id, reward: goal.reward }, 'good', 'star');
      if (this.goalsDone.size === GOALS.length) this.tell({ type: 'allGoals' }, 'star', 'star');
    }
  }

  /** Parking spaces wanted by tenants, spaces built, and spaces in use. */
  get parking(): { want: number; have: number; used: number } {
    const spec = BALANCE.rooms.parking;
    let want = 0;
    let have = 0;
    for (const r of this.world.rooms.values()) {
      if (r.kind === 'office' && r.rented) want += spec.wantOffice;
      if (r.kind === 'apartment' && r.rented) want += spec.wantApartment;
      if (r.kind === 'parking' && r.fire === 0) have += spec.spaces;
    }
    return { want, have, used: Math.min(want, have) };
  }

  /** Set the price of an office, apartment or hotel room. */
  setRentLevel(room: Room, level: number): void {
    if (level < 0 || level >= BALANCE.rentLevels.length) return;
    room.rentLevel = level;
    this.world.version++;
  }

  /** Daily rent of an office or apartment: higher floors pay more. */
  rentOf(room: Room): number {
    const spec = BALANCE.rooms[room.kind];
    if (!('rentPerDay' in spec)) return 0;
    const level = BALANCE.rentLevels[room.rentLevel ?? 1];
    return Math.round((spec.rentPerDay * level.price * (1 + BALANCE.rentBonusPerFloor * Math.max(0, room.floor - 1))) / 10) * 10;
  }

  private say(text: string, kind: GameMessage['kind'] = 'info'): void {
    this.messages.push({ text, time: this.minutes, kind });
    this.messageCount++;
    if (this.messages.length > 50) this.messages.shift();
  }

  private rand(a: number, b: number): number {
    return a + (b - a) * this.rng();
  }

  private earn(amount: number, room: Room, show = true): void {
    this.world.money += amount;
    this.salesToday += amount;
    room.earnedToday += amount;
    if (!show) return;
    this.moneyPops.push({ amount, floor: room.floor, x: this.world.roomCenter(room) });
    if (this.moneyPops.length > 60) this.moneyPops.shift();
    this.cue('cash');
  }

  private cue(sound: SoundCue): void {
    if (this.sounds.length < 30) this.sounds.push(sound);
  }

  private tell(m: EventMessage, kind: GameMessage['kind'] = 'info', sound?: SoundCue): void {
    this.say(this.texts.event(m), kind);
    if (sound) this.cue(sound);
  }

  // ---- Calendar ---------------------------------------------------------

  /** How keen new tenants are, 0..1. Offices need homes for their staff in the tower. */
  demandFor(kind: RoomKind): number {
    if (kind !== 'office') return 1;
    let offices = 0;
    let homes = 0;
    for (const r of this.world.rooms.values()) {
      if (r.kind === 'office' && r.rented) offices++;
      if (r.kind === 'apartment' && r.rented) homes++;
    }
    const d = BALANCE.officeDemand;
    return offices < d.free + homes * d.perHome ? 1 : d.low;
  }

  /** Check which vacant rooms can be reached, so the player can see what still needs a lift or stairs. */
  refreshReach(): void {
    if (this.reachVersion === this.world.version) return;
    this.reachVersion = this.world.version;
    for (const r of this.world.rooms.values()) {
      r.unreachable = !r.rented && (isHome(r) || r.kind === 'hotel') && !this.reachableFromStreet(r);
    }
  }
  private reachVersion = -1;

  private onHour(): void {
    const hour = Math.floor(this.hourOfDay);
    const park = this.parking;
    const parkingFree = park.have > park.want;
    for (const room of this.world.rooms.values()) {
      if (room.rented) continue;
      let pull = BALANCE.rentLevels[room.rentLevel].findTenant;
      if (parkingFree && (room.kind === 'office' || room.kind === 'apartment')) pull *= BALANCE.rooms.parking.tenantBoost;
      pull *= this.demandFor(room.kind);
      if (room.kind === 'office' || room.kind === 'apartment') {
        if (this.rng() < BALANCE.rentChancePerHour * pull && !room.unreachable) this.moveIn(room);
      } else if (room.kind === 'hotel' && hour === 16 && !room.dirty) {
        const chance = Math.min(1, BALANCE.rooms.hotel.bookingChance * pull) * (room.mood / 100) * Math.min(1, BALANCE.visitorBoost[this.stars]);
        if (this.rng() < chance && this.reachableFromStreet(room)) this.bookHotel(room);
      }
    }
    this.cleanHotelRooms(hour);
    if (hour === 6) this.rollEvents();
    if (hour === 9) this.rollRequest();
    this.checkStars();
  }

  /** Cleaners make dirty hotel rooms ready for the next guest. */
  private cleanHotelRooms(hour: number): void {
    const spec = BALANCE.rooms.housekeeping;
    const dirty = [...this.world.rooms.values()].filter((r) => r.kind === 'hotel' && r.dirty && r.fire === 0);
    if (!dirty.length) return;
    const posts = [...this.world.rooms.values()].filter((r) => r.kind === 'housekeeping' && r.fire === 0).length;
    if (posts && hour >= spec.hours[0] && hour < spec.hours[1]) {
      for (const r of dirty.slice(0, posts * spec.roomsPerHour)) r.dirty = false;
      this.world.version++;
    } else if (!posts && hour === 15) {
      for (const r of dirty) if (this.rng() < spec.withoutChance) r.dirty = false;
      this.world.version++;
    }
  }

  private warnedNeed: StarNeed | null = null;

  private checkStars(): void {
    const next = this.nextStarAt;
    if (next === null || this.population < next) return;
    const need = this.missingForNextStar;
    if (need) {
      if (this.warnedNeed !== need) {
        this.warnedNeed = need;
        this.tell({ type: 'starNeeds', need }, 'info', 'event');
      }
      return;
    }
    {
      this.stars++;
      this.say(this.texts.newStar(this.stars), 'star');
      this.cue('star');
      if (this.stars === 5) {
        this.finaleStarted = true;
        this.tell({ type: 'finaleStart' }, 'star');
      }
    }
  }

  private onMidnight(): void {
    let rent = 0;
    let upkeep = 0;
    for (const room of this.world.rooms.values()) {
      const spec = BALANCE.rooms[room.kind];
      if ('rentPerDay' in spec && room.rented) rent += this.rentOf(room);
      if ('upkeepPerDay' in spec) upkeep += spec.upkeepPerDay;
      room.earnedToday = 0;
    }
    for (const s of this.world.shafts.values()) upkeep += liftStats(s).upkeepPerDay;
    const homeRent = rent;
    const park = this.parking;
    rent += park.used * BALANCE.rooms.parking.feePerSpace;
    const parkingShort = this.stars >= 3 && park.want > park.have;
    // City tax on rent (not parking) and sales, and interest to the bank.
    upkeep += Math.round((homeRent + this.salesToday) * this.taxRate) + this.interest;
    this.world.money += rent - upkeep;
    const wait = Math.round(this.averageWait * 10) / 10;
    this.history.push({ day: this.day - 1, rent, upkeep, sales: this.salesToday, wait });
    if (this.history.length > 14) this.history.shift();
    this.say(this.texts.dayReport({ day: this.day - 1, rent, upkeep, sales: this.salesToday }), rent + this.salesToday >= upkeep ? 'info' : 'bad');
    this.salesToday = 0;

    this.checkFinale();
    this.waitToday = { sum: 0, n: 0 };
    for (const room of [...this.world.rooms.values()]) {
      if ((room.kind === 'office' || room.kind === 'apartment') && room.rented) {
        const short = parkingShort ? BALANCE.rooms.parking.shortMoodPenalty : 0;
        this.fadeGripes(room);
        this.adjustMood(room.id, BALANCE.rentLevels[room.rentLevel].moodPerDay, 'price');
        if (short) this.adjustMood(room.id, -short, 'parking');
        for (const wish of room.tenant?.wishes ?? []) this.adjustMood(room.id, this.wishMet(room, wish) ? WISHES.met : WISHES.missed, wish);
      }
      if ((room.kind === 'office' || room.kind === 'apartment') && room.rented && room.mood < BALANCE.mood.moveOutBelow) this.moveOut(room);
      else this.maybeComplain(room);
    }
    // Three nights in the red and the bank takes over.
    this.redNights = this.world.money < 0 ? this.redNights + 1 : 0;
    if (this.redNights >= BALANCE.bank.redNights) {
      this.bankrupt = true;
      this.tell({ type: 'bankrupt' }, 'bad', 'alarm');
    } else if (this.redNights) this.tell({ type: 'broke', nightsLeft: BALANCE.bank.redNights - this.redNights }, 'bad', 'bad');
    const dayStart = Math.floor(this.minutes / DAY) * DAY;
    for (const p of this.people.values()) if (!p.transient) this.planDay(p, dayStart);
  }

  // ---- Events -----------------------------------------------------------

  /** Each morning, maybe start one event for today. */
  private rollEvents(): void {
    if (this.day < EVENTS.firstDay) return;
    const rooms = [...this.world.rooms.values()];
    const venues = rooms.filter((r) => r.kind === 'restaurant' || r.kind === 'shop' || r.kind === 'hotel');
    const dayStart = Math.floor(this.minutes / DAY) * DAY;
    const r = this.rng();
    let acc = 0;
    const roll = (chance: number) => r < (acc += chance);
    if (roll(EVENTS.convention.chance) && this.stars >= EVENTS.convention.stars && venues.length) {
      this.ev.conventionUntil = dayStart + EVENTS.convention.hours[1] * 60;
      this.tell({ type: 'conventionStart' }, 'good', 'event');
    } else if (roll(this.missingForNextStar === 'vip' ? EVENTS.vip.neededChance : EVENTS.vip.chance) && this.stars >= EVENTS.vip.stars && venues.length && !this.ev.vipId) {
      const hour = Math.floor(this.rand(11, 18));
      this.ev.vipAt = dayStart + hour * 60;
      this.tell({ type: 'vipComing', hour }, 'info', 'event');
    } else if (roll(EVENTS.blackout.chance) && this.stars >= EVENTS.blackout.stars && this.world.shafts.size) {
      this.ev.blackoutFrom = dayStart + this.rand(9, 17) * 60;
      this.ev.blackoutUntil = this.ev.blackoutFrom + EVENTS.blackout.minutes;
    } else if (roll(EVENTS.fire.chance * (this.hasSecurity ? EVENTS.fire.securityChanceFactor : 1)) && this.stars >= EVENTS.fire.stars && rooms.length >= EVENTS.fire.minRooms) {
      const candidates = rooms.filter((x) => x.kind !== 'metro');
      const target = candidates[Math.floor(this.rng() * candidates.length)];
      if (target) this.startFire(target);
    }
  }

  private wasBlackout = false;

  private stepEvents(dt: number): void {
    // Convention ends.
    if (this.ev.conventionUntil && this.minutes >= this.ev.conventionUntil) {
      this.ev.conventionUntil = 0;
      this.tell({ type: 'conventionEnd' });
    }
    // Power cut starts and ends.
    const out = this.blackout;
    if (out !== this.wasBlackout) {
      this.wasBlackout = out;
      if (out) this.tell({ type: 'blackoutStart' }, 'bad', 'bad');
      else this.tell({ type: 'blackoutEnd' }, 'good');
    }
    // The VIP arrives.
    if (this.ev.vipAt && this.minutes >= this.ev.vipAt) {
      this.ev.vipAt = 0;
      const vip = this.newPerson('vip', 0, true);
      this.ev.vipId = vip.id;
      const options = [...this.world.rooms.values()].filter((r) => (r.kind === 'restaurant' || r.kind === 'shop' || r.kind === 'hotel') && r.fire === 0);
      // The VIP likes the highest place in the tower.
      options.sort((a, b) => b.floor - a.floor);
      if (options[0]) {
        vip.returnTo = 'out';
        this.startTrip(vip, options[0], options[0].id);
      }
      if (vip.state === 'away') {
        this.removePerson(vip.id);
        this.ev.vipId = 0;
        this.tell({ type: 'vipUnhappy', minutes: 0 }, 'bad', 'bad');
      }
    }
    if (this.ev.vipId && !this.people.has(this.ev.vipId)) this.ev.vipId = 0;
    // Fires burn, spread and destroy.
    for (const room of [...this.world.rooms.values()]) {
      if (room.fire <= 0) continue;
      const before = room.fire;
      room.fire += dt;
      room.mood = Math.max(0, room.mood - dt * 0.1);
      const every = EVENTS.fire.spreadEvery;
      const tick = Math.floor(before / every) !== Math.floor(room.fire / every);
      if (tick && !this.hasSecurity && this.rng() < EVENTS.fire.spreadChance) {
        const next = this.neighbours(room).filter((n) => n.fire === 0);
        if (next.length) this.startFire(next[Math.floor(this.rng() * next.length)], false);
      }
      if (room.fire >= EVENTS.fire.burnMinutes) this.burnDown(room);
    }
  }

  /** Rooms next to or right above/below a room. */
  private neighbours(room: Room): Room[] {
    const out = new Set<Room>();
    const w = this.world;
    for (const [f, x] of [
      [room.floor, room.x - 1],
      [room.floor, room.x + room.width],
      ...Array.from({ length: room.width }, (_, i) => [room.floor + 1, room.x + i]),
      ...Array.from({ length: room.width }, (_, i) => [room.floor - 1, room.x + i]),
    ]) {
      const id = w.cell(f, x)?.occupant;
      const r = id ? w.rooms.get(id) : undefined;
      if (r) out.add(r);
    }
    return [...out];
  }

  startFire(room: Room, announce = true): void {
    room.fire = 0.01;
    this.adjustMood(room.id, -10, 'fire');
    if (announce) this.tell({ type: 'fireStart', kind: room.kind, floor: room.floor }, 'bad', 'alarm');
    else this.cue('alarm');
    // Everyone inside gets out.
    for (const p of this.people.values()) {
      if (p.state === 'inside' && p.atRoom === room.id) this.startTrip(p, null, room.id);
    }
  }

  get extinguishCost(): number {
    return EVENTS.fire.extinguishCost * (this.hasSecurity ? EVENTS.fire.securityCostFactor : 1);
  }

  /** Call the fire brigade for a burning room. Returns false if it isn't burning or there's no money. */
  extinguish(room: Room): boolean {
    if (room.fire <= 0) return false;
    const cost = this.extinguishCost;
    room.fire = 0;
    this.world.money -= cost;
    this.tell({ type: 'fireOut', kind: room.kind, floor: room.floor, cost }, 'good', 'good');
    return true;
  }

  private burnDown(room: Room): void {
    this.tell({ type: 'fireLost', kind: room.kind, floor: room.floor }, 'bad', 'bad');
    this.world.demolish(room.floor, room.x);
    this.onRoomRemoved(room);
  }

  private judgeVip(p: Person): void {
    this.ev.vipId = 0;
    const minutes = this.minutes - (p.tripStart ?? this.minutes);
    if (minutes <= EVENTS.vip.goodTripMinutes) {
      const reward = EVENTS.vip.rewardPerStar * this.stars;
      this.world.money += reward;
      const room = this.world.rooms.get(p.atRoom);
      if (room) this.moneyPops.push({ amount: reward, floor: room.floor, x: this.world.roomCenter(room) });
      for (const r of this.world.rooms.values()) r.mood = Math.min(100, r.mood + EVENTS.vip.moodEffect);
      this.vipWins++;
      this.tell({ type: 'vipHappy', reward }, 'good', 'star');
    } else {
      for (const r of this.world.rooms.values()) r.mood = Math.max(0, r.mood - EVENTS.vip.moodEffect);
      this.tell({ type: 'vipUnhappy', minutes: Math.round(minutes) }, 'bad', 'bad');
    }
    p.stayUntil = this.minutes + 40;
  }

  // ---- Tenants, guests and visitors -------------------------------------

  private newPerson(kind: PersonKind, homeId: number, transient: boolean): Person {
    const r = () => this.rng();
    const p: Person = {
      id: this.nextPersonId++,
      kind,
      homeId,
      state: 'away',
      floor: 0,
      x: 0,
      facing: 1,
      legs: [],
      atRoom: 0,
      tripTo: 0,
      moodRoom: homeId,
      returnTo: 'out',
      stayUntil: 0,
      waitStart: 0,
      climb: 0,
      climbFrom: 0,
      jitter: this.rand(-1.2, 1.2),
      todo: [],
      transient,
      look: {
        skin: pick(SKIN, r()),
        hair: pick(HAIR, r()),
        top: pick(TOPS[kind], r()),
        bottom: pick(BOTTOMS, r()),
        carry: kind === 'worker' ? (r() < 0.6 ? 1 : 0) : kind === 'guest' ? 2 : kind === 'visitor' && r() < 0.4 ? 3 : 0,
        small: (kind === 'resident' || kind === 'visitor') && r() < 0.15,
      },
    };
    this.people.set(p.id, p);
    return p;
  }

  /** A tenant with a name and two wishes that fit the current tower. */
  private newTenant(deposit: number): Tenant {
    const pool = WISH_KINDS.filter((w) => WISHES.stars[w] <= this.stars);
    const wishes: Wish[] = [];
    while (wishes.length < 2) wishes.push(pool.splice(Math.floor(this.rng() * pool.length) % pool.length, 1)[0]);
    return { name: Math.floor(this.rng() * 1000), wishes, deposit, since: this.day, wait: null, gripes: {}, complained: false };
  }

  /** Is this wish of a tenant fulfilled right now? */
  wishMet(room: Room, wish: Wish): boolean {
    const near = (kind: RoomKind) => [...this.world.rooms.values()].some((r) => r.kind === kind && r.fire === 0 && Math.abs(r.floor - room.floor) <= WISHES.nearFloors);
    switch (wish) {
      case 'quiet':
        return !this.isNoisy(room);
      case 'view':
        return room.floor >= WISHES.viewFloor;
      case 'lift':
        return (room.tenant?.wait ?? 0) <= WISHES.liftMinutes;
      case 'cheap':
        return room.rentLevel === 0;
      case 'food':
        return near('restaurant');
      case 'shop':
        return near('shop');
      case 'safe':
        return this.hasSecurity;
      case 'parking':
        return this.parking.have >= this.parking.want;
    }
  }

  /** Noise from next door, above or below. Homes also hear offices. */
  isNoisy(room: Room): boolean {
    return this.neighbours(room).some(
      (n) => n.kind === 'shop' || n.kind === 'restaurant' || n.kind === 'metro' || n.kind === 'parking' || (n.kind === 'office' && room.kind === 'apartment'),
    );
  }

  /** What bothers a tenant most, or null when nothing much does. */
  topGripe(room: Room): Gripe | null {
    let best: Gripe | null = null;
    let most = 1;
    for (const [g, v] of Object.entries(room.tenant?.gripes ?? {})) {
      if (v > most) {
        most = v;
        best = g as Gripe;
      }
    }
    return best;
  }

  private fadeGripes(room: Room): void {
    const g = room.tenant?.gripes;
    if (g) for (const k of Object.keys(g) as Gripe[]) g[k] = g[k]! * 0.6;
  }

  /** Unhappy tenants say what is wrong, once until they are content again. */
  private maybeComplain(room: Room): void {
    const t = room.tenant;
    if (!t || !room.rented) return;
    if (room.mood >= 60) t.complained = false;
    if (t.complained || room.mood >= WISHES.complainBelow) return;
    const about = this.topGripe(room);
    if (!about) return;
    t.complained = true;
    this.tell({ type: 'complaint', kind: room.kind, name: t.name, floor: room.floor, about }, 'bad');
  }

  // ---- Questions from tenants -------------------------------------------

  /** Some mornings a tenant asks for something. */
  private rollRequest(): void {
    if (this.request || this.day < 2 || this.rng() >= REQUESTS.chancePerDay) return;
    const homes = [...this.world.rooms.values()].filter((r) => r.rented && r.tenant && r.fire === 0);
    if (homes.length < 3) return;
    const room = homes[Math.floor(this.rng() * homes.length)];
    const kinds: RequestKind[] = ['repair', room.kind === 'apartment' ? 'party' : 'advert'];
    if (room.rentLevel > 0) kinds.push('discount');
    this.request = { kind: kinds[Math.floor(this.rng() * kinds.length)], roomId: room.id, until: this.minutes + REQUESTS.minutes };
    this.cue('event');
  }

  /** Answer the open question. Returns false when saying yes costs more than there is. */
  answerRequest(yes: boolean): boolean {
    const q = this.request;
    if (!q) return false;
    const room = this.world.rooms.get(q.roomId);
    if (yes && q.kind === 'repair' && this.world.money < REQUESTS.repair.cost) return false;
    this.request = null;
    if (!room || !room.rented) return true;
    const effect = REQUESTS[q.kind];
    this.adjustMood(room.id, yes ? effect.yes : effect.no, 'refused');
    if (!yes) return true;
    if (q.kind === 'repair') this.world.money -= REQUESTS.repair.cost;
    if (q.kind === 'discount') room.rentLevel = Math.max(0, room.rentLevel - 1);
    if (q.kind === 'party') for (const n of this.neighbours(room)) if (n.tenant) this.adjustMood(n.id, REQUESTS.party.neighbours, 'neighbours');
    if (q.kind === 'advert') this.earn(REQUESTS.advert.pay, room);
    return true;
  }

  moveIn(room: Room): void {
    room.rented = true;
    room.mood = BALANCE.mood.start;
    const spec = BALANCE.rooms[room.kind];
    const count = 'people' in spec ? spec.people : 0;
    const hour = this.hourOfDay;
    const s = BALANCE.schedule;
    for (let i = 0; i < count; i++) {
      const p = this.newPerson(room.kind === 'office' ? 'worker' : 'resident', room.id, false);
      room.peopleIds.push(p.id);
      this.planDay(p, Math.floor(this.minutes / DAY) * DAY);
      // New tenants show up soon, as long as it fits their day.
      const arriveNow = room.kind === 'apartment' || (hour >= s.officeArrive[0] && hour < s.officeLeave[0] - 1);
      if (arriveNow) this.addTodo(p, this.minutes + this.rand(5, 60), 'home');
    }
    // New tenants pay a deposit up front and get it back when they leave.
    const deposit = this.rentOf(room) * BALANCE.depositDays;
    room.tenant = this.newTenant(deposit);
    this.say(this.texts.movedIn(room.kind, room.floor, room.tenant.name), 'good');
    if (deposit > 0) {
      this.world.money += deposit;
      this.moneyPops.push({ amount: deposit, floor: room.floor, x: this.world.roomCenter(room) });
      this.cue('cash');
    }
  }

  private moveOut(room: Room): void {
    for (const id of room.peopleIds) this.removePerson(id);
    room.peopleIds = [];
    this.say(this.texts.movedOut(room.kind, room.floor, room.tenant?.name ?? 0, this.topGripe(room)), 'bad');
    // The deposit goes back, and the room needs doing up.
    this.world.money -= (room.tenant?.deposit ?? 0) + Math.round(this.rentOf(room) * BALANCE.refurbishDays);
    room.tenant = undefined;
    room.rented = false;
    room.mood = BALANCE.mood.start;
    if (this.request?.roomId === room.id) this.request = null;
  }

  private bookHotel(room: Room): void {
    const s = BALANCE.schedule;
    const dayStart = Math.floor(this.minutes / DAY) * DAY;
    const guests = this.rng() < 0.4 ? 2 : 1;
    room.rented = true;
    for (let i = 0; i < guests; i++) {
      const p = this.newPerson('guest', room.id, true);
      room.peopleIds.push(p.id);
      const checkIn = dayStart + this.rand(s.hotelCheckIn[0], s.hotelCheckIn[1]) * 60;
      this.addTodo(p, Math.max(this.minutes + 1, checkIn), 'home');
      if (this.rng() < s.hotelDinnerChance) this.addTodo(p, Math.max(checkIn + 30, dayStart + this.rand(s.hotelDinner[0], s.hotelDinner[1]) * 60), 'eat');
      this.addTodo(p, dayStart + DAY + this.rand(s.hotelCheckOut[0], s.hotelCheckOut[1]) * 60, 'out');
    }
  }

  private spawnVisitors(dt: number): void {
    const hour = this.hourOfDay;
    let perHour = 0;
    for (const room of this.world.rooms.values()) {
      if (room.kind !== 'shop' && room.kind !== 'restaurant') continue;
      const spec = BALANCE.rooms[room.kind];
      if (hour < spec.open[0] || hour >= spec.open[1] - 0.5) continue;
      // Restaurants are busiest at lunch and dinner.
      const rush = room.kind === 'restaurant' ? (hour >= 12 && hour < 14) || (hour >= 18 && hour < 21) ? 1.5 : 0.4 : 1;
      perHour += spec.visitorsPerHour * rush * (0.3 + room.mood / 100);
    }
    // Metro stations bring passengers who come to shop and eat.
    const metros = [...this.world.rooms.values()].filter((r) => r.kind === 'metro' && r.fire === 0);
    const metroSpec = BALANCE.rooms.metro;
    const metroOpen = hour >= metroSpec.open[0] && hour < metroSpec.open[1];
    const venueHours = perHour > 0;
    let metroPerHour = metroOpen && venueHours ? metros.length * metroSpec.visitorsPerHour : 0;
    const boost = BALANCE.visitorBoost[this.stars] * (this.minutes < this.ev.conventionUntil ? EVENTS.convention.boost : 1);
    perHour *= boost;
    metroPerHour *= boost;
    this.visitorDebt += ((perHour + metroPerHour) * dt) / 60;
    while (this.visitorDebt >= 1) {
      this.visitorDebt -= 1;
      const p = this.newPerson('visitor', 0, true);
      // Some visitors arrive by metro; they enter on the platform and pay a fare.
      if (metros.length && this.rng() < metroPerHour / (perHour + metroPerHour)) {
        const m = metros[Math.floor(this.rng() * metros.length)];
        p.startAt = { floor: m.floor, x: m.x + 2 + this.rng() * (m.width - 4) };
        this.earn(metroSpec.incomePerVisit, m, false);
      }
      // Pick an errand in proportion to what is open.
      p.todo.push({ at: this.minutes, go: this.rng() < this.shareOf('shop', hour) ? 'shop' : 'eat' });
    }
    // Trains arrive every few minutes (just for show and sound).
    if (metros.length && metroOpen && this.minutes - this.ev.lastTrain >= metroSpec.trainEvery) {
      this.ev.lastTrain = this.minutes;
      this.cue('train');
    }
  }

  /** Minutes since the last train arrived, for the metro animation. */
  get minutesSinceTrain(): number {
    return this.minutes - this.ev.lastTrain;
  }

  /** Share of open shops among open shops and restaurants. */
  private shareOf(kind: 'shop' | 'restaurant', hour: number): number {
    let mine = 0;
    let all = 0;
    for (const r of this.world.rooms.values()) {
      if (r.kind !== 'shop' && r.kind !== 'restaurant') continue;
      const spec = BALANCE.rooms[r.kind];
      if (hour < spec.open[0] || hour >= spec.open[1]) continue;
      all++;
      if (r.kind === kind) mine++;
    }
    return all ? mine / all : 0;
  }

  private removePerson(id: number): void {
    const p = this.people.get(id);
    if (!p) return;
    this.people.delete(id);
    const at = this.world.rooms.get(p.atRoom);
    if (at && p.stayUntil && at.visitors > 0) at.visitors--;
    const home = this.world.rooms.get(p.homeId);
    if (home && p.transient) {
      home.peopleIds = home.peopleIds.filter((x) => x !== id);
      if (home.kind === 'hotel' && home.peopleIds.length === 0) {
        home.rented = false;
        home.dirty = true;
      }
    }
    for (const s of this.world.shafts.values()) {
      s.waiting = s.waiting.filter((w) => w !== id);
      for (const c of s.cars) c.riders = c.riders.filter((r) => r !== id);
    }
  }

  private addTodo(p: Person, at: number, go: Errand): void {
    p.todo.push({ at, go });
    p.todo.sort((a, b) => a.at - b.at);
  }

  /** Fill a tenant's errands for the day starting at dayStart. */
  private planDay(p: Person, dayStart: number): void {
    const s = BALANCE.schedule;
    const at = (range: readonly [number, number]) => dayStart + this.rand(range[0], range[1]) * 60;
    p.todo = [];
    if (p.kind === 'worker') {
      p.todo.push({ at: at(s.officeArrive), go: 'home' });
      if (this.rng() < s.officeLunchChance) p.todo.push({ at: at(s.officeLunch), go: 'eat' });
      p.todo.push({ at: at(s.officeLeave), go: 'out' });
    } else if (p.kind === 'resident') {
      if (this.rng() >= s.apartmentStayHomeChance) {
        p.todo.push({ at: at(s.apartmentLeave), go: 'out' }, { at: at(s.apartmentReturn), go: 'home' });
      }
      if (this.rng() < s.apartmentEveningOutChance) p.todo.push({ at: at(s.apartmentEvening), go: this.rng() < 0.5 ? 'eat' : 'shop' });
    }
    p.todo = p.todo.filter((t) => t.at > this.minutes).sort((a, b) => a.at - b.at);
  }

  private adjustMood(roomId: number, delta: number, cause?: Gripe): void {
    const room = this.world.rooms.get(roomId);
    if (!room) return;
    room.mood = Math.max(0, Math.min(100, room.mood + delta));
    if (delta < 0 && cause && room.tenant) room.tenant.gripes[cause] = (room.tenant.gripes[cause] ?? 0) - delta;
  }

  // ---- Getting around ---------------------------------------------------

  /** Where a person stands right now. */
  private spotOf(p: Person): Spot {
    return { floor: p.floor, x: p.x };
  }

  /** Is there any way from the street to this room? */
  private reachableFromStreet(room: Room): boolean {
    const target = { floor: room.floor, x: this.world.roomCenter(room) };
    return this.world.entrances().some((e) => this.router.find(e, target) !== null);
  }

  private isOpen(room: Room): boolean {
    if (room.fire > 0) return false;
    if (room.kind !== 'shop' && room.kind !== 'restaurant') return true;
    const [a, b] = BALANCE.rooms[room.kind].open;
    const h = this.hourOfDay;
    return h >= a && h < b;
  }

  /** Pick a shop or restaurant for someone, preferring nearby, happy and not-full ones. */
  private chooseVenue(p: Person, kind: 'shop' | 'restaurant'): Room | undefined {
    // Count people already on their way, so a crowd doesn't all pick the same place.
    const incoming = new Map<number, number>();
    for (const o of this.people.values()) {
      if (o.tripTo && o.state !== 'inside' && o.state !== 'away') incoming.set(o.tripTo, (incoming.get(o.tripTo) ?? 0) + 1);
    }
    const options: { room: Room; score: number }[] = [];
    for (const r of this.world.rooms.values()) {
      if (r.kind !== kind || !this.isOpen(r)) continue;
      const cap = BALANCE.rooms[kind].capacity;
      if (r.visitors + (incoming.get(r.id) ?? 0) >= cap) continue;
      const dist = Math.abs(r.floor - p.floor) * 2 + Math.abs(this.world.roomCenter(r) - p.x) / 10;
      options.push({ room: r, score: r.mood / 20 - dist + this.rng() * 4 });
    }
    options.sort((a, b) => b.score - a.score);
    return options[0]?.room;
  }

  private stepPerson(p: Person, dt: number): void {
    const travelling = p.state === 'walking' || p.state === 'waiting' || p.state === 'riding' || p.state === 'climbing';
    if (!travelling) {
      if (p.state === 'inside' && p.stayUntil && this.minutes >= p.stayUntil) {
        this.endVisit(p);
      } else if (p.todo.length && p.todo[0].at <= this.minutes) {
        this.doErrand(p, p.todo.shift()!.go);
      }
    }
    if (p.state === 'walking') this.walk(p, dt);
    else if (p.state === 'climbing') this.climbStairs(p, dt);
  }

  private doErrand(p: Person, go: Errand): void {
    const w = this.world;
    switch (go) {
      case 'home': {
        if (p.atRoom === p.homeId) return;
        const home = w.rooms.get(p.homeId);
        if (!home || home.fire > 0) return;
        this.startTrip(p, home, home.id);
        if (home.kind === 'hotel' && p.state !== 'away') {
          // Guests pay when they check in; one payment per room.
          if (home.peopleIds[0] === p.id) this.earn(this.hotelPriceOf(home), home);
        }
        return;
      }
      case 'out':
        if (p.state === 'away') {
          if (p.transient) this.removePerson(p.id);
          return;
        }
        this.startTrip(p, null, p.homeId || p.moodRoom);
        return;
      case 'eat':
      case 'shop': {
        const venue = this.chooseVenue(p, go === 'eat' ? 'restaurant' : 'shop');
        if (!venue) {
          if (p.transient && p.state === 'away' && p.kind === 'visitor') this.removePerson(p.id);
          return;
        }
        p.returnTo = p.state === 'away' ? 'out' : p.atRoom === p.homeId && p.homeId ? 'home' : 'out';
        this.startTrip(p, venue, venue.id);
        return;
      }
    }
  }

  /** Start walking to a room, or to the street when room is null. */
  private startTrip(p: Person, room: Room | null, moodRoom: number): void {
    const w = this.world;
    const entrances = w.entrances();
    const target: Spot | null = room ? { floor: room.floor, x: room.x + 1 + this.rng() * (room.width - 2) } : null;
    let best: { legs: Leg[]; cost: number; start: Spot } | null = null;
    const starts: Spot[] = p.state === 'away' ? (p.startAt ? [p.startAt] : entrances) : [this.spotOf(p)];
    const ends: Spot[] = target ? [target] : entrances;
    for (const start of starts) {
      for (const end of ends) {
        const r = this.router.find(start, end);
        // A little randomness spreads people over both doors.
        const cost = r ? r.cost + this.rng() * 2 : Infinity;
        if (r && (!best || cost < best.cost)) best = { legs: r.legs, cost, start };
      }
    }
    if (!best) {
      this.adjustMood(moodRoom, -BALANCE.mood.noRoutePenalty, 'noRoute');
      if (p.transient && p.state === 'away') this.removePerson(p.id);
      return;
    }
    this.leaveRoom(p);
    p.startAt = undefined;
    p.tripStart = this.minutes;
    p.floor = best.start.floor;
    p.x = best.start.x;
    p.tripTo = room ? room.id : 0;
    p.moodRoom = moodRoom;
    p.legs = best.legs;
    this.beginLeg(p);
  }

  private leaveRoom(p: Person): void {
    if (p.stayUntil) {
      const at = this.world.rooms.get(p.atRoom);
      if (at && at.visitors > 0) at.visitors--;
      p.stayUntil = 0;
    }
    p.atRoom = 0;
  }

  private endVisit(p: Person): void {
    const home = this.world.rooms.get(p.homeId);
    if (p.returnTo === 'home' && home) this.startTrip(p, home, home.id);
    else this.startTrip(p, null, p.moodRoom);
    // If no way out was found, try again a bit later instead of every step.
    if (p.state === 'inside') p.stayUntil = this.minutes + 10;
  }

  private walk(p: Person, dt: number): void {
    const leg = p.legs[0];
    if (leg?.type !== 'walk') return this.nextLeg(p);
    const toX = leg.toX + (leg.queue ? p.jitter : 0);
    const step = BALANCE.people.walkCellsPerMinute * dt;
    const d = toX - p.x;
    if (d !== 0) p.facing = d > 0 ? 1 : -1;
    if (Math.abs(d) <= step) {
      p.x = toX;
      this.nextLeg(p);
    } else {
      p.x += Math.sign(d) * step;
    }
  }

  private climbStairs(p: Person, dt: number): void {
    const leg = p.legs[0];
    const stairs = leg?.type === 'stairs' ? this.world.stairs.get(leg.stairsId) : undefined;
    if (!leg || leg.type !== 'stairs' || !stairs) return this.abortTrip(p);
    p.climb += dt / BALANCE.transport.stairs.climbMinutes;
    const up = leg.toFloor > p.climbFrom;
    p.facing = up ? 1 : -1;
    const a = this.world.stairsPoint(stairs, p.climbFrom);
    const b = this.world.stairsPoint(stairs, leg.toFloor);
    p.x = a + (b - a) * Math.min(1, p.climb);
    if (p.climb >= 1) {
      p.floor = leg.toFloor;
      p.x = b;
      this.nextLeg(p);
    }
  }

  private nextLeg(p: Person): void {
    p.legs.shift();
    this.beginLeg(p);
  }

  private beginLeg(p: Person): void {
    const leg = p.legs[0];
    if (!leg) return this.arrive(p);
    switch (leg.type) {
      case 'walk':
        p.state = 'walking';
        break;
      case 'ride': {
        const shaft = this.world.shafts.get(leg.shaftId);
        if (!shaft) return this.abortTrip(p);
        p.state = 'waiting';
        p.waitStart = this.minutes;
        shaft.waiting.push(p.id);
        break;
      }
      case 'stairs':
        if (!this.world.stairs.has(leg.stairsId)) return this.abortTrip(p);
        p.state = 'climbing';
        p.climb = 0;
        p.climbFrom = p.floor;
        break;
    }
  }

  /** End of a trip. */
  private arrive(p: Person): void {
    p.legs = [];
    if (!p.tripTo) {
      p.state = 'away';
      p.atRoom = 0;
      if (p.transient) this.removePerson(p.id);
      return;
    }
    const room = this.world.rooms.get(p.tripTo);
    if (!room) return this.abortTrip(p);
    p.state = 'inside';
    p.atRoom = room.id;
    if (p.kind === 'vip') this.judgeVip(p);
    if (room.kind === 'shop' || room.kind === 'restaurant') {
      const spec = BALANCE.rooms[room.kind];
      if (room.visitors >= spec.capacity || !this.isOpen(room)) {
        // Full or closed: turn around.
        this.adjustMood(room.id, -BALANCE.mood.fullPenalty);
        p.stayUntil = this.minutes + 0.5;
        room.visitors++;
        return;
      }
      room.visitors++;
      p.stayUntil = this.minutes + this.rand(spec.visitMinutes[0], spec.visitMinutes[1]);
      this.earn(spec.incomePerVisit, room);
      this.adjustMood(room.id, BALANCE.mood.goodVisitBonus);
    }
  }

  /** Called when a trip can't be finished (e.g. a transport was demolished). Puts the person where they wanted to be. */
  private abortTrip(p: Person): void {
    this.adjustMood(p.moodRoom, -BALANCE.mood.noRoutePenalty, 'noRoute');
    for (const s of this.world.shafts.values()) {
      s.waiting = s.waiting.filter((w) => w !== p.id);
      for (const c of s.cars) c.riders = c.riders.filter((r) => r !== p.id);
    }
    p.legs = [];
    const room = this.world.rooms.get(p.tripTo);
    if (room) {
      p.floor = room.floor;
      p.x = this.world.roomCenter(room);
      p.state = 'inside';
      p.atRoom = room.id;
      if (room.kind === 'shop' || room.kind === 'restaurant') {
        room.visitors++;
        p.stayUntil = this.minutes + 5;
      }
    } else {
      p.state = 'away';
      p.atRoom = 0;
      if (p.transient) this.removePerson(p.id);
    }
  }

  /** Clean up after the player demolished something. */
  onRoomRemoved(room: Room): void {
    if (room.tenant) this.world.money -= room.tenant.deposit;
    if (this.request?.roomId === room.id) this.request = null;
    for (const id of room.peopleIds) this.removePerson(id);
    for (const p of [...this.people.values()]) {
      if (p.atRoom === room.id) {
        p.atRoom = 0;
        p.stayUntil = 0;
        p.state = 'away';
        if (p.transient) this.removePerson(p.id);
      } else if (p.tripTo === room.id) {
        p.tripTo = 0;
      }
    }
  }

  onShaftRemoved(shaft: Shaft): void {
    for (const id of [...shaft.waiting, ...shaft.cars.flatMap((c) => c.riders)]) {
      const p = this.people.get(id);
      if (p) this.abortTrip(p);
    }
  }

  onStairsRemoved(stairs: Stairs): void {
    for (const p of [...this.people.values()]) {
      const leg = p.legs[0];
      if (p.state === 'climbing' && leg?.type === 'stairs' && leg.stairsId === stairs.id) this.abortTrip(p);
    }
  }

  // ---- Elevators --------------------------------------------------------

  /** Keep running averages of waiting times for the shaft, the tenant and the whole tower. */
  private noteWait(shaft: Shaft, p: Person, waited: number): void {
    const blend = (old: number | null, f: number) => (old === null ? waited : old + (waited - old) * f);
    shaft.wait = blend(shaft.wait, 0.05);
    this.waitToday.sum += waited;
    this.waitToday.n++;
    this.served++;
    const tenant = this.world.rooms.get(p.homeId)?.tenant;
    if (tenant) tenant.wait = blend(tenant.wait, 0.15);
  }

  private destOf(id: number): number {
    const leg = this.people.get(id)?.legs[0];
    return leg?.type === 'ride' ? leg.toFloor : 0;
  }

  /**
   * Floors where people wait to go up or down, as seen by one car. Floors another
   * car is already heading for are left out, so cars in one shaft share the work.
   */
  private callsFor(shaft: Shaft, car: Car): Calls {
    const up = new Set<number>();
    const down = new Set<number>();
    if (!shaft.waiting.length) return { up, down };
    const cap = liftStats(shaft).capacity;
    const taken = new Set<number>();
    for (const o of shaft.cars) if (o !== car && o.state === 'moving' && o.target !== null && o.riders.length < cap) taken.add(o.target);
    for (const id of shaft.waiting) {
      const p = this.people.get(id);
      if (!p || taken.has(p.floor)) continue;
      (this.destOf(id) > p.floor ? up : down).add(p.floor);
    }
    return { up, down };
  }

  private hasRequestBeyond(car: Car, calls: Calls, floor: number, dir: number): boolean {
    for (const id of car.riders) if ((this.destOf(id) - floor) * dir > 0) return true;
    for (const f of calls.up) if ((f - floor) * dir > 0) return true;
    for (const f of calls.down) if ((f - floor) * dir > 0) return true;
    return false;
  }

  /** First floor from `start` (inclusive) in direction `dir` where the car should stop. */
  private scan(shaft: Shaft, car: Car, calls: Calls, start: number, dir: -1 | 1): number | null {
    const hasRoom = car.riders.length < liftStats(shaft).capacity;
    const drops = new Set(car.riders.map((id) => this.destOf(id)));
    for (let f = start; f >= shaft.bottom && f <= shaft.top; f += dir) {
      if (drops.has(f)) return f;
      if (!hasRoom) continue;
      if (dir > 0 ? calls.up.has(f) : calls.down.has(f)) return f;
      if ((calls.up.has(f) || calls.down.has(f)) && !this.hasRequestBeyond(car, calls, f, dir)) return f;
    }
    return null;
  }

  private stepCar(shaft: Shaft, car: Car, dt: number): void {
    if (car.state === 'doors') {
      car.timer -= dt;
      if (car.timer > 0) return;
      car.state = 'idle';
    }
    if (car.state === 'idle') {
      this.decide(shaft, car);
      if ((car.state as string) !== 'moving') return;
    }
    // Moving: travel, checking every floor we pass.
    let budget = liftStats(shaft).speed * dt;
    while (budget > 0 && car.state === 'moving') {
      const dir = car.dir as -1 | 1;
      const next = dir > 0 ? Math.floor(car.floor + 1e-6) + 1 : Math.ceil(car.floor - 1e-6) - 1;
      const dist = Math.abs(next - car.floor);
      if (budget < dist) {
        car.floor += dir * budget;
        break;
      }
      car.floor = next;
      budget -= dist;
      const calls = this.callsFor(shaft, car);
      const stop = this.scan(shaft, car, calls, next, dir);
      if (stop === null) {
        // Nothing to do this way: keep going home if that was the plan and nobody calls.
        if (car.homing && next !== shaft.home && !calls.up.size && !calls.down.size) continue;
        this.park(car);
      } else {
        car.homing = false;
        car.target = stop;
        if (stop === next) this.arriveCar(shaft, car);
      }
    }
  }

  private park(car: Car): void {
    car.state = 'idle';
    car.dir = 0;
    car.target = null;
    car.homing = false;
  }

  /** Pick what a standing car does next. */
  private decide(shaft: Shaft, car: Car): void {
    const cur = Math.round(car.floor);
    car.floor = cur;
    car.target = null;
    const calls = this.callsFor(shaft, car);
    if (car.riders.length === 0 && !calls.up.size && !calls.down.size) {
      car.dir = 0;
      // Nobody needs this car: go and wait at the chosen floor.
      const home = shaft.home;
      if (home !== null && home !== cur && home >= shaft.bottom && home <= shaft.top) {
        car.dir = home > cur ? 1 : -1;
        car.homing = true;
        car.state = 'moving';
      }
      return;
    }
    const here = { up: calls.up.has(cur), down: calls.down.has(cur) };
    const hereSameWay = car.dir > 0 ? here.up : car.dir < 0 ? here.down : here.up || here.down;
    const turnHere = (here.up || here.down) && (car.dir === 0 || !this.hasRequestBeyond(car, calls, cur, car.dir));
    if (car.riders.length === 0 && (hereSameWay || turnHere)) {
      this.arriveCar(shaft, car);
      return;
    }
    let dir: -1 | 1 = car.dir !== 0 ? (car.dir as -1 | 1) : this.hasRequestBeyond(car, calls, cur, 1) ? 1 : -1;
    let target = this.scan(shaft, car, calls, cur + dir, dir);
    if (target === null) {
      dir = -dir as -1 | 1;
      target = this.scan(shaft, car, calls, cur + dir, dir);
    }
    if (target === null) {
      car.dir = 0;
      return;
    }
    car.dir = dir;
    car.target = target;
    car.state = 'moving';
  }

  /** Car has stopped at a floor: let people out and in. */
  private arriveCar(shaft: Shaft, car: Car): void {
    const floor = Math.round(car.floor);
    car.floor = floor;
    car.target = null;
    car.homing = false;
    const spec = liftStats(shaft);

    for (const id of [...car.riders]) {
      if (this.destOf(id) !== floor) continue;
      car.riders = car.riders.filter((r) => r !== id);
      const p = this.people.get(id);
      if (!p) continue;
      p.floor = floor;
      p.x = this.world.shaftCenter(shaft) + p.jitter * 0.5;
      this.nextLeg(p);
    }

    // Which way are we going from here?
    let dir = car.dir;
    const all = this.callsFor(shaft, car);
    if (car.riders.length === 0 && (dir === 0 || !this.hasRequestBeyond(car, all, floor, dir))) {
      const calls = { up: all.up.has(floor), down: all.down.has(floor) };
      if (dir !== 0 && (dir > 0 ? calls.up : calls.down)) {
        // keep direction
      } else if (calls.up || calls.down) {
        dir = calls.up && (dir >= 0 || !calls.down) ? 1 : -1;
      } else {
        dir = 0;
      }
    }

    for (const id of [...shaft.waiting]) {
      if (car.riders.length >= spec.capacity) break;
      const p = this.people.get(id);
      if (!p || p.floor !== floor) continue;
      const want = this.destOf(id) > floor ? 1 : -1;
      if (dir !== 0 && want !== dir) continue;
      dir = want;
      shaft.waiting = shaft.waiting.filter((w) => w !== id);
      car.riders.push(id);
      p.state = 'riding';
      const waited = this.minutes - p.waitStart;
      const m = BALANCE.mood;
      this.noteWait(shaft, p, waited);
      if (waited <= m.okWaitMinutes) this.adjustMood(p.moodRoom, m.goodTripBonus);
      else if (waited >= m.badWaitMinutes) this.adjustMood(p.moodRoom, -m.badTripPenalty, 'wait');
    }

    car.dir = dir;
    car.state = 'doors';
    car.timer = spec.doorMinutes;
    this.cue('ding');
  }
}
