const SEVERITY = { up: 0, degraded: 1, down: 2 };
const LABEL = {
  up: "All systems operational",
  degraded: "Some services are degraded",
  down: "Some services are down",
};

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

function dayTitle(day) {
  const status = day.status === null ? "no data" : day.status;
  const checks = day.checks ? ` · ${day.checks} check${day.checks === 1 ? "" : "s"}` : "";
  return `${day.date} — ${status}${checks}`;
}

function renderService(service) {
  const node = el("service-template").content.cloneNode(true);
  node.querySelector(".name").textContent = service.name;
  node.querySelector(".uptime").textContent =
    service.uptime === null ? "no history yet" : `${service.uptime}% uptime`;

  const bar = node.querySelector(".bar");
  bar.setAttribute("aria-label", `${service.name}: daily status history`);
  // Reversed so the row-reverse flex puts today on the right and clips the
  // oldest days, not the newest, when there is no room for all of them.
  for (const day of [...service.days].reverse()) {
    const cell = document.createElement("div");
    cell.className = "day";
    if (day.status) cell.dataset.status = day.status;
    cell.title = dayTitle(day);
    bar.append(cell);
  }

  const first = service.days[0];
  node.querySelector(".from").textContent = first ? `${service.days.length} days ago` : "";
  return node;
}

function renderSourceError(source, message) {
  const div = document.createElement("div");
  div.className = "source-error";
  div.textContent = `${source.label}: status could not be read (${message}).`;
  return div;
}

function groupServices(services) {
  const groups = new Map();
  for (const service of services) {
    const key = service.group || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(service);
  }
  return groups;
}

function render(config, results) {
  el("title").textContent = config.title || "Status";
  document.title = config.title || "Status";
  el("tagline").textContent = config.tagline || "";

  const container = el("groups");
  container.replaceChildren();

  let overall = "up";
  let anyService = false;

  for (const { source, payload, error } of results) {
    if (error) {
      container.append(renderSourceError(source, error));
      overall = "down";
      continue;
    }

    const multi = results.length > 1;
    for (const [group, services] of groupServices(payload.services)) {
      const label = [multi ? source.label : null, group].filter(Boolean).join(" · ");
      if (label) {
        const heading = document.createElement("h2");
        heading.className = "group-label";
        heading.textContent = label;
        container.append(heading);
      }
      for (const service of services) {
        anyService = true;
        if (SEVERITY[service.status] > SEVERITY[overall]) overall = service.status;
        container.append(renderService(service));
      }
    }
  }

  const banner = el("banner");
  banner.dataset.status = anyService || results.some((r) => r.error) ? overall : "up";
  el("banner-text").textContent = anyService
    ? LABEL[overall]
    : results.some((r) => r.error)
      ? "Status could not be read"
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
}

start();
