// Matchroom: eigene Notizen zu anderen Spielern. Sie stehen unter der Karte des Spielers und erscheinen wieder,
// sobald er im nächsten Matchroom dabei ist. Abschaltbar im Menü am Symbol unter "Overlay".
// Gespeichert wird nur in diesem Browser (chrome.storage.local), pro Spieler unter "note:" + Spieler-ID.
// Die ID bleibt gleich, auch wenn der Spieler seinen Namen ändert. Sicherung als Datei: backup.js.
// Den Aufbau { text, nick, time } und den Schlüssel nicht ändern: Nach einem Update müssen alte Notizen lesbar bleiben.
// Nutzt die Helfer aus matchdata.js und content.js.

const NOTE_CLASS = "convert-lobby-note";
const NOTE_KEY = "note:";
const NOTE_TIME = 180;                     // Dauer von Ausfahren und Einfahren in ms
const NOTE_BEHIND = 8;                     // so weit reicht die Zeile links unter das Spielerbild, wie in playernotes.css
const NOTE_LENGTH = 50;                    // so viel lässt sich schreiben; ältere Notizen können länger und mehrzeilig sein, sie bleiben unverändert
const NOTE_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.8 2.7l2.5 2.5L5.5 13l-3 .5.5-3z"/></svg>';

let notesOn = false, noteRoom = null;
let notes = new Map();                     // Spieler-ID -> { text, nick, time }
let noteEditor = null;                     // offenes Fenster: { id, finish }

const isMe = (id) => id === localStorage.getItem("bigLobbyUserGuid");

// Tag, an dem die Notiz geschrieben oder zuletzt geändert wurde, zum Beispiel "31 Dec 2026"
const noteDay = (time) => time ? sayDate(time, "short") : "";

function showNotes() {
  findPlayerRows().forEach(({ box, nick }) => {
    const card = box.closest('[class*="StyledListContentPlayer"]');
    const holder = card && card.parentElement;
    if (!holder) return;
    let line = holder.querySelector(":scope > ." + NOTE_CLASS);
    const id = playerId(nick);
    if (!id || isMe(id)) { if (line) line.remove(); return; }
    if (!line) {
      line = document.createElement("button");
      line.type = "button";
      line.innerHTML = NOTE_ICON + "<span></span><time></time>";
      line.onclick = (e) => {
        e.stopPropagation();
        openNoteEditor(line, line.dataset.player, line.dataset.nick);
      };
      if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
      holder.append(line);
    }
    const note = notes.get(id);
    const text = note ? note.text.replace(/\s+/g, " ") : say("addNote");
    const label = line.querySelector("span");
    line.dataset.player = id;
    line.dataset.nick = nick;
    const look = NOTE_CLASS + (note ? " has-note" : "");
    if (line.className !== look) line.className = look;
    const title = note ? note.text : "";
    if (line.title !== title) line.title = title;
    if (label.textContent !== text) label.textContent = text;
    const date = line.querySelector("time"), day = note ? noteDay(note.time) : "";
    if (date.textContent !== day) date.textContent = day;
    if (date.dir !== uiDir()) date.dir = uiDir();
  });
}

async function saveNote(id, nick, text) {
  if (text) await chrome.storage.local.set({ [NOTE_KEY + id]: { text, nick, time: Date.now() } });
  else await chrome.storage.local.remove(NOTE_KEY + id);
}

// Kleines Fenster an der Notiz. Enter oder ein Klick daneben speichert, Escape verwirft.
async function openNoteEditor(anchor, id, nick) {
  if (noteEditor) {
    const same = noteEditor.id === id;
    if (!await noteEditor.finish(true) || same) return;
  }
  const old = notes.get(id);
  const host = document.createElement("div");
  host.id = "convert-lobby-note-editor";
  Object.assign(host.style, { position: "fixed", zIndex: 2147483646 });
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      /* Schneidet nur an der Seite zur Karte ab, dort fährt das Fenster heraus. Der Schatten bleibt sichtbar. */
      .slot { clip-path: inset(0 -40px -60px -40px); }
      .slot.up { clip-path: inset(-60px -40px 0 -40px); }
      .box { padding: 10px; background: #0d0d0d; border: 1px solid #242424; border-radius: 0 0 4px 4px;
        box-shadow: 0 10px 24px rgba(0,0,0,.75); color: #fff; font: 14px Inter, "Segoe UI", Arial, sans-serif; }
      .up .box { border-radius: 4px 4px 0 0; }
      .was { margin: 0 0 8px; font-size: 12px; color: #a3a3a3; }
      .row { display: flex; align-items: center; gap: 8px; }
      .field { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; height: 32px; padding: 0 10px; background: #1c1c1c; border-radius: 4px; }
      input { flex: 1; min-width: 0; height: 100%; padding: 0; background: none; border: 0; color: #fff; font: inherit; font-size: 13px; outline: none; text-overflow: ellipsis; }
      .count { flex: none; font-size: 11px; font-variant-numeric: tabular-nums; color: #7d7d7d; }
      input::placeholder { color: #8a8a8a; }
      .error { margin: 10px 0 0; font-size: 12px; color: #ff8a8a; }
      button { flex: none; height: 32px; padding: 0 14px; border: 0; border-radius: 4px; background: #303030; color: #fff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; transition: background .16s ease; }
      button:hover { background: #3f3f3f; }
      button:focus-visible { outline: 2px solid #a3a3a3; outline-offset: 2px; }
      .delete { padding: 0 6px; background: none; color: #a3a3a3; }
      .delete svg { display: block; width: 16px; height: 16px; }
      .delete:hover { background: none; color: #fff; }
      [hidden] { display: none; }
    </style>
    <div class="slot"><div class="box" role="dialog" dir="${uiDir()}">
      <div class="was" hidden></div>
      <div class="row"><div class="field"><input type="text" maxlength="${NOTE_LENGTH}" autocomplete="off"><span class="count" dir="ltr" aria-hidden="true"></span></div><button type="button" class="delete" data-say-label="deleteNote" hidden><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.6 8.5h6.8l.6-8.5M6.8 7v3.5M9.2 7v3.5"/></svg></button><button type="button" class="save" data-say="save"></button></div>
      <p class="error" role="alert" data-say="noteFailed" hidden></p>
    </div></div>`;
  const $ = (sel) => root.querySelector(sel);
  const input = $("input");
  translate(root);
  $(".delete").title = say("deleteNote");
  input.placeholder = say("notePlaceholder");
  input.setAttribute("aria-label", say("notePlaceholder"));
  $(".box").setAttribute("aria-label", say("noteFor", { name: nick }));
  $(".box").style.fontFamily = getComputedStyle(anchor).fontFamily;    // Schrift der Seite
  if (old) {
    input.value = old.text.replace(/\s+/g, " ");    // eine Zeile
    $(".delete").hidden = false;
    if (old.nick && old.nick !== nick) { $(".was").textContent = say("formerly", { name: old.nick }); $(".was").hidden = false; }
  }

  const before = input.value.trim();
  const count = () => { $(".count").textContent = input.value.length + "/" + NOTE_LENGTH; };
  input.addEventListener("input", count);
  count();

  const place = () => {
    if (!anchor.isConnected) return;       // Faceit hat die Liste neu gebaut: Fenster bleibt, wo es ist
    // Direkt an der Karte, links und rechts genau so breit wie ihr graues Feld. Liegt über den nächsten Karten, verschiebt sie also nicht.
    const at = anchor.getBoundingClientRect();
    host.style.width = at.width - NOTE_BEHIND + "px";
    host.style.left = at.left + NOTE_BEHIND + "px";
    const height = host.offsetHeight, up = at.bottom + height > innerHeight && at.top >= height;    // unten kein Platz
    $(".slot").classList.toggle("up", up);
    host.style.top = (up ? at.top - height + 1 : at.bottom - 1) + "px";
  };
  // Fährt aus der Karte heraus und beim Schließen wieder hinein.
  const slide = (open) => {
    const closed = { transform: "translateY(" + ($(".slot").classList.contains("up") ? "100%" : "-100%") + ")" };
    const opened = { transform: "none" };
    const time = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : NOTE_TIME;
    return $(".box").animate(open ? [closed, opened] : [opened, closed], { duration: time, easing: open ? "ease-out" : "ease-in", fill: "both" });
  };
  const outside = (e) => { if (!e.composedPath().includes(host) && !anchor.contains(e.target)) finish(true); };
  // Liefert false, wenn das Speichern nicht geklappt hat. Dann bleibt das Fenster mit dem Text offen.
  const finish = async (save, text = input.value.trim()) => {
    if (save && text !== before) {            // unverändert: die gespeicherte Notiz bleibt genau, wie sie ist
      try { await saveNote(id, nick, text); }
      catch (e) {                          // zum Beispiel, wenn die Erweiterung gerade neu geladen wurde
        $(".error").hidden = false;
        place();
        return false;
      }
    }
    if (host.inert) return true;           // schließt schon
    if (noteEditor && noteEditor.finish === finish) noteEditor = null;
    document.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
    host.inert = true;
    host.removeAttribute("id");
    anchor.removeAttribute("aria-expanded");
    const remove = () => host.remove();
    slide(false).finished.then(remove, remove);
    return true;
  };
  // Tastendrücke gehören nur dem Fenster, nicht den Kurzbefehlen der Seite
  ["keydown", "keyup", "keypress"].forEach((type) => host.addEventListener(type, (e) => e.stopPropagation()));
  root.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") finish(false);
    else if (e.key === "Enter" && e.target === input) { e.preventDefault(); finish(true); }
  });
  $(".save").onclick = () => finish(true);
  $(".delete").onclick = () => finish(true, "");
  document.addEventListener("pointerdown", outside, true);
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
  noteEditor = { id, finish };
  anchor.setAttribute("aria-expanded", "true");    // Schrift bleibt hell, solange das Fenster offen ist
  document.body.append(host);
  place();
  slide(true);
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.length, input.value.length);
}

function checkNotes() {
  const now = notesOn && roomId();
  if (now !== noteRoom) {
    noteRoom = now;
    if (noteEditor) noteEditor.finish(true);
  }
  if (now) showNotes();
}

function setNotesOn(on) {
  notesOn = on;
  if (!on) document.querySelectorAll("." + NOTE_CLASS).forEach((line) => line.remove());
  checkNotes();
}

watchRoom(checkNotes);
chrome.storage.local.get(null).then((saved) => {
  notes = new Map(Object.entries(saved).filter(([key]) => key.startsWith(NOTE_KEY)).map(([key, note]) => [key.slice(NOTE_KEY.length), note]));
  setNotesOn(saved.playerNotes !== false);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const changed = Object.keys(changes).filter((key) => key.startsWith(NOTE_KEY));
  changed.forEach((key) => {
    const id = key.slice(NOTE_KEY.length), note = changes[key].newValue;
    if (note) notes.set(id, note); else notes.delete(id);
  });
  if (changes.playerNotes) setNotesOn(changes.playerNotes.newValue !== false);
  else if (changed.length && notesOn) showNotes();
});
