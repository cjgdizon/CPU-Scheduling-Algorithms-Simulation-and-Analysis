(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Scheduler = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEFAULT_QUANTUM = 4;
  const DEFAULT_PROCESSES = [
    [0, 6, 2], [3, 2, 1], [5, 1, 3], [9, 7, 2], [10, 5, 2],
    [12, 3, 1], [14, 4, 1], [16, 5, 3], [17, 7, 2], [19, 2, 1],
  ].map(([arrivalTime, burstTime, priority], i) => ({ id: i + 1, arrivalTime, burstTime, priority }));

  const isNum = (v) => typeof v === "number" && Number.isFinite(v);

  function validateInputs(processes, quantum) {
    const errors = [];
    if (!Array.isArray(processes) || processes.length === 0) {
      errors.push("Add at least one process.");
    } else {
      processes.forEach((p) => {
        if (!isNum(p.arrivalTime) || p.arrivalTime < 0) errors.push(`P${p.id}: arrival time must be a number >= 0.`);
        if (!isNum(p.burstTime) || p.burstTime <= 0) errors.push(`P${p.id}: burst time must be a number > 0.`);
        if (!isNum(p.priority)) errors.push(`P${p.id}: priority must be a number.`);
      });
    }
    if (!isNum(quantum) || quantum <= 0) errors.push("Time quantum must be a number > 0.");
    return { valid: errors.length === 0, errors };
  }

  function pushSegment(timeline, pid, start, end) {
    if (end <= start) return;
    const last = timeline[timeline.length - 1];
    if (last && last.pid === pid && last.end === start) last.end = end;
    else timeline.push({ pid, start, end });
  }

  const byArrival = (a, b) => a.arrivalTime - b.arrivalTime || a.id - b.id;

  function buildResult(key, name, subtitle, processes, completion, timeline) {
    const rows = processes.map((p) => {
      const completionTime = completion.get(p.id);
      const turnaroundTime = completionTime - p.arrivalTime;
      return { ...p, completionTime, turnaroundTime, waitingTime: turnaroundTime - p.burstTime };
    });
    const n = rows.length;
    const totalTime = timeline.length ? timeline[timeline.length - 1].end : 0;
    const totalBurst = rows.reduce((s, r) => s + r.burstTime, 0);
    return {
      key, name, subtitle, rows, timeline, totalTime,
      avgTurnaroundTime: rows.reduce((s, r) => s + r.turnaroundTime, 0) / n,
      avgWaitingTime: rows.reduce((s, r) => s + r.waitingTime, 0) / n,
      cpuUtilization: totalTime ? (totalBurst / totalTime) * 100 : 0,
    };
  }

  function simulateFCFS(processes) {
    const timeline = [], completion = new Map();
    let t = 0;
    for (const p of [...processes].sort(byArrival)) {
      if (t < p.arrivalTime) { pushSegment(timeline, null, t, p.arrivalTime); t = p.arrivalTime; }
      pushSegment(timeline, p.id, t, t + p.burstTime);
      t += p.burstTime;
      completion.set(p.id, t);
    }
    return buildResult("fcfs", "FCFS", "First-come, first-served", processes, completion, timeline);
  }

  function simulateSJF(processes) {
    const timeline = [], completion = new Map();
    const pending = [...processes];
    let t = 0;
    while (pending.length) {
      const ready = pending.filter((p) => p.arrivalTime <= t);
      if (!ready.length) {
        const next = Math.min(...pending.map((p) => p.arrivalTime));
        pushSegment(timeline, null, t, next);
        t = next;
        continue;
      }
      const job = ready.reduce((a, b) =>
        (b.burstTime - a.burstTime || b.arrivalTime - a.arrivalTime || b.id - a.id) < 0 ? b : a);
      pushSegment(timeline, job.id, t, t + job.burstTime);
      t += job.burstTime;
      completion.set(job.id, t);
      pending.splice(pending.indexOf(job), 1);
    }
    return buildResult("sjf", "Non-Preemptive SJF", "Shortest job first, no preemption", processes, completion, timeline);
  }

  function simulatePreemptivePriority(processes) {
    const timeline = [], completion = new Map();
    const jobs = processes.map((p) => ({ ...p, remaining: p.burstTime }));
    let t = 0;
    while (jobs.some((j) => j.remaining > 0)) {
      const live = jobs.filter((j) => j.remaining > 0);
      const ready = live.filter((j) => j.arrivalTime <= t);
      if (!ready.length) {
        const next = Math.min(...live.map((j) => j.arrivalTime));
        pushSegment(timeline, null, t, next);
        t = next;
        continue;
      }
      const job = ready.reduce((a, b) =>
        (b.priority - a.priority || a.arrivalTime - b.arrivalTime || a.id - b.id) > 0 ? b : a);
      const arrivals = live.filter((j) => j.arrivalTime > t).map((j) => j.arrivalTime);
      const nextArrival = arrivals.length ? Math.min(...arrivals) : Infinity;
      const step = Math.min(job.remaining, nextArrival - t);
      pushSegment(timeline, job.id, t, t + step);
      t += step;
      job.remaining -= step;
      if (job.remaining === 0) completion.set(job.id, t);
    }
    return buildResult("priority", "Preemptive Priority", "Higher number = higher priority", processes, completion, timeline);
  }

  function simulateRoundRobin(processes, quantum = DEFAULT_QUANTUM) {
    const timeline = [], completion = new Map();
    const sorted = [...processes].sort(byArrival).map((p) => ({ ...p, remaining: p.burstTime }));
    const queue = [];
    let t = 0, next = 0, done = 0;
    const admit = () => { while (next < sorted.length && sorted[next].arrivalTime <= t) queue.push(sorted[next++]); };
    admit();
    while (done < sorted.length) {
      if (!queue.length) {
        pushSegment(timeline, null, t, sorted[next].arrivalTime);
        t = sorted[next].arrivalTime;
        admit();
      }
      const job = queue.shift();
      const slice = Math.min(quantum, job.remaining);
      pushSegment(timeline, job.id, t, t + slice);
      t += slice;
      job.remaining -= slice;
      admit();
      if (job.remaining > 0) queue.push(job);
      else { completion.set(job.id, t); done++; }
    }
    return buildResult("rr", "Round Robin", `Time quantum = ${quantum} ms`, processes, completion, timeline);
  }

  function simulateAll(processes, quantum = DEFAULT_QUANTUM) {
    return [
      simulateFCFS(processes),
      simulateSJF(processes),
      simulatePreemptivePriority(processes),
      simulateRoundRobin(processes, quantum),
    ];
  }

  return {
    DEFAULT_QUANTUM, DEFAULT_PROCESSES, validateInputs,
    simulateFCFS, simulateSJF, simulatePreemptivePriority, simulateRoundRobin, simulateAll,
  };
});
