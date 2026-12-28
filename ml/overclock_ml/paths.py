import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
CRICSHEET = ROOT / "data/raw/cricsheet/ipl_json.zip"
WEATHER = ROOT / "data/raw/open-meteo"
TABLES = ROOT / "data/processed"
MLRUNS = ROOT / "data/mlruns"
REFERENCE = ROOT / "ml/reference"
SITE_DATA = ROOT / "web/public/data"


def write(path: str, data: dict[str, Any]) -> None:
    (SITE_DATA / path).write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote web/public/data/{path}")
