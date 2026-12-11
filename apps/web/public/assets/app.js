// nobodynamed — client-side app.
//
// Key change vs the legacy version: data is fetched from /api/* endpoints
// backed by Cloudflare D1, not from static per-letter JSON shards.
// The per-name vitals view now lives at /name/<Name>/ (SSR) and this script
// only handles the search/autocomplete UX on the home page, plus hydrating
// the share-card buttons on the SSR-rendered name pages.

const fmt = (n) => {
  if (n === null || n === undefined) return "—";
  return Number(n).toLocaleString("en-US");
};

const titleCase = (s) =>
  s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());

function niceTicks(maxValue, count = 5) {
  if (maxValue <= 0) return [0];
  const rough = maxValue / count;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const ticks = [];
  for (let v = 0; v <= maxValue + step * 0.5; v += step) {
    ticks.push(Math.round(v));
  }
  return ticks;
}

function formatCompact(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + "k";
  return String(n);
}

const statusLabel = (status) => ({
  rising: "Rising",
  stable: "Stable",
  declining: "Stable Decline",
  endangered: "Endangered",
  extinct: "Extinct",
})[status] || "Stable";

const statusColor = (status) => ({
  rising: "#22745d",
  stable: "#465d75",
  declining: "#a96720",
  endangered: "#a96720",
  extinct: "#3c3a35",
})[status] || "#465d75";

function generationForYear(year) {
  if (year >= 2013) return "Gen Alpha";
  if (year >= 1997) return "Gen Z";
  if (year >= 1981) return "Millennial";
  if (year >= 1965) return "Gen X";
  if (year >= 1946) return "Boomer";
  if (year >= 1928) return "Silent Generation";
  return "Greatest Generation";
}

function setupSexSegments(group, sexSelect) {
  if (!group || !sexSelect) return;
  const buttons = [...group.querySelectorAll("[data-sex]")];
  const sync = (value) => {
    sexSelect.value = value;
    buttons.forEach((btn) => {
      const active = btn.dataset.sex === value;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  };
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => sync(btn.dataset.sex || ""));
  });
  sync(sexSelect.value || "");
}

function rotatePlaceholder(input, examples, intervalMs = 2200) {
  if (!input || !examples?.length) return;
  let i = 0;
  input.placeholder = examples[i];
  window.setInterval(() => {
    if (document.activeElement === input || input.value) return;
    i = (i + 1) % examples.length;
    input.placeholder = examples[i];
  }, intervalMs);
}

let _metaCache = null;
async function fetchMeta() {
  if (_metaCache) return _metaCache;
  const r = await fetch("/api/meta");
  if (!r.ok) throw new Error("meta fetch failed");
  _metaCache = await r.json();
  return _metaCache;
}

// Autocomplete via /api/search — replaces the legacy letter-shard scan.
async function searchNames(query, limit = 10) {
  const r = await fetch(`/api/search?q=${encodeURIComponent(query)}&limit=${limit}`);
  if (!r.ok) return [];
  const { results } = await r.json();
  return results ?? [];
}

function analyze(record) {
  const { series, ym, yM } = record;
  const years = Object.keys(series).map(Number).sort((a, b) => a - b);
  if (!years.length) return null;
  const firstYear = years[0];
  const lastYear = years[years.length - 1];
  const total = years.reduce((a, y) => a + series[y], 0);
  let peakYear = years[0];
  let peakCount = series[peakYear];
  for (const y of years) {
    if (series[y] > peakCount) { peakCount = series[y]; peakYear = y; }
  }
  const latest = series[yM] || 0;
  const recent = (n) => {
    let s = 0;
    for (let y = yM - n + 1; y <= yM; y++) s += series[y] || 0;
    return s;
  };
  const last5Avg = recent(5) / 5;
  const prev5Avg = (() => {
    let s = 0;
    for (let y = yM - 9; y <= yM - 5; y++) s += series[y] || 0;
    return s / 5;
  })();
  let status;
  if (latest === 0 && lastYear <= yM - 10) status = "extinct";
  else if (peakCount >= 200 && latest > 0 && latest <= peakCount * 0.1) status = "endangered";
  else if (latest > 0 && last5Avg > 0 && prev5Avg > 0 && last5Avg / prev5Avg >= 1.2) status = "rising";
  else if (last5Avg > 0 && prev5Avg > 0 && last5Avg / prev5Avg <= 0.8) status = "declining";
  else if (latest === 0) status = "declining";
  else status = "stable";
  if (typeof record.status === "string" && /^(extinct|endangered|rising|declining|stable)$/.test(record.status)) {
    status = record.status;
  }
  const declineFromPeakPct = peakCount ? Math.round(100 * (1 - latest / peakCount)) : 0;
  return { firstYear, lastYear, peakYear, peakCount, latest, total, status, declineFromPeakPct, last5Avg, prev5Avg };
}

function buildSparkline(record, opts = {}) {
  const { series, ym, yM } = record;
  const width = opts.width || 680;
  const height = opts.height || 170;
  const pad = { top: 14, right: 8, bottom: 22, left: 8 };
  const years = [], vals = [];
  for (let y = ym; y <= yM; y++) { years.push(y); vals.push(series[y] || 0); }
  const maxV = Math.max(1, ...vals);
  const xStep = (width - pad.left - pad.right) / (years.length - 1);
  const yScale = (v) => height - pad.bottom - (v / maxV) * (height - pad.top - pad.bottom);
  let linePath = "";
  for (let i = 0; i < years.length; i++) {
    const x = pad.left + i * xStep;
    const y = yScale(vals[i]);
    linePath += (i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1);
  }
  const fillPath = linePath +
    `L${(pad.left + (years.length - 1) * xStep).toFixed(1)},${(height - pad.bottom).toFixed(1)}` +
    `L${pad.left.toFixed(1)},${(height - pad.bottom).toFixed(1)}Z`;
  let peakIdx = 0;
  for (let i = 0; i < vals.length; i++) if (vals[i] > vals[peakIdx]) peakIdx = i;
  const peakX = pad.left + peakIdx * xStep;
  const peakY = yScale(vals[peakIdx]);
  let ticks = "";
  for (let y = Math.ceil(ym / 20) * 20; y <= yM; y += 20) {
    const x = pad.left + (y - ym) * xStep;
    ticks += `<text x="${x.toFixed(1)}" y="${height - 6}" class="axis-text" text-anchor="middle">${y}</text>`;
  }
  return `<svg class="sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
  <line class="axis" x1="${pad.left}" y1="${height - pad.bottom}" x2="${width - pad.right}" y2="${height - pad.bottom}"/>
  <path class="fill" d="${fillPath}"/>
  <path class="line" d="${linePath}"/>
  <circle class="peak" cx="${peakX.toFixed(1)}" cy="${peakY.toFixed(1)}" r="4"/>
  ${ticks}
</svg>`;
}

function attachSparklineTooltip(container, record) {
  const svg = container && container.querySelector('.chart-panel .sparkline');
  if (!svg) return;
  if (svg.dataset.tooltipAttached === '1') return;
  svg.dataset.tooltipAttached = '1';

  const tooltip = document.createElement('div');
  tooltip.className = 'sparkline-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.setAttribute('aria-label', 'Births in the hovered year');
  document.body.appendChild(tooltip);

  const ns = 'http://www.w3.org/2000/svg';
  const indicator = document.createElementNS(ns, 'line');
  indicator.setAttribute('class', 'sparkline-indicator');
  svg.appendChild(indicator);

  const dot = document.createElementNS(ns, 'circle');
  dot.setAttribute('class', 'sparkline-hover-dot');
  dot.setAttribute('r', '5');
  svg.appendChild(dot);

  const { ym, yM, series, name } = record;
  const viewBox = svg.viewBox.baseVal;
  const pad = { top: 30, right: 46, bottom: 26, left: 10 };
  const years = yM - ym;
  const xStep = years > 0 ? (viewBox.width - pad.left - pad.right) / years : 0;
  const counts = Object.values(series);
  const maxV = Math.max(1, ...counts);
  const yScale = (v) =>
    viewBox.height - pad.bottom - (v / maxV) * (viewBox.height - pad.top - pad.bottom);

  const hide = () => {
    tooltip.style.opacity = '0';
    indicator.style.opacity = '0';
    dot.style.opacity = '0';
  };

  const update = (clientX, clientY) => {
    const rect = svg.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const viewBoxX = (x / rect.width) * viewBox.width;
    let year = Math.round(ym + (viewBoxX - pad.left) / xStep);
    year = Math.max(ym, Math.min(yM, year));
    const count = series[year] || 0;

    tooltip.innerHTML = `
      <div class="sparkline-tooltip-year">${escapeHtml(name)} · ${year}</div>
      <div class="sparkline-tooltip-count">${fmt(count)} births</div>
    `;

    const dotX = pad.left + (year - ym) * xStep;
    const dotY = yScale(count);
    indicator.setAttribute('x1', dotX.toFixed(1));
    indicator.setAttribute('x2', dotX.toFixed(1));
    indicator.setAttribute('y1', pad.top);
    indicator.setAttribute('y2', (viewBox.height - pad.bottom).toFixed(1));
    indicator.style.opacity = '1';

    dot.setAttribute('cx', dotX.toFixed(1));
    dot.setAttribute('cy', dotY.toFixed(1));
    dot.style.opacity = '1';

    const tipWidth = tooltip.offsetWidth || 120;
    const tipHeight = tooltip.offsetHeight || 60;
    let left = clientX + window.scrollX + 14;
    let top = clientY + window.scrollY - tipHeight - 10;
    if (left + tipWidth > window.innerWidth + window.scrollX) {
      left = clientX + window.scrollX - tipWidth - 14;
    }
    if (top < window.scrollY) {
      top = clientY + window.scrollY + 14;
    }
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
    tooltip.style.opacity = '1';
  };

  svg.addEventListener('mousemove', (e) => update(e.clientX, e.clientY));
  svg.addEventListener('mouseleave', hide);

  // Touch: tap-and-hold to inspect, tap outside to dismiss.
  let touchTimer = null;
  svg.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    e.preventDefault();
    const t = e.touches[0];
    update(t.clientX, t.clientY);
    if (touchTimer) clearTimeout(touchTimer);
    touchTimer = setTimeout(hide, 3500);
  }, { passive: false });
  svg.addEventListener('touchend', () => {
    if (touchTimer) clearTimeout(touchTimer);
    touchTimer = setTimeout(hide, 1800);
  });

  hide();
}

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderReport(record) {
  const a = analyze(record);
  if (!a) return `<div class="report"><h1>${record.name}</h1><p class="lede">No data for this name.</p></div>`;
  const sexLabel = record.sex === "M" ? "boys" : "girls";
  const statusCopy = {
    rising: ["Rising", `More babies were named ${record.name} in the last five years than in the five before that — the name is gaining ground.`],
    stable: ["Stable", `Popularity of ${record.name} has held roughly steady over the last decade.`],
    declining: ["Declining", `${record.name} is losing ground: the last five years came in below the five before.`],
    endangered: ["Endangered", `${record.name} has fallen ${a.declineFromPeakPct}% from its peak and only ${fmt(a.latest)} babies received it in ${record.yM}.`],
    extinct: ["Extinct", `No babies have been named ${record.name} in ${record.yM - a.lastYear} years. It last appeared in ${a.lastYear}, when ${fmt(record.series[a.lastYear])} ${sexLabel} were given the name.`],
  }[a.status];
  const peakSentence = `${record.name} peaked in ${a.peakYear}, when <strong>${fmt(a.peakCount)}</strong> ${sexLabel} were given the name.`;
  const latestSentence = a.latest
    ? `In ${record.yM}, ${a.declineFromPeakPct >= 50 ? "only " : ""}<strong>${fmt(a.latest)}</strong> ${sexLabel} were given the name.`
    : `No ${sexLabel} were recorded with this name in ${record.yM} — at least not five of them (the SSA's reporting floor).`;
  const declineSentence = a.status === "rising" || a.declineFromPeakPct <= 5
    ? "" : `<p>Down <strong>${a.declineFromPeakPct}%</strong> from its peak.</p>`;
  const totalSentence = `<p>In all, the Social Security Administration has recorded about <strong>${fmt(a.total)}</strong> Americans named ${record.name} since ${a.firstYear}.</p>`;

  const showCollision = (a.status === "declining" || a.status === "endangered" || a.status === "extinct") && a.peakCount >= 500;
  const collisionBox = showCollision ? `<div class="collision-box">
    <div class="collision-row"><span class="collision-year">${a.peakYear}</span><strong>${fmt(a.peakCount)}</strong> ${sexLabel} named ${record.name}</div>
    <div class="collision-row collision-now"><span class="collision-year">${record.yM}</span><strong>${a.latest === 0 ? "0 (extinct)" : fmt(a.latest)}</strong> ${sexLabel} named ${record.name}</div>
  </div>` : "";

  return `<article class="report" data-name="${record.name}" data-sex="${record.sex}">
  <h1>${record.name}</h1>
  <div class="sex">${record.sex === "M" ? "Masculine" : "Feminine"} · first seen ${a.firstYear}</div>
  <div class="status-pill status-${a.status}">${statusCopy[0]}</div>
  ${buildSparkline(record)}
  ${collisionBox}
  <div class="narrative">
    <p>${statusCopy[1]}</p>
    <p>${peakSentence}</p>
    <p>${latestSentence}</p>
    ${declineSentence}
    ${totalSentence}
  </div>
  <div class="stats">
    <div class="stat"><div class="label">Peak year</div><div class="value">${a.peakYear}</div></div>
    <div class="stat"><div class="label">Peak count</div><div class="value">${fmt(a.peakCount)}</div></div>
    <div class="stat"><div class="label">${record.yM}</div><div class="value">${fmt(a.latest)}</div></div>
    <div class="stat"><div class="label">All-time</div><div class="value">${fmt(a.total)}</div></div>
  </div>
  <div class="share-row">
    <button class="primary" data-share="card">Download share card</button>
    <button data-share="twitter">Share on Twitter</button>
    <button data-share="copy">Copy link</button>
    <button data-share="twin">Find my name's twin →</button>
  </div>
  <div id="twin-result"></div>
</article>`;
}

function renderShareCard(record) {
  const a = analyze(record);
  if (!a) return;
  const W = 1080, H = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  const bg = getComputedStyle(document.body).getPropertyValue("--share-bg").trim() || "#171511";
  const fg = "#f7efe1", accent = "#d9a56f";
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(247,239,225,0.06)";
  for (let x = 90; x < W; x += 120) {
    ctx.fillRect(x, 0, 1, H);
  }
  ctx.fillStyle = accent;
  ctx.font = "700 28px 'SF Mono', ui-monospace, Menlo, monospace";
  ctx.fillText("NOBODYNAMED", 76, 120);
  ctx.fillStyle = fg;
  ctx.font = "500 162px 'Iowan Old Style', Palatino, Georgia, serif";
  const nameMax = W - 150;
  let nameFont = 162;
  while (ctx.measureText(record.name.toUpperCase()).width > nameMax && nameFont > 78) {
    nameFont -= 8;
    ctx.font = `500 ${nameFont}px 'Iowan Old Style', Palatino, Georgia, serif`;
  }
  ctx.fillText(record.name.toUpperCase(), 76, 285);
  ctx.fillStyle = "rgba(247,239,225,0.7)";
  ctx.font = "400 34px 'Iowan Old Style', Palatino, Georgia, serif";
  ctx.fillText(`${record.sex === "M" ? "Masculine" : "Feminine"} name, first recorded ${a.firstYear}`, 76, 342);
  const label = statusLabel(a.status).toUpperCase();
  const color = statusColor(a.status);
  ctx.font = "700 26px 'SF Mono', ui-monospace, Menlo, monospace";
  const pw = ctx.measureText(label).width + 42;
  ctx.fillStyle = color;
  ctx.beginPath();
  const pillX = 76, pillY = 390, pillH = 52;
  if (ctx.roundRect) ctx.roundRect(pillX, pillY, pw, pillH, 26);
  else ctx.rect(pillX, pillY, pw, pillH);
  ctx.fill();
  ctx.fillStyle = "#fff8ed";
  ctx.fillText(label, pillX + 21, pillY + 35);
  const { series, ym, yM } = record;
  const vals = [];
  for (let y = ym; y <= yM; y++) vals.push(series[y] || 0);
  const maxV = Math.max(1, ...vals);
  const sx = 76, sy = 640, sw = W - 152, sh = 520;
  ctx.strokeStyle = "rgba(247,239,225,0.16)";
  ctx.beginPath(); ctx.moveTo(sx, sy + sh); ctx.lineTo(sx + sw, sy + sh); ctx.stroke();
  ctx.strokeStyle = accent; ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < vals.length; i++) {
    const x = sx + (i / (vals.length - 1)) * sw;
    const y = sy + sh - (vals[i] / maxV) * sh;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.lineTo(sx + sw, sy + sh); ctx.lineTo(sx, sy + sh);
  ctx.fillStyle = "rgba(217,165,111,0.16)"; ctx.fill();
  let pi = 0;
  for (let i = 0; i < vals.length; i++) if (vals[i] > vals[pi]) pi = i;
  const px = sx + (pi / (vals.length - 1)) * sw;
  const py = sy + sh - (vals[pi] / maxV) * sh;
  ctx.fillStyle = "#f1d18a";
  ctx.beginPath(); ctx.arc(px, py, 11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = fg;
  ctx.font = "500 50px 'Iowan Old Style', Palatino, Georgia, serif";
  ctx.fillText(`Peak: ${a.peakYear}`, 76, 1275);
  ctx.fillText(`Down ${a.declineFromPeakPct}% from peak`, 76, 1345);
  ctx.fillText(`${record.yM}: ${fmt(a.latest)} recorded births`, 76, 1415);
  ctx.fillStyle = "rgba(247,239,225,0.68)";
  ctx.font = "400 35px 'Iowan Old Style', Palatino, Georgia, serif";
  ctx.fillText(`${generationForYear(a.peakYear)} association / ${fmt(a.total)} total SSA records`, 76, 1500);
  ctx.textAlign = "left";
  ctx.fillStyle = accent;
  ctx.font = "700 28px 'SF Mono', ui-monospace, Menlo, monospace";
  ctx.fillText("nobodynamed.com", 76, H - 90);
  return canvas;
}

function downloadCanvas(canvas, filename) {
  canvas.toBlob((blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}

// Attach share-card / Twitter / copy-link handlers to an already-rendered
// report container. Called both from the SSR name page (to hydrate server
// HTML) and from any client-side render.
function attachShareHandlers(container, record) {
  container.querySelectorAll("[data-share]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const kind = btn.getAttribute("data-share");
      const url = location.href;
      if (kind === "copy") {
        navigator.clipboard.writeText(url);
        btn.textContent = "Copied!";
        setTimeout(() => (btn.textContent = "Copy link"), 1200);
      } else if (kind === "twitter") {
        const msg = encodeURIComponent(`The cultural history of the name ${record.name}:`);
        window.open(`https://twitter.com/intent/tweet?text=${msg}&url=${encodeURIComponent(url)}`, "_blank");
      } else if (kind === "card") {
        const canvas = renderShareCard(record);
        if (canvas) downloadCanvas(canvas, `${record.name.toLowerCase()}-nobodynamed.png`);
      } else if (kind === "twin") {
        await handleTwinButton(btn, record, container);
      } else if (kind === "compare") {
        toggleComparePanel(container, true);
      } else if (kind === "compare-close") {
        toggleComparePanel(container, false);
      }
    });
  });
}

function toggleComparePanel(container, show) {
  const panel = container.querySelector("#compare-controls");
  if (!panel) return;
  panel.style.display = show ? "block" : "none";
  if (show) {
    const input = panel.querySelector(".compare-input");
    if (input) input.focus();
  }
}

function initCompareControls(container, record) {
  const panel = container.querySelector("#compare-controls");
  if (!panel || panel.dataset.initialized === "1") return;
  panel.dataset.initialized = "1";

  const input = panel.querySelector(".compare-input");
  const addBtn = panel.querySelector(".compare-add");
  const goBtn = panel.querySelector(".compare-go");
  const pillsEl = panel.querySelector(".compare-pills");
  const suggestionsEl = panel.querySelector(".compare-suggestions");
  const limitEl = panel.querySelector(".compare-limit");

  const MAX_EXTRA = 2;
  let selected = [];
  let currentSuggestions = [];
  let activeIdx = -1;
  let debounceTimer = null;

  const updateUI = () => {
    pillsEl.innerHTML = selected.map((n) =>
      `<button type="button" class="compare-pill" data-remove="${escapeHtml(n)}" aria-label="Remove ${escapeHtml(n)}">
        ${escapeHtml(n)} <span aria-hidden="true">×</span>
      </button>`
    ).join("");
    goBtn.disabled = selected.length === 0;
    const remaining = MAX_EXTRA - selected.length;
    limitEl.textContent = remaining > 0 ? `Add up to ${remaining} more name${remaining === 1 ? "" : "s"}` : "Maximum names selected";
    input.disabled = remaining === 0;
    addBtn.disabled = remaining === 0;
    if (remaining === 0) suggestionsEl.style.display = "none";

    pillsEl.querySelectorAll("button[data-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.getAttribute("data-remove");
        selected = selected.filter((n) => n !== name);
        updateUI();
      });
    });
  };

  const renderSuggestions = () => {
    if (!currentSuggestions.length) {
      suggestionsEl.style.display = "none";
      return;
    }
    suggestionsEl.style.display = "block";
    suggestionsEl.innerHTML = currentSuggestions.map((s, i) =>
      `<div role="option" aria-selected="${i === activeIdx}" data-i="${i}" class="${i === activeIdx ? "active" : ""}">
        <span>${escapeHtml(s.name)}</span>
        <span class="meta">${s.sex === "M" ? "masculine" : "feminine"}${s.peak_count ? " · peak " + fmt(s.peak_count) : ""}</span>
      </div>`
    ).join("");
    suggestionsEl.querySelectorAll("[role=option]").forEach((el) => {
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        addName(currentSuggestions[Number(el.getAttribute("data-i"))].name);
      });
    });
  };

  const addName = (name) => {
    const n = titleCase(name).trim();
    if (!n || selected.includes(n) || n.toLowerCase() === record.name.toLowerCase()) return;
    if (selected.length >= MAX_EXTRA) return;
    selected.push(n);
    input.value = "";
    currentSuggestions = [];
    activeIdx = -1;
    renderSuggestions();
    updateUI();
  };

  input.addEventListener("input", () => {
    const q = input.value.trim();
    if (q.length < 2) { currentSuggestions = []; renderSuggestions(); return; }
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
      try {
        currentSuggestions = await searchNames(q, 8);
        activeIdx = -1;
        renderSuggestions();
      } catch (e) {
        currentSuggestions = [];
        renderSuggestions();
      }
    }, 180);
  });

  input.addEventListener("keydown", (e) => {
    if (suggestionsEl.style.display !== "none") {
      if (e.key === "ArrowDown") { activeIdx = Math.min(currentSuggestions.length - 1, activeIdx + 1); renderSuggestions(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { activeIdx = Math.max(0, activeIdx - 1); renderSuggestions(); e.preventDefault(); }
      else if (e.key === "Enter" && activeIdx >= 0) { addName(currentSuggestions[activeIdx].name); e.preventDefault(); }
      else if (e.key === "Escape") { currentSuggestions = []; renderSuggestions(); }
    } else if (e.key === "Enter") {
      addName(input.value);
    }
  });

  input.addEventListener("blur", () => setTimeout(() => { currentSuggestions = []; renderSuggestions(); }, 120));

  addBtn.addEventListener("click", () => addName(input.value));

  goBtn.addEventListener("click", () => {
    if (!selected.length) return;
    const names = [record.name, ...selected].map((n) => encodeURIComponent(n.toLowerCase())).join("-vs-");
    location.href = `/compare/${names}/`;
  });

  updateUI();
}

function renderCompareChart(container, records) {
  const panel = container.querySelector(".compare-panel");
  if (!panel || !records?.length) return;

  const COLORS = ["#d9a56f", "#6b9fb3", "#8f9e6a", "#b07aa1"];
  const ym = records[0].ym;
  const yM = records[0].yM;
  const width = 760;
  const height = 320;
  const pad = { top: 28, right: 120, bottom: 32, left: 46 };
  const years = [];
  for (let y = ym; y <= yM; y++) years.push(y);

  let maxV = 1;
  for (const r of records) {
    for (const y of years) {
      const v = r.series[y] || 0;
      if (v > maxV) maxV = v;
    }
  }

  const yTicks = niceTicks(maxV, 5);
  const chartMax = yTicks[yTicks.length - 1] || maxV;

  const xStep = years.length > 1 ? (width - pad.left - pad.right) / (years.length - 1) : 0;
  const yScale = (v) => height - pad.bottom - (v / chartMax) * (height - pad.top - pad.bottom);
  const xAt = (year) => pad.left + (year - ym) * xStep;

  let paths = "";
  let labels = "";
  records.forEach((r, i) => {
    const color = COLORS[i % COLORS.length];
    let d = "";
    for (let j = 0; j < years.length; j++) {
      const y = years[j];
      const x = xAt(y);
      const v = yScale(r.series[y] || 0);
      d += `${j === 0 ? "M" : "L"}${x.toFixed(1)},${v.toFixed(1)}`;
    }
    const lastYear = years[years.length - 1];
    const lastX = xAt(lastYear);
    const lastY = yScale(r.series[lastYear] || 0);
    paths += `<path class="compare-line" d="${d}" stroke="${color}"/>`;
    labels += `<text x="${(lastX + 8).toFixed(1)}" y="${(lastY + 4).toFixed(1)}" fill="${color}" class="compare-label">${escapeHtml(r.name)}</text>`;
  });

  let xTicks = "";
  for (let y = Math.ceil(ym / 20) * 20; y <= yM; y += 20) {
    const x = xAt(y);
    xTicks += `<text x="${x.toFixed(1)}" y="${height - 8}" class="compare-tick">${y}</text>`;
  }

  let yAxis = "";
  for (const tick of yTicks) {
    if (tick === 0) continue;
    const y = yScale(tick);
    yAxis += `<line class="compare-y-grid" x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"/>`;
    yAxis += `<text x="${pad.left - 6}" y="${(y + 3).toFixed(1)}" class="compare-y-label">${formatCompact(tick)}</text>`;
  }

  const chartSvg = `<svg class="compare-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Comparison chart">
    ${yAxis}
    <line class="compare-axis" x1="${pad.left}" y1="${height - pad.bottom}" x2="${width - pad.right}" y2="${height - pad.bottom}"/>
    ${paths}
    ${labels}
    ${xTicks}
  </svg>`;

  const legendItems = records.map((r, i) => {
    const color = COLORS[i % COLORS.length];
    const peak = Math.max(...Object.values(r.series));
    const total = Object.values(r.series).reduce((a, b) => a + b, 0);
    return `<div class="compare-legend-item">
      <span class="compare-swatch" style="background:${color}"></span>
      <div>
        <strong>${escapeHtml(r.name)}</strong>
        <span>${r.sex === "M" ? "Masculine" : "Feminine"} · peak ${fmt(peak)} · total ${fmt(total)}</span>
      </div>
    </div>`;
  }).join("");

  panel.innerHTML = chartSvg + `<div class="compare-legend">${legendItems}</div>`;
}

function initComparePage(container, initialNames) {
  const editor = container && container.querySelector(".compare-editor");
  if (!editor || editor.dataset.initialized === "1") return;
  editor.dataset.initialized = "1";

  const input = editor.querySelector("#compare-input");
  const addBtn = editor.querySelector("#compare-add");
  const pillsEl = editor.querySelector("#compare-pills");
  const suggestionsEl = editor.querySelector("#compare-suggestions");
  const hintEl = editor.querySelector(".compare-hint");

  const MAX_NAMES = 3;
  let selected = (initialNames || []).map(titleCase);
  let currentSuggestions = [];
  let activeIdx = -1;
  let debounceTimer = null;
  let isLoading = false;

  const updateTitleAndUrl = () => {
    const safeNames = selected.map((n) => titleCase(n));
    const h1 = container.querySelector("h1");
    if (h1) {
      h1.innerHTML = safeNames.map((n) => escapeHtml(n)).join(' <span class="compare-vs">vs.</span> ');
    }
    // The server-written summary describes the original names only.
    const summary = container.querySelector(".compare-summary");
    if (summary) summary.remove();
    const lede = container.querySelector(".lede");
    if (lede) lede.textContent = `Overlaying ${selected.length} names from 1880 to 2025.`;
    if (selected.length >= 2) {
      const path = safeNames.map((n) => encodeURIComponent(n.toLowerCase())).join("-vs-");
      const newUrl = `/compare/${path}/`;
      history.replaceState(null, "", newUrl);
      document.title = `${safeNames.join(" vs. ")} — Name comparison | NobodyNamed`;
    }
  };

  const loadChart = async () => {
    if (selected.length < 2) {
      const panel = container.querySelector(".compare-panel");
      if (panel) {
        panel.style.opacity = "0.6";
        panel.innerHTML = `<p class="lede">Add at least two names to compare.</p>`;
        panel.style.opacity = "1";
      }
      updateTitleAndUrl();
      return;
    }
    if (isLoading) return;
    isLoading = true;
    input.disabled = true;
    addBtn.disabled = true;
    const panel = container.querySelector(".compare-panel");
    if (panel) panel.style.opacity = "0.7";
    try {
      const namesParam = selected.map((n) => encodeURIComponent(titleCase(n))).join(",");
      const r = await fetch(`/api/compare?names=${namesParam}`);
      if (!r.ok) throw new Error("not found");
      const data = await r.json();
      renderCompareChart(container, data.records);
      updateTitleAndUrl();
    } catch (e) {
      if (panel) panel.innerHTML = `<p class="lede">Couldn't load comparison. Try again.</p>`;
    } finally {
      isLoading = false;
      const remaining = MAX_NAMES - selected.length;
      input.disabled = remaining === 0 || isLoading;
      addBtn.disabled = remaining === 0 || isLoading;
      if (panel) panel.style.opacity = "1";
    }
  };

  const updateUI = () => {
    pillsEl.innerHTML = selected.map((n) =>
      `<button type="button" class="compare-pill" data-remove="${escapeHtml(n)}" aria-label="Remove ${escapeHtml(n)}">
        ${escapeHtml(n)} <span aria-hidden="true">×</span>
      </button>`
    ).join("");
    const remaining = MAX_NAMES - selected.length;
    if (hintEl) hintEl.textContent = remaining > 0 ? `${remaining} name${remaining === 1 ? "" : "s"} remaining` : "Maximum reached — click a name to remove it";
    input.disabled = remaining === 0 || isLoading;
    addBtn.disabled = remaining === 0 || isLoading;
    if (remaining === 0) suggestionsEl.style.display = "none";

    pillsEl.querySelectorAll(".compare-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.getAttribute("data-remove");
        selected = selected.filter((n) => n !== name);
        updateUI();
        loadChart();
      });
    });
  };

  const renderSuggestions = () => {
    if (!currentSuggestions.length) {
      suggestionsEl.style.display = "none";
      return;
    }
    suggestionsEl.style.display = "block";
    suggestionsEl.innerHTML = currentSuggestions.map((s, i) =>
      `<div role="option" aria-selected="${i === activeIdx}" data-i="${i}" class="${i === activeIdx ? "active" : ""}">
        <span>${escapeHtml(s.name)}</span>
        <span class="meta">${s.sex === "M" ? "masculine" : "feminine"}${s.peak_count ? " · peak " + fmt(s.peak_count) : ""}</span>
      </div>`
    ).join("");
    suggestionsEl.querySelectorAll("[role=option]").forEach((el) => {
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        addName(currentSuggestions[Number(el.getAttribute("data-i"))].name);
      });
    });
  };

  const addName = (name) => {
    const n = titleCase(name).trim();
    if (!n || selected.includes(n)) return;
    if (selected.length >= MAX_NAMES) return;
    selected.push(n);
    input.value = "";
    currentSuggestions = [];
    activeIdx = -1;
    renderSuggestions();
    updateUI();
    loadChart();
  };

  input.addEventListener("input", () => {
    const q = input.value.trim();
    if (q.length < 2) { currentSuggestions = []; renderSuggestions(); return; }
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
      try {
        currentSuggestions = await searchNames(q, 8);
        activeIdx = -1;
        renderSuggestions();
      } catch (e) {
        currentSuggestions = [];
        renderSuggestions();
      }
    }, 180);
  });

  input.addEventListener("keydown", (e) => {
    if (suggestionsEl.style.display !== "none") {
      if (e.key === "ArrowDown") { activeIdx = Math.min(currentSuggestions.length - 1, activeIdx + 1); renderSuggestions(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { activeIdx = Math.max(0, activeIdx - 1); renderSuggestions(); e.preventDefault(); }
      else if (e.key === "Enter" && activeIdx >= 0) { addName(currentSuggestions[activeIdx].name); e.preventDefault(); }
      else if (e.key === "Escape") { currentSuggestions = []; renderSuggestions(); }
    } else if (e.key === "Enter") {
      addName(input.value);
    }
  });

  input.addEventListener("blur", () => setTimeout(() => { currentSuggestions = []; renderSuggestions(); }, 120));

  addBtn.addEventListener("click", () => addName(input.value));

  updateUI();
}

async function handleTwinButton(btn, record, container) {
  const resultEl = container.querySelector("#twin-result") || document.getElementById("twin-result");
  if (!resultEl) return;

  if (resultEl.dataset.loaded === "1") {
    resultEl.style.display = resultEl.style.display === "none" ? "" : "none";
    return;
  }

  btn.textContent = "Finding…";
  btn.disabled = true;
  try {
    const r = await fetch(`/api/twin/${encodeURIComponent(record.name)}?sex=${record.sex}`);
    if (!r.ok) throw new Error("not found");
    const { twins } = await r.json();
    if (!twins || !twins.length) {
      resultEl.innerHTML = "<p class='lede'>No close twins found.</p>";
    } else {
      const items = twins.map(t =>
        `<li><a href="/name/${encodeURIComponent(t.name)}/">${t.name}</a> <span class="similarity">${Math.round(t.similarity * 100)}% match</span></li>`
      ).join("");
      resultEl.innerHTML = `<div class="twin-card">
        <h3>Names with the most similar trajectory to ${record.name}</h3>
        <ul class="twin-list">${items}</ul>
      </div>`;
    }
    resultEl.dataset.loaded = "1";
  } catch(e) {
    resultEl.innerHTML = "<p class='lede'>Couldn't load twins. Try again.</p>";
  } finally {
    btn.textContent = "Find my name's twin →";
    btn.disabled = false;
  }
}

async function hydrateEnrichment(container, record) {
  if (!container || !record?.name) return;
  const host = container.querySelector(".narrative");
  if (!host) return;
  if (host.querySelector("p")) return;
  try {
    const r = await fetch(`/api/enrich/${encodeURIComponent(record.name)}?sex=${record.sex || ""}`);
    if (!r.ok) return;
    const data = await r.json();
    if (!data?.snippet) return;
    const p = document.createElement("p");
    p.className = "lede";
    p.textContent = data.snippet;
    host.appendChild(p);
  } catch (_err) {
    // best-effort progressive enhancement.
  }
}

function diasporaTier(year, originYear) {
  if (year == null) return "never";
  if (year === originYear) return "origin";
  const diff = year - originYear;
  if (diff <= 5) return "early";
  if (diff <= 15) return "mid";
  return "late";
}

// Progressive enhancement over the server-rendered diaspora choropleth: add
// play/scrub controls that animate adoption year-by-year. The static SSR map
// stands on its own if this never runs. Data comes from the embedded record
// (#nv-data), so it works even if the /api/diaspora fetch is unavailable.
function hydrateDiaspora(container, record) {
  const d = record && record.diaspora;
  const root =
    (container && container.querySelector("#diaspora-map")) ||
    document.getElementById("diaspora-map");
  if (!d || !d.origin || !root) return;
  if (root.dataset.hydrated === "1") return;

  const originYear = d.origin.year;
  const adopt = new Map((d.spread || []).map((s) => [s.state, s.year]));
  const maxYear = (d.spread || []).reduce((m, s) => Math.max(m, s.year), originYear);
  const tiles = [...root.querySelectorAll(".dz-tile")];
  if (!tiles.length) return;

  const controls = document.createElement("div");
  controls.className = "diaspora-controls";
  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "diaspora-play";
  playBtn.textContent = "▶ Play spread";
  const slider = document.createElement("input");
  slider.type = "range";
  slider.className = "diaspora-slider";
  slider.min = String(originYear);
  slider.max = String(maxYear);
  slider.value = String(maxYear);
  slider.setAttribute("aria-label", "State appearance year");
  const label = document.createElement("span");
  label.className = "diaspora-year";
  controls.appendChild(playBtn);
  controls.appendChild(slider);
  controls.appendChild(label);
  const svg = root.querySelector(".diaspora-grid");
  root.insertBefore(controls, svg);
  root.dataset.hydrated = "1";

  const apply = (T, revealing) => {
    for (const g of tiles) {
      const st = g.getAttribute("data-state");
      const yr = adopt.has(st) ? adopt.get(st) : null;
      let cls;
      if (yr == null) cls = "never";
      else if (revealing && yr > T) cls = "pending";
      else cls = diasporaTier(yr, originYear);
      g.setAttribute("class", "dz-tile dz-" + cls);
    }
    label.textContent = revealing ? String(T) : originYear + "–" + maxYear;
  };

  let timer = null;
  let playing = false;
  const stop = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    playing = false;
    playBtn.textContent = "▶ Play spread";
  };
  const play = () => {
    stop();
    if (maxYear <= originYear) {
      apply(maxYear, false);
      return;
    }
    let T = originYear;
    playing = true;
    playBtn.textContent = "❚❚ Pause";
    slider.value = String(T);
    apply(T, true);
    timer = window.setInterval(() => {
      T += 1;
      slider.value = String(T);
      apply(T, true);
      if (T >= maxYear) {
        stop();
        apply(maxYear, false);
      }
    }, 140);
  };

  playBtn.addEventListener("click", () => {
    if (playing) {
      stop();
      apply(maxYear, false);
    } else {
      play();
    }
  });
  slider.addEventListener("input", () => {
    stop();
    apply(Number(slider.value), true);
  });

  apply(maxYear, false);
}

async function setupSearch(input, suggestions, submit, sexSelect) {
  let currentSuggestions = [];
  let activeIdx = -1;
  let debounceTimer = null;

  const hide = () => {
    suggestions.classList.add("hidden");
    input.setAttribute("aria-expanded", "false");
    activeIdx = -1;
  };
  const render = () => {
    if (!currentSuggestions.length) return hide();
    suggestions.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
    suggestions.innerHTML = currentSuggestions
      .map((s, i) => `<div role="option" aria-selected="${i === activeIdx}" data-i="${i}" class="${i === activeIdx ? "active" : ""}"><span>${s.name}</span><span class="meta">${s.sex === "M" ? "masculine" : "feminine"}${s.peak_count ? " · peak " + fmt(s.peak_count) : ""}</span></div>`)
      .join("");
    suggestions.querySelectorAll("[role=option]").forEach((el) => {
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        pick(currentSuggestions[Number(el.getAttribute("data-i"))]);
      });
    });
  };

  const pick = (s) => { input.value = s.name; hide(); go(s.name, s.sex); };
  const go = (name, sex) => {
    const n = titleCase((name || input.value).trim());
    if (!n) return;
    const params = new URLSearchParams();
    if (sex || (sexSelect && sexSelect.value)) params.set("sex", sex || sexSelect.value);
    const tail = params.toString() ? "?" + params.toString() : "";
    location.href = `/name/${encodeURIComponent(n)}/${tail}`;
  };

  input.addEventListener("input", () => {
    const q = input.value.trim();
    if (q.length < 2) { hide(); return; }
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
      try {
        currentSuggestions = await searchNames(q, 10);
        activeIdx = -1;
        render();
      } catch (e) { hide(); }
    }, 180);
  });

  input.addEventListener("keydown", (e) => {
    if (!suggestions.classList.contains("hidden")) {
      if (e.key === "ArrowDown") { activeIdx = Math.min(currentSuggestions.length - 1, activeIdx + 1); render(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { activeIdx = Math.max(0, activeIdx - 1); render(); e.preventDefault(); }
      else if (e.key === "Enter" && activeIdx >= 0) { pick(currentSuggestions[activeIdx]); e.preventDefault(); return; }
      else if (e.key === "Escape") { hide(); }
    }
    if (e.key === "Enter" && activeIdx < 0) go();
  });

  input.addEventListener("blur", () => setTimeout(hide, 120));
  submit.addEventListener("click", () => go());
}

window.NameVitals = {
  fetchMeta,
  searchNames,
  setupSearch,
  setupSexSegments,
  rotatePlaceholder,
  analyze,
  buildSparkline,
  renderReport,
  attachShareHandlers,
  attachSparklineTooltip,
  initCompareControls,
  initComparePage,
  hydrateEnrichment,
  hydrateDiaspora,
  titleCase,
  fmt,
};
