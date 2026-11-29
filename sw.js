/* McNulty Family Tree password gate: service worker (served in the clear; holds no secrets).
   Every page and file on the site is published AES-GCM encrypted. After the visitor unlocks the
   site once, the derived key lives in this origin's IndexedDB (non-extractable) and this worker
   decrypts each response on the fly, so the site's own pages and scripts work unchanged.
   Visit ?lock on any page to forget the key on this device. */
const FTG_VERSION = "fd730ee8ba";
const PLAIN = new Set(["sw.js", "ft-gate.js", "README.md"]);
const MAGIC = [70, 84, 69, 49]; // "FTE1"
const DB = "ftgate-family-tree", STORE = "k";
let keyP = null;

function idb(mode, fn) {
  return new Promise((res, rej) => {
    const o = indexedDB.open(DB, 1);
    o.onupgradeneeded = () => o.result.createObjectStore(STORE);
    o.onerror = () => rej(o.error);
    o.onsuccess = () => {
      const tx = o.result.transaction(STORE, mode), st = tx.objectStore(STORE);
      const r = fn(st);
      tx.oncomplete = () => { res(r && r.result); o.result.close(); };
      tx.onerror = () => rej(tx.error);
    };
  });
}
const getKey = () => (keyP = keyP || idb("readonly", s => s.get("key")).then(k => k || null, () => null));
const forget = () => { keyP = null; return idb("readwrite", s => s.delete("key")).catch(() => {}); };

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("message", e => {
  if (e.data === "ftg-key") keyP = null;
  if (e.data === "ftg-lock") e.waitUntil(forget());
});

function b64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
const isEnc = u => u.length > 17 && MAGIC.every((c, i) => u[i] === c);

async function decrypt(key, u) {
  const flag = u[4], iv = u.subarray(5, 17), ct = u.subarray(17);
  let plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  if (flag & 1) plain = await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return plain;
}

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || !r.url.startsWith(self.registration.scope)) return;
  const rel = r.url.slice(self.registration.scope.length).split(/[?#]/)[0];
  if (PLAIN.has(rel)) return;
  e.respondWith(handle(r));
});

async function handle(r) {
  const nav = r.mode === "navigate";
  if (nav && new URL(r.url).searchParams.has("lock")) await forget();
  const key = await getKey();
  const res = await fetch(new Request(r.url, {
    method: "GET", headers: r.headers, credentials: "same-origin", redirect: "follow",
    cache: r.cache === "only-if-cached" ? "default" : r.cache
  }));
  if (!key) return res;
  const type = res.headers.get("content-type") || "";
  const u = new Uint8Array(await res.clone().arrayBuffer());
  let blob = null;
  if (isEnc(u)) blob = u;
  else if (type.indexOf("text/html") >= 0) {
    const m = new TextDecoder().decode(u).match(/<script id="ftenc"[^>]*>([A-Za-z0-9+\/=\s]+)<\/script>/);
    if (m) blob = b64(m[1].replace(/\s+/g, ""));
  }
  if (!blob) return res;
  try {
    const body = await decrypt(key, blob);
    const h = new Headers({ "content-type": type || "application/octet-stream", "cache-control": "no-cache", "x-ftgate": FTG_VERSION });
    return new Response(body, { status: res.status, statusText: res.statusText, headers: h });
  } catch (err) {               // wrong or old key (password changed): forget it and show the gate again
    if (nav) { await forget(); return res; }
    return new Response("", { status: 403, statusText: "Locked" });
  }
}
