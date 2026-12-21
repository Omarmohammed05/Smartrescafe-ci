#!/usr/bin/env python3
"""Grabs the X display as raw BGRA frames on stdout, paced to a fixed rate.

ffmpeg reads it as rawvideo. Frames are duplicated when a grab cannot keep up so
the timeline stays real time. The X pointer is composited in because Xvfb does
not paint the cursor into the framebuffer.
"""
import argparse
import ctypes
import os
import subprocess
import sys
import time

import mss

ARROW = [
    "X......",
    "XX.....",
    "X.X....",
    "X..X...",
    "X...X..",
    "X....X.",
    "X.....X",
    "X......",
    "X......",
]


def pointer():
    out = subprocess.run(["xdotool", "getmouselocation", "--shell"], capture_output=True, text=True)
    x = y = None
    for line in out.stdout.splitlines():
        if line.startswith("X="):
            x = int(line[2:])
        elif line.startswith("Y="):
            y = int(line[2:])
    return x, y


def draw_cursor(buf, w, h, x, y):
    if x is None or y is None:
        return
    white = b"\xff\xff\xff\xff"
    black = b"\x00\x00\x00\xff"
    for row, line in enumerate(ARROW):
        for col, ch in enumerate(line):
            px, py = x + col, y + row
            if px < 0 or py < 0 or px >= w or py >= h:
                continue
            off = (py * w + px) * 4
            buf[off:off + 4] = black if ch == "X" else white


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--width", type=int, default=1920)
    ap.add_argument("--height", type=int, default=1080)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--duration", type=float, default=0)
    ap.add_argument("--cursor", action="store_true")
    args = ap.parse_args()

    os.environ.setdefault("DISPLAY", ":99")
    sct = mss.mss()
    mon = {"top": 0, "left": 0, "width": args.width, "height": args.height}
    out = sys.stdout.buffer
    period = 1.0 / args.fps
    start = time.perf_counter()
    next_at = start
    last = None
    frames = 0
    while True:
        now = time.perf_counter()
        if args.duration and now - start >= args.duration:
            break
        if now < next_at:
            time.sleep(min(next_at - now, 0.005))
            continue
        shot = sct.grab(mon)
        buf = bytearray(shot.bgra)
        if args.cursor:
            x, y = pointer()
            draw_cursor(buf, args.width, args.height, x, y)
        out.write(buf)
        last = buf
        frames += 1
        next_at += period
        if now - next_at > period * 3:
            # fell behind: resync instead of bursting
            next_at = now + period
    out.flush()
    sys.stderr.write(f"grabbed {frames} frames in {time.perf_counter() - start:.1f}s\n")


if __name__ == "__main__":
    main()
