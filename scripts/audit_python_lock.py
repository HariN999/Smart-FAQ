"""Audit exact production lock versions without resolving CPU wheel indexes."""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / "backend/requirements-linux-amd64.lock"


def main():
    pins = re.findall(r"^([A-Za-z0-9_.-]+)==([^\s\\]+)", LOCK.read_text(), re.M)
    if not pins or len({name.lower() for name, _ in pins}) != len(pins):
        raise SystemExit("Invalid or duplicate production lock entries")
    with tempfile.TemporaryDirectory() as directory:
        requirements = Path(directory) / "audit.txt"
        report = Path(directory) / "report.json"
        # PyPI advisory data uses the upstream version for the CPU wheel.
        requirements.write_text("".join(
            f"{name}=={version.removesuffix('+cpu') if name.lower() == 'torch' else version}\n"
            for name, version in pins
        ))
        print(f"Auditing {len(pins)} locked packages. Torch CPU uses upstream version advisories.", flush=True)
        result = subprocess.run([
            sys.executable, "-m", "pip_audit", "--strict", "--no-deps", "--disable-pip",
            "--format", "json", "--output", str(report), "-r", str(requirements),
        ])
        if not report.exists():
            raise SystemExit("Audit failed before producing a report")
        data = json.loads(report.read_text())
        dependencies = data["dependencies"]
        print(json.dumps(data, indent=2))
        if len(dependencies) != len(pins) or any(d.get("skip_reason") for d in dependencies):
            raise SystemExit("Incomplete dependency audit; investigate skipped packages")
        if result.returncode or any(d.get("vulns") for d in dependencies):
            raise SystemExit("Vulnerable dependencies detected. Review advisory IDs and update the lock.")


if __name__ == "__main__":
    main()
