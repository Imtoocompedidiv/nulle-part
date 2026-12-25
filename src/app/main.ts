import "./style.css";
import { fingerprint } from "../core/fingerprint.ts";
import { Walker, type Arm, type Signpost } from "../core/walk.ts";
import { SHEET_H, SHEET_W } from "../core/relief.ts";
import { Table } from "./table.ts";
import type { FromWorker, LightWorld, ToWorker } from "./worker.ts";
import { WORDS, type Lang, type Words } from "./words.ts";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("map"), input = $<HTMLInputElement>("seed"), post = $("post"), readout = $("readout"), making = $("making");

let lang: Lang = (localStorage.getItem("lang") as Lang | null) ?? (navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en");
let t: Words = WORDS[lang];
let world: LightWorld | null = null;
let walker: Walker | null = null;
let sign: Signpost | null = null;
let picked: Arm | null = null;
let stage = "rivers";
let busy = false, waiting: string | null = null;

const todaySeed = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const seedOf = (): string => { try { return decodeURIComponent(location.hash.slice(1)).trim() || todaySeed(); } catch { return todaySeed(); } };

if (typeof OffscreenCanvas === "undefined" || !("transferToImageBitmap" in OffscreenCanvas.prototype)) {
  making.hidden = false; $("progress").hidden = true; $("stage").textContent = t.unsupported;
  throw new Error("OffscreenCanvas is missing");
}
const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const ask = (m: ToWorker): void => worker.postMessage(m);
const table = new Table(canvas, (tile) => ask({ kind: "tile", ...tile }));
let exported: ((b: Blob) => void) | null = null;

function begin(seed: string): void {
  input.value = seed;
  if (busy) { waiting = seed; return; }
  busy = true;
  world = null; walker = null; sign = picked = null;
  post.hidden = true; making.hidden = false; $("progress").hidden = false; readout.textContent = "";
  document.documentElement.dataset.state = "making";
  setStage("rivers", 0);
  $<HTMLButtonElement>("save").disabled = $<HTMLButtonElement>("open-index").disabled = true;
  showIndex(false);
  table.begin();
  ask({ kind: "build", seed });
}

function setStage(name: string, fraction: number): void {
  stage = name;
  $("stage").textContent = t.stage[name] ?? "";
  $<HTMLProgressElement>("progress").value = fraction;
}

worker.onmessage = (event: MessageEvent<FromWorker>) => {
  const m = event.data;
  switch (m.kind) {
    case "progress":
      setStage(m.stage, m.fraction);
      if (m.frame) table.showDraft(m.frame, m.nx, m.ny);
      break;
    case "ready":
      busy = false;
      if (waiting !== null) { const next = waiting; waiting = null; begin(next); return; }
      world = m.world;
      walker = new Walker(m.world as ConstructorParameters<typeof Walker>[0]);
      making.hidden = true;
      $<HTMLButtonElement>("save").disabled = $<HTMLButtonElement>("open-index").disabled = false;
      readout.textContent = t.hint;
      table.finish(m.build, m.world.places.find((p) => p.kind === "town")?.x ?? SHEET_W / 2);
      titles();
      listPlaces();
      document.documentElement.dataset.state = "ready";
      document.documentElement.dataset.ms = String(Math.round(m.ms));
      break;
    case "failed":
      busy = false;
      console.error(m.message);
      $("progress").hidden = true;
      $("stage").textContent = t.failed;
      break;
    case "tile": table.accept(m.key, m.build, m.image); break;
    case "exported": exported?.(m.blob); exported = null; break;
  }
};
worker.onerror = () => { busy = false; making.hidden = false; $("progress").hidden = true; $("stage").textContent = t.failed; };

/* Signpost */
const clock = (minutes: number): string => { const m = Math.max(5, Math.round(minutes / 5) * 5); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`; };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, name = "", text = ""): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (name) e.className = name; if (text) e.textContent = text; return e; };

function plant(x: number, y: number): void {
  if (!walker || x < 0 || y < 0 || x > SHEET_W || y > SHEET_H) { pullUp(); return; }
  sign = walker.signpost(x, y);
  picked = null;
  table.overlay = { x: sign?.x ?? x, y: sign?.y ?? y, route: null };
  drawPost(sign ? null : t.nothing);
  table.redraw();
}
function pullUp(): void { sign = picked = null; post.hidden = true; table.overlay = null; table.redraw(); }

function drawPost(message: string | null): void {
  post.replaceChildren();
  post.hidden = false;
  const shut = el("button", "shut");
  shut.type = "button";
  shut.setAttribute("aria-label", t.close);
  shut.innerHTML = '<svg viewBox="0 0 20 20" width="16" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2"/></svg>';
  shut.onclick = () => { pullUp(); canvas.focus(); };
  if (message || !sign || !world) { post.append(el("p", "none", message ?? ""), shut); return; }
  const plate = el("div", "plate");
  plate.append(el("strong", "", sign.name || t.sheet + " " + world.sheet), el("span", "", `${Math.round(sign.z)} m`));
  post.append(plate, shut);
  for (const arm of sign.arms) {
    const place = world.places[arm.place]!;
    const b = el("button", `arm ${Math.cos(arm.bearing) < 0 ? "left" : "right"}${arm.mountain ? " mountain" : ""}`);
    b.type = "button";
    b.setAttribute("aria-pressed", String(arm === picked));
    b.append(el("span", "", place.name), el("b", "", clock(arm.minutes)));
    b.onclick = () => { picked = picked === arm ? null : arm; table.overlay!.route = picked?.route ?? null; drawPost(null); table.redraw(); (post.querySelectorAll(".arm")[sign!.arms.indexOf(arm)] as HTMLElement).focus(); };
    post.append(b);
  }
  if (picked) post.append(profile(picked));
}

function profile(arm: Arm): HTMLElement {
  const box = el("div", "profile"), p = arm.profile, n = p.length / 2, length = p[p.length - 2]!;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { lo = Math.min(lo, p[2 * i + 1]!); hi = Math.max(hi, p[2 * i + 1]!); }
  const span = Math.max(120, hi - lo);
  const points = Array.from({ length: n }, (_, i) => `${((p[2 * i]! / length) * 280).toFixed(1)},${(56 - ((p[2 * i + 1]! - lo) / span) * 50).toFixed(1)}`).join(" ");
  const number = (v: number): string => Math.round(v).toLocaleString(lang);
  box.append(el("p", "", `${(length / 1000).toLocaleString(lang, { maximumFractionDigits: 1 })} km, ${t.climb} ${number(arm.climb)} m, ${t.descent} ${number(arm.descent)} m`));
  const name = world!.places[arm.place]!.name;
  box.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 280 62" preserveAspectRatio="none" role="img"><path d="M0 60L${points} L280 60Z" fill="#e9e3d3"/><polyline points="${points}" fill="none" stroke="#c4161c" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`);
  box.querySelector("svg")!.setAttribute("aria-label", t.route.replace("{n}", name));
  return box;
}

table.onPoint = plant;
table.onHover = (x, y) => {
  if (!walker || x < 0 || y < 0 || x > SHEET_W || y > SHEET_H) return;
  readout.textContent = `${t.altitude} ${Math.round(walker.height(x, y)).toLocaleString(lang)} m`;
};
table.onMove = () => {
  if (post.hidden || !table.overlay) return;
  const [x, y] = table.toScreen(table.overlay.x, table.overlay.y), h = post.offsetHeight;
  const left = Math.min(canvas.clientWidth - 338, Math.max(8, x - 165)), above = y - h - 8 > 4;
  post.style.transform = `translate(${Math.round(left)}px, ${Math.round(above ? y - h - 4 : Math.min(canvas.clientHeight - h - 8, y + 16))}px)`;
};

/* Index */
function showIndex(open: boolean): void {
  $("index").hidden = !open;
  $("open-index").setAttribute("aria-expanded", String(open));
  if (open) $<HTMLInputElement>("filter").focus();
}
function listPlaces(): void {
  if (!world) return;
  const plain = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const wanted = plain($<HTMLInputElement>("filter").value.trim());
  const items = world.places.filter((p) => p.name && p.rank >= 0 && (!wanted || plain(`${p.name} ${t.kinds[p.kind]}`).includes(wanted))).sort((a, b) => a.name.localeCompare(b.name, lang));
  $("places").replaceChildren(...items.map((p) => {
    const li = el("li"), b = el("button");
    b.type = "button";
    b.append(el("span", "", p.name), el("small", "", `${t.kinds[p.kind]}, ${Math.round(p.z)} m`));
    b.onclick = () => { if (canvas.clientWidth < 700) showIndex(false); table.flyTo(p.x, p.y); plant(p.x, p.y); };
    li.append(b);
    return li;
  }));
}

/* Commands */
const go = (seed: string): void => { if (encodeURIComponent(seed) === location.hash.slice(1)) begin(seed); else location.hash = encodeURIComponent(seed); };
const invent = (): string => {
  const a = "b c d f g l m n p r s t v br cr dr gr pl tr v".split(" "), b = "a e i o u a e o".split(" "), c = "l n r s t v nd rn st".split(" ");
  const pick = (x: string[]): string => x[Math.floor(Math.random() * x.length)]!;
  return pick(a) + pick(b) + pick(c) + pick(b) + pick(["", "", "n", "s", "r"]);
};
$("ask").addEventListener("submit", (e) => { e.preventDefault(); go(input.value.trim() || todaySeed()); canvas.focus(); });
$("another").onclick = () => go(invent());
$("today").onclick = () => go(todaySeed());
$("open-index").onclick = () => showIndex($("index").hidden === true);
$("close-index").onclick = () => { showIndex(false); $("open-index").focus(); };
$("filter").addEventListener("input", listPlaces);
$("in").onclick = () => table.zoom(2);
$("out").onclick = () => table.zoom(0.5);
$("fit").onclick = () => table.fit();
$("brand").onclick = (e) => { e.preventDefault(); go(todaySeed()); };
$("lang").onclick = () => { lang = lang === "fr" ? "en" : "fr"; localStorage.setItem("lang", lang); speak(); };
addEventListener("hashchange", () => begin(seedOf()));
window.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!$("index").hidden) { showIndex(false); $("open-index").focus(); } else if (!post.hidden) pullUp(); } });

const printSheet = (scale: number, far = false): Promise<Blob> => new Promise((done) => { exported = done; ask({ kind: "export", scale, lang, far }); });
$("save").onclick = async () => {
  if (!world) return;
  const b = $<HTMLButtonElement>("save");
  b.disabled = true; b.textContent = t.saving;
  const url = URL.createObjectURL(await printSheet(0.24)), a = el("a");
  a.href = url; a.download = `nulle-part-${world.sheet}-${world.title}.png`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  b.disabled = false; b.textContent = t.save;
};
const printStrip = (width: number, height: number, note: string, type = "image/png"): Promise<Blob> => new Promise((done) => { exported = done; ask({ kind: "strip", width, height, note, type }); });
/** For scripts: the daily strip and the end-to-end test. */
Object.assign(window, { nullePart: { printSheet, printStrip, table, world: () => world, sign: () => sign, fingerprint: () => world && fingerprint(world) } });

function titles(): void {
  document.title = world ? `${world.title}, ${t.title}` : t.title;
  canvas.setAttribute("aria-label", t.mapLabel.replace("{t}", world?.title ?? t.title));
}
function speak(): void {
  t = WORDS[lang];
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll<HTMLElement>("[data-t]")) e.textContent = t[e.dataset.t as "title"];
  for (const [id, label] of [["in", t.zoomIn], ["out", t.zoomOut], ["fit", t.fit]] as const) { $(id).setAttribute("aria-label", label); $(id).title = label; }
  $("stage").textContent = t.stage[stage] ?? "";
  $("lang").lang = lang === "fr" ? "en" : "fr";
  if (world) { readout.textContent = t.hint; listPlaces(); if (!post.hidden) drawPost(sign ? null : t.nothing); }
  titles();
  table.relabel(lang);
}
speak();
begin(seedOf());
