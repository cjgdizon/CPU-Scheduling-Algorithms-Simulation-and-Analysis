const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("./scheduler.js");

const P = S.DEFAULT_PROCESSES;
const cts = (r) => r.rows.map((x) => x.completionTime);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

const expected = {
  FCFS: [S.simulateFCFS(P), [6, 8, 9, 16, 21, 24, 28, 33, 40, 42], 12.2, 8.0],
  SJF: [S.simulateSJF(P), [6, 9, 7, 16, 30, 19, 25, 35, 42, 21], 10.5, 6.3],
  Priority: [S.simulatePreemptivePriority(P), [7, 9, 6, 16, 26, 36, 40, 21, 33, 42], 13.1, 8.9],
  RR: [S.simulateRoundRobin(P, 4), [8, 6, 9, 23, 36, 20, 27, 39, 42, 38], 14.3, 10.1],
};

for (const [name, [res, ct, tat, wt]] of Object.entries(expected)) {
  test(`${name} default dataset`, () => {
    assert.deepEqual(cts(res), ct);
    near(res.avgTurnaroundTime, tat);
    near(res.avgWaitingTime, wt);
    res.rows.forEach((r) => {
      assert.equal(r.turnaroundTime, r.completionTime - r.arrivalTime);
      assert.equal(r.waitingTime, r.turnaroundTime - r.burstTime);
    });
  });
  test(`${name} timeline is contiguous and totals 42`, () => {
    assert.equal(res.totalTime, 42);
    assert.equal(res.timeline[0].start, 0);
    res.timeline.forEach((s, i) => i && assert.equal(s.start, res.timeline[i - 1].end));
    const busy = res.timeline.filter((s) => s.pid !== null).reduce((a, s) => a + s.end - s.start, 0);
    assert.equal(busy, 42);
  });
}

test("idle gaps at start and middle", () => {
  const ps = [
    { id: 1, arrivalTime: 2, burstTime: 2, priority: 1 },
    { id: 2, arrivalTime: 10, burstTime: 3, priority: 1 },
  ];
  for (const r of S.simulateAll(ps, 4)) {
    assert.deepEqual(r.timeline.map((s) => s.pid), [null, 1, null, 2], r.name);
    assert.equal(r.totalTime, 13);
  }
});

test("equal priority does not preempt", () => {
  const ps = [
    { id: 1, arrivalTime: 0, burstTime: 5, priority: 2 },
    { id: 2, arrivalTime: 1, burstTime: 1, priority: 2 },
    { id: 3, arrivalTime: 2, burstTime: 1, priority: 3 },
  ];
  const r = S.simulatePreemptivePriority(ps);
  assert.deepEqual(r.timeline.map((s) => s.pid), [1, 3, 1, 2]);
});

test("round robin quantum 2 and unsorted input", () => {
  const ps = [
    { id: 2, arrivalTime: 1, burstTime: 3, priority: 1 },
    { id: 1, arrivalTime: 0, burstTime: 5, priority: 1 },
  ];
  const r = S.simulateRoundRobin(ps, 2);
  assert.deepEqual(r.rows.map((x) => x.id), [2, 1]);
  assert.deepEqual(r.timeline.map((s) => [s.pid, s.start, s.end]), [[1, 0, 2], [2, 2, 4], [1, 4, 6], [2, 6, 7], [1, 7, 8]]);
});

test("validateInputs", () => {
  assert.equal(S.validateInputs(P, 4).valid, true);
  assert.equal(S.validateInputs([], 4).valid, false);
  assert.equal(S.validateInputs(P, 0).valid, false);
  assert.equal(S.validateInputs([{ id: 1, arrivalTime: -1, burstTime: 0, priority: NaN }], 4).errors.length, 3);
});
