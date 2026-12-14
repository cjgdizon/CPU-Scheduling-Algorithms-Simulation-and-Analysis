(function () {
  "use strict";
  const S = window.Scheduler;
  // Every colour keeps white text readable (4.5:1) and P10 no longer looks like P1.
  const PALETTE = ["#2557d6", "#c4271b", "#027a48", "#b54708", "#6d2fc9", "#0f766e", "#b0106a", "#475467", "#7a5c00", "#101828"];
  const color = (id) => PALETTE[(id - 1) % PALETTE.length];
  const PX_PER_MS = 22;
  const $ = (id) => document.getElementById(id);
  const clone = (ps) => ps.map((p) => ({ ...p }));

  let processes = clone(S.DEFAULT_PROCESSES);
  let quantum = S.DEFAULT_QUANTUM;
  let view = "all";
  let hlPid = null;

  const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  const fmt2 = (n) => n.toFixed(2);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function parse(v) {
    return v.trim() === "" ? NaN : Number(v);
  }

  function renderInputs() {
    const tb = $("inputs").querySelector("tbody");
    tb.innerHTML = "";
    processes.forEach((p) => {
      const tr = document.createElement("tr");
      tr.innerHTML =
        `<td><span class="dot" style="background:${color(p.id)}"></span>P${p.id}</td>` +
        ["arrivalTime", "burstTime", "priority"]
          .map((f) => `<td><input type="number" step="1" data-id="${p.id}" data-f="${f}" value="${p[f]}" aria-label="P${p.id} ${f}"></td>`)
          .join("") +
        `<td><button type="button" class="del" data-del="${p.id}" aria-label="Delete P${p.id}">&times;</button></td>`;
      tb.appendChild(tr);
    });
  }

  function renderErrors(v) {
    const box = $("errors");
    box.hidden = v.valid;
    box.innerHTML = v.valid ? "" : "<ul>" + v.errors.map((e) => `<li>${esc(e)}</li>`).join("") + "</ul>Results below still show your last valid input.";
    document.querySelectorAll(".results").forEach((el) => el.classList.toggle("stale", !v.valid));
    document.querySelectorAll("#inputs input").forEach((i) => {
      const p = processes.find((x) => x.id === Number(i.dataset.id));
      const val = p[i.dataset.f];
      const bad = !Number.isFinite(val) || (i.dataset.f === "arrivalTime" && val < 0) || (i.dataset.f === "burstTime" && val <= 0);
      i.classList.toggle("bad", bad);
    });
    $("quantum").classList.toggle("bad", !(Number.isFinite(quantum) && quantum > 0));
  }

  function renderSummary(results) {
    const minT = Math.min(...results.map((r) => r.avgTurnaroundTime));
    const minW = Math.min(...results.map((r) => r.avgWaitingTime));
    const best = '<span class="badge">lowest</span>';
    $("summary").innerHTML =
      "<thead><tr><th>Algorithm</th><th>Avg turnaround (ms)</th><th>Avg waiting (ms)</th><th>Total time (ms)</th><th>CPU utilization</th></tr></thead><tbody>" +
      results.map((r) =>
        `<tr><td>${esc(r.name)}</td>` +
        `<td>${fmt2(r.avgTurnaroundTime)}${r.avgTurnaroundTime === minT ? best : ""}</td>` +
        `<td>${fmt2(r.avgWaitingTime)}${r.avgWaitingTime === minW ? best : ""}</td>` +
        `<td>${r.totalTime}</td><td>${r.cpuUtilization.toFixed(1)}%</td></tr>`).join("") + "</tbody>";
  }

  function renderChart(results) {
    const W = 720, H = 320, L = 48, R = 16, T = 24, B = 56;
    const max = Math.max(...results.flatMap((r) => [r.avgTurnaroundTime, r.avgWaitingTime]));
    const step = max <= 10 ? 2 : max <= 25 ? 5 : max <= 60 ? 10 : 20;
    const top = Math.ceil(max / step) * step || step;
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const gw = (W - L - R) / results.length;
    const bw = Math.min(46, gw / 3);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Average turnaround and waiting time by algorithm">`;
    for (let v = 0; v <= top; v += step)
      s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#e1e4ea"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#667085">${v}</text>`;
    results.forEach((r, i) => {
      const cx = L + gw * i + gw / 2;
      [[r.avgTurnaroundTime, "#2557d6", -bw - 2], [r.avgWaitingTime, "#dc6803", 2]].forEach(([v, c, dx]) => {
        s += `<rect x="${cx + dx}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" fill="${c}" rx="2"/>` +
          `<text x="${cx + dx + bw / 2}" y="${y(v) - 5}" text-anchor="middle" font-size="11" font-weight="600" fill="#1c2230">${fmt2(v)}</text>`;
      });
      s += `<text x="${cx}" y="${H - B + 18}" text-anchor="middle" font-size="12" fill="#1c2230">${esc(r.name)}</text>`;
    });
    s += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#667085"/>` +
      `<text x="12" y="${(T + H - B) / 2}" font-size="11" fill="#667085" transform="rotate(-90 12 ${(T + H - B) / 2})" text-anchor="middle">ms</text>` +
      `<rect x="${W / 2 - 110}" y="${H - 18}" width="10" height="10" fill="#2557d6"/><text x="${W / 2 - 96}" y="${H - 9}" font-size="12">Avg turnaround</text>` +
      `<rect x="${W / 2 + 20}" y="${H - 18}" width="10" height="10" fill="#dc6803"/><text x="${W / 2 + 34}" y="${H - 9}" font-size="12">Avg waiting</text></svg>`;
    $("chart").innerHTML = s;
  }

  function ganttHtml(r) {
    const segs = r.timeline.map((s, i) => {
      const idle = s.pid === null;
      const w = (s.end - s.start) * PX_PER_MS;
      const last = i === r.timeline.length - 1;
      return `<div class="seg${idle ? " idle" : ""}" data-pid="${idle ? "" : s.pid}" data-tip="${idle ? "IDLE" : "P" + s.pid}: ${s.start}\u2013${s.end} ms (${s.end - s.start} ms)" ` +
        `style="width:${w}px;${idle ? "" : "background:" + color(s.pid)}">${idle ? "" : "P" + s.pid}` +
        `<span class="t">${s.start}</span>${last ? `<span class="t end">${s.end}</span>` : ""}</div>`;
    });
    return `<div class="scroll gwrap"><div class="gantt" style="min-width:${r.totalTime * PX_PER_MS}px">${segs.join("")}</div></div>`;
  }

  function algoHtml(r) {
    const rows = r.rows.map((x) =>
      `<tr data-pid="${x.id}"><td><span class="dot" style="background:${color(x.id)}"></span>P${x.id}</td><td>${x.arrivalTime}</td><td>${x.burstTime}</td><td>${x.priority}</td>` +
      `<td>${x.completionTime}</td><td>${x.turnaroundTime}</td><td>${x.waitingTime}</td></tr>`).join("");
    return `<article class="algo"><div class="card-head"><div><h3>${esc(r.name)}</h3><div class="sub">${esc(r.subtitle)}</div></div>` +
      `<div class="pills"><span class="pill">Avg TAT ${fmt2(r.avgTurnaroundTime)} ms</span><span class="pill">Avg WT ${fmt2(r.avgWaitingTime)} ms</span></div></div>` +
      ganttHtml(r) +
      `<div class="scroll"><table><thead><tr><th>Process</th><th>AT</th><th>BT</th><th>Priority</th><th>CT</th><th>TAT</th><th>WT</th></tr></thead><tbody>${rows}</tbody>` +
      `<tfoot><tr><td colspan="5">Average</td><td>${fmt2(r.avgTurnaroundTime)}</td><td>${fmt2(r.avgWaitingTime)}</td></tr></tfoot></table></div></article>`;
  }

  function renderTabs(results) {
    const items = [["all", "All"], ...results.map((r) => [r.key, r.name])];
    $("tabs").innerHTML = items.map(([k, n]) => `<button type="button" data-view="${k}" aria-pressed="${k === view}">${esc(n)}</button>`).join("");
  }

  function applyHighlight() {
    document.querySelectorAll("[data-pid]").forEach((el) => {
      const pid = el.dataset.pid;
      if (el.classList.contains("seg")) {
        el.classList.toggle("hl", hlPid !== null && pid === hlPid);
        el.classList.toggle("dim", hlPid !== null && pid !== hlPid);
      } else el.classList.toggle("hl", hlPid !== null && pid === hlPid);
    });
  }

  function update() {
    const v = S.validateInputs(processes, quantum);
    renderErrors(v);
    if (!v.valid) return;
    const results = S.simulateAll(processes, quantum);
    renderSummary(results);
    renderChart(results);
    renderTabs(results);
    $("algos").innerHTML = results.filter((r) => view === "all" || r.key === view).map(algoHtml).join("");
    applyHighlight();
  }

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "quantum") { quantum = parse(t.value); update(); }
    else if (t.dataset.f) {
      processes.find((p) => p.id === Number(t.dataset.id))[t.dataset.f] = parse(t.value);
      update();
    }
  });

  document.addEventListener("click", (e) => {
    const t = e.target;
    if (t.id === "add") {
      processes.push({ id: processes.reduce((m, p) => Math.max(m, p.id), 0) + 1, arrivalTime: 0, burstTime: 1, priority: 1 });
      renderInputs(); update();
      $("inputs").querySelector("tbody tr:last-child input").focus();
    } else if (t.id === "reset") {
      processes = clone(S.DEFAULT_PROCESSES); quantum = S.DEFAULT_QUANTUM; view = "all";
      $("quantum").value = quantum; renderInputs(); update();
    } else if (t.dataset.del) {
      const i = processes.findIndex((p) => p.id === Number(t.dataset.del));
      processes.splice(i, 1);
      renderInputs(); update();
      // the clicked button is gone, so hand focus to its neighbour
      const next = document.querySelectorAll(".del");
      (next[Math.min(i, next.length - 1)] || $("add")).focus();
    } else if (t.dataset.view) {
      view = t.dataset.view; update();
      // update() rebuilds these buttons, which would otherwise drop keyboard focus
      document.querySelector(`[data-view="${view}"]`).focus();
    }
  });

  const tip = $("tip");
  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest("[data-pid]");
    hlPid = el && el.dataset.pid ? el.dataset.pid : null;
    applyHighlight();
    const seg = e.target.closest(".seg");
    if (seg) { tip.textContent = seg.dataset.tip; tip.hidden = false; } else tip.hidden = true;
  });
  document.addEventListener("mousemove", (e) => { tip.style.left = e.clientX + 12 + "px"; tip.style.top = e.clientY + 14 + "px"; });

  renderInputs();
  update();
})();
