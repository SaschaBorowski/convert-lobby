// Faceits Seitenleiste: Eintrag "Match History" unter "Missionen", führt auf die eigene Match History (CS2).
// Der Eintrag ist eine Kopie von Faceits "Missionen" mit unserem Logo und eigenem Text, darum passt er immer zu den Nachbarn.
// Die Farben des Plugins stehen in matchhistory.css.
// Gefunden wird der Platz über die Adresse des Links, nicht über den Text. Den Klick übernimmt matchhistory-click.js.

const HISTORY_MARK = "data-convert-lobby-history";
const HISTORY_PAUSE = 100;                 // ms, so oft wird bei Änderungen der Seite höchstens nachgesehen
const HISTORY_ICON = '<svg viewBox="83.1 154.3 395 210.7" aria-hidden="true"><path fill="currentColor" d="M 83.1,154.7 H 218.5 L 313.9,316.9 H 364.2 C 374.5,316.9 382.9,309.0 382.9,298.5 C 382.9,288.0 374.7,279.9 364.2,279.9 H 312.5 L 287.7,238.0 H 357.2 C 367.0,238.0 374.7,230.2 374.7,220.4 C 374.7,210.7 367.0,203.0 357.2,203.0 H 267.6 L 239.0,154.3 H 385.9 C 411.0,154.3 431.2,174.4 431.2,195.6 V 220.0 C 431.2,239.1 421.8,252.0 406.5,258.4 C 427.2,264.5 436.8,281.3 436.8,301.7 V 326.3 C 436.8,350.0 415.7,365.0 385.5,365.0 H 285.2 L 189.6,203.3 H 83.1 Z M 83.1,238.0 H 189.5 L 214.0,279.9 H 83.1 Z M 83.1,316.9 H 235.8 L 264.2,365.0 H 83.1 Z"/></svg>';     // unser Logo

let historyNick = null, historyTries = 0, historyTimer = 0;

// Name des angemeldeten Spielers, einmal pro Laden der Seite
async function readHistoryNick() {
  historyTries++;
  try {
    const res = await fetch("/api/users/v1/sessions/me", { credentials: "include" });
    if (res.ok) historyNick = ((await res.json()).payload || {}).nickname || null;
  } catch (e) { /* beim nächsten Versuch */ }
  if (historyNick) showHistoryLinks();
  else if (historyTries < 5) setTimeout(readHistoryNick, 3000);
}

function makeHistoryLink(missions) {
  const link = missions.cloneNode(true);
  [...link.attributes].forEach(({ name }) => { if (name !== "class") link.removeAttribute(name); });
  link.setAttribute(HISTORY_MARK, "");
  const label = document.createElement("span");
  const oldIcon = link.querySelector("svg"), content = link.children[1];
  if (oldIcon && content && !content.contains(oldIcon)) {
    const icon = new DOMParser().parseFromString(HISTORY_ICON, "text/html").querySelector("svg");
    icon.setAttribute("class", oldIcon.getAttribute("class") || "");
    icon.setAttribute("style", oldIcon.getAttribute("style") || "");
    oldIcon.replaceWith(icon);
    content.replaceChildren(label);
    while (link.children.length > 2) link.lastElementChild.remove();    // z. B. ein Zähler von "Missionen"
  } else link.replaceChildren(label);
  return link;
}

function showHistoryLinks() {
  if (!historyNick) return;
  document.querySelectorAll('nav a[href$="/missions"]').forEach((missions) => {
    let link = missions.nextElementSibling;
    if (!link || !link.hasAttribute(HISTORY_MARK)) missions.after(link = makeHistoryLink(missions));
    const set = (name, value) => { if (link.getAttribute(name) !== value) link.setAttribute(name, value); };
    // Die Sprache in der Adresse ist dieselbe wie bei "Missionen"
    const path = missions.getAttribute("href").replace(/\/missions$/, "") + "/players/" + encodeURIComponent(historyNick) + "/cs2/history";
    set("href", path);
    set("class", missions.className);
    if (location.pathname.toLowerCase() === path.toLowerCase()) set("aria-current", "page");    // Faceit markiert so die offene Seite
    else link.removeAttribute("aria-current");
    const label = link.querySelector("span:not(:has(*))"), text = say("matchHistory");
    if (label && label.textContent !== text) label.textContent = text;
  });
}

// Faceit baut die Leiste öfter neu auf und wechselt Seiten ohne Neuladen
new MutationObserver(() => {
  if (!historyNick || historyTimer) return;
  historyTimer = setTimeout(() => { historyTimer = 0; showHistoryLinks(); }, HISTORY_PAUSE);
}).observe(document.documentElement, { childList: true, subtree: true });

onLanguage(showHistoryLinks);
readHistoryNick();
