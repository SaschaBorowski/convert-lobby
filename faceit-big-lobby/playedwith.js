// Matchroom: ein kleines Zeichen neben dem Level markiert Spieler aus den eigenen letzten 50 Matches (CS2, 5v5), egal ob im selben Team
// oder als Gegner. Rechts daneben steht, wie viele Matches das waren.
// Fährt man mit der Maus darüber, zeigt ein Fenster diese Matches: Map, Tag, mit oder gegen den Spieler, gewonnen oder verloren.
// Abschaltbar im Menü am Symbol unter "Overlay > Player". Das Aussehen steht in playedwith.css.
// Es gibt keine Abfrage pro Match: Verglichen werden die Match-Listen, die auch für Avg. Kills geladen werden. Reichen sie nicht
// so weit zurück wie die eigenen 50 Matches, kommen bis zu zwei Abfragen pro Spieler dazu.
// Nutzt die Helfer aus matchdata.js, avgkills.js, winrate.js und teamelo.js (eigene Spieler-ID).

const MATE_CLASS = "convert-lobby-mate";
const LEAVER_ELO_CLASS = "convert-lobby-leaver-elo";
const MATE_MATCHES = 50;                   // so viele eigene Matches zählen
const MATE_ROWS = 10;                      // so viele stehen im Fenster, der Rest als Anzahl darunter
const MATE_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.6" cy="5" r="2.4"/><path d="M1.2 13.2c0-2.6 1.8-4.2 4.4-4.2s4.4 1.6 4.4 4.2"/><path d="M10.4 2.8a2.4 2.4 0 0 1 0 4.4M12 9.4c1.8.5 2.8 1.9 2.8 3.8"/></svg>';

let mateRoom = null, mateMark = null, mateBox = null;    // offenes Fenster und das Zeichen, zu dem es gehört

// Die eigenen letzten 50 Matches, null solange sie fehlen
function myMatches() {
  const last = eloUser && playerValue("last", eloUser);
  if (!last) return null;
  if (last.length < 30) return last;
  const before = playerValue("mine", eloUser);
  if (!before) return playerFailed("mine", eloUser) ? last : null;
  const known = new Set(last.map(sameMatch));    // zwischen den beiden Abfragen kann ein Match dazugekommen sein
  return [...last, ...before.filter((m) => !known.has(sameMatch(m)))].slice(0, MATE_MATCHES);
}
const sameMatch = (m) => m.match + ":" + m.round;
function oldestMine() {
  const mine = myMatches();
  return mine && mine.length ? mine[mine.length - 1].date : Infinity;
}

// Holt nur, was fehlt. Jede Liste wird einmal geladen, darum kümmert sich loadPlayer.
function loadMates() {
  if (!eloUser) return;
  loadPlayer("last", eloUser);             // fehlt sonst, wenn man nur zuschaut
  const last = playerValue("last", eloUser);
  if (last && last.length === 30) loadPlayer("mine", eloUser);
  if (!myMatches()) return;
  for (const id of room.ids.values()) {
    const list = id !== eloUser && playerValue("last", id);
    if (list && list.length === 30 && list[29].date > oldestMine()) loadPlayer("older", id);
  }
}

// Die Matches mit und gegen diesen Spieler, neueste zuerst: { map, date, won, mate }. Das Match dieses Matchrooms zählt nicht mit.
function matchesWith(id) {
  const mine = id && id !== eloUser && myMatches();
  if (!mine) return [];
  const teams = new Map([...(playerValue("last", id) || []), ...(playerValue("older", id) || [])].map((m) => [sameMatch(m), m.team]));
  return mine.filter((m) => m.match !== room.id && teams.has(sameMatch(m)))
    .map((m) => ({ map: m.i1, date: m.date, won: String(m.i10) === "1", mate: teams.get(sameMatch(m)) === m.team }));
}

// Mittig in die freie Spalte neben dem Level, siehe playedwith.css
function placeMark(body, mark) {
  const slot = body.querySelector('[class*="EndSlotContainer"]');
  if (!slot || !slot.offsetWidth) return;
  const column = parseFloat(getComputedStyle(slot).gridTemplateColumns) || 0;    // 44px, mit "Aussteiger" breiter. Das Zeichen steht überall am rechten Rand
  const left = Math.round(slot.getBoundingClientRect().left - body.getBoundingClientRect().left + column - 22) + "px";
  if (mark.style.left !== left) mark.style.left = left;
}

// Statt der Elo zeigt Faceit bei Aussteigern nur das Wort. Die Elo steht in den Match-Daten, also selbst unter das Level setzen.
function showLeaverElo() {
  findPlayerRows().forEach(({ box, nick }) => {
    const slot = box.closest('[class*="ListContentPlayer__Holder"]').querySelector('[class*="EndSlotContainer"]');
    if (!slot) return;
    let line = slot.querySelector(":scope > ." + LEAVER_ELO_CLASS);
    const missing = slot.querySelector(':scope > [class*="Tag__"]') && !slot.querySelector(':scope > [class*="TextBlock__Holder"]');
    const player = missing && room.match && room.match.teams.flatMap((t) => t.roster).find((p) => p.nickname === nick);
    const elo = player && !player.calibratingActive && Number(player.elo) > 0 ? String(player.elo) : "";
    if (!elo) { if (line) line.remove(); return; }
    if (!line) {
      line = document.createElement("span");
      line.className = LEAVER_ELO_CLASS;
      slot.append(line);
    }
    if (line.textContent !== elo) line.textContent = elo;
  });
}

function showMates() {
  document.documentElement.toggleAttribute("data-lobby-mates", switches.playedWith);    // macht in den Karten Platz
  findPlayerRows().forEach(({ box, nick }) => {
    // Nicht in den Kasten darunter: Dort rückt Faceit alles nach links, was nicht ganz am Ende steht
    const body = box.closest('[class*="ListContentPlayer__Holder"]');
    let mark = body.querySelector(":scope > ." + MATE_CLASS);
    const id = playerId(nick);
    const found = switches.playedWith ? matchesWith(id) : [];
    if (!found.length) { if (mark) mark.remove(); return; }
    if (!mark) {
      mark = document.createElement("span");
      mark.className = MATE_CLASS;
      mark.setAttribute("role", "img");
      mark.innerHTML = MATE_ICON + "<b></b>";
      body.append(mark);
    }
    if (mark.dataset.player !== id) mark.dataset.player = id;
    const number = mark.querySelector("b"), count = String(found.length);
    if (number.textContent !== count) number.textContent = count;
    const label = say("playedWith") + ": " + count + " " + say("matches", { n: found.length });
    if (mark.getAttribute("aria-label") !== label) mark.setAttribute("aria-label", label);
    placeMark(body, mark);
  });
}
addEventListener("resize", () => { if (isCs2Room()) showMates(); });

// "de_ancient_night" -> "Ancient Night"
const mateMap = (name) => String(name || "").replace(/^(de|cs)_/, "").split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

function drawMates() {
  const found = mateMark.isConnected ? matchesWith(mateMark.dataset.player) : [];
  if (!found.length) { hideMates(); return; }
  if (!mateBox) {
    mateBox = document.createElement("div");
    mateBox.className = WINRATE_CLASS + " convert-lobby-mates";
    document.body.append(mateBox);
  }
  mateBox.dir = uiDir();
  const head = winElement("div", "head");
  head.append(winElement("span", "map", say("playedWith")), winElement("span", "info", say("last50")));
  const rows = found.slice(0, MATE_ROWS).map((m) => {
    const row = winElement("div", "match"), result = winElement("b", "result", say(m.won ? "win" : "loss"));
    result.dataset.level = m.won ? "green" : "red";
    row.append(winElement("span", "name", mateMap(m.map)), winElement("span", "day", sayDate(m.date, "short")), winElement("span", "side", say(m.mate ? "withPlayer" : "againstPlayer")), result);
    return row;
  });
  const more = found.length - rows.length;
  if (more) rows.push(winElement("div", "more", "+ " + more + " " + say("matches", { n: more })));
  const parts = [head, ...rows];
  if (mateBox.innerHTML !== parts.map((part) => part.outerHTML).join("")) mateBox.replaceChildren(...parts);
  const mark = mateMark.getBoundingClientRect(), gap = 8, width = mateBox.offsetWidth, height = mateBox.offsetHeight;
  const left = mark.right + gap + width <= innerWidth - gap ? mark.right + gap : Math.max(gap, mark.left - gap - width);
  mateBox.style.left = Math.round(left) + "px";
  mateBox.style.top = Math.round(Math.max(gap, Math.min(mark.top + mark.height / 2 - height / 2, innerHeight - height - gap))) + "px";
}

function hideMates() {
  mateMark = null;
  if (mateBox) mateBox.remove();
  mateBox = null;
}

function checkMates() {
  const now = isCs2Room() && roomId();
  if (now !== mateRoom) { mateRoom = now; hideMates(); }
  if (!now) return;
  if (switches.playedWith) loadMates();
  showLeaverElo();                         // vorher, weil die Elo die Breite der Spalte ändern kann
  showMates();
  if (mateMark) drawMates();               // schließt das Fenster, wenn das Zeichen weg ist
}

// Liegt das Zeichen als vierter Knopf auf den Zahlen von Avg. Kills und ADR, blendet playedwith.css sie so lange aus
function checkCovered(card) {
  const mark = card && card.querySelector("." + MATE_CLASS);
  const stats = mark && card.querySelector("." + STATS_CLASS);
  if (!stats) return;
  const button = mark.getBoundingClientRect();
  const covered = [...stats.querySelectorAll("b")].some((item) => {
    const number = item.getBoundingClientRect();
    return number.right > button.left - 2 && number.left < button.right + 2;
  });
  if (stats.hasAttribute("data-lobby-covered") !== covered) stats.toggleAttribute("data-lobby-covered", covered);
}

document.addEventListener("mouseover", (event) => {
  if (isCs2Room() && event.target.closest) checkCovered(event.target.closest('[class*="ListContentPlayer__Holder"]'));
  const mark = isCs2Room() && event.target.closest ? event.target.closest("." + MATE_CLASS) : null;
  if (mark === mateMark) return;
  hideMates();
  if (!mark) return;
  mateMark = mark;
  drawMates();
}, true);
document.documentElement.addEventListener("mouseleave", hideMates);
addEventListener("scroll", () => { if (mateMark) hideMates(); }, true);

watchRoom(checkMates);
