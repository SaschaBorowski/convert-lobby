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
  ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach((t) =>
    el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
}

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

// ---- Schritt 2: Lobby erstellen ----
async function createLobby() {
  const createBtn = await waitFor(() => findByText(CONFIG.TEXT_CREATE));
  if (!createBtn) throw new Error('Button "Create" nicht gefunden');
  createBtn.click();
  await sleep(500);

  // Level auf 10 stellen
  const range = document.querySelector('input[type="range"]');
  if (range) {
    range.max = Math.max(Number(range.max) || 0, CONFIG.LEVEL);
    setNativeValue(range, String(CONFIG.LEVEL));
  } else {
    const levelEl = findByText(new RegExp("^\\s*" + CONFIG.LEVEL + "\\s*$"), "button, [role=button], li, span, div");
    if (levelEl) levelEl.click();
    else log("Level-Steuerung nicht gefunden – bitte manuell auf", CONFIG.LEVEL, "stellen.");
  }

  // "Publish in Party Finder" ausschalten
  const label = [...document.querySelectorAll("label, div, span")].find(
    (el) => visible(el) && CONFIG.TEXT_PUBLISH.test(el.textContent || "") && el.textContent.length < 80
  );
  if (label) {
    const box = label.querySelector('input[type="checkbox"], [role="switch"]') ||
      label.parentElement?.querySelector('input[type="checkbox"], [role="switch"]');
    if (box) {
      const on = box.checked === true || box.getAttribute("aria-checked") === "true";
      if (on) box.click();
    } else {
      log("Publish-Schalter nicht gefunden – bitte manuell ausschalten.");
    }
  }
  await sleep(250);

  // Create im Dialog (das letzte "Create" im DOM ist das im Dialog) -> Intents -> Save
  await clickText(CONFIG.TEXT_CONFIRM, "Create (Dialog)", { selector: "button, [role=button]", pick: "last", after: 100 });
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
async function run() {
  const state = JSON.parse(sessionStorage.getItem("bigLobbyState") || "null");

  if (state && location.href.startsWith(CONFIG.CLUB_URL)) {
    sessionStorage.removeItem("bigLobbyState");
    try {
      await sleep(600); // kurz warten, createLobby() wartet selbst auf den Create-Button
      addButton();
      let members = state.members;
      log("Starte mit Mitgliedern:", members);
      await createLobby();
      await sleep(1200);
      const me = (readPartyPanelNames()[0] || CONFIG.MY_NICKNAME || "").toLowerCase();
      members = members.filter((n) => n.toLowerCase() !== me);
      log("Einzuladen:", members);
      if (!members.length) {
        alert("Lobby erstellt, aber niemand zum Einladen (nur du warst in der Party).");
        return;
      }
      await inviteMembers(members);
      alert("Big Lobby fertig. Eingeladen: " + members.join(", "));
    } catch (e) {
      console.error(e);
      alert("Big Lobby: " + e.message + " (Details in der Konsole, F12)");
    }
    return;
  }
  addButton();
}

function addButton() {
  if (document.getElementById("big-lobby-btn")) return;
  const b = document.createElement("button");
  b.id = "big-lobby-btn";
  b.textContent = "Big Lobby";
  Object.assign(b.style, {
    position: "fixed", right: "20px", bottom: "20px", zIndex: 2147483647,
    padding: "10px 16px", background: "#ff5500", color: "#fff", border: "0",
    borderRadius: "6px", fontWeight: "700", cursor: "pointer"
  });
  b.onclick = async () => {
    let members = readPartyCards();
    if (!members.length) members = getPartyMembers();
    if (!members.length) {
      await openPartyChat();          // Party-Panel öffnen und Namen aus der Spielerliste lesen
      await sleep(500);
      members = readPartyPanelNames();
    }
    if (!members.length) {
      const saved = localStorage.getItem("bigLobbyNames") || "";
      const input = prompt("Keine Party-Mitglieder gefunden. Namen eintragen (mit Komma getrennt):", saved);
      if (input === null) return;
      members = input.split(",").map((n) => n.trim()).filter(Boolean);
    }
    log("Gefundene Party-Mitglieder:", members);
    localStorage.setItem("bigLobbyNames", members.join(", "));
    sessionStorage.setItem("bigLobbyState", JSON.stringify({ members }));
    if (location.href.startsWith(CONFIG.CLUB_URL)) run();
    else location.href = CONFIG.CLUB_URL;   // wie ein Klick auf den Link
  };
  document.body.appendChild(b);
}

run();
