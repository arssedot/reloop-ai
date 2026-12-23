import hashlib
import shutil
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
BAKERY = "https://raw.githubusercontent.com/Juli27co/French-bakery-daily-sales"
FRESH = "https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K"
FRESH_REV = "c374e85975c82816c495acfa904cc55ab14a47d3"
DATASETS = {
    "bakery.csv": (
        f"{BAKERY}/3a275ae71cee6dcbbafdcb4f2908216ea340634a/Bakery%20sales.csv",
        "2434abe3669a186b354fee0c943923942dd3d5764ab51f5f3d5592b1bd6d6dca",
    ),
    "fresh-train.parquet": (
        f"{FRESH}/resolve/{FRESH_REV}/data/train.parquet?download=true",
        "6706832db892bbae4969c19d87e07975d2543d2ba7d7d4756360654785de5a3d",
    ),
    "fresh-eval.parquet": (
        f"{FRESH}/resolve/{FRESH_REV}/data/eval.parquet?download=true",
        "1b118840664280c6b88bffc84c80ee1f54c05d911e354b7599e5da10995e960e",
    ),
}


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def download():
    directory = ROOT / "data" / "datasets"
    directory.mkdir(parents=True, exist_ok=True)
    for name, (url, expected) in DATASETS.items():
        target = directory / name
        if target.is_file() and checksum(target) == expected:
            print(f"{name}: verified", flush=True)
            continue
        with NamedTemporaryFile(dir=directory, suffix=".part", delete=False) as temp:
            path = Path(temp.name)
        try:
            with urlopen(url, timeout=90) as response, path.open("wb") as stream:
                shutil.copyfileobj(response, stream)
            if checksum(path) != expected:
                raise ValueError(f"{name}: unexpected SHA-256")
            path.replace(target)
            print(f"{name}: downloaded and verified", flush=True)
        finally:
            path.unlink(missing_ok=True)


if __name__ == "__main__":
    download()
