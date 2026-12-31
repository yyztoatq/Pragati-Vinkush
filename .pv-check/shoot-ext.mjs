import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT = path.join(HERE, "shots-ext");
mkdirSync(OUT, { recursive: true });
const URL = "http://localhost:3000/extended/index.html";

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=9226",
  `--user-data-dir=${path.join(HERE, "profile-ext2")}`,
  "--window-size=430,900", "--hide-scrollbars", "about:blank",
], { stdio: "ignore" });

async function getWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch("http://localhost:9226/json/list");
      const list = await r.json();
      const page = list.find((t) => t.type === "page");
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch (e) { /* retry */ }
    await sleep(500);
  }
  throw new Error("no CDP page target");
}

const wsUrl = await getWs();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let nextId = 1;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error))); else res(msg.result);
  }
};
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}
async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  if (r.exceptionDetails) throw new Error("eval fail: " + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}
async function shot(name) {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64"));
  console.log("saved", name);
}
async function setViewport(w, h, mobile) {
  await send("Emulation.setDeviceMetricsOverride", {
    width: w, height: h, deviceScaleFactor: 2, mobile: !!mobile,
  });
}

await send("Page.enable");
await send("Runtime.enable");
ws.onmessage = ws.onmessage; // keep handler

// ---------- FILMING MODE (mobile 430x900), 7 scenes ----------
await setViewport(430, 900, true);
await send("Page.navigate", { url: URL });
await sleep(6000);
console.log("body class:", await evaluate("document.body.className"));
console.log("gsap:", await evaluate("typeof window.gsap"));
console.log("scenes:", await evaluate("document.querySelectorAll('.scene').length"));
console.log("cover countdown present:", await evaluate("!!document.getElementById('cd-d')"));
console.log("finale countdown present:", await evaluate("!!document.getElementById('fd-d')"));
console.log("calendar btn present:", await evaluate("!!document.getElementById('addAllBtn')"));
console.log("poolside img present:", await evaluate("!!document.querySelector('.venue-strip')"));
console.log("finale rosewall present:", await evaluate("!!document.querySelector('.scene-finale .wide-arch')"));

const STEP = 1.72, DUR = 19.2, N = 11;
for (let i = 0; i < N; i++) {
  const frac = i === N - 1 ? 0.99 : (i * STEP + 1.45) / DUR;
  await evaluate(`window.scrollTo(0, Math.floor((document.documentElement.scrollHeight - innerHeight) * ${frac}))`);
  await sleep(2200);
  await shot(`film-${i}`);
}
// mid-entrance: cover + new-scene solos (proportions check), before couple crossfade
for (const i of [0, 2, 4, 7]) {
  const frac = (i * STEP + 0.9) / DUR;
  await evaluate(`window.scrollTo(0, Math.floor((document.documentElement.scrollHeight - innerHeight) * ${frac}))`);
  await sleep(2000);
  await shot(`film-mid-${i}`);
}

// ---------- STATIC MODE (reduced motion) ----------
await send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-reduced-motion", value: "reduce" }],
});
await send("Page.navigate", { url: URL });
await sleep(4500);
console.log("static body class:", await evaluate("document.body.className"));
const tops = await evaluate(`Array.from(document.querySelectorAll('.scene')).map(s => Math.round(s.offsetTop))`);
console.log("scene tops:", JSON.stringify(tops));
for (let i = 0; i < N; i++) {
  await evaluate(`window.scrollTo(0, ${tops[i]})`);
  await sleep(1200);
  await shot(`static-${i}`);
}
await send("Emulation.clearDeviceMetricsOverride").catch(() => {});

// ---------- DESKTOP FILMING ----------
await send("Emulation.setEmulatedMedia", { features: [] });
await setViewport(1280, 800, false);
await send("Page.navigate", { url: URL });
await sleep(5500);
await shot("film-desktop-cover");
for (const i of [2, 4, 10]) {
  const frac = i === N - 1 ? 0.99 : (i * STEP + 1.45) / DUR;
  await evaluate(`window.scrollTo(0, Math.floor((document.documentElement.scrollHeight - innerHeight) * ${frac}))`);
  await sleep(2200);
  await shot(`film-desktop-${i}`);
}

// ---------- SMALL PHONE FILMING (375x667) ----------
await setViewport(375, 667, true);
await send("Page.navigate", { url: URL });
await sleep(5500);
for (const i of [2, 7, 10]) {
  const frac = i === N - 1 ? 0.99 : (i * STEP + 1.45) / DUR;
  await evaluate(`window.scrollTo(0, Math.floor((document.documentElement.scrollHeight - innerHeight) * ${frac}))`);
  await sleep(2500);
  await shot(`film-se-${i}`);
}

// ---------- CHAPTER DOTS + RSVP (mobile) ----------
await setViewport(430, 900, true);
await send("Page.navigate", { url: URL });
await sleep(5500);
console.log("chapter dots:", await evaluate("document.querySelectorAll('.chapters button').length"));
await evaluate("document.querySelectorAll('.chapters button')[4].click()");
await sleep(2500);
console.log("active dot after Mehndi click:", await evaluate("[...document.querySelectorAll('.chapters button')].findIndex(b=>b.classList.contains('active'))"));
await shot("film-chapter-mehndi");
await evaluate(`window.scrollTo(0, Math.floor((document.documentElement.scrollHeight - innerHeight) * 0.99))`);
await sleep(2200);
await evaluate("document.getElementById('finaleRsvpBtn').click()");
await sleep(900);
console.log("rsvp overlay open:", await evaluate("!document.getElementById('rsvpOverlay').hidden"));
await shot("rsvp-open");
await evaluate("document.getElementById('rsvpSubmit').click()");
await sleep(600);
console.log("rsvp empty-name error:", await evaluate("document.getElementById('rsvpError').textContent"));
// stub the network so no real RSVP is posted to the sheet
await evaluate(`window.__calls=[]; const f=window.fetch; window.fetch=(u,o)=>{window.__calls.push(String(u)); return Promise.resolve({});};`);
await evaluate("document.getElementById('rsvpName').value='Test Guest'; document.getElementById('rsvpPlus').click();");
await evaluate("document.getElementById('rsvpSubmit').click()");
await sleep(1200);
console.log("rsvp done shown:", await evaluate("!document.getElementById('rsvpDone').hidden"));
console.log("rsvp done msg:", await evaluate("document.getElementById('rsvpDoneMsg').textContent"));
console.log("rsvp total:", await evaluate("document.getElementById('rsvpTotalVal').textContent"));
console.log("rsvp calls:", await evaluate("window.__calls.join(' | ')"));
await shot("rsvp-done");

ws.close();
chrome.kill();
console.log("DONE");
process.exit(0);
