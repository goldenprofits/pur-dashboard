"""Read the dashboard's Mercado Libre overview using Jarvis's read-only scope."""
import datetime
import hashlib
import hmac
import json
from pathlib import Path
import sys
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def main(start, end):
    for value in (start, end):
        if datetime.date.fromisoformat(value).isoformat() != value:
            raise ValueError("Usá fechas AAAA-MM-DD.")
    path = Path.home() / ".codex/private/pur-dashboard-restore/dashboard-access.json"
    secret = json.loads(path.read_text())["SESSION_SECRET"]
    bearer = hmac.new(secret.encode(), b"pur-service-v1:jarvis-read", hashlib.sha256).hexdigest()
    query = urlencode({"from": start, "to": end})
    url = "https://pur-dashboard-production.up.railway.app/api/overview?" + query
    with urlopen(Request(url, headers={"Authorization": f"Bearer {bearer}"}), timeout=150) as response:
        report = json.load(response)
    report.pop("recent", None)
    json.dump(report, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise SystemExit(f"No se pudo consultar Mercado Libre ({type(error).__name__}).") from None
