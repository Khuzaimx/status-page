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

const STATUS_WORD = { up: "Operational", degraded: "Degraded", down: "Down" };

// Which capsule is open, as service name + slot start. The bar re-renders on
// every refresh, so a DOM reference would not survive one.
let openKey = null;

const fmtTime = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtDay = (iso) =>
  new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });

function ago(iso) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

// `until` arrived with the detail fields; older feeds only have the start, so
// fall back to the period rather than drawing a panel with a blank range.
function slotEnd(slot, periodMinutes) {
  if (slot.until) return new Date(slot.until);
  if (slot.at && periodMinutes) {
    return new Date(new Date(slot.at).getTime() + periodMinutes * 60000);
  }
  return null;
}

function slotRange(slot, periodMinutes) {
  const end = slotEnd(slot, periodMinutes);
  if (!end) return fmtDay(slot.at) + " " + fmtTime(slot.at);
  const sameDay = new Date(slot.at).toDateString() === end.toDateString();
  const tail = sameDay
    ? fmtTime(end.toISOString())
    : `${fmtDay(end.toISOString())} ${fmtTime(end.toISOString())}`;
  return `${fmtDay(slot.at)} ${fmtTime(slot.at)} – ${tail}`;
}

function slotHeadline(slot, periodMinutes) {
  const end = slotEnd(slot, periodMinutes);
  if (end && end > new Date()) return "In progress";
  if (slot.status === null) return "No data";
  return STATUS_WORD[slot.status];
}

function slotLines(slot, periodMinutes) {
  const lines = [slotRange(slot, periodMinutes)];
  const end = slotEnd(slot, periodMinutes);
  const running = end && end > new Date();

  if (slot.last_at) {
    lines.push(`Last run ${fmtTime(slot.last_at)} · ${ago(slot.last_at)}`);
  }

  const counts = slot.counts;
  if (slot.checks) {
    const runs = `${slot.checks} run${slot.checks === 1 ? "" : "s"}`;
    // Only worth spelling out when the runs disagreed -- "1 run · 1 ok" is noise.
    const parts =
      counts && slot.checks > 1
        ? [
            counts.up ? `${counts.up} ok` : null,
            counts.degraded ? `${counts.degraded} degraded` : null,
            counts.down ? `${counts.down} failed` : null,
          ].filter(Boolean)
        : [];
    lines.push(parts.length > 1 ? `${runs} · ${parts.join(", ")}` : runs);
  } else if (running) {
    lines.push("Nothing reported yet in this window.");
  } else if (slot.status === null) {
    lines.push("Before the first run we have a record of.");
  } else {
    lines.push("No run reported in this window.");
  }
  return lines;
}

function slotTitle(slot, periodMinutes) {
  return `${slotHeadline(slot, periodMinutes)} — ${slotLines(slot, periodMinutes).join(" · ")}`;
}

function renderDetail(slot, periodMinutes) {
  const panel = node("div", "detail");
  const head = node("div", "detail-head");
  const dot = node("span", "dot");
  if (slot.status) dot.dataset.status = slot.status;
  head.append(dot, node("strong", null, slotHeadline(slot, periodMinutes)));
  panel.append(head);
  for (const line of slotLines(slot, periodMinutes)) {
    panel.append(node("div", "detail-line", line));
  }
  return panel;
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
  bar.setAttribute("role", "group");
  bar.setAttribute(
    "aria-label",
    `${service.name}: ${WORD[service.status]}, ${uptime == null ? "no history" : uptime + "% of runs healthy"}`,
  );

  const detailSlot = { value: null };
  // Reversed so the row-reverse flex keeps the newest run on the right and
  // clips the oldest, not the newest, when there is no room for all of them.
  for (const slot of [...slots].reverse()) {
    const key = `${service.name}@${slot.at}`;
    const cell = node("button", "slot");
    cell.type = "button";
    if (slot.status) cell.dataset.status = slot.status;
    cell.title = slotTitle(slot, period);
    cell.setAttribute("aria-label", cell.title);
    cell.setAttribute("aria-expanded", String(openKey === key));
    if (openKey === key) {
      cell.dataset.open = "true";
      detailSlot.value = slot;
    }
    cell.addEventListener("click", () => {
      openKey = openKey === key ? null : key;
      rerender();
    });
    bar.append(cell);
  }
  row.append(bar);

  const scale = node("div", "scale");
  scale.append(node("span", null, service.window || ""));
  scale.append(node("span", null, slots.length ? "now" : "awaiting data"));
  row.append(scale);

  if (detailSlot.value) row.append(renderDetail(detailSlot.value, period));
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

let lastRender = null;

// A click redraws from the data already in hand; refetching would make the
// panel wait on the network and could swap the slot out from under it.
function rerender() {
  if (lastRender) render(lastRender.config, lastRender.results);
}

async function refresh(config) {
  const results = await Promise.all(config.sources.map(loadSource));
  lastRender = { config, results };
  render(config, results);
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

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && openKey) {
      openKey = null;
      rerender();
    }
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

start();
