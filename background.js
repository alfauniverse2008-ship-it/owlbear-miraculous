import {
  OBR, buildShape, buildImage, NS, HERO_KEY, KWAMI_KEY, CH_REQ, CH_ANIM, CH_MSG,
  getCatalog, availableOptions, kwamiIsOnMap, requestTransform, tokenSize,
  CH_PICK, DRAFT_KEY, pickImage, newCfg,
} from "./shared.js";
import { playSound } from "./sound.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);
const busy = new Set();

OBR.onReady(() => {
  buildMenu();
  OBR.room.onMetadataChange(() => buildMenu());
  migrate();
  OBR.scene.onReadyChange((r) => { if (r) migrate(); });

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

async function transform(heroId, option) {
  const [hero] = await OBR.scene.items.getItems([heroId]);
  const cfg = hero?.metadata?.[HERO_KEY];
  if (!cfg || cfg.state === "transformed") return;

  const idxs = option === "fusion" ? [0, 1] : [option];
  const slots = idxs.map((i) => cfg.slots?.[i]);
  const form = option === "fusion" ? cfg.fusion : slots[0];
  if (!form?.image || slots.some((s) => !s?.kwamiId)) return warn(hero, "Essa transformação não está completa.");

  const catalog = await getCatalog();
  const kwamis = await OBR.scene.items.getItems(slots.map((s) => s.kwamiId));
  for (const s of slots) {
    const k = kwamis.find((x) => x.id === s.kwamiId);
    if (!kwamiIsOnMap(k)) {
      const nome = k?.name ? ` (${k.name})` : "";
      return warn(hero, `O Kwami${nome} não está no mapa, então ${hero.name || "o herói"} não pode se transformar.`);
    }
  }

  const dpi = await OBR.scene.grid.getDpi();
  const color = option === "fusion"
    ? cfg.fusion.color || "#ffffff"
    : catalog.find((m) => m.id === slots[0].miraculousId)?.color || "#ff3b30";

  const phrase = option === "fusion"
    ? cfg.fusion.phrase
    : catalog.find((m) => m.id === slots[0].miraculousId)?.phrase;
  const payload = {
    color,
    phrase,
    hero: { x: hero.position.x, y: hero.position.y, size: tokenSize(hero, dpi) },
    kwamis: kwamis.map((k) => ({
      x: k.position.x, y: k.position.y, image: k.image, grid: k.grid, scale: k.scale, size: tokenSize(k, dpi),
    })),
    dur: 3200,
    swapAt: 2300,
  };
  await OBR.broadcast.sendMessage(CH_ANIM, payload, { destination: "ALL" });

  // o Kwami "some" do mapa (fica escondido até destransformar)
  const kwamiIds = kwamis.map((k) => k.id);
  await OBR.scene.items.updateItems(kwamiIds, (items) => {
    items.forEach((k) => { k.visible = false; k.metadata[KWAMI_KEY] = { heroId }; });
  });

  await sleep(payload.swapAt);

  await OBR.scene.items.updateItems([heroId], (items) => {
    const h = items[0];
    const c = JSON.parse(JSON.stringify(h.metadata[HERO_KEY]));
    c.normal = c.normal ?? { image: h.image, grid: h.grid };
    c.state = "transformed";
    c.active = { kwamiIds, color };
    h.image = form.image;
    h.grid = form.grid;
    h.metadata[HERO_KEY] = c;
  });
}

async function revert(heroId) {
  const [hero] = await OBR.scene.items.getItems([heroId]);
  const cfg = hero?.metadata?.[HERO_KEY];
  if (!cfg || cfg.state !== "transformed" || !cfg.normal) return;
  const dpi = await OBR.scene.grid.getDpi();
  await OBR.broadcast.sendMessage(CH_ANIM, {
    color: cfg.active?.color || "#ffffff",
    hero: { x: hero.position.x, y: hero.position.y, size: tokenSize(hero, dpi) },
    kwamis: [], dur: 1500, swapAt: 600,
  }, { destination: "ALL" });
  await sleep(600);

  const kwamiIds = cfg.active?.kwamiIds ?? [];
  const size = tokenSize(hero, dpi);
  await OBR.scene.items.updateItems([heroId], (items) => {
    const h = items[0];
    const c = JSON.parse(JSON.stringify(h.metadata[HERO_KEY]));
    h.image = c.normal.image;
    h.grid = c.normal.grid;
    c.state = "normal";
    delete c.active;
    h.metadata[HERO_KEY] = c;
  });
  if (kwamiIds.length) {
    const found = await OBR.scene.items.getItems(kwamiIds);
    await OBR.scene.items.updateItems(found.map((k) => k.id), (items) => {
      items.forEach((k, i) => {
        const a = (Math.PI * 2 * i) / items.length + Math.PI / 4;
        k.position = { x: hero.position.x + Math.cos(a) * size * 0.9, y: hero.position.y + Math.sin(a) * size * 0.9 };
        k.visible = true;
        delete k.metadata[KWAMI_KEY];
      });
    });
  }
}

// ---------- animação (todos os jogadores veem, só localmente) ----------
let animating = false;
async function playAnim(p) {
  if (!(await OBR.scene.isReady())) return;
  const { x: cx, y: cy, size } = p.hero;
  const color = p.color;
  const T_SWAP = p.swapAt / 1000, T_END = p.dur / 1000;
  playSound(p.kwamis.length ? "transform" : "revert", T_SWAP);

  const circle = (fill, stroke) => buildShape().shapeType("CIRCLE").width(10).height(10)
    .position({ x: cx, y: cy }).fillColor(color).fillOpacity(fill ? 0 : 0)
    .strokeColor(color).strokeOpacity(0).strokeWidth(stroke ? 6 : 0)
    .layer("ATTACHMENT").disableHit(true).locked(true).build();

  const glow = circle(true, false);
  const rings = [circle(false, true), circle(false, true)];
  const sparks = Array.from({ length: 8 }, () => circle(true, false));
  const clones = p.kwamis.map((k) =>
    buildImage(k.image, k.grid).position({ x: k.x, y: k.y }).scale(k.scale)
      .layer("ATTACHMENT").disableHit(true).locked(true).build());

  const all = [glow, ...rings, ...sparks, ...clones];
  const ids = all.map((i) => i.id);
  await OBR.scene.local.addItems(all);

  const t0 = performance.now();
  const A = T_SWAP * 0.55; // fase em que o Kwami é puxado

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
      const fade = T < T_SWAP ? 0 : clamp((T - T_SWAP) / (T_END - T_SWAP), 0, 1);
      await OBR.scene.local.updateItems(ids, (items) => {
        // brilho principal
        const g = items[0];
        const gd = size * (0.9 + 0.8 * build) * (1 + fade * 0.7);
        g.width = gd; g.height = gd;
        g.style.fillOpacity = T < T_SWAP ? 0.12 + 0.55 * build * build : 0.9 * Math.pow(1 - fade, 1.5);
        // ondas
        for (let i = 0; i < 2; i++) {
          const r = items[1 + i];
          const ph = (T * 0.9 + i / 2) % 1;
          const d = size * (0.8 + 1.7 * ph);
          r.width = d; r.height = d;
          r.style.strokeOpacity = 0.85 * (1 - ph) * (1 - fade);
        }
        // faíscas
        for (let i = 0; i < 8; i++) {
          const s = items[3 + i];
          const a = T * 3 + (i * Math.PI * 2) / 8;
          const r = size * (0.65 + 0.35 * Math.sin(T * 4 + i));
          const d = size * 0.11;
          s.width = d; s.height = d;
          s.position = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
          s.style.fillOpacity = 0.95 * (1 - fade) * (T > 0.15 ? 1 : T / 0.15);
        }
        // Kwamis sendo puxados em espiral
        p.kwamis.forEach((k, idx) => {
          const c = items[11 + idx];
          if (T >= T_SWAP) { c.visible = false; return; }
          const dx = k.x - cx, dy = k.y - cy;
          const r0 = Math.hypot(dx, dy), th0 = Math.atan2(dy, dx);
          const orbitR = size * 0.95;
          let r, th, f = 1;
          if (T < A) {
            const a = ease(T / A);
            r = r0 * (1 - a) + orbitR * a;
            th = th0 + a * Math.PI * 2.5;
          } else {
            const b = clamp((T - A) / (T_SWAP - A), 0, 1);
            r = orbitR * (1 - 0.85 * b);
            th = th0 + Math.PI * 2.5 + b * b * Math.PI * 5 + idx * Math.PI;
            f = 1 - 0.6 * b;
          }
          c.position = { x: cx + Math.cos(th) * r, y: cy + Math.sin(th) * r };
          c.scale = { x: k.scale.x * f, y: k.scale.y * f };
        });
      });
    } catch (e) {
      console.error(e);
    } finally {
      animating = false;
    }
  }, 33);
}

// Escolha de imagem feita aqui (o painel fecha quando a biblioteca abre)
async function onPick(ev) {
  const { kind, heroId, slot } = ev.data;
  const r = await pickImage();
  if (!r) { OBR.action.open(); return; }
  if (kind === "icon") {
    const md = await OBR.player.getMetadata();
    const d = md[DRAFT_KEY] ?? { name: "", color: "#e23b3b" };
    await OBR.player.setMetadata({ [DRAFT_KEY]: { ...d, icon: r } });
  } else {
    await OBR.scene.items.updateItems([heroId], (items) => {
      const h = items[0];
      const cfg = JSON.parse(JSON.stringify(h.metadata[HERO_KEY] ?? newCfg()));
      if (kind === "slot") cfg.slots[slot] = { ...cfg.slots[slot], ...r };
      else cfg.fusion = { ...cfg.fusion, ...r };
      h.metadata[HERO_KEY] = cfg;
    });
  }
  OBR.action.open(); // reabre o painel já com a imagem salva
}

// ---------- menu de clique direito (ícone e frase de cada Miraculous) ----------
const MENU_ID = `${NS}/menu`;
async function buildMenu() {
  const catalog = await getCatalog();
  const mk = (icon, label, extra) => ({
    icon, label,
    filter: { every: [{ key: "layer", value: "CHARACTER" }, ...extra], max: 1, permissions: ["UPDATE"] },
  });
  const transformed = { key: ["metadata", HERO_KEY, "state"], value: "transformed" };
  const icons = [];
  for (const m of catalog) {
    const url = m.icon?.image?.url || "/icon.svg";
    const cond = [{ key: ["metadata", HERO_KEY, "iconId"], value: m.id }];
    icons.push(mk(url, "Destransformar", [...cond, transformed]));
    icons.push(mk(url, m.phrase || `Transformar: ${m.name}`, cond));
  }
  icons.push(mk("/icon.svg", "Destransformar", [transformed]));
  icons.push(mk("/icon.svg", "Miraculous: transformar", []));
  try { await OBR.contextMenu.remove(MENU_ID); } catch (e) { /* ainda não existia */ }
  OBR.contextMenu.create({ id: MENU_ID, icons, onClick: onMenuClick });
}

async function onMenuClick(ctx, elementId) {
  const item = ctx.items[0];
  const cfg = item?.metadata?.[HERO_KEY];
  if (!cfg) {
    OBR.notification.show("Esse token ainda não foi configurado como herói. O mestre faz isso no painel Miraculous.", "WARNING");
    return;
  }
  if (cfg.state === "transformed") return requestTransform(item.id, "revert");
  const opts = availableOptions(cfg);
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

// heróis configurados antes desta versão ganham o campo do ícone
async function migrate() {
  if ((await OBR.player.getRole()) !== "GM") return;
  if (!(await OBR.scene.isReady())) return;
  const hs = await OBR.scene.items.getItems((i) => i.metadata?.[HERO_KEY] && i.metadata[HERO_KEY].iconId === undefined);
  if (!hs.length) return;
  await OBR.scene.items.updateItems(hs.map((h) => h.id), (items) => items.forEach((h) => {
    const c = JSON.parse(JSON.stringify(h.metadata[HERO_KEY]));
    c.iconId = c.slots?.[0]?.miraculousId ?? c.slots?.[1]?.miraculousId ?? null;
    h.metadata[HERO_KEY] = c;
  }));
}
