"""Runtime inference wrapper for Model 1 (Random Forest Flood Risk Predictor)."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sklearn.ensemble import RandomForestRegressor

from app.services.mpi_engine import parse_iso_datetime

DEFAULT_MODEL_PATH = Path(__file__).resolve().parents[2] / "models" / "risk_model.pkl"


def _build_explanation(
    rainfall_mm_hr: float,
    depression_score: float,
    pipe_diameter_cm: float,
    days_since_cleaned: float,
    silt_level_pct: float,
    past_flood_count: int,
    importances: np.ndarray,
) -> str:
    """Return a concise human-readable explanation highlighting top drain risk drivers."""
    # Normalized 0-1 stress signals weighted by learned Random Forest feature importances
    signals = [
        (
            min(1.0, rainfall_mm_hr / 100.0) * float(importances[0]),
            f"Heavy rainfall ({rainfall_mm_hr:.0f} mm/hr)",
        ),
        (
            min(1.0, depression_score / 6.0) * float(importances[1]),
            f"Low-lying depression ({depression_score:.1f})",
        ),
        (
            max(0.0, (110.0 - pipe_diameter_cm) / 50.0) * float(importances[2]),
            f"Narrow pipe ({pipe_diameter_cm:.0f} cm)",
        ),
        (
            min(1.0, days_since_cleaned / 60.0) * float(importances[3]),
            f"Overdue cleaning ({days_since_cleaned:.0f}d)",
        ),
        (
            min(1.0, silt_level_pct / 80.0) * float(importances[4]),
            f"High silt buildup ({silt_level_pct:.0f}%)",
        ),
        (
            min(1.0, past_flood_count / 12.0) * float(importances[5]),
            f"Chronic flood history ({past_flood_count}x)",
        ),
    ]
    ranked = [label for score, label in sorted(signals, key=lambda x: x[0], reverse=True) if score > 0.01]
    if not ranked:
        return "Low baseline stress (clean & dry)"
    return " + ".join(ranked[:2])


class RiskPredictor:
    """Loads risk_model.pkl once and executes <15ms CPU batch inference."""

    def __init__(self, model_path: Path = DEFAULT_MODEL_PATH) -> None:
        self.model_path = model_path
        self.model: RandomForestRegressor | None = None
        self._feature_importances: np.ndarray | None = None

    def load(self) -> None:
        if not self.model_path.exists():
            raise FileNotFoundError(f"Trained model not found at {self.model_path}")
        self.model = joblib.load(self.model_path)
        self._feature_importances = np.asarray(self.model.feature_importances_, dtype=np.float64)

    @property
    def is_loaded(self) -> bool:
        return self.model is not None

    def predict_batch(
        self,
        drains: list[dict[str, Any]],
        rainfall_mm_hr: float,
        past_flood_counts: dict[str, int],
        now: datetime | None = None,
    ) -> list[dict[str, Any]]:
        """Batch-predict flood_risk_score (0-100) and top explanation per drain."""
        if not drains:
            return []
        if self.model is None:
            self.load()
        assert self.model is not None

        current_time = now or datetime.now(timezone.utc)
        rain = max(0.0, float(rainfall_mm_hr))

        rows: list[list[float]] = []
        meta_rows: list[tuple[float, float, float, float, float, int]] = []

        for drain in drains:
            cleaned_dt = parse_iso_datetime(drain.get("last_cleaned_at"))
            days_since_cleaned = max(0.0, (current_time - cleaned_dt).total_seconds() / 86400.0)
            dep = float(drain.get("depression_score") or 0.0)
            diam = float(drain.get("pipe_diameter_cm") or 90.0)
            silt = float(drain.get("silt_level_pct") or 25.0)
            past_cnt = int(past_flood_counts.get(str(drain.get("id")), 0))

            rows.append([rain, dep, diam, days_since_cleaned, silt, float(past_cnt)])
            meta_rows.append((rain, dep, diam, days_since_cleaned, silt, past_cnt))

        X_f32 = np.ascontiguousarray(rows, dtype=np.float32)
        # Direct Cython tree evaluation matches model.predict() exactly (max_diff == 0.0)
        # while avoiding sklearn joblib/Parallel wrapper overhead (~1.5 ms vs ~16-55 ms).
        tree_preds = np.mean(
            [est.tree_.predict(X_f32).ravel() for est in self.model.estimators_],
            axis=0,
        )
        preds = np.clip(tree_preds, 0.0, 100.0)
        importances = (
            self._feature_importances
            if self._feature_importances is not None
            else self.model.feature_importances_
        )

        results: list[dict[str, Any]] = []
        for idx, drain in enumerate(drains):
            r, dep, diam, days_c, silt, past_cnt = meta_rows[idx]
            results.append(
                {
                    "drain_id": drain.get("id"),
                    "risk_score": round(float(preds[idx]), 1),
                    "days_since_cleaned": round(days_c, 1),
                    "past_flood_count": past_cnt,
                    "top_factor": _build_explanation(
                        r, dep, diam, days_c, silt, past_cnt, importances
                    ),
                }
            )
        return results


risk_predictor = RiskPredictor()
