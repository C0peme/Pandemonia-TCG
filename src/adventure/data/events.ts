/**
 * Events — the forest's copies of places from the lore, on '?' map nodes.
 *
 * Each event is a small tree. The first step is how you approach; a choice either resolves
 * at once or opens a second step, where you choose what to risk. A choice's outcome is a
 * list of plain effects the run reducer applies (run.ts `chooseEventOption`), or a CHANCE
 * whose odds are written on the button, because a hidden risk feels unfair.
 *
 * Events are drawn without putting them back: a run never meets the same one twice
 * (`RunState.eventsSeen`). A few set a mark (`RunState.flags`) that a later place reads,
 * such as the Oracles remembering a blackmail when you reach The All-Seeing.
 */
import type { RelicRarity } from '@adventure/data/relics';

/** Marks an event can leave for later places (read in run.ts and encounters.ts). */
export type RunFlag =
  /** Gambler's Cup paid out the best cup: the King's Executioner boss starts with 4 less health. */
  | 'cups-won'
  /** The Oracles were blackmailed: The All-Seeing boss starts with 6 more health. */
  | 'oracles-blackmailed'
  /** The lantern-bearer was given oil: the next rest heals to full. */
  | 'lantern-bearer'
  /** Noctua's raven was chased off: the next elite pays 30 more coins. */
  | 'raven-chased'
  /** The rotting grove was cut through: the next move may go to any place in the next row. */
  | 'cut-through'
  /** The cold steam works warmed you: the next fight starts under Scorched Ground. */
  | 'steam-warmed';

export type EventEffect =
  | { kind: 'coins'; amount: number } // + or −
  | { kind: 'hp'; amount: number } // heal (+) or damage (−), never below 1
  | { kind: 'maxHp'; amount: number } // + or −; current health moves with it
  | { kind: 'relic'; bands: RelicRarity[] }
  | { kind: 'card' } // a random reward card
  | { kind: 'deadWeight'; count: number } // junk cards into the deck
  | { kind: 'burnForBuff'; burn: number; attack: number; hp: number } // burn random cards, buff another
  | { kind: 'enhanceRandom'; attack: number; hp: number } // +X/+Y on a random unit or Foundation
  | { kind: 'toughRandom' } // Tough 1 for good on a random unit or Foundation
  | { kind: 'duplicateRandom' } // a random card becomes two
  | { kind: 'tradeForCards'; cardId: string; count: number } // a random card goes, these come
  | { kind: 'copyExtremes' } // a copy of your costliest unit and of your cheapest card
  | { kind: 'sellMostEnhanced' } // your most enhanced card goes
  | { kind: 'power' } // one of Copper Mech's powers, bound (if there is room)
  | { kind: 'infectOne' } // one more fight this act carries rogue Black Ichor
  | { kind: 'flag'; flag: RunFlag }
  | { kind: 'combat'; twistId?: string; copyId?: string; asTrial?: boolean } // fight here
  | { kind: 'shop' }; // Copper Mech's shop opens here

export interface EventChance {
  /** Shown on the button as "{win} in {of}". */
  win: number;
  of: number;
  onWin: EventEffect[];
  winText: string;
  onLose: EventEffect[];
  loseText: string;
}

export interface EventChoice {
  label: string;
  /** Coins spent to take this choice (also the affordability gate). */
  cost?: number;
  /** The deck must hold at least this many cards. */
  requiresDeck?: number;
  /** The deck must hold an enhanced card. */
  requiresEnhanced?: boolean;
  /** Plain effects, applied in order. */
  effects?: EventEffect[];
  /** Or a chance with its odds written on the button. */
  chance?: EventChance;
  /** Or a second step. */
  then?: EventStep;
  /** Result line shown once resolved (for a chance, its win or lose text). */
  result?: string;
}

export interface EventStep {
  body: string;
  choices: EventChoice[];
}

export interface AdventureEvent {
  id: string;
  title: string;
  icon: string;
  /** Whose place this is a copy of (flavour). */
  place: string;
  body: string;
  choices: EventChoice[];
}

const walk = (label = 'Walk on', result = 'You leave it behind.'): EventChoice => ({ label, effects: [], result });

export const EVENTS: AdventureEvent[] = [
  {
    id: 'gamblers-cup', title: "Gambler's Cup", icon: '🎲', place: 'The Clam Casino',
    body: 'Roots have grown into the shape of a card table, and a copy of the Ring Leader rattles three cups on it. "Fifty to play."',
    choices: [
      {
        label: 'Stake 50 coins', cost: 50,
        then: {
          body: 'He slides the cups around faster than the eye can follow. One pays double, one gives your stake back, one keeps it.',
          choices: [
            { label: 'Lift a cup', chance: { win: 1, of: 3, onWin: [{ kind: 'coins', amount: 100 }, { kind: 'flag', flag: 'cups-won' }], winText: 'Double! He tips his hats, and he will remember this.', onLose: [{ kind: 'coins', amount: 25 }], loseText: 'Not the best cup. He pays back half your stake.' } },
            { label: 'Ask for your stake back', effects: [{ kind: 'coins', amount: 50 }], result: 'He laughs and hands it back.' },
          ],
        },
      },
      walk(),
    ],
  },
  {
    id: 'cursed-hoard', title: 'Cursed Hoard', icon: '💀', place: 'A buried hoard',
    body: 'A pile of coins sits beneath a cracked idol, and something underneath it hums.',
    choices: [
      { label: 'Take the gold', effects: [{ kind: 'coins', amount: 100 }, { kind: 'deadWeight', count: 1 }], result: 'You scoop up 100 coins. A Dead Weight follows you into your deck.' },
      {
        label: 'Dig under the idol',
        then: {
          body: 'The idol cuts your hands as you dig. There is a charm below, if you keep going.',
          choices: [
            { label: 'Keep digging (lose 6 health)', effects: [{ kind: 'hp', amount: -6 }, { kind: 'relic', bands: ['rare'] }], result: 'You pull out a charm, bleeding.' },
            walk('Stop', 'You leave the idol alone.'),
          ],
        },
      },
    ],
  },
  {
    id: 'copied-duelist', title: 'A Copied Duelist', icon: '⚔', place: 'The Wandering Forest',
    body: 'A copy of a masked duelist raps its blade on a shield. Every unit it fights with strikes harder.',
    choices: [
      { label: 'Accept the duel', effects: [{ kind: 'combat', twistId: 'stampede', asTrial: true }], result: 'Steel meets steel.' },
      walk('Bow out', 'You give the duelist a wide berth.'),
    ],
  },
  {
    id: 'dragon-head', title: "Copper Mech's Dragon Head", icon: '🐉', place: 'The moss',
    body: 'A copper Dragon Head rises out of the moss and opens its jaw. "Make a wish," says a voice from far away.',
    choices: [
      {
        label: 'Make a wish',
        then: {
          body: 'The head waits for you to offer it somewhere to bite. Whatever it gives you, Copper Mech will want back.',
          choices: [
            { label: 'Offer your arm', effects: [{ kind: 'power' }], result: 'It bites. A Mark burns where its teeth went in, and a power comes with it.' },
            walk('Pull away', 'The head sinks back into the moss.'),
          ],
        },
      },
      walk('Refuse', 'You step around it.'),
    ],
  },
  {
    id: 'cleaths-forge', title: "Cleath's Forge", icon: '🔨', place: "Cleath's forge",
    body: 'A copy of the NICE blacksmith\'s forge, still hot. It wants steel to temper steel.',
    choices: [
      { label: 'Feed it two cards', requiresDeck: 4, effects: [{ kind: 'burnForBuff', burn: 2, attack: 1, hp: 1 }], result: 'Two cards melt away, and one comes out +1/+1.' },
      { label: 'Let it take one at random', requiresDeck: 3, effects: [{ kind: 'burnForBuff', burn: 1, attack: 2, hp: 2 }], result: 'The forge takes one card and gives another +2/+2.' },
      walk(),
    ],
  },
  {
    id: 'sylveus-seller', title: 'A Sylveus Street Seller', icon: '🧳', place: "Evernight's syndicates",
    body: 'A seller from Sylveus spreads a blanket of cards in a street that should not be here.',
    choices: [
      { label: 'Buy a card at half price', cost: 30, effects: [{ kind: 'card' }], result: 'You pay 30 and take a card.' },
      { label: 'Buy a sealed parcel', cost: 40, chance: { win: 2, of: 3, onWin: [{ kind: 'card' }, { kind: 'card' }], winText: 'Two good cards inside.', onLose: [{ kind: 'deadWeight', count: 1 }], loseText: 'The parcel holds a Dead Weight.' } },
      walk(),
    ],
  },
  {
    id: 'oracles-archive', title: "The Oracles' Archive", icon: '📜', place: 'The Oracles',
    body: "A copy of the Oracles' archive, and an archivist who knows too much about you.",
    choices: [
      { label: 'Read', effects: [{ kind: 'card' }], result: 'A page folds itself into a card.' },
      { label: 'Blackmail the archivist', effects: [{ kind: 'coins', amount: 90 }, { kind: 'flag', flag: 'oracles-blackmailed' }], result: 'He pays 90 coins. Screyera will hear of it, and The All-Seeing will be ready.' },
    ],
  },
  {
    id: 'kings-moats', title: "The King's Moats", icon: '💰', place: 'The King\'s moats',
    body: 'A gleam of gold through the trees: a copy of the King\'s moats, with coins at the bottom.',
    choices: [
      { label: 'Wade in for the gold', chance: { win: 2, of: 3, onWin: [{ kind: 'coins', amount: 60 }], winText: 'You come out with 60 coins.', onLose: [{ kind: 'coins', amount: 60 }, { kind: 'hp', amount: -5 }], loseText: 'Something bites (5 health), but you keep the 60 coins.' } },
      walk(),
    ],
  },
  {
    id: 'salt-church', title: 'A Church of Salt', icon: '🧂', place: "The Salt Mother's church",
    body: 'A church white as salt. The priests offer a blessing, or a ward for a tithe.',
    choices: [
      { label: 'Pray', effects: [{ kind: 'maxHp', amount: 4 }], result: 'Your maximum health rises by 4.' },
      { label: 'Pay the tithe', cost: 30, effects: [{ kind: 'toughRandom' }], result: 'One of your cards gains Tough 1 for good.' },
      walk(),
    ],
  },
  {
    id: 'empty-big-top', title: 'An Empty Big Top', icon: '🎪', place: 'The Mimic Carnival',
    body: 'A striped tent top over the trees, and three chests under it. Any chest might be a Mimic.',
    choices: [
      {
        label: 'Go in',
        then: {
          body: 'Two of the chests hold coins or a card. One of them is a Mimic, and Mimics pay double when beaten.',
          choices: [
            { label: 'Open the striped chest', chance: { win: 2, of: 3, onWin: [{ kind: 'coins', amount: 60 }], winText: '60 coins inside.', onLose: [{ kind: 'combat', copyId: 'mimic-chests' }], loseText: 'The chest opens its teeth.' } },
            { label: 'Open the plain chest', chance: { win: 2, of: 3, onWin: [{ kind: 'card' }], winText: 'A card inside.', onLose: [{ kind: 'combat', copyId: 'mimic-chests' }], loseText: 'The chest opens its teeth.' } },
          ],
        },
      },
      walk(),
    ],
  },
  {
    id: 'seed-shrine', title: "The Seed's Shrine", icon: '🌱', place: "Reshetec's Manna Seed",
    body: "Brass among the roots: the forest's unfinished copy of Reshetec's Manna Seed.",
    choices: [
      { label: 'Plant a card', effects: [{ kind: 'duplicateRandom' }], result: 'A card goes into the soil, and two come up.' },
      { label: 'Take the Unfinished Seed', effects: [{ kind: 'relic', bands: ['common', 'rare'] }, { kind: 'deadWeight', count: 1 }], result: 'You take a charm. A Dead Weight sprouts in your deck.' },
      walk(),
    ],
  },
  {
    id: 'clank-factory', title: 'A Clank Factory', icon: '⚙', place: "Mortanguton's factory",
    body: 'The bang of a press. Clanks come off the line, and the gate is open.',
    choices: [
      { label: 'Trade a card for two Clank Bees', requiresDeck: 3, effects: [{ kind: 'tradeForCards', cardId: 'craftbee', count: 2 }], result: 'A card goes into the press and two Clank Bees come out.' },
      { label: 'Sneak in for a blueprint', chance: { win: 1, of: 2, onWin: [{ kind: 'enhanceRandom', attack: 1, hp: 1 }], winText: 'One of your cards is rebuilt +1/+1.', onLose: [{ kind: 'combat', copyId: 'clank-factory' }], loseText: 'The alarm goes off.' } },
      walk(),
    ],
  },
  {
    id: 'black-shore', title: 'A Shore of Black Ichor', icon: '⬣', place: 'The Black Sea',
    body: 'A smell of warm tar. Black Ichor laps at the roots, and it is warm.',
    choices: [
      { label: 'Drink', effects: [{ kind: 'power' }, { kind: 'infectOne' }], result: 'A power settles in you, bound to Copper Mech. One more fight this act is infected.' },
      { label: 'Bottle it', effects: [{ kind: 'coins', amount: 50 }], result: 'A bottle of Ichor sells for 50 coins.' },
    ],
  },
  {
    id: 'stair-down', title: 'A Stair Going Down', icon: '🕳', place: 'Out of Bounds',
    body: 'A red glow from below: a stair down to Out of Bounds, where Copper Mech keeps his shop.',
    choices: [
      { label: 'Climb down (lose 8 health)', effects: [{ kind: 'hp', amount: -8 }, { kind: 'shop' }], result: 'His shop is open.' },
      walk('Stay up here', 'You keep to the forest.'),
    ],
  },
  {
    id: 'walrus', title: 'A Walrus That Pays', icon: '🦭', place: 'Walrenty',
    body: 'Coins jingle somewhere. A walrus wants your best work, and pays for it.',
    choices: [
      { label: 'Sell him your most enhanced card', requiresEnhanced: true, effects: [{ kind: 'sellMostEnhanced' }, { kind: 'coins', amount: 80 }], result: 'He pays 80 coins.' },
      { label: 'Haggle', requiresEnhanced: true, chance: { win: 1, of: 2, onWin: [{ kind: 'sellMostEnhanced' }, { kind: 'coins', amount: 120 }], winText: 'He pays 120.', onLose: [], loseText: 'He leaves without paying, and without the card.' } },
      walk(),
    ],
  },
  {
    id: 'rotting-grove', title: 'A Rotting Grove', icon: '🍂', place: 'Heartrot',
    body: 'The sweet smell of rot, and fruit that looks ripe.',
    choices: [
      { label: 'Eat the fruit', effects: [{ kind: 'hp', amount: 10 }, { kind: 'deadWeight', count: 1 }], result: 'You heal 10. A Dead Weight grows in your deck.' },
      { label: 'Cut through', effects: [{ kind: 'flag', flag: 'cut-through' }], result: 'Your next step can reach any place in the next row.' },
    ],
  },
  {
    id: 'cold-steam', title: 'A Cold Steam Works', icon: '♨', place: 'Ruinearia',
    body: 'A plume of cold steam, and a furnace that still burns.',
    choices: [
      { label: 'Warm up', effects: [{ kind: 'hp', amount: 8 }, { kind: 'flag', flag: 'steam-warmed' }], result: 'You heal 8. Your next fight starts under Scorched Ground.' },
      { label: 'Open the vents', effects: [{ kind: 'combat', twistId: 'scorched-ground', asTrial: true }], result: 'Steam pours out, and so does something else.' },
    ],
  },
  {
    id: 'lantern-bearer', title: 'A Lantern-Bearer', icon: '🏮', place: 'The Wandering Forest',
    body: 'A traveller whose lamp is dying. Without it, the forest will copy them by morning.',
    choices: [
      { label: 'Give them oil', cost: 30, effects: [{ kind: 'flag', flag: 'lantern-bearer' }], result: 'They thank you. Your next rest will heal you fully.' },
      { label: 'Take their oil', effects: [{ kind: 'relic', bands: ['common'] }], result: 'You take a charm from their pack. They will not come back.' },
    ],
  },
  {
    id: 'mirror-pool', title: 'The Mirror Pool', icon: '🪞', place: 'The Wandering Forest',
    body: 'The forest copies whoever stands here, never quite right.',
    choices: [
      { label: 'Look in', effects: [{ kind: 'copyExtremes' }], result: 'A copy of your best unit joins your deck, and so does a copy of your worst card.' },
      walk('Look away', 'You keep your reflection to yourself.'),
    ],
  },
  {
    id: 'noctua-raven', title: "Noctua's Raven", icon: '🐦‍⬛', place: "Noctua's Death Angel",
    body: 'A raven of the Death Angel watches you from a branch, holding something bright.',
    choices: [
      { label: 'Trade with it (lose 4 maximum health)', effects: [{ kind: 'maxHp', amount: -4 }, { kind: 'relic', bands: ['rare'] }], result: 'It takes some of your life and drops a charm.' },
      { label: 'Chase it off', effects: [{ kind: 'flag', flag: 'raven-chased' }], result: 'It flies ahead. The next elite will pay 30 more coins.' },
    ],
  },
];

const BY_ID = new Map(EVENTS.map((e) => [e.id, e]));
export const eventById = (id: string): AdventureEvent | undefined => BY_ID.get(id);

/**
 * Deterministic event pick for a node from its seed, skipping events already seen this
 * run. Falls back to any event once all twenty have been seen.
 */
export const eventForNode = (seed: number, seen: readonly string[] = []): AdventureEvent => {
  const fresh = EVENTS.filter((e) => !seen.includes(e.id));
  const pool = fresh.length ? fresh : EVENTS;
  return pool[Math.abs(seed) % pool.length]!;
};

/** The step a node is on, following the choices taken so far. */
export const eventStep = (event: AdventureEvent, path: readonly number[]): EventStep => {
  let step: EventStep = { body: event.body, choices: event.choices };
  for (const i of path) {
    const next = step.choices[i]?.then;
    if (!next) break;
    step = next;
  }
  return step;
};

/** "1 in 3" for a chance choice, for its button. */
export const oddsLabel = (c: EventChance): string => `${c.win} in ${c.of}`;
