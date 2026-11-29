/* McNulty Family Tree password gate: unlock form (served in the clear; holds no secrets). */
(function () {
  "use strict";
  var DB = "ftgate-family-tree", STORE = "k";
  var me = document.currentScript, root = new URL("./", me.src).href;
  var enc = document.getElementById("ftenc"), form = document.getElementById("ftg-form");
  var pw = document.getElementById("ftg-pw"), msg = document.getElementById("ftg-msg"), btn = document.getElementById("ftg-btn");
  var ko = (function () { try { return localStorage.getItem("ftlang") === "ko"; } catch (e) { return false; } })();
  var T = {
    wrong: ["That password didn't work. Please try again.", "비밀번호가 맞지 않습니다. 다시 시도해 주세요."],
    busy: ["Unlocking…", "여는 중…"],
    unsupported: ["This browser window can't open the protected site (private windows in some browsers block it). Please use a normal Chrome, Safari, Edge or Firefox window.",
                  "이 브라우저 창에서는 보호된 사이트를 열 수 없습니다(일부 브라우저의 비공개 창). 일반 Chrome, Safari, Edge 또는 Firefox 창을 사용해 주세요."],
    error: ["Something went wrong while unlocking. Please reload and try again.", "여는 중 문제가 생겼습니다. 새로고침 후 다시 시도해 주세요."]
  };
  function say(k, cls) { msg.textContent = ko ? T[k][1] + " " + T[k][0] : T[k][0] + " " + T[k][1]; msg.className = cls || ""; }

  function idb(mode, fn) {
    return new Promise(function (res, rej) {
      var o = indexedDB.open(DB, 1);
      o.onupgradeneeded = function () { o.result.createObjectStore(STORE); };
      o.onerror = function () { rej(o.error); };
      o.onsuccess = function () {
        var tx = o.result.transaction(STORE, mode), r = fn(tx.objectStore(STORE));
        tx.oncomplete = function () { res(r && r.result); o.result.close(); };
        tx.onerror = function () { rej(tx.error); };
      };
    });
  }
  function b64(s) { var b = atob(s.replace(/\s+/g, "")), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  var blob = b64(enc.textContent);
  function check(key) {   // AES-GCM authentication fails for a wrong key
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: blob.subarray(5, 17) }, key, blob.subarray(17)).then(function () { return true; }, function () { return false; });
  }
  function derive(p) {
    var salt = b64(enc.getAttribute("data-salt")), it = +enc.getAttribute("data-iter");
    return crypto.subtle.importKey("raw", new TextEncoder().encode(p), "PBKDF2", false, ["deriveBits"]).then(function (base) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: it }, base, 512);
    }).then(function (bits) {
      return crypto.subtle.importKey("raw", new Uint8Array(bits).slice(0, 32), { name: "AES-GCM" }, false, ["decrypt"]);
    });
  }
  var ok = "serviceWorker" in navigator && window.crypto && crypto.subtle && window.indexedDB && window.DecompressionStream;
  if (!ok) { say("unsupported", "err"); btn.disabled = true; return; }
  var reg = navigator.serviceWorker.register(root + "sw.js", { scope: root, updateViaCache: "none" });
  reg.catch(function () { say("unsupported", "err"); btn.disabled = true; });

  function go() {
    navigator.serviceWorker.ready.then(function (r) {
      if (r.active) r.active.postMessage("ftg-key");
      var n = +(sessionStorage.getItem("ftg-reloads") || 0);
      if (n > 2) { sessionStorage.removeItem("ftg-reloads"); say("error", "err"); btn.disabled = false; return; }
      sessionStorage.setItem("ftg-reloads", String(n + 1));
      setTimeout(function () { location.reload(); }, navigator.serviceWorker.controller ? 0 : 150);
    });
  }
  // already unlocked on this device but the worker wasn't in control yet (first visit, new tab after an update)
  idb("readonly", function (s) { return s.get("key"); }).then(function (k) {
    if (k) return check(k).then(function (good) {
      if (good) { say("busy"); btn.disabled = true; go(); }
      else idb("readwrite", function (s) { return s.delete("key"); });
    });
    sessionStorage.removeItem("ftg-reloads");
  }).catch(function () {});

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!pw.value) return;
    btn.disabled = true; say("busy");
    derive(pw.value).then(function (key) {
      return check(key).then(function (good) {
        if (!good) { btn.disabled = false; say("wrong", "err"); pw.select(); return; }
        pw.value = "";
        return idb("readwrite", function (s) { return s.put(key, "key"); }).then(go);
      });
    }).catch(function () { btn.disabled = false; say("error", "err"); });
  });
  pw.focus();
})();
