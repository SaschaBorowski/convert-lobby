// Faceit Big Lobby – Best-Effort-Version.
// Faceit hat keine offizielle API für Partys. Das Script bedient die Seite wie ein Nutzer
// und findet Elemente über ihren sichtbaren Text. Wenn Faceit Texte/Layout ändert,
// passe die Werte im CONFIG-Block an.

const CONFIG = {
  LEVEL: 10,
  TEXT_CREATE: uiText(/^\s*create\s*$/i, "is", "create"),          // Button "Create" auf der Club-Seite
  TEXT_CONFIRM: uiText(/^\s*(create|confirm|save|start)( party| lobby)?\s*$/i, "is", "create", "createParty", "confirm", "save"), // Bestätigen im Dialog
  TEXT_PUBLISH: /publish/i,                // Schalter "Publish in Party Finder"
  TEXT_INVITE: uiText(/^\s*invite\s*$/i, "is", "invite"),          // Einladen-Button
  TEXT_INTENTS: /intents?/i,       // Reiter "Intents" im Create-Dialog
  TEXT_SAVE: /^\s*save\s*$/i,
  TEXT_OPEN_PARTY: uiText(/open party|^\s*chat\s*$/i, "is", "openParty", "chat"), // Chatfenster / Open Party
  TEXT_INVITE_TO_PARTY: uiText(/invite to party/i, "has", "inviteToParty"),
  TEXT_SKILL: uiText(/^\s*skill level\s*$/i, "is", "skillLevel"),   // Überschrift im Create-Dialog
  MY_NICKNAME: ""                          // Optional: dein Faceit-Nickname, wird nie eingeladen
};

// Gewählter Club des Nutzers, "" = noch keiner gewählt
const getClubId = () => {
  const saved = localStorage.getItem("bigLobbyClubId");
  if (saved) return saved;
  const old = (localStorage.getItem("bigLobbyClubUrl") || "").match(/\/club\/([\w-]+)/); // alter Link-Eintrag
  return old ? old[1] : "";
};
const getClubUrl = () => "https://www.faceit.com/" + (urlLang() || "en") + "/club/" + getClubId() + "/parties";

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

const TEXT_CLUBS = uiText(/^\s*Clubs\s*$/, "is", "clubs");
const TEXT_DISCOVER = uiText(/discover/i, "has", "discover");
// Nur der Bereich "Clubs" in der linken Seitenleiste (Überschrift "Clubs" ... bis "Discover") zählt
function clubsSection() {
  const head = [...document.querySelectorAll("div, span, p, h1, h2, h3, h4, a, button")].find((el) =>
    visible(el) && el.children.length <= 2 && TEXT_CLUBS.test(el.textContent) && sideOffset(el) < 320);
  if (!head) return null;
  let c = head;
  for (let i = 0; i < 8 && c; i++, c = c.parentElement) {
    if (c.querySelector('a[href*="/club/"]') && TEXT_DISCOVER.test(c.innerText || c.textContent)) return c;
  }
  return null;
}
// Eindeutige Club-Links (mit UUID) im DOM
// ---- Clubs über Faceits eigene Schnittstelle lesen (im Hintergrund, ohne Fenster zu öffnen) ----
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Bekannte Nutzer (Nickname in Kleinbuchstaben -> Nutzer-ID). Wird nur verwendet, wenn der Nickname zur Seite passt.
let lastApiFetch = 0;

const TEXT_STATUS = uiText(/^(online|offline|away|playing)/i, "starts", "online", "offline");
// Eigener Nickname: Profil-Link bzw. Name unten links in der Seitenleiste
function myNickname() {
  const links = [...document.querySelectorAll('a[href*="/players/"]')]
    .filter((a) => visible(a) && sideOffset(a) < 260)
    .sort((x, y) => y.getBoundingClientRect().top - x.getBoundingClientRect().top);
  const m = links[0] && (links[0].getAttribute("href") || "").match(/\/players\/([^/?#]+)/);
  if (m) return decodeURIComponent(m[1]);
  // Fallback: Block unten links mit "Name" und darunter "Online"/"Offline"
  const box = [...document.querySelectorAll("div, a, button")].filter((el) => {
    const r = el.getBoundingClientRect();
    return visible(el) && sideOffset(el) < 260 && r.top > window.innerHeight - 160 && r.height < 90 &&
      /^[^\n]{2,32}\n/.test((el.innerText || "").trim()) &&
      TEXT_STATUS.test((el.innerText || "").trim().split("\n").slice(1).join("\n").trim());
  }).sort((x, y) => x.getBoundingClientRect().height - y.getBoundingClientRect().height)[0];
  return box ? box.innerText.trim().split("\n")[0].trim() : null;
}

async function getMyGuid() {
  const nick = myNickname();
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
    if (!me) return false;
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
    if (!list.length) return false;
    localStorage.setItem("bigLobbyClubsVer", "2");
    localStorage.setItem("bigLobbyClubs", JSON.stringify(list));
    localStorage.setItem("bigLobbyClubsSource", "api");
    lastApiFetch = Date.now();
    return true;
  } catch (e) {
    return false;
  }
}

function readClubLink(a) {
  const m = (a.getAttribute("href") || "").match(/\/club\/([0-9a-f]{8}-[0-9a-f-]{27})/i);
  if (!m) return null;
  const name = ((a.innerText || a.textContent || "").split("\n").map((x) => x.trim()).filter(Boolean)[0] || "")
    .replace(/\s+\d+$/, "").trim();
  if (!name || /^(discover|clubs?|parties)$/i.test(name) || TEXT_CLUBS.test(name) || phrases("discover").includes(normText(name))) return null;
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
    (b) => visible(b) && /^\+?\d+\s*\+?\s*(more|mehr|ещё|еще)$/i.test((b.textContent || "").trim())) ||
  [...document.querySelectorAll("div, span, a, button, li")].find(
    (el) => visible(el) && /^\+?\d+\s*\+?\s*(more|mehr|ещё|еще)$/i.test((el.textContent || "").trim()) && el.children.length <= 2);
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
    const t = pageElementAt(x, y);
    if (!t || isInteractive(t) || (box && box.contains(t))) continue;
    realClick(t);
    if (await waitFor(isClosed, 500, 50)) return true;
    if (trusted) { await trustedClickXY(x, y); if (await waitFor(isClosed, 600, 50)) { return true; } }
    break;
  }
  // 2) Escape
  [document.activeElement, document, document.body].forEach((t) => t && t.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })));
  if (await waitFor(isClosed, 400, 50)) return true;
  if (trusted) { await trustedKey("Escape"); if (await waitFor(isClosed, 600, 50)) { return true; } }
  // 3) Auslöser noch einmal anklicken
  if (toggleEl && toggleEl.isConnected) {
    realClick(toggleEl);
    if (await waitFor(isClosed, 600, 50)) return true;
    if (trusted) { await trustedClick(toggleEl); if (await waitFor(isClosed, 700, 50)) { return true; } }
  }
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
      if (loadClubs().length >= baseline + n) { clubsExpanded = true; return false; }

      // Nur im sichtbaren Tab klicken (nie in einem Hintergrund-Tab)
      if (document.visibilityState !== "visible") await waitFor(() => document.visibilityState === "visible", 120000, 500);
      if (expandAttempts >= 1) return false;
      expandAttempts++;                                  // ab hier zählt es als der eine Versuch
      const hrefBefore = location.href;
      const beforeAll = new Set(linksIn(document).keys());
      const newOnes = () => [...linksIn(document)].filter(([id]) => !beforeAll.has(id));
      const worked = () => clubLinks().size > baseline || newOnes().length > 0 || location.href !== hrefBefore ||
        !!getDialog() || more.getAttribute("aria-expanded") === "true";

      let ok = false, trusted = false, toggleEl = null;
      realClick(more);                               // 1) ein normaler Klick auf den Button
      toggleEl = more;
      ok = !!(await waitFor(worked, 1800, 50));
      if (!ok) {                                     // 2) nur wenn nichts aufging: ein echter Mausklick
        const el = findMore();
        if (el && !worked()) { trusted = true; toggleEl = el; await trustedClick(el); ok = !!(await waitFor(worked, 1800, 50)); }
      }
      await sleep(200);

      if (location.href !== hrefBefore) {            // Klick hat eine andere Seite geöffnet -> zurück
        history.back(); await sleep(800); clubsExpanded = true; if (trusted) detachDebugger(); return false;
      }
      await sleep(300);
      const dlg = getDialog();
      const popup = dlg ? [...linksIn(dlg)] : newOnes();     // Clubs im Dialog (alle), sonst alles was neu auf der Seite ist
      const extra = popup.map(([id, v]) => ({ id, name: v.name }));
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

const VERSION = (() => { try { return chrome.runtime.getManifest().version; } catch (e) { return "0"; } })();
const versionNumber = (v) => String(v || "0").split(".").reduce((n, x) => n * 1000 + (Number(x) || 0), 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

// Der Plugin-Button ist verschiebbar und kann über Faceit-Elementen liegen: für die Klicks des Plugins durchlässig machen
let passThrough = 0;
function setPassThrough(on) {
  passThrough += on ? 1 : -1;
  const host = document.getElementById("big-lobby-host");
  if (host) host.style.pointerEvents = passThrough > 0 ? "none" : "";
}
// Faceit-Element an dieser Stelle, auch wenn der Plugin-Button darüber liegt
function pageElementAt(x, y) {
  setPassThrough(true);
  try { return document.elementFromPoint(x, y); } finally { setPassThrough(false); }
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
  setPassThrough(true);
  return new Promise((resolve) => {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
    try {
      chrome.runtime.sendMessage({ type: "click", x, y }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          realClick(el);
        }
        resolve();
      });
    } catch (e) { realClick(el); resolve(); }
  }).finally(() => setPassThrough(false));
}
// Echtes Mausrad über der Position (x, y) drehen (positiv = nach unten scrollen)
function wheelAt(x, y, deltaY) {
  setPassThrough(true);
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "wheel", x, y, deltaY }, () => { void chrome.runtime.lastError; resolve(); });
    } catch (e) { resolve(); }
  }).finally(() => setPassThrough(false));
}
// Echter Mausklick an einer Bildschirmposition (z. B. ins Leere neben die Seitenleiste)
function trustedClickXY(x, y) {
  setPassThrough(true);
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "click", x: Math.round(x), y: Math.round(y) }, () => { void chrome.runtime.lastError; resolve(); });
    } catch (e) { resolve(); }
  }).finally(() => setPassThrough(false));
}
const detachDebugger = () => { try { chrome.runtime.sendMessage({ type: "detach" }, () => void chrome.runtime.lastError); } catch (e) {} };

async function clickText(regex, label, opts = {}) {
  const el = await waitFor(() => findDeep(regex, opts.selector, opts.pick, opts.maxLen), opts.timeout || 6000);
  if (!el) return false;
  realClick(el);
  await sleep(opts.after || 800);
  return true;
}

// Wartet auf das "What's your vibe"-Fenster und klickt oben rechts auf das X
async function closeDialog(rejected) {
  const find = () => findDeep(uiText(/what.?s your vibe/i, "has", "vibe"), "h1, h2, h3, h4, div, span, p", "first", 60);
  await waitFor(() => rejected() || find(), 25000);
  if (rejected()) throw antiCheatOff(rejected);
  const heading = find();
  if (!heading) return;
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
  const x = topRight(iconOnly.length ? iconOnly : buttons.filter((b) => uiText(/close|schlie/i, "has", "close").test(b.getAttribute("aria-label") || "")));
  if (x) {
    realClick(x);
  } else {
    const ignore = buttons.find((b) => uiText(/^\s*ignore\s*$/i, "is", "ignore").test(b.textContent || ""));
    if (ignore) { realClick(ignore); }
    else {
      [document.activeElement, document, document.body].forEach((t) =>
        t && t.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })));
    }
  }
  await sleep(1000);
}

// Ist der Party-Chat / das Invite-Panel schon offen?
const chatOpen = () => findSearchInput() || findDeep(CONFIG.TEXT_INVITE, undefined, "first", 20);

// Öffnet den Party-Chat: probiert nacheinander passende Icon-Buttons und prüft jedes Mal, ob der Chat aufgeht
async function openPartyChat() {
  if (chatOpen()) return true;

  const voice = await waitFor(() => findDeep(uiText(/^\s*voice\s*$/i, "is", "voice"), "div, span, p, button", "first", 20), 20000);
  if (!voice) return false;
  const vr = voice.getBoundingClientRect();

  let box = voice;
  for (let i = 0; i < 10 && box.parentElement; i++) {
    box = box.parentElement;
    const r = box.getBoundingClientRect();
    if (r.top < vr.top - 20 && box.querySelectorAll("button, [role=button], a").length >= 3) break;
  }

  const BAD = uiText(/leave|disband|kick|mute|call|voice|mic|headphone|deafen|settings/i, "has", "bad", "voice");
  const label = (el) => (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "");
  const isBtn = (el) => visible(el) && !BAD.test(label(el));

  const CHAT = uiText(/chat|message|party/i, "has", "chat", "message", "party");
  // 1) Buttons, die nach Chat/Message/Party benannt sind (überall auf der Seite)
  const named = [...document.querySelectorAll("button, [role=button], a")]
    .filter((el) => isBtn(el) && CHAT.test(label(el)));
  // 2) Icon-Buttons oberhalb der Voice-Zeile (Mikro/Kopfhörer/Telefon liegen darin und sind ausgeschlossen)
  const icons = [...box.querySelectorAll("button, [role=button], a")]
    .filter((el) => isBtn(el) && !(el.textContent || "").trim() && el.getBoundingClientRect().bottom <= vr.top + 5)
    .sort((x, y) => {
      const a = x.getBoundingClientRect(), c = y.getBoundingClientRect();
      return (a.top - c.top) || (c.right - a.right);
    });
  const queue = [...new Set([...named, ...icons])].slice(0, 6);

  for (const el of queue) {
    realClick(el);
    if (await waitFor(chatOpen, 2000)) return true;
  }
  // 3) Zuletzt das Widget selbst anklicken
  realClick(box);
  if (await waitFor(chatOpen, 2000)) return true;
  return false;
}

// Kasten mit den 5 Spielerkarten der Match-Seite. Rechts daneben kann als sechste Karte Werbung stehen.
function partyCardBox() {
  return [...document.querySelectorAll("div")].find((d) => {
    if (d.children.length < 5 || d.children.length > 6 || !visible(d)) return false;
    return [...d.children].every((c) => {
      const r = c.getBoundingClientRect();
      return r.width >= 120 && r.width <= 450 && r.height >= 180;
    });
  });
}
// Namen auf den Spielerkarten (leere Karten haben nur ein Plus)
function readPartyCards() {
  const box = partyCardBox();
  if (!box) return [];
  const names = [];
  for (const card of [...box.children].slice(0, 5)) {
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

// Wer ist gerade wirklich in der Party? null = auf dieser Seite nicht zu erkennen
function currentParty() {
  const me = (myNickname() || "").toLowerCase();
  const names = isMatchmaking() && partyCardBox() ? readPartyCards() : readPartyPanelNames();
  // Der eigene Name muss dabei sein, sonst ist es nicht die eigene Party oder sie lädt noch
  return me && names.some((n) => n.toLowerCase() === me) ? names : null;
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
      const pt = pageElementAt(r.left + r.width / 2, r.top + r.height / 2);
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
  if (opts.length < 2) return false;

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
      target = opts.find((o) => numOf(o) === value);
    }
  }
  if (!target) return false;
  // Nur die Zeile der Zahl anklicken – nicht einen großen Container (dessen Mitte wäre immer Level 5)
  let clickEl = target.closest('[role="option"], li');
  if (!clickEl || clickEl.getBoundingClientRect().height > 70) clickEl = target;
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
    const lab = findDeep(CONFIG.TEXT_SKILL, "div, span, label, p", "first", 40);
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
    if (!A || !B) return;
    if (controlValue(B) !== to) await pickDropdown(B, to);
    [A, B] = getCtrls();
    if (A && controlValue(A) !== from) await pickDropdown(A, from);
    [A, B] = getCtrls();
    const va = A ? controlValue(A) : NaN, vb = B ? controlValue(B) : NaN;
    if (va === from && vb === to) return;
  }
}

// Schalter im Dialog (Verification / Voice / Publish) an- oder ausschalten
async function setToggle(labelRe, want, name) {
  const lab = findDeep(labelRe, "div, span, label, p", "first", 40);
  if (!lab) return;
  let box = lab, sw = null;
  const sizeOK = (el) => { const r = el.getBoundingClientRect(); return r.width >= 30 && r.width <= 80 && r.height >= 18 && r.height <= 42; };
  for (let i = 0; i < 6 && box.parentElement && !sw; i++) {
    box = box.parentElement;
    sw = box.querySelector('[role="switch"], input[type="checkbox"], [aria-checked]') ||
      [...box.querySelectorAll("div, span, button, label")].find((el) => visible(el) && sizeOK(el) && !el.contains(lab));
  }
  if (!sw) return;
  let on;
  if (sw.checked !== undefined && sw.type === "checkbox") on = sw.checked;
  else if (sw.hasAttribute("aria-checked")) on = sw.getAttribute("aria-checked") === "true";
  else if (sw.hasAttribute("data-state")) on = sw.getAttribute("data-state") === "checked";
  else {
    const m = (getComputedStyle(sw).backgroundColor || "").match(/\d+/g) || [];
    on = Number(m[0]) > 200 && Number(m[2]) < 120; // orange = an
  }
  if (on !== want) { realClick(sw); await sleep(300); }
}

// ---- Schritt 2: Lobby erstellen ----
// "Create" in irgendeiner Faceit-Sprache, falls die Sprache der Seite falsch erkannt wurde
const CREATE_WORDS = new Set(Object.values(FACEIT_TEXTS).flatMap((t) => t.create).map(normText));
const CREATE_ANY = { test: (v) => CREATE_WORDS.has(normText(v)) };
// Faceit lehnt die Lobby ab, wenn Anti-Cheat nicht läuft, und zeigt dazu selbst ein Fenster. Dann aufhören und Faceits Fenster offen lassen.
// shown = prüft, ob Faceits Fenster noch zu sehen ist
const antiCheatOff = (shown) => Object.assign(new Error(say("antiCheatOff")), { shown });
// Meldung so lange zeigen, wie Faceits Fenster offen ist, danach wieder das Logo
async function noticeWhile(text, shown) {
  notice(text);
  for (let gone = 0; gone < 2; gone = shown() ? 0 : gone + 1) {
    await sleep(100);
    if (statusText !== text || !statusDone) return;    // angeklickt oder schon eine andere Meldung
  }
  setStatus(null);
}
const ANTI_CHEAT = uiText(/^\s*anti-?cheat is required\.?\s*$/i, "is", "antiCheat");
const antiCheatTitles = () => [...document.querySelectorAll("h1, h2, h3, h4, h5, h6, div, span, p, strong")]
  .filter((el) => visible(el) && (el.textContent || "").length <= 80 && ANTI_CHEAT.test(el.textContent));
async function createLobby() {
  setStatus(say("creatingLobby"));
  // Die Level-Felder des Dialogs heißen in jeder Sprache gleich. Nur nutzen, wenn sie nicht schon vorher auf der Seite sind.
  const levelField = () => !!document.querySelector('input[name="minSkillLevel"]');
  const createBtn = await waitFor(() => findByText(CONFIG.TEXT_CREATE) || findByText(CREATE_ANY), 20000);
  if (!createBtn) {
    throw new Error(say("createMissing"));
  }
  const fieldBefore = levelField();
  const titlesBefore = new Set(antiCheatTitles());
  const antiCheatNotice = () => antiCheatTitles().some((el) => !titlesBefore.has(el));
  createBtn.click();
  await sleep(500);

  // Einstellungen aus dem Hover-Menü im Create-Dialog setzen
  const cfg = loadSettings();
  await waitFor(() => (!fieldBefore && levelField()) || findDeep(CONFIG.TEXT_SKILL, "div, span, label, p", "first", 40) || antiCheatNotice(), 8000);
  const useField = !fieldBefore && levelField();
  const skillText = () => !!findDeep(CONFIG.TEXT_SKILL, "div, span, label, p", "first", 40);
  const useText = !useField || skillText();
  const formOpen = () => !((useField && !levelField()) || (useText && !skillText()));
  // Ein Hinweis neben dem offenen Formular zählt nicht: Erst wenn es weg ist, hat Faceit wirklich abgelehnt
  const rejected = () => antiCheatNotice() && !formOpen();
  if (rejected()) throw antiCheatOff(rejected);
  await sleep(700); // Dialog fertig aufbauen lassen
  await setSkillLevel(cfg.from, cfg.to);
  await setToggle(uiText(/^\s*verification required/i, "starts", "verification"), cfg.verify, "Verification required");
  await setToggle(uiText(/^\s*voice required/i, "starts", "voiceRequired"), cfg.voice, "Voice required");
  await setToggle(uiText(/^\s*publish in party finder/i, "starts", "publish"), cfg.publish, "Publish in Party Finder");
  await sleep(600);

  // Create im Dialog (das letzte "Create" im DOM ist das im Dialog) -> Intents -> Save
  for (let attempt = 1; attempt <= 3; attempt++) {
    await clickText(CONFIG.TEXT_CONFIRM, "Create (Dialog), Versuch " + attempt,
      { selector: "button, [role=button]", pick: "last", after: 100 });
    const closed = await waitFor(() => !formOpen(), 6000);
    if (closed) break;
  }
  if (formOpen() && antiCheatNotice()) throw antiCheatOff(antiCheatNotice);   // "Create" ist gesperrt, solange Anti-Cheat aus ist
  // Das Folgefenster (Vibe) wird sofort geschlossen – die Lobby ist dann offen
  await closeDialog(rejected);

  // Party-Chat öffnen
  setStatus(say("openingParty"));
  const opened = await openPartyChat();
  if (!opened) await clickText(CONFIG.TEXT_OPEN_PARTY, "Open Party / Chat", { after: 1500 });
}

// ---- Schritt 3: Mitglieder einladen ----
const TEXT_SEARCH = uiText(/search friends/i, "has", "searchFriends");
const findSearchInput = () =>
  [...document.querySelectorAll("input")].find((i) => visible(i) && TEXT_SEARCH.test(i.placeholder));

// Rückgabe: Namen, die nicht eingeladen werden konnten
async function inviteMembers(names) {
  const missed = [];
  for (const name of names) {
    setStatus(say("inviting", { name }) + (names.length > 1 ? " (" + (names.indexOf(name) + 1) + "/" + names.length + ")" : "") + "…");

    // Invite-Panel ("Search friends") öffnen, falls es nicht schon offen ist
    let input = findSearchInput();
    if (!input) {
      const slot = await waitFor(() => findDeep(CONFIG.TEXT_INVITE, undefined, "first", 20), 5000);
      if (!slot) return [...missed, ...names.slice(names.indexOf(name))];
      realClick(slot.closest("button, [role=button]") || slot);
      input = await waitFor(findSearchInput, 6000);
    }
    if (!input) { missed.push(name); continue; }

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
    if (!hit) { missed.push(name); continue; }

    // Plus-/Invite-Button in der Trefferzeile (nicht höher gehen als das Suchfeld-Panel)
    let rowBtn = null;
    let row = hit;
    for (let i = 0; i < 6 && row.parentElement && !rowBtn; i++) {
      row = row.parentElement;
      if (row.contains(input)) break;
      const btns = [...row.querySelectorAll("button, [role=button]")].filter(visible);
      rowBtn = btns.find((b) => CONFIG.TEXT_INVITE.test(b.textContent || "") || uiText(/invite/i, "has", "invite", "inviteToParty").test(b.getAttribute("aria-label")))
        || btns.filter((b) => !(b.textContent || "").trim() || /^\s*\+\s*$/.test(b.textContent))
              .sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right)[0];
    }
    if (rowBtn) {
      realClick(rowBtn);
    } else {
      // Fallback: Profil öffnen -> "Invite to Party"
      realClick(hit.closest("a, button, [role=button], li") || hit);
      await sleep(1500);
      if (!(await clickText(CONFIG.TEXT_INVITE_TO_PARTY, "Invite to Party für " + name,
        { selector: "button, [role=button], a, li, div, span", maxLen: 40, after: 1200 }))) missed.push(name);
    }
    await sleep(1200);
  }
  return missed;
}

// Liegt das Element an seiner Mitte wirklich vorne (nicht hinter einem anderen Fenster)?
function onTop(el) {
  const r = el.getBoundingClientRect();
  const pt = pageElementAt(r.left + r.width / 2, r.top + r.height / 2);
  return !!pt && el.contains(pt);
}
// Schließt das Fenster "Invite / Search friends" über das X in seiner Kopfzeile.
// Solange es offen ist, liegt es über der ganzen Seite und die Spieler links sind nicht anklickbar.
async function closeInvitePanel() {
  if (!findSearchInput()) return true;
  const findX = () => {
    const input = findSearchInput();
    if (!input) return null;
    const ir = input.getBoundingClientRect();
    // Fenster = nächster Kasten um das Suchfeld, in dem auch die Überschrift "Invite" darüber steht
    const isHead = (el) => visible(el) && CONFIG.TEXT_INVITE.test((el.textContent || "").trim()) && el.getBoundingClientRect().bottom <= ir.top + 5;
    let panel = input.parentElement;
    while (panel && panel !== document.body && ![...panel.querySelectorAll("*")].some(isHead)) panel = panel.parentElement;
    if (!panel || panel === document.body) return null;
    // X = Symbol über dem Suchfeld. Das X im Suchfeld leert nur den Text. "Leave" liegt genau hinter dem Fenster: nie anklicken.
    return [...new Set([...panel.querySelectorAll("button, [role=button], svg")].map((el) => el.closest("button, [role=button]") || el))]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return visible(el) && panel.contains(el) && uiText(/^(close|schließen)?$/i, "is", "close").test((el.textContent || "").trim()) &&
          r.bottom <= ir.top + 5 && r.left >= ir.left + ir.width / 2 && onTop(el);
      }).sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right)[0];
  };
  const closed = (ms) => waitFor(() => !findSearchInput(), ms, 50);
  let ok = false, x = await waitFor(findX, 2000, 100);
  if (x) { realClick(x); ok = await closed(1500); }
  if (!ok && (x = findX())) { await trustedClick(x); ok = await closed(1500); }
  if (!ok) { await trustedKey("Escape"); ok = await closed(1500); }
  detachDebugger();
  return !!ok;
}

// ---- Ablauf über Seitenwechsel hinweg ----
const PENDING = uiText(/\b(pending|invited|invite sent|waiting)\b/i, "has", "pending");
// Offene Einladung: Das Profilbild ist abgedunkelt und in seiner Mitte liegt ein Ring mit X (bricht die Einladung ab).
// Sobald der Spieler angenommen hat, ist das Bild normal zu sehen. Der Name sieht in beiden Fällen gleich aus.
function isPendingRow(row, name) {
  // Sicherster Beleg für den Beitritt: "<Name> joined the party" im Party-Chat
  const joinedTexts = phrases("joined").map((p) => p.replace("{member}", "").trim());
  const joined = [...document.querySelectorAll("div, span, p")].some((el) => {
    const t = (el.textContent || "").trim().toLowerCase();
    return t.length < name.length + 40 && t.startsWith(name.toLowerCase()) && joinedTexts.some((j) => normText(t.slice(name.length)).startsWith(j));
  });
  if (joined) return false;
  // Faceits eigener Knopf zum Abbrechen einer offenen Einladung
  if (row.querySelector('[data-testid^="cancel-party-invite-"]')) return true;
  const rest = (row.innerText || "").split("\n").filter((l) => l.trim().toLowerCase() !== name.toLowerCase()).join("\n");
  if (PENDING.test(rest)) return true;
  const rr = row.getBoundingClientRect();
  const img = [...row.querySelectorAll("img")].find((el) => visible(el) && el.getBoundingClientRect().width >= 20);
  const ir = img && img.getBoundingClientRect();
  const cx = ir ? ir.left + ir.width / 2 : rr.left + 24, cy = ir ? ir.top + ir.height / 2 : rr.top + rr.height / 2;
  const icon = [...row.querySelectorAll("svg, button, [role=button], [role=progressbar]")].some((el) => {
    const r = el.getBoundingClientRect();
    return visible(el) && !el.querySelector("img") && r.width >= 8 && r.width <= 44 &&
      Math.abs(r.left + r.width / 2 - cx) <= 6 && Math.abs(r.top + r.height / 2 - cy) <= 6;
  });
  if (icon) return true;
  let opacity = 1;
  for (let el = img; el && row.contains(el); el = el.parentElement) {
    const cs = getComputedStyle(el), dark = (cs.filter || "").match(/(?:brightness|opacity)\(([\d.]+)\)/);
    opacity *= Number(cs.opacity) * (dark ? Math.min(1, Number(dark[1])) : 1);
  }
  return opacity < 0.75;
}
// Zeile eines beigetretenen Spielers (null, wenn er fehlt oder die Einladung noch offen ist)
function findPartyRow(name, evenIfCovered = false) {
  const row = findAnyRow(name, evenIfCovered);
  return row && !isPendingRow(row, name) ? row : null;
}
// Zeile eines Spielers im Party-Panel links, auch wenn seine Einladung noch offen ist
function findAnyRow(name, evenIfCovered = false) {
  const re = new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$", "i");
  const hits = [...document.querySelectorAll("div, span, p, a")].filter((el) => {
    if (!visible(el) || !re.test((el.textContent || "").trim())) return false;
    const r = el.getBoundingClientRect();
    if (r.left >= 320) return false;
    if (evenIfCovered) return true;
    // nur, was wirklich vorne liegt (nicht die Seitenleiste hinter dem Party-Fenster)
    const pt = pageElementAt(r.left + r.width / 2, r.top + r.height / 2);
    return !!pt && (el.contains(pt) || pt.contains(el));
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
}

// Status auf dem Plugin-Button: Ladekreis und was das Plugin gerade macht (null = fertig, wieder "Convert Lobby")
let statusText = null, statusHint = "", statusDone = false;   // statusDone: nur eine Meldung, ohne Ladekreis
let noticeTimer = 0;
let newsOpen = false;         // Patch Notes nach einem Update stehen im Button (whatsnew.js)
function setStatus(text, hint = "", done = false) {
  clearTimeout(noticeTimer);
  statusText = text; statusHint = hint; statusDone = done;
  renderStatus();
}
// Arbeitet das Plugin gerade? Eine stehende Meldung zählt nicht.
const working = () => !!statusText && !statusDone;
// Meldung statt eines Browser-Fensters. ms = 0: bleibt stehen, bis man sie anklickt (Fehler).
// Die Zeit läuft erst, wenn der Tab zu sehen ist.
function notice(text, hint = "", ms = 0) {
  setStatus(text, hint, true);
  if (!ms) return;
  const hide = () => {
    if (!document.hidden) { noticeTimer = setTimeout(() => setStatus(null), ms); return; }
    document.addEventListener("visibilitychange", () => { if (statusText === text && statusDone) hide(); }, { once: true });
  };
  hide();
}
const DONE_TIME = 8000;
function renderStatus() {
  const host = document.getElementById("big-lobby-host");
  const btn = host && host.shadowRoot && host.shadowRoot.getElementById("go");
  if (!btn) return;
  if (statusText) {
    const box = btn.querySelector(".status");
    const label = box.querySelector(".label"), hint = box.querySelector(".hint");
    // Neue Meldung: die alte weich ausblenden. Zählt nur eine Zahl herunter, still austauschen.
    const shape = (t) => t.replace(/\d+/g, "#");
    if (btn.classList.contains("busy") && shape(label.textContent) !== shape(statusText)) {
      box.querySelectorAll(".old").forEach((el) => el.remove());
      const txt = box.querySelector(".txt"), old = txt.cloneNode(true);
      old.className = "txt old";
      old.style.left = txt.offsetLeft + "px";
      old.style.width = txt.offsetWidth + "px";
      box.append(old);
      setTimeout(() => old.remove(), 250);
      txt.classList.remove("fresh");
      void txt.offsetWidth;            // Einblenden neu starten
      txt.classList.add("fresh");
    }
    label.textContent = statusText;    // am Ende stehen lassen, damit die Meldung beim Ausblenden lesbar bleibt
    hint.textContent = statusHint;
  }
  btn.classList.toggle("done", !!statusText && statusDone);
  btn.classList.toggle("busy", !!statusText);
  const news = newsOpen && !statusText;               // Meldungen haben Vorrang, danach kommen die Patch Notes wieder
  btn.classList.toggle("news", news);
  btn.closest(".wrap").classList.toggle("news", news);
  if (news) fillNews(btn.querySelector(".notes"));
  btn.title = statusText || "";
  btn.setAttribute("aria-label", statusText || (news ? btn.querySelector(".notes").innerText : "Convert Lobby"));
  fitButton(btn);
}
// Breite des Buttons an die gerade sichtbare Ansicht anpassen (Logo, Name oder Status), der Übergang kommt aus dem CSS
function fitButton(btn) {
  if (btn.classList.contains("news")) {
    const notes = btn.querySelector(".notes");
    btn.style.width = notes.offsetWidth + 2 + "px";
    btn.style.height = Math.min(notes.scrollHeight + 2, 520, document.documentElement.clientHeight - 2 * EDGE) + "px";
    return;
  }
  const view = btn.querySelector(btn.classList.contains("busy") ? ".status" : btn.classList.contains("open") ? ".name" : ".mark");
  if (view.offsetWidth) btn.style.width = view.offsetWidth + 2 + "px";   // 2 = Rahmen links und rechts
  // Lange Meldungen brechen um, dann wird der Button höher
  btn.style.height = btn.classList.contains("done") && btn.classList.contains("busy") ? Math.max(46, btn.querySelector(".txt:not(.old)").offsetHeight + 20) + "px" : "";
}

// Wartet, bis der gewählte Spieler in der neuen Lobby ist (auf die anderen muss nicht gewartet werden).
// Ein Klick auf den Plugin-Button bricht das Warten ab. Rückgabe: "joined", "stopped" (abgebrochen) oder "timeout".
const JOIN_TIMEOUT = 10 * 60 * 1000;
let joinWait = null;
async function waitForJoined(name) {
  const wait = joinWait = { stop: false };
  const end = Date.now() + JOIN_TIMEOUT;
  let reopened = false;
  try {
    while (true) {
      if (findPartyRow(name)) return "joined";
      const any = findAnyRow(name, true);
      // Party-Fenster zugeklappt, der Spieler steht aber auf den Karten: einmal wieder öffnen
      if (!any && !reopened && readPartyCards().some((n) => n.toLowerCase() === name.toLowerCase())) {
        reopened = true;
        await openPartyChat();
        continue;
      }
      // Spieler ist da, aber das Invite-Fenster liegt noch davor: schließen und sofort neu prüfen
      if (findSearchInput() && findPartyRow(name, true) && (await closeInvitePanel())) continue;
      if (wait.stop) return "stopped";
      if (Date.now() >= end) return "timeout";
      setStatus(say("waitingFor", { name }), say("clickToStop"));
      await sleep(1000);
    }
  } finally { joinWait = null; }
}

// Eintrag "Make leader" / "Make party leader", auch in anderen Sprachen
const MENU_ITEM = "button, [role=menuitem], [role=button], li, a";
const LEADER_WORD = uiText(/leader(?!board)|captain|anführer|gruppenleiter|partyleiter|kapitän|kapitan|kapitán|capit[aá]n|capitão|capitano|capitaine|chef d[eu]|l[ií]der|лидер|лідер|капитан|капітан|ledare|gruppeleder|johtaja|队长|隊長|リーダー|파티장|리더|قائد/i, "is", "leader");
const LEADER_EN = /(make|promote|transfer|give|set|pass|hand).{0,30}(leader(?!board)|captain)/i;
const CONFIRM = uiText(/^(confirm|yes|ok|transfer|promote|bestätigen|ja|confirmer|oui|confirmar|s[ií]|sim|conferma|potwierdź|tak|подтвердить|да|підтвердити|так|onayla|evet|potvrdit|ano|bekräfta|bekræft|vahvista|确认|確認|はい|확인|تأكيد)$/i, "is", "confirm");
// Gehört das Element zu einem Fenster, in dem der Name dieses Spielers steht? (row = seine Zeile im Party-Panel)
function aboutPlayer(el, name, row) {
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    if (box.contains(row)) return false;      // schon die ganze Seite, kein eigenes Fenster
    if ((box.textContent || "").toLowerCase().includes(name.toLowerCase())) return true;
  }
  return false;
}
// Wartet, bis ein Element nicht mehr animiert wird und an seiner Mitte wirklich anklickbar ist
async function settled(el, timeout = 3000) {
  const end = Date.now() + timeout;
  let last = "", same = 0;
  while (Date.now() < end) {
    const r = el.getBoundingClientRect();
    const pos = [r.left, r.top, r.width, r.height].map(Math.round).join();
    const pt = pageElementAt(r.left + r.width / 2, r.top + r.height / 2);
    same = pos === last && pt && el.contains(pt) ? same + 1 : 0;
    if (same >= 2) return true;
    last = pos;
    await sleep(100);
  }
  return false;
}
function leaderItems() {
  const ok = (el, re) => {
    const t = (el.textContent || "").trim() || el.getAttribute("aria-label") || "";
    return visible(el) && t.length <= 50 && re.test(t);
  };
  const found = [...document.querySelectorAll(MENU_ITEM)].filter((el) => ok(el, LEADER_WORD));
  // Einträge ohne Button-/Menü-Kennzeichnung nur mit eindeutigem englischem Text
  const all = found.length ? found : [...document.querySelectorAll("div, span")].filter((el) => ok(el, LEADER_EN));
  return all.filter((el) => ![...el.querySelectorAll("*")].some((c) => all.includes(c)));
}

// Macht den gewählten Spieler zum Party-Leader. Wird erst aufgerufen, wenn er in der neuen Lobby ist.
async function makeLeader(name) {
  setStatus(say("makingLeader", { name }));
  // 1) Zeile des Spielers im Party-Panel finden, das Panel bei Bedarf wieder öffnen
  let row = await waitFor(() => findPartyRow(name), 3000, 200);
  if (!row) { await openPartyChat(); row = await waitFor(() => findPartyRow(name), 5000, 200); }
  if (!row) return false;

  // 2) Spieler anklicken und im neu erschienenen Menü den Leader-Eintrag suchen
  const before = new Set(leaderItems());        // was schon vorher da war, gehört nicht zum Menü dieses Spielers
  const findItem = () => row && leaderItems().find((el) => row.contains(el) || (!before.has(el) && aboutPlayer(el, name, row)));
  const BUTTONS = "button, [role=button]";
  let item = findItem();
  // Nur die Zeile selbst anklicken, nie das Profilbild: dort sitzt bei offenen Einladungen das X zum Abbrechen
  for (let i = 0; i < 2 && !item; i++) {
    row = findPartyRow(name);
    if (!row) break;
    await trustedClick(row);
    item = await waitFor(findItem, 2500, 80);
  }
  if (!item) {
    detachDebugger();
    return false;
  }
  const itemEl = item.closest(MENU_ITEM) || item;
  // Direkt darunter steht "Remove from party": nur klicken, wenn der Eintrag ruhig steht und wirklich getroffen wird
  if (!(await settled(itemEl))) { detachDebugger(); return false; }
  await trustedClick(itemEl);

  // 3) Fenster "Make <Spieler> the new party leader" mit Confirm bestätigen
  const findConfirm = () => [...document.querySelectorAll(BUTTONS)].find((el) =>
    visible(el) && !el.disabled && CONFIRM.test((el.textContent || "").trim()) && aboutPlayer(el, name, row));
  let ok = false;
  if (await waitFor(findConfirm, 8000, 100)) {
    for (let i = 1; i <= 3 && !ok; i++) {
      const btn = findConfirm();
      if (btn && (await settled(btn))) {
        await trustedClick(btn);
      }
      ok = !!(await waitFor(() => !findConfirm(), 3000, 100));
    }
  }
  detachDebugger();
  return ok;
}

// Schließt das kleine Spielerfenster (Name, Profil, Nachricht), das nach dem Leader-Wechsel offen bleibt
async function closePlayerPopup(name) {
  const isMessage = uiText(/^\s*message\s*$/i, "is", "message");
  const findX = () => {
    const row = findAnyRow(name, true);
    const icons = new Set([...document.querySelectorAll("button, [role=button], svg")].map((el) => el.closest("button, [role=button]") || el));
    return [...icons].find((el) => {
      const r = el.getBoundingClientRect();
      if (!visible(el) || r.width > 48 || r.height > 48 || (el.textContent || "").trim() || !onTop(el) || (row && row.contains(el))) return false;
      // Fenster = nächster Kasten mit dem Namen des Spielers und dem Eintrag "Message"; das X sitzt oben rechts darin
      for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
        const b = box.getBoundingClientRect();
        if (b.width > 450 || (row && box.contains(row))) return false;
        if (b.width < 180 || !(box.textContent || "").toLowerCase().includes(name.toLowerCase())) continue;
        if (![...box.querySelectorAll("*")].some((e) => isMessage.test((e.textContent || "").trim()))) continue;
        return b.right - r.right <= 60 && r.top - b.top <= 60;
      }
      return false;
    });
  };
  let x = await waitFor(findX, 2000, 100);
  if (!x) return true;
  const closed = () => waitFor(() => !findX(), 1500, 50);
  realClick(x);
  let ok = await closed();
  if (!ok && (x = findX())) { await trustedClick(x); ok = await closed(); }
  if (!ok) { await trustedKey("Escape"); ok = await closed(); }
  detachDebugger();
  return !!ok;
}

async function run() {
  watchButton();
  const state = JSON.parse(sessionStorage.getItem("bigLobbyStateV2") || "null");

  const onClub = !!getClubId() && location.pathname.includes("/club/" + getClubId());
  if (state && onClub) {
    setStatus(say("openingClub"));
    if (!location.pathname.includes("/parties")) { location.href = getClubUrl(); return; } // z. B. nach Weiterleitung
    sessionStorage.removeItem("bigLobbyStateV2");
    forceLtr();
    try {
      await sleep(600); // kurz warten, createLobby() wartet selbst auf den Create-Button
      let members = state.members;
      await createLobby();
      detachDebugger();
      await sleep(1200);
      const me = (readPartyPanelNames()[0] || CONFIG.MY_NICKNAME || "").toLowerCase();
      members = members.filter((n) => n.toLowerCase() !== me);
      if (!members.length) {
        notice(say("lobbyCreated"), say("nobodyToInvite"), DONE_TIME);
        return;
      }
      const leader = state.leader || "";   // nur gesetzt, wenn der Spieler beim Start in der Party war
      const missed = await inviteMembers(members);
      await closeInvitePanel();
      const count = members.length - missed.length, details = [];
      let problem = missed.length > 0;
      if (missed.length) details.push(say("notInvited", { names: missed.join(", ") }));
      if (leader && leader.toLowerCase() !== me && !missed.includes(leader)) {
        const joined = await waitForJoined(leader);
        if (joined !== "joined") {
          details.push(say("leaderUnchanged"));
          if (joined === "timeout") problem = true;
        } else {
          const ok = await makeLeader(leader);
          await closePlayerPopup(leader);
          details.push(say(ok ? "leaderIs" : "leaderFailed", { name: leader }));
          if (!ok) problem = true;
        }
      }
      notice(say(missed.length ? "someInvited" : "playersInvited", { n: count, total: members.length }),
        details.join("\n"), problem ? 0 : DONE_TIME);
    } catch (e) {
      detachDebugger();
      if (e.shown) noticeWhile(e.message, e.shown); else notice(e.message);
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

// Arabisch: Faceit spiegelt die Seite. Während des Ablaufs links-nach-rechts anzeigen, damit alle Positionen stimmen
const forceLtr = () => { if (document.documentElement.dir === "rtl") document.documentElement.dir = "ltr"; };

// ---- Von jeder Seite starten: erst links oben auf "Play" klicken, nur dort steht die eigene Party ----
const PLAY_KEY = "bigLobbyPlay";           // merkt sich den Start, falls Faceit beim Seitenwechsel neu lädt
const PLAY_TIMEOUT = 20000;
const MATCH_RUNNING = ["CHECK_IN", "CAPTAIN_PICK", "SUBSTITUTION", "VOTING", "CONFIGURING", "READY", "ONGOING"];

// "Play" oben in der Seitenleiste, sonst der oberste Link zur Play-Seite (andere Sprachen)
function findPlayButton() {
  const top = (list) => list.filter((el) => visible(el) && sideOffset(el) < 260 && el.getBoundingClientRect().width < 320)
    .sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top)[0];
  const word = top([...document.querySelectorAll("a, button, div, span, p, h1, h2, h3, h4")]
    .filter((el) => !el.firstElementChild && /^\s*play\s*$/i.test(el.textContent)));
  if (word) return word.closest("a, button, [role=button]") || word;
  return top([...document.querySelectorAll('a[href*="/matchmaking"]')]);
}

// Läuft in diesem Matchroom gerade ein Match, in dem der Nutzer mitspielt?
async function inRunningMatch() {
  const id = roomId(), me = (myNickname() || "").toLowerCase();
  if (!id || !me) return false;
  try {
    const res = await fetch("/api/match/v2/match/" + id, { credentials: "include", cache: "no-store" });
    const match = res.ok ? (await res.json()).payload || {} : {};
    return MATCH_RUNNING.includes(match.state) && Object.values(match.teams || {}).some((t) =>
      (t.roster || []).some((p) => String(p.nickname || "").toLowerCase() === me));
  } catch (e) { return false; }
}

async function openPlayPage(leader) {
  setStatus(say("openingPlay"));
  if (await inRunningMatch()) throw new Error(say("finishMatch"));
  sessionStorage.setItem(PLAY_KEY, JSON.stringify({ leader, time: Date.now() }));
  try {
    const play = findPlayButton();
    if (play) realClick(play);
    if (play && (await waitFor(isMatchmaking, 4000))) return;
    location.href = "https://www.faceit.com/" + (urlLang() || "en") + "/matchmaking";
    if (!(await waitFor(isMatchmaking, PLAY_TIMEOUT))) throw new Error(say("playFailed"));
  } finally { sessionStorage.removeItem(PLAY_KEY); }    // beim Neuladen läuft das hier nicht, dann macht run() weiter
}

// Wartet, bis die eigene Party auf den Karten steht und sich eine Sekunde lang nicht mehr ändert.
// oldBox = Karten der vorherigen Seite, zum Beispiel eine fremde Party im Club
async function waitForParty(oldBox) {
  const start = Date.now();
  let last = "", since = 0;
  while (Date.now() - start < PLAY_TIMEOUT) {
    const box = partyCardBox();
    const names = box && box !== oldBox ? readPartyCards() : [];
    const me = (myNickname() || "").toLowerCase();
    // Eigener Name nicht zu erkennen: nach 8 Sekunden trotzdem nehmen, auf der Play-Seite steht nur die eigene Party
    const mine = names.length > 0 && (names.some((n) => n.toLowerCase() === me) || Date.now() - start > 8000);
    const key = mine ? JSON.stringify(names) : "";
    if (key !== last) { last = key; since = Date.now(); }
    if (key && Date.now() - since >= 1000) return names;
    await sleep(100);
  }
  throw new Error(say("partyFailed"));
}

// Faceit hat beim Wechsel zu "Play" neu geladen: dort weitermachen
function resumeFromPlay() {
  const saved = JSON.parse(sessionStorage.getItem(PLAY_KEY) || "null");
  sessionStorage.removeItem(PLAY_KEY);
  if (saved && isMatchmaking() && Date.now() - saved.time < 60000) launch(saved.leader, true);
}

const launch = (leader, fromPlay) => startBigLobby(leader, fromPlay).catch((e) => notice(e.message));

// ---- Ablauf beim Klick ----
async function startBigLobby(leader = "", fromPlay = false) {
  let members = [];
  if (fromPlay || !isMatchmaking()) {
    const oldBox = fromPlay ? null : partyCardBox();
    if (!fromPlay) await openPlayPage(leader);
    setStatus(say("readingParty"));
    members = await waitForParty(oldBox);
  }
  forceLtr();
  setStatus(say("readingParty"));
  if (!members.length) members = readPartyCards();
  if (!members.length) members = getPartyMembers();
  if (!members.length) {
    await openPartyChat();
    await sleep(500);
    members = readPartyPanelNames();
  }
  if (!members.length) throw new Error(say("noMembers"));
  localStorage.setItem("bigLobbyNames", members.join(", "));
  sessionStorage.setItem("bigLobbyStateV2", JSON.stringify({ members, leader: members.some((n) => n.toLowerCase() === leader.toLowerCase()) ? leader : "" }));

  setStatus(say("openingClub"));
  // Gewählten Club in der Seitenleiste anklicken (dafür bei Bedarf "N more" aufklappen)
  const clubLink = () => (clubsSection() || document).querySelector('a[href*="/club/' + getClubId() + '"]');
  const cl = clubLink();
  if (cl && visible(cl) && !location.pathname.includes("/club/" + getClubId())) {
    realClick(cl);
    await sleep(900);
  }
  if (location.pathname.includes("/club/" + getClubId()) && location.pathname.includes("/parties")) run();
  else location.href = getClubUrl();
}

// ---- Button im Elobrothers-Stil (dunkel, weiß, Limette), auf jeder Seite ----
const isMatchmaking = () => /\/matchmaking(\/|$)/.test(location.pathname);

function addButton() {
  const old = document.getElementById("big-lobby-host");
  if (old) {
    if (versionNumber(old.dataset.version) >= versionNumber(VERSION)) return;
    old.remove();   // ältere Version der Erweiterung: ihren Button ersetzen
  }
  const host = document.createElement("div");
  host.id = "big-lobby-host";
  host.dataset.version = VERSION;
  Object.assign(host.style, { position: "fixed", zIndex: 2147483647 });
  const root = host.attachShadow({ mode: "open" });
  const opts = (sel) => Array.from({ length: 10 }, (_, i) =>
    '<option value="' + (i + 1) + '"' + (i + 1 === sel ? " selected" : "") + ">" + (i + 1) + "</option>").join("");
  const st = loadSettings();
  const LOGO = `<svg class="logo" viewBox="83.1 154.3 353.7 210.7" aria-hidden="true"><path fill="currentColor" d="M 83.1,154.7 H 218.5 L 313.9,316.9 H 364.2 C 374.5,316.9 382.9,309.0 382.9,298.5 C 382.9,288.0 374.7,279.9 364.2,279.9 H 312.5 L 287.7,238.0 H 357.2 C 367.0,238.0 374.7,230.2 374.7,220.4 C 374.7,210.7 367.0,203.0 357.2,203.0 H 267.6 L 239.0,154.3 H 385.9 C 411.0,154.3 431.2,174.4 431.2,195.6 V 220.0 C 431.2,239.1 421.8,252.0 406.5,258.4 C 427.2,264.5 436.8,281.3 436.8,301.7 V 326.3 C 436.8,350.0 415.7,365.0 385.5,365.0 H 285.2 L 189.6,203.3 H 83.1 Z M 83.1,238.0 H 189.5 L 214.0,279.9 H 83.1 Z M 83.1,316.9 H 235.8 L 264.2,365.0 H 83.1 Z"/></svg>`;
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      .wrap { position: relative; font-family: Inter, "Segoe UI", Arial, sans-serif; color: #fff; }
      /* .pop reicht bis zum Button, damit das Menü auf dem Weg dorthin offen bleibt */
      .pop { position: absolute; right: 0; bottom: 100%; padding-bottom: 8px; visibility: hidden; opacity: 0; transform: translateY(6px);
        transition: opacity .16s ease, transform .16s ease, visibility 0s linear .16s; }
      .wrap:hover .pop { visibility: visible; opacity: 1; transform: none; transition: opacity .2s ease, transform .2s ease, visibility 0s; }
      .wrap.dragging .pop, .wrap.moved .pop, .wrap.news .pop { visibility: hidden; opacity: 0; transition: none; }
      .wrap.dragging .btn { cursor: grabbing; }
      .menu { width: 270px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #34425f transparent; padding: 14px;
        background: #0b1020; border: 1px solid #263149; border-radius: 10px;
        box-shadow: 0 10px 30px rgba(0,0,0,.55); }
      .title { display: flex; align-items: center; gap: 9px; font-family: "Bebas Neue", Oswald, Impact, "Arial Narrow", sans-serif;
        font-size: 22px; letter-spacing: .5px; text-transform: uppercase; color: #ffffff; margin: 0 0 2px; }
      .logo { height: 18px; width: auto; flex: none; }
      .sub { font-size: 12px; color: #a3adc2; margin: 0 0 12px; }
      .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 8px 0; font-size: 14px; }
      select { background: #141b2e; color: #fff; border: 1px solid #2f3b57; border-radius: 6px;
        padding: 6px 10px; font-size: 14px; min-width: 76px; }
      option:disabled { color: #56617c; }
      select:focus { outline: 1px solid #8ea2d0; }
      .sw { position: relative; flex: none; width: 40px; height: 22px; display: inline-block; }
      .sw input { opacity: 0; width: 0; height: 0; position: absolute; }
      .sw i { position: absolute; inset: 0; background: #2a3550; border-radius: 22px; cursor: pointer; transition: background .15s; }
      .sw i::after { content: ""; position: absolute; width: 16px; height: 16px; left: 3px; top: 3px; background: #fff; border-radius: 50%; transition: transform .15s; }
      .sw input:checked + i { background: #5b78c7; }
      .sw input:checked + i::after { transform: translateX(18px); }
      [dir="rtl"] .sw { transform: scaleX(-1); }
      .field { margin-top: 8px; }
      .field label { display: block; font-size: 12px; color: #a3adc2; margin-bottom: 4px; }
      .field input { width: 100%; background: #141b2e; color: #fff; border: 1px solid #2f3b57;
        border-radius: 6px; padding: 6px 8px; font-size: 12px; }
      .field input:focus { outline: 1px solid #8ea2d0; }
      .field .head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
      .err { font-size: 11px; color: #ff8a8a; }
      .brand { margin-top: 5px; font-size: 11px; letter-spacing: .4px; color: #8b97b0; }
      /* Drei Ansichten liegen übereinander: .mark (Logo), .name ("Convert Lobby", beim Drüberfahren), .status (Plugin arbeitet) */
      .btn { position: relative; display: block; height: 46px; margin: 0; padding: 0; overflow: hidden; cursor: pointer;
        touch-action: none; user-select: none; background: #11182b; color: #ffffff; border: 1px solid #34425f; border-radius: 8px;
        transition: width .24s cubic-bezier(.2,0,0,1), height .24s cubic-bezier(.2,0,0,1), background-color .2s ease, border-color .2s ease; }
      .btn:hover { background: #1b2742; border-color: #6a7fae; }
      .btn:focus-visible { outline: 2px solid #8ea2d0; outline-offset: 2px; }
      .btn.busy { cursor: default; }
      .btn.done { cursor: pointer; }
      .view { position: absolute; top: 0; left: 50%; height: 100%; width: max-content; padding: 0 18px; display: flex; align-items: center;
        opacity: 0; transform: translateX(-50%); transition: opacity .14s ease; }
      .btn:not(.busy):not(.open):not(.news) .mark, .btn.open:not(.busy):not(.news) .name, .btn.news .notes, .btn.busy .status { opacity: 1; transition: opacity .2s ease .06s; }
      .mark .logo { height: 24px; }
      .name { font-family: "Bebas Neue", Oswald, Impact, "Arial Narrow", sans-serif; font-size: 20px; letter-spacing: .6px; text-transform: uppercase; }
      .status { gap: 12px; max-width: min(358px, 100vw - 18px); font-family: Inter, "Segoe UI", Arial, sans-serif; font-size: 14px; font-weight: 600; text-align: start; }
      .txt { min-width: 0; }
      .txt.fresh { animation: fade .2s ease .06s backwards; }
      .txt.old { position: absolute; animation: fade .14s ease reverse forwards; }
      .label { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .hint { display: block; font-size: 11px; font-weight: 400; color: #a3adc2; }
      .hint:empty { display: none; }
      .btn.done .label { white-space: normal; }
      .btn.done .hint { white-space: pre-line; overflow-wrap: anywhere; line-height: 1.4; margin-top: 2px; }
      /* Patch Notes nach einem Update */
      .btn.news { cursor: default; background: #0b1020; border-color: #34425f; border-radius: 10px; }
      .notes { display: block; height: auto; max-height: 100%; width: min(320px, 100vw - 18px); padding: 16px; overflow-y: auto; scrollbar-width: thin;
        scrollbar-color: #34425f transparent; overscroll-behavior: contain; pointer-events: none; font: 13px/1.45 Inter, "Segoe UI", Arial, sans-serif; text-align: start; }
      .btn.news .notes { pointer-events: auto; }
      .notes b, .notes small, .notes i { display: block; font-style: normal; }
      .notes b { font-size: 16px; font-weight: 600; line-height: 1.3; }
      .notes small { margin: 2px 0 12px; font-size: 12px; color: #a3adc2; }
      .notes i + small { margin-top: 14px; padding-top: 12px; border-top: 1px solid #1f2942; }      /* älterer Eintrag */
      .notes i { position: relative; margin: 8px 0; padding-inline-start: 14px; color: #dbe1ee; overflow-wrap: anywhere; }
      .notes i::before { content: ""; position: absolute; inset-inline-start: 0; top: .55em; width: 5px; height: 5px; border-radius: 50%; background: #8ea2d0; }
      .foot { position: sticky; bottom: -16px; display: block; margin: 0 -16px -16px; padding: 14px 16px 16px; background: #0b1020; }      /* bleibt beim Scrollen sichtbar */
      .ok { display: block; padding: 8px 12px; background: #1b2742; border: 1px solid #34425f; border-radius: 6px; font-weight: 600;
        text-align: center; cursor: pointer; transition: background-color .2s ease, border-color .2s ease; }
      .ok:hover { background: #24345a; border-color: #6a7fae; }
      .spin { flex: none; width: 20px; height: 20px; border-radius: 50%; border: 3px solid #34425f; border-top-color: #8ea2d0; }
      .btn.done .spin { display: none; }
      .btn.busy .spin { animation: turn .8s linear infinite; }
      @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
      @media (prefers-reduced-motion: reduce) { .btn, .view, .pop, .wrap:hover .pop { transition: none !important; } .txt.fresh, .txt.old { animation-duration: 1ms; animation-delay: 0s; } }
      @keyframes turn { to { transform: rotate(360deg); } }
    </style>
    <div class="wrap">
      <div class="pop"><div class="menu">
        <p class="title">${LOGO}Convert Lobby</p>
        <p class="sub"><span data-say="settings"></span> · v${VERSION}</p>
        <div class="row"><span data-say="levelFrom"></span><select id="from">${opts(st.from)}</select></div>
        <div class="row"><span data-say="levelTo"></span><select id="to">${opts(st.to)}</select></div>
        <div class="row"><span data-say="verification"></span><label class="sw"><input type="checkbox" id="verify" ${st.verify ? "checked" : ""}><i></i></label></div>
        <div class="row"><span data-say="voiceRequired"></span><label class="sw"><input type="checkbox" id="voice" ${st.voice ? "checked" : ""}><i></i></label></div>
        <div class="row"><span data-say="publish"></span><label class="sw"><input type="checkbox" id="publish" ${st.publish ? "checked" : ""}><i></i></label></div>
        <div class="field"><div class="head"><label for="club" data-say="clubs"></label><span class="err" id="clubErr"></span></div>
          <select id="club" style="width:100%"></select></div>
        <div class="field"><div class="head"><label for="leader" data-say="partyLeader"></label></div>
          <select id="leader" style="width:100%"></select></div>
        <div class="brand" style="margin-top:8px">by elobrother taiZen</div>
        
      </div></div>
      <button class="btn" id="go" aria-label="Convert Lobby"><span class="view mark">${LOGO}</span><span class="view name">Convert Lobby</span><span class="view status"><i class="spin"></i><span class="txt"><span class="label"></span><span class="hint"></span></span></span><span class="view notes"></span></button>
    </div>`;
  const fromEl = root.getElementById("from");
  const toEl = root.getElementById("to");
  // "Level from" darf nicht höher sein als "Level to": höhere Level ausgrauen
  const greyOut = () => [...fromEl.options].forEach((o) => { o.disabled = Number(o.value) > Number(toEl.value); });
  greyOut();
  const onChange = (changed) => {
    let from = Number(fromEl.value), to = Number(toEl.value);
    if (from > to) { if (changed === "from") to = from; else from = to; }
    fromEl.value = from; toEl.value = to;
    st.from = from; st.to = to;
    greyOut();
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
    if (cur && !list.some((c) => c.id === cur)) list = [{ id: cur, name: say("selectedClub") }, ...list];
    clubEl.innerHTML = (cur ? "" : '<option value="" disabled selected>' + say("chooseClub") + "</option>") + list.map((c) =>
      '<option value="' + c.id + '"' + (c.id === cur ? " selected" : "") + ">" + c.name.replace(/</g, "&lt;") + "</option>").join("");
    clubErr.textContent = list.length > 1 ? "" : say("clubsHint");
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
  clubEl.onchange = () => { localStorage.setItem("bigLobbyClubId", clubEl.value); };
  // Party-Leader: Spieler der aktuellen Party (Karten) plus die zuletzt gemerkten Namen
  const leaderEl = root.getElementById("leader");
  let party = null, goneSince = 0, shown = "";      // party = zuletzt erkannte Party (nur bis zum Neuladen der Seite)
  const fillLeaders = () => {
    const now = currentParty();
    if (now) party = now;
    const cur = loadSettings().leader || "";
    const inParty = (n) => !!party && party.some((x) => x.toLowerCase() === n.toLowerCase());
    // Gewählter Spieler ist seit 10 Sekunden nicht mehr in der Party: Auswahl vergessen (nicht während das Plugin arbeitet)
    if (now && cur && !inParty(cur) && !working()) {
      if (!goneSince) goneSince = Date.now();
      else if (Date.now() - goneSince > 10000) { st.leader = ""; saveSettings(st); goneSince = 0; }
    } else goneSince = 0;
    if (root.activeElement === leaderEl) return;     // nicht stören, solange die Auswahl offen ist
    const mine = myNickname() || say("me");
    const names = [...new Set(party || [])].filter((n) => n.toLowerCase() !== mine.toLowerCase());
    const key = JSON.stringify([mine, names, cur]);
    if (key === shown) return;
    shown = key;
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    leaderEl.innerHTML = '<option value="">' + esc(mine) + '</option>' +
      names.map((n) => '<option value="' + esc(n) + '"' + (n.toLowerCase() === cur.toLowerCase() ? " selected" : "") + ">" + esc(n) + "</option>").join("");
  };
  fillLeaders();
  setInterval(fillLeaders, 1500);
  const wrapEl = root.querySelector(".wrap");
  wrapEl.addEventListener("mouseenter", fillLeaders);
  leaderEl.onchange = () => { st.leader = leaderEl.value; saveSettings(st); leaderEl.blur(); };
  root.getElementById("go").onclick = (e) => {
    if (joinWait) { joinWait.stop = true; return; }   // läuft noch das Warten auf den neuen Leader: nur abbrechen
    if (working()) return;                            // Plugin arbeitet schon: nicht doppelt starten
    if (statusText) { setStatus(null); return; }      // Klick auf eine Meldung schließt sie
    if (newsOpen) {                                   // Patch Notes: nur "OK" (oder die Tastatur) schließt sie
      const r = root.querySelector(".ok").getBoundingClientRect();
      if (e.detail && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) return;
      if (e.detail) wrapEl.classList.add("moved");                  // Menü erst wieder zeigen, wenn die Maus neu auf den Button kommt
      closeNews();
      return;
    }
    if (!getClubId()) {                               // ohne Auswahl nichts starten, der Nutzer entscheidet selbst
      notice(say("chooseClubFirst"), "", 4000);
      return;
    }
    leaderEl.blur(); fillLeaders();
    launch(leaderEl.value);
  };
  // Maus über Button oder Menü (oder Tastatur-Fokus): Name statt Logo zeigen
  const goEl = root.getElementById("go");
  const showName = () => { goEl.classList.toggle("open", wrapEl.matches(":hover") || goEl.matches(":focus-visible")); fitButton(goEl); };
  ["mouseenter", "mouseleave", "focusin", "focusout"].forEach((t) => wrapEl.addEventListener(t, showName));
  document.body.appendChild(host);
  onLanguage(() => {
    translate(root);
    root.querySelectorAll(".menu, .status, .notes").forEach((el) => { el.dir = uiDir(); });
    fillClubs();
    fillLeaders();
    renderStatus();      // passt auch die Größe an
  });
  makeMovable(host, wrapEl, goEl);
  renderStatus();
  const sizes = new ResizeObserver(() => fitButton(goEl));     // Text geändert oder Schrift nachgeladen
  root.querySelectorAll(".view").forEach((v) => sizes.observe(v));
}

// ---- Button mit gedrückter Maustaste verschieben ----
// Gemerkt wird der Abstand zum jeweils näheren Rand. So bleibt der Button am Rand, wenn sich die Fenstergröße ändert.
const EDGE = 8, MENU_GAP = 8, DRAG_START = 5;
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
function loadButtonPos() {
  const d = { x: "right", dx: 20, y: "bottom", dy: 20 };
  try {
    const p = JSON.parse(localStorage.getItem("bigLobbyButtonPos"));
    const ok = p && ["left", "right"].includes(p.x) && ["top", "bottom"].includes(p.y) && Number.isFinite(p.dx) && Number.isFinite(p.dy);
    return ok ? p : d;
  } catch (e) { return d; }
}
function makeMovable(host, wrap, btn) {
  const pop = wrap.querySelector(".pop"), menu = wrap.querySelector(".menu");
  let pos = loadButtonPos(), grab = null;
  const view = () => ({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight });
  const btnWidth = () => parseFloat(btn.style.width) || btn.offsetWidth;   // Zielbreite, auch während des Übergangs

  // Button setzen, immer ganz im sichtbaren Bereich
  const place = () => {
    const v = view();
    const dx = clamp(pos.dx, EDGE, Math.max(EDGE, v.w - btnWidth() - EDGE));
    const dy = clamp(pos.dy, EDGE, Math.max(EDGE, v.h - btn.offsetHeight - EDGE));
    Object.assign(host.style, { left: "auto", right: "auto", top: "auto", bottom: "auto", [pos.x]: dx + "px", [pos.y]: dy + "px" });
    placeMenu(v, dx, dy);
  };
  // Menü dorthin, wo Platz ist: über den Button, darunter, sonst daneben
  const placeMenu = (v, dx, dy) => {
    const h = btn.offsetHeight, w = btnWidth(), menuW = menu.offsetWidth;
    menu.style.maxHeight = "none";
    const need = menu.offsetHeight + MENU_GAP + EDGE;
    const top = pos.y === "top" ? dy : v.h - dy - h;
    const left = pos.x === "left" ? dx : v.w - dx - w;
    const above = top, below = v.h - top - h;
    const css = { left: "auto", right: "auto", top: "auto", bottom: "auto", padding: "0" };
    const beside = v.w - dx - w >= menuW + MENU_GAP + EDGE;
    if (above < need && below < need && beside) {
      const maxH = v.h - 2 * EDGE;
      menu.style.maxHeight = maxH + "px";
      const menuTop = clamp(top + h / 2 - menu.offsetHeight / 2, EDGE, Math.max(EDGE, v.h - EDGE - menu.offsetHeight));
      css.top = menuTop - top + "px";
      css[pos.x] = "100%";
      css[pos.x === "left" ? "paddingLeft" : "paddingRight"] = MENU_GAP + "px";
    } else {
      const up = above >= need || above >= below;
      menu.style.maxHeight = Math.max(80, (up ? above : below) - MENU_GAP - EDGE) + "px";
      css[up ? "bottom" : "top"] = "100%";
      css[up ? "paddingBottom" : "paddingTop"] = MENU_GAP + "px";
      css.left = clamp(pos.x === "left" ? left : left + w - menuW, EDGE, Math.max(EDGE, v.w - EDGE - menuW)) - left + "px";
      // Am rechten Rand rechts ausrichten, damit das Menü beim Breiterwerden des Buttons ruhig stehen bleibt
      if (pos.x === "right") { css.right = left + w - menuW >= EDGE ? "0" : left + w - EDGE - menuW + "px"; css.left = "auto"; }
    }
    Object.assign(pop.style, css);
  };

  btn.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const inner = e.target;                // Rollbalken der Patch Notes: nicht verschieben
    if (inner.classList.contains("notes") && (e.offsetX < 0 || e.offsetX >= inner.clientWidth)) return;
    const r = btn.getBoundingClientRect();
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, fx: (e.clientX - r.left) / r.width, oy: e.clientY - r.top, moved: false };
    btn.setPointerCapture(e.pointerId);
  });
  btn.addEventListener("pointermove", (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    if (!grab.moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < DRAG_START) return;
    grab.moved = true;
    wrap.classList.add("dragging");
    const v = view(), w = btnWidth(), h = btn.offsetHeight;
    const left = clamp(e.clientX - grab.fx * w, EDGE, Math.max(EDGE, v.w - w - EDGE));
    const top = clamp(e.clientY - grab.oy, EDGE, Math.max(EDGE, v.h - h - EDGE));
    const isLeft = left + w / 2 < v.w / 2, isTop = top + h / 2 < v.h / 2;
    pos = { x: isLeft ? "left" : "right", dx: Math.round(isLeft ? left : v.w - left - w),
      y: isTop ? "top" : "bottom", dy: Math.round(isTop ? top : v.h - top - h) };
    place();
  });
  let skipClick = false;
  const drop = (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    const moved = grab.moved;
    grab = null;
    if (!moved) return;
    wrap.classList.remove("dragging");
    wrap.classList.add("moved");         // Menü erst wieder zeigen, wenn die Maus neu auf den Button kommt
    localStorage.setItem("bigLobbyButtonPos", JSON.stringify(pos));
    skipClick = true;                    // Loslassen nach dem Verschieben ist kein Klick
    setTimeout(() => { skipClick = false; }, 0);
  };
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => btn.addEventListener(t, drop));
  wrap.addEventListener("click", (e) => { if (skipClick) { e.stopPropagation(); e.preventDefault(); } }, true);
  wrap.addEventListener("mouseleave", () => wrap.classList.remove("moved"));
  wrap.addEventListener("mouseenter", place);
  window.addEventListener("resize", () => { fitButton(btn); place(); });
  new ResizeObserver(place).observe(btn);     // Button wird breiter oder schmaler (Name, Status)
  place();
}

// Button nur auf der Matchmaking-Seite zeigen (Seite wechselt ohne Neuladen, daher regelmäßig prüfen)
function watchButton() {
  const update = () => {
    const host = document.getElementById("big-lobby-host");
    if (document.body && (!host || versionNumber(host.dataset.version) < versionNumber(VERSION))) addButton();   // immer anzeigen, bei Bedarf neu einfügen
  };
  update();
  setInterval(update, 800);
}

run();
resumeFromPlay();

onLanguage(showSoon);    // Anzeigen im Matchroom in der neuen Sprache zeigen
