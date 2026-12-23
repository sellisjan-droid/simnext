/**
 * All gameplay numbers live here, so balancing the game means editing only this file.
 * Money is in whole euros, time is in game minutes unless noted otherwise.
 */

export const BALANCE = {
  /** Money the player starts with. */
  startMoney: 200_000,

  /** Size of the building plot. */
  grid: {
    /** Number of cells from left to right. */
    width: 80,
    /** Highest floor number you can build on (ground floor is 0). */
    maxFloor: 40,
    /** Deepest basement floor (negative). */
    minFloor: -6,
  },

  /** How fast the clock runs. */
  time: {
    /** Game minutes that pass per real second at speed 1x. */
    minutesPerSecond: 3,
    /** Speed multipliers offered in the top bar. */
    speeds: [1, 3, 8],
    /** Hour of day the game starts at. */
    startHour: 6,
  },

  /** Every new piece of floor costs this much per cell. */
  floorCostPerCell: 200,
  lobbyCostPerCell: 500,
  /** Digging out basement floors is more expensive. */
  basementCostPerCell: 600,
  /** Office and apartment rent goes up this much per floor above the ground (0.02 = 2%). */
  rentBonusPerFloor: 0.02,
  /** Rooms cost this much more to build per floor above the first. */
  buildCostPerFloor: 0.02,

  /**
   * Room types. `stars` is the tower rating needed to unlock the room.
   * `ground` rooms may also be placed in the lobby on the ground floor.
   * `basement` rooms may be placed below ground; `basementOnly` rooms only there.
   */
  rooms: {
    office: {
      width: 9,
      cost: 28_000,
      stars: 1,
      ground: false,
      basement: false,
      basementOnly: false,
      /** Rent paid every day at midnight while rented (on the first floor). */
      rentPerDay: 5_000,
      /** People who work here. */
      people: 6,
    },
    apartment: {
      width: 12,
      cost: 32_000,
      stars: 1,
      ground: false,
      basement: false,
      basementOnly: false,
      rentPerDay: 4_500,
      people: 3,
    },
    shop: {
      width: 8,
      cost: 70_000,
      stars: 2,
      ground: true,
      basement: true,
      basementOnly: false,
      /** Paid every day at midnight for staff and stock. */
      upkeepPerDay: 1_200,
      /** Earned for every customer. */
      incomePerVisit: 90,
      /** Max customers inside at once. */
      capacity: 6,
      /** How long a visit takes, [min, max] minutes. */
      visitMinutes: [12, 30],
      /** Opening hours [from, to]. */
      open: [9, 21],
      /** Outside visitors per hour for one shop, at one star. */
      visitorsPerHour: 6,
    },
    restaurant: {
      width: 14,
      cost: 110_000,
      stars: 2,
      ground: true,
      basement: true,
      basementOnly: false,
      upkeepPerDay: 2_500,
      incomePerVisit: 140,
      capacity: 14,
      visitMinutes: [30, 60],
      open: [11, 23],
      visitorsPerHour: 6,
    },
    hotel: {
      width: 7,
      cost: 30_000,
      stars: 3,
      ground: false,
      basement: false,
      basementOnly: false,
      upkeepPerDay: 300,
      /** Paid when a guest checks in. */
      incomePerNight: 2_200,
      /** Chance per evening that a free, reachable room gets a booking (at full mood). */
      bookingChance: 0.8,
    },
    security: {
      width: 8,
      cost: 60_000,
      stars: 2,
      ground: true,
      basement: true,
      basementOnly: false,
      upkeepPerDay: 2_000,
    },
    housekeeping: {
      width: 6,
      cost: 40_000,
      stars: 3,
      ground: true,
      basement: true,
      basementOnly: false,
      upkeepPerDay: 1_000,
      /** Hotel rooms one post cleans per hour during cleaning hours. */
      roomsPerHour: 3,
      /** Hours when the cleaners work [from, to). */
      hours: [10, 17],
      /** Chance per day that a dirty room still gets cleaned without a post (a guest complains, staff help out). */
      withoutChance: 0.25,
    },
    parking: {
      width: 16,
      cost: 80_000,
      stars: 2,
      ground: false,
      basement: true,
      basementOnly: true,
      upkeepPerDay: 500,
      /** Parking spaces in one garage. */
      spaces: 16,
      /** Earned every night for each space in use. */
      feePerSpace: 120,
      /** Spaces each rented office or apartment would like. */
      wantOffice: 3,
      wantApartment: 1,
      /** With enough parking, vacant offices and apartments find tenants this much faster. */
      tenantBoost: 1.5,
      /** From 3 stars, tenants lose this much mood each night when parking is short. */
      shortMoodPenalty: 3,
    },
    metro: {
      width: 24,
      cost: 350_000,
      stars: 3,
      ground: false,
      basement: true,
      basementOnly: true,
      upkeepPerDay: 4_000,
      /** Fare share earned for every passenger who gets off here. */
      incomePerVisit: 12,
      /** Passengers per hour who come to shop or eat, at one star (scaled like visitors). */
      visitorsPerHour: 30,
      /** Minutes between trains. */
      trainEvery: 12,
      open: [5.5, 24],
    },
  },

  /** Elevators and stairs. */
  transport: {
    elevator: {
      stars: 1,
      width: 4,
      baseCost: 30_000,
      costPerFloor: 4_000,
      upkeepPerDay: 600,
      capacity: 10,
      /** Floors travelled per game minute. */
      speed: 6,
      /** How long the doors stay open at a stop, in game minutes. */
      doorMinutes: 0.6,
    },
    express: {
      stars: 4,
      width: 6,
      baseCost: 120_000,
      costPerFloor: 10_000,
      upkeepPerDay: 2_000,
      capacity: 24,
      speed: 16,
      doorMinutes: 0.8,
    },
    stairs: {
      stars: 1,
      width: 4,
      cost: 6_000,
      /** Minutes to climb one floor. */
      climbMinutes: 1.2,
    },
  },

  /**
   * Elevator upgrades, bought by clicking a lift with Bekijken. Level 0 is as built.
   * Each level multiplies speed and capacity; upkeep grows with every level.
   */
  liftLevels: [
    { speed: 1, capacity: 1, upkeep: 1, cost: 0 },
    { speed: 1.4, capacity: 1.5, upkeep: 1.5, cost: 0.8 },
    { speed: 1.9, capacity: 2, upkeep: 2, cost: 1.6 },
  ],

  /** Extra cars in one shaft. */
  cars: {
    max: 4,
    /** Price of an extra car, as a share of the shaft's base cost. */
    costShare: 0.9,
  },

  people: {
    /** Walking speed in cells per game minute. */
    walkCellsPerMinute: 18,
    /** Extra minutes the route finder adds for every elevator ride, so people don't hop around. */
    rideOverheadMinutes: 3,
  },

  /** When people arrive and leave, as [earliest, latest] hour of the day. */
  schedule: {
    officeArrive: [7.5, 9.5],
    officeLunch: [11.5, 13.5],
    officeLunchChance: 0.6,
    officeLeave: [16.5, 18.5],
    apartmentLeave: [7, 9.5],
    apartmentReturn: [16.5, 20],
    apartmentStayHomeChance: 0.25,
    /** Chance that a resident goes out for dinner or shopping in the evening. */
    apartmentEveningOutChance: 0.35,
    apartmentEvening: [18.5, 21],
    hotelCheckIn: [17, 22],
    hotelCheckOut: [7, 10.5],
    hotelDinnerChance: 0.5,
    hotelDinner: [19, 21.5],
  },

  /** Tenant happiness, 0-100. Unhappy tenants move out. */
  mood: {
    start: 70,
    /** Waiting at most this long for the elevator is fine. */
    okWaitMinutes: 4,
    /** Waiting longer than this is bad. */
    badWaitMinutes: 12,
    goodTripBonus: 0.3,
    badTripPenalty: 4,
    /** Penalty when someone cannot reach their goal at all. */
    noRoutePenalty: 12,
    /** Penalty when a shop or restaurant is full, bonus for a good visit. */
    fullPenalty: 2,
    goodVisitBonus: 1,
    /** At midnight, a tenant whose mood is below this moves out. */
    moveOutBelow: 25,
  },

  /**
   * Rent levels the player can pick per room: low, normal, high.
   * `price` scales the rent, `findTenant` the chance a new tenant or guest comes,
   * `moodPerDay` changes the tenants' mood every night.
   */
  rentLevels: [
    { price: 0.7, findTenant: 1.8, moodPerDay: 5 },
    { price: 1, findTenant: 1, moodPerDay: 0 },
    { price: 1.4, findTenant: 0.4, moodPerDay: -12 },
  ],

  /** A new tenant pays this many days of rent as a deposit. They get it back when they leave. */
  depositDays: 2,
  /** Doing up a room after a tenant leaves costs this many days of rent. */
  refurbishDays: 1,

  /** City tax on rent and sales, by star rating (index = stars). A famous tower pays more. */
  taxRate: [0, 0, 0.1, 0.25, 0.35, 0.4],

  /**
   * Offices only come easily while there are homes for their staff: the tower can take `free`
   * offices plus `perHome` for every rented apartment. Beyond that, demand drops to `low`.
   */
  officeDemand: { free: 6, perHome: 3, low: 0.12 },

  bank: {
    /** Most you can borrow, per star. */
    limitPerStar: 100_000,
    /** Borrow and repay in steps of this size. */
    step: 50_000,
    interestPerDay: 0.03,
    /** After this many nights in the red the bank takes over. */
    redNights: 3,
    /** Money after the one-time rescue. */
    rescueMoney: 75_000,
  },

  /** The final exam at five stars: keep this up for `days` days in a row. */
  finale: { days: 3, mood: 65, waitMinutes: 5 },

  /** Chance per game hour that a vacant, reachable office or apartment finds a tenant. */
  rentChancePerHour: 0.35,

  /**
   * Tower rating. Each entry is the population needed for that many stars.
   * More stars unlock rooms and bring more visitors.
   */
  stars: [
    { stars: 2, population: 80, needs: null },
    { stars: 3, population: 250, needs: 'security' },
    { stars: 4, population: 550, needs: 'vip' },
    { stars: 5, population: 800, needs: 'metro' },
  ],
  /** Visitor multiplier per star rating (index = stars). */
  visitorBoost: [0, 1, 1, 1.5, 2, 2.6],
} as const;

export type RoomKind = keyof typeof BALANCE.rooms;
export type ShaftKind = 'elevator' | 'express';
export const ROOM_KINDS = Object.keys(BALANCE.rooms) as RoomKind[];

/** Random events. Chances are per day; at most one big event runs at a time. */
export const EVENTS = {
  /** No events before this day. */
  firstDay: 2,
  vip: {
    chance: 0.2,
    /** Chance instead, while a good VIP visit is all that stands between you and the next star. */
    neededChance: 0.45,
    stars: 2,
    /** The VIP is happy when the whole trip takes at most this many minutes. */
    goodTripMinutes: 15,
    /** Reward per star when the visit goes well. */
    rewardPerStar: 25_000,
    moodEffect: 8,
  },
  fire: {
    chance: 0.12,
    stars: 2,
    minRooms: 6,
    /** Cost of calling the fire brigade. */
    extinguishCost: 10_000,
    /** Minutes until a burning room is lost. */
    burnMinutes: 120,
    /** Every this many minutes the fire may jump to a neighbouring room. */
    spreadEvery: 30,
    spreadChance: 0.35,
    /** With a security post: fires start this much less often, never spread and cost less to put out. */
    securityChanceFactor: 0.5,
    securityCostFactor: 0.5,
  },
  convention: {
    chance: 0.2,
    stars: 2,
    /** Visitor multiplier during the convention. */
    boost: 2.2,
    hours: [8, 20],
  },
  blackout: {
    chance: 0.08,
    stars: 1,
    minutes: 60,
  },
} as const;


/**
 * Goals shown to the player, worked through in order (a few at a time).
 * `type` says what is counted; `kind` narrows it to one room type; `reward` is paid when reached.
 */
export const GOALS = [
  { id: 'firstOffice', type: 'rented', kind: 'office', target: 1, reward: 10_000 },
  { id: 'firstHome', type: 'rented', kind: 'apartment', target: 2, reward: 15_000 },
  { id: 'height5', type: 'height', target: 5, reward: 20_000 },
  { id: 'pop50', type: 'population', target: 50, reward: 25_000 },
  { id: 'shops', type: 'rooms', kind: 'shop', target: 2, reward: 30_000 },
  { id: 'net20k', type: 'dailyNet', target: 20_000, reward: 30_000 },
  { id: 'parking', type: 'parking', target: 1, reward: 40_000 },
  { id: 'star3', type: 'stars', target: 3, reward: 60_000 },
  { id: 'hotel', type: 'rooms', kind: 'hotel', target: 6, reward: 50_000 },
  { id: 'height15', type: 'height', target: 15, reward: 80_000 },
  { id: 'liftMax', type: 'liftLevel', target: 2, reward: 50_000 },
  { id: 'vip', type: 'vipWins', target: 1, reward: 75_000 },
  { id: 'net100k', type: 'dailyNet', target: 100_000, reward: 100_000 },
  { id: 'star4', type: 'stars', target: 4, reward: 150_000 },
  { id: 'height30', type: 'height', target: 30, reward: 200_000 },
  { id: 'pop1000', type: 'population', target: 700, reward: 250_000 },
  { id: 'star5', type: 'stars', target: 5, reward: 500_000 },
] as const;

/** How many goals are shown at once. */
export const ACTIVE_GOALS = 3;

/** What a tenant can wish for. Every tenant has two wishes. */
export const WISHES = {
  /** Tower rating from which tenants may ask for this. */
  stars: { quiet: 1, view: 1, lift: 1, cheap: 1, food: 2, shop: 2, safe: 2, parking: 2 },
  /** Mood change every night for a wish that is met or missed. */
  met: 3,
  missed: -4,
  /** "View" needs at least this floor. */
  viewFloor: 5,
  /** "Fast lift" needs an average wait of at most this many minutes. */
  liftMinutes: 3,
  /** "Food" and "shop" need one within this many floors. */
  nearFloors: 8,
  /** A tenant complains out loud below this mood. */
  complainBelow: 45,
} as const;

export type Wish = keyof typeof WISHES.stars;
export const WISH_KINDS = Object.keys(WISHES.stars) as Wish[];

/** Questions from tenants that the player answers with yes or no. */
export const REQUESTS = {
  chancePerDay: 0.55,
  /** Minutes the player has to answer; no answer counts as no. */
  minutes: 600,
  repair: { cost: 4_000, yes: 14, no: -14 },
  discount: { yes: 15, no: -10 },
  party: { yes: 16, no: -8, neighbours: -7 },
  /** A tenant offers money for something the neighbours won't like. */
  advert: { pay: 8_000, yes: -10, no: 4 },
} as const;

export type RequestKind = 'repair' | 'discount' | 'party' | 'advert';
