"""Offline training pipeline for Model 1: Supervised Flood Risk Predictor.

Generates 1,500 physically calibrated KDMC monsoon scenarios across the fixed
6-feature vector, evaluates an 80/20 split (target R^2 > 0.92, MAE < 4.5),
and exports backend/models/risk_model.pkl (< 3 MB).

Run from repo root:
    ./backend/.venv/Scripts/python.exe backend/app/ml/train_model.py
"""

from __future__ import annotations

from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import train_test_split

FEATURE_NAMES = [
    "rainfall_mm_hr",
    "depression_score",
    "pipe_diameter_cm",
    "days_since_cleaned",
    "silt_level_pct",
    "past_flood_count",
]

BACKEND_DIR = Path(__file__).resolve().parents[2]
MODEL_PATH = BACKEND_DIR / "models" / "risk_model.pkl"


def generate_calibrated_monsoon_data(
    n_samples: int = 1500,
    seed: int = 42,
) -> tuple[np.ndarray, np.ndarray]:
    """Synthesize physically calibrated monsoon drainage scenarios."""
    rng = np.random.default_rng(seed)

    n_main = int(n_samples * 0.8)
    n_edge = n_samples - n_main

    # Main distribution across KDMC operational ranges
    rainfall = rng.uniform(0.0, 120.0, n_main)
    depression = rng.uniform(0.0, 7.5, n_main)
    diameter = rng.uniform(60.0, 160.0, n_main)
    days_cleaned = rng.uniform(0.0, 95.0, n_main)
    silt_pct = rng.uniform(5.0, 95.0, n_main)
    past_floods = rng.integers(0, 21, n_main).astype(float)

    # Edge cases: freshly cleaned drains + dry weather + extreme cloudbursts
    n_clean = n_edge // 2
    n_extreme = n_edge - n_clean

    e_rain = np.concatenate([rng.uniform(0.0, 15.0, n_clean), rng.uniform(75.0, 120.0, n_extreme)])
    e_dep = np.concatenate([rng.uniform(0.0, 4.0, n_clean), rng.uniform(2.5, 7.5, n_extreme)])
    e_diam = np.concatenate([rng.uniform(80.0, 150.0, n_clean), rng.uniform(65.0, 110.0, n_extreme)])
    e_days = np.concatenate([rng.uniform(0.0, 5.0, n_clean), rng.uniform(45.0, 95.0, n_extreme)])
    e_silt = np.concatenate([rng.uniform(2.0, 10.0, n_clean), rng.uniform(55.0, 95.0, n_extreme)])
    e_past = np.concatenate(
        [rng.integers(0, 6, n_clean).astype(float), rng.integers(6, 21, n_extreme).astype(float)]
    )

    rainfall = np.concatenate([rainfall, e_rain])
    depression = np.concatenate([depression, e_dep])
    diameter = np.concatenate([diameter, e_diam])
    days_cleaned = np.concatenate([days_cleaned, e_days])
    silt_pct = np.concatenate([silt_pct, e_silt])
    past_floods = np.concatenate([past_floods, e_past])

    # Physical hydrological calibration:
    # 1) Rainfall intensity drives runoff non-linearly
    rain_runoff = 36.0 * (1.0 - np.exp(-rainfall / 42.0)) + 0.14 * rainfall
    rain_amplification = 0.30 + 0.70 * (1.0 - np.exp(-rainfall / 35.0))

    # 2) Effective capacity penalty (smaller pipe + heavy silt reduces flow)
    effective_diam = diameter * (1.0 - 0.62 * (silt_pct / 100.0))
    capacity_stress = np.clip((115.0 - effective_diam) * 0.28, -10.0, 28.0)

    # 3) Terrain trap + maintenance neglect + chronic recurrence
    terrain_term = 3.2 * depression
    maintenance_term = 0.20 * silt_pct + 0.14 * days_cleaned
    history_term = 0.85 * past_floods

    raw_score = (
        4.0
        + rain_runoff
        + rain_amplification * (capacity_stress + terrain_term + maintenance_term + history_term)
        + rng.normal(0.0, 1.5, n_samples)
    )
    y = np.clip(raw_score, 0.0, 100.0)

    X = np.column_stack([rainfall, depression, diameter, days_cleaned, silt_pct, past_floods])
    return X, y


def train_and_export(model_path: Path = MODEL_PATH) -> dict[str, float]:
    """Train RandomForestRegressor on 80/20 split, verify thresholds, and export artifact."""
    X, y = generate_calibrated_monsoon_data(n_samples=1500, seed=42)
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )

    model = RandomForestRegressor(
        n_estimators=120,
        max_depth=10,
        random_state=42,
        n_jobs=1,
    )
    model.fit(X_train, y_train)

    y_pred = np.clip(model.predict(X_test), 0.0, 100.0)
    r2 = float(r2_score(y_test, y_pred))
    mae = float(mean_absolute_error(y_test, y_pred))

    if r2 <= 0.92 or mae >= 4.5:
        raise RuntimeError(
            f"Model failed quality gate: R2={r2:.4f} (need > 0.92), MAE={mae:.4f} (need < 4.5)"
        )

    model_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, model_path, compress=3)
    size_mb = model_path.stat().st_size / (1024 * 1024)
    if size_mb >= 3.0:
        raise RuntimeError(f"Model artifact too large: {size_mb:.2f} MB (need < 3.0 MB)")

    print(f"[TRAIN] R2={r2:.4f}, MAE={mae:.4f}, Size={size_mb:.2f} MB -> {model_path}")
    return {"r2": round(r2, 4), "mae": round(mae, 4), "size_mb": round(size_mb, 3)}


if __name__ == "__main__":
    train_and_export()
