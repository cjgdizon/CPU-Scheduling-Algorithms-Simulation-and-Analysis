# CPU Scheduling Algorithms Simulation and Analysis

Interactive web simulator for four CPU scheduling algorithms:

- First-Come, First-Served (FCFS)
- Non-Preemptive Shortest Job First (SJF)
- Preemptive Priority (higher number = higher priority)
- Round Robin (configurable time quantum, default 4 ms)

## Usage

Open `index.html` in any browser. Edit arrival times, burst times, priorities, or the time quantum to update the Gantt charts, per-process tables, and comparison chart.

## Tests

```sh
node --test scheduler.test.js
```
