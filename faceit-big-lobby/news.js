// Patch Notes für die Anzeige nach einem Update (whatsnew.js) und im Plugin-Menü. Wird auch vom Hintergrund-Skript geladen.
// Für neue Patch Notes: oben einen Eintrag ergänzen, neueste zuerst. Ältere Einträge und ihre Texte stehen lassen.
// version = Version, mit der die Nutzer sie bekommen. Jeder Punkt in items ist ein Schlüssel aus texts.js und muss dort in allen Sprachen stehen.
// Bei einer kleinen Version ohne Patch Notes hier nichts ändern, dann erscheint auch nichts.
const NEWS = [
  { version: "0.1.122", date: "2026-12-31", items: ["newsPlayedWith", "newsHistory", "newsCards", "newsNotes", "newsOlder"] },
  { version: "0.1.100", date: "2026-12-31", items: ["newsLanguages", "newsWinRate", "newsTeams", "newsElo", "newsAnyPage"] },
];
// Noch nicht gelesene Einträge. Im Speicher stehen unter "news" ihre Versionen (bis 0.1.108 nur eine, ohne Liste).
const unreadNews = (saved) => NEWS.filter((entry) => [].concat(saved || []).includes(entry.version));
