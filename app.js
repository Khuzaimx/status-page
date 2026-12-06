const SEVERITY = { up: 0, degraded: 1, down: 2 };
const WORD = { up: "operational", degraded: "degraded", down: "down" };

const el = (id) => document.getElementById(id);

async function loadConfig() {
  const response = await fetch("services.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("services.json could not be read");
  return response.json();
}

async function loadSource(source) {
  // A source that is down is the normal case for a status page, so a failed
  // fetch is rendered, never thrown -- one unreachable backend must not blank
  // the whole page.
  try {
    const response = await fetch(source.url, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { source, payload: await response.json() };
  } catch (error) {
    return { source, error: String(error.message || error) };
  }
}

function worstOf(items) {
  return items.reduce((worst, i) => (SEVERITY[i.status] > SEVERITY[worst] ? i.status : worst), "up");
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function slotTitle(slot, periodMinutes) {
  const when = new Date(slot.at).toLocaleString();
  const window = periodMinutes ? `${periodMinutes}m window` : "window";
  if (slot.status === null) {
    return `${when} — no data (${window})`;
  }
  if (slot.checks === 0) {
    return `${when} — no run in this ${window}`;
  }
  return `${when} — ${WORD[slot.status]} · ${slot.checks} check${slot.checks === 1 ? "" : "s"}`;
}

function renderService(service) {
  // Any host can feed this page, so a feed missing the fields this version
  // draws renders as "no history" rather than throwing and blanking the lot.
  const slots = Array.isArray(service.slots) ? service.slots : [];
  const period = Number(service.period_minutes) || null;
  const uptime = slots.length ? service.uptime : null;

  const row = node("section", "service");

  const head = node("div", "service-head");
  const pill = node("span", "pill", uptime === null || uptime === undefined ? "—" : `${uptime}%`);
  pill.dataset.status = service.status;
  head.append(pill, node("span", "name", service.name));
  // Every bar is sliced at its own check's period, so each one has to say what
  // a single mark means; without it a wide bar and a narrow one look alike.
  if (period) head.append(node("span", "every", `every ${period}m`));
  row.append(head);

  const bar = node("div", "bar");
  bar.setAttribute("role", "img");
  bar.setAttribute(
    "aria-label",
    `${service.name}: ${WORD[service.status]}, ${uptime == null ? "no history" : uptime + "% of runs healthy"}`,
  );
  // Reversed so the row-reverse flex keeps the newest run on the right and
  // clips the oldest, not the newest, when there is no room for all of them.
  for (const slot of [...slots].reverse()) {
    const cell = node("div", "slot");
    if (slot.status) cell.dataset.status = slot.status;
    cell.title = slotTitle(slot, period);
    bar.append(cell);
  }
  row.append(bar);

  const scale = node("div", "scale");
  scale.append(node("span", null, service.window || ""));
  scale.append(node("span", null, slots.length ? "now" : "awaiting data"));
  row.append(scale);
  return row;
}

// <details> rather than a click handler: it opens, closes, takes keyboard
// focus and is found by in-page search without any script.
function disclosure(label, status, note, level) {
  const box = node("details", `box ${level}`);
  box.open = true;
  const summary = node("summary", "box-head");
  const dot = node("span", "dot");
  dot.dataset.status = status;
  summary.append(dot, node("span", "box-name", label), node("span", "box-note", note));
  box.append(summary);
  return box;
}

function groupBy(services) {
  // A Map keeps the order the feed sent, which is the order an admin chose.
  const groups = new Map();
  for (const service of services) {
    const key = service.group || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(service);
  }
  return groups;
}

function summarise(services) {
  const bad = services.filter((s) => s.status !== "up").length;
  return bad ? `${bad} of ${services.length} affected` : `${services.length} operational`;
}

function renderSource(source, payload) {
  const groups = groupBy(payload.services);
  const outer = disclosure(source.label, worstOf(payload.services), summarise(payload.services), "outer");
  for (const [name, services] of groups) {
    if (!name) {
      for (const service of services) outer.append(renderService(service));
      continue;
    }
    const inner = disclosure(name, worstOf(services), summarise(services), "inner");
    for (const service of services) inner.append(renderService(service));
    outer.append(inner);
  }
  return outer;
}

function render(config, results) {
  el("title").textContent = config.title || "Status";
  document.title = config.title || "Status";
  el("tagline").textContent = config.tagline || "";

  const container = el("groups");
  container.replaceChildren();

  let overall = "up";
  let anything = false;

  for (const { source, payload, error } of results) {
    if (error) {
      container.append(node("p", "source-error", `${source.label}: status could not be read (${error}).`));
      overall = "down";
      anything = true;
      continue;
    }
    if (!payload.services.length) continue;
    anything = true;
    const worst = worstOf(payload.services);
    if (SEVERITY[worst] > SEVERITY[overall]) overall = worst;
    container.append(renderSource(source, payload));
  }

  const banner = el("banner");
  banner.dataset.status = overall;
  el("banner-text").textContent = anything
    ? overall === "up"
      ? "All systems operational"
      : `Some services are ${WORD[overall]}`
    : "Nothing is being watched yet";

  el("updated").textContent = `Checked ${new Date().toLocaleTimeString()}`;
}

async function refresh(config) {
  render(config, await Promise.all(config.sources.map(loadSource)));
}

async function start() {
  let config;
  try {
    config = await loadConfig();
  } catch (error) {
    el("banner").dataset.status = "down";
    el("banner-text").textContent = String(error.message || error);
    return;
  }

  await refresh(config);
  const seconds = Number(config.refreshSeconds) || 60;
  setInterval(() => refresh(config), Math.max(15, seconds) * 1000);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

start();
