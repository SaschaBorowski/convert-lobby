// Patch Notes: Nach einem Update wächst der Logo-Button einmalig zu einem Feld mit den Neuerungen auf, "OK" macht ihn wieder klein.
// Version und Punkte stehen in news.js, die Texte in texts.js. Das Hintergrund-Skript legt nach dem Update "news" im Speicher ab,
// alle Versionen, die der Nutzer noch nicht gelesen hat. "OK" oder die Seite "What's new" im Plugin-Menü löscht es wieder (gilt für alle Tabs).
let newsUnread = [], newsTimer = 0;

function fillNews(box) {
  const add = (tag, text, cls = "") => { const el = document.createElement(tag); el.textContent = text; el.className = cls; return el; };
  const foot = add("span", "", "foot");
  foot.append(add("span", "OK", "ok"));
  const parts = [add("b", say("newsTitle")), ...newsUnread.flatMap(({ version, date, items }) => [
    add("small", "v" + version + " · \u2068" + sayDate(date, "long") + "\u2069"), ...items.map((key) => add("i", say(key)))]), foot];
  const text = parts.map((el) => el.textContent).join("\n");
  if (box.dataset.text === text) return;      // steht schon da
  box.dataset.text = text;
  box.replaceChildren(...parts);
}

// Im Matchroom bleibt der Button klein, damit er dort nichts verdeckt
function updateNews() {
  const open = newsUnread.length > 0 && !/\/room\//.test(location.pathname);
  if (open === newsOpen) return;
  newsOpen = open;
  renderStatus();
}

function setUnread(entries) {
  newsUnread = entries;
  clearInterval(newsTimer);
  if (entries.length) newsTimer = setInterval(updateNews, 500);      // die Seite wechselt ohne Neuladen
  updateNews();
}

function closeNews() {
  setUnread([]);
  chrome.storage.local.remove("news").catch(() => {});
}

chrome.storage.local.get("news").then(({ news }) => setUnread(unreadNews(news)));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.news) setUnread(unreadNews(changes.news.newValue));
});
