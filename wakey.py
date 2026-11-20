#!/usr/bin/env python3
"""Wakey CLI: keep a laptop awake from the terminal, even when no browser tab is visible.

Examples:
    wakey.py                      # awake until Ctrl+C
    wakey.py --for 90m            # awake for 90 minutes (also: 2h, 45s, 1h30m, or plain minutes)
    wakey.py --until 17:30        # awake until 5:30 pm
    wakey.py --while-pid 4242     # awake while process 4242 runs (a download, a render...)
    wakey.py -- ./long_build.sh   # run a command and stay awake until it finishes
    wakey.py --battery-guard 20   # give up when on battery and at or below 20%
    wakey.py --system-only        # let the display sleep but keep the machine running

No third-party dependencies. macOS uses `caffeinate`, Linux uses `systemd-inhibit`,
Windows uses SetThreadExecutionState.
"""
from __future__ import annotations

import argparse
import datetime as dt
import os
import platform
import re
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

POLL_SECONDS = 1


def parse_duration(text: str) -> int:
    """Return seconds for strings like '90', '90m', '2h', '1h30m', '45s'. Bare numbers are minutes."""
    if text.isdigit():
        return int(text) * 60
    parts = re.fullmatch(r"(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?", text.strip().lower())
    if not parts or not any(parts.groups()):
        raise argparse.ArgumentTypeError(f"can't understand duration {text!r}")
    h, m, s = (int(g or 0) for g in parts.groups())
    return h * 3600 + m * 60 + s


def parse_until(text: str) -> float:
    try:
        target = dt.datetime.strptime(text, "%H:%M").time()
    except ValueError as exc:
        raise argparse.ArgumentTypeError("use 24h HH:MM, e.g. 17:30") from exc
    now = dt.datetime.now()
    end = dt.datetime.combine(now.date(), target)
    if end <= now:
        end += dt.timedelta(days=1)
    return end.timestamp()


def pid_alive(pid: int) -> bool:
    if platform.system() == "Windows":
        out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}"], capture_output=True, text=True).stdout
        return str(pid) in out
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def battery_status() -> tuple[int, bool] | None:
    """Return (percent, on_ac_power), or None when there is no battery or it can't be read."""
    system = platform.system()
    try:
        if system == "Darwin":
            out = subprocess.run(["pmset", "-g", "batt"], capture_output=True, text=True).stdout
            pct = re.search(r"(\d+)%", out)
            return (int(pct.group(1)), "AC Power" in out) if pct else None
        if system == "Linux":
            for supply in Path("/sys/class/power_supply").glob("BAT*"):
                pct = int((supply / "capacity").read_text().strip())
                status = (supply / "status").read_text().strip()
                return pct, status != "Discharging"
            return None
        if system == "Windows":
            import ctypes

            class SystemPowerStatus(ctypes.Structure):
                _fields_ = [("ACLineStatus", ctypes.c_byte), ("BatteryFlag", ctypes.c_byte),
                            ("BatteryLifePercent", ctypes.c_byte), ("SystemStatusFlag", ctypes.c_byte),
                            ("BatteryLifeTime", ctypes.c_ulong), ("BatteryFullLifeTime", ctypes.c_ulong)]

            status = SystemPowerStatus()
            ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(status))
            if status.BatteryFlag & 128 or status.BatteryLifePercent == -1:  # no battery
                return None
            return status.BatteryLifePercent, status.ACLineStatus == 1
    except (OSError, ValueError):
        return None
    return None


class Inhibitor:
    """Hold an OS-level 'don't sleep' assertion until release() is called."""

    def __init__(self, keep_display: bool):
        self.keep_display = keep_display
        self.proc: subprocess.Popen | None = None
        self.system = platform.system()

    def acquire(self) -> None:
        if self.system == "Darwin":
            flags = ["-i", "-m"] + (["-d"] if self.keep_display else [])
            self.proc = subprocess.Popen(["caffeinate", *flags])
        elif self.system == "Linux":
            if not shutil.which("systemd-inhibit"):
                sys.exit("systemd-inhibit not found; install systemd or use your desktop's caffeine extension.")
            what = "idle:sleep" if self.keep_display else "sleep"
            self.proc = subprocess.Popen(
                ["systemd-inhibit", f"--what={what}", "--who=wakey", "--why=Keeping awake", "--mode=block",
                 "sleep", "infinity"])
        elif self.system == "Windows":
            import ctypes
            es_continuous, es_system, es_display = 0x80000000, 0x00000001, 0x00000002
            flags = es_continuous | es_system | (es_display if self.keep_display else 0)
            ctypes.windll.kernel32.SetThreadExecutionState(flags)
        else:
            sys.exit(f"Unsupported platform: {self.system}")

    def release(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        if self.system == "Windows":
            import ctypes
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000)


def fmt(seconds: float) -> str:
    seconds = max(0, int(seconds))
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    when = parser.add_mutually_exclusive_group()
    when.add_argument("--for", dest="duration", type=parse_duration, help="how long, e.g. 30, 90m, 2h, 1h30m")
    when.add_argument("--until", type=parse_until, help="clock time HH:MM (24h)")
    parser.add_argument("--while-pid", type=int, help="stay awake while this process is running")
    parser.add_argument("--battery-guard", type=int, metavar="PCT",
                        help="stop when on battery and charge is at or below PCT")
    parser.add_argument("--system-only", action="store_true", help="allow the display to sleep")
    parser.add_argument("--quiet", "-q", action="store_true", help="no live status line")
    parser.add_argument("command", nargs=argparse.REMAINDER, help="-- command to run while staying awake")
    args = parser.parse_args()

    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    end_at = time.time() + args.duration if args.duration else args.until
    if args.while_pid and not pid_alive(args.while_pid):
        print(f"Process {args.while_pid} is not running.", file=sys.stderr)
        return 1

    inhibitor = Inhibitor(keep_display=not args.system_only)
    inhibitor.acquire()
    child = subprocess.Popen(command) if command else None
    started = time.time()
    reason = "stopped"
    exit_code = 0

    def on_signal(*_):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, on_signal)

    try:
        while True:
            now = time.time()
            if end_at and now >= end_at:
                reason = "time is up"
                break
            if args.while_pid and not pid_alive(args.while_pid):
                reason = f"process {args.while_pid} finished"
                break
            if child and child.poll() is not None:
                exit_code = child.returncode
                reason = f"command exited with code {exit_code}"
                break
            if args.battery_guard is not None:
                batt = battery_status()
                if batt and not batt[1] and batt[0] <= args.battery_guard:
                    reason = f"battery at {batt[0]}%"
                    break
            if not args.quiet and not child:
                status = f"{fmt(end_at - now)} left" if end_at else f"{fmt(now - started)} awake"
                print(f"\r☕ Wakey: {status}  (Ctrl+C to stop) ", end="", flush=True)
            time.sleep(POLL_SECONDS)
    except KeyboardInterrupt:
        reason = "stopped by you"
        if child and child.poll() is None:
            child.terminate()
    finally:
        inhibitor.release()

    if not args.quiet:
        print(f"\n\U0001F634 Sleep allowed again: {reason} after {fmt(time.time() - started)}.")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
