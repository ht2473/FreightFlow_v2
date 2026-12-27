#!/usr/bin/env python3
"""Сводка по памяти и запросам Valhalla за последние полные пять минут."""

import json
import re
import subprocess
import time
from datetime import datetime, timezone
from math import ceil
from pathlib import Path
from statistics import median

MIB = 1024**2
WINDOW = 300
CONTAINER = "freightflow-routing-1"


def memory(container_id):
    cg = Path("/sys/fs/cgroup/system.slice") / f"docker-{container_id}.scope"
    host = {k.rstrip(":"): int(v) for k, v, *_ in map(str.split, Path("/proc/meminfo").read_text().splitlines())}
    vm = dict(map(str.split, Path("/proc/vmstat").read_text().splitlines()))
    events = dict(map(str.split, (cg / "memory.events").read_text().splitlines()))
    return {
        "available_mib": host["MemAvailable"] // 1024,
        "swap_mib": (host["SwapTotal"] - host["SwapFree"]) // 1024,
        "swap_in_pages": int(vm["pswpin"]),
        "swap_out_pages": int(vm["pswpout"]),
        "routing_mib": int((cg / "memory.current").read_text()) // MIB,
        "routing_swap_mib": int((cg / "memory.swap.current").read_text()) // MIB,
        "routing_oom_kill": int(events["oom_kill"]),
    }


def timings(lines, end):
    # Valhalla 3.9 пишет начало и ответ отдельными строками с общим номером запроса.
    pending = {}
    durations = {"route": [], "sources_to_targets": []}
    errors = 0
    for line in lines:
        fields = line.split()
        if len(fields) < 5 or not fields[0].isdigit():
            continue
        key, day, clock, action, path = fields[:5]
        try:
            at = datetime.strptime(day + clock, "%Y/%m/%d%H:%M:%S.%f").replace(tzinfo=timezone.utc).timestamp()
        except ValueError:
            continue
        if action in ("GET", "POST"):
            method = path.partition("?")[0].lstrip("/")
            if method in durations:
                pending[key] = method, at
        elif action.isdigit() and key in pending:
            method, start = pending.pop(key)
            if end - WINDOW <= at < end and start <= at:
                if 200 <= int(action) < 300:
                    durations[method].append((at - start) * 1000)
                else:
                    errors += 1
    result = {"errors": errors}
    for method, values in durations.items():
        result[method] = len(values)
        if values:
            values.sort()
            result[method + "_median_ms"] = round(median(values), 1)
            result[method + "_p95_ms"] = round(values[ceil(len(values) * 0.95) - 1], 1)
    return result


def main():
    end = int(time.time()) // WINDOW * WINDOW
    info = subprocess.check_output(
        ["docker", "inspect", "--format", "{{.Id}} {{.State.Health.Status}}", CONTAINER], text=True
    )
    container_id, health = info.split()
    if not re.fullmatch("[a-f0-9]{64}", container_id):
        raise ValueError("Не удалось определить контейнер Valhalla")
    metrics = {"until": end, "health": health, **memory(container_id)}
    # Захватываем начало запросов на границе интервалов. В журнал попадают только итоги.
    args = ["docker", "logs", "--since", str(end - WINDOW - 60), "--until", str(end), container_id]
    with subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace") as logs:
        metrics.update(timings(logs.stdout, end))
        if logs.wait():
            raise RuntimeError("Не удалось прочитать журнал Valhalla")
    print(json.dumps(metrics))


if __name__ == "__main__":
    main()
