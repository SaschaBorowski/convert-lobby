// Menü am Symbol in der Chrome-Leiste. Jede Option liegt unter ihrer id in chrome.storage.local.
const DEFAULTS = { autoAccept: false, autoCopyIp: false, playerFlags: true, totalMatches: true, avgKills: true, avgDamage: true, playedWith: true, playerNotes: true,
  winRateHover: true, winRateList: true, mapTextsOn: true };
// Map Positions: ein Text pro Map. Der Schlüssel ist der Map-Name von Faceit ohne "de_".
const MAPS = { dust2: "Dust 2", mirage: "Mirage", nuke: "Nuke", ancient: "Ancient", inferno: "Inferno", anubis: "Anubis", cache: "Cache", overpass: "Overpass" };

const pages = [...document.querySelectorAll(".page")];
let hideTimer = 0;

function show(id) {
  pages.forEach((page) => { page.hidden = page.id !== id; });
  document.querySelectorAll(".saved").forEach((status) => { status.className = "saved"; status.textContent = ""; });
}

// Sofort bei jeder Änderung speichern, weil das Menü beim Klick daneben ohne Vorwarnung zugeht
async function save(input, data) {
  const status = input.closest(".page").querySelector(".saved");
  let ok = true;
  try { await chrome.storage.local.set(data); } catch { ok = false; }
  clearTimeout(hideTimer);
  status.textContent = say(ok ? "saved" : "notSaved");
  status.className = ok ? "saved on" : "saved on error";
  if (ok) hideTimer = setTimeout(() => status.classList.remove("on"), 2000);
}

document.querySelectorAll(".cat").forEach((button) => {
  button.onclick = () => {
    show(button.dataset.page);
    document.querySelector(`#${button.dataset.page} h1`).focus();
  };
});
document.querySelectorAll(".back").forEach((button) => {
  button.onclick = () => {
    const opener = document.querySelector(`[data-page="${button.closest(".page").id}"]`);
    show(opener.closest(".page").id);      // eine Ebene zurück
    opener.focus();
  };
});

// What's new: dieselben Punkte wie im Logo-Button auf Faceit (news.js). Der Punkt daneben bleibt, bis man sie gesehen hat.
// Neueste zuerst und aufgeklappt, ältere zum Aufklappen.
const newsEntries = NEWS.map((entry, i) => {
  const box = document.getElementById("newsEntry").content.cloneNode(true).firstElementChild;
  box.open = i === 0;
  box.querySelector("small").textContent = "v" + entry.version;
  box.querySelector("ul").append(...entry.items.map((key) => {
    const item = document.createElement("li");
    item.dataset.say = key;
    return item;
  }));
  document.getElementById("newsList").append(box);
  return { entry, box };
});
chrome.storage.local.get("news").then(({ news }) => {
  const unread = unreadNews(news);
  document.getElementById("newsDot").hidden = !unread.length;
  newsEntries.forEach(({ entry, box }) => { box.querySelector(".dot").hidden = !unread.includes(entry); });
});
document.querySelector('[data-page="newsPanel"]').addEventListener("click", () => {
  document.getElementById("newsDot").hidden = true;
  chrome.storage.local.remove("news").catch(() => {});
});

// Sprache: gilt sofort überall, auch in offenen Faceit-Tabs
const languageBox = document.getElementById("language");
Object.entries(LANGUAGES).forEach(([code, name]) => languageBox.append(new Option(name, code)));
languageBox.onchange = () => {
  langChoice = languageBox.value;
  checkLanguage();
  save(languageBox, { language: langChoice });
};
onLanguage(() => {
  document.documentElement.lang = uiLang();
  document.documentElement.dir = uiDir();
  languageBox.value = TEXTS[langChoice] ? langChoice : "auto";
  translate(document);
  newsEntries.forEach(({ entry, box }) => { box.querySelector(".date").textContent = sayDate(entry.date, "long"); });
  document.body.classList.add("lang");
});

document.getElementById("version").textContent = chrome.runtime.getManifest().version;
chrome.storage.local.get({ ...DEFAULTS, mapTexts: {} }).then(({ mapTexts, ...saved }) => {
  Object.keys(DEFAULTS).forEach((key) => {
    const box = document.getElementById(key);
    box.checked = saved[key];
    box.onchange = () => { save(box, { [key]: box.checked }); update(); };
  });
  Object.entries(MAPS).forEach(([key, name]) => {
    const row = document.createElement("label"), title = document.createElement("span"), input = document.createElement("input");
    row.className = "map";
    title.textContent = name;
    input.type = "text";
    input.id = "map-" + key;
    input.maxLength = 300;
    input.autocomplete = "off";
    input.value = mapTexts[key] || "";
    input.oninput = () => { mapTexts[key] = input.value; save(input, { mapTexts }); };
    row.append(title, input);
    document.getElementById("maps").append(row);
  });
  // Hauptschalter neben der Überschrift: an, sobald auf der Seite etwas an ist. Schaltet alles auf der Seite zusammen.
  const mains = [...document.querySelectorAll(".all")].map((main) => ({ main, boxes: [...main.closest(".page").querySelectorAll(".row input")] }));
  mains.forEach(({ main, boxes }) => {
    main.onchange = () => {
      boxes.forEach((box) => { box.checked = main.checked; });
      save(main, Object.fromEntries(boxes.map((box) => [box.id, box.checked])));
    };
  });
  function update() {
    mains.forEach(({ main, boxes }) => { main.checked = boxes.some((box) => box.checked); });
    const send = document.getElementById("mapTextsOn").checked;    // aus: die Texte bleiben gespeichert, werden aber nicht gesendet
    document.querySelectorAll(".map input").forEach((input) => { input.disabled = !send; });
  }
  update();
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("ready")));
});
