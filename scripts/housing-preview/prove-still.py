#!/usr/bin/env python3
"""Validate or render trusted local house proofs produced by write-renders.mjs."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import math
from pathlib import Path
import subprocess

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("root", type=Path)
p.add_argument("--blender", default="blender")
p.add_argument("--parallel", type=int, default=2)
p.add_argument("--threads", type=int, default=3)
p.add_argument("--scale", type=float, default=0.25)
p.add_argument("--samples", type=int, default=24)
p.add_argument("--render", action="store_true")
p.add_argument("--allow-version", action="store_true", help="local proof only, not production")
args = p.parse_args()
root = args.root.resolve()
runner = Path(__file__).resolve().parents[1] / "render4k" / "render_job.py"
jobs = sorted(root.glob("*/*/render-job.json"))
if not jobs or args.scale <= 0 or args.scale > 1 or min(args.parallel, args.threads, args.samples) < 1:
    raise SystemExit("No complete jobs, or invalid render settings.")

def prove(path):
    work = path.parent
    job = json.loads(path.read_text())
    if job["cameras"][0]["resolution"] != [3840, 2160]:
        raise RuntimeError(f"{path}: not a native UHD recipe")
    if sha256((work / "scene.glb").read_bytes()).hexdigest() != job["glb"]["sha256"]:
        raise RuntimeError(f"{path}: changed scene bytes")
    flags = [] if args.render else ["--check-only"]
    if args.allow_version:
        flags.append("--allow-version")
    with (work / "blender.log").open("w") as log:
        subprocess.run([
            args.blender, "--background", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
            "--python", str(runner), "--", str(path), "--scale", str(args.scale), "--samples", str(args.samples),
            "--threads", str(args.threads), *flags,
        ], stdout=log, stderr=subprocess.STDOUT, check=True)
    report = json.loads((work / "render-report.json").read_text())
    parity = report["live_view_camera_parity"]["live-view"]
    if not report["checks_passed"] or parity["points"] < 4 or parity["worst_error_px"] > 2:
        raise RuntimeError(f"{path}: camera/geometry check failed")
    if args.render:
        image = report["images"]["live-view"]
        expected = tuple(max(16, round(v * args.scale)) for v in (3840, 2160))
        if (image["width"], image["height"]) != expected or not (work / image["file"]).is_file():
            raise RuntimeError(f"{path}: missing or wrong-size pixel output")
    print(f"{work.relative_to(root)}: {parity['points']} anchors, max {parity['worst_error_px']} px", flush=True)

with ThreadPoolExecutor(max_workers=args.parallel) as pool:
    list(pool.map(prove, jobs))
