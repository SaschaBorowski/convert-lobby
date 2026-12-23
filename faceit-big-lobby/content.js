// Faceit Big Lobby – Best-Effort-Version.
// Faceit hat keine offizielle API für Partys. Das Script bedient die Seite wie ein Nutzer
// und findet Elemente über ihren sichtbaren Text. Wenn Faceit Texte/Layout ändert,
// passe die Werte im CONFIG-Block an.

const CONFIG = {
  CLUB_URL: "https://www.faceit.com/en/club/3827428c-ade0-488c-8099-3edfd3e19166/parties",
  LEVEL: 10,
  TEXT_CREATE: /^\s*create\s*$/i,          // Button "Create" auf der Club-Seite
  TEXT_CONFIRM: /^\s*(create|confirm|save|start)( party| lobby)?\s*$/i, // Bestätigen im Dialog
  TEXT_PUBLISH: /publish/i,                // Schalter "Publish in Party Finder"
  TEXT_INVITE: /^\s*invite\s*$/i,          // Einladen-Button
  TEXT_INTENTS: /intents?/i,       // Reiter "Intents" im Create-Dialog
  TEXT_SAVE: /^\s*save\s*$/i,
  TEXT_OPEN_PARTY: /open party|^\s*chat\s*$/i, // Chatfenster / Open Party
  TEXT_INVITE_TO_PARTY: /invite to party/i,
  MY_NICKNAME: ""                          // Optional: dein Faceit-Nickname, wird nie eingeladen
};

const DEFAULT_CLUB_URL = "https://www.faceit.com/en/club/3827428c-ade0-488c-8099-3edfd3e19166/parties";
const DEFAULT_CLUB_ID = DEFAULT_CLUB_URL.match(/\/club\/([\w-]+)/)[1];
const getClubId = () => {
  const saved = localStorage.getItem("bigLobbyClubId");
  if (saved) return saved;
  const old = (localStorage.getItem("bigLobbyClubUrl") || "").match(/\/club\/([\w-]+)/); // alter Link-Eintrag
  return old ? old[1] : DEFAULT_CLUB_ID;
};
const getClubUrl = () => "https://www.faceit.com/en/club/" + getClubId() + "/parties";

// Clubs aus der linken Seitenleiste ("Clubs"-Bereich) lesen und merken
const loadClubs = () => {
  try {
    if (localStorage.getItem("bigLobbyClubsVer") !== "2") {   // alte Liste enthielt Clubs von der ganzen Seite -> verwerfen
      localStorage.removeItem("bigLobbyClubs");
      localStorage.setItem("bigLobbyClubsVer", "2");
    }
    return JSON.parse(localStorage.getItem("bigLobbyClubs")) || [];
  } catch (e) { return []; }
};

// Nur der Bereich "Clubs" in der linken Seitenleiste (Überschrift "Clubs" ... bis "Discover") zählt
function clubsSection() {
  const head = [...document.querySelectorAll("div, span, p, h1, h2, h3, h4, a, button")].find((el) =>
    visible(el) && el.children.length <= 2 && (el.textContent || "").trim() === "Clubs" && el.getBoundingClientRect().left < 320);
  if (!head) return null;
  let c = head;
  for (let i = 0; i < 8 && c; i++, c = c.parentElement) {
    if (c.querySelector('a[href*="/club/"]') && /discover/i.test(c.textContent || "")) return c;
  }
  return null;
}
// Eindeutige Club-Links (mit UUID) im DOM
// ---- Clubs über Faceits eigene Schnittstelle lesen (im Hintergrund, ohne Fenster zu öffnen) ----
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Bekannte Nutzer (Nickname in Kleinbuchstaben -> Nutzer-ID). Wird nur verwendet, wenn der Nickname zur Seite passt.
const KNOWN_USERS = { "taizennn": "b9c4bd8d-7a71-4c0e-8f35-ff7444fe41db" };
let lastApiFetch = 0;

// Eigener Nickname: Profil-Link bzw. Name unten links in der Seitenleiste
function myNickname() {
  const links = [...document.querySelectorAll('a[href*="/players/"]')]
    .filter((a) => visible(a) && a.getBoundingClientRect().left < 260)
    .sort((x, y) => y.getBoundingClientRect().top - x.getBoundingClientRect().top);
  const m = links[0] && (links[0].getAttribute("href") || "").match(/\/players\/([^/?#]+)/);
  if (m) return decodeURIComponent(m[1]);
  // Fallback: Block unten links mit "Name" und darunter "Online"/"Offline"
  const box = [...document.querySelectorAll("div, a, button")].filter((el) => {
    const r = el.getBoundingClientRect();
    return visible(el) && r.left < 260 && r.top > window.innerHeight - 160 && r.height < 90 &&
      /^[^\n]{2,32}\n(online|offline|away|playing)/i.test((el.innerText || "").trim());
  }).sort((x, y) => x.getBoundingClientRect().height - y.getBoundingClientRect().height)[0];
  return box ? box.innerText.trim().split("\n")[0].trim() : null;
}

async function getMyGuid() {
  const nick = myNickname();
  if (nick && KNOWN_USERS[nick.toLowerCase()]) return { nick, guid: KNOWN_USERS[nick.toLowerCase()] };
  const cached = localStorage.getItem("bigLobbyUserGuid"), cachedNick = localStorage.getItem("bigLobbyUserNick");
  if (cached && GUID_RE.test(cached) && (!nick || cachedNick === nick)) return { nick: cachedNick, guid: cached };
  if (!nick) return null;
  for (const url of ["/api/users/v1/nicknames/" + encodeURIComponent(nick),
                     "https://api.faceit.com/users/v1/nicknames/" + encodeURIComponent(nick)]) {
    try {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) continue;
      const j = await r.json();
      const g = (j.payload && (j.payload.guid || j.payload.id || j.payload.user_id)) || j.guid || j.id;
      if (GUID_RE.test(g || "")) {
        localStorage.setItem("bigLobbyUserGuid", g); localStorage.setItem("bigLobbyUserNick", nick);
        return { nick, guid: g };
      }
    } catch (e) { /* nächste Adresse versuchen */ }
  }
  return null;
}

// Liest alle Club-Mitgliedschaften des Nutzers und speichert sie. true = Erfolg.
async function refreshClubsFromApi() {
  try {
    let me = null;
    for (let i = 0; i < 20 && !me; i++) { me = await getMyGuid(); if (!me) await sleep(1000); }
    if (!me) { log("Club-API: eigene Nutzer-ID nicht gefunden."); return false; }
    const items = [];
    for (let off = 0; off < 300; off += 50) {
      const url = "/api/hubs/v2/user/" + me.guid + "/membership?limit=50" + (off ? "&offset=" + off : "") + "&clubs=true&withPinned=true";
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const arr = (j.payload && j.payload.items) || [];
      items.push(...arr);
      if (arr.length < 50) break;
    }
    const seen = new Set(), list = [];
    for (const it of items) {
      const c = it && it.competition;
      if (!c || !GUID_RE.test(c.guid || "") || seen.has(c.guid)) continue;
      seen.add(c.guid);
      list.push({ id: c.guid, name: String(c.name || c.guid).slice(0, 60) });
    }
    if (!list.length) { log("Club-API: keine Clubs in der Antwort."); return false; }
    localStorage.setItem("bigLobbyClubsVer", "2");
    localStorage.setItem("bigLobbyClubs", JSON.stringify(list));
    localStorage.setItem("bigLobbyClubsSource", "api");
    lastApiFetch = Date.now();
    log("Clubs über die API gelesen (" + list.length + "):", list.map((c) => c.name).join(" | "));
    return true;
  } catch (e) {
    log("Club-API fehlgeschlagen:", e.message);
    return false;
  }
}

function readClubLink(a) {
  const m = (a.getAttribute("href") || "").match(/\/club\/([0-9a-f]{8}-[0-9a-f-]{27})/i);
  if (!m) return null;
  const name = ((a.innerText || a.textContent || "").split("\n").map((x) => x.trim()).filter(Boolean)[0] || "")
    .replace(/\s+\d+$/, "").trim();
  if (!name || /^(discover|clubs?|parties)$/i.test(name)) return null;
  return { id: m[1], name: name.slice(0, 40) };
}
// Alle Club-Links unterhalb von root: Map id -> { name, el }
function linksIn(root) {
  const out = new Map();
  root.querySelectorAll('a[href*="/club/"]').forEach((a) => {
    const c = readClubLink(a);
    if (c && !out.has(c.id)) out.set(c.id, { name: c.name, el: a });
  });
  return out;
}
// Clubs im Bereich "Clubs" der linken Seitenleiste: Map id -> name
function clubLinks() {
  const out = new Map();
  const scope = clubsSection();
  if (scope) linksIn(scope).forEach((v, id) => out.set(id, v.name));
  return out;
}
// Liest die Clubs aus der Seitenleiste (plus extra, z. B. aus dem "N more"-Fenster) und speichert sie dauerhaft.
// Ist "N more" noch zu, werden bereits gespeicherte Clubs behalten; sonst ersetzt die gelesene Liste die gespeicherte.
function scanClubs(extra = []) {
  if (localStorage.getItem("bigLobbyClubsSource") === "api") return loadClubs();   // Liste kommt aus der API
  const found = new Map();
  clubLinks().forEach((name, id) => found.set(id, name));
  extra.forEach((c) => { if (!found.has(c.id)) found.set(c.id, c.name); });
  if (!found.size) return loadClubs();
  const fresh = [...found].map(([id, name]) => ({ id, name }));
  let list = fresh;
  if (findMore()) {
    const old = loadClubs().filter((c) => !found.has(c.id));
    list = [...fresh, ...old];
  }
  localStorage.setItem("bigLobbyClubs", JSON.stringify(list));
  return list;
}
let clubsExpanded = false;
const findMore = () =>
  [...document.querySelectorAll("button[aria-haspopup]")].find(
    (b) => visible(b) && /^\+?\d+\s+(more|mehr)$/i.test((b.textContent || "").trim())) ||
  [...document.querySelectorAll("div, span, a, button, li")].find(
    (el) => visible(el) && /^\+?\d+\s+(more|mehr)$/i.test((el.textContent || "").trim()) && el.children.length <= 2);
// Sichtbares Dialog-Fenster der Seite (ohne das Plugin-Menü)
const getDialog = () => [...document.querySelectorAll('[role="dialog"]')].find(
  (d) => visible(d) && !d.closest("#big-lobby-host"));

// Escape-Taste (echt, über den Debugger)
function trustedKey(key) {
  return new Promise((resolve) => {
    try { chrome.runtime.sendMessage({ type: "key", key }, () => { void chrome.runtime.lastError; resolve(); }); }
    catch (e) { resolve(); }
  });
}

// Schließt das Club-Fenster (oder die aufgeklappte Liste) wieder, ohne dass der Nutzer es merkt
async function closeClubsPopup(newEls, baseline, toggleEl, trusted, trigger) {
  const isClosed = () => newEls.every((el) => !el.isConnected || !visible(el)) && clubLinks().size <= baseline &&
    !getDialog() && (!trigger || trigger.getAttribute("aria-expanded") !== "true");
  if (isClosed()) return true;
  const isInteractive = (el) => {
    for (let e = el, i = 0; e && i < 8; e = e.parentElement, i++) {
      if (e.matches && e.matches("a, button, input, select, textarea, [role=button], [role=link], [tabindex]")) return true;
      if (getComputedStyle(e).cursor === "pointer") return true;
    }
    return false;
  };
  // 1) Klick ins Leere, außerhalb des Fensters
  let box = newEls[0];
  for (let i = 0; box && box.parentElement && i < 10 && box.getBoundingClientRect().width < 200; i++) box = box.parentElement;
  const br = box ? box.getBoundingClientRect() : { left: 0, right: 0, top: 120, bottom: 120 };
  const pts = [[br.right + 30, br.top + 20], [br.right + 30, br.bottom + 30], [br.left - 30, br.top + 20],
    [br.left + 20, br.bottom + 40], [window.innerWidth - 12, window.innerHeight / 2]];
  for (const [x, y] of pts) {
    if (x < 2 || y < 2 || x > window.innerWidth - 2 || y > window.innerHeight - 2) continue;
    const t = document.elementFromPoint(x, y);
    if (!t || isInteractive(t) || (box && box.contains(t))) continue;
    realClick(t);
    if (await waitFor(isClosed, 500, 50)) { log("Club-Fenster geschlossen (Klick ins Leere)"); return true; }
    if (trusted) { await trustedClickXY(x, y); if (await waitFor(isClosed, 600, 50)) { log("Club-Fenster geschlossen (echter Klick ins Leere)"); return true; } }
    break;
  }
  // 2) Escape
  [document.activeElement, document, document.body].forEach((t) => t && t.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })));
  if (await waitFor(isClosed, 400, 50)) { log("Club-Fenster geschlossen (Escape)"); return true; }
  if (trusted) { await trustedKey("Escape"); if (await waitFor(isClosed, 600, 50)) { log("Club-Fenster geschlossen (echtes Escape)"); return true; } }
  // 3) Auslöser noch einmal anklicken
  if (toggleEl && toggleEl.isConnected) {
    realClick(toggleEl);
    if (await waitFor(isClosed, 600, 50)) { log("Club-Fenster geschlossen (Eintrag erneut angeklickt)"); return true; }
    if (trusted) { await trustedClick(toggleEl); if (await waitFor(isClosed, 700, 50)) { log("Club-Fenster geschlossen (echter Klick auf Eintrag)"); return true; } }
  }
  log("Club-Fenster konnte nicht geschlossen werden.");
  return false;
}

// Klickt auf "N more" (egal welche Zahl). Faceit öffnet dort ein Fenster/eine Liste mit allen Clubs:
// die Clubs darin werden gelesen und gespeichert, dann wird alles wieder geschlossen.
// Nur nötig, wenn noch nicht alle Clubs gespeichert sind. Wartet bis zu `tries` Sekunden auf die Seitenleiste.
let expandBusy = false, expandAttempts = 0;
async function expandClubs(tries = 1) {
  if (expandBusy || expandAttempts >= 1) return false;   // nie zweimal öffnen
  expandBusy = true;
  try { return await expandClubsInner(tries); } finally { expandBusy = false; }
}
async function expandClubsInner(tries = 1) {
  for (let i = 0; i < tries; i++) {
    const more = findMore();
    if (more) {
      const n = Number(((more.textContent || "").match(/\d+/) || [0])[0]);
      const baseline = clubLinks().size;
      if (loadClubs().length >= baseline + n) { log("Alle", baseline + n, "Clubs sind schon gespeichert."); clubsExpanded = true; return false; }

      // Nur im sichtbaren Tab klicken (nie in einem Hintergrund-Tab)
      if (document.visibilityState !== "visible") await waitFor(() => document.visibilityState === "visible", 120000, 500);
      if (expandAttempts >= 1) return false;
      expandAttempts++;                                  // ab hier zählt es als der eine Versuch
      const hrefBefore = location.href;
      const beforeAll = new Set(linksIn(document).keys());
      const newOnes = () => [...linksIn(document)].filter(([id]) => !beforeAll.has(id));
      const worked = () => clubLinks().size > baseline || newOnes().length > 0 || location.href !== hrefBefore ||
        !!getDialog() || more.getAttribute("aria-expanded") === "true";
      // Alles beobachten, was durch den Klick neu auf der Seite erscheint (für die Fehlersuche)
      const added = [];
      const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((nd) => {
        if (nd.nodeType === 1 && !(nd.id === "big-lobby-host")) added.push(nd);
      })));
      mo.observe(document.body, { childList: true, subtree: true });

      let ok = false, trusted = false, toggleEl = null;
      realClick(more);                               // 1) ein normaler Klick auf den Button
      toggleEl = more;
      ok = !!(await waitFor(worked, 1800, 50));
      if (!ok) {                                     // 2) nur wenn nichts aufging: ein echter Mausklick
        const el = findMore();
        if (el && !worked()) { trusted = true; toggleEl = el; await trustedClick(el); ok = !!(await waitFor(worked, 1800, 50)); }
      }
      await sleep(200);
      mo.disconnect();

      if (location.href !== hrefBefore) {            // Klick hat eine andere Seite geöffnet -> zurück
        log("Klick auf", (more.textContent || "").trim(), "hat die Seite gewechselt:", location.pathname, "- gehe zurück");
        history.back(); await sleep(800); clubsExpanded = true; if (trusted) detachDebugger(); return false;
      }
      await sleep(300);
      const dlg = getDialog();
      const popup = dlg ? [...linksIn(dlg)] : newOnes();     // Clubs im Dialog (alle), sonst alles was neu auf der Seite ist
      const extra = popup.map(([id, v]) => ({ id, name: v.name }));
      if (dlg && !popup.length) log("Dialog ohne Club-Links (bitte an Claude schicken):", dlg.outerHTML.slice(0, 1800));
      log(ok ? "Club-Fenster geöffnet:" : "Club-Fenster nicht erkannt:", (more.textContent || "").trim(),
        "-> Clubs im Fenster:", popup.map(([, v]) => v.name).join(" | ") || "nichts",
        "| in der Seitenleiste:", clubLinks().size);
      if (!popup.length && clubLinks().size <= baseline) {
        const summary = added.filter((e) => visible(e) && (e.innerText || "").trim())
          .slice(0, 4).map((e) => (e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120));
        log("Neu erschienen nach dem Klick (bitte an Claude schicken):", JSON.stringify(summary),
          "| HTML:", added.filter((e) => visible(e)).slice(0, 2).map((e) => e.outerHTML.slice(0, 500)).join(" ## "));
      }
      scanClubs(extra);                              // Clubs lesen und speichern
      clubsExpanded = true;
      await closeClubsPopup(dlg ? [dlg] : popup.map(([, v]) => v.el), baseline, toggleEl, trusted, more.tagName === "BUTTON" ? more : null);
      if (trusted) detachDebugger();
      return ok;
    }
    if (clubsExpanded) return false;
    await sleep(1000);
  }
  return false;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[Big Lobby]", ...a);

async function waitFor(fn, timeout = 8000, step = 80) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
}

function visible(el) {
  return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
}

function findByText(regex, selector = "button, [role=button], a") {
  return [...document.querySelectorAll(selector)].find(
    (el) => visible(el) && regex.test((el.textContent || "").trim())
  );
}

function setNativeValue(input, value) {
  const proto = Object.getPrototypeOf(input);
  Object.getOwnPropertyDescriptor(proto, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

// ---- Schritt 1: Party-Mitglieder einsammeln (auf der aktuellen Seite) ----
function getPartyMembers() {
  const names = new Set();
  document.querySelectorAll('a[href*="/players/"]').forEach((a) => {
    if (!visible(a)) return;
    const m = a.getAttribute("href").match(/\/players\/([^/?#]+)/);
    if (m) names.add(decodeURIComponent(m[1]));
  });
  if (CONFIG.MY_NICKNAME) names.delete(CONFIG.MY_NICKNAME);
  return [...names];
}

// Tiefstes sichtbares Element, dessen Text passt (vermeidet, dass ein großer Container geklickt wird)
function findDeep(regex, selector = "button, [role=button], [role=tab], a, li, div, span", pick = "first", maxLen = 1000) {
  const all = [...document.querySelectorAll(selector)].filter(
    (el) => visible(el) && (el.textContent || "").trim().length <= maxLen && regex.test((el.textContent || "").trim())
  );
  const deepest = all.filter((el) => ![...el.children].some((c) => all.includes(c)));
  return pick === "last" ? deepest[deepest.length - 1] : deepest[0];
}

function realClick(el) {
  const r = el.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, view: window, button: 0,
    clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  const P = (t, buttons) => new PointerEvent(t, { ...o, buttons, pointerId: 1, pointerType: "mouse", isPrimary: true });
  const M = (t, buttons) => new MouseEvent(t, { ...o, buttons });
  el.dispatchEvent(P("pointerover", 0)); el.dispatchEvent(M("mouseover", 0));
  el.dispatchEvent(P("pointerdown", 1)); el.dispatchEvent(M("mousedown", 1));
  if (el.focus) el.focus({ preventScroll: true });
  el.dispatchEvent(P("pointerup", 0)); el.dispatchEvent(M("mouseup", 0)); el.dispatchEvent(M("click", 0));
}

// Echter Mausklick über das Hintergrund-Skript (Chrome-Debugger); Fallback: künstlicher Klick
function trustedClick(el) {
  return new Promise((resolve) => {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
    try {
      chrome.runtime.sendMessage({ type: "click", x, y }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          log("Echter Klick fehlgeschlagen:", (chrome.runtime.lastError && chrome.runtime.lastError.message) || (res && res.error));
          realClick(el);
        }
        resolve();
      });
    } catch (e) { realClick(el); resolve(); }
  });
}
// Echtes Mausrad über der Position (x, y) drehen (positiv = nach unten scrollen)
function wheelAt(x, y, deltaY) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "wheel", x, y, deltaY }, () => { void chrome.runtime.lastError; resolve(); });
    } catch (e) { resolve(); }
  });
}
// Echter Mausklick an einer Bildschirmposition (z. B. ins Leere neben die Seitenleiste)
function trustedClickXY(x, y) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "click", x: Math.round(x), y: Math.round(y) }, () => { void chrome.runtime.lastError; resolve(); });
    } catch (e) { resolve(); }
  });
}
const detachDebugger = () => { try { chrome.runtime.sendMessage({ type: "detach" }, () => void chrome.runtime.lastError); } catch (e) {} };

async function clickText(regex, label, opts = {}) {
  const el = await waitFor(() => findDeep(regex, opts.selector, opts.pick, opts.maxLen), opts.timeout || 6000);
  if (!el) { log("Nicht gefunden:", label); return false; }
  realClick(el);
  log("Geklickt:", label);
  await sleep(opts.after || 800);
  return true;
}

// Wartet auf das "What's your vibe"-Fenster und klickt oben rechts auf das X
async function closeDialog() {
  const heading = await waitFor(() => findDeep(/what.?s your vibe/i, "h1, h2, h3, h4, div, span, p", "first", 60), 25000);
  if (!heading) { log("Vibe-Fenster nicht erschienen – mache ohne Schließen weiter."); return; }
  log("Vibe-Fenster erkannt");
  // Container des Fensters: nach oben gehen, bis Buttons enthalten sind
  let box = heading;
  for (let i = 0; i < 8 && box.parentElement; i++) {
    box = box.parentElement;
    if (box.querySelectorAll("button, [role=button]").length >= 2) break;
  }
  const buttons = [...box.querySelectorAll("button, [role=button]")].filter(visible);
  // X = Button ohne Text, der am weitesten oben rechts sitzt
  const iconOnly = buttons.filter((b) => !(b.textContent || "").trim());
  const topRight = (list) => list.sort((x, y) => {
    const a = x.getBoundingClientRect(), c = y.getBoundingClientRect();
    return (a.top - c.top) || (c.right - a.right);
  })[0];
  const x = topRight(iconOnly.length ? iconOnly : buttons.filter((b) => /close|schlie/i.test(b.getAttribute("aria-label") || "")));
  if (x) {
    realClick(x);
    log("Vibe-Fenster mit X geschlossen");
  } else {
    const ignore = buttons.find((b) => /^\s*ignore\s*$/i.test(b.textContent || ""));
    if (ignore) { realClick(ignore); log("Vibe-Fenster mit IGNORE geschlossen"); }
    else {
      [document.activeElement, document, document.body].forEach((t) =>
        t && t.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })));
      log("Vibe-Fenster mit Escape geschlossen");
    }
  }
  await sleep(1000);
}

// Ist der Party-Chat / das Invite-Panel schon offen?
const chatOpen = () => findSearchInput() || findDeep(CONFIG.TEXT_INVITE, undefined, "first", 20);

// Öffnet den Party-Chat: probiert nacheinander passende Icon-Buttons und prüft jedes Mal, ob der Chat aufgeht
async function openPartyChat() {
  if (chatOpen()) { log("Party-Chat ist schon offen"); return true; }

  const voice = await waitFor(() => findDeep(/^\s*voice\s*$/i, "div, span, p, button", "first", 12), 20000);
  if (!voice) { log("Party-Widget ('Voice') nicht gefunden."); return false; }
  const vr = voice.getBoundingClientRect();

  let box = voice;
  for (let i = 0; i < 10 && box.parentElement; i++) {
    box = box.parentElement;
    const r = box.getBoundingClientRect();
    if (r.top < vr.top - 20 && box.querySelectorAll("button, [role=button], a").length >= 3) break;
  }

  const BAD = /leave|disband|kick|mute|call|voice|mic|headphone|deafen|settings/i;
  const label = (el) => (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "");
  const isBtn = (el) => visible(el) && !BAD.test(label(el));

  // 1) Buttons, die nach Chat/Message/Party benannt sind (überall auf der Seite)
  const named = [...document.querySelectorAll("button, [role=button], a")]
    .filter((el) => isBtn(el) && /chat|message|party/i.test(label(el)));
  // 2) Icon-Buttons oberhalb der Voice-Zeile (Mikro/Kopfhörer/Telefon liegen darin und sind ausgeschlossen)
  const icons = [...box.querySelectorAll("button, [role=button], a")]
    .filter((el) => isBtn(el) && !(el.textContent || "").trim() && el.getBoundingClientRect().bottom <= vr.top + 5)
    .sort((x, y) => {
      const a = x.getBoundingClientRect(), c = y.getBoundingClientRect();
      return (a.top - c.top) || (c.right - a.right);
    });
  const queue = [...new Set([...named, ...icons])].slice(0, 6);
  log("Kandidaten zum Öffnen des Party-Chats:", queue.length);

  for (const el of queue) {
    realClick(el);
    log("Versuche:", label(el).trim() || el.outerHTML.slice(0, 80));
    if (await waitFor(chatOpen, 2000)) { log("Party-Chat geöffnet"); return true; }
  }
  // 3) Zuletzt das Widget selbst anklicken
  realClick(box);
  if (await waitFor(chatOpen, 2000)) { log("Party-Chat geöffnet (Widget)"); return true; }
  log("Party-Chat konnte nicht geöffnet werden.");
  return false;
}

// Liest die 5 Spielerkarten der Match-Seite (Namen stehen auf den Karten; leere Karten haben nur ein Plus)
function readPartyCards() {
  const box = [...document.querySelectorAll("div")].find((d) => {
    if (d.children.length !== 5 || !visible(d)) return false;
    return [...d.children].every((c) => {
      const r = c.getBoundingClientRect();
      return r.width >= 120 && r.width <= 450 && r.height >= 180;
    });
  });
  if (!box) return [];
  const names = [];
  for (const card of box.children) {
    const lines = (card.innerText || "").split("\n").map((l) => l.trim()).filter(Boolean);
    const name = lines.find((l) => l.length <= 32 && !/^[\d.,+\s]+$/.test(l));
    if (name) names.push(name);
  }
  return names;
}

// Liest die Spielerzeilen links im offenen Party-Panel (Zeilen mit Avatar, außer den "Invite"-Slots)
function readPartyPanelNames() {
  const inv = [...document.querySelectorAll("div, span, button")].filter(
    (el) => visible(el) && (el.textContent || "").trim().length <= 20 && CONFIG.TEXT_INVITE.test((el.textContent || "").trim()));
  const slot = inv.find((el) => ![...el.children].some((c) => inv.includes(c)));
  if (!slot) return [];
  let row = slot;
  for (let i = 0; i < 6 && row.parentElement; i++) {
    if (row.parentElement.children.length >= 3) break;
    row = row.parentElement;
  }
  const list = row.parentElement;
  if (!list) return [];
  const names = [];
  for (const r of list.children) {
    const t = (r.innerText || r.textContent || "").trim();
    if (!t || CONFIG.TEXT_INVITE.test(t) || !r.querySelector("img")) continue;
    names.push(t.split("\n")[0].trim());
  }
  return names;
}

// --- Hilfen für die Level-Dropdowns ---
// Eigener Text eines Elements (ohne Kind-Elemente) – die Zahl steht oft neben einem Icon im selben Element
const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
const numOf = (el) => {
  const own = ownText(el);
  if (/^\d+$/.test(own)) return Number(own);
  const r = el.getBoundingClientRect();
  const t = (el.innerText || "").trim();
  if (el.children.length <= 3 && r.height <= 60 && /^\d+$/.test(t)) return Number(t);
  return NaN;
};
const leafNums = (root) => [...root.querySelectorAll("div, span, p, li, button")].filter(
  (el) => visible(el) && Number.isFinite(numOf(el)));
const getControl = (el) => {
  let c = el;
  for (let i = 0; i < 5 && c.parentElement; i++) {
    if (c.getBoundingClientRect().width >= 150) break;
    c = c.parentElement;
  }
  return c;
};
const controlValue = (c) => {
  const inp = c.querySelector("input");
  if (inp && /^\d+$/.test((inp.value || "").trim())) return Number(inp.value.trim());
  const n = leafNums(c)[0];
  if (n) return numOf(n);
  const m = (c.innerText || "").match(/\d+/);
  return m ? Number(m[0]) : NaN;
};
const pressKey = (el, key, keyCode) => ["keydown", "keyup"].forEach((t) =>
  el.dispatchEvent(new KeyboardEvent(t, { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true })));

const scrollParent = (el) => {
  let p = el.parentElement;
  while (p && p !== document.body) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight + 4) return p;
    p = p.parentElement;
  }
  return null;
};

// Dropdown mit echten Mausklicks bedienen: öffnen, bei Bedarf in der Liste scrollen, Zahl anklicken
async function pickDropdown(control, value) {
  const cr = control.getBoundingClientRect();
  const collect = () => {
    const seen = new Set();
    return leafNums(document.body).filter((el) => {
      if (control.contains(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.left < cr.left - 10 || r.right > cr.right + 10) return false;
      if (!(r.top >= cr.bottom - 4 || r.bottom <= cr.top + 4)) return false;
      if (Math.abs(r.top - cr.top) > 900) return false;
      // nur wirklich sichtbare Einträge (nicht vom Hintergrund oder abgeschnitten)
      const pt = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!pt || !(el.contains(pt) || pt.contains(el))) return false;
      const k = Math.round(r.top);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top);
  };

  let opts = collect();
  if (opts.length < 2) {            // Liste noch zu: Dropdown anklicken
    await trustedClick(control);
    await sleep(600);
    opts = collect();
  }
  log("Dropdown, sichtbare Optionen:", opts.map((o) => numOf(o)).join(","), "| Ziel:", value);
  if (opts.length < 2) { log("Keine Optionsliste gefunden."); return false; }

  let target = opts.find((o) => numOf(o) === value);
  if (!target) {
    // Gewünschte Zahl ist nicht sichtbar (z. B. Level 9/10): in der Liste scrollen wie ein Nutzer – mit dem Mausrad
    const visibleNums = opts.map((o) => numOf(o));
    const dir = value > Math.max(...visibleNums) ? 1 : -1;
    for (let i = 0; i < 8 && !target && opts.length; i++) {
      const top = opts[0].getBoundingClientRect().top;
      const bottom = opts[opts.length - 1].getBoundingClientRect().bottom;
      const sc = scrollParent(opts[0]);
      if (sc) sc.scrollTop += dir * 200;
      await wheelAt(Math.round(cr.left + cr.width / 2), Math.round((top + bottom) / 2), dir * 240);
      await sleep(400);
      opts = collect();
      log("Nach dem Scrollen sichtbar:", opts.map((o) => numOf(o)).join(","));
      target = opts.find((o) => numOf(o) === value);
    }
  }
  if (!target) { log("Wert nicht in der Liste:", value); return false; }
  // Nur die Zeile der Zahl anklicken – nicht einen großen Container (dessen Mitte wäre immer Level 5)
  let clickEl = target.closest('[role="option"], li');
  if (!clickEl || clickEl.getBoundingClientRect().height > 70) clickEl = target;
  log("Klicke Level", value, "bei y =", Math.round(clickEl.getBoundingClientRect().top + clickEl.getBoundingClientRect().height / 2));
  await trustedClick(clickEl);
  await sleep(600);
  return true;
}

// Skill level von / bis (zwei Dropdowns unter der Überschrift "Skill level")
async function setSkillLevel(from, to) {
  const getCtrls = () => {
    // Sicherster Weg: die beiden Felder heißen minSkillLevel und maxSkillLevel
    const ia = document.querySelector('input[name="minSkillLevel"]');
    const ib = document.querySelector('input[name="maxSkillLevel"]');
    if (ia && ib) {
      const wrapperOf = (inp, other) => {
        let c = inp;
        while (c.parentElement && !c.parentElement.contains(other) &&
               c.parentElement.getBoundingClientRect().width <= 340) c = c.parentElement;
        return c;
      };
      return [wrapperOf(ia, ib), wrapperOf(ib, ia)];
    }
    const lab = findDeep(/^\s*skill level\s*$/i, "div, span, label, p", "first", 20);
    if (!lab) return [];
    const lr = lab.getBoundingClientRect();
    // Felder = Kästen von ca. 150-340 px Breite direkt unter der Überschrift
    const all = [...document.querySelectorAll("div, label, button")].filter((el) => {
      if (!visible(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 150 && r.width <= 340 && r.height >= 32 && r.height <= 70 &&
        r.top >= lr.bottom - 5 && r.top <= lr.bottom + 70 && r.left >= lr.left - 20;
    });
    const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
    outer.sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left);
    return outer.length >= 2 ? [outer[0], outer[1]] : [];
  };
  const modes = [1, 2, 3];
  for (const mode of modes) {
    let [A, B] = getCtrls();
    if (!A || !B) {
      log("Skill-level-Dropdowns nicht gefunden.");
      const l = findDeep(/^\s*skill level\s*$/i, "div, span, label, p", "first", 20);
      const root = l && l.parentElement && l.parentElement.parentElement;
      if (root) log("Struktur (bitte an Claude schicken):", root.outerHTML.slice(0, 1800));
      return;
    }
    if (controlValue(B) !== to) await pickDropdown(B, to);
    [A, B] = getCtrls();
    if (A && controlValue(A) !== from) await pickDropdown(A, from);
    [A, B] = getCtrls();
    const va = A ? controlValue(A) : NaN, vb = B ? controlValue(B) : NaN;
    log("Skill level jetzt:", va, "bis", vb, "(Ziel:", from, "bis", to + ")");
    if (va === from && vb === to) return;
  }
  log("Skill level konnte nicht sicher gesetzt werden – bitte im Dialog prüfen.");
}

// Schalter im Dialog (Verification / Voice / Publish) an- oder ausschalten
async function setToggle(labelRe, want, name) {
  const lab = findDeep(labelRe, "div, span, label, p", "first", 40);
  if (!lab) { log("Schalter nicht gefunden:", name); return; }
  let box = lab, sw = null;
  const sizeOK = (el) => { const r = el.getBoundingClientRect(); return r.width >= 30 && r.width <= 80 && r.height >= 18 && r.height <= 42; };
  for (let i = 0; i < 6 && box.parentElement && !sw; i++) {
    box = box.parentElement;
    sw = box.querySelector('[role="switch"], input[type="checkbox"], [aria-checked]') ||
      [...box.querySelectorAll("div, span, button, label")].find((el) => visible(el) && sizeOK(el) && !el.contains(lab));
  }
  if (!sw) { log("Schalter-Element nicht gefunden:", name); return; }
  let on;
  if (sw.checked !== undefined && sw.type === "checkbox") on = sw.checked;
  else if (sw.hasAttribute("aria-checked")) on = sw.getAttribute("aria-checked") === "true";
  else if (sw.hasAttribute("data-state")) on = sw.getAttribute("data-state") === "checked";
  else {
    const m = (getComputedStyle(sw).backgroundColor || "").match(/\d+/g) || [];
    on = Number(m[0]) > 200 && Number(m[2]) < 120; // orange = an
  }
  log("Schalter", name, on ? "an" : "aus", "-> soll", want ? "an" : "aus");
  if (on !== want) { realClick(sw); await sleep(300); }
}

// ---- Schritt 2: Lobby erstellen ----
async function createLobby() {
  const createBtn = await waitFor(() => findByText(CONFIG.TEXT_CREATE));
  if (!createBtn) throw new Error('Button "Create" nicht gefunden');
  createBtn.click();
  await sleep(500);

  // Einstellungen aus dem Hover-Menü im Create-Dialog setzen
  const cfg = loadSettings();
  const dialogReady = await waitFor(() => findDeep(/^\s*skill level\s*$/i, "div, span, label, p", "first", 20), 8000);
  if (!dialogReady) log("Create-Dialog ('Skill level') nicht gefunden.");
  await sleep(700); // Dialog fertig aufbauen lassen
  await setSkillLevel(cfg.from, cfg.to);
  await setToggle(/^\s*verification required/i, cfg.verify, "Verification required");
  await setToggle(/^\s*voice required/i, cfg.voice, "Voice required");
  await setToggle(/^\s*publish in party finder/i, cfg.publish, "Publish in Party Finder");
  await sleep(600);

  // Create im Dialog (das letzte "Create" im DOM ist das im Dialog) -> Intents -> Save
  for (let attempt = 1; attempt <= 3; attempt++) {
    await clickText(CONFIG.TEXT_CONFIRM, "Create (Dialog), Versuch " + attempt,
      { selector: "button, [role=button]", pick: "last", after: 100 });
    const closed = await waitFor(() => !findDeep(/^\s*skill level\s*$/i, "div, span, label, p", "first", 20), 6000);
    if (closed) break;
    log("Dialog ist noch offen – versuche erneut.");
  }
  // Das Folgefenster (Vibe) wird sofort geschlossen – die Lobby ist dann offen
  await closeDialog();

  // Party-Chat öffnen
  const opened = await openPartyChat();
  if (!opened) await clickText(CONFIG.TEXT_OPEN_PARTY, "Open Party / Chat", { after: 1500 });
}

// ---- Schritt 3: Mitglieder einladen ----
const findSearchInput = () =>
  [...document.querySelectorAll("input")].find((i) => visible(i) && /search friends/i.test(i.placeholder || ""));

async function inviteMembers(names) {
  for (const name of names) {
    log("Lade ein:", name);

    // Invite-Panel ("Search friends") öffnen, falls es nicht schon offen ist
    let input = findSearchInput();
    if (!input) {
      const slot = await waitFor(() => findDeep(CONFIG.TEXT_INVITE, undefined, "first", 20), 5000);
      if (!slot) { log("Kein freier Invite-Slot gefunden"); return; }
      realClick(slot.closest("button, [role=button]") || slot);
      input = await waitFor(findSearchInput, 6000);
    }
    if (!input) { log("Suchfeld 'Search friends' nicht gefunden für", name); continue; }

    // Namen suchen (Feld erst leeren, dann tippen) – es bleibt nur der Spieler übrig
    input.focus();
    setNativeValue(input, "");
    await sleep(200);
    setNativeValue(input, name);
    await sleep(1500);

    const exact = new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$", "i");
    const ir = input.getBoundingClientRect();
    // Treffer = Name unterhalb des Suchfelds im rechten Invite-Panel (nicht die Spielerliste links)
    const findHit = () => {
      const all = [...document.querySelectorAll("div, span, p, a")].filter((el) => {
        if (!visible(el) || !exact.test((el.textContent || "").trim())) return false;
        const r = el.getBoundingClientRect();
        return r.top >= ir.bottom - 5 && r.left >= ir.left - 20;
      });
      return all.find((el) => ![...el.children].some((c) => all.includes(c)));
    };
    const hit = await waitFor(findHit, 4000);
    if (!hit) { log("Kein Treffer für", name); continue; }

    // Plus-/Invite-Button in der Trefferzeile (nicht höher gehen als das Suchfeld-Panel)
    let rowBtn = null;
    let row = hit;
    for (let i = 0; i < 6 && row.parentElement && !rowBtn; i++) {
      row = row.parentElement;
      if (row.contains(input)) break;
      const btns = [...row.querySelectorAll("button, [role=button]")].filter(visible);
      rowBtn = btns.find((b) => CONFIG.TEXT_INVITE.test(b.textContent || "") || /invite/i.test(b.getAttribute("aria-label") || ""))
        || btns.filter((b) => !(b.textContent || "").trim() || /^\s*\+\s*$/.test(b.textContent))
              .sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right)[0];
    }
    if (rowBtn) {
      realClick(rowBtn);
      log("Eingeladen (Plus in Zeile):", name);
    } else {
      // Fallback: Profil öffnen -> "Invite to Party"
      realClick(hit.closest("a, button, [role=button], li") || hit);
      await sleep(1500);
      const ok = await clickText(CONFIG.TEXT_INVITE_TO_PARTY, "Invite to Party für " + name,
        { selector: "button, [role=button], a, li, div, span", maxLen: 40, after: 1200 });
      if (!ok) log("Invite to Party nicht gefunden für", name);
    }
    await sleep(1200);
  }
}

// ---- Ablauf über Seitenwechsel hinweg ----
// Macht am Ende den gewählten Spieler zum Party-Leader. Dafür muss er der Party beigetreten sein (Einladung angenommen).
async function makeLeader(name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("^\\s*" + esc + "\\s*$", "i");
  log("Party-Leader soll werden:", name);
  // Zeile des Spielers im Party-Panel links
  const findRow = () => {
    const hits = [...document.querySelectorAll("div, span, p, a")].filter((el) => {
      const r = el.getBoundingClientRect();
      return visible(el) && r.left < 320 && re.test((el.textContent || "").trim());
    });
    const leaf = hits.find((el) => ![...el.children].some((c) => hits.includes(c)));
    if (!leaf) return null;
    let row = leaf;
    for (let i = 0; i < 6 && row.parentElement; i++) {
      const r = row.getBoundingClientRect();
      if (r.height >= 40 && r.width >= 150) break;
      row = row.parentElement;
    }
    return row;
  };
  // 1) Warten, bis der Spieler in der Party ist (bis zu 2 Minuten)
  let row = null, last = 0;
  const end = Date.now() + 120000;
  while (Date.now() < end && !(row = findRow())) {
    if (Date.now() - last > 10000) { log("Warte, bis", name, "der Party beigetreten ist …"); last = Date.now(); }
    await sleep(1000);
  }
  if (!row) { log(name, "ist der Party nicht beigetreten – Leader nicht gewechselt."); return false; }
  log(name, "ist in der Party.");

  // 2) Zeile anklicken und im Menü nach "Leader" suchen
  const added = [];
  const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) added.push(n); })));
  mo.observe(document.body, { childList: true, subtree: true });
  const LEADER = /(make|promote|transfer|give|set|pass|hand).{0,30}(leader|lead|captain|owner)|^\s*(party )?leader\s*$/i;
  const findItem = () => findDeep(LEADER, "button, [role=menuitem], [role=button], li, a, div, span", "first", 50);
  await trustedClick(row);
  let item = await waitFor(findItem, 1500, 80);
  if (!item) {      // evtl. erscheint beim Darüberfahren ein "..."-Button in der Zeile
    const more = [...row.querySelectorAll("button, [role=button]")].filter(visible).pop();
    if (more) { await trustedClick(more); item = await waitFor(findItem, 1500, 80); }
  }
  mo.disconnect();
  if (!item) {
    const summary = added.filter((e) => visible(e) && (e.innerText || "").trim()).slice(0, 4)
      .map((e) => (e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120));
    log("Kein Leader-Eintrag gefunden (bitte an Claude schicken):", JSON.stringify(summary),
      "| HTML:", added.filter(visible).slice(0, 2).map((e) => e.outerHTML.slice(0, 500)).join(" ## "));
    detachDebugger();
    return false;
  }
  log("Klicke:", (item.textContent || "").trim());
  await trustedClick(item.closest("button, [role=menuitem], [role=button], li, a") || item);
  // Evtl. Bestätigungsdialog
  const confirm = await waitFor(() => findDeep(/^\s*(confirm|yes|ok|transfer|make leader|promote)\s*$/i, "button, [role=button]", "last", 30), 1500, 80);
  if (confirm) { await trustedClick(confirm); log("Bestätigt."); }
  detachDebugger();
  return true;
}

async function run() {
  watchButton();
  const state = JSON.parse(sessionStorage.getItem("bigLobbyState") || "null");

  const onClub = location.pathname.includes("/club/" + getClubId());
  if (state && onClub) {
    if (!location.pathname.includes("/parties")) { location.href = getClubUrl(); return; } // z. B. nach Weiterleitung
    sessionStorage.removeItem("bigLobbyState");
    try {
      await sleep(600); // kurz warten, createLobby() wartet selbst auf den Create-Button
      let members = state.members;
      log("Starte mit Mitgliedern:", members);
      await createLobby();
      detachDebugger();
      await sleep(1200);
      const me = (readPartyPanelNames()[0] || CONFIG.MY_NICKNAME || "").toLowerCase();
      members = members.filter((n) => n.toLowerCase() !== me);
      log("Einzuladen:", members);
      if (!members.length) {
        alert("Lobby created, but nobody to invite (you were the only one in the party).");
        return;
      }
      const leader = (loadSettings().leader || "").trim();
      if (leader && leader.toLowerCase() !== me && !members.some((n) => n.toLowerCase() === leader.toLowerCase())) members.push(leader);
      await inviteMembers(members);
      let msg = "Convert Lobby done. Invited: " + members.join(", ");
      if (leader && leader.toLowerCase() !== me) {
        const ok = await makeLeader(leader);
        msg += ok ? "\nParty leader: " + leader : "\nCould not set party leader (" + leader + ") – details in the console (F12).";
      }
      alert(msg);
    } catch (e) {
      detachDebugger();
      console.error(e);
      alert("Convert Lobby: " + e.message + " (details in the console, F12)");
    }
    return;
  }
}

// ---- Einstellungen (Hover-Menü) ----
function loadSettings() {
  const d = { from: 10, to: 10, verify: true, voice: false, publish: false, leader: "" };
  try { return { ...d, ...JSON.parse(localStorage.getItem("bigLobbySettings")) }; } catch (e) { return d; }
}
function saveSettings(x) { localStorage.setItem("bigLobbySettings", JSON.stringify(x)); }

// ---- Ablauf beim Klick ----
async function startBigLobby() {
  let members = readPartyCards();
  if (!members.length) members = getPartyMembers();
  if (!members.length) {
    await openPartyChat();
    await sleep(500);
    members = readPartyPanelNames();
  }
  if (!members.length) {
    const saved = localStorage.getItem("bigLobbyNames") || "";
    const input = prompt("No party members found. Enter names (comma separated):", saved);
    if (input === null) return;
    members = input.split(",").map((n) => n.trim()).filter(Boolean);
  }
  log("Gefundene Party-Mitglieder:", members);
  localStorage.setItem("bigLobbyNames", members.join(", "));
  sessionStorage.setItem("bigLobbyState", JSON.stringify({ members }));

  // Gewählten Club in der Seitenleiste anklicken (dafür bei Bedarf "N more" aufklappen)
  const clubLink = () => (clubsSection() || document).querySelector('a[href*="/club/' + getClubId() + '"]');
  const cl = clubLink();
  if (cl && visible(cl) && !location.pathname.includes("/club/" + getClubId())) {
    realClick(cl);
    log("Club in der Seitenleiste angeklickt:", (cl.innerText || "").split("\n")[0].trim());
    await sleep(900);
  } else log("Club-Eintrag in der Seitenleiste nicht sichtbar – gehe direkt zur Club-Seite.");
  if (location.pathname.includes("/club/" + getClubId()) && location.pathname.includes("/parties")) run();
  else location.href = getClubUrl();
}

// ---- Button im Elobrothers-Stil (dunkel, weiß, Limette), nur auf /matchmaking ----
const isMatchmaking = () => /\/matchmaking(\/|$)/.test(location.pathname);

function addButton() {
  if (document.getElementById("big-lobby-host")) return;
  const host = document.createElement("div");
  host.id = "big-lobby-host";
  Object.assign(host.style, { position: "fixed", right: "20px", bottom: "20px", zIndex: 2147483647 });
  const root = host.attachShadow({ mode: "open" });
  const opts = (sel) => Array.from({ length: 10 }, (_, i) =>
    '<option value="' + (i + 1) + '"' + (i + 1 === sel ? " selected" : "") + ">" + (i + 1) + "</option>").join("");
  const st = loadSettings();
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      .wrap { display: flex; flex-direction: column; align-items: flex-end;
        font-family: Inter, "Segoe UI", Arial, sans-serif; color: #fff; }
      .menu { display: none; width: 270px; margin-bottom: 8px; padding: 14px;
        background: #0b1020; border: 1px solid #263149; border-radius: 10px;
        box-shadow: 0 10px 30px rgba(0,0,0,.55); }
      .wrap:hover .menu { display: block; }
      .title { font-family: "Bebas Neue", Oswald, Impact, "Arial Narrow", sans-serif;
        font-size: 22px; letter-spacing: .5px; text-transform: uppercase; color: #ffffff; margin: 0 0 2px; }
      .sub { font-size: 12px; color: #a3adc2; margin: 0 0 12px; }
      .row { display: flex; align-items: center; justify-content: space-between; margin: 8px 0; font-size: 14px; }
      select { background: #141b2e; color: #fff; border: 1px solid #2f3b57; border-radius: 6px;
        padding: 6px 10px; font-size: 14px; min-width: 76px; }
      select:focus { outline: 1px solid #8ea2d0; }
      .sw { position: relative; width: 40px; height: 22px; display: inline-block; }
      .sw input { opacity: 0; width: 0; height: 0; position: absolute; }
      .sw i { position: absolute; inset: 0; background: #2a3550; border-radius: 22px; cursor: pointer; transition: background .15s; }
      .sw i::after { content: ""; position: absolute; width: 16px; height: 16px; left: 3px; top: 3px; background: #fff; border-radius: 50%; transition: transform .15s; }
      .sw input:checked + i { background: #5b78c7; }
      .sw input:checked + i::after { transform: translateX(18px); }
      .field { margin-top: 10px; }
      .field label { display: block; font-size: 12px; color: #a3adc2; margin-bottom: 4px; }
      .field input { width: 100%; background: #141b2e; color: #fff; border: 1px solid #2f3b57;
        border-radius: 6px; padding: 6px 8px; font-size: 12px; }
      .field input:focus { outline: 1px solid #8ea2d0; }
      .err { min-height: 14px; margin-top: 4px; font-size: 11px; color: #ff8a8a; }
      .note { margin-top: 10px; font-size: 11px; color: #a3adc2; }
      .brand { margin-top: 5px; font-size: 10px; letter-spacing: 1.4px; text-transform: uppercase; color: #8b97b0; }
      .btn { font-family: "Bebas Neue", Oswald, Impact, "Arial Narrow", sans-serif; font-size: 20px;
        letter-spacing: .6px; text-transform: uppercase; padding: 10px 22px; cursor: pointer;
        background: #11182b; color: #ffffff; border: 1px solid #34425f; border-radius: 8px; }
      .btn:hover { background: #1b2742; border-color: #6a7fae; }
    </style>
    <div class="wrap">
      <div class="menu">
        <p class="title">Convert Lobby</p>
        <p class="sub">Settings</p>
        <div class="row"><span>Level from</span><select id="from">${opts(st.from)}</select></div>
        <div class="row"><span>Level to</span><select id="to">${opts(st.to)}</select></div>
        <div class="row"><span>Verification required</span><label class="sw"><input type="checkbox" id="verify" ${st.verify ? "checked" : ""}><i></i></label></div>
        <div class="row"><span>Voice required</span><label class="sw"><input type="checkbox" id="voice" ${st.voice ? "checked" : ""}><i></i></label></div>
        <div class="row"><span>Publish in Party Finder</span><label class="sw"><input type="checkbox" id="publish" ${st.publish ? "checked" : ""}><i></i></label></div>
        <div class="field"><label for="club">Clubs</label>
          <select id="club" style="width:100%"></select></div>
        <div class="err" id="clubErr"></div>
        <div class="field"><label for="leader">Party leader</label>
          <select id="leader" style="width:100%"></select></div>
        <div class="brand" style="margin-top:8px">by EloBrothers</div>
        
      </div>
      <button class="btn" id="go">Convert Lobby</button>
      <span class="brand">by EloBrothers</span>
    </div>`;
  const fromEl = root.getElementById("from");
  const toEl = root.getElementById("to");
  const onChange = (changed) => {
    let from = Number(fromEl.value), to = Number(toEl.value);
    if (from > to) { if (changed === "from") to = from; else from = to; }
    fromEl.value = from; toEl.value = to;
    st.from = from; st.to = to;
    saveSettings(st);
  };
  fromEl.onchange = () => onChange("from");
  toEl.onchange = () => onChange("to");
  ["verify", "voice", "publish"].forEach((k) => {
    root.getElementById(k).onchange = (e) => { st[k] = e.target.checked; saveSettings(st); };
  });
  const clubEl = root.getElementById("club");
  const clubErr = root.getElementById("clubErr");
  const fillClubs = () => {
    if (root.activeElement === clubEl) return;      // nicht stören, solange die Auswahl offen ist
    let list = scanClubs();
    const cur = getClubId();
    if (!list.some((c) => c.id === cur)) list = [{ id: cur, name: cur === DEFAULT_CLUB_ID ? "Default club" : "Selected club" }, ...list];
    clubEl.innerHTML = list.map((c) =>
      '<option value="' + c.id + '"' + (c.id === cur ? " selected" : "") + ">" + c.name.replace(/</g, "&lt;") + "</option>").join("");
    clubErr.textContent = list.length > 1 ? "" : "Clubs are read from the left sidebar.";
  };
  fillClubs();
  (async () => {
    const ok = await refreshClubsFromApi();
    fillClubs();
    if (!ok) { await expandClubs(30); fillClubs(); }     // Notlösung: Seitenleiste / "N more"-Fenster
  })();
  setInterval(() => {
    fillClubs();
  }, 3000);
  root.querySelector(".wrap").addEventListener("mouseenter", () => {
    fillClubs();
    if (Date.now() - lastApiFetch > 300000 && localStorage.getItem("bigLobbyClubsSource") === "api") refreshClubsFromApi().then(fillClubs);
  });
  clubEl.onchange = () => { localStorage.setItem("bigLobbyClubId", clubEl.value); clubErr.textContent = "Saved."; };
  // Party-Leader: Spieler der aktuellen Party (Karten) plus die zuletzt gemerkten Namen
  const leaderEl = root.getElementById("leader");
  const fillLeaders = () => {
    if (root.activeElement === leaderEl) return;
    const me = (myNickname() || "").toLowerCase();
    const names = [];
    [...readPartyCards(), ...(localStorage.getItem("bigLobbyNames") || "").split(",").map((n) => n.trim())].forEach((n) => {
      if (n && n.toLowerCase() !== me && !names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
    });
    const cur = loadSettings().leader || "";
    if (cur && !names.some((x) => x.toLowerCase() === cur.toLowerCase())) names.push(cur);
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    leaderEl.innerHTML = '<option value="">' + esc(myNickname() || "Me") + '</option>' +
      names.map((n) => '<option value="' + esc(n) + '"' + (n.toLowerCase() === cur.toLowerCase() ? " selected" : "") + ">" + esc(n) + "</option>").join("");
  };
  fillLeaders();
  setInterval(fillLeaders, 3000);
  root.querySelector(".wrap").addEventListener("mouseenter", fillLeaders);
  leaderEl.onchange = () => { st.leader = leaderEl.value; saveSettings(st); };
  root.getElementById("go").onclick = () => startBigLobby();
  document.body.appendChild(host);
}

// Button nur auf der Matchmaking-Seite zeigen (Seite wechselt ohne Neuladen, daher regelmäßig prüfen)
function watchButton() {
  const update = () => {
    const host = document.getElementById("big-lobby-host");
    if (!host && document.body) addButton();   // immer anzeigen, bei Bedarf neu einfügen
  };
  update();
  setInterval(update, 800);
}

run();
