// Läuft in der Seite selbst: öffnet den Eintrag "Match History" (matchhistory.js) über Faceits eigenen Seitenwechsel, also ohne Neuladen.
// Klappt das nicht, bleibt es ein normaler Link. Strg-Klick und mittlere Maustaste öffnen wie üblich einen neuen Tab.
document.addEventListener("click", (e) => {
  const link = e.target instanceof Element && e.target.closest("a[data-convert-lobby-history]");
  if (!link || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const router = window.next && window.next.router;
  if (!router || typeof router.push !== "function") return;
  e.preventDefault();
  const path = link.getAttribute("href");
  try { Promise.resolve(router.push(path)).catch(() => { location.href = path; }); } catch (err) { location.href = path; }
  // In schmalen Fenstern steckt die Leiste in einem Aufklappmenü. Es geht nur bei Faceits eigenen Links von selbst zu, sonst mit Escape.
  if (!link.closest("aside")) link.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
});
