"""macOS 앱 또는 Windows NSIS 설치 파일을 만든다. 저장소의 개발 데이터는 포함하지 않는다."""
from __future__ import annotations

import json
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

STUDIO = Path(__file__).resolve().parent
NATIVE = STUDIO / "src-tauri"
ROOT = STUDIO.parents[1]
OUT = ROOT / ".build" / "studio"
WINDOWS = sys.platform == "win32"
NPM = "npm.cmd" if WINDOWS else "npm"


def run(*args, cwd=STUDIO):
    subprocess.run(args, check=True, cwd=cwd)


def python_runtime(dst: Path):
    """독립 배포판과 플랫폼에 맞는 DuckDB 확장을 준비한다."""
    cache = ROOT / ".build"
    python = cache / "python"
    exe = python / ("python.exe" if WINDOWS else "bin/python3.12")
    if not exe.is_file():
        run("uv", "python", "install", "3.12")
        path = subprocess.check_output(
            ["uv", "python", "find", "--managed-python", "--no-project", "3.12"], text=True
        )
        base = Path(path.strip()).resolve().parent
        shutil.copytree(base if WINDOWS else base.parent, python, symlinks=not WINDOWS)
    run("uv", "pip", "install", "--break-system-packages", "--python", exe,
        "-r", ROOT / "desktop" / "requirements.txt")
    ext = cache / "duckdb_ext"
    run(exe, "-c", "import duckdb,sys; "
        "duckdb.connect(config={'extension_directory': sys.argv[1]}).execute('INSTALL ducklake; INSTALL sqlite')",
        ext)
    ignore = shutil.ignore_patterns("__pycache__", "*.pyc", "tests", "idlelib", "tkinter", "ensurepip")
    shutil.copytree(python, dst / "python", symlinks=not WINDOWS, ignore=ignore)
    shutil.copytree(ext, dst / "duckdb_ext")


def resources(dst: Path):
    app = dst / "app"
    ignore = shutil.ignore_patterns(".env*", ".user.yml", "__pycache__", ".DS_Store", "target", "logs", "dbt_packages")
    for directory in ("datamates", "ui", "examples/olist", "desktop/studio/dist"):
        shutil.copytree(ROOT / directory, app / directory, ignore=ignore)
    for name in ("__init__.py", "engine.py", "setup_home.py"):
        shutil.copy2(ROOT / "desktop" / name, app / "desktop" / name)
    python_runtime(dst)


def mac():
    run("cargo", "build", "--release", "--features", "custom-protocol", "--locked", cwd=NATIVE)
    target = Path(os.environ.get("CARGO_TARGET_DIR", NATIVE / "target"))
    config = json.loads((NATIVE / "tauri.conf.json").read_text(encoding="utf-8"))
    version = json.loads((STUDIO / "package.json").read_text(encoding="utf-8"))["version"]
    with tempfile.TemporaryDirectory(dir=OUT) as temp:
        bundle = Path(temp) / "datamates.app"
        contents = bundle / "Contents"
        res = contents / "Resources"
        resources(res / "runtime")
        (contents / "MacOS").mkdir()
        shutil.copy2(target / "release/datamates", contents / "MacOS/datamates")
        shutil.copy2(NATIVE / "icons/icon.icns", res / "icon.icns")
        (contents / "Info.plist").write_bytes(plistlib.dumps({
            "CFBundleIdentifier": config["identifier"], "CFBundleIconFile": "icon.icns",
            "CFBundleName": "datamates", "CFBundleExecutable": "datamates", "CFBundlePackageType": "APPL",
            "CFBundleVersion": version, "CFBundleShortVersionString": version, "CFBundleDevelopmentRegion": "ko",
            "NSHighResolutionCapable": True, "NSAppTransportSecurity": {"NSAllowsLocalNetworking": True},
            "LSMinimumSystemVersion": config["bundle"]["macOS"]["minimumSystemVersion"],
        }))
        run("codesign", "--force", "--sign", "-", bundle)
        run("codesign", "--verify", "--strict", bundle)
        result = OUT / bundle.name
        if result.exists():
            result.rename(Path(temp) / "previous.app")
        bundle.rename(result)
        print(result)


def windows():
    # 번들링할 때만 런타임을 등록한다. cargo check에는 Python 설치가 필요 없다.
    with tempfile.TemporaryDirectory(dir=OUT) as temp:
        runtime = Path(temp) / "runtime"
        resources(runtime)
        config = Path(temp) / "nsis.json"
        config.write_text(json.dumps({"bundle": {"resources": {runtime.as_posix(): "runtime/"}}}), encoding="utf-8")
        run(NPM, "run", "tauri", "--", "build", "--ci", "--bundles", "nsis", "--config", config, "--", "--locked")
    target = Path(os.environ.get("CARGO_TARGET_DIR", NATIVE / "target"))
    print(target / "release/bundle/nsis")


if __name__ == "__main__":
    if sys.platform not in ("win32", "darwin"):
        raise SystemExit("macOS 또는 Windows에서 실행하세요.")
    OUT.mkdir(parents=True, exist_ok=True)
    run(NPM, "ci")
    run(NPM, "run", "build")
    if WINDOWS:
        windows()
    else:
        mac()
