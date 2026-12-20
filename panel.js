import {
  OBR, HERO_KEY, getCatalog, saveCatalog, getGimmi, saveGimmi, newCfg, firstActiveId, availableOptions, fusionPair,
  requestTransform, CH_PICK, DRAFT_KEY,
} from "./shared.js";
import { getVolume, setVolume, playSound } from "./sound.js";

const app = document.getElementById("app");
let role = "PLAYER", tab = "herois", catalog = [], gimmi = {}, selId = null, hero = null, tokens = [], lastCfgJson = "";
let draft = { name: "", phrase: "", color: "#e23b3b", icon: null, kwamiId: "", noKwami: false };

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const cfgOf = () => hero?.metadata?.[HERO_KEY];
const clone = (o) => JSON.parse(JSON.stringify(o));

OBR.onReady(async () => {
  role = await OBR.player.getRole();
  catalog = await getCatalog();
  gimmi = await getGimmi();
  const pmd = await OBR.player.getMetadata();
  if (pmd[DRAFT_KEY]) draft = { ...draft, ...pmd[DRAFT_KEY] };
  const sel = await OBR.player.getSelection();
  selId = sel?.length === 1 ? sel[0] : null;
  await loadHero();
  await loadTokens();
  render();

  OBR.room.onMetadataChange(async () => {
    catalog = await getCatalog(); gimmi = await getGimmi();
    if (!/^(INPUT|SELECT)$/.test(document.activeElement?.tagName ?? "")) render();
  });
  OBR.player.onChange(async (p) => {
    const id = p.selection?.length === 1 ? p.selection[0] : null;
    if (id !== selId) { selId = id; await loadHero(); render(); }
  });
  // se o mestre mudar o herói enquanto o painel está aberto (ex.: ativar um Miraculous), atualiza
  OBR.scene.items.onChange((items) => {
    if (!hero) return;
    const it = items.find((i) => i.id === hero.id);
    if (!it) return;
    const j = JSON.stringify(it.metadata?.[HERO_KEY] ?? null);
    if (j === lastCfgJson) return;
    hero = it; lastCfgJson = j;
    if (!/^(INPUT|SELECT)$/.test(document.activeElement?.tagName ?? "")) render();
  });
});

async function loadHero() {
  hero = null;
  if (selId) {
    const [it] = await OBR.scene.items.getItems([selId]);
    if (it && it.type === "IMAGE") hero = it;
  }
  lastCfgJson = JSON.stringify(cfgOf() ?? null);
}

async function loadTokens() {
  tokens = await OBR.scene.items.getItems((i) =>
    i.type === "IMAGE" && ["CHARACTER", "MOUNT", "PROP"].includes(i.layer));
}

async function saveCfg(mutator) {
  const cfg = clone(cfgOf() ?? newCfg());
  cfg.miraculous = cfg.miraculous ?? {};
  cfg.fusion = cfg.fusion ?? {};
  mutator(cfg);
  cfg.iconId = firstActiveId(cfg);
  await OBR.scene.items.updateItems([hero.id], (items) => { items[0].metadata[HERO_KEY] = cfg; });
  hero.metadata[HERO_KEY] = cfg;
  lastCfgJson = JSON.stringify(cfg);
  render();
}

function render() {
  if (role !== "GM") {
    app.innerHTML = `<h1>Miraculous</h1>${playerView()}${volumeRow()}`;
    return;
  }
  app.innerHTML = `
    <h1>Miraculous</h1>
    <nav>
      <button data-act="tab" data-tab="herois" class="${tab === "herois" ? "on" : ""}">Herói selecionado</button>
      <button data-act="tab" data-tab="miraculous" class="${tab === "miraculous" ? "on" : ""}">Miraculous</button>
    </nav>
    ${tab === "herois" ? heroView() : catalogView()}
    ${volumeRow()}`;
}

function volumeRow() {
  return `<section class="vol"><label>Volume do som da transformação
    <div class="row"><input type="range" min="0" max="100" value="${Math.round(getVolume() * 100)}" data-act="vol" class="grow">
    <button data-act="vtest">Testar</button></div></label></section>`;
}

const icon = (m) => (m.icon ? `<img class="ic" src="${m.icon.image.url}">` : `<span class="ic empty"></span>`);

// ---------- visão do jogador: todos os Miraculous criados, com o que o herói tem ----------
function playerView() {
  if (!catalog.length) return `<p class="hint">O mestre ainda não criou nenhum Miraculous.</p>`;
  const cfg = cfgOf();
  const hint = !hero
    ? `<p class="hint">Selecione o seu token para ver quais Miraculous ele tem.</p>`
    : !cfg ? `<p class="hint">Esse token ainda não tem Miraculous.</p>` : "";
  const ready = cfg ? availableOptions(cfg, catalog, gimmi) : [];
  const transformed = cfg?.state === "transformed";
  const rows = catalog.map((m) => {
    const o = cfg?.miraculous?.[m.id];
    const has = !!o?.active;
    let action = "";
    if (cfg && has && !transformed) {
      action = ready.includes(m.id)
        ? `<button class="go" data-act="go" data-id="${m.id}">${esc(m.phrase || "Transformar")}</button>`
        : `<small class="warn">Falta a imagem de transformação</small>`;
    }
    return `<div class="mirblock ${cfg && !has ? "locked" : ""}">
      <div class="row mir">${icon(m)}<span class="grow">${esc(m.name)}</span>
        ${cfg ? `<span class="chip ${has ? "yes" : ""}">${has ? "Você tem" : "Bloqueado"}</span>` : ""}</div>${action}</div>`;
  }).join("");
  const fus = ready.includes("fusion") && !transformed
    ? `<button class="go" data-act="go" data-id="fusion">${esc(cfg.fusion.phrase || cfg.fusion.name || "Fusão")}</button>` : "";
  const gim = ready.includes("gimmi") && !transformed && !cfg.gimmiActive
    ? `<button class="go" data-act="go" data-id="gimmi">${esc(gimmi.phrase || `${gimmi.name || "Gimmi"}, revele-se`)}</button>` : "";
  const end = cfg?.gimmiActive ? `<button class="primary" data-act="go" data-id="gimmi-end">Encerrar a Gimmi</button>` : "";
  const rev = transformed ? `<button class="primary" data-act="revert">Destransformar</button>` : "";
  return `${hero ? `<h2>${esc(hero.name || "Token sem nome")}</h2>` : ""}${hint}${rows}${fus}${gim}${end}${rev}`;
}

// ---------- GM: aba dos Miraculous (nome, frase, cor, ícone e o Kwami fixo) ----------
function kwamiSelect(act, id, selected) {
  const opts = [`<option value="">Escolher token do Kwami…</option>`, ...tokens.map((k) =>
    `<option value="${k.id}" ${selected === k.id ? "selected" : ""}>${esc(k.name || "(sem nome)")} · ${k.id.slice(0, 4)}</option>`)].join("");
  return `<label>Kwami <select data-act="${act}" data-id="${id}">${opts}</select></label>`;
}

function catalogView() {
  const rows = catalog.map((m) => `
    <div class="mirblock">
      <div class="row mir">
        ${icon(m)}
        <span class="grow">${esc(m.name)}</span>
        <input type="color" value="${m.color}" data-act="mcolor" data-id="${m.id}">
        <button class="x" data-act="mdel" data-id="${m.id}" title="Apagar">×</button>
      </div>
      <input type="text" placeholder="Frase de transformação (ex.: Tikki, transformar!)" value="${esc(m.phrase)}" data-act="mphrase" data-id="${m.id}">
      <label class="sw">Sem Kwami (outro tipo de transformação) <input type="checkbox" data-act="mnokwami" data-id="${m.id}" ${m.noKwami ? "checked" : ""}></label>
      ${m.noKwami ? "" : `${kwamiSelect("mkwami", m.id, m.kwamiId)}
        <input type="text" placeholder="Frase do Kwami (ex.: Tikki, revele-se!)" value="${esc(m.revealPhrase)}" data-act="mrphrase" data-id="${m.id}">
        <div class="row"><button data-act="mrimg" data-id="${m.id}">${m.revealImage ? "Trocar" : "Escolher"} forma revelada do Kwami (opcional)</button>
          ${m.revealImage ? `<img class="prev" src="${m.revealImage.image.url}">` : ""}</div>`}
    </div>`).join("");

  const withK = catalog.filter((m) => !m.noKwami);
  const gsel = (act, val) => `<select data-act="${act}"><option value="">—</option>${withK.map((m) =>
    `<option value="${m.id}" ${val === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>`;
  const gim = `<section class="new">
      <h3>Gimmi (só os dois Kwamis: Tikki + Plagg)</h3>
      <div class="row"><label class="grow">Kwami A ${gsel("ga", gimmi.a)}</label><label class="grow">Kwami B ${gsel("gb", gimmi.b)}</label></div>
      <input type="text" placeholder="Nome (ex.: Gimmi)" value="${esc(gimmi.name)}" data-act="gname">
      <input type="text" placeholder="Frase (ex.: Gimmi, revele-se!)" value="${esc(gimmi.phrase)}" data-act="gphrase">
      <div class="row">
        <label>Cor <input type="color" value="${gimmi.color || "#ff7ad9"}" data-act="gcolor"></label>
        <button data-act="gimg">${gimmi.image ? "Trocar" : "Escolher"} imagem da fusão</button>
        ${gimmi.image ? `<img class="prev" src="${gimmi.image.image.url}">` : ""}
      </div>
      <p class="hint">Aparece no herói que tem os dois Miraculous. Os Kwamis se fundem na Gimmi, o símbolo surge embaixo e o mapa vira espaço. Não dá para usar junto com uma transformação ou com a fusão dos Miraculous.</p>
    </section>`;

  return `
    <section>${rows || `<p class="hint">Nenhum Miraculous criado ainda.</p>`}</section>
    <section class="new">
      <h3>Novo Miraculous (aparece para todos os jogadores)</h3>
      <input type="text" placeholder="Nome (ex.: Miraculous da Joaninha)" value="${esc(draft.name)}" data-act="dname">
      <input type="text" placeholder="Frase de transformação (ex.: Tikki, transformar!)" value="${esc(draft.phrase)}" data-act="dphrase">
      <label class="sw">Sem Kwami (outro tipo de transformação) <input type="checkbox" data-act="dnokwami" ${draft.noKwami ? "checked" : ""}></label>
      ${draft.noKwami ? "" : kwamiSelect("dkwami", "", draft.kwamiId)}
      <div class="row">
        <label>Cor do brilho <input type="color" value="${draft.color}" data-act="dcolor"></label>
        <button data-act="dicon">${draft.icon ? "Trocar ícone" : "Escolher ícone"}</button>
        ${draft.icon ? `<img class="prev" src="${draft.icon.image.url}">` : ""}
      </div>
      <button class="primary" data-act="madd">Criar Miraculous</button>
    </section>
    ${gim}`;
}

// ---------- GM: aba do herói (quem tem o quê + imagem de transformação) ----------
function heroView() {
  if (!hero) return `<p class="hint">Selecione no mapa o token de um herói e abra este painel de novo.</p>`;
  const title = `<h2>${esc(hero.name || "Token sem nome")}</h2>`;
  if (!catalog.length) return `${title}<p class="hint">Crie pelo menos um Miraculous na aba ao lado.</p>`;
  const cfg = cfgOf();
  if (cfg?.gimmiActive) {
    return `${title}<p class="hint">A Gimmi está revelada.</p>
      <button class="primary" data-act="go" data-id="gimmi-end">Encerrar a Gimmi</button>`;
  }
  if (cfg?.state === "transformed") {
    return `${title}<p class="hint">Esse herói está transformado agora. Destransforme para editar.</p>
      <button class="primary" data-act="revert">Destransformar</button>`;
  }
  const c = cfg ?? newCfg();
  const own = c.miraculous ?? {};
  const f = c.fusion ?? {};

  const ready = availableOptions(c, catalog, gimmi);
  const rows = catalog.map((m) => {
    const o = own[m.id] ?? {};
    const warn = !m.noKwami && !(m.kwamiId || m.kwamiName) ? `<small class="warn">Defina o Kwami na aba Miraculous</small>` : "";
    return `<section class="own ${o.active ? "on" : ""}">
      <div class="row mir">${icon(m)}<span class="grow">${esc(m.name)}</span>
        <label class="sw">Tem <input type="checkbox" data-act="own" data-id="${m.id}" ${o.active ? "checked" : ""}></label></div>
      ${o.active ? `<div class="row"><button data-act="mimg" data-id="${m.id}">${o.image ? "Trocar" : "Escolher"} imagem transformada</button>
        ${o.image ? `<img class="prev" src="${o.image.image.url}">` : ""}</div>${warn}
        ${ready.includes(m.id) ? `<button class="go" data-act="go" data-id="${m.id}">${esc(m.phrase || "Transformar")}</button>` : ""}` : ""}
    </section>`;
  }).join("");

  const active = catalog.filter((m) => own[m.id]?.active);
  const fp = fusionPair(c);
  const sel = (act, val) => `<select data-act="${act}"><option value="">—</option>${active.map((m) =>
    `<option value="${m.id}" ${val === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>`;
  const missing = [];
  if (!f.image) missing.push("imagem da fusão");
  if (fp) [fp.a, fp.b].forEach((id) => {
    const m = catalog.find((x) => x.id === id);
    if (m && !m.noKwami && !(m.kwamiId || m.kwamiName)) missing.push(`Kwami de ${m.name}`);
  });
  const fusion = active.length >= 2 ? `<section>
      <h3>Fusão dos Miraculous (une os poderes dos dois)</h3>
      <div class="row"><label class="grow">Miraculous A ${sel("fa", fp?.a)}</label><label class="grow">Miraculous B ${sel("fb", fp?.b)}</label></div>
      <input type="text" placeholder="Nome da fusão" value="${esc(f.name)}" data-act="fname">
      <input type="text" placeholder="Frase da fusão (ex.: Tikki, Plagg, fundam-se!)" value="${esc(f.phrase)}" data-act="fphrase">
      <div class="row">
        <label>Cor <input type="color" value="${f.color || "#ffffff"}" data-act="fcolor"></label>
        <button data-act="fimg">${f.image ? "Trocar" : "Escolher"} imagem da fusão</button>
        ${f.image ? `<img class="prev" src="${f.image.image.url}">` : ""}
      </div>
      ${missing.length ? `<small class="warn">Falta: ${missing.join(", ")}</small>` : `<p class="hint">Pronta: aparece ao clicar no herói.</p>`}
    </section>` : "";
  const extra = [
    ready.includes("fusion") ? `<button class="go" data-act="go" data-id="fusion">${esc(f.phrase || f.name || "Fusão dos Miraculous")}</button>` : "",
    ready.includes("gimmi") ? `<button class="go" data-act="go" data-id="gimmi">${esc(gimmi.phrase || `${gimmi.name || "Gimmi"}, revele-se`)}</button>` : "",
  ].join("");
  return `${title}${rows}${fusion}${extra}
    ${cfg ? `<button class="danger" data-act="clear">Remover configuração deste token</button>` : ""}`;
}

// o painel fecha quando a biblioteca abre, então quem escolhe é o background
function pick(data) {
  return OBR.broadcast.sendMessage(CH_PICK, data, { destination: "LOCAL" });
}

// ---------- eventos ----------
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a === "tab") { tab = b.dataset.tab; if (tab === "miraculous") await loadTokens(); render(); }
  else if (a === "vtest") playSound("transform", 2.3);
  else if (a === "dicon") { await OBR.player.setMetadata({ [DRAFT_KEY]: draft }); await pick({ kind: "icon" }); }
  else if (a === "madd") {
    if (!draft.name.trim()) return OBR.notification.show("Dê um nome ao Miraculous.", "WARNING");
    catalog = [...catalog, {
      id: crypto.randomUUID(), name: draft.name.trim(), phrase: draft.phrase.trim(),
      color: draft.color, icon: draft.icon, noKwami: draft.noKwami || undefined,
      kwamiId: draft.noKwami ? undefined : draft.kwamiId || undefined,
      kwamiName: draft.noKwami ? undefined : tokens.find((k) => k.id === draft.kwamiId)?.name,
    }];
    await saveCatalog(catalog);
    draft = { name: "", phrase: "", color: "#e23b3b", icon: null, kwamiId: "", noKwami: false };
    await OBR.player.setMetadata({ [DRAFT_KEY]: null });
    render();
  }
  else if (a === "mdel") { catalog = catalog.filter((m) => m.id !== id); await saveCatalog(catalog); render(); }
  else if (a === "mimg") await pick({ kind: "mir", heroId: hero.id, miraculousId: id });
  else if (a === "fimg") await pick({ kind: "fusion", heroId: hero.id });
  else if (a === "mrimg") await pick({ kind: "mreveal", miraculousId: id });
  else if (a === "gimg") await pick({ kind: "gimmi" });
  else if (a === "go") { await requestTransform(hero.id, id); OBR.action.close(); }
  else if (a === "revert") { await requestTransform(hero.id, "revert"); OBR.action.close(); }
  else if (a === "clear") {
    await OBR.scene.items.updateItems([hero.id], (items) => { delete items[0].metadata[HERO_KEY]; });
    delete hero.metadata[HERO_KEY]; lastCfgJson = "null"; render();
  }
});

app.addEventListener("input", (e) => {
  const a = e.target.dataset.act;
  if (a === "vol") setVolume(Number(e.target.value) / 100);
  else if (a === "dname") draft.name = e.target.value;
  else if (a === "dphrase") draft.phrase = e.target.value;
  else if (a === "dcolor") draft.color = e.target.value;
});

app.addEventListener("change", async (e) => {
  const t = e.target, a = t.dataset.act, id = t.dataset.id;
  const upd = async (patch) => {
    catalog = catalog.map((m) => (m.id === id ? { ...m, ...patch } : m));
    await saveCatalog(catalog);
  };
  if (a === "mcolor") await upd({ color: t.value });
  else if (a === "mphrase") await upd({ phrase: t.value });
  else if (a === "mkwami") await upd({ kwamiId: t.value || undefined, kwamiName: tokens.find((k) => k.id === t.value)?.name });
  else if (a === "mrphrase") await upd({ revealPhrase: t.value });
  else if (a === "mnokwami") { await upd({ noKwami: t.checked || undefined }); render(); }
  else if (a === "dnokwami") { draft.noKwami = t.checked; render(); }
  else if (a === "ga") { gimmi = { ...gimmi, a: t.value || undefined }; await saveGimmi(gimmi); }
  else if (a === "gb") { gimmi = { ...gimmi, b: t.value || undefined }; await saveGimmi(gimmi); }
  else if (a === "gname") { gimmi = { ...gimmi, name: t.value }; await saveGimmi(gimmi); }
  else if (a === "gphrase") { gimmi = { ...gimmi, phrase: t.value }; await saveGimmi(gimmi); }
  else if (a === "gcolor") { gimmi = { ...gimmi, color: t.value }; await saveGimmi(gimmi); }
  else if (a === "dkwami") draft.kwamiId = t.value;
  else if (a === "own") saveCfg((c) => { c.miraculous[id] = { ...c.miraculous[id], active: t.checked }; });
  else if (a === "fa") saveCfg((c) => { c.fusion.a = t.value || undefined; });
  else if (a === "fb") saveCfg((c) => { c.fusion.b = t.value || undefined; });
  else if (a === "fname") saveCfg((c) => { c.fusion.name = t.value; });
  else if (a === "fphrase") saveCfg((c) => { c.fusion.phrase = t.value; });
  else if (a === "fcolor") saveCfg((c) => { c.fusion.color = t.value; });
});
