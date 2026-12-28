"""Resolve bundled weights first, then the data-only offline component."""
import os
import sys
from pathlib import Path


def model_file(pack, name):
    bundled = Path(sys.executable).resolve().parent / name
    optional = os.environ.get("ZX_MODEL_HOME", "")
    if bundled.is_file() or not optional:
        return bundled
    return Path(optional) / pack / "speech" / name
