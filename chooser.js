import { OBR, NS, HERO_KEY, getCatalog, availableOptions, kwamiIsOnMap, requestTransform } from "./shared.js";

OBR.onReady(async () => {
  const app = document.getElementById("app");
  const heroId = new URLSearchParams(location.search).get("hero");
  const [hero] = await OBR.scene.items.getItems([heroId]);
  const cfg = hero?.metadata?.[HERO_KEY];
  if (!cfg) { app.textContent = "Herói não encontrado."; return; }

  const catalog = await getCatalog();
  const opts = availableOptions(cfg);
  const kwamis = await OBR.scene.items.getItems(cfg.slots.map((s) => s?.kwamiId).filter(Boolean));
  const mir = (id) => catalog.find((m) => m.id === id);
  const onMap = (slot) => kwamiIsOnMap(kwamis.find((k) => k.id === slot.kwamiId));

  app.innerHTML = "";
  for (const o of opts) {
    const slots = o === "fusion" ? [cfg.slots[0], cfg.slots[1]] : [cfg.slots[o]];
    const ok = slots.every(onMap);
    const ms = slots.map((s) => mir(s.miraculousId));
    const color = o === "fusion" ? cfg.fusion.color || "#fff" : ms[0]?.color || "#ff3b30";
    const title = o === "fusion"
      ? cfg.fusion.phrase || cfg.fusion.name || `Fusão ${ms.map((m) => m?.name).join(" + ")}`
      : ms[0]?.phrase || `Transformar: ${ms[0]?.name ?? "Miraculous"}`;
    const btn = document.createElement("button");
    btn.className = "opt";
    btn.style.setProperty("--c", color);
    btn.disabled = !ok;
    btn.innerHTML = `<span class="ic">${ms.map((m) => (m?.icon ? `<img src="${m.icon.image.url}">` : "")).join("")}</span>
      <span><b>${title}</b>${ok ? "" : `<small>Kwami fora do mapa</small>`}</span>`;
    btn.onclick = async () => {
      await requestTransform(heroId, o);
      OBR.popover.close(`${NS}/chooser`);
    };
    app.appendChild(btn);
  }
});
