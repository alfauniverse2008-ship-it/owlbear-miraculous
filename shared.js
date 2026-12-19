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
export const DRAFT_KEY = `${NS}/draft`;

export async function getCatalog() {
  const md = await OBR.room.getMetadata();
  return md[CATALOG_KEY]?.list ?? [];
}
export async function saveCatalog(list) {
  await OBR.room.setMetadata({ [CATALOG_KEY]: { list } });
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
  return { slots: [{}, {}], fusion: {}, state: "normal" };
}

// opções de transformação que o herói tem configuradas
export function availableOptions(cfg) {
  const opts = [];
  const ok = (s) => s && s.miraculousId && s.image && s.kwamiId;
  (cfg.slots ?? []).forEach((s, i) => { if (ok(s)) opts.push(i); });
  if (ok(cfg.slots?.[0]) && ok(cfg.slots?.[1]) && cfg.fusion?.image) opts.push("fusion");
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
