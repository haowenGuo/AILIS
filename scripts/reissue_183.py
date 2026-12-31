"""Operational guards for the requested in-place v1.8.3 Live2D reissue only."""
import hashlib
import json
from pathlib import Path
import subprocess
import time

REPO = "haowenGuo/AILIS"
TAG = "v1.8.3"
RELEASE = "releases/503569809"
OLD = "2757256c980127a6d2fe2ba88d29add29ec17c27"
NEW = "4cf991bcf383cab9167bdf68be46fe447a39cbe8"
RUN = 52919024860
OLD_ASSETS = "605bfa89147ff0612769cb033284eae52fe1e9760cddfe8f881778ed4a6dbf4d"


def api(resource, *args):
    return json.loads(subprocess.check_output(["gh", "api", f"repos/{REPO}/{resource}", *args]))


def fingerprint(assets):
    records = sorted(assets, key=lambda a: a["id"])
    summary = ";".join(f"{a['id']}:{a['name']}:{a['size']}:{a['digest']}" for a in records)
    return hashlib.sha256(summary.encode()).hexdigest()


def original():
    release = api(RELEASE)
    assert not release["draft"] and not release["immutable"] and release["tag_name"] == TAG
    assert release["target_commitish"] == OLD and api("git/ref/tags/" + TAG)["object"]["sha"] == OLD
    assert fingerprint(release["assets"]) == OLD_ASSETS
    return release


def backup():
    release = original()
    root = Path("original-183")
    root.mkdir()
    (root / "release.json").write_text(json.dumps(release, indent=2))
    for asset in release["assets"]:
        name = asset["name"]
        assert name == Path(name).name
        path = root / name
        for attempt in range(3):
            with path.open("wb") as out:
                result = subprocess.run(["gh", "api", f"repos/{REPO}/releases/assets/{asset['id']}",
                                         "-H", "Accept: application/octet-stream"], stdout=out)
            if result.returncode == 0 and path.stat().st_size == asset["size"]:
                with path.open("rb") as source:
                    if "sha256:" + hashlib.file_digest(source, "sha256").hexdigest() == asset["digest"]:
                        break
            time.sleep(3)
        else:
            raise RuntimeError(name)
        print("Archived", name, flush=True)
    original()
    print("Verified 33 originals", OLD_ASSETS)


if __name__ == "__main__":
    backup()
