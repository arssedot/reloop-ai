import argparse
import csv
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow.parquet as pq
from catboost import CatBoostRegressor
from lightgbm import LGBMRegressor

from download import DATASETS, FRESH, ROOT, checksum
from demand import train_demand

BAKERY_SOURCE = "https://github.com/Juli27co/French-bakery-daily-sales"
INTRADAY_HOURS = tuple(range(7, 21))
EVENING_HOURS = (15, 17, 19)
HOURS = (0, *INTRADAY_HOURS)
MARKDOWN_START_HOUR = 15
LAGS = ("lag1", "lag7", "lag14", "mean7", "mean28")
CALENDAR = ("weekday", "month", "weekend")
FRESH_IDS = ("city_id", "store_id", "product_id", "third_category_id")
FRESH_CONTEXT = ("discount", "precpt", "avg_temperature", "avg_humidity", "avg_wind_level", "stock_hour6_22_cnt")
FRESH_FEATURES = [*FRESH_IDS, *CALENDAR, *LAGS, "holiday_flag", *(f"previous_{col}" for col in FRESH_CONTEXT)]
BAKERY_DAILY_FEATURES = ["sku", "cutoff", *CALENDAR, *LAGS, "previous_price"]
BAKERY_FEATURES = [
    *BAKERY_DAILY_FEATURES, "lag2", "lag3", "lag21", "lag28",
    "last_year_weekday", "weekly_median", "observed7", "day_sin", "day_cos", "full_sales_lag1", "full_sales_mean7",
]
BAKERY_INTRADAY_FEATURES = [
    *BAKERY_FEATURES, "sold_before", "sold_recent", "shop_sold_before", "shop_sold_recent", "sold_before_lag7",
]
MARKET_SKUS = 8
SEED = 42


def temporal_features(frame, keys):
    history = frame.groupby(keys, sort=False, observed=True)["observed"]
    prior = history.shift(1)
    for lag in (1, 7, 14):
        frame[f"lag{lag}"] = history.shift(lag).astype("float32")
    for window in (7, 28):
        rolling = prior.groupby([frame[key] for key in keys], sort=False).rolling(window, min_periods=1).mean()
        frame[f"mean{window}"] = rolling.reset_index(level=list(range(len(keys))), drop=True).astype("float32")
    frame["weekday"] = frame.date.dt.weekday.astype("int8")
    frame["month"] = frame.date.dt.month.astype("int8")
    frame["weekend"] = (frame.weekday >= 5).astype("int8")
    frame["baseline"] = frame.lag7.fillna(frame.mean7).fillna(frame.mean28)


def read_bakery(path):
    records = []
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        if next(reader) != ["", "date", "time", "ticket_number", "article", "Quantity", "unit_price"]:
            raise ValueError("Unexpected bakery CSV header")
        for line in reader:
            row = next(csv.reader(line)) if len(line) == 1 else line
            if len(row) != 7:
                raise ValueError(f"Invalid bakery CSV record at line {reader.line_num}")
            records.append(row[1:])
    sales = pd.DataFrame(records, columns=["date", "time", "ticket", "article", "quantity", "raw_price"])
    sales["date"] = pd.to_datetime(sales.date, format="%Y-%m-%d")
    sales["hour"] = sales.time.str[:2].astype(int)
    sales["quantity"] = pd.to_numeric(sales.quantity)
    prices = sales.raw_price.str.extract(r"(\d+(?:[,.]\d+)?)", expand=False)
    sales["price_cents"] = (pd.to_numeric(prices.str.replace(",", ".")) * 100).round().astype(int)
    return sales


def bakery_features(sales):
    first, last = sales.date.agg(["min", "max"])
    test_start = last - pd.Timedelta("27D")
    before_test = sales.loc[(sales.date < test_start) & (sales.quantity > 0)]
    ranked = before_test.groupby("article").quantity.sum().sort_values(ascending=False, kind="stable")
    active = before_test.groupby("article").date.nunique()
    articles = ranked[(ranked.index.map(active) >= 28) & (ranked.index != "COUPE")].index.to_list()
    skus = {article: index for index, article in enumerate(articles)}
    dates = pd.date_range(first, last)
    open_days = sales.date.unique()
    selected = sales.loc[sales.article.isin(skus)].assign(sku=lambda rows: rows.article.map(skus))
    grid = pd.MultiIndex.from_product([range(len(skus)), dates], names=["sku", "date"])
    prices = selected.loc[selected.quantity > 0].groupby(["sku", "date"]).price_cents.median().reindex(grid)
    previous_price = prices.groupby(level="sku").ffill().groupby(level="sku").shift(1)

    horizons = []
    for cutoff in HOURS:
        target = selected.loc[selected.hour >= cutoff].groupby(["sku", "date"]).quantity.sum()
        daily = target.reindex(grid, fill_value=0).clip(lower=0).rename("target").reset_index()
        # A check at the cutoff belongs to the target, never to the known sales features.
        prior = selected.loc[selected.hour.lt(cutoff)]
        recent = prior.loc[prior.hour.ge(cutoff - 2)]
        for column, records in (("sold_before", prior), ("sold_recent", recent)):
            totals = records.groupby(["sku", "date"]).quantity.sum().reindex(grid, fill_value=0)
            daily[column] = totals.clip(lower=0).to_numpy()
        store_prior = sales.loc[sales.hour.lt(cutoff)]
        store_recent = store_prior.loc[store_prior.hour.ge(cutoff - 2)]
        for column, records in (("shop_sold_before", store_prior), ("shop_sold_recent", store_recent)):
            totals = records.groupby("date").quantity.sum()
            daily[column] = daily.date.map(totals).fillna(0).clip(lower=0)
        daily["cutoff"] = cutoff
        daily["open"] = daily.date.isin(open_days)
        daily["observed"] = daily.target.where(daily.open)
        daily["previous_price"] = previous_price.to_numpy()
        horizons.append(daily)
    frame = pd.concat(horizons, ignore_index=True)
    temporal_features(frame, ["cutoff", "sku"])
    frame["sold_before_lag7"] = (frame.sold_before.where(frame.open)
        .groupby([frame.cutoff, frame.sku], sort=False).shift(7).astype("float32"))
    history = frame.groupby(["cutoff", "sku"], sort=False)["observed"]
    for lag in (2, 3, 21, 28):
        frame[f"lag{lag}"] = history.shift(lag).astype("float32")
    frame["last_year_weekday"] = history.shift(364).astype("float32")
    frame["weekly_median"] = frame[["lag7", "lag14", "lag21", "lag28"]].median(axis=1)
    frame["observed7"] = history.shift().notna().groupby([frame.cutoff, frame.sku]).rolling(7, min_periods=1).sum().droplevel([0, 1])
    season = frame.date.dt.dayofyear * (2 * np.pi / 365.25)
    frame["day_sin"], frame["day_cos"] = np.sin(season), np.cos(season)
    full_day = frame.loc[frame.cutoff.eq(0)].set_index(["sku", "date"])[["lag1", "mean7"]]
    frame = frame.join(full_day.rename(columns={"lag1": "full_sales_lag1", "mean7": "full_sales_mean7"}), on=["sku", "date"])
    eligible = frame.loc[frame.open & frame.baseline.notna()]
    train = eligible.loc[eligible.date < test_start]
    test = eligible.loc[eligible.date >= test_start].copy()
    return train, test, articles


def fresh_features(directory, stride):
    columns = [*FRESH_IDS, "dt", "sale_amount", "holiday_flag", *FRESH_CONTEXT]
    blocks = []
    counts = {}
    for split in ("train", "eval"):
        parquet = pq.ParquetFile(directory / f"fresh-{split}.parquet")
        counts[split] = parquet.metadata.num_rows
        for batch in parquet.iter_batches(columns=columns):
            part = batch.to_pandas()
            # Select whole store–SKU series, using the same stable rule for both splits.
            bucket = ((part.store_id * 73856093) ^ (part.product_id * 19349663)) % stride
            part = part.loc[bucket.eq(0)].rename(columns={"dt": "date", "sale_amount": "target"})
            part["eval"] = split == "eval"
            blocks.append(part)
    frame = pd.concat(blocks, ignore_index=True)
    frame["date"] = pd.to_datetime(frame.date, format="%Y-%m-%d")
    keys = ["store_id", "product_id"]
    frame = frame.sort_values([*keys, "date"], ignore_index=True)
    previous = frame.groupby(keys, sort=False)
    day_gaps = previous.date.diff().dropna()
    if not day_gaps.eq(pd.Timedelta("1D")).all():
        raise ValueError("FreshRetailNet has missing or repeated dates in the sampled series")
    if frame.loc[~frame["eval"], "date"].max() >= frame.loc[frame["eval"], "date"].min():
        raise ValueError("FreshRetailNet splits must be chronological")
    frame["in_stock"] = frame.stock_hour6_22_cnt.eq(0)
    frame["observed"] = frame.target.where(frame.in_stock)
    for column in FRESH_CONTEXT:
        frame[f"previous_{column}"] = previous[column].shift(1).astype("float32")
    temporal_features(frame, keys)
    eligible = frame.loc[frame.in_stock & frame.baseline.notna()]
    train = eligible.loc[~eligible["eval"]]
    test = eligible.loc[eligible["eval"]].copy()
    return train, test, frame, counts


def catboost(categories, threads, objective="RMSE", iterations=300):
    return CatBoostRegressor(
        iterations=iterations, depth=7, learning_rate=0.07, random_seed=SEED, thread_count=threads,
        loss_function=objective, cat_features=categories, verbose=False, allow_writing_files=False,
    )


BAKERY_LIGHTGBM = {
    "regression": "regression",
    "poisson": "poisson",
    "regression_l1": "regression_l1",
    "residual_l1": "regression_l1",
}


def horizon_rows(frame, horizon):
    day = frame.cutoff.eq(0)
    return frame.loc[day if horizon == "daily" else ~day]


def seasonal_level(frame):
    return frame.weekly_median.fillna(frame.mean7).fillna(frame.mean28)


def fit_bakery_catboost(train, test, horizon, threads):
    features = BAKERY_DAILY_FEATURES if horizon == "daily" else BAKERY_INTRADAY_FEATURES
    model = catboost(["sku"], threads, "RMSE" if horizon == "daily" else "MAE")
    samples = train.loc[train.cutoff.isin((0, *EVENING_HOURS))] if horizon == "daily" else horizon_rows(train, horizon)
    model.fit(samples[features], samples.target)
    return model, model.predict(test[features]).clip(min=0)


def fit_bakery_lightgbm(train, test, horizon, threads, objective):
    samples = horizon_rows(train, horizon)
    features = BAKERY_FEATURES if horizon == "daily" else BAKERY_INTRADAY_FEATURES
    target = samples.target
    if objective == "residual_l1":
        target = target - seasonal_level(samples)
    model = LGBMRegressor(
        objective=BAKERY_LIGHTGBM[objective], n_estimators=300, num_leaves=31, learning_rate=0.06,
        max_bin=127, min_child_samples=35, random_state=SEED, n_jobs=threads, verbosity=-1,
        deterministic=True, force_col_wise=True,
    )
    model.fit(samples[features], target, categorical_feature=["sku"])
    prediction = model.predict(test[features])
    if objective == "residual_l1":
        prediction += seasonal_level(test).to_numpy()
    return model, prediction.clip(min=0)


def select_bakery_models(train, threads):
    # Model selection ends before the untouched final September block.
    end = train.date.max().normalize() + pd.offsets.Day(1)
    first = end - pd.offsets.Day(56)
    selection = {}
    for horizon in ("daily", "evening"):
        errors = dict.fromkeys(("catboost", "baseline", *BAKERY_LIGHTGBM), 0.0)
        volume = 0.0
        by_time = {name: dict.fromkeys(errors, 0.0) for name in ("beforeMarkdown", "markdown")}
        volumes = dict.fromkeys(by_time, 0.0)
        for start in (first, end - pd.offsets.Day(28)):
            earlier = train.loc[train.date.lt(start)]
            by_date = train.loc[train.date.ge(start) & train.date.lt(start + pd.offsets.Day(28))]
            validation = horizon_rows(by_date, horizon)
            if horizon == "daily":
                validation = validation.loc[validation.sku.lt(MARKET_SKUS)]
            actual = validation.target.to_numpy()
            volume += float(actual.sum())
            error = {"baseline": np.abs(validation.baseline.to_numpy() - actual)}
            _, prediction = fit_bakery_catboost(earlier, validation, horizon, threads)
            error["catboost"] = np.abs(prediction - actual)
            for objective in BAKERY_LIGHTGBM:
                _, prediction = fit_bakery_lightgbm(earlier, validation, horizon, threads, objective)
                error[objective] = np.abs(prediction - actual)
            for name, values in error.items():
                errors[name] += float(values.sum())
            if horizon == "evening":
                before = validation.cutoff.to_numpy() < MARKDOWN_START_HOUR
                for name, mask in (("beforeMarkdown", before), ("markdown", ~before)):
                    volumes[name] += float(actual[mask].sum())
                    for model, values in error.items():
                        by_time[name][model] += float(values[mask].sum())
        objective = min(BAKERY_LIGHTGBM, key=errors.get)
        best = min(("catboost", "lightgbm"), key=lambda name: errors[objective if name == "lightgbm" else name])
        wape = {name: round(100 * errors[loss] / volume, 2)
                for name, loss in (("catboost", "catboost"), ("lightgbm", objective), ("baseline", "baseline"))}
        selection[horizon] = {
            "model": best, "lightgbmObjective": objective, "wape": wape,
            "start": day(first), "end": day(end - pd.offsets.Day(1)),
        }
        if horizon == "evening":
            selection[horizon]["byTime"] = {}
            for name, values in by_time.items():
                model = "catboost" if values["catboost"] <= values[objective] else "lightgbm"
                selection[horizon]["byTime"][name] = {
                    "model": model,
                    "wape": {"catboost": round(100 * values["catboost"] / volumes[name], 2),
                             "lightgbm": round(100 * values[objective] / volumes[name], 2)},
                }
        print(f"bakery {horizon}: validation WAPE {wape}, selected {best} ({objective})", flush=True)
    return selection


def fit(train, test, features, categories, directory, threads, objective="RMSE", iterations=300,
        cat_filename="catboost.cbm"):
    if train.empty or test.empty or train.date.max() >= test.date.min():
        raise ValueError(f"Invalid chronological split for {directory.name}")
    print(f"{directory.name}: training on {len(train):,} rows, evaluating on {len(test):,}", flush=True)
    directory.mkdir(parents=True, exist_ok=True)
    cat = catboost(categories, threads, objective, iterations)
    gbm = LGBMRegressor(
        objective="regression", n_estimators=300, num_leaves=63, learning_rate=0.07, max_bin=127,
        random_state=SEED, n_jobs=threads, verbosity=-1, deterministic=True, force_col_wise=True,
    )
    cat.fit(train[features], train.target)
    cat.save_model(str(directory / cat_filename))
    test["catboost"] = cat.predict(test[features]).clip(min=0)
    print(f"{directory.name}: CatBoost ({objective}) complete", flush=True)
    gbm.fit(train[features], train.target, categorical_feature=categories)
    gbm.booster_.save_model(str(directory / "lightgbm.txt"))
    test["lightgbm"] = gbm.predict(test[features]).clip(min=0)
    (directory / "features.json").write_text(json.dumps(features) + "\n", encoding="utf-8")
    print(f"{directory.name}: LightGBM complete", flush=True)


def day(date):
    return date.strftime("%Y-%m-%d")


def fit_bakery(train, test, directory, threads):
    selection = select_bakery_models(train, threads)
    directory.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for horizon, config in selection.items():
        rows = horizon_rows(test, horizon)
        suffix = "" if horizon == "daily" else "-evening"
        cat_name, light_name = f"catboost{suffix}.cbm", f"lightgbm{suffix}.txt"
        cat, cat_prediction = fit_bakery_catboost(train, rows, horizon, threads)
        cat.save_model(str(directory / cat_name))
        objective = config["lightgbmObjective"]
        light, light_prediction = fit_bakery_lightgbm(train, rows, horizon, threads, objective)
        light.booster_.save_model(str(directory / light_name))
        test.loc[rows.index, "catboost"] = cat_prediction
        test.loc[rows.index, "lightgbm"] = light_prediction
        manifest[cat_name] = {"features": BAKERY_DAILY_FEATURES if horizon == "daily" else BAKERY_INTRADAY_FEATURES}
        manifest[light_name] = {"features": BAKERY_FEATURES if horizon == "daily" else BAKERY_INTRADAY_FEATURES,
                                "targetOffset": objective == "residual_l1"}
    (directory / "features.json").write_text(json.dumps(manifest) + "\n", encoding="utf-8")
    return selection


def split_summary(frame):
    return {"start": day(frame.date.min()), "end": day(frame.date.max()), "rows": len(frame)}


def metrics(frame, models=("catboost", "lightgbm", "baseline")):
    scores = {}
    volume = frame.target.abs().sum()
    for name in models:
        error = frame[name] - frame.target
        scores[name] = {
            "mae": round(float(error.abs().mean()), 4),
            "rmse": round(float(np.sqrt((error**2).mean())), 4),
            "wape": round(float(100 * error.abs().sum() / volume), 2) if volume else None,
        }
    return scores


def bakery_days(sales, test, articles):
    chosen = articles[:MARKET_SKUS]
    market = sales.loc[sales.date.isin(test.date) & sales.article.isin(chosen) & (sales.quantity > 0)]
    lookup = market.groupby(["date", "article"]).agg(
        sales=("quantity", "sum"), minPrice=("price_cents", "min"), maxPrice=("price_cents", "max"),
        receipts=("ticket", "nunique"), lastTime=("time", "max"),
    ).to_dict("index")
    days = []
    for date, data in test.loc[test.sku < len(chosen)].groupby("date"):
        rows = []
        for sku, predictions in data.groupby("sku"):
            result = predictions.set_index("cutoff")
            morning = result.loc[0]
            row = {
                "sku": int(sku),
                "name": chosen[sku],
                "actual": int(morning.target),
                "catboost": round(float(morning.catboost), 2),
                "lightgbm": round(float(morning.lightgbm), 2),
                "baseline": round(float(morning.baseline), 2),
                "market": lookup.get((date, chosen[sku])),
                "intraday": [],
            }
            # Each hourly forecast incorporates newly observable checks and can be revised upward.
            for hour in INTRADAY_HOURS:
                prediction = result.loc[hour]
                row["intraday"].append({
                    "hour": hour,
                    "soldBefore": int(prediction.sold_before),
                    "actual": int(prediction.target),
                    **{name: round(float(prediction[name]), 2) for name in ("catboost", "lightgbm")},
                })
            row["evening"] = [step for step in row["intraday"] if step["hour"] in EVENING_HOURS]
            rows.append(row)
        days.append({"date": day(date), "products": rows})
    return days


def main():
    parser = argparse.ArgumentParser(description="Train both forecast models separately on both public datasets.")
    parser.add_argument("--fresh-stride", type=int, default=1, help="Keep one in this many complete FreshRetailNet series (1 = all).")
    parser.add_argument("--threads", type=int, default=6)
    parser.add_argument("--bakery-only", action="store_true", help="Refresh bakery forecasts and keep the last FreshRetailNet evaluation.")
    args = parser.parse_args()
    if args.fresh_stride < 1 or args.threads < 1:
        parser.error("--fresh-stride and --threads must be positive")

    datasets = ROOT / "data" / "datasets"
    models = ROOT / "data" / "models"
    verified = ["bakery.csv"] if args.bakery_only else DATASETS
    for name in verified:
        _, expected = DATASETS[name]
        path = datasets / name
        if not path.is_file() or checksum(path) != expected:
            raise ValueError(f"Missing or invalid {name}; run python ml/download.py")
    destination = ROOT / "fixtures" / "forecast.json"
    if args.bakery_only:
        fresh = json.loads(destination.read_text(encoding="utf-8"))["freshRetail"]
    sales = read_bakery(datasets / "bakery.csv")
    train, test, articles = bakery_features(sales)
    selection = fit_bakery(train, test, models / "bakery", args.threads)
    hourly = test.loc[test.cutoff.ne(0)].copy()
    choices = selection["evening"]["byTime"]
    hourly["recommended"] = np.where(
        hourly.cutoff.lt(MARKDOWN_START_HOUR),
        hourly[choices["beforeMarkdown"]["model"]],
        hourly[choices["markdown"]["model"]],
    )
    hourly_models = ("recommended", "catboost", "lightgbm", "baseline")
    bakery = {
        "name": "French Bakery Daily Sales",
        "url": BAKERY_SOURCE,
        "history": {"start": day(sales.date.min()), "end": day(sales.date.max()), "rows": len(sales)},
        "train": split_summary(train),
        "test": split_summary(test),
        "metrics": metrics(test.loc[test.cutoff.eq(0)]),
        "showcaseMetrics": metrics(test.loc[test.cutoff.eq(0) & test.sku.lt(MARKET_SKUS)]),
        "markdownStartHour": MARKDOWN_START_HOUR,
        "selection": selection,
        "intradayMetrics": metrics(hourly, hourly_models),
        "eveningMetrics": metrics(hourly.loc[hourly.cutoff.isin(EVENING_HOURS)], hourly_models),
        "days": bakery_days(sales, test, articles),
    }

    if not args.bakery_only:
        train, test, sample, counts = fresh_features(datasets, args.fresh_stride)
        fit(train, test, FRESH_FEATURES, list(FRESH_IDS), models / "fresh-retail", args.threads)
        fresh = {
            "name": "FreshRetailNet-50K",
            "url": FRESH,
            "history": {"start": day(sample.date.min()), "end": day(sample.date.max()), "rows": sum(counts.values())},
            "cohort": {"stride": args.fresh_stride, "rows": len(sample),
                       "series": len(sample[["store_id", "product_id"]].drop_duplicates()),
                       "stockoutRows": int((~sample.in_stock).sum())},
            "train": split_summary(train),
            "test": split_summary(test),
            "metrics": metrics(test),
        }
    payload = {"version": 1, "bakery": bakery, "freshRetail": fresh}
    temporary = destination.with_suffix(".json.tmp")
    try:
        temporary.write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
    train_demand()
    print(json.dumps({entry["name"]: entry["metrics"] for entry in (bakery, fresh)}, indent=2), flush=True)


if __name__ == "__main__":
    main()
