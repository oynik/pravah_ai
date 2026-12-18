"""Model 3: Vision AI Gatekeeper via Gemini Vision API (citizen flood + worker cleanup verification)."""

from __future__ import annotations

import json
from typing import Any, TypeVar

from google import genai
from google.genai import types
from pydantic import BaseModel

from app.config import settings
from app.schemas import CleanupVerdict, VisionVerdict

VISION_MODEL = "gemini-2.5-flash"
SchemaT = TypeVar("SchemaT", bound=BaseModel)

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

CLEANUP_GATEKEEPER_PROMPT = """You are the Pravah AI Municipal Cleanup Auditor for KDMC.
A field worker uploaded this photo claiming they cleaned and cleared a blocked storm drain/culvert/roadside inlet.

Analyze the photo strictly and return ONLY valid JSON matching the schema.

AUDIT RULES:
1. FAKE / GARBAGE / NON-DRAIN IMAGE (is_valid_drain_scene = false, is_cleaned = false):
   - Selfies, portraits, indoor rooms, laptops/screens, blank/solid frames, memes, dark blurry unreadable frames, or unrelated objects NOT showing an outdoor drain, storm grate, culvert, nallah, or street surface MUST return:
     * is_valid_drain_scene = false
     * is_cleaned = false
     * residual_blockage_pct = 100
   - Explain clearly in ai_summary why the proof was rejected.

2. STILL BLOCKED / NOT CLEANED (is_valid_drain_scene = true, is_cleaned = false):
   - Outdoor drain/street where heavy plastic trash, dense silt piles, choked grates, or severe standing floodwater is still clearly blocking flow:
     * is_valid_drain_scene = true
     * is_cleaned = false
     * residual_blockage_pct = 40 to 100

3. VERIFIED CLEANED (is_valid_drain_scene = true, is_cleaned = true):
   - Outdoor drain grate, culvert opening, channel, or street inlet that appears reasonably cleared and unobstructed (minor dampness or <= 25% light residue is acceptable):
     * is_valid_drain_scene = true
     * is_cleaned = true
     * residual_blockage_pct = 0 to 25

4. confidence_score: float between 0.0 and 1.0.
5. ai_summary: 1 concise operational sentence confirming cleanup quality or citing the exact rejection reason.
"""


class VisionGatekeeper:
    """Calls Gemini Vision API with strict JSON schemas for citizen & worker verification."""

    def __init__(self) -> None:
        self._client: genai.Client | None = None

    def _get_client(self) -> genai.Client:
        if not settings.GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY must be configured in backend/.env")
        if self._client is None:
            self._client = genai.Client(api_key=settings.GEMINI_API_KEY)
        return self._client

    def _invoke_vision_json(
        self,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
        response_schema: type[SchemaT],
    ) -> dict[str, Any]:
        safe_mime = mime_type if mime_type and mime_type.startswith("image/") else "image/jpeg"
        client = self._get_client()
        response = client.models.generate_content(
            model=VISION_MODEL,
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type=safe_mime),
                prompt,
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=response_schema,
                temperature=0.1,
            ),
        )
        raw_text = (response.text or "").strip()
        return json.loads(raw_text)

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

        parsed = self._invoke_vision_json(
            image_bytes=image_bytes,
            mime_type=mime_type,
            prompt=GATEKEEPER_PROMPT,
            response_schema=VisionVerdict,
        )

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

    def verify_cleanup_proof(
        self,
        image_bytes: bytes,
        mime_type: str = "image/jpeg",
    ) -> CleanupVerdict:
        """Audit a worker's after-cleaning proof photo to block fake/garbage/uncleaned uploads."""
        if not image_bytes:
            return CleanupVerdict(
                is_valid_drain_scene=False,
                is_cleaned=False,
                residual_blockage_pct=100,
                confidence_score=1.0,
                ai_summary="Rejected: empty cleanup proof image.",
            )

        parsed = self._invoke_vision_json(
            image_bytes=image_bytes,
            mime_type=mime_type,
            prompt=CLEANUP_GATEKEEPER_PROMPT,
            response_schema=CleanupVerdict,
        )

        is_valid_scene = bool(parsed.get("is_valid_drain_scene", False))
        residual_pct = min(100, max(0, int(parsed.get("residual_blockage_pct", 100))))
        is_cleaned = bool(parsed.get("is_cleaned", False))
        conf = min(1.0, max(0.0, float(parsed.get("confidence_score", 0.75))))
        summary = str(parsed.get("ai_summary", "")).strip() or (
            "Verified cleared drain." if is_cleaned else "Rejected invalid or uncleaned proof photo."
        )

        # Deterministic safety guardrails
        if not is_valid_scene:
            is_cleaned = False
            residual_pct = 100
        elif residual_pct > 35:
            is_cleaned = False

        return CleanupVerdict(
            is_valid_drain_scene=is_valid_scene,
            is_cleaned=is_cleaned,
            residual_blockage_pct=residual_pct,
            confidence_score=round(conf, 3),
            ai_summary=summary,
        )


vision_gatekeeper = VisionGatekeeper()
