import {
  OBR, buildShape, buildImage, NS, HERO_KEY, KWAMI_KEY, KWAMI_TAG, KWAMI_ST, GIMMI_TOKEN,
  CH_REQ, CH_ANIM, CH_MSG, CH_PICK, DRAFT_KEY,
  getCatalog, saveCatalog, getGimmi, saveGimmi, getKwamiItems, findKwami,
  availableOptions, kwamiIsOnMap, requestTransform, tokenSize, pickImage, newCfg, firstActiveId, fusionPair,
} from "./shared.js";
import { playSound } from "./sound.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);
const clone = (o) => JSON.parse(JSON.stringify(o));
const busy = new Set();
const WIPE_MS = 2600; // tempo da "troca subindo" (brilho varrendo do pé até a cabeça)

function heroGeom(h, dpi) {
  const sx = (dpi / h.grid.dpi) * h.scale.x, sy = (dpi / h.grid.dpi) * h.scale.y;
  return {
    x: h.position.x, y: h.position.y, size: tokenSize(h, dpi),
    tlx: h.position.x - h.grid.offset.x * sx, tly: h.position.y - h.grid.offset.y * sy,
    w: h.image.width * Math.abs(sx), h: h.image.height * Math.abs(sy),
    image: h.image, grid: h.grid, scale: h.scale, rotation: h.rotation ?? 0,
  };
}

OBR.onReady(() => {
  buildMenu();
  OBR.room.onMetadataChange(() => { buildMenu(); scheduleHeal(); });
  const onScene = () => { migrate(); heal(); syncSpaceFromScene(); };
  OBR.scene.isReady().then((r) => { if (r) onScene(); });
  OBR.scene.onReadyChange((r) => { if (r) onScene(); else stopSpace(true); });
  OBR.scene.items.onChange((items) => { scheduleHeal(); syncSpace(items); });

  OBR.broadcast.onMessage(CH_PICK, onPick);
  OBR.broadcast.onMessage(CH_REQ, onRequest);
  OBR.broadcast.onMessage(CH_ANIM, (ev) => {
    if (ev.data.phrase) OBR.notification.show(ev.data.phrase, "INFO");
    playAnim(ev.data);
  });
  OBR.broadcast.onMessage(CH_MSG, async (ev) => {
    const role = await OBR.player.getRole();
    if (role === "GM" || ev.data.owner === OBR.player.id) OBR.notification.show(ev.data.text, "WARNING");
  });
});

// ---------- lógica (só o mestre executa) ----------
async function onRequest(ev) {
  if ((await OBR.player.getRole()) !== "GM") return;
  const { heroId, option } = ev.data;
  if (busy.has(heroId)) return;
  busy.add(heroId);
  try {
    if (option === "revert") await revert(heroId);
    else if (option === "gimmi") await gimmi(heroId);
    else if (option === "gimmi-end") await gimmiEnd(heroId);
    else if (option === "reveal") await reveal(heroId);
    else await transform(heroId, option);
  } catch (e) {
    console.error(e);
  } finally {
    busy.delete(heroId);
  }
}

function warn(hero, text) {
  return OBR.broadcast.sendMessage(CH_MSG, { text, owner: hero.createdUserId }, { destination: "ALL" });
}

const kwamiMissingMsg = (hero, c, k) =>
  `O Kwami${k?.name || c.kwamiName ? ` (${k?.name || c.kwamiName})` : ""} não está no mapa, então ${hero.name || "o herói"} não pode se transformar.`;

async function transform(heroId, option) {
  const [hero] = await OBR.scene.items.getItems([heroId]);
  const cfg = hero?.metadata?.[HERO_KEY];
  if (!cfg || cfg.state === "transformed") return;

  if (cfg.gimmiActive) return warn(hero, "A Gimmi está revelada. Encerre a Gimmi antes de transformar.");
  const catalog = await getCatalog();
  const fus = option === "fusion";
  const fp = fus ? fusionPair(cfg) : null;
  if (fus && !fp) return warn(hero, "Para fundir os Miraculous, o herói precisa ter dois ativados.");
  const ids = fus ? [fp.a, fp.b] : [option];
  const cats = ids.map((id) => catalog.find((c) => c.id === id));
  const form = fus ? cfg.fusion : cfg.miraculous?.[option];
  if (!form?.image || cats.some((c) => !c)) return warn(hero, "Essa transformação não está completa (falta a imagem transformada).");
  if (cats.some((c) => !c.noKwami && !(c.kwamiId || c.kwamiName))) return warn(hero, "Falta definir o Kwami desse Miraculous.");
  if (ids.some((id) => !cfg.miraculous?.[id]?.active)) return warn(hero, "O herói não tem esse Miraculous ativado.");

  // transformações "sem Kwami" não precisam de token nenhum no mapa
  const items = await getKwamiItems();
  const kwamis = [];
  for (const c of cats) {
    if (c.noKwami) continue;
    const k = findKwami(c, items);
    if (!kwamiIsOnMap(k)) return warn(hero, kwamiMissingMsg(hero, c, k));
    kwamis.push(k);
  }

  const dpi = await OBR.scene.grid.getDpi();
  const color = fus ? cfg.fusion.color || "#ffffff" : cats[0].color || "#ff3b30";
  const phrase = fus ? cfg.fusion.phrase : cats[0].phrase;
  const swapAt = kwamis.length ? 2300 : 900;
  const payload = {
    color,
    phrase,
    hero: heroGeom(hero, dpi),
    kwamis: kwamis.map((k) => ({
      x: k.position.x, y: k.position.y, image: k.image, grid: k.grid, scale: k.scale, size: tokenSize(k, dpi),
    })),
    swapAt,
    wipe: WIPE_MS,
    dur: swapAt + WIPE_MS + 500,
  };
  await OBR.broadcast.sendMessage(CH_ANIM, payload, { destination: "ALL" });

  // o Kwami "some" do mapa (fica escondido até destransformar)
  const kwamiIds = kwamis.map((k) => k.id);
  if (kwamiIds.length) {
    await OBR.scene.items.updateItems(kwamiIds, (arr) => {
      arr.forEach((k) => { k.visible = false; k.metadata[KWAMI_KEY] = { heroId }; });
    });
  }

  await sleep(swapAt);

  await OBR.scene.items.updateItems([heroId], (arr) => {
    const h = arr[0];
    const c = clone(h.metadata[HERO_KEY]);
    c.normal = c.normal ?? { image: h.image, grid: h.grid };
    c.state = "transformed";
    c.active = { kwamiIds, color };
    h.image = form.image;
    h.grid = form.grid;
    h.metadata[HERO_KEY] = c;
  });
}

// devolve os Kwamis escondidos para o mapa, em volta do herói
async function releaseKwamis(kwamiIds, hero, size) {
  if (!kwamiIds?.length) return;
  const found = await OBR.scene.items.getItems(kwamiIds);
  if (!found.length) return;
  await OBR.scene.items.updateItems(found.map((k) => k.id), (arr) => {
    arr.forEach((k, i) => {
      const a = (Math.PI * 2 * i) / arr.length + Math.PI / 4;
      k.position = { x: hero.position.x + Math.cos(a) * size * 0.9, y: hero.position.y + Math.sin(a) * size * 0.9 };
      k.visible = true;
      delete k.metadata[KWAMI_KEY];
    });
  });
}

async function revert(heroId) {
  const [hero] = await OBR.scene.items.getItems([heroId]);
  const cfg = hero?.metadata?.[HERO_KEY];
  if (!cfg || cfg.state !== "transformed" || !cfg.normal) return;
  const dpi = await OBR.scene.grid.getDpi();
  await OBR.broadcast.sendMessage(CH_ANIM, {
    color: cfg.active?.color || "#ffffff",
    hero: heroGeom(hero, dpi),
    kwamis: [], swapAt: 400, wipe: WIPE_MS, dur: 400 + WIPE_MS + 500,
  }, { destination: "ALL" });
  await sleep(400);

  const size = tokenSize(hero, dpi);
  await OBR.scene.items.updateItems([heroId], (arr) => {
    const h = arr[0];
    const c = clone(h.metadata[HERO_KEY]);
    h.image = c.normal.image;
    h.grid = c.normal.grid;
    c.state = "normal";
    delete c.active;
    h.metadata[HERO_KEY] = c;
  });
  await releaseKwamis(cfg.active?.kwamiIds, hero, size);
}

// "Tikki, revele-se": efeito no próprio Kwami (e troca de imagem, se o mestre definiu a forma revelada)
async function reveal(itemId) {
  const [item] = await OBR.scene.items.getItems([itemId]);
  if (!item) return;
  const catalog = await getCatalog();
  const cat = catalog.find((c) => c.id === item.metadata?.[KWAMI_TAG]);
  if (!cat) return;
  const dpi = await OBR.scene.grid.getDpi();
  const revealing = !item.metadata?.[KWAMI_ST]?.revealed;
  const swappable = !!cat.revealImage;
  await OBR.broadcast.sendMessage(CH_ANIM, {
    color: cat.color || "#ff7ad9",
    phrase: revealing ? cat.revealPhrase || `${item.name || "Kwami"}, revele-se` : undefined,
    hero: heroGeom(item, dpi),
    kwamis: [], noStrips: !swappable, swapAt: 500, wipe: 1800, dur: 500 + 1800 + 500,
  }, { destination: "ALL" });
  if (!swappable) return;
  await sleep(500);
  await OBR.scene.items.updateItems([itemId], (arr) => {
    const k = arr[0];
    if (revealing) {
      k.metadata[KWAMI_ST] = { revealed: true, normal: { image: k.image, grid: k.grid } };
      k.image = cat.revealImage.image;
      k.grid = cat.revealImage.grid;
    } else {
      const n = k.metadata[KWAMI_ST]?.normal;
      if (n) { k.image = n.image; k.grid = n.grid; }
      delete k.metadata[KWAMI_ST];
    }
  });
}

// "Gimmi, revele-se": os dois Kwamis se fundem, surge a Gimmi e o mapa vira espaço
async function gimmi(heroId) {
  const [hero] = await OBR.scene.items.getItems([heroId]);
  const cfg = hero?.metadata?.[HERO_KEY];
  if (!cfg || cfg.gimmiActive) return;
  if (cfg.state === "transformed") return warn(hero, "Destransforme o herói antes de a Gimmi se revelar (os Kwamis estão em uso).");

  const catalog = await getCatalog();
  const g = await getGimmi();
  const A = catalog.find((c) => c.id === g.a), B = catalog.find((c) => c.id === g.b);
  if (!A || !B || A.id === B.id || A.noKwami || B.noKwami) return warn(hero, "A Gimmi não está configurada (escolha os dois Kwamis na aba Miraculous).");
  if (!cfg.miraculous?.[A.id]?.active || !cfg.miraculous?.[B.id]?.active) return warn(hero, "O herói precisa ter os dois Miraculous ativados.");

  const items = await getKwamiItems();
  const kwamis = [];
  for (const c of [A, B]) {
    const k = findKwami(c, items);
    if (!kwamiIsOnMap(k)) return warn(hero, kwamiMissingMsg(hero, c, k).replace("não pode se transformar", "não pode chamar a Gimmi"));
    kwamis.push(k);
  }

  const dpi = await OBR.scene.grid.getDpi();
  const size = tokenSize(hero, dpi);
  const swapAt = 2300;
  await OBR.broadcast.sendMessage(CH_ANIM, {
    color: g.color || "#ff7ad9",
    phrase: g.phrase || `${g.name || "Gimmi"}, revele-se`,
    hero: heroGeom(hero, dpi),
    kwamis: kwamis.map((k) => ({ x: k.position.x, y: k.position.y, image: k.image, grid: k.grid, scale: k.scale, size: tokenSize(k, dpi) })),
    noStrips: true, swapAt, wipe: 1800, dur: swapAt + 1800 + 500,
  }, { destination: "ALL" });

  const kwamiIds = kwamis.map((k) => k.id);
  await OBR.scene.items.updateItems(kwamiIds, (arr) => {
    arr.forEach((k) => { k.visible = false; k.metadata[KWAMI_KEY] = { heroId }; });
  });
  await sleep(swapAt);

  let tokenId = null;
  if (g.image) {
    const it = buildImage(g.image.image, g.image.grid)
      .position({ x: hero.position.x, y: hero.position.y - size * 1.1 })
      .layer("CHARACTER").name(g.name || "Gimmi").metadata({ [GIMMI_TOKEN]: { heroId } }).build();
    await OBR.scene.items.addItems([it]);
    tokenId = it.id;
  }
  await OBR.scene.items.updateItems([heroId], (arr) => {
    const h = arr[0];
    const c = clone(h.metadata[HERO_KEY]);
    c.gimmiActive = true;
    c.gimmi = { kwamiIds, tokenId };
    h.metadata[HERO_KEY] = c;
  });
}

async function gimmiEnd(heroId) {
  const [hero] = await OBR.scene.items.getItems([heroId]);
  const cfg = hero?.metadata?.[HERO_KEY];
  if (!cfg?.gimmiActive) return;
  const dpi = await OBR.scene.grid.getDpi();
  const g = await getGimmi();
  await OBR.broadcast.sendMessage(CH_ANIM, {
    color: g.color || "#ff7ad9", hero: heroGeom(hero, dpi),
    kwamis: [], noStrips: true, swapAt: 300, wipe: 1200, dur: 300 + 1200 + 500,
  }, { destination: "ALL" });
  await sleep(300);
  if (cfg.gimmi?.tokenId) { try { await OBR.scene.items.deleteItems([cfg.gimmi.tokenId]); } catch (e) { /* já apagado */ } }
  await OBR.scene.items.updateItems([heroId], (arr) => {
    const h = arr[0];
    const c = clone(h.metadata[HERO_KEY]);
    c.gimmiActive = false;
    delete c.gimmi;
    h.metadata[HERO_KEY] = c;
  });
  await releaseKwamis(cfg.gimmi?.kwamiIds, hero, tokenSize(hero, dpi));
}

// ---------- reconhecer o Kwami mesmo se o token for apagado e recolocado ----------
let healTimer = null, healing = false;
function scheduleHeal() {
  clearTimeout(healTimer);
  healTimer = setTimeout(heal, 700);
}
async function heal() {
  if (healing) return;
  healing = true;
  try {
    if ((await OBR.player.getRole()) !== "GM") return;
    if (!(await OBR.scene.isReady())) return;
    const catalog = await getCatalog();
    if (!catalog.length) return;
    const items = await getKwamiItems();
    let changed = false;
    const tags = new Map(); // id do token -> id do Miraculous (ou null para tirar a marca)
    for (const c of catalog) {
      if (c.noKwami) continue;
      const k = findKwami(c, items);
      if (!k) continue;
      if (c.kwamiId !== k.id) { c.kwamiId = k.id; changed = true; }
      if (k.name && c.kwamiName !== k.name) { c.kwamiName = k.name; changed = true; }
      if (k.metadata?.[KWAMI_TAG] !== c.id) tags.set(k.id, c.id);
    }
    for (const i of items) {
      const t = i.metadata?.[KWAMI_TAG];
      if (t && !tags.has(i.id) && !catalog.some((c) => c.id === t && c.kwamiId === i.id)) tags.set(i.id, null);
    }
    if (changed) await saveCatalog(catalog);
    if (tags.size) {
      await OBR.scene.items.updateItems([...tags.keys()], (arr) => arr.forEach((i) => {
        const v = tags.get(i.id);
        if (v) i.metadata[KWAMI_TAG] = v; else delete i.metadata[KWAMI_TAG];
      }));
    }
  } catch (e) {
    console.error(e);
  } finally {
    healing = false;
  }
}

// ---------- animação (todos os jogadores veem, só localmente) ----------
let animating = false;

// corta a imagem do token em faixas horizontais (para a troca "subindo")
async function sliceImage(image, grid, n) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = image.url; });
  const f = image.width / img.naturalWidth;
  const w = img.naturalWidth, h = img.naturalHeight;
  const out = [];
  for (let i = 0; i < n; i++) {
    const ya = Math.max(0, Math.floor((i * h) / n) - 1);
    const yb = Math.min(h, Math.floor(((i + 1) * h) / n) + 1); // 1px de sobreposição evita linhas
    const c = document.createElement("canvas");
    c.width = w; c.height = yb - ya;
    c.getContext("2d").drawImage(img, 0, ya, w, yb - ya, 0, 0, w, yb - ya);
    out.push({
      image: { url: c.toDataURL("image/png"), mime: "image/png", width: image.width, height: (yb - ya) * f },
      grid: { dpi: grid.dpi, offset: { x: grid.offset.x, y: grid.offset.y - ya * f } },
      centerFrac: (i + 0.5) / n, // posição da faixa no token (0 = topo, 1 = pé)
    });
  }
  return out;
}

// sprites de brilho prontos (Kenney Particle Pack, CC0) em assets/fx, em 8 cores + branco
const FX_PX = 256, NEB_PX = 384;
function hueBucket(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "315";
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (mx < 0.15 || d / mx < 0.18) return "w";
  let h;
  if (d === 0) h = 0; else if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return String((Math.round(h / 45) % 8) * 45);
}
const fxUrl = (name, bucket) => new URL(`assets/fx/${name}_${bucket}.png`, location.href).href;
function spriteItem(name, bucket, px, sceneDpi, w, x, y, layer) {
  const s = w / sceneDpi; // dpi = px: a imagem tem 1 casa de largura em escala 1
  return buildImage({ url: fxUrl(name, bucket), mime: "image/png", width: px, height: px }, { dpi: px, offset: { x: px / 2, y: px / 2 } })
    .position({ x, y }).scale({ x: s, y: s }).layer(layer).disableHit(true).locked(true).build();
}

async function playAnim(p) {
  if (!(await OBR.scene.isReady())) return;
  const t0 = performance.now();
  const dpi = await OBR.scene.grid.getDpi();
  const H = p.hero;
  const { x: cx, y: cy, size } = H;
  const B = hueBucket(p.color);
  const T_SWAP = p.swapAt / 1000, WIPE = p.wipe / 1000, T_WIPE_END = T_SWAP + WIPE, T_END = p.dur / 1000;
  const N_ORB = 8, N_TR = 14, N_KT = 5, N_STRIPS = 16;
  const A = T_SWAP * 0.55; // fase em que o Kwami é puxado

  // som (mesmo para transformar e destransformar)
  try { playSound(p.kwamis.length ? "transform" : "revert", T_SWAP); } catch (e) { /* sem som */ }

  let strips = [];
  if (!p.noStrips) {
    try { strips = await sliceImage(H.image, H.grid, N_STRIPS); } catch (e) { strips = []; }
  }

  const all = [];
  const add = (it) => { all.push(it); return all.length - 1; };
  const S = (name, bucket, w, layer = "ATTACHMENT") => spriteItem(name, bucket, FX_PX, dpi, w, cx, cy, layer);

  // roupa antiga por baixo dos brilhos
  const ixStrips = strips.map((s) => add(
    buildImage(s.image, s.grid).position({ x: cx, y: cy }).scale(H.scale).rotation(H.rotation)
      .layer("ATTACHMENT").disableHit(true).locked(true).build()));
  const ixAura = add(S("glow", B, size * 2.6, "PROP"));
  const ixRing = [add(S("ring", B, size, "PROP")), add(S("ring", B, size, "PROP"))];
  const ixMagic = add(S("magic3", B, size * 2.4, "PROP"));
  const ixOrb = Array.from({ length: N_ORB }, (_, i) => add(S(i % 2 ? "star6" : "star1", i % 3 === 0 ? "w" : B, size * 0.3)));
  const ixClone = p.kwamis.map((k) => add(
    buildImage(k.image, k.grid).position({ x: k.x, y: k.y }).scale(k.scale)
      .layer("ATTACHMENT").disableHit(true).locked(true).build()));
  const ixKT = p.kwamis.map(() => Array.from({ length: N_KT }, () => add(S("star1", B, size * 0.26))));
  const ixTw = [add(S("twirl1", B, size * 1.6)), add(S("twirl3", "w", size * 1.4))];
  const ixBar = add(S("flare", "w", size));
  const ixTr = Array.from({ length: N_TR }, (_, i) => add(S(i % 2 ? "star1" : "star6", i % 3 === 0 ? "w" : B, size * 0.2)));
  const ixFlashG = add(S("glow", "w", size));
  const ixFlashS = add(S("flare", "w", size));

  const ids = all.map((i) => i.id);
  await OBR.scene.local.addItems(all);

  const rnd = (k) => { const v = Math.sin(k * 12.9898) * 43758.5453; return v - Math.floor(v); };
  // caminho do Kwami: espiral até o herói, depois órbita cada vez menor
  const kpath = (k, idx, T) => {
    const dx = k.x - cx, dy = k.y - cy;
    const r0 = Math.hypot(dx, dy), th0 = Math.atan2(dy, dx);
    const orbitR = size * 0.95;
    let r, th, f = 1;
    if (T < A) {
      const a = ease(clamp(T / A, 0, 1));
      r = r0 * (1 - a) + orbitR * a;
      th = th0 + a * Math.PI * 2.5;
    } else {
      const b = clamp((T - A) / (T_SWAP - A), 0, 1);
      r = orbitR * (1 - 0.85 * b);
      th = th0 + Math.PI * 2.5 + b * b * Math.PI * 5 + idx * Math.PI;
      f = 1 - 0.6 * b;
    }
    return { x: cx + Math.cos(th) * r, y: cy + Math.sin(th) * r, f };
  };

  const timer = setInterval(async () => {
    if (animating) return;
    const T = (performance.now() - t0) / 1000;
    if (T >= T_END) {
      clearInterval(timer);
      await OBR.scene.local.deleteItems(ids);
      return;
    }
    animating = true;
    try {
      const build = clamp(T / T_SWAP, 0, 1);
      const q = clamp((T - T_SWAP) / WIPE, 0, 1);               // progresso da troca (0 = pé, 1 = cabeça)
      const fade = clamp((T - T_WIPE_END) / (T_END - T_WIPE_END), 0, 1);
      const out = 1 - fade;                                      // tudo encolhe no final
      const bottom = H.tly + H.h, bandY = bottom - q * H.h;
      const wiping = T >= T_SWAP && T < T_WIPE_END;

      await OBR.scene.local.updateItems(ids, (arr) => {
        const sz = (it, w, h = w) => { it.scale = { x: Math.max(w, 0.01) / dpi, y: Math.max(h, 0.01) / dpi }; };
        const put = (it, x, y) => { it.position = { x, y }; };

        // aura suave atrás do herói
        sz(arr[ixAura], size * (1.5 + 1.1 * build) * (1 + 0.07 * Math.sin(T * 8)) * out);
        // ondas de luz que se abrem
        ixRing.forEach((ix, i) => {
          const life = (T * 0.8 + i * 0.5) % 1;
          sz(arr[ix], size * (0.5 + 1.8 * life) * (life > 0.7 ? (1 - life) / 0.3 : 1) * out);
        });
        // círculo mágico girando
        const mg = arr[ixMagic];
        mg.rotation = (T * 40) % 360;
        sz(mg, size * 2.4 * ease(clamp(T / 0.8, 0, 1)) * (1 - clamp((T - T_SWAP) / 0.5, 0, 1)));

        // estrelas: orbitam no começo; na troca viram o anel que sobe pelo corpo
        ixOrb.forEach((ix, i) => {
          const o = arr[ix];
          const a = T * (wiping ? 6 : 3) + (i * Math.PI * 2) / N_ORB;
          let x, y;
          if (T < T_SWAP) {
            const r = size * (0.65 + 0.35 * Math.sin(T * 4 + i));
            x = cx + Math.cos(a) * r; y = cy + Math.sin(a) * r;
          } else {
            x = cx + Math.cos(a) * H.w * 0.5; y = bandY + Math.sin(a) * H.h * 0.035;
          }
          put(o, x, y);
          o.rotation = (T * 90 + i * 40) % 360;
          sz(o, size * (0.3 + 0.12 * Math.sin(T * 7 + i)) * (T < 0.15 ? T / 0.15 : 1) * (T < T_WIPE_END ? 1 : out));
        });

        // Kwamis puxados em espiral, com rastro de brilhos
        p.kwamis.forEach((k, idx) => {
          const c = arr[ixClone[idx]];
          if (T >= T_SWAP) {
            c.visible = false;
            ixKT[idx].forEach((ix) => { arr[ix].visible = false; });
            return;
          }
          const pt = kpath(k, idx, T);
          put(c, pt.x, pt.y);
          c.scale = { x: k.scale.x * pt.f, y: k.scale.y * pt.f };
          ixKT[idx].forEach((ix, j) => {
            const lag = 0.06 * (j + 1);
            const tt = arr[ix];
            if (T < lag) { tt.visible = false; return; }
            tt.visible = true;
            const q2 = kpath(k, idx, T - lag);
            put(tt, q2.x, q2.y);
            sz(tt, size * 0.3 * (1 - j / N_KT));
          });
        });

        // troca subindo: espirais de luz, faixa brilhante e faíscas
        ixTw.forEach((ix, i) => {
          const tw = arr[ix];
          if (!wiping) { tw.visible = false; return; }
          tw.visible = true;
          put(tw, cx, bandY);
          tw.rotation = (i ? -T * 300 : T * 220) % 360;
          sz(tw, H.w * (i ? 0.95 : 1.15) * Math.min(1, q * 8, (1 - q) * 8));
        });
        const bar = arr[ixBar];
        if (wiping) {
          bar.visible = true;
          put(bar, cx, bandY);
          const pulse = 1 + 0.15 * Math.sin(T * 25);
          sz(bar, H.w * 1.7 * pulse * Math.min(1, q * 8, (1 - q) * 8), H.h * 0.16 * pulse);
        } else bar.visible = false;
        ixTr.forEach((ix, k) => {
          const t = arr[ix];
          if (!wiping) { t.visible = false; return; }
          t.visible = true;
          const u = k / N_TR;
          put(t, cx + (rnd(k + 1) - 0.5) * H.w * 0.85, bandY + (0.04 + u * 0.24) * H.h);
          t.rotation = (T * 120 + k * 30) % 360;
          sz(t, size * 0.28 * (1 - u * 0.6) * (0.6 + 0.4 * Math.sin(T * 22 + k * 2)));
        });

        // clarão que esconde a hora exata da troca
        const f = clamp(1 - Math.abs(T - T_SWAP - 0.05) / 0.35, 0, 1);
        const fg = arr[ixFlashG], fs = arr[ixFlashS];
        fg.visible = fs.visible = f > 0.02;
        if (f > 0.02) { sz(fg, size * 4.5 * f); sz(fs, size * 5.5 * f); fs.rotation = (T * 60) % 360; }

        // roupa antiga some de baixo para cima, revelando a nova por baixo
        strips.forEach((s, i) => {
          const sy = H.tly + s.centerFrac * H.h;
          arr[ixStrips[i]].visible = !(T >= T_SWAP && sy >= bandY);
        });
      });
    } catch (e) {
      console.error(e);
    } finally {
      animating = false;
    }
  }, 33);
}

// ---------- "o mapa vira espaço" (Gimmi): nebulosas, brilhos rosas e o grande símbolo ----------
const SPACE = { running: false, stopping: false, busy: false, ids: [], timer: null, hero: null, t0: 0, t1: 0 };
const PALETTE = ["#ff4fa8", "#b24dff", "#4d7bff", "#ff7ad9", "#7a3cff", "#3ad0ff", "#ff8fd0"];
const SYM_PX = 800; // largura/altura do assets/simbolo.png

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function syncSpaceFromScene() {
  const items = await OBR.scene.items.getItems((i) => !!i.metadata?.[HERO_KEY]?.gimmiActive);
  await syncSpace(items);
}

async function syncSpace(items) {
  const hero = items.find((i) => i.metadata?.[HERO_KEY]?.gimmiActive);
  if (hero) {
    if (!SPACE.running) await startSpace(hero);
    else { SPACE.hero = hero; SPACE.stopping = false; }
  } else if (SPACE.running && !SPACE.stopping) {
    SPACE.stopping = true;
    SPACE.t1 = performance.now();
  }
}

async function startSpace(hero) {
  if (!(await OBR.scene.isReady())) return;
  SPACE.running = true; SPACE.stopping = false; SPACE.hero = hero; SPACE.t0 = performance.now();
  const dpi = await OBR.scene.grid.getDpi();
  const size = tokenSize(hero, dpi);
  const R = dpi * 30;
  const cx0 = hero.position.x, cy0 = hero.position.y;
  const rnd = mulberry32(2026);
  const N_NEB = 10, N_STARS = 70, N_SPK = 24;
  const NEB_H = [315, 270, 225, 315, 270];

  const all = [];
  const add = (it) => { all.push(it); return all.length - 1; };
  const veil = buildShape().shapeType("CIRCLE").width(R * 2).height(R * 2).position({ x: cx0, y: cy0 })
    .fillColor("#070316").fillOpacity(0).strokeOpacity(0).strokeWidth(0)
    .layer("DRAWING").disableHit(true).locked(true).build();
  add(veil);
  const sp = (name, bucket, px, w, x, y, layer) => spriteItem(name, bucket, px, dpi, w, x, y, layer);

  // nebulosas (fumaça de verdade, tingida de rosa, roxo e azul)
  SPACE.neb = [];
  const ixNeb = [];
  for (let n = 0; n < N_NEB; n++) {
    const ang = rnd() * Math.PI * 2, dist = R * 0.6 * Math.sqrt(rnd());
    const bx = cx0 + Math.cos(ang) * dist, by = cy0 + Math.sin(ang) * dist;
    const base = dpi * (11 + rnd() * 10);
    SPACE.neb.push({ bx, by, base, rot: rnd() * 360 });
    ixNeb.push(add(sp(`neb${(n % 4) + 1}`, String(NEB_H[n % NEB_H.length]), NEB_PX, base, bx, by, "DRAWING")));
  }
  // estrelas
  SPACE.stars = [];
  const ixStar = [];
  for (let i = 0; i < N_STARS; i++) {
    const a = rnd() * Math.PI * 2, d = R * 0.95 * Math.sqrt(rnd());
    const base = dpi * (0.25 + rnd() * 0.55);
    SPACE.stars.push({ base, ph: rnd() * 10 });
    ixStar.push(add(sp("star1", rnd() > 0.35 ? "w" : "315", FX_PX, base, cx0 + Math.cos(a) * d, cy0 + Math.sin(a) * d, "DRAWING")));
  }
  const ixGlow = add(sp("glow", "315", FX_PX, size * 4.2, cx0, cy0, "DRAWING"));
  const ixMagic = add(sp("magic3", "315", FX_PX, size * 5.6, cx0, cy0, "DRAWING"));
  const ixRing = add(sp("ring", "315", FX_PX, size * 5.2, cx0, cy0, "DRAWING"));
  const symW = size * 5;
  const symbol = buildImage(
    { url: new URL("assets/simbolo.png", location.href).href, mime: "image/png", width: SYM_PX, height: SYM_PX },
    { dpi: (SYM_PX * dpi) / symW, offset: { x: SYM_PX / 2, y: SYM_PX / 2 } },
  ).position({ x: cx0, y: cy0 }).scale({ x: 0.01, y: 0.01 }).layer("DRAWING").disableHit(true).locked(true).build();
  const ixSym = add(symbol);
  const ixSpk = Array.from({ length: N_SPK }, (_, i) => add(sp(i % 2 ? "star6" : "star1", i % 3 ? "315" : "w", FX_PX, size * 0.3, cx0, cy0, "ATTACHMENT")));

  SPACE.ids = all.map((i) => i.id);
  await OBR.scene.local.addItems(all);

  const tick = async () => {
    if (SPACE.busy || !SPACE.running) return;
    SPACE.busy = true;
    try {
      const now = performance.now();
      const T = (now - SPACE.t0) / 1000;
      let k = clamp(T / 3.5, 0, 1);
      if (SPACE.stopping) {
        const s = clamp((now - SPACE.t1) / 1500, 0, 1);
        k *= 1 - s;
        if (s >= 1) { await stopSpace(true); return; }
      }
      const h = SPACE.hero, hx = h.position.x, hy = h.position.y;
      const sc = ease(clamp(T / 2.5, 0, 1)) * (SPACE.stopping ? k : 1);
      await OBR.scene.local.updateItems(SPACE.ids, (arr) => {
        const sz = (it, w) => { const s = Math.max(w, 0.01) / dpi; it.scale = { x: s, y: s }; };
        arr[0].style.fillOpacity = 0.8 * k;
        const g = arr[ixGlow];
        g.position = { x: hx, y: hy };
        sz(g, size * (4 + 0.4 * Math.sin(T * 2)) * k);
        const m = arr[ixMagic];
        m.position = { x: hx, y: hy }; m.rotation = (-T * 8) % 360;
        sz(m, size * 5.6 * sc);
        const rg = arr[ixRing];
        rg.position = { x: hx, y: hy };
        sz(rg, size * (5 + 0.3 * Math.sin(T * 1.5)) * sc);
        const sy = arr[ixSym];
        sy.position = { x: hx, y: hy }; sy.rotation = (T * 6) % 360;
        sy.scale = { x: Math.max(sc, 0.01), y: Math.max(sc, 0.01) };
        ixNeb.forEach((ix, n) => {
          const nb = SPACE.neb[n], it = arr[ix];
          it.position = { x: nb.bx + Math.cos(T * 0.15 + n) * dpi * 1.2, y: nb.by + Math.sin(T * 0.12 + n * 2) * dpi * 1.2 };
          it.rotation = (nb.rot + T * (n % 2 ? 2 : -2.5)) % 360;
          sz(it, nb.base * k * (0.95 + 0.05 * Math.sin(T * 0.6 + n)));
        });
        ixStar.forEach((ix, i) => {
          const st = SPACE.stars[i];
          arr[ix].rotation = (T * 15 + i * 20) % 360;
          sz(arr[ix], st.base * k * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(T * (1 + (i % 7) * 0.4) + st.ph))));
        });
        ixSpk.forEach((ix, i) => {
          const life = (T * 0.3 + i * 0.137) % 1;
          const a = T * (0.5 + (i % 5) * 0.12) + i * 2.4;
          const r = size * (0.9 + 0.9 * life);
          const s = arr[ix];
          s.position = { x: hx + Math.cos(a) * r, y: hy + Math.sin(a) * r * 0.6 - life * size * 1.2 };
          s.rotation = (T * 80 + i * 30) % 360;
          sz(s, size * 0.3 * k * (1 - life) * (0.7 + 0.3 * Math.sin(T * 5 + i)));
        });
      });
    } catch (e) {
      console.error(e);
    } finally {
      SPACE.busy = false;
    }
  };
  SPACE.timer = setInterval(tick, 120);
}

async function stopSpace(now) {
  if (!SPACE.running) return;
  if (!now) { SPACE.stopping = true; SPACE.t1 = performance.now(); return; }
  clearInterval(SPACE.timer);
  SPACE.running = false; SPACE.stopping = false;
  const ids = SPACE.ids; SPACE.ids = [];
  try { await OBR.scene.local.deleteItems(ids); } catch (e) { /* cena já fechou */ }
}

// Escolha de imagem feita aqui (o painel fecha quando a biblioteca abre)
async function onPick(ev) {
  const { kind, heroId, miraculousId } = ev.data;
  const r = await pickImage();
  if (!r) { OBR.action.open(); return; }
  if (kind === "icon") {
    const md = await OBR.player.getMetadata();
    const d = md[DRAFT_KEY] ?? { name: "", color: "#e23b3b" };
    await OBR.player.setMetadata({ [DRAFT_KEY]: { ...d, icon: r } });
  } else if (kind === "mreveal") {
    const cat = await getCatalog();
    const i = cat.findIndex((c) => c.id === miraculousId);
    if (i >= 0) { cat[i] = { ...cat[i], revealImage: r }; await saveCatalog(cat); }
  } else if (kind === "gimmi") {
    const g = await getGimmi();
    await saveGimmi({ ...g, image: r });
  } else {
    await OBR.scene.items.updateItems([heroId], (items) => {
      const h = items[0];
      const cfg = clone(h.metadata[HERO_KEY] ?? newCfg());
      cfg.miraculous = cfg.miraculous ?? {};
      if (kind === "mir") {
        cfg.miraculous[miraculousId] = { active: true, ...cfg.miraculous[miraculousId], ...r };
        cfg.iconId = firstActiveId(cfg);
      } else cfg.fusion = { ...cfg.fusion, ...r };
      h.metadata[HERO_KEY] = cfg;
    });
  }
  OBR.action.open(); // reabre o painel já com a imagem salva
}

// ---------- menu de clique direito (ícone e frase de cada Miraculous) ----------
const MENU_ID = `${NS}/menu`;
let menuChain = Promise.resolve();
function buildMenu() {
  // uma reconstrução por vez, senão duas rodando juntas podem apagar o menu
  menuChain = menuChain.then(doBuildMenu).catch((e) => console.error(e));
  return menuChain;
}

async function doBuildMenu() {
  const catalog = await getCatalog();
  const mk = (icon, label, filter) => ({ icon, label, filter });
  const heroF = (extra) => ({ every: [{ key: "layer", value: "CHARACTER" }, ...extra], max: 1, permissions: ["UPDATE"] });
  const transformed = { key: ["metadata", HERO_KEY, "state"], value: "transformed" };
  const icons = [];

  // clicando no Kwami: "Tikki, revele-se"
  for (const m of catalog) {
    if (m.noKwami) continue;
    const url = m.icon?.image?.url || "/icon.svg";
    const tag = { key: ["metadata", KWAMI_TAG], value: m.id };
    if (m.revealImage) icons.push(mk(url, "Recolher", { every: [tag, { key: ["metadata", KWAMI_ST, "revealed"], value: true }], max: 1 }));
    icons.push(mk(url, m.revealPhrase || `${m.kwamiName || "Kwami"}, revele-se`, { every: [tag], max: 1 }));
  }
  // fusão dos Kwamis ativa: o herói ganha o botão de encerrar
  icons.push(mk("/icon.svg", "Encerrar a Gimmi", heroF([{ key: ["metadata", HERO_KEY, "gimmiActive"], value: true }])));
  // clicando no herói: a frase do Miraculous dele
  for (const m of catalog) {
    const url = m.icon?.image?.url || "/icon.svg";
    const cond = [{ key: ["metadata", HERO_KEY, "iconId"], value: m.id }];
    icons.push(mk(url, "Destransformar", heroF([...cond, transformed])));
    icons.push(mk(url, m.phrase || `Transformar: ${m.name}`, heroF(cond)));
  }
  icons.push(mk("/icon.svg", "Destransformar", heroF([transformed])));
  icons.push(mk("/icon.svg", "Miraculous: transformar", heroF([])));

  try { await OBR.contextMenu.remove(MENU_ID); } catch (e) { /* ainda não existia */ }
  OBR.contextMenu.create({ id: MENU_ID, icons, onClick: onMenuClick });
}

async function onMenuClick(ctx, elementId) {
  const item = ctx.items[0];
  if (!item) return;
  if (item.metadata?.[KWAMI_TAG]) return requestTransform(item.id, "reveal");
  const cfg = item.metadata?.[HERO_KEY];
  if (!cfg) {
    OBR.notification.show("Esse token ainda não foi configurado como herói. O mestre faz isso no painel Miraculous.", "WARNING");
    return;
  }
  if (cfg.gimmiActive) return requestTransform(item.id, "gimmi-end");
  if (cfg.state === "transformed") return requestTransform(item.id, "revert");
  const opts = availableOptions(cfg, await getCatalog(), await getGimmi());
  if (!opts.length) {
    OBR.notification.show("Esse herói não tem nenhuma transformação completa (Miraculous, imagem e Kwami).", "WARNING");
    return;
  }
  if (opts.length === 1) return requestTransform(item.id, opts[0]);
  OBR.popover.open({
    id: `${NS}/chooser`,
    url: `/chooser.html?hero=${item.id}`,
    width: 320,
    height: 70 + opts.length * 62,
    anchorElementId: elementId,
  });
}

// heróis configurados antes desta versão: converte para o formato novo
async function migrate() {
  if ((await OBR.player.getRole()) !== "GM") return;
  if (!(await OBR.scene.isReady())) return;
  const hs = await OBR.scene.items.getItems((i) => {
    const c = i.metadata?.[HERO_KEY];
    return !!c && (c.slots || c.iconId === undefined);
  });
  if (!hs.length) return;
  const catalog = await getCatalog();
  let catChanged = false;
  const conv = new Map();
  for (const h of hs) {
    const c = JSON.parse(JSON.stringify(h.metadata[HERO_KEY]));
    c.miraculous = c.miraculous ?? {};
    c.fusion = c.fusion ?? {};
    if (c.slots) {
      c.slots.forEach((s) => {
        if (!s?.miraculousId) return;
        c.miraculous[s.miraculousId] = { active: true, image: s.image, grid: s.grid };
        const cat = catalog.find((x) => x.id === s.miraculousId);
        if (cat && !cat.kwamiId && s.kwamiId) { cat.kwamiId = s.kwamiId; catChanged = true; }
      });
      if (c.slots[0]?.miraculousId && c.slots[1]?.miraculousId) { c.fusion.a = c.slots[0].miraculousId; c.fusion.b = c.slots[1].miraculousId; }
      delete c.slots;
    }
    c.iconId = firstActiveId(c);
    conv.set(h.id, c);
  }
  if (catChanged) await saveCatalog(catalog);
  await OBR.scene.items.updateItems([...conv.keys()], (items) => items.forEach((h) => { h.metadata[HERO_KEY] = conv.get(h.id); }));
}
