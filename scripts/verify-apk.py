#!/usr/bin/env python3
"""Verify the built APK before replacing the existing downloadable artifact."""
import argparse
import hashlib
import json
import re
import struct
import subprocess
import sys
import zipfile
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run_tool(tool, *args):
    result = subprocess.run([str(tool), *map(str, args)], capture_output=True, text=True)
    return result.returncode, result.stdout + result.stderr


def signing_block_present(data):
    eocd = data.rfind(b"PK\x05\x06", max(0, len(data) - 65557))
    require(eocd >= 0, "APK ZIP end record is missing")
    central_directory = struct.unpack_from("<I", data, eocd + 16)[0]
    return data[max(0, central_directory - 16):central_directory] == b"APK Sig Block 42"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apk", type=Path, required=True)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--sdk-root", type=Path, required=True)
    parser.add_argument("--build-tools", default="35.0.0")
    parser.add_argument("--unsigned", action="store_true", help="Require an unsigned, non-installable build")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    root = args.root.resolve()
    baseline = json.loads((root / "android/release-baseline.json").read_text())
    gradle = (root / "android/app/build.gradle").read_text()
    expected_code = int(re.search(r"def appVersionCode = (\d+)", gradle)[1])
    expected_name = re.search(r"def appVersionName = '([^']+)'", gradle)[1]
    build_tools = args.sdk_root / "build-tools" / args.build_tools
    data = args.apk.read_bytes()

    code, badging = run_tool(build_tools / "aapt", "dump", "badging", args.apk)
    require(code == 0, "aapt could not parse the Android manifest")
    package = re.search(r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", badging)
    require(package is not None, "Missing APK package/version metadata")
    app_id, version_code, version_name = package.groups()
    require(app_id == baseline["application_id"], "Application ID changed")
    require(int(version_code) == expected_code > baseline["version_code"], "Version code does not match the newer source version")
    require(version_name == expected_name, "Version name does not match the source")
    require("sdkVersion:'26'" in badging, "Minimum Android version changed")
    require("targetSdkVersion:'34'" in badging, "Target Android version changed")
    require("launchable-activity: name='io.github.fnskd.harukana.MainActivity'" in badging, "Launcher activity changed")

    expected = {}
    for pattern in ("*.html", "*.js", "*.css", "manifest.json", "icons/**/*", "audio/**/*"):
        for path in root.glob(pattern):
            if path.is_file() and path.name != "sw.js":
                expected[path.relative_to(root).as_posix()] = path
    with zipfile.ZipFile(args.apk) as archive:
        require(archive.testzip() is None, "An APK ZIP member failed its CRC check")
        names = archive.namelist()
        require(len(names) == len(set(names)), "Duplicate APK ZIP members")
        require({"AndroidManifest.xml", "classes.dex", "resources.arsc"}.issubset(names), "APK lacks compiled application entries")
        actual = {name.removeprefix("assets/www/"): name for name in names if name.startswith("assets/www/") and not name.endswith("/")}
        require(set(actual) == set(expected), "APK web assets differ from source: " + str(sorted(set(actual) ^ set(expected))))
        for relative, path in expected.items():
            require(archive.read(actual[relative]) == path.read_bytes(), "Bundled asset bytes differ: " + relative)
        mp3 = [name for name in names if name.lower().endswith(".mp3")]
        require(len(mp3) == 547 and all(name.startswith("assets/www/audio/") for name in mp3), "Unexpected audio files in APK")
        require(not any(name.lower().endswith((".jks", ".keystore", ".p12", ".pem")) or "/recordings/" in name for name in names), "Private material in APK")
        html = archive.read("assets/www/index.html").decode()
        require(not re.search(r"<audio\b[^>]*\bsrc\s*=", html, re.I), "Personal audio is embedded in the HTML")
        v1_signatures = [name for name in names if re.match(r"META-INF/[^/]+\.(RSA|DSA|EC|SF)$", name, re.I)]

    signature_code, signature_output = run_tool(build_tools / "apksigner", "verify", "--verbose", "--print-certs", args.apk)
    certs = re.findall(r"Signer #\d+ certificate SHA-256 digest: ([0-9a-f]+)", signature_output)
    if args.unsigned:
        require(signature_code != 0 and not certs and not v1_signatures and not signing_block_present(data), "Expected a fully unsigned APK")
    else:
        require(signature_code == 0, "APK signature verification failed")
        require(certs == [baseline["signer_certificate_sha256"]], "Signing certificate differs from the original v7 APK; existing APK was not replaced")
    align_code, _ = run_tool(build_tools / "zipalign", "-c", "-P", "16", "4", args.apk)
    require(align_code == 0, "APK alignment verification failed")

    result = {
        "artifact": args.apk.name,
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "package": app_id,
        "version_code": int(version_code),
        "version_name": version_name,
        "min_sdk": 26,
        "target_sdk": 34,
        "signature_status": "unsigned" if args.unsigned else "verified_original_certificate",
        "installable": not args.unsigned,
        "expected_signer_certificate_sha256": baseline["signer_certificate_sha256"],
        "actual_signer_certificates_sha256": certs,
        "web_assets_verified": len(expected),
        "original_mp3_files": len(mp3),
        "private_recordings_embedded": False,
        "alignment_verified": True,
        "zip_integrity_verified": True,
        "device_installation_tested": False,
    }
    rendered = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(rendered)
    print(rendered, end="")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, zipfile.BadZipFile) as error:
        print("APK verification failed: " + str(error), file=sys.stderr)
        sys.exit(1)
