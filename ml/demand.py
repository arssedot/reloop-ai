"""Train portable demand models for products with no sales history of their own."""
import csv
import json
from collections import Counter
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

import lightgbm as lgb
import numpy as np
from catboost import CatBoostRegressor

from download import DATASETS, ROOT, checksum

FAMILIES = {
    "bakery": ["BRIOCHE", "PAIN AUX RAISINS", "CHAUSSON AUX POMMES"],
    "croissant": ["CROISSANT AMANDES", "CROISSANT"],
    "chocolate": ["PAIN AU CHOCOLAT", "PAIN CHOCO AMANDES"],
    "savory": ["FORMULE SANDWICH", "SANDWICH COMPLET", "SAND JB EMMENTAL"],
    "dessert": ["ECLAIR", "COOKIE", "FLAN"],
    "tart": ["TARTELETTE", "TARTELETTE FRAISE"],
}
# Entire products, including all their earlier dates, are excluded from fitting.
UNSEEN = {"CHAUSSON AUX POMMES", "SAND JB EMMENTAL", "FLAN"}
PRODUCTS = {name: family for family, names in FAMILIES.items() for name in names}


def features(family, weekday, slot):
    return [slot, weekday, *[int(group == family) for group in FAMILIES]]


def samples(path, split):
    days, totals = set(), Counter()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        next(reader)
        for record in reader:
            row = next(csv.reader(record)) if len(record) == 1 else record
            _, day, clock, _, article, quantity, _ = row
            if not split["train"]["start"] <= day <= split["test"]["end"]:
                continue
            days.add(day)
            if article not in PRODUCTS:
                continue
            hour, minute = map(int, clock[:5].split(":"))
            # Reference closing time 20:30, in half-hour intervals.
            slot = max(1, min(28, (20 * 60 + 30 - hour * 60 - minute + 29) // 30))
            totals[article, day, slot] += float(quantity)

    train, test = [], []
    for day in sorted(days):
        weekday = date.fromisoformat(day).isoweekday() % 7
        for article, family in PRODUCTS.items():
            if day <= split["train"]["end"] and article not in UNSEEN:
                target = train
            elif day >= split["test"]["start"] and article in UNSEEN:
                target = test
            else:
                continue
            count = 0
            for slot in range(1, 29):
                count += totals[article, day, slot]
                target.append([*features(family, weekday, slot), max(count, 0)])
    return np.array(train), np.array(test)


def light_tree(node):
    if "leaf_value" in node:
        return node["leaf_value"]
    if node["decision_type"] != "<=":
        raise ValueError("Only numeric LightGBM splits supported")
    return [node["split_feature"], node["threshold"], light_tree(node["left_child"]), light_tree(node["right_child"])]


def export_cat(model, path):
    model.save_model(str(path), format="json")
    raw = json.loads(path.read_text(encoding="utf-8"))
    scale, bias = raw["scale_and_bias"]
    trees = []
    for tree in raw["oblivious_trees"]:
        splits = [[s["float_feature_index"], s["border"]] for s in tree["splits"] or []]
        trees.append([splits, tree["leaf_values"]])
    return {"scale": scale, "bias": bias[0], "trees": trees}


def train_demand():
    path = ROOT / "data/datasets/bakery.csv"
    if checksum(path) != DATASETS["bakery.csv"][1]:
        raise ValueError("Invalid bakery.csv")
    report = json.loads((ROOT / "fixtures/forecast.json").read_text(encoding="utf-8"))["bakery"]
    train, test = samples(path, report)
    # Reduce the influence of a few high-volume items on small, unfamiliar items.
    x, y = train[:, :-1], np.log1p(train[:, -1])
    check, actual = test[:, :-1], test[:, -1]
    cat = CatBoostRegressor(iterations=72, depth=5, learning_rate=0.1, random_seed=42, thread_count=3,
                            monotone_constraints={0: 1}, verbose=False, allow_writing_files=False)
    cat.fit(x, y)
    light = lgb.train({"objective": "regression", "learning_rate": 0.1, "num_leaves": 16,
                       "monotone_constraints": [1] + [0] * (x.shape[1] - 1), "seed": 42, "num_threads": 3,
                       "force_col_wise": True, "deterministic": True, "verbosity": -1},
                      lgb.Dataset(x, label=y), num_boost_round=72)
    predictions = {"catboost": np.expm1(cat.predict(check)).clip(min=0),
                   "lightgbm": np.expm1(light.predict(check)).clip(min=0)}
    predictions["combined"] = (predictions["catboost"] + predictions["lightgbm"]) / 2
    predictions["rounded"] = np.floor(predictions["combined"] + 0.5)
    metrics = {}
    for key, values in predictions.items():
        error = np.abs(actual - values)
        metrics[key] = {"mae": round(float(error.mean()), 3), "rmse": round(float(np.sqrt((error**2).mean())), 3),
                        "wape": round(float(100 * error.sum() / actual.sum()), 2)}
    info = {"train": {**report["train"], "rows": len(train)}, "test": {**report["test"], "rows": len(test)},
            "unseen": sorted(UNSEEN), "items": len(PRODUCTS) - len(UNSEEN), "metrics": metrics}
    with TemporaryDirectory() as tmp:
        cat_data = export_cat(cat, Path(tmp) / "model.json")
    probes = [features(family, i % 7, slot) for i, family in enumerate(FAMILIES) for slot in (1, 7, 19, 28)]
    payload = {"info": info, "families": list(FAMILIES), "catboost": cat_data,
               "lightgbm": [light_tree(row["tree_structure"]) for row in light.dump_model()["tree_info"]],
               "checks": list(zip(probes, cat.predict(probes).tolist(), light.predict(np.array(probes)).tolist()))}
    destination = ROOT / "fixtures/demand.json"
    temporary = destination.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(payload, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(destination)
    print(info)


if __name__ == "__main__":
    train_demand()
