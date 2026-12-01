"""Save one verified dashboard backup per Argentina calendar day."""
import datetime
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.request import Request, urlopen
from zipfile import ZIP_DEFLATED, ZipFile
from zoneinfo import ZoneInfo


REPO = Path(__file__).resolve().parents[1]
DESTINATION = REPO.parent / "Respaldos del dashboard"
ACCESS = Path.home() / ".codex/private/pur-dashboard-restore/dashboard-access.json"
SOURCE = "https://pur-dashboard-production.up.railway.app/api/internal/backup"
LEGACY_FILES = {"manual-sales.json", "settings.json", "annual-review.json", "meta-snapshot.json"}
TASK_FILES = LEGACY_FILES | {"tasks.json"}
FILES = TASK_FILES | {"finance-register.json", "finance-history.json"}


def fetch_snapshot():
    secret = json.loads(ACCESS.read_text())["SESSION_SECRET"]
    bearer = hmac.new(secret.encode(), b"pur-service-v1:dashboard-backup", hashlib.sha256).hexdigest()
    with urlopen(Request(SOURCE, headers={"Authorization": f"Bearer {bearer}"}), timeout=45) as response:
        snapshot = json.load(response)
    if snapshot.get("version") != 1 or set(snapshot.get("data", {})) not in (FILES, TASK_FILES):
        raise ValueError("La respuesta no tiene el formato de respaldo esperado.")
    if not isinstance(snapshot["data"]["manual-sales.json"], list):
        raise ValueError("Falta un registro válido de ventas manuales.")
    if not isinstance(snapshot["data"]["tasks.json"], list):
        raise ValueError("Falta un tablero de tareas válido.")
    return snapshot


def verify(path):
    with ZipFile(path) as archive:
        if archive.testzip() or "codigo-dashboard.zip" not in archive.namelist():
            raise ValueError("No se pudo verificar el ZIP del respaldo.")
        snapshot = json.loads(archive.read("datos-dashboard.json"))
        if set(snapshot.get("data", {})) not in (FILES, TASK_FILES, LEGACY_FILES):
            raise ValueError("Al respaldo le faltan archivos de datos.")


def main():
    date = datetime.datetime.now(ZoneInfo("America/Argentina/Cordoba")).date()
    DESTINATION.mkdir(exist_ok=True)
    path = DESTINATION / f"PUR-dashboard-{date}.zip"
    if path.exists():
        verify(path)
        print(f"Ya existe un respaldo verificado: {path.name}")
        return
    snapshot = fetch_snapshot()
    commit = snapshot.get("commit")
    if not isinstance(commit, str) or not re.fullmatch(r"[0-9a-f]{7,40}", commit):
        raise ValueError("Railway no informó la versión del código publicado.")
    code = subprocess.check_output(
        ["git", "archive", "--format=zip", "--prefix=pur-dashboard/", commit], cwd=REPO
    )
    handle, temp = tempfile.mkstemp(prefix=".pur-backup-", dir=DESTINATION)
    os.close(handle)
    try:
        with ZipFile(temp, "w", ZIP_DEFLATED) as archive:
            archive.writestr("datos-dashboard.json", json.dumps(snapshot, ensure_ascii=False, indent=2))
            archive.writestr("codigo-dashboard.zip", code)
        verify(temp)
        os.replace(temp, path)
    finally:
        Path(temp).unlink(missing_ok=True)
    print(f"Respaldo verificado: {path.name}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, KeyError, ValueError, subprocess.SubprocessError) as error:
        raise SystemExit(f"No se pudo guardar el respaldo ({type(error).__name__}).") from None
