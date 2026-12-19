import {
  OBR, HERO_KEY, CATALOG_KEY, getCatalog, saveCatalog, newCfg, requestTransform, CH_PICK, DRAFT_KEY,
} from "./shared.js";
import { getVolume, setVolume, playSound } from "./sound.js";

const app = document.getElementById("app");
let role = "PLAYER", tab = "herois", catalog = [], selId = null, hero = null, others = [];
let draft = { name: "", phrase: "", color: "#e23b3b", icon: null };

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

OBR.onReady(async () => {
  role = await OBR.player.getRole();
  catalog = await getCatalog();
  const pmd = await OBR.player.getMetadata();
  if (pmd[DRAFT_KEY]) draft = { ...draft, ...pmd[DRAFT_KEY] };
  const sel = await OBR.player.getSelection();
  selId = sel?.length === 1 ? sel[0] : null;
  await loadHero();
  render();

  OBR.room.onMetadataChange(async () => { catalog = await getCatalog(); render(); });
  OBR.player.onChange(async (p) => {
    const id = p.selection?.length === 1 ? p.selection[0] : null;
    if (id !== selId) { selId = id; await loadHero(); render(); }
  });
});

async function loadHero() {
  hero = null; others = [];
  if (!selId) return;
  const [it] = await OBR.scene.items.getItems([selId]);
  if (!it || it.type !== "IMAGE") return;
  hero = it;
  others = await OBR.scene.items.getItems((i) =>
    i.type === "IMAGE" && i.id !== selId && ["CHARACTER", "MOUNT", "PROP"].includes(i.layer));
}

async function saveCfg(mutator) {
  const cfg = JSON.parse(JSON.stringify(hero.metadata[HERO_KEY] ?? newCfg()));
  mutator(cfg);
  cfg.iconId = cfg.slots[0]?.miraculousId ?? cfg.slots[1]?.miraculousId ?? null;
  await OBR.scene.items.updateItems([hero.id], (items) => { items[0].metadata[HERO_KEY] = cfg; });
  hero.metadata[HERO_KEY] = cfg;
  render();
}

function render() {
  if (role !== "GM") {
    app.innerHTML = `<h1>Miraculous</h1><p class="hint">Quem configura é o mestre. Para se transformar, clique com o botão direito no seu token e escolha <b>Miraculous: transformar</b>.</p>${volumeRow()}`;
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

function catalogView() {
  const rows = catalog.map((m) => `
    <div class="mirblock">
      <div class="row mir">
        ${m.icon ? `<img class="ic" src="${m.icon.image.url}">` : `<span class="ic empty"></span>`}
        <span class="grow">${esc(m.name)}</span>
        <input type="color" value="${m.color}" data-act="mcolor" data-id="${m.id}">
        <button class="x" data-act="mdel" data-id="${m.id}" title="Apagar">×</button>
      </div>
      <input type="text" placeholder="Frase de transformação (ex.: Tikki, transformar!)" value="${esc(m.phrase)}" data-act="mphrase" data-id="${m.id}">
    </div>`).join("");
  return `
    <section>${rows || `<p class="hint">Nenhum Miraculous criado ainda.</p>`}</section>
    <section class="new">
      <h3>Novo Miraculous</h3>
      <input type="text" placeholder="Nome (ex.: Miraculous da Joaninha)" value="${esc(draft.name)}" data-act="dname">
      <input type="text" placeholder="Frase de transformação (ex.: Tikki, transformar!)" value="${esc(draft.phrase)}" data-act="dphrase">
      <div class="row">
        <label>Cor do brilho <input type="color" value="${draft.color}" data-act="dcolor"></label>
        <button data-act="dicon">${draft.icon ? "Trocar ícone" : "Escolher ícone"}</button>
        ${draft.icon ? `<img class="prev" src="${draft.icon.image.url}">` : ""}
      </div>
      <button class="primary" data-act="madd">Criar Miraculous</button>
    </section>`;
}

function heroView() {
  if (!hero) return `<p class="hint">Selecione no mapa o token de um herói e abra este painel de novo.</p>`;
  const cfg = hero.metadata[HERO_KEY];
  const title = `<h2>${esc(hero.name || "Token sem nome")}</h2>`;
  if (!catalog.length) return `${title}<p class="hint">Crie pelo menos um Miraculous na aba ao lado.</p>`;
  if (cfg?.state === "transformed") {
    return `${title}<p class="hint">Esse herói está transformado agora. Destransforme para editar.</p>
      <button class="primary" data-act="revert">Destransformar</button>`;
  }
  const c = cfg ?? newCfg();
  const slot = (i) => {
    const s = c.slots[i] ?? {};
    const mOpts = [`<option value="">Nenhum</option>`, ...catalog.map((m) =>
      `<option value="${m.id}" ${s.miraculousId === m.id ? "selected" : ""}>${esc(m.name)}</option>`)].join("");
    const kOpts = [`<option value="">Escolher token…</option>`, ...others.map((k) =>
      `<option value="${k.id}" ${s.kwamiId === k.id ? "selected" : ""}>${esc(k.name || "(sem nome)")} · ${k.id.slice(0, 4)}</option>`)].join("");
    return `<section>
      <h3>Miraculous ${i + 1}</h3>
      <label>Qual Miraculous <select data-act="slotm" data-slot="${i}">${mOpts}</select></label>
      <div class="row"><button data-act="slotimg" data-slot="${i}">${s.image ? "Trocar" : "Escolher"} imagem transformada</button>
        ${s.image ? `<img class="prev" src="${s.image.image.url}">` : ""}</div>
      <label>Token do Kwami <select data-act="slotk" data-slot="${i}">${kOpts}</select></label>
    </section>`;
  };
  const both = c.slots[0]?.miraculousId && c.slots[1]?.miraculousId;
  const fusion = both ? `<section>
      <h3>Fusão (usa os dois Kwamis)</h3>
      <input type="text" placeholder="Nome da fusão" value="${esc(c.fusion.name)}" data-act="fname">
      <input type="text" placeholder="Frase da fusão (ex.: Tikki, Plagg, fusão!)" value="${esc(c.fusion.phrase)}" data-act="fphrase">
      <div class="row">
        <label>Cor <input type="color" value="${c.fusion.color || "#ffffff"}" data-act="fcolor"></label>
        <button data-act="fimg">${c.fusion.image ? "Trocar" : "Escolher"} imagem</button>
        ${c.fusion.image ? `<img class="prev" src="${c.fusion.image.image.url}">` : ""}
      </div>
    </section>` : "";
  return `${title}${slot(0)}${slot(1)}${fusion}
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
  const a = b.dataset.act, slot = Number(b.dataset.slot);
  if (a === "tab") { tab = b.dataset.tab; render(); }
  else if (a === "vtest") playSound("transform", 2.3);
  else if (a === "dicon") { await OBR.player.setMetadata({ [DRAFT_KEY]: draft }); await pick({ kind: "icon" }); }
  else if (a === "madd") {
    if (!draft.name.trim()) return OBR.notification.show("Dê um nome ao Miraculous.", "WARNING");
    catalog = [...catalog, { id: crypto.randomUUID(), name: draft.name.trim(), phrase: draft.phrase.trim(), color: draft.color, icon: draft.icon }];
    await saveCatalog(catalog);
    draft = { name: "", phrase: "", color: "#e23b3b", icon: null };
    await OBR.player.setMetadata({ [DRAFT_KEY]: null });
    render();
  }
  else if (a === "mdel") { catalog = catalog.filter((m) => m.id !== b.dataset.id); await saveCatalog(catalog); render(); }
  else if (a === "slotimg") await pick({ kind: "slot", heroId: hero.id, slot });
  else if (a === "fimg") await pick({ kind: "fusion", heroId: hero.id });
  else if (a === "revert") { await requestTransform(hero.id, "revert"); OBR.popover.close("com.github.owlbear-rodeo.action"); }
  else if (a === "clear") {
    await OBR.scene.items.updateItems([hero.id], (items) => { delete items[0].metadata[HERO_KEY]; });
    delete hero.metadata[HERO_KEY]; render();
  }
});

app.addEventListener("input", (e) => {
  const a = e.target.dataset.act;
  if (a === "vol") setVolume(Number(e.target.value) / 100);
  else if (a === "dname") draft.name = e.target.value;
  else if (a === "dcolor") draft.color = e.target.value;
});

app.addEventListener("change", async (e) => {
  const t = e.target, a = t.dataset.act, slot = Number(t.dataset.slot);
  if (a === "mcolor") {
    catalog = catalog.map((m) => (m.id === t.dataset.id ? { ...m, color: t.value } : m));
    await saveCatalog(catalog);
  }
  else if (a === "mphrase") {
    catalog = catalog.map((m) => (m.id === t.dataset.id ? { ...m, phrase: t.value } : m));
    await saveCatalog(catalog);
  }
  else if (a === "fphrase") saveCfg((c) => { c.fusion.phrase = t.value; });
  else if (a === "slotm") saveCfg((c) => { c.slots[slot] = { ...c.slots[slot], miraculousId: t.value || undefined }; });
  else if (a === "slotk") saveCfg((c) => { c.slots[slot] = { ...c.slots[slot], kwamiId: t.value || undefined }; });
  else if (a === "fname") saveCfg((c) => { c.fusion.name = t.value; });
  else if (a === "fcolor") saveCfg((c) => { c.fusion.color = t.value; });
});
