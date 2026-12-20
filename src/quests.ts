// The quest deck. "{target}" is replaced with a random other player when dealt.
// Level: 1 = easy, 2 = medium, 3 = hard. Points match the level, except secret tasks: they're harder
// and worth double (see SECRET_POINTS).
// Kinds: 'quest' = island side quest, 'kuya' = Big Brother-style task. The game itself is Kuya;
// the players are the island boys and island girls.

export type QuestKind = 'quest' | 'kuya';
export type Proof = 'photo' | 'video';

export interface QuestTemplate {
  id: string;
  text: string;
  level: 1 | 2 | 3;
  points: number;
  kind: QuestKind;
  /** Suggested proof. Any photo or video is accepted. */
  proof?: Proof;
  /** Secret tasks: keep them hidden until done. */
  secret?: boolean;
}

/** A quest's text, or its text plus the proof it asks for. */
type Entry = string | [text: string, proof: Proof];

// ── Island side quests ────────────────────────────────────────────────

const islandEasy: Entry[] = [
  'Take a group photo at the port the moment you land on Siquijor.',
  'Drink a fresh buko (young coconut) straight from the shell.',
  'Watch a sunset from any beach on the island.',
  'Eat a banana cue or kamote cue from a roadside stall.',
  'Photograph a carabao.',
  'Say "Salamat kaayo!" to a local and get a smile back.',
  'Ask "Pila ni?" (how much is this?) when you buy something.',
  'Take a group photo in front of a sari-sari store.',
  'Try a mango shake or a halo-halo.',
  'Photograph a tricycle or habal-habal with a funny name or sticker on it.',
  'Find a hermit crab and photograph it.',
  'Spot a tuko or a house lizard and get it on camera.',
  ['Take a jump shot on the beach.', 'photo'],
  'Find the clearest water on the island and photograph it.',
  'Buy a souvenir with "Siquijor" written on it.',
  'Photograph someone napping in a hammock.',
  'Order something you have never eaten before.',
  'Find a "love potion" bottle at a souvenir shop and pose with it.',
  'Photograph the group riding a tricycle, habal-habal or scooters.',
  'Spot a starfish in the shallows (look, don\'t take).',
  'Make friends with a local dog or cat. Photo proof.',
  'Dip your feet in the fish spa at the old balete tree in Lazi.',
  'Take a photo in front of Lazi Church or the Lazi Convent.',
  'Watch the sunset at Paliton Beach.',
  'Swim in the spring pool at Capilay Spring Park in San Juan.',
  'Explore the mangroves at Guiwanon Spring Park.',
  'Eat kinilaw (Visayan ceviche).',
  'Write SIQUIJOR in the sand, big enough to read in one photo.',
  ['Film {target} trying a food for the first time.', 'video'],
  'Take a photo of {target} asleep on a ride.',
];

const islandMedium: Entry[] = [
  ['Swing from the rope into the water at Cambugahay Falls.', 'video'],
  'Ride a bamboo raft at Cambugahay Falls.',
  ['Jump off the lower platform at Salagdoong Beach.', 'video'],
  'Snorkel at Tubod Marine Sanctuary and photograph a fish or coral.',
  'Take the stairs down to Kagusuan Beach and photograph the cove from the bottom.',
  'Go up Mt. Bandilaan, the highest point on the island.',
  ['See fireflies at night and try to get them on camera (good luck).', 'video'],
  'Ride (or drive) the full loop around the island in one day.',
  'Use three Bisaya phrases in one conversation with a local.',
  'Try tuba (coconut wine).',
  ['Film a slow-motion video of the group running into the sea.', 'video'],
  'Get a photo of the group with a local vendor or family (ask first).',
  'Swim at a waterfall other than Cambugahay, like Lugnason Falls.',
  ['Recreate a famous movie scene on the beach.', 'video'],
  'Haggle at the market and get a discount (be nice about it).',
  ['Film a 10-second travel vlog intro at a waterfall.', 'video'],
  'Order your whole meal at a carinderia in Bisaya only.',
  'Photograph the same spot by day and by night.',
  'Try paddleboarding or kayaking.',
  ['Find a barangay basketball court and sink a three-pointer.', 'video'],
  ['Sing a full song at a videoke.', 'video'],
  ['Get the whole group mid-air in one jump shot.', 'photo'],
  'Wake up for the sunrise. The photo must show the time.',
  'Take a candid photo of {target} that they will want as their profile picture.',
  'Take a forced-perspective photo of {target} holding up a church or a palm tree.',
  'Bury {target} in the sand (with their consent). Photo proof.',
  ['Get {target} to do a slow-motion hair flip on the beach.', 'video'],
  'Wear matching outfits with {target} for a whole day.',
];

const islandHard: Entry[] = [
  ['Jump off the highest platform at Salagdoong Beach.', 'video'],
  ['Make the most dramatic jump of the trip at Cambugahay Falls.', 'video'],
  'Visit all six towns in one day: Siquijor, Larena, Enrique Villanueva, Maria, Lazi and San Juan. Photo of each town sign.',
  ['Get a local to teach you a Bisaya song, then sing it back to them.', 'video'],
  'Spot a sea turtle while snorkeling.',
  ['Score 90 or higher at videoke.', 'video'],
  ['Eat a balut.', 'video'],
  ['Join a pickup basketball game with locals.', 'video'],
  'Help a local fisherman pull in a net, or catch a fish yourself.',
  'Get invited to a local fiesta, birthday or videoke session.',
  ['Ask a local about the island\'s healers and record what they tell you (ask permission first).', 'video'],
  'Watch the sunrise from the top of Mt. Bandilaan.',
  ['Open a coconut with a bolo, with a local showing you how.', 'video'],
  ['Teach {target} a Bisaya phrase and film them using it on a local.', 'video'],
];

// ── Kuya's tasks (Big Brother-style) ──────────────────────────────────

const kuyaEasy: Entry[] = [
  ['Confession room: rate the trip so far out of 10, and say why.', 'video'],
  ['Confession room: who has been the best travel buddy today?', 'video'],
  ['Confession room: confess the most embarrassing thing that happened to you on this trip.', 'video'],
  ['Confession room: what was your first impression of {target}?', 'video'],
  ['Confession room: predict who will win this game, and why.', 'video'],
  'Kuya wants a group photo with everyone in the same pose.',
  'Kuya\'s task: get the group through one meal with no phones on the table. Photo of the phone pile.',
  'Kuya\'s task: make breakfast or coffee for at least two islanders.',
];

const kuyaMedium: Entry[] = [
  ['Kuya\'s task: choreograph a 15-second dance with two or more islanders and perform it on the beach.', 'video'],
  ['Kuya\'s task: film a teleserye scene. Fake slap optional, crying mandatory.', 'video'],
  ['Kuya\'s task: give a dramatic eviction speech, as if you are leaving the house tonight.', 'video'],
  ['Confession room: nominate one islander for eviction and explain why (keep it funny).', 'video'],
  ['Kuya\'s task: get the whole group singing the chorus of an OPM song together.', 'video'],
  ['Kuya\'s task: interview three islanders like a TV host doing a Big Night recap.', 'video'],
  ['Kuya\'s task: tell an aswang story by flashlight after dark.', 'video'],
  'Kuya\'s task: plan and lead the group\'s next meal or outing. Photo of the result.',
  ['Kuya\'s task: make a 30-second ad selling Siquijor to tourists.', 'video'],
  ['Kuya\'s task: keep the whole group silent for 5 minutes during a ride or meal. Film the end.', 'video'],
];

const kuyaHard: Entry[] = [
  ['Kuya\'s task: perform a full videoke song with at least one choreographed backup dancer.', 'video'],
  ['Kuya\'s task: produce a 1-minute "day in the life of the islanders" vlog.', 'video'],
  'Kuya\'s task: cook a dish for the group with ingredients from a local market.',
  ['Kuya\'s task: host a Big Night awards ceremony with at least three made-up awards.', 'video'],
  ['Kuya\'s task: run a mini beach olympics with at least three events.', 'video'],
];

const secretEasy: Entry[] = [
  'Secret task: slip "Isla del Fuego" into conversation five times in one hour without anyone asking why.',
  'Secret task: swap {target}\'s slippers with someone else\'s and keep a straight face until they figure it out.',
  'Secret task: get five islanders to say "Kuya" in one day without them knowing why.',
];

const secretMedium: Entry[] = [
  ['Secret task: convince the whole group you lost your phone, keep it going for 10 minutes, then reveal it. Film the reveal.', 'video'],
  'Secret task: get {target} to give you a piggyback ride for at least 20 meters without saying it\'s a task.',
  'Secret task: convince an islander you speak a language you don\'t, and keep it up for three whole minutes.',
  ['Secret task: get the whole group to pose the exact same way in a photo without telling anyone why.', 'photo'],
  'Secret task: get three different islanders to buy you something today without ever asking for it.',
  ['Secret task: start a slow clap at dinner and get everyone at the table to join.', 'video'],
];

const secretHard: Entry[] = [
  'Secret task: invent a fake Siquijor legend and get two islanders to retell it to someone else.',
  'Secret task: get a selfie with every islander in one day without anyone realizing it\'s a task.',
];

// ── Silly pack: more Kuya's tasks and secret tasks ───────────────────

const sillyEasy: Entry[] = [
  ['Kuya\'s task: speak full conyo for 15 minutes. "Let\'s make kain na, I\'m so gutom na."', 'video'],
  'Kuya\'s task: end every sentence with "charot" for 10 minutes.',
  ['Kuya\'s task: do your best Kuya voice and make a dramatic announcement to the group.', 'video'],
  ['Kuya\'s task: wear your shirt inside out until dinner.', 'photo'],
  ['Kuya\'s task: narrate a group meal like a nature documentary for one minute.', 'video'],
  'Kuya\'s task: answer every question with "Opo, Kuya" for 15 minutes.',
  ['Kuya\'s task: wear sunglasses at night and dodge imaginary paparazzi.', 'video'],
  ['Kuya\'s task: walk sideways like a crab for 20 meters on the beach.', 'video'],
  ['Kuya\'s task: hug the nearest tree and tell it your problems for a full minute.', 'video'],
  ['Kuya\'s task: get "KUYA" written on your arm in pen and keep it all day.', 'photo'],
  ['Confession room: confess your most kadiri food habit.', 'video'],
  ['Confession room: reveal your celebrity crush and act out meeting them.', 'video'],
  ['Confession room: do a full teleserye cry about running out of sunscreen.', 'video'],
  'Kuya\'s task: let the group choose your next drink or snack. No complaining.',
];

const sillyMedium: Entry[] = [
  ['Kuya\'s task: do a beauty-queen runway walk down the beach, pageant wave included.', 'video'],
  ['Kuya\'s task: answer this pageant question with full drama: "What is the true essence of being an islander?"', 'video'],
  ['Kuya\'s task: report live on what the group is doing, like a primetime news field reporter, for one minute.', 'video'],
  ['Kuya\'s task: do an OPM novelty dance (Otso-Otso, Spaghetti, Boom Tarat) in front of the group.', 'video'],
  ['Kuya\'s task: dance the budots with {target}.', 'video'],
  ['Kuya\'s task: sell a rock to an islander for at least ₱20 with a full sales pitch.', 'video'],
  ['Kuya\'s task: build a sandcastle and give a 30-second real-estate tour of it.', 'video'],
  ['Kuya\'s task: hold a dramatic funeral for an empty buko, eulogy included.', 'video'],
  ['Kuya\'s task: read a restaurant menu out loud like a love poem.', 'video'],
  ['Kuya\'s task: let {target} style your hair, and keep it for the rest of the day.', 'photo'],
  'Kuya\'s task: be {target}\'s alalay for one hour. Carry their stuff and call them "Boss".',
  ['Kuya\'s task: wear a banana-leaf or coconut-shell hat for an hour.', 'photo'],
  ['Kuya\'s task: do your best impression of {target}, in front of them.', 'video'],
  ['Kuya\'s task: pretend an engkanto possessed you for 30 seconds, then snap out of it.', 'video'],
  ['Kuya\'s task: get three islanders to strike a boy-band pose and harmonize one line.', 'video'],
];

const sillyHard: Entry[] = [
  ['Kuya\'s task: do 3 minutes of solo Zumba on the beach, full energy.', 'video'],
  ['Kuya\'s task: greet every islander with "Magandang gabi, bayan!" in a newscaster voice for a whole evening.', 'video'],
  ['Kuya\'s task: serenade {target} with a full love song, on one knee.', 'video'],
  ['Kuya\'s task: wear a sheet mask in public for 15 minutes like it\'s totally normal.', 'photo'],
  ['Kuya\'s task: perform a 1-minute stand-up comedy set about the trip.', 'video'],
];

const sillySecretEasy: Entry[] = [
  'Secret task: hum the same song all day until two different islanders ask you to stop.',
  'Secret task: answer "Present!" every time someone says your name, for a whole day, without explaining why.',
  'Secret task: get five islanders to high-five you within ten minutes without saying why.',
];

const sillySecretMedium: Entry[] = [
  ['Secret task: fake a phone call from Kuya in front of everyone and keep it going for a full minute. "Opo… opo… sige po, Kuya."', 'video'],
  'Secret task: convince two islanders you saw a white lady at the resort last night, and get one of them to tell someone else.',
  ['Secret task: get three islanders to sing a fast-food jingle together.', 'video'],
  'Secret task: move {target}\'s drink a little farther every time they look away, at least five times, before they notice.',
];

const sillySecretHard: Entry[] = [
  'Secret task: convince the group a celebrity is staying at your resort, and get at least two people to go look.',
  ['Secret task: get three different islanders to say "Kuya, sorry po" on camera without telling them why.', 'video'],
];

/** Skipping a quest costs a selfie video saying sorry to Kuya. The app suggests one of these. */
export const SORRY_LINES = [
  'Kuya, sorry po. Mahina akong nilalang.',
  'Sorry Kuya, di ko talaga kaya.',
  'Kuya, patawarin mo ako. Duwag ako.',
  'Kuya, sorry. Pabigat ako sa isla.',
  'Pasensya na Kuya, hanggang dito na lang ako.',
  'Kuya, I\'m sorry. I am a weak, weak islander.',
  'Kuya, sorry. Hindi ako karapat-dapat sa isla mo.',
  'Kuya, nagmamakaawa ako. Huwag mo akong i-evict.',
];

/** Points for a secret task, by level: double a regular quest's, because they're harder. */
export const SECRET_POINTS: Record<1 | 2 | 3, number> = { 1: 2, 2: 4, 3: 6 };

/** Chance of each difficulty when a quest is dealt. */
export const DIFFICULTY_ODDS: Record<1 | 2 | 3, number> = { 1: 0.5, 2: 0.35, 3: 0.15 };

/**
 * Kuya's tasks aren't in the regular hand. Kuya deals each islander one at these hours every day
 * the island is open (Manila time, earliest first), whether or not their app is open.
 */
export const KUYA_DROP_HOURS = [10, 15, 20];

/**
 * Hours to finish a Kuya's task, counted from the drop time, by difficulty. The clock runs day and
 * night. When it runs out, the card stays until the player clears it with a sorry video.
 * Side quests and secret tasks have no time limit.
 */
export const KUYA_HOURS: Record<1 | 2 | 3, number> = { 1: 2, 2: 4, 3: 8 };

let n = 0;
const make = (entries: Entry[], level: 1 | 2 | 3, kind: QuestKind, secret = false): QuestTemplate[] =>
  entries.map((e) => {
    const [text, proof] = typeof e === 'string' ? [e, undefined] : e;
    const points = secret ? SECRET_POINTS[level] : level;
    return { id: `q${++n}`, text, level, points, kind, ...(proof && { proof }), ...(secret && { secret }) };
  });

// Append new packs at the end so existing quest ids stay stable.
export const QUESTS: QuestTemplate[] = [
  ...make(islandEasy, 1, 'quest'),
  ...make(islandMedium, 2, 'quest'),
  ...make(islandHard, 3, 'quest'),
  ...make(kuyaEasy, 1, 'kuya'),
  ...make(kuyaMedium, 2, 'kuya'),
  ...make(kuyaHard, 3, 'kuya'),
  ...make(secretEasy, 1, 'kuya', true),
  ...make(secretMedium, 2, 'kuya', true),
  ...make(secretHard, 3, 'kuya', true),
  ...make(sillyEasy, 1, 'kuya'),
  ...make(sillyMedium, 2, 'kuya'),
  ...make(sillyHard, 3, 'kuya'),
  ...make(sillySecretEasy, 1, 'kuya', true),
  ...make(sillySecretMedium, 2, 'kuya', true),
  ...make(sillySecretHard, 3, 'kuya', true),
];
