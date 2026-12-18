"""Model 3: Vision AI Gatekeeper via Gemini Vision API (strict JSON spam & severity gate)."""

from __future__ import annotations

import json
from typing import Any

from google import genai
from google.genai import types

from app.config import settings
from app.schemas import VisionVerdict

VISION_MODEL = "gemini-2.5-flash"

GATEKEEPER_PROMPT = """You are the Pravah AI Vision Gatekeeper for Kalyan-Dombivli Municipal Corporation (KDMC) urban flood & drainage verification.

Analyze the uploaded image strictly and return ONLY valid JSON matching the schema.

CLASSIFICATION RULES:
1. VALID FLOOD / DRAINAGE ISSUE (is_valid = true):
   - Outdoor flooded streets, waterlogged roads, overflowing stormwater drains, clogged grates/culverts, submerged underpasses, or visible rainwater accumulation on public roads/paths.
   - Set severity (1 to 5):
     * 1 = minor puddle / damp blocked grate (< 5 cm)
     * 2 = shallow ankle-level roadside pooling (5–15 cm)
     * 3 = significant ankle-to-shin street waterlogging (15–30 cm)
     * 4 = knee-deep road flooding disrupting traffic/pedestrians (30–60 cm)
     * 5 = waist-deep severe urban flooding / submerged vehicles (> 60 cm)
   - Set estimated_depth: "none" (severity 0-1), "ankle" (2-3), "knee" (4), or "waist" (5).
   - Set detected_cause to a concise snake_case label such as: "plastic_debris", "silt_buildup", "drain_overflow", "road_waterlogging", "grate_clog", or "encroachment_blockage".

2. SPAM / NON-FLOOD / INVALID (is_valid = false):
   - Selfies, portraits, indoor rooms, laptops/monitors/keyboards, dry clean roads, blurry unrecognizable dark frames, memes, or non-flood screenshots MUST return:
     * is_valid = false
     * severity = 0
     * estimated_depth = "none"
     * detected_cause = "spam_or_non_flood"
   - Explain briefly in ai_summary why it was rejected.

3. confidence_score: float between 0.0 and 1.0.
4. ai_summary: 1 concise operational sentence for municipal officers.
"""


class VisionGatekeeper:
    """Calls Gemini Vision API with strict JSON schema to filter spam and score severity."""

    def __init__(self) -> None:
        self._client: genai.Client | None = None

    def _get_client(self) -> genai.Client:
        if not settings.GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY must be configured in backend/.env")
        if self._client is None:
            self._client = genai.Client(api_key=settings.GEMINI_API_KEY)
        return self._client

    def analyze_image(self, image_bytes: bytes, mime_type: str = "image/jpeg") -> VisionVerdict:
        """Evaluate an uploaded citizen photo and return a validated VisionVerdict."""
        if not image_bytes:
            return VisionVerdict(
                is_valid=False,
                severity=0,
                estimated_depth="none",
                detected_cause="empty_upload",
                confidence_score=1.0,
                ai_summary="Rejected: empty image payload.",
            )

        safe_mime = mime_type if mime_type and mime_type.startswith("image/") else "image/jpeg"
        client = self._get_client()

        response = client.models.generate_content(
            model=VISION_MODEL,
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type=safe_mime),
                GATEKEEPER_PROMPT,
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=VisionVerdict,
                temperature=0.1,
            ),
        )

        raw_text = (response.text or "").strip()
        parsed: dict[str, Any] = json.loads(raw_text)

        is_valid = bool(parsed.get("is_valid", False))
        severity = int(parsed.get("severity", 0))
        depth = str(parsed.get("estimated_depth", "none")).lower()
        if depth not in {"none", "ankle", "knee", "waist"}:
            depth = "none"

        cause = str(parsed.get("detected_cause", "none")).strip() or "none"
        conf = min(1.0, max(0.0, float(parsed.get("confidence_score", 0.75))))
        summary = str(parsed.get("ai_summary", "")).strip() or (
            "Verified urban waterlogging report." if is_valid else "Rejected non-flood submission."
        )

        if not is_valid:
            severity = 0
            depth = "none"
            if cause == "none":
                cause = "spam_or_non_flood"
        else:
            severity = min(5, max(1, severity))

        return VisionVerdict(
            is_valid=is_valid,
            severity=severity,
            estimated_depth=depth,  # type: ignore[arg-type]
            detected_cause=cause,
            confidence_score=round(conf, 3),
            ai_summary=summary,
        )


vision_gatekeeper = VisionGatekeeper()
