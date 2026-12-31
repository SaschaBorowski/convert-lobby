// Hintergrund-Skript: führt ECHTE Mausklicks aus (Chrome-Debugger-Schnittstelle),
// weil manche Dropdowns auf künstliche Klicks aus dem Seiten-Script nicht reagieren.
const attached = new Set();

async function ensureAttached(tabId) {
  if (attached.has(tabId)) return;
  try {
    await chrome.debugger.attach({ tabId }, "1.3");
  } catch (e) {
    if (!String(e).includes("already attached")) throw e;
  }
  attached.add(tabId);
}

chrome.debugger.onDetach.addListener((src) => attached.delete(src.tabId));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Wecker für Tabs im Hintergrund: dort bremst Chrome die Zeitgeber der Seite, hier nicht
  if (msg.type === "wait") { setTimeout(() => sendResponse({ ok: true }), msg.ms); return true; }
  const tabId = sender.tab && sender.tab.id;
  (async () => {
    try {
      if (msg.type === "click") {
        await ensureAttached(tabId);
        const send = (type, extra = {}) =>
          chrome.debugger.sendCommand({ tabId }, "Input.dispatchMouseEvent",
            { type, x: msg.x, y: msg.y, button: "left", ...extra });
        await send("mouseMoved");
        await send("mousePressed", { buttons: 1, clickCount: 1 });
        await send("mouseReleased", { buttons: 0, clickCount: 1 });
        sendResponse({ ok: true });
      } else if (msg.type === "wheel") {
        await ensureAttached(tabId);
        await chrome.debugger.sendCommand({ tabId }, "Input.dispatchMouseEvent",
          { type: "mouseWheel", x: msg.x, y: msg.y, deltaX: 0, deltaY: msg.deltaY });
        sendResponse({ ok: true });
      } else if (msg.type === "key") {
        await ensureAttached(tabId);
        const k = { key: msg.key, code: msg.key, windowsVirtualKeyCode: msg.key === "Escape" ? 27 : 0 };
        await chrome.debugger.sendCommand({ tabId }, "Input.dispatchKeyEvent", { type: "keyDown", ...k });
        await chrome.debugger.sendCommand({ tabId }, "Input.dispatchKeyEvent", { type: "keyUp", ...k });
        sendResponse({ ok: true });
      } else if (msg.type === "detach") {
        if (attached.has(tabId)) { await chrome.debugger.detach({ tabId }); attached.delete(tabId); }
        sendResponse({ ok: true });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
  })();
  return true; // asynchrone Antwort
});

// Nach einem Update merken, dass es neue Patch Notes gibt (Anzeige in whatsnew.js). Bei der ersten Installation nicht.
importScripts("news.js");
const isOlder = (a, b) => a.localeCompare(b, "en", { numeric: true }) < 0;
chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason !== "update") return;
  const added = NEWS.filter((entry) => isOlder(previousVersion, entry.version));
  if (!added.length) return;
  chrome.storage.local.get("news").then(({ news }) => {      // Ungelesenes von früheren Updates bleibt dabei
    const unread = new Set([...unreadNews(news), ...added].map((entry) => entry.version));
    return chrome.storage.local.set({ news: [...unread] });
  });
});
