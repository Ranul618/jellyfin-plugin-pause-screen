"""Adds a release to manifest.json. Run by the Release workflow."""
import datetime
import hashlib
import json
import os
import pathlib
import sys

zip_path = pathlib.Path(sys.argv[1])
version = os.environ["VERSION"]
repo = os.environ["GITHUB_REPOSITORY"]
meta = json.loads(pathlib.Path("meta.json").read_text(encoding="utf-8"))
manifest_path = pathlib.Path("manifest.json")

if manifest_path.exists():
    plugin = json.loads(manifest_path.read_text(encoding="utf-8"))[0]
else:
    plugin = {key: meta[key] for key in ("guid", "name", "description", "overview", "category")}
    plugin["owner"] = repo.split("/")[0]
    plugin["versions"] = []

major, minor = os.environ["JELLYFIN"].split(".")[:2]
release = {
    "version": version,
    "changelog": os.environ["CHANGELOG"],
    "targetAbi": f"{major}.{minor}.0.0",
    "sourceUrl": f"https://github.com/{repo}/releases/download/v{version}/{zip_path.name}",
    "checksum": hashlib.md5(zip_path.read_bytes()).hexdigest(),
    "timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
}
branch = os.environ.get("GITHUB_REF_NAME", "main")
plugin["imageUrl"] = f"https://raw.githubusercontent.com/{repo}/{branch}/images/logo.png"
plugin["versions"] = [release] + [v for v in plugin["versions"] if v["version"] != version]
manifest_path.write_text(json.dumps([plugin], indent=2) + "\n", encoding="utf-8")
