// Matchroom: zeigt hinter der Überschrift "Players" die durchschnittliche Elo des Teams und in Klammern
// den Abstand zum anderen Team. In der Mitte neben "Server" steht, wie viel Elo man selbst gewinnen und verlieren kann,
// nach dem Match die echte Änderung.
// Beides kommt aus den Match-Daten, es ist also nur eine Abfrage pro Matchroom nötig.
// Immer an, ohne Schalter im Menü. Das Aussehen steht in teamelo.css.
// Nutzt die Helfer aus matchdata.js.

const ELO_CLASS = "convert-lobby-elo";

const GAIN_CLASS = "convert-lobby-elo-gain";

let eloUser = null, eloPoints = null;      // eigene Spieler-ID; { win, loss, rough } oder null
let eloMatch = null, eloTeams = [], eloBusy = false, eloTries = 0;

// Faceit nennt die Punkte vorher nicht. Sie lassen sich aber aus der Siegchance des Teams berechnen, die in den Match-Daten steht:
// Einsatz 50 Punkte, bei Premium-Matches 20 % mehr. Verglichen mit gespielten Matches (Dezember 2026).
// Ist der Abstand in der eigenen Party größer als 400 Elo, kürzt Faceit die Punkte. Die Regel nennt Faceit nicht,
// sie ist aus rund 200 gespielten Matches abgeleitet:
// - alle in der Party über 2000 Elo: nur der Gewinn wird kleiner
// - jemand mit höchstens 2000 Elo dabei: Gewinn und Verlust werden für die Spieler über 2000 kleiner
// - Spieler mit höchstens 2000 Elo selbst: keine Kürzung
const PARTY_LIMIT = 400, LEVEL_10 = 2001;
function partyFactors(player, roster) {
  const elos = roster.filter((p) => player.partyId && p.partyId === player.partyId).map((p) => Number(p.elo)).filter((elo) => elo > 0);
  const lowest = Math.min(...elos), over = (Math.max(...elos) - lowest - PARTY_LIMIT) / 1000;
  if (elos.length < 2 || over <= 0 || player.elo < LEVEL_10) return { win: 1, loss: 1, rough: false };
  const rough = over > 0.6;                // über 1000 Elo Abstand gab es kaum Matches zum Vergleichen
  if (lowest >= LEVEL_10) return { win: Math.max(0, 0.982 - 0.519 * over), loss: 1, rough };
  const factor = Math.max(0, 0.935 - 0.164 * over - 0.952 * over * over);
  return { win: factor, loss: factor, rough };
}

function readPoints(match, me) {
  if (!me || match.calculateElo === false) return null;
  const team = match.teams.find((t) => t.roster.some((p) => p.id === me));
  const chance = team && team.stats && team.stats.winProbability;
  if (!(chance > 0 && chance < 1)) return null;    // Zuschauer, oder die Siegchance fehlt (noch)
  const player = team.roster.find((p) => p.id === me);
  if (player.calibratingActive) return null;       // in den Einstufungsmatches gelten andere Punkte
  const stake = (match.tags || []).includes("premium") ? 60 : 50;
  const factor = partyFactors(player, team.roster);
  // Faceit rechnet genauer, als es die Siegchance anzeigt: 51 % sind meist etwas weniger, 49 % etwas mehr.
  // Darum ein kleines Stück Richtung 50 %, sonst landen halbe Punkte zu oft auf der falschen Seite.
  const exact = chance - 0.0025 * Math.sign(chance - 0.5);
  return {
    win: Math.max(1, Math.round(stake * (1 - exact) * factor.win)),
    loss: Math.max(1, Math.round(stake * exact * factor.loss)),
    rough: player.elo < LEVEL_10 || factor.rough    // hier liegt die Schätzung öfter mehr als 1 Punkt daneben
  };
}

// Die eigene Spieler-ID, einmal pro Laden der Seite
async function readEloUser() {
  if (eloUser || eloBusy || eloTries >= 5) return;
  eloBusy = true;
  eloTries++;
  try {
    const res = await fetch("/api/users/v1/sessions/me", { credentials: "include" });
    eloUser = res.ok ? ((await res.json()).payload || {}).id || null : null;
  } catch (e) { /* beim nächsten Versuch */ }
  if (eloUser) { eloBusy = false; eloMatch = null; checkTeamElo(); showSoon(); }
  else setTimeout(() => { eloBusy = false; checkTeamElo(); }, 3000);
}

// ---- Echte Änderung nach dem Match ----

// Faceit trägt sie kurz nach dem Spielende in die Statistik ein. Darum mit wachsenden Pausen nachsehen, dann aufgeben.
const REAL_STORE = "convertLobbyElo1";
const REAL_PAUSES = [10, 20, 30, 60, 60, 120, 120, 300];    // Sekunden
let realElo = new Map();                   // "<Spieler-ID>:<Matchroom>" -> Änderung, bleibt nach F5 erhalten
try { realElo = new Map(JSON.parse(sessionStorage.getItem(REAL_STORE) || "[]")); } catch (e) { /* neu anfangen */ }
let realRoom = null, realTries = 0, realBusy = false, realNext = 0;

const matchFinished = () => !!document.querySelector('[name="info"] [class*="Finished__Container"]');
const myRealElo = () => eloUser ? realElo.get(eloUser + ":" + roomId()) : undefined;

async function readRealElo() {
  const id = roomId();
  if (id !== realRoom) { realRoom = id; realTries = realNext = 0; }
  if (realBusy || realTries > REAL_PAUSES.length || Date.now() < realNext || myRealElo() !== undefined) return;
  if (!isCs2Room() || !matchFinished() || !eloMatch || !eloMatch.teams.some((t) => t.roster.some((p) => p.id === eloUser))) return;
  realBusy = true;
  const pause = REAL_PAUSES[realTries++] * 1000;
  try {
    const res = await fetch("/api/stats/v1/stats/time/users/" + eloUser + "/games/cs2?page=0&size=30&game_mode=5v5", { credentials: "include", cache: "no-store" });
    const matches = res.ok ? await res.json() : [];
    // Fehlt der Wert oder ist er 0, steht er noch nicht fest
    for (const m of Array.isArray(matches) ? matches : []) if (Number(m.elo_delta)) realElo.set(eloUser + ":" + m.matchId, Number(m.elo_delta));
    try { sessionStorage.setItem(REAL_STORE, JSON.stringify([...realElo].slice(-60))); } catch (e) { /* nur im Speicher */ }
  } catch (e) { /* nächster Versuch */ }
  realBusy = false;
  if (id !== roomId()) { checkTeamElo(); return; }    // inzwischen ein anderer Matchroom offen
  if (myRealElo() !== undefined) showPoints();
  else if (pause) { realNext = Date.now() + pause; setTimeout(checkTeamElo, pause + 50); }
}

// Für jedes Team { names, average }; average ist null, wenn Faceit keine Elo nennt
const readTeams = (match) => match.teams.map(({ roster }) => {
  const elos = roster.map((p) => Number(p.elo)).filter((elo) => elo > 0);
  return {
    names: new Set(roster.map((p) => p.nickname)),
    average: elos.length ? Math.round(elos.reduce((sum, elo) => sum + elo, 0) / elos.length) : null
  };
});

// Überschrift jeder Spielerliste und die Namen darunter
function findRosters() {
  const lists = new Map();
  findPlayerRows().forEach(({ box, nick }) => {
    const list = box.closest('[class*="Roster__Group"]');
    const title = list && list.querySelector(':scope > [class*="Roster__Title"]');
    if (title) lists.set(title, [...(lists.get(title) || []), nick]);
  });
  return [...lists].map(([title, nicks]) => ({ title, nicks }));
}

// Mittig in der Zeile mit "Server". Die Zeile steht als erste im mittleren Bereich, in jeder Sprache.
function showPoints() {
  const row = document.querySelector('[name="info"] [class*="Preferences__Container"] [class*="TitleWithStats__Container"]');
  const real = matchFinished() ? myRealElo() : undefined;
  const known = real !== undefined || eloPoints;
  document.querySelectorAll("." + GAIN_CLASS).forEach((line) => { if (!known || line.parentElement !== row) line.remove(); });
  if (!row || !known) return;
  const signed = (value) => (value > 0 ? "+" : "−") + Math.abs(value);
  const values = real !== undefined ? [real] : [eloPoints.win, -eloPoints.loss];
  const hint = real !== undefined ? "" : eloPoints.rough ? say("eloEstimate") : "(±1)";
  const text = values.map(signed).join(" / ") + " Elo" + hint;
  let line = row.querySelector("." + GAIN_CLASS);
  if (!line) {
    line = document.createElement("span");
    line.className = GAIN_CLASS;
    row.append(line);
  }
  const title = say(real !== undefined ? "eloReal" : eloPoints.rough ? "eloTitleRough" : "eloTitle");
  if (line.title !== title) line.title = title;
  if (line.textContent === text) return;
  line.replaceChildren(...values.flatMap((value, i) => {
    const number = document.createElement("b");
    number.dataset.kind = value > 0 ? "win" : "loss";
    number.textContent = signed(value);
    return i ? [" / ", number] : [number];
  }), " Elo");
  if (!hint) return;
  const note = document.createElement("small");
  note.textContent = hint;
  line.append(note);
}

function showTeamElo(rosters) {
  showPoints();
  rosters.forEach(({ title, nicks }) => {
    const team = eloTeams.find((t) => nicks.some((nick) => t.names.has(nick)));
    const other = eloTeams.length === 2 && eloTeams.find((t) => t !== team);
    let line = title.querySelector("." + ELO_CLASS);
    if (!team || team.average === null) { if (line) line.remove(); return; }
    const diff = other && other.average !== null ? team.average - other.average : null;
    const diffText = diff === null ? "" : "(" + (diff > 0 ? "+" : diff < 0 ? "−" : "") + Math.abs(diff) + ")";
    if (!line) {
      line = document.createElement("span");
      line.className = ELO_CLASS;
      title.append(line);
    }
    if (line.title !== say("teamElo")) line.title = say("teamElo");
    if (line.textContent === team.average + diffText) return;
    line.replaceChildren(String(team.average));
    if (!diffText) return;
    const gap = document.createElement("b");
    gap.textContent = diffText;
    line.append(gap);
  });
}

function checkTeamElo() {
  if (room.match !== eloMatch) {
    eloMatch = room.match;
    eloTeams = eloMatch ? readTeams(eloMatch) : [];
    eloPoints = eloMatch ? readPoints(eloMatch, eloUser) : null;
  }
  if (!roomId()) { showPoints(); return; }
  const rosters = findRosters();
  showTeamElo(rosters);
  if (eloUser) readRealElo();
  else readEloUser();
  // Elo und Siegchance kommen manchmal etwas später
  if (!eloMatch || !rosters.length) return;
  const mine = eloMatch.teams.find((t) => t.roster.some((p) => p.id === eloUser));
  if (eloTeams.some((t) => t.average === null) || (mine && !mine.stats.winProbability && eloMatch.calculateElo !== false)) loadMatch();
}

watchRoom(checkTeamElo);
