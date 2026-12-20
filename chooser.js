import {
  OBR, NS, HERO_KEY, getCatalog, getGimmi, getKwamiItems, findKwami, availableOptions, kwamiIsOnMap, requestTransform, fusionPair,
} from "./shared.js";

OBR.onReady(async () => {
  const app = document.getElementById("app");
  const heroId = new URLSearchParams(location.search).get("hero");
  const [hero] = await OBR.scene.items.getItems([heroId]);
  const cfg = hero?.metadata?.[HERO_KEY];
  if (!cfg) { app.textContent = "Herói não encontrado."; return; }

  const catalog = await getCatalog();
  const g = await getGimmi();
  const opts = availableOptions(cfg, catalog, g);
  const items = await getKwamiItems();
  const onMap = (c) => c.noKwami || kwamiIsOnMap(findKwami(c, items));

  app.innerHTML = "";
  for (const o of opts) {
    let ids, color, title;
    if (o === "gimmi") {
      ids = [g.a, g.b]; color = g.color || "#ff7ad9";
      title = g.phrase || `${g.name || "Gimmi"}, revele-se`;
    } else if (o === "fusion") {
      const fp = fusionPair(cfg);
      ids = [fp.a, fp.b]; color = cfg.fusion.color || "#fff";
      title = cfg.fusion.phrase || cfg.fusion.name || "Fusão dos Miraculous";
    } else {
      ids = [o];
    }
    const cats = ids.map((id) => catalog.find((c) => c.id === id));
    if (o !== "gimmi" && o !== "fusion") {
      color = cats[0].color || "#ff3b30";
      title = cats[0].phrase || `Transformar: ${cats[0].name}`;
    }
    const ok = cats.every(onMap);
    const btn = document.createElement("button");
    btn.className = "opt";
    btn.style.setProperty("--c", color);
    btn.disabled = !ok;
    btn.innerHTML = `<span class="ic">${cats.map((c) => (c.icon ? `<img src="${c.icon.image.url}">` : "")).join("")}</span>
      <span><b></b>${ok ? "" : `<small>Kwami fora do mapa</small>`}</span>`;
    btn.querySelector("b").textContent = title;
    btn.onclick = async () => {
      await requestTransform(heroId, o);
      OBR.popover.close(`${NS}/chooser`);
    };
    app.appendChild(btn);
  }
});
