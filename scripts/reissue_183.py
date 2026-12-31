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
    for attempt in range(4):
        try:
            return json.loads(subprocess.check_output(["gh", "api", f"repos/{REPO}/{resource}", *args]))
        except subprocess.CalledProcessError:
            if args or attempt == 3:
                raise
            time.sleep(2 ** attempt)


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


PREFIX = "candidate-4cf991b-"
PREVIOUS = "original-2757256-"


def verify_archive():
    run = api("actions/runs/52920224817")
    assert run["conclusion"] == "success" and run["head_sha"] == "14e7b1eb33922acd369c11cf821eee09b0429ced"
    archive = api("actions/artifacts/18312180022")
    assert not archive["expired"] and archive["workflow_run"]["id"] == run["id"]
    assert archive["digest"] == "sha256:3af30ab595f92bd255a370a67815e34626072294d88a7ddbad69e573c1fd5acd"


def check_portraits(root):
    import tarfile
    import tempfile
    import zipfile

    checks = {
        "Resources/AilisR12/model/Ailis.moc3": "5cc2e126d4fce92af2167d0040a122a34d83cbadf3f8709b9b5a66da588a8610",
        "assets/r12-headband-": "9188a2e9a8a25bb8ee5c5b2b2667f5a5cda28900756c915c0600b030ea8fda48",
        "assets/r12-hair-bow-": "d0950416127c2e6f31e33670f1a167d52a43c19c05482c7174fffcae176b4e63",
    }
    def wanted(name):
        return "/app.asar.unpacked/dist/" in "/" + name and any("/dist/" + key in name for key in checks)

    def check(package, entries):
        for needle, expected in checks.items():
            hashes = [h for name, h in entries.items() if "/dist/" + needle in name]
            assert hashes == [expected], (package.name, needle, hashes)
        print("Verified Live2D model, headband and bows:", package.name, flush=True)

    for arch in ["arm64", "x64"]:
        package = root / f"AILIS-1.8.3-mac-{arch}.zip"
        with zipfile.ZipFile(package) as zf:
            check(package, {n: hashlib.sha256(zf.read(n)).hexdigest() for n in zf.namelist() if wanted(n)})

    package = root / "AILIS-1.8.3-linux-x64.tar.gz"
    with tarfile.open(package, "r|gz") as tf:
        check(package, {e.name: hashlib.sha256(tf.extractfile(e).read()).hexdigest()
                        for e in tf if e.isfile() and wanted(e.name)})

    for edition in ["Setup", "Portable"]:
        package = root / f"AILIS-{edition}-1.8.3-win-x64.exe"
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run(["7z", "e", "-y", "-bd", "-o" + tmp, str(package), "-r", "app-64.7z"],
                           check=True, stdout=subprocess.DEVNULL)
            inner = Path(tmp) / "app-64.7z"
            assert inner.is_file(), package.name
            subprocess.run(["7z", "x", "-y", "-bd", "-o" + tmp, str(inner),
                            *["resources/app.asar.unpacked/dist/" + k + "*" for k in checks]],
                           check=True, stdout=subprocess.DEVNULL)
            check(package, {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
                            for p in Path(tmp).rglob("*") if p.is_file() and wanted(str(p))})


def identity(asset):
    return {k: asset[k] for k in ("size", "digest")}


def rename(asset_id, before, after):
    route = f"releases/assets/{asset_id}"
    for attempt in range(4):
        try:
            if attempt:
                current = api(route)["name"]
                if current == after:
                    return
                assert current == before, current
            assert api(route, "-X", "PATCH", "-f", "name=" + after)["name"] == after
            return
        except subprocess.CalledProcessError:
            time.sleep(2 ** attempt)
    raise RuntimeError(after)


def exchange(stage, expected, original_release):
    check_portraits(stage)
    verify_archive()
    release = original()
    assert release["body"] == original_release["body"]
    originals = {a["name"]: a for a in release["assets"]}
    assert len(expected) == 33 and set(expected) == set(originals)
    by_name = lambda: {a["name"]: a for a in api(RELEASE)["assets"]}
    incoming = {}
    swapped = []
    try:
        for name, info in sorted(expected.items(), key=lambda item: -item[1]["size"]):
            candidate = PREFIX + name
            path = stage.parent / candidate
            path.hardlink_to(stage / name)
            for attempt in range(3):
                result = subprocess.run(["gh", "release", "upload", TAG, str(path), "--repo", REPO])
                entry = by_name().get(candidate)
                if entry or result.returncode == 0:
                    break
                time.sleep(5)
            assert entry and identity(entry) == info, name
            incoming[name] = entry
            print("Staged", name, flush=True)
        current = by_name()
        assert len(current) == 66
        assert fingerprint([current[n] for n in originals]) == OLD_ASSETS
        assert all(identity(current[PREFIX+n]) == expected[n] for n in expected)
        assert api("git/ref/tags/" + TAG)["object"]["sha"] == OLD
        assert api(RELEASE)["body"] == original_release["body"]
        # Keep every original asset until the new tag, notes and manifest have been checked.
        for name in sorted(expected, key=lambda n: (n.startswith("latest"), n.startswith("SHA"), n)):
            rename(originals[name]["id"], name, PREVIOUS + name)
            swapped.append(name)
            rename(incoming[name]["id"], PREFIX + name, name)
        current = by_name()
        assert len(current) == 66 and all(identity(current[n]) == expected[n] for n in expected)
        assert all(current[PREVIOUS+n]["id"] == originals[n]["id"] for n in originals)
    except BaseException:
        print("Reverting only assets belonging to this attempted reissue", flush=True)
        for name in reversed(swapped):
            item = api(f"releases/assets/{incoming[name]['id']}")
            if item["name"] == name:
                rename(item["id"], name, PREFIX + name)
            rename(originals[name]["id"], PREVIOUS + name, name)
        current = by_name()
        assert fingerprint([current[n] for n in originals]) == OLD_ASSETS
        for name in expected:
            candidate = current.get(PREFIX + name)
            if candidate and identity(candidate) == expected[name]:
                subprocess.run(["gh", "api", "-X", "DELETE",
                                f"repos/{REPO}/releases/assets/{candidate['id']}"], check=True)
        raise
    print("All 33 current downloads verified. Originals preserved pending finalization.", flush=True)


if __name__ == "__main__":
    backup()
