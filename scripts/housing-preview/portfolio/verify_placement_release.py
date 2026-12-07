"""Verify the current Middle Tennessee placed meshes and their images by SHA-256.

Use from the repository root. Pass --production to check the public asset host as
well as local files. This verifies release identity, not fit or live site grading.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import re
import time
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import urlopen


PORTFOLIO = Path("public/home-designs/middle-tennessee/placement")
OBLIQUE_MANIFEST = Path("src/features/site-plan/housing/portfolioObliqueReceipts.json")
PORTFOLIO_SLUGS = frozenset({
    "br01", "br02", "fr01", "fr02", "ga01", "ga02", "gh01", "gh02", "mj01", "mj02",
})
REVISION = re.compile(r"(?P<slug>[a-z]{2}[0-9]{2})-v(?P<version>[1-9][0-9]*)")
DIRECTIONS = frozenset({"front", "right", "back", "left"})


def release_receipts():
    obliques = json.loads(OBLIQUE_MANIFEST.read_text())
    elevations = json.loads((PORTFOLIO / "elevations/manifest.json").read_text())
    latest = {}
    for path in PORTFOLIO.glob("*.glb"):
        match = REVISION.fullmatch(path.stem)
        if match and match["slug"] in PORTFOLIO_SLUGS:
            slug, version = match["slug"], int(match["version"])
            latest[slug] = max(latest.get(slug, 0), version)
    if latest.keys() != PORTFOLIO_SLUGS:
        raise ValueError(f"Missing portfolio slugs: {sorted(PORTFOLIO_SLUGS - latest.keys())}")

    assets = {}
    for slug, version in sorted(latest.items()):
        stem = f"{slug}-v{version}"
        three_quarter = obliques[stem]
        ortho = elevations[stem]
        if three_quarter["meshSha256"] != ortho["meshSha256"]:
            raise ValueError(f"Differing model hashes for {stem}")
        if ortho["elevations"].keys() != DIRECTIONS:
            raise ValueError(f"Missing elevation directions for {stem}")
        assets[f"{stem}.glb"] = ortho["meshSha256"]
        assets[f"obliques/{stem}.webp"] = three_quarter["imageSha256"]
        for face, checksum in ortho["elevations"].items():
            assets[f"elevations/{stem}-{face}.webp"] = checksum
    return assets


def local_verify(assets):
    for path, expected in assets.items():
        if sha256((PORTFOLIO / path).read_bytes()).hexdigest() != expected:
            raise ValueError(f"Local asset hash mismatch: {path}")


def production_verify(assets, base, commit, attempts):
    url = urlsplit(base)
    if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise ValueError("Use an HTTPS production base without credentials or query parameters")
    if attempts < 1:
        raise ValueError("Production checks need at least one attempt")
    pending = dict(assets)
    for attempt in range(attempts):
        query = urlencode({"rev": commit, "check": time.time_ns()})

        def probe(path):
            try:
                with urlopen(f"{base.rstrip('/')}/{quote(path)}?{query}", timeout=16) as response:
                    return path, sha256(response.read()).hexdigest()
            except (OSError, ValueError):
                return path, None

        with ThreadPoolExecutor(max_workers=8) as pool:
            for path, actual in pool.map(probe, list(pending)):
                if actual == pending[path]:
                    del pending[path]
        print(f"{len(assets) - len(pending)}/{len(assets)} production assets matched", flush=True)
        if not pending:
            return
        if attempt + 1 < attempts:
            time.sleep(7)
    raise ValueError(f"Unverified production assets: {', '.join(pending)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--production", metavar="ASSET_BASE_URL")
    parser.add_argument("--commit", default="main")
    parser.add_argument("--attempts", type=int, default=5)
    options = parser.parse_args()
    expected_assets = release_receipts()
    local_verify(expected_assets)
    print(f"{len(expected_assets)}/{len(expected_assets)} local assets matched")
    if options.production:
        production_verify(expected_assets, options.production, options.commit, options.attempts)
