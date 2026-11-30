"use strict";
/* Creami Passo (PWA): escolher a receita, separar os ingredientes, seguir o passo a passo e congelar. */

const LS = { recipes: "creami:receitas", freezer: "creami:congelador", hint: "creami:dica-instalar", favs: "creami:favoritas" };
const COLL = { fit: "Fit", tradicional: "Tradicional" };
const CAT = {
  classicos: "Clássicos", frutas: "Frutas", oleaginosas: "Oleaginosas", gourmet: "Gourmet",
  cremosos: "Cremosos", gelatos: "Gelatos", sorbets: "Sorbets", bowls: "Smoothie bowls", frozen: "Frozen yogurt", milkshakes: "Milkshakes",
};
const PHASE = { base: "Pra bater hoje", mixin: "Pro Mix-in de amanhã", topping: "Pra finalizar amanhã" };
const HOURS = [24, 30, 36, 48];

const app = document.getElementById("app");
const overlay = document.getElementById("overlay");
const S = { recipes: null, build: null, newBuild: false, q: "", coll: null, cat: null, onlyFavs: false, prep: null, sheet: null, confirmExit: false, lockError: "" };

/* ---------- Ícones ---------- */
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  search: svg(`<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>`),
  chev: svg(`<path d="M9 6l6 6-6 6"/>`),
  back: svg(`<path d="M15 6l-6 6 6 6"/>`),
  check: svg(`<path d="M5 12.5l4.5 4.5L19 7.5"/>`),
  play: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>`,
  snow: svg(`<path d="M12 2v20M4.9 7l14.2 10M4.9 17L19.1 7"/><path d="M9.5 4L12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5"/>`),
  heart: svg(`<path d="M12 20s-7-4.4-9.2-8.6C1.2 8.3 3 4.8 6.4 4.8c2 0 3.3 1.1 4 2.4h3.2c.7-1.3 2-2.4 4-2.4 3.4 0 5.2 3.5 3.6 6.6C19 15.6 12 20 12 20z"/>`),
  bulb: svg(`<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1V16h5v-.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z"/>`),
};

/* ---------- Utilidades ---------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = v => (v == null ? "–" : String(v).replace(".", ","));
const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const byId = id => S.recipes && S.recipes.find(r => r.id === id);
const dateFmt = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
function read(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }
function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
function remove(key) { try { localStorage.removeItem(key); } catch {} }
const freezer = { all: () => read(LS.freezer, []), save: items => write(LS.freezer, items) };
const favs = {
  has: id => read(LS.favs, []).includes(id),
  toggle: id => { const list = read(LS.favs, []); write(LS.favs, list.includes(id) ? list.filter(x => x !== id) : [...list, id]); },
};
const kcalFmt = new Intl.NumberFormat("pt-BR");
const kcalText = r => `${r.nutritionEstimated ? "~" : ""}${kcalFmt.format(r.nutrition[0].kcal)} kcal`;
function readyText(readyAt) {
  const ms = readyAt - Date.now();
  if (ms <= 0) return "Pronto pra bater";
  const h = Math.floor(ms / 3.6e6), m = Math.round((ms % 3.6e6) / 6e4);
  return h >= 1 ? `Pronto em ${h} h${m ? ` ${m} min` : ""}` : `Pronto em ${Math.max(1, m)} min`;
}
let toastTimer;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
}

/* ---------- Receitas criptografadas ---------- */
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function fetchBox() { return (await fetch("recipes.enc", { cache: "no-cache" })).json(); }
async function decrypt(box, password) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: fromB64(box.salt), iterations: box.iter, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
  );
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(box.iv) }, key, fromB64(box.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
async function unlock(password) {
  try {
    const box = await fetchBox();
    const recipes = await decrypt(box, password.trim());
    S.recipes = recipes; S.build = box.build; S.newBuild = false; S.lockError = "";
    write(LS.recipes, { build: box.build, recipes });
    location.hash = "#/";
    render();
  } catch {
    S.lockError = navigator.onLine === false && !S.recipes ? "Sem internet. Conecte uma vez pra baixar as receitas." : "Senha errada. Tente de novo.";
    render();
  }
}
async function checkForUpdate() {
  try { const box = await fetchBox(); if (S.build && box.build !== S.build) { S.newBuild = true; render(); } } catch {}
}

/* ---------- Tela acesa no modo cozinha ---------- */
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && "wakeLock" in navigator && document.visibilityState === "visible") {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => (wakeLock = null));
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}
document.addEventListener("visibilitychange", () => { if (route().view === "preparo") keepAwake(true); });

/* ---------- Rotas ---------- */
function route() {
  const [view, id] = location.hash.replace(/^#\/?/, "").split("/");
  return { view: view || "home", id };
}
window.addEventListener("hashchange", () => { S.sheet = null; S.confirmExit = false; render(); window.scrollTo(0, 0); });

function render() {
  if (!S.recipes) { renderLock(); renderOverlay(); keepAwake(false); return; }
  const r = route();
  const recipe = byId(r.id);
  if (r.view === "receita" && recipe) renderDetail(recipe);
  else if (r.view === "preparo" && recipe) renderPrep(recipe);
  else renderHome();
  keepAwake(r.view === "preparo" && !!recipe);
  renderOverlay();
}

/* ---------- Senha ---------- */
function renderLock() {
  app.innerHTML = `<div class="lock">
    <span class="pint xl" style="background:#e2466a"></span>
    <div><h1 class="large-title">Creami Passo</h1><p class="muted">Digite a senha pra liberar as receitas neste aparelho.</p></div>
    <form data-form="unlock">
      <input id="senha" type="password" autocomplete="current-password" placeholder="Senha" aria-label="Senha" required>
      <button class="btn">Entrar</button>
      <p class="err" role="alert">${esc(S.lockError)}</p>
    </form>
  </div>`;
}

/* ---------- Início ---------- */
function filtered() {
  const q = norm(S.q);
  return S.recipes.filter(r =>
    (!S.coll || r.collection === S.coll) && (!S.cat || r.category === S.cat) && (!S.onlyFavs || favs.has(r.id)) &&
    (!q || norm(r.name).includes(q) || r.ingredients.some(i => norm(i.name).includes(q))));
}
function rowsHTML() {
  const list = filtered();
  if (!list.length) return `<p class="empty">${S.onlyFavs ? "Nenhuma favorita aqui ainda. Toque no coração de uma receita pra guardar." : "Nenhuma receita com esse filtro."}</p>`;
  return list.map(r => { const n = r.nutrition[0]; return `<a class="row card" href="#/receita/${r.id}">
    <span class="pint" style="background:${r.color}"></span>
    <span class="info"><span class="name">${esc(r.name)}</span><span class="meta" style="display:block">${COLL[r.collection]} · ${CAT[r.category]} · ${kcalText(r)}${r.collection === "fit" ? ` · ${num(n.protein)} g proteína` : ""}</span></span>
    ${favs.has(r.id) ? `<span class="fav-dot" aria-label="Favorita">${IC.heart}</span>` : ""}<span class="chev">${IC.chev}</span></a>`; }).join("");
}
function freezerHTML() {
  const items = freezer.all();
  if (!items.length) return "";
  return `<section class="freezer"><p class="eyebrow">No congelador</p><div class="hscroll">${items.map(it => {
    const r = byId(it.recipeId), ready = it.readyAt <= Date.now();
    return `<button class="fcard" data-act="open-item" data-id="${it.id}"><span class="pint sm" style="background:${r ? r.color : "var(--line)"}"></span>
      <div><div class="name">${esc(r ? r.name : "Receita")}</div><div class="when${ready ? " ready" : ""}">${readyText(it.readyAt)}</div></div></button>`;
  }).join("")}</div></section>`;
}
function renderHome() {
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const showHint = !standalone && /iPhone|iPad|iPod/.test(navigator.userAgent) && !read(LS.hint, false);
  app.innerHTML = `<div class="page">
    <h1 class="large-title">Creami Passo</h1>
    ${showHint ? `<div class="note"><span class="grow">Pra instalar: toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</span><button data-act="hide-hint">Ok</button></div>` : ""}
    ${S.newBuild ? `<div class="note"><span class="grow">Tem receitas atualizadas.</span><button data-act="relock">Baixar</button></div>` : ""}
    <label class="search">${IC.search}<input id="q" type="search" placeholder="Buscar sabor ou ingrediente" value="${esc(S.q)}" aria-label="Buscar receita" enterkeyhint="search"></label>
    <div id="freezer">${freezerHTML()}</div>
    <div class="seg seg3" role="group" aria-label="Coleção">
      <button data-act="coll" data-c="" aria-pressed="${!S.coll}">Todas</button>
      ${Object.entries(COLL).map(([k, l]) => `<button data-act="coll" data-c="${k}" aria-pressed="${S.coll === k}">${l}</button>`).join("")}
    </div>
    <div class="hscroll" role="group" aria-label="Filtros">
      <button class="chip chip-fav" data-act="favs" aria-pressed="${S.onlyFavs}">${IC.heart}Favoritas</button>
      <button class="chip" data-act="cat" data-c="" aria-pressed="${!S.cat}">Todas</button>
      ${categoriesFor(S.coll).map(k => `<button class="chip" data-act="cat" data-c="${k}" aria-pressed="${S.cat === k}">${CAT[k]}</button>`).join("")}
    </div>
    <div class="list" id="list">${rowsHTML()}</div>
    <button class="linkbtn" data-act="lock">Bloquear este aparelho</button>
  </div>`;
}

function categoriesFor(coll) {
  const seen = [];
  for (const r of S.recipes) if ((!coll || r.collection === coll) && !seen.includes(r.category)) seen.push(r.category);
  return seen;
}

/* ---------- Detalhe ---------- */
function ingredientsHTML(recipe) {
  return Object.entries(PHASE).map(([phase, title]) => {
    const list = recipe.ingredients.filter(i => i.phase === phase);
    if (!list.length) return "";
    return `<section class="phase"><p class="eyebrow">${title}</p>${list.map(i => `<div class="ing"><span class="q">${esc(i.quantity)}</span>
      <span>${esc(i.name)}${i.note ? `<span class="sub">${esc(i.note)}</span>` : ""}${i.optional ? `<span class="sub">opcional</span>` : ""}</span></div>`).join("")}</section>`;
  }).join("");
}
function renderDetail(recipe) {
  const multi = recipe.nutrition.length > 1;
  app.innerHTML = `<div class="page with-bar">
    <nav class="navbar"><a class="navbtn" href="#/">${IC.back}Creami Passo</a><span></span>
      <button class="favbtn" data-act="fav" data-id="${recipe.id}" aria-pressed="${favs.has(recipe.id)}" aria-label="${favs.has(recipe.id) ? "Tirar das favoritas" : "Guardar nas favoritas"}">${IC.heart}</button></nav>
    <div class="hero"><span class="pint lg" style="background:${recipe.color}"></span>
      <div><h1 class="title">${esc(recipe.name)}</h1>
        <p class="muted small" style="margin:4px 0 8px">${COLL[recipe.collection]} · ${CAT[recipe.category]} · 1 pote${recipe.page ? ` · pág. ${recipe.page} do e-book` : ""}</p>
        <span class="program">Programa ${esc(recipe.program)}</span></div></div>
    <div class="card" style="display:grid;gap:4px;padding:${multi ? "10px 0" : "0"}">${recipe.nutrition.map(n => `
      ${multi ? `<div class="variant">${esc(n.label)}</div>` : ""}
      <div class="macros">
        <div class="macro"><b>${kcalFmt.format(n.kcal)}</b><span>kcal</span></div>
        <div class="macro"><b>${num(n.protein)}</b><span>prot. (g)</span></div>
        <div class="macro"><b>${num(n.carbs)}</b><span>carb. (g)</span></div>
        <div class="macro"><b>${num(n.fat)}</b><span>gord. (g)</span></div>
        <div class="macro"><b>${num(n.fiber)}</b><span>fibras (g)</span></div>
      </div>`).join("")}${recipe.nutritionEstimated ? `<p class="estimate">Estimativa por pote, calculada com tabelas de alimentos.</p>` : ""}</div>
    ${ingredientsHTML(recipe)}
    ${recipe.tip ? `<div class="tip">${IC.bulb}<span>${esc(recipe.tip)}</span></div>` : ""}
  </div>
  <div class="bottombar"><div class="inner"><a class="btn" href="#/preparo/${recipe.id}">${IC.play}Começar preparo</a></div></div>`;
}

/* ---------- Modo cozinha ---------- */
function prepFor(recipe) {
  if (!S.prep || S.prep.id !== recipe.id) S.prep = { id: recipe.id, stage: "checklist", step: 0, got: new Set(), hours: 24, calendar: true };
  return S.prep;
}
function renderPrep(recipe) {
  const p = prepFor(recipe);
  const total = recipe.prepSteps.length + 2;
  const index = p.stage === "checklist" ? 0 : p.stage === "step" ? p.step + 1 : total - 1;
  let body = "", bar = "";
  if (p.stage === "checklist") {
    const missing = recipe.ingredients.filter(i => !i.optional && !p.got.has(i.id)).length;
    body = `<div style="display:grid;gap:6px"><p class="eyebrow acc">Antes de começar</p><h1 class="title">Separe os ingredientes</h1><p class="muted" style="margin:0">Toque em cada um quando ele já estiver na bancada.</p></div>
      ${Object.entries(PHASE).map(([phase, title]) => {
        const list = recipe.ingredients.filter(i => i.phase === phase);
        if (!list.length) return "";
        return `<section class="phase" style="gap:8px"><p class="eyebrow">${title}</p>${list.map(i => `<button class="check" data-act="got" data-id="${i.id}" aria-pressed="${p.got.has(i.id)}">
          <span class="box">${IC.check}</span><span><span class="name" style="display:block">${esc(i.name)}</span>
          <span class="detail">${esc([i.quantity, i.note, i.optional ? "opcional" : null].filter(Boolean).join(" · "))}</span></span></button>`).join("")}</section>`;
      }).join("")}`;
    bar = missing === 0
      ? `<button class="btn" data-act="next">${IC.check}Tudo separado</button>`
      : `<button class="btn secondary" data-act="next">Seguir mesmo assim · faltam ${missing}</button>`;
  } else if (p.stage === "step") {
    const step = recipe.prepSteps[p.step], last = p.step === recipe.prepSteps.length - 1;
    body = `<p class="eyebrow acc stepnum">Passo ${p.step + 1} de ${recipe.prepSteps.length}</p>
      <p class="steptext">${esc(step.text)}</p>
      ${step.items.length ? `<div class="items card">${step.items.map(t => `<div>${esc(t)}</div>`).join("")}</div>` : ""}`;
    bar = `<button class="btn secondary icon" data-act="back" aria-label="Voltar">${IC.back}</button>
      <button class="btn" data-act="next">${last ? (recipe.flow === "agora" ? `${IC.check}Concluir` : `${IC.snow}Concluir e congelar`) : "Próximo"}</button>`;
  } else {
    const readyAt = Date.now() + p.hours * 3.6e6;
    body = `<div style="display:grid;gap:6px"><p class="eyebrow acc">Último passo</p><h1 class="title">Pro congelador</h1><p class="muted" style="margin:0">No mínimo 24 h. Quanto mais tempo, mais por igual ele congela.</p></div>
      <div class="seg" role="group" aria-label="Tempo no freezer">${HOURS.map(h => `<button data-act="hours" data-h="${h}" aria-pressed="${p.hours === h}">${h} h</button>`).join("")}</div>
      <div class="when-ready">${IC.snow}<span>Pronto ${dateFmt.format(readyAt)}</span></div>
      <label class="toggle"><span>Criar lembrete no Calendário</span><input type="checkbox" class="switch" id="cal" data-act="calendar" ${p.calendar ? "checked" : ""}></label>
      <section class="card"><p class="eyebrow" style="padding:16px 16px 0">Amanhã, na Creami</p>${stepsHTML(recipe.nextDaySteps)}</section>`;
    bar = `<button class="btn secondary icon" data-act="back" aria-label="Voltar">${IC.back}</button>
      <button class="btn" data-act="freeze">${IC.snow}Colocar no congelador</button>`;
  }
  app.innerHTML = `<div class="page with-bar" style="gap:18px">
    <nav class="navbar"><button class="navbtn" data-act="exit">Sair</button><span class="center">${esc(recipe.name)}</span><span></span></nav>
    <div class="progress" aria-hidden="true"><span style="width:${((index + 1) / total) * 100}%"></span></div>
    ${body}
  </div>
  <div class="bottombar"><div class="inner">${bar}</div></div>`;
}
function stepsHTML(steps) {
  return `<ol class="numbered">${steps.map(s => `<li><span>${esc(s.text)}${s.items.map(t => `<span class="sub">${esc(t)}</span>`).join("")}</span></li>`).join("")}</ol>`;
}

/* ---------- Lembrete no Calendário (.ics com alarme) ---------- */
function icsDate(t) { return new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); }
function icsText(s) { return s.replace(/[\\;,]/g, m => "\\" + m).replace(/\n/g, "\\n"); }
function calendarReminder(recipe, item) {
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Creami Passo//PT-BR", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:${item.id}@creami-passo`, `DTSTAMP:${icsDate(Date.now())}`, `DTSTART:${icsDate(item.readyAt)}`, `DTEND:${icsDate(item.readyAt + 15 * 6e4)}`,
    `SUMMARY:${icsText(`Bater sorvete de ${recipe.name}`)}`, `DESCRIPTION:${icsText(recipe.nextDaySummary)}`,
    "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", `DESCRIPTION:${icsText(`${recipe.name} pronto pra bater`)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url; a.download = `creami-${recipe.id}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ---------- Folha "Como bater" e confirmação de saída ---------- */
function renderOverlay() {
  if (S.confirmExit) {
    overlay.innerHTML = `<div class="scrim" data-act="stay"></div><div class="dialog" role="alertdialog" aria-labelledby="dlg-t">
      <h2 id="dlg-t">Sair do preparo?</h2><p>O que você marcou nesta receita se perde.</p>
      <button class="btn" data-act="leave">Sair sem congelar</button><button class="btn secondary" data-act="stay">Continuar preparando</button></div>`;
    return;
  }
  const item = S.sheet && freezer.all().find(i => i.id === S.sheet);
  const recipe = item && byId(item.recipeId);
  if (!item || !recipe) { overlay.innerHTML = ""; return; }
  overlay.innerHTML = `<div class="scrim" data-act="close-sheet"></div>
  <div class="sheet" role="dialog" aria-labelledby="sheet-t">
    <span class="grab"></span>
    <div class="head"><span></span><b id="sheet-t">Como bater</b><button data-act="close-sheet">Fechar</button></div>
    <div class="hero"><span class="pint lg" style="background:${recipe.color}"></span>
      <div><h2 class="title" style="font-size:24px">${esc(recipe.name)}</h2><p class="muted tiny" style="margin:4px 0 0">No freezer desde ${dateFmt.format(item.frozenAt)}</p></div></div>
    <section class="card">${stepsHTML(recipe.nextDaySteps)}</section>
    <button class="btn" data-act="done-item" data-id="${item.id}">${IC.check}Já bati, tirar da lista</button>
  </div>`;
}

/* ---------- Eventos ---------- */
document.addEventListener("click", ev => {
  const el = ev.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  const recipe = byId(route().id);
  const p = S.prep;
  switch (act) {
    case "coll": S.coll = el.dataset.c || null; if (S.cat && !categoriesFor(S.coll).includes(S.cat)) S.cat = null; render(); break;
    case "cat": S.cat = el.dataset.c || null; render(); break;
    case "favs": S.onlyFavs = !S.onlyFavs; render(); break;
    case "fav": favs.toggle(el.dataset.id); render(); toast(favs.has(el.dataset.id) ? "Guardada nas favoritas" : "Tirada das favoritas"); break;
    case "hide-hint": write(LS.hint, true); render(); break;
    case "lock": case "relock": remove(LS.recipes); S.recipes = null; S.lockError = ""; location.hash = "#/"; render(); break;
    case "open-item": S.sheet = el.dataset.id; renderOverlay(); break;
    case "close-sheet": S.sheet = null; renderOverlay(); break;
    case "done-item": freezer.save(freezer.all().filter(i => i.id !== el.dataset.id)); S.sheet = null; render(); toast("Tirado do congelador"); break;
    case "got": { const id = el.dataset.id; p.got.has(id) ? p.got.delete(id) : p.got.add(id); render(); break; }
    case "next":
      if (p.stage === "checklist") { p.stage = "step"; p.step = 0; }
      else if (p.step < recipe.prepSteps.length - 1) p.step++;
      else if (recipe.flow === "agora") { S.prep = null; location.hash = "#/"; toast(`Bom proveito! ${recipe.name} pronto.`); break; }
      else p.stage = "freeze";
      render(); window.scrollTo(0, 0); break;
    case "back":
      if (p.stage === "freeze") { p.stage = "step"; p.step = recipe.prepSteps.length - 1; }
      else if (p.step > 0) p.step--;
      else p.stage = "checklist";
      render(); window.scrollTo(0, 0); break;
    case "hours": p.hours = Number(el.dataset.h); render(); break;
    case "freeze": {
      const now = Date.now();
      const item = { id: (crypto.randomUUID && crypto.randomUUID()) || String(now), recipeId: recipe.id, frozenAt: now, readyAt: now + p.hours * 3.6e6 };
      freezer.save([...freezer.all(), item].sort((a, b) => a.readyAt - b.readyAt));
      if (p.calendar) calendarReminder(recipe, item);
      S.prep = null;
      location.hash = "#/";
      toast(`${recipe.name} no congelador. Pronto ${dateFmt.format(item.readyAt)}`);
      break;
    }
    case "exit": S.confirmExit = true; renderOverlay(); break;
    case "stay": S.confirmExit = false; renderOverlay(); break;
    case "leave": S.confirmExit = false; S.prep = null; location.hash = recipe ? `#/receita/${recipe.id}` : "#/"; break;
  }
});
document.addEventListener("change", ev => { if (ev.target.dataset.act === "calendar" && S.prep) S.prep.calendar = ev.target.checked; });
document.addEventListener("input", ev => {
  if (ev.target.id === "q") { S.q = ev.target.value; const list = document.getElementById("list"); if (list) list.innerHTML = rowsHTML(); }
});
document.addEventListener("submit", ev => {
  ev.preventDefault();
  if (ev.target.dataset.form === "unlock") unlock(document.getElementById("senha").value);
});
document.addEventListener("keydown", ev => { if (ev.key === "Escape" && (S.sheet || S.confirmExit)) { S.sheet = null; S.confirmExit = false; renderOverlay(); } });
setInterval(() => { const f = document.getElementById("freezer"); if (f && S.recipes && route().view === "home") f.innerHTML = freezerHTML(); }, 60000);

/* ---------- Início ---------- */
const saved = read(LS.recipes, null);
if (saved && Array.isArray(saved.recipes)) { S.recipes = saved.recipes; S.build = saved.build; }
render();
if (S.recipes) checkForUpdate();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
