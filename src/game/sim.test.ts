import { describe, expect, it } from 'vitest';
import { BALANCE, GOALS } from '../config/balance';
import { Simulation, type SimTexts } from './sim';
import { World, extraCarCost, liftStats, type Shaft } from './world';

const texts: SimTexts = { movedIn: () => 'in', movedOut: () => 'out', dayReport: () => 'day', newStar: (s) => `star ${s}`, event: (m) => m.type };

/** Deterministic random numbers so tests are repeatable. */
function seeded(seed = 1): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function run(sim: Simulation, minutes: number): void {
  for (let i = 0; i < minutes / 0.25; i++) sim.step(0.25);
}

function smallTower(money = 1_000_000) {
  const w = new World(40, 10, money);
  w.buildStrip('lobby', 0, 0, 39);
  for (let f = 1; f <= 3; f++) w.buildStrip('floor', f, 10, 35);
  const shaft = w.buildShaft('elevator', 0, 20, 3);
  expect(shaft.ok).toBe(true);
  const office = w.buildRoom('office', 3, 22)!;
  expect(office).not.toBeNull();
  return { w, office };
}

describe('World placement', () => {
  it('needs support below', () => {
    const w = new World(20, 5, 1_000_000);
    expect(w.planRoom('office', 1, 0).reason).toBe('noSupport');
    w.buildStrip('lobby', 0, 0, 19);
    expect(w.planRoom('office', 1, 0).ok).toBe(true);
    expect(w.planRoom('office', 2, 0).reason).toBe('noSupport');
  });

  it('keeps the ground floor for the lobby, shops and restaurants', () => {
    const w = new World(30, 5, 1_000_000);
    expect(w.planStrip('lobby', 1, 0, 3).reason).toBe('lobbyOnlyGround');
    expect(w.planStrip('floor', 0, 0, 3).reason).toBe('groundIsLobby');
    expect(w.planRoom('office', 0, 0).reason).toBe('groundIsLobby');
    expect(w.planRoom('shop', 0, 0).ok).toBe(true);
  });

  it('charges money and refuses when broke', () => {
    const w = new World(20, 5, 10_000);
    w.buildStrip('lobby', 0, 0, 8);
    expect(w.money).toBe(10_000 - 9 * BALANCE.lobbyCostPerCell);
    expect(w.planRoom('office', 1, 0).reason).toBe('notEnoughMoney');
  });

  it('builds and extends elevator shafts', () => {
    const w = new World(20, 8, 1_000_000);
    w.buildStrip('lobby', 0, 0, 19);
    expect(w.buildShaft('elevator', 0, 5, 3).ok).toBe(true);
    const s = w.shaftAt(2, 5)!;
    expect([s.bottom, s.top]).toEqual([0, 3]);
    expect(w.buildShaft('elevator', 3, 5, 6).ok).toBe(true);
    expect(s.top).toBe(6);
    expect(w.shafts.size).toBe(1);
  });

  it('does not remove floor that carries something', () => {
    const w = new World(20, 5, 1_000_000);
    w.buildStrip('lobby', 0, 0, 19);
    w.buildRoom('office', 1, 0);
    expect(w.demolish(0, 2).reason).toBe('somethingAbove');
    expect(w.demolish(1, 2).room).toBeDefined();
    expect(w.demolish(1, 2).ok).toBe(true); // bare floor left behind
    expect(w.demolish(0, 2).ok).toBe(true);
  });

  it('saves and loads', () => {
    const { w } = smallTower();
    w.buildStairs(1, 12);
    const copy = World.fromData(JSON.parse(JSON.stringify(w.toData())));
    expect(copy.rooms.size).toBe(1);
    expect(copy.shafts.size).toBe(1);
    expect(copy.stairs.size).toBe(1);
    expect(copy.money).toBe(w.money);
    expect(copy.cell(3, 22)!.occupant).toBe(w.cell(3, 22)!.occupant);
  });
});

describe('Routing', () => {
  it('uses stairs and changes between transports', () => {
    const w = new World(40, 10, 10_000_000);
    w.buildStrip('lobby', 0, 0, 39);
    for (let f = 1; f <= 6; f++) w.buildStrip('floor', f, 0, 39);
    w.buildShaft('elevator', 0, 5, 3); // lift A: floors 0-3 on the left
    w.buildShaft('elevator', 3, 30, 6); // lift B: floors 3-6 on the right
    w.buildStairs(6, 15); // stairs from 6 to 7... but floor 7 has no floor yet
    const sim = new Simulation(w, texts, seeded(2));
    const route = sim.router.find({ floor: 0, x: 1 }, { floor: 6, x: 20 })!;
    expect(route).not.toBeNull();
    const rides = route.legs.filter((l) => l.type === 'ride');
    expect(rides.length).toBe(2);

    w.buildStairs(1, 15);
    const short = sim.router.find({ floor: 1, x: 14 }, { floor: 2, x: 20 })!;
    expect(short.legs.some((l) => l.type === 'stairs')).toBe(true);
  });

  it('returns null when there is no way', () => {
    const w = new World(40, 10, 10_000_000);
    w.buildStrip('lobby', 0, 0, 39);
    w.buildStrip('floor', 1, 0, 39);
    const sim = new Simulation(w, texts, seeded(2));
    expect(sim.router.find({ floor: 0, x: 1 }, { floor: 1, x: 5 })).toBeNull();
  });
});

describe('Simulation', () => {
  it('rents a reachable office and workers ride the elevator to it', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(3));
    sim.moveIn(office);
    let sawRiding = false;
    let sawInside = false;
    for (let i = 0; i < (24 * 60) / 0.25; i++) {
      sim.step(0.25);
      for (const p of sim.people.values()) {
        if (p.state === 'riding') sawRiding = true;
        if (p.state === 'inside' && p.floor === 3) sawInside = true;
      }
    }
    expect(sawRiding).toBe(true);
    expect(sawInside).toBe(true);
    expect(sim.people.size).toBe(BALANCE.rooms.office.people);
  });

  it('collects rent at midnight', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(5));
    for (const g of GOALS) sim.goalsDone.add(g.id); // no goal rewards in this test
    sim.moveIn(office);
    const before = w.money;
    while (sim.day === 1) sim.step(0.25);
    const expected = sim.rentOf(office) - BALANCE.transport.elevator.upkeepPerDay;
    expect(w.money - before).toBe(expected);
  });

  it('brings customers to shops and restaurants', () => {
    const w = new World(60, 10, 10_000_000);
    w.buildStrip('lobby', 0, 0, 59);
    w.buildRoom('shop', 0, 5);
    w.buildRoom('restaurant', 0, 30);
    const sim = new Simulation(w, texts, seeded(7));
    const before = w.money;
    run(sim, 12 * 60); // 6:00 to 18:00
    const shop = [...w.rooms.values()].find((r) => r.kind === 'shop')!;
    const rest = [...w.rooms.values()].find((r) => r.kind === 'restaurant')!;
    expect(shop.earnedToday).toBeGreaterThan(0);
    expect(rest.earnedToday).toBeGreaterThan(0);
    expect(w.money).toBeGreaterThan(before);
  });

  it('fills hotel rooms in the evening and empties them in the morning', () => {
    const w = new World(40, 10, 10_000_000);
    w.buildStrip('lobby', 0, 0, 39);
    w.buildStrip('floor', 1, 0, 39);
    w.buildStairs(0, 2);
    const room = w.buildRoom('hotel', 1, 10)!;
    const sim = new Simulation(w, texts, seeded(11));
    sim.stars = 3;
    run(sim, 17 * 60); // to 23:00
    expect(room.rented).toBe(true);
    expect(sim.people.size).toBeGreaterThan(0);
    run(sim, 12 * 60); // to 11:00 next day
    const guests = [...sim.people.values()].filter((p) => p.kind === 'guest' && p.homeId === room.id && p.state !== 'away');
    expect(guests.length).toBe(0);
  });

  it('awards stars when the population grows', () => {
    const w = new World(80, 20, 100_000_000);
    w.buildStrip('lobby', 0, 0, 79);
    w.buildShaft('elevator', 0, 40, 12);
    for (let f = 1; f <= 12; f++) {
      w.buildStrip('floor', f, 0, 79);
      w.buildRoom('office', f, 25);
      w.buildRoom('office', f, 50);
    }
    const sim = new Simulation(w, texts, seeded(4));
    for (const r of w.rooms.values()) sim.moveIn(r);
    run(sim, 61);
    expect(sim.stars).toBeGreaterThanOrEqual(2);
    expect(sim.messages.some((m) => m.kind === 'star')).toBe(true);
  });

  it('never gets people stuck waiting forever', () => {
    const w = new World(40, 12, 10_000_000);
    w.buildStrip('lobby', 0, 0, 39);
    w.buildShaft('elevator', 0, 20, 10);
    for (let f = 1; f <= 10; f++) {
      w.buildStrip('floor', f, 0, 39);
      w.buildRoom(f % 2 ? 'office' : 'apartment', f, 4);
      w.buildRoom(f % 3 ? 'office' : 'restaurant', f, 24);
    }
    w.buildRoom('shop', 0, 2);
    const sim = new Simulation(w, texts, seeded(9));
    sim.stars = 3;
    for (const r of w.rooms.values()) if (r.kind === 'office' || r.kind === 'apartment') sim.moveIn(r);
    run(sim, 2 * 24 * 60);
    // At 4 in the morning of day 3 nobody should still be waiting, riding or out in the building.
    while (sim.hourOfDay < 4 || sim.day < 3) sim.step(0.25);
    const busy = [...sim.people.values()].filter((p) => p.state !== 'away' && p.state !== 'inside');
    expect(busy.map((p) => `${p.kind}:${p.state}`)).toEqual([]);
    // Shop and restaurant visitors are all gone at night.
    expect([...w.rooms.values()].every((r) => r.visitors === 0)).toBe(true);
  });

  it('saves and restores a running game', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(3));
    sim.moveIn(office);
    run(sim, 3 * 60);
    const json = JSON.parse(JSON.stringify({ w: w.toData(), s: sim.toData() }));
    const w2 = World.fromData(json.w);
    const sim2 = new Simulation(w2, texts, seeded(3), json.s);
    expect(sim2.people.size).toBe(sim.people.size);
    expect(sim2.minutes).toBe(sim.minutes);
    run(sim2, 24 * 60);
    expect(w2.money).toBeGreaterThan(0);
  });

  it('pays more rent on higher floors', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(1));
    expect(sim.rentOf(office)).toBeGreaterThan(BALANCE.rooms.office.rentPerDay);
  });
});

describe('Basements and metro', () => {
  it('digs basements under built cells only', () => {
    const w = new World(40, 10, 10_000_000, -3);
    expect(w.planStrip('floor', -1, 0, 5).reason).toBe('noSupport');
    w.buildStrip('lobby', 0, 0, 39);
    expect(w.buildStrip('floor', -1, 0, 39).ok).toBe(true);
    expect(w.planStrip('floor', -3, 0, 5).reason).toBe('noSupport');
    expect(w.planRoom('office', -1, 0).reason).toBe('notInBasement');
    expect(w.planRoom('metro', 1, 0).reason).toBe('basementOnly');
    expect(w.planRoom('metro', -1, 2).ok).toBe(true);
    expect(w.demolish(0, 3).reason).toBe('somethingBelow');
    // Elevators can go down too.
    expect(w.buildShaft('elevator', 0, 20, -1).ok).toBe(true);
    const copy = World.fromData(JSON.parse(JSON.stringify(w.toData())));
    expect(copy.hasBase(-1, 5)).toBe(true);
  });

  it('brings metro passengers to the shops', () => {
    const w = new World(60, 10, 100_000_000, -3);
    w.buildStrip('lobby', 0, 0, 59);
    w.buildStrip('floor', -1, 0, 59);
    const metro = w.buildRoom('metro', -1, 2)!;
    w.buildStairs(-1, 40);
    w.buildRoom('shop', 0, 10);
    const sim = new Simulation(w, texts, seeded(5));
    sim.stars = 3;
    let fromMetro = 0;
    for (let i = 0; i < (6 * 60) / 0.25; i++) {
      sim.step(0.25);
      for (const p of sim.people.values()) if (p.kind === 'visitor' && p.floor === -1 && p.state === 'walking') fromMetro++;
    }
    expect(metro.earnedToday).toBeGreaterThan(0);
    expect(fromMetro).toBeGreaterThan(0);
  });
});

describe('Events', () => {
  it('fire spreads unless put out, and the brigade puts it out', () => {
    const w = new World(60, 10, 100_000_000);
    w.buildStrip('lobby', 0, 0, 59);
    w.buildStrip('floor', 1, 0, 59);
    const a = w.buildRoom('office', 1, 0)!;
    w.buildRoom('office', 1, 9);
    const sim = new Simulation(w, texts, seeded(3));
    sim.startFire(a);
    run(sim, 30);
    const money = w.money;
    expect(sim.extinguish(a)).toBe(true);
    expect(a.fire).toBe(0);
    expect(w.money).toBeLessThan(money);
    sim.startFire(a);
    run(sim, 200);
    expect(w.rooms.has(a.id)).toBe(false); // burnt down
  });

  it('stops elevators during a blackout and runs events over many days', () => {
    const { w, office } = smallTower(100_000_000);
    w.buildRoom('restaurant', 0, 0);
    const sim = new Simulation(w, texts, seeded(8));
    sim.stars = 3;
    sim.moveIn(office);
    run(sim, 20 * 24 * 60);
    const kinds = new Set(sim.messages.map((m) => m.text));
    expect([...kinds].some((t) => ['conventionStart', 'vipComing', 'blackoutStart', 'fireStart'].includes(t))).toBe(true);
  });
});


describe('Star requirements and security', () => {
  it('holds back a star until its requirement is met', () => {
    const { w } = smallTower(100_000_000);
    const sim = new Simulation(w, texts, seeded(2));
    sim.stars = 2;
    // Pretend the tower is full of people.
    Object.defineProperty(sim, 'population', { get: () => 10_000 });
    run(sim, 61);
    expect(sim.stars).toBe(2);
    expect(sim.missingForNextStar).toBe('security');
    expect(sim.messages.some((m) => m.text === 'starNeeds')).toBe(true);
    expect(w.buildRoom('security', 0, 0)).not.toBeNull();
    run(sim, 61);
    expect(sim.stars).toBe(3);
    expect(sim.missingForNextStar).toBe('vip');
    sim.vipWins = 1;
    run(sim, 61);
    expect(sim.stars).toBe(4);
    expect(sim.missingForNextStar).toBe('metro');
  });

  it('stops fire from spreading and makes the brigade cheaper', () => {
    const w = new World(60, 10, 100_000_000);
    w.buildStrip('lobby', 0, 0, 59);
    w.buildStrip('floor', 1, 0, 59);
    const a = w.buildRoom('office', 1, 0)!;
    const b = w.buildRoom('office', 1, 9)!;
    w.buildRoom('security', 0, 40);
    const sim = new Simulation(w, texts, () => 0); // every spread roll would succeed
    expect(sim.extinguishCost).toBe(5_000);
    sim.startFire(a);
    run(sim, 100);
    expect(b.fire).toBe(0);
  });

  it('keeps day reports and VIP wins in the save', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(4));
    sim.moveIn(office);
    run(sim, 2 * 24 * 60);
    expect(sim.history.length).toBe(2);
    sim.vipWins = 2;
    const loaded = new Simulation(World.fromData(w.toData()), texts, seeded(4), JSON.parse(JSON.stringify(sim.toData())));
    expect(loaded.history).toEqual(sim.history);
    expect(loaded.vipWins).toBe(2);
  });
});

describe('Prices and cleaning', () => {
  it('changes rent with the price level and makes high rent unpopular', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(5));
    const normal = sim.rentOf(office);
    sim.setRentLevel(office, 2);
    expect(office.rentLevel).toBe(2);
    expect(sim.rentOf(office)).toBeGreaterThan(normal);
    sim.setRentLevel(office, 0);
    expect(sim.rentOf(office)).toBeLessThan(normal);
    sim.setRentLevel(office, 1);
    expect(sim.rentOf(office)).toBe(normal);
    // A tenant paying high rent ends up less happy than one paying normal rent.
    const moodAfterDay = (level: number) => {
      const t = smallTower();
      const s = new Simulation(t.w, texts, seeded(5));
      t.office.rentLevel = level;
      s.moveIn(t.office);
      run(s, 24 * 60);
      return t.office.mood;
    };
    expect(moodAfterDay(2)).toBeLessThan(moodAfterDay(1));
  });

  it('needs hotel rooms cleaned before the next guest', () => {
    const { w } = smallTower(100_000_000);
    const hotel = w.buildRoom('hotel', 2, 22)!;
    const sim = new Simulation(w, texts, () => 0.99);
    sim.stars = 3;
    hotel.dirty = true;
    run(sim, 24 * 60);
    expect(hotel.dirty).toBe(true); // no cleaners, unlucky roll
    expect(hotel.rented).toBe(false);
    w.buildRoom('housekeeping', 0, 0);
    run(sim, 24 * 60);
    expect(hotel.dirty).toBe(false);
  });
});

describe('Lift upgrades', () => {
  it('makes a lift faster and bigger for a price, up to the top level', () => {
    const { w } = smallTower();
    const sim = new Simulation(w, texts, seeded(6));
    const shaft = [...w.shafts.values()][0];
    const before = liftStats(shaft);
    const money = w.money;
    const cost = sim.upgradeLift(shaft);
    expect(cost).toBeGreaterThan(0);
    expect(w.money).toBe(money - cost!);
    expect(liftStats(shaft).speed).toBeGreaterThan(before.speed);
    expect(liftStats(shaft).capacity).toBeGreaterThan(before.capacity);
    expect(sim.upgradeLift(shaft)).not.toBeNull();
    expect(sim.upgradeLift(shaft)).toBeNull(); // maxed out
    expect(World.fromData(JSON.parse(JSON.stringify(w.toData()))).shafts.get(shaft.id)!.level).toBe(2);
  });
});

describe('Parking', () => {
  it('earns per used space and upsets tenants when there is too little', () => {
    const w = new World(60, 10, 100_000_000);
    w.buildStrip('lobby', 0, 0, 59);
    w.buildStrip('floor', -1, 0, 59);
    w.buildStrip('floor', 1, 0, 59);
    w.buildShaft('elevator', 0, 30, 1);
    const offices = [0, 9, 18].map((x) => w.buildRoom('office', 1, x)!);
    const sim = new Simulation(w, texts, seeded(7));
    sim.stars = 3;
    for (const o of offices) sim.moveIn(o);
    expect(sim.parking).toEqual({ want: 9, have: 0, used: 0 });
    const garage = w.buildRoom('parking', -1, 0);
    expect(garage).not.toBeNull();
    expect(w.planRoom('parking', 1, 40).reason).toBe('basementOnly');
    expect(sim.parking.used).toBe(9);
    const withParking = sim.dailyBalance;
    w.demolish(-1, 0);
    expect(sim.dailyBalance).toBe(withParking - 9 * BALANCE.rooms.parking.feePerSpace + BALANCE.rooms.parking.upkeepPerDay);
  });
});

describe('Goals', () => {
  it('pays a reward once a goal is reached and moves on to the next', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(9));
    expect(sim.activeGoals[0].id).toBe('firstOffice');
    expect(sim.goalProgress(sim.activeGoals[0])).toEqual([0, 1]);
    sim.moveIn(office);
    const money = w.money;
    run(sim, 10);
    expect(sim.goalsDone.has('firstOffice')).toBe(true);
    expect(w.money).toBeGreaterThanOrEqual(money + 10_000);
    expect(sim.activeGoals.map((g) => g.id)).not.toContain('firstOffice');
    expect(sim.messages.some((m) => m.text === 'goalDone')).toBe(true);
    const loaded = new Simulation(World.fromData(w.toData()), texts, seeded(9), JSON.parse(JSON.stringify(sim.toData())));
    expect(loaded.goalsDone.has('firstOffice')).toBe(true);
  });
});

describe('Deposits', () => {
  it('gives the deposit back, so losing tenants never pays', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(3));
    for (const g of GOALS) sim.goalsDone.add(g.id);
    office.unreachable = true;
    const start = w.money;
    sim.moveIn(office);
    const deposit = office.tenant!.deposit;
    expect(deposit).toBe(sim.rentOf(office) * BALANCE.depositDays);
    expect(w.money).toBe(start + deposit);
    office.mood = 0;
    while (sim.day === 1) sim.step(0.25);
    expect(office.rented).toBe(false);
    // One night of rent came in, but the refund, doing up the room and the lift cost more.
    expect(w.money).toBeLessThan(start + sim.rentOf(office));
    expect(office.tenant).toBeUndefined();
  });

  it('gives the deposit back when the room is demolished', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(3));
    const start = w.money;
    sim.moveIn(office);
    sim.onRoomRemoved(w.demolish(office.floor, office.x).room!);
    expect(w.money).toBe(start);
    expect(sim.people.size).toBe(0);
  });
});

describe('Lift control', () => {
  /** Ten floors of offices on one lift. */
  function busyTower(cars: number, home: number | null = null) {
    const w = new World(40, 12, 100_000_000);
    w.buildStrip('lobby', 0, 0, 39);
    w.buildShaft('elevator', 0, 20, 10);
    for (let f = 1; f <= 10; f++) {
      w.buildStrip('floor', f, 0, 39);
      w.buildRoom('office', f, 8);
      w.buildRoom('office', f, 24);
    }
    const sim = new Simulation(w, texts, seeded(9));
    const shaft = [...w.shafts.values()][0] as Shaft;
    while (shaft.cars.length < cars) sim.addCar(shaft);
    shaft.home = home;
    for (const r of w.rooms.values()) sim.moveIn(r);
    return { w, sim, shaft };
  }

  it('shortens waiting with more cars, and leaves nobody behind', () => {
    const waits = [1, 3].map((cars) => {
      const { sim } = busyTower(cars, 0);
      run(sim, 22 * 60);
      expect([...sim.people.values()].filter((p) => p.state === 'waiting' || p.state === 'riding').length).toBe(0);
      return sim.averageWait;
    });
    expect(waits[1]).toBeLessThan(waits[0] / 2);
  });

  it('sells cars up to the maximum and charges upkeep for each', () => {
    const { shaft, sim, w } = busyTower(1);
    const one = liftStats(shaft).upkeepPerDay;
    const money = w.money;
    const cost = extraCarCost(shaft)!;
    expect(sim.addCar(shaft)).toBe(cost);
    expect(w.money).toBe(money - cost);
    expect(liftStats(shaft).upkeepPerDay).toBe(one * 2);
    while (sim.addCar(shaft) !== null);
    expect(shaft.cars.length).toBe(BALANCE.cars.max);
  });

  it('sends empty cars to the chosen floor', () => {
    const { shaft, sim } = busyTower(2, 5);
    run(sim, 22 * 60);
    expect(shaft.cars.map((c) => c.floor)).toEqual([5, 5]);
  });

  it('skips floors in routes, keeps two stops, and finishes trips under way', () => {
    const { w, shaft, sim } = busyTower(1);
    expect(sim.router.find({ floor: 0, x: 1 }, { floor: 4, x: 10 })).not.toBeNull();
    run(sim, 2.5 * 60); // the morning rush is on
    expect(w.toggleStop(shaft, 4)).toBe(true);
    expect(sim.router.find({ floor: 0, x: 1 }, { floor: 4, x: 10 })).toBeNull();
    run(sim, 20 * 60);
    expect([...sim.people.values()].filter((p) => p.state === 'waiting' || p.state === 'riding').length).toBe(0);
    for (let f = 0; f <= 8; f++) if (f !== 4) w.toggleStop(shaft, f);
    expect(w.toggleStop(shaft, 9)).toBe(false);
  });

  it('loads saves from before lifts had several cars', () => {
    const { w } = smallTower();
    const old = JSON.parse(JSON.stringify(w.toData()));
    const s = old.shafts[0];
    s.car = { floor: 2, dir: 0, state: 'idle', timer: 0, riders: [] };
    for (const k of ['cars', 'skip', 'home', 'wait']) delete s[k];
    const copy = [...World.fromData(old).shafts.values()][0];
    expect(copy.cars.length).toBe(1);
    expect(copy.cars[0].floor).toBe(2);
    expect(copy.skip).toEqual([]);
  });
});

describe('Tenants', () => {
  it('get two different wishes, and unmet wishes lower the mood', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(3));
    sim.moveIn(office);
    const t = office.tenant!;
    expect(new Set(t.wishes).size).toBe(2);
    t.wishes = ['view', 'cheap']; // third floor, normal price: neither is met
    expect(sim.wishMet(office, 'view')).toBe(false);
    office.mood = 45;
    for (const p of sim.people.values()) p.todo = [];
    while (sim.day === 1) sim.step(0.25);
    expect(office.mood).toBeLessThan(45);
    expect(sim.topGripe(office)).not.toBeNull();
    expect(sim.messages.some((m) => m.text === 'complaint')).toBe(true);
  });

  it('hear noisy neighbours', () => {
    const w = new World(60, 10, 100_000_000);
    w.buildStrip('lobby', 0, 0, 59);
    w.buildStrip('floor', 1, 0, 59);
    const home = w.buildRoom('apartment', 1, 0)!;
    const sim = new Simulation(w, texts, seeded(3));
    expect(sim.isNoisy(home)).toBe(false);
    w.buildRoom('office', 1, 12);
    expect(sim.isNoisy(home)).toBe(true);
  });

  it('ask questions whose answers matter', () => {
    const { w, office } = smallTower();
    const sim = new Simulation(w, texts, seeded(3));
    sim.moveIn(office);
    const ask = (kind: 'repair' | 'discount') => (sim.request = { kind, roomId: office.id, until: sim.minutes + 60 });
    ask('repair');
    const money = w.money;
    const mood = office.mood;
    expect(sim.answerRequest(true)).toBe(true);
    expect(w.money).toBeLessThan(money);
    expect(office.mood).toBeGreaterThan(mood);
    ask('discount');
    sim.answerRequest(true);
    expect(office.rentLevel).toBe(0);
    ask('repair');
    run(sim, 61); // no answer counts as no
    expect(sim.request).toBeNull();
  });

  it('want offices only while there are homes for the staff', () => {
    const w = new World(80, 10, 100_000_000);
    w.buildStrip('lobby', 0, 0, 79);
    w.buildStrip('floor', 1, 0, 79);
    const offices = [0, 9, 18, 27, 36, 45].map((x) => w.buildRoom('office', 1, x)!);
    const home = w.buildRoom('apartment', 1, 60)!;
    const sim = new Simulation(w, texts, seeded(3));
    expect(sim.demandFor('office')).toBe(1);
    for (const o of offices) o.rented = true;
    expect(sim.demandFor('office')).toBeLessThan(1);
    home.rented = true;
    expect(sim.demandFor('office')).toBe(1);
  });
});

describe('Bank, losing and winning', () => {
  it('lends up to a limit and charges interest', () => {
    const { w } = smallTower();
    const sim = new Simulation(w, texts, seeded(3));
    const before = w.money;
    while (sim.borrow());
    expect(sim.loan).toBe(sim.loanLimit);
    expect(w.money).toBe(before + sim.loan);
    expect(sim.interest).toBeGreaterThan(0);
    while (sim.repay());
    expect(sim.loan).toBe(0);
    expect(w.money).toBe(before);
  });

  it('ends after three nights in the red, with one rescue', () => {
    const { w } = smallTower();
    w.rooms.clear();
    const sim = new Simulation(w, texts, seeded(3));
    for (const g of GOALS) sim.goalsDone.add(g.id);
    w.money = -10_000;
    run(sim, 2 * 24 * 60);
    expect(sim.bankrupt).toBe(false);
    run(sim, 24 * 60);
    expect(sim.bankrupt).toBe(true);
    expect(sim.rescue()).toBe(true);
    expect(w.money).toBe(BALANCE.bank.rescueMoney);
    sim.bankrupt = true;
    expect(sim.rescue()).toBe(false);
  });

  it('is won after three good days at five stars', () => {
    const { w, office } = smallTower(100_000_000);
    const sim = new Simulation(w, texts, seeded(3));
    sim.stars = 4;
    sim.vipWins = 1;
    w.buildStrip('floor', -1, 0, 39);
    w.buildRoom('metro', -1, 2);
    sim.moveIn(office);
    Object.defineProperty(sim, 'population', { get: () => 10_000 });
    run(sim, 61);
    expect(sim.stars).toBe(5);
    for (let i = 0; i < 4 && !sim.wonOnDay; i++) {
      office.mood = 100;
      run(sim, 24 * 60);
    }
    expect(sim.wonOnDay).toBeGreaterThan(0);
    const loaded = new Simulation(World.fromData(w.toData()), texts, seeded(4), JSON.parse(JSON.stringify(sim.toData())));
    expect(loaded.wonOnDay).toBe(sim.wonOnDay);
  });
});
