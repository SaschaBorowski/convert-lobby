// Matchroom: lädt alles, was die Anzeigen brauchen, einmal und für alle gemeinsam: Match-Daten, letzte Matches,
// Gesamtmatches und Land jedes Spielers. Startet als einzige Datei schon, bevor Faceit die Seite aufbaut (document_start),
// damit die Werte zusammen mit den Spielern erscheinen. Nach F5 kommen sie sofort aus dem Speicher dieses Tabs.
// Die Anzeigen melden sich mit watchRoom an und werden aufgerufen, sobald sich Spieler, Maps, Daten oder Schalter ändern.

const roomId = () => (location.pathname.match(/\/room\/([\w-]+)/) || [])[1] || null;
const isCs2Room = () => /\/cs2\/room\//i.test(location.pathname);

const DATA_STORE = "convertLobbyData2";
const DATA_TIME = { last: 10 * 60 * 1000, mine: 10 * 60 * 1000, older: 10 * 60 * 1000, total: 10 * 60 * 1000, country: 24 * 60 * 60 * 1000 };    // so lange gilt ein Wert
const LOAD_TRIES = 3;
const OLDER_PAGES = 2;                    // mehr nicht, sonst bremst Faceit
const MATCH_TRIES = 30;                    // pro Matchroom, danach nicht mehr fragen

let storedMatches = [], playerData = new Map();    // [[Matchroom, Match]]; "last:<Spieler-ID>" -> { value, time }
try {
  const saved = JSON.parse(sessionStorage.getItem(DATA_STORE) || "{}");
  storedMatches = saved.matches || [];
  playerData = new Map(saved.players || []);
} catch (e) { /* neu anfangen */ }

let storeTimer = 0;
function storeData() {
  if (storeTimer) return;
  storeTimer = setTimeout(() => {
    storeTimer = 0;
    try {
      sessionStorage.setItem(DATA_STORE, JSON.stringify({ matches: storedMatches.slice(-3), players: [...playerData].slice(-150) }));
    } catch (e) { /* nur im Speicher */ }
  }, 200);
}

// ---- Schalter im Menü am Symbol unter "Overlay" ----

// Alle an, wenn nichts gespeichert ist. Bis der gespeicherte Stand da ist, gelten sie als aus, damit nichts kurz aufblitzt.
const switches = { playerFlags: false, totalMatches: false, avgKills: false, avgDamage: false, playedWith: false, winRateHover: false, winRateList: false };

function setSwitches(saved) {
  Object.assign(switches, saved);
  loadPlayers();
  runChecks();
}

// ---- Match-Daten ----

let room = { id: null, match: null, ids: new Map(), busy: false, tries: 0, pause: 0, timer: 0 };

// Nur das, was die Anzeigen brauchen, im Aufbau von Faceit
const slimMatch = (match) => ({
  calculateElo: match.calculateElo,
  tags: match.tags,
  teams: Object.values(match.teams || {}).map((t) => ({
    name: t.name,
    stats: { winProbability: (t.stats || {}).winProbability },
    roster: (t.roster || []).map((p) => ({ id: p.id, nickname: p.nickname, elo: p.elo, partyId: p.partyId, calibratingActive: p.calibratingActive }))
  }))
});

function setMatch(match) {
  room.match = match;
  room.ids = new Map(match.teams.flatMap((t) => t.roster).map((p) => [p.nickname, p.id]));
}

const playerId = (nick) => room.ids.get(nick);

// Fragt die Match-Daten neu ab, aber nie doppelt und höchstens alle paar Sekunden
async function loadMatch() {
  const now = room;
  if (!now.id || now.busy || now.timer || now.tries >= MATCH_TRIES) return;
  const wait = now.pause - Date.now();
  if (wait > 0) { now.timer = setTimeout(() => { now.timer = 0; if (now === room) loadMatch(); }, wait); return; }
  now.busy = true;
  now.tries++;
  let match = null;
  try {
    const res = await fetch("/api/match/v2/match/" + now.id, { credentials: "include", cache: "no-store" });
    if (res.ok) match = slimMatch((await res.json()).payload || {});
  } catch (e) { /* unten neu versuchen */ }
  now.busy = false;
  if (now !== room) return;                // inzwischen ein anderer Matchroom offen
  if (match && match.teams.length) {
    now.pause = Date.now() + Math.min(3000 * 1.4 ** (now.tries - 1), 60000);    // immer seltener
    setMatch(match);
    storedMatches = [...storedMatches.filter(([id]) => id !== now.id), [now.id, match]];
    storeData();
    loadPlayers();
    runChecks();
  } else {
    now.pause = Date.now() + Math.min(250 * 2 ** now.tries, 10000);    // 0,5 s, 1 s, 2 s …
    loadMatch();
  }
}

// ---- Werte der Spieler ----

// 30 Matches (5v5), neueste zuerst: Seite 0 sind die letzten 30, Seite 1 die 30 davor.
// Faceit erlaubt 40 Abfragen in 10 Sekunden und beantwortet sie nur mit size=30.
async function readMatches(id, page) {
  const res = await fetch("/api/stats/v1/stats/time/users/" + id + "/games/cs2?page=" + page + "&size=30&game_mode=5v5", { credentials: "include" });
  const matches = res.ok ? await res.json() : null;
  if (!Array.isArray(matches)) throw new Error("Statistik, Antwort " + res.status);
  return matches.slice(0, 30);
}
// Welches Match, in welchem Team und wann
const matchKey = (m) => ({ match: m.matchId, round: m.matchRound, team: m.teamId, date: m.date });

const LOADERS = {
  // Die letzten 30 Matches. Faceits Feldnummern: i1 = Map, i6 = Kills, i10 = gewonnen, i12 = gespielte Runden, i20 = Schaden
  last: async (id) => (await readMatches(id, 0)).map((m) => ({ i1: m.i1, i6: m.i6, i10: m.i10, i12: m.i12, i20: m.i20, ...matchKey(m) })),
  // Die eigenen Matches davor (playedwith.js)
  mine: async (id) => (await readMatches(id, 1)).map((m) => ({ i1: m.i1, i10: m.i10, ...matchKey(m) })),
  // Ältere Matches eines Spielers, so weit zurück wie nötig (playedwith.js)
  older: async (id) => {
    const found = [];
    for (let page = 1; page <= OLDER_PAGES; page++) {
      const matches = await readMatches(id, page);
      found.push(...matches.map(matchKey));
      if (matches.length < 30 || matches[29].date <= oldestMine()) break;
    }
    return found;
  },
  // Anzahl aller Matches, leer ohne Statistik. Faceits Feldnummer: m1 = Matches
  total: async (id) => {
    const res = await fetch("/api/stats/v1/stats/users/" + id + "/games/cs2", { credentials: "include" });
    if (res.status === 404) return "";
    if (!res.ok) throw new Error("Statistik, Antwort " + res.status);
    const count = String(((await res.json()).lifetime || {}).m1 || "");
    return /^\d+$/.test(count) ? count : "";
  },
  // Ländercode wie "de", leer wenn keiner eingestellt ist
  country: async (id) => {
    const res = await fetch("/api/users/v1/users/" + id, { credentials: "include" });
    if (!res.ok) throw new Error("Profil, Antwort " + res.status);
    const code = String(((await res.json()).payload || {}).country || "").toLowerCase();
    return /^[a-z]{2}$/.test(code) ? code : "";
  }
};

const loading = new Map();                 // "last:<Spieler-ID>" -> Anzahl der Versuche, nur solange der Wert fehlt

// undefined, solange der Wert fehlt. Ein alter Wert bleibt stehen, bis beim nächsten Laden der neue da ist.
const playerValue = (kind, id) => (playerData.get(kind + ":" + id) || {}).value;
// Mehrmals versucht und nicht bekommen
const playerFailed = (kind, id) => playerValue(kind, id) === undefined && loading.get(kind + ":" + id) >= LOAD_TRIES;

async function loadPlayer(kind, id) {
  const key = kind + ":" + id, now = room;
  const known = playerData.get(key);
  if (loading.has(key) || (known && Date.now() - known.time < DATA_TIME[kind])) return;
  for (let tries = 0; tries < LOAD_TRIES; tries++) {
    loading.set(key, tries);
    if (tries) await new Promise((done) => setTimeout(done, tries * 1500));
    if (now !== room) { loading.delete(key); loadPlayers(); return; }    // anderer Matchroom: nur laden, was dort gebraucht wird
    try {
      const value = await LOADERS[kind](id);
      loading.delete(key);
      playerData.delete(key);
      playerData.set(key, { value, time: Date.now() });
      storeData();
      showSoon();
      return;
    } catch (e) { /* nächster Versuch */ }
  }
  loading.set(key, LOAD_TRIES);
  showSoon();
}

// Fragt nur ab, was eine eingeschaltete Anzeige braucht
function loadPlayers() {
  const kinds = switches.playerFlags ? ["country"] : [];
  if (isCs2Room()) {
    if (switches.avgKills || switches.avgDamage || switches.winRateHover || switches.winRateList || switches.playedWith) kinds.push("last");
    if (switches.totalMatches) kinds.push("total");
  }
  for (const kind of kinds) for (const id of room.ids.values()) loadPlayer(kind, id);
}

// ---- Anzeigen aufrufen ----

const CHECK_PAUSE = 500;                   // höchstens so oft, wenn sich nur Nebensachen auf der Seite ändern
const LOOK_PAUSE = 50;                     // so oft nachsehen, ob neue Spieler oder Maps da sind
const checks = [];
let shownRows = [], lookTime = 0, checkTime = 0, checkTimer = 0, checkDue = 0, showTimer = 0;

function watchRoom(check) {
  checks.push(check);
  check();
}

// Beim Öffnen oder Wechseln des Matchrooms sofort laden
function followRoom() {
  const id = roomId();
  if (id === room.id) return;
  clearTimeout(room.timer);
  room = { id, match: null, ids: new Map(), busy: false, tries: 0, pause: 0, timer: 0 };
  for (const [key, tries] of loading) if (tries >= LOAD_TRIES) loading.delete(key);    // neuer Matchroom, neuer Versuch
  const known = storedMatches.find(([stored]) => stored === id);
  if (known) { setMatch(known[1]); loadPlayers(); }    // sofort zeigen, der neue Stand kommt gleich hinterher
  loadMatch();
  showSoon();                              // auch beim Verlassen: Die Anzeigen müssen ihre Fenster schließen
}

function runChecks() {
  followRoom();
  checkTime = lookTime = Date.now();
  shownRows = roomParts();
  for (const check of checks) {
    try { check(); } catch (e) { /* die anderen Anzeigen laufen weiter */ }
  }
  // Unbekannter Name: ein Spieler wurde ersetzt
  if (room.match && findPlayerRows().some(({ nick }) => !playerId(nick))) loadMatch();
}

// Antworten kommen fast gleichzeitig, darum gesammelt zeigen
function showSoon() {
  if (!showTimer) showTimer = setTimeout(() => { showTimer = 0; runChecks(); }, 20);
}

function findPlayerRows() {
  return [...document.querySelectorAll('[class*="ListContentPlayer__Body"] [class*="NamesContainer"]')]
    .map((box) => ({ box, nick: ((box.querySelector('[class*="Nickname__Name"]') || {}).textContent || "").trim() }))
    .filter((row) => row.nick);
}

// Alles, woran die Anzeigen hängen: Spieler, Maps und die Zeilen in der Mitte
const roomParts = () => [
  ...findPlayerRows().flatMap(({ box, nick }) => [box, nick]),
  ...document.querySelectorAll('[name="info"] [class*="styles__Name-"], [name="info"] [class*="TitleWithStats__Container"]')
];

function look() {
  if (roomId() === room.id) {
    lookTime = Date.now();
    const parts = roomParts();
    if (parts.length === shownRows.length && parts.every((part, i) => part === shownRows[i])) return false;
  }
  runChecks();
  return true;
}

function checkLater(wait) {
  const due = Date.now() + Math.max(0, wait);
  if (checkTimer && checkDue <= due) return;
  clearTimeout(checkTimer);
  checkDue = due;
  checkTimer = setTimeout(() => {
    checkTimer = 0;
    if (Date.now() - checkTime >= CHECK_PAUSE) runChecks();
    else if (!look()) checkLater(CHECK_PAUSE - (Date.now() - checkTime));
  }, Math.max(0, wait));
}

// Der Beobachter läuft, bevor der Browser zeichnet: Neue Spieler erscheinen also gleich mit ihren Werten.
new MutationObserver(() => {
  if (!roomId() && !room.id) return;
  const wait = LOOK_PAUSE - (Date.now() - lookTime);
  if (wait > 0) checkLater(wait);
  else if (!look()) checkLater(CHECK_PAUSE - (Date.now() - checkTime));
}).observe(document, { childList: true, subtree: true, characterData: true });

// Seitenwechsel innerhalb von Faceit bemerken, noch bevor sich die Seite ändert
if (window.navigation) navigation.addEventListener("currententrychange", followRoom);
followRoom();

chrome.storage.local.get(Object.keys(switches)).then((saved) =>
  setSwitches(Object.fromEntries(Object.keys(switches).map((key) => [key, saved[key] !== false]))));
chrome.storage.onChanged.addListener((changes, area) => {
  const keys = area === "local" ? Object.keys(switches).filter((key) => changes[key]) : [];
  if (keys.length) setSwitches(Object.fromEntries(keys.map((key) => [key, changes[key].newValue !== false])));
});
