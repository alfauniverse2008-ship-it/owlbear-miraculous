import OBR, { buildShape, buildImage } from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.0.0/+esm";
export { OBR, buildShape, buildImage };

export const NS = "com.miraculous.transform";
export const HERO_KEY = `${NS}/hero`;
export const KWAMI_KEY = `${NS}/kwami`;
export const CATALOG_KEY = `${NS}/catalog`;
export const CH_REQ = `${NS}/request`;
export const CH_ANIM = `${NS}/anim`;
export const CH_MSG = `${NS}/msg`;
export const CH_PICK = `${NS}/pick`;
export const KWAMI_TAG = `${NS}/kwamitag`; // marca no token: de qual Miraculous ele é o Kwami
export const KWAMI_ST = `${NS}/kwamist`;   // Kwami revelado ou não
export const GIMMI_TOKEN = `${NS}/gimmitoken`;
export const DRAFT_KEY = `${NS}/draft`;

export async function getCatalog() {
  const md = await OBR.room.getMetadata();
  return md[CATALOG_KEY]?.list ?? [];
}
export async function saveCatalog(list) {
  const md = await OBR.room.getMetadata();
  await OBR.room.setMetadata({ [CATALOG_KEY]: { ...(md[CATALOG_KEY] ?? {}), list } });
}
// fusão dos dois Kwamis (ex.: Tikki + Plagg = Gimmi)
export async function getGimmi() {
  const md = await OBR.room.getMetadata();
  return md[CATALOG_KEY]?.gimmi ?? {};
}
export async function saveGimmi(gimmi) {
  const md = await OBR.room.getMetadata();
  await OBR.room.setMetadata({ [CATALOG_KEY]: { ...(md[CATALOG_KEY] ?? {}), gimmi } });
}

export async function getKwamiItems() {
  return OBR.scene.items.getItems((i) => i.type === "IMAGE" && ["CHARACTER", "MOUNT", "PROP"].includes(i.layer));
}

// acha o token do Kwami: primeiro pelo id; se o token foi apagado e recolocado, pelo nome
export function findKwami(cat, items) {
  if (!cat || cat.noKwami) return null;
  const byId = items.find((i) => i.id === cat.kwamiId);
  if (byId) return byId;
  const nm = (cat.kwamiName || "").trim().toLowerCase();
  if (!nm) return null;
  const same = items.filter((i) => (i.name || "").trim().toLowerCase() === nm);
  return same.find((i) => kwamiIsOnMap(i)) ?? same[0] ?? null;
}

// Abre a biblioteca de imagens do Owlbear e devolve {image, grid}
export async function pickImage() {
  const res = await OBR.assets.downloadImages(false);
  if (!res || !res.length) return null;
  const d = res[0];
  const i = d.image;
  return {
    image: { url: i.url, mime: i.mime, width: i.width, height: i.height },
    grid: { dpi: d.grid.dpi, offset: d.grid.offset },
  };
}

export function newCfg() {
  return { miraculous: {}, fusion: {}, state: "normal", iconId: null };
}

// primeiro Miraculous que o herói tem ativado (usado para o ícone do menu)
export function firstActiveId(cfg) {
  const m = cfg?.miraculous ?? {};
  return Object.keys(m).find((id) => m[id]?.active) ?? null;
}

// par que se funde: o escolhido pelo mestre ou, se ele não escolheu, os dois primeiros ativados
export function fusionPair(cfg) {
  const m = cfg?.miraculous ?? {};
  const act = Object.keys(m).filter((id) => m[id]?.active);
  const f = cfg?.fusion ?? {};
  const a = f.a && m[f.a]?.active ? f.a : act[0];
  const b = f.b && m[f.b]?.active && f.b !== a ? f.b : act.find((id) => id !== a);
  return a && b ? { a, b } : null;
}

// opções de transformação prontas: Miraculous ativo + imagem + (Kwami definido, ou "sem Kwami")
export function availableOptions(cfg, catalog, gimmi) {
  const opts = [];
  const ready = (id) => {
    const m = cfg.miraculous?.[id];
    const c = catalog.find((x) => x.id === id);
    return !!(m?.active && m.image && c && (c.noKwami || c.kwamiId || c.kwamiName));
  };
  catalog.forEach((c) => { if (ready(c.id)) opts.push(c.id); });
  // fusão dos Miraculous (une os poderes): precisa dos dois ativados e da imagem da fusão;
  // as imagens de cada Miraculous separado NÃO são necessárias
  const fp = fusionPair(cfg);
  const kOk = (id) => {
    const c = catalog.find((x) => x.id === id);
    return !!(c && cfg.miraculous?.[id]?.active && (c.noKwami || c.kwamiId || c.kwamiName));
  };
  if (fp && cfg.fusion?.image && kOk(fp.a) && kOk(fp.b)) opts.push("fusion");
  if (gimmi?.a && gimmi?.b && gimmi.a !== gimmi.b) {
    const A = catalog.find((x) => x.id === gimmi.a), B = catalog.find((x) => x.id === gimmi.b);
    const has = (c) => c && !c.noKwami && (c.kwamiId || c.kwamiName) && cfg.miraculous?.[c.id]?.active;
    if (has(A) && has(B)) opts.push("gimmi");
  }
  return opts;
}

export function kwamiIsOnMap(k) {
  return !!k && k.visible !== false && !k.metadata?.[KWAMI_KEY];
}

export function requestTransform(heroId, option) {
  return OBR.broadcast.sendMessage(CH_REQ, { heroId, option }, { destination: "ALL" });
}

export function tokenSize(item, sceneDpi) {
  const w = Math.max(item.image.width, item.image.height);
  return (w / item.grid.dpi) * sceneDpi * Math.abs(item.scale?.x ?? 1);
}
