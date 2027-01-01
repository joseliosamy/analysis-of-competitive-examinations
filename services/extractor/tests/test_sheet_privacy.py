from __future__ import annotations

import io
import math
from pathlib import Path
import sys
from unittest.mock import patch

import cv2
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app as extractor_app
from sheet_privacy import (
    NEUTRAL_CROP_FILENAME,
    build_sanitized_external_payload,
    detect_safe_grid_bbox,
    encode_clean_png,
    read_local_answer_sheet,
    sanitize_ocr_text_for_answers,
)


def _draw_synthetic_sheet(
    answers: list[str],
    choices: str = "ABCD",
    *,
    include_pii_header: bool = True,
    include_footer_signature: bool = True,
    rotate_deg: float = 0.0,
    blur_kernel: int = 0,
    weak_indices: set[int] | None = None,
    overlap_signature: bool = False,
) -> np.ndarray:
    """Draws a crisp synthetic bubble answer sheet with optional PII header/footer, tilt, blur, and double marks."""
    total = len(answers)
    header_h = 150 if include_pii_header else 30
    footer_h = 130 if include_footer_signature else 30
    row_h = 34
    grid_h = total * row_h + 30
    h = header_h + grid_h + footer_h
    w = 560
    img = np.full((h, w, 3), 255, dtype=np.uint8)

    if include_pii_header:
        cv2.putText(img, "NOME: FULANO DA SILVA", (30, 42), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (20, 20, 20), 2)
        cv2.putText(img, "CPF: 123.456.789-00", (30, 78), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (20, 20, 20), 2)
        # Simulated barcode block
        for bx in range(360, 520, 6):
            cv2.rectangle(img, (bx, 25), (bx + 2, 85), (0, 0, 0), -1)

    grid_top = header_h + 15
    weak = weak_indices or set()
    for idx, ans in enumerate(answers):
        yc = grid_top + idx * row_h + row_h // 2
        cv2.putText(img, f"{idx + 1:02d}", (45, yc + 6), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (40, 40, 40), 1)
        for c_idx, ch in enumerate(choices):
            xc = 140 + c_idx * 75
            cv2.circle(img, (xc, yc), 11, (30, 30, 30), 2)
            if (idx + 1) in weak and c_idx == 0:
                # Weak ambiguous smudge (~25% fill)
                cv2.circle(img, (xc, yc), 5, (70, 70, 70), -1)
            elif ans == "!":
                # Clearly visible double mark on A and B
                if c_idx in (0, 1):
                    cv2.circle(img, (xc, yc), 9, (10, 10, 10), -1)
            elif ans == ch:
                cv2.circle(img, (xc, yc), 9, (10, 10, 10), -1)

    if include_footer_signature:
        sig_y = header_h + grid_h + 55
        cv2.putText(img, "ASSINATURA DO CANDIDATO", (30, sig_y), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (20, 20, 20), 2)
        cv2.line(img, (30, sig_y + 25), (420, sig_y + 15), (15, 15, 15), 3)

    if overlap_signature:
        # Heavy scrawl crossing from top header straight through the marking grid (unsafe separation)
        for y in range(20, h - 20, 8):
            cv2.line(img, (20, y), (w - 20, y + 6), (10, 10, 10), 4)

    if abs(rotate_deg) > 0.01:
        # Draw horizontal guide rules so deskew can accurately estimate the sheet angle
        cv2.line(img, (30, grid_top - 10), (w - 30, grid_top - 10), (20, 20, 20), 2)
        cv2.line(img, (30, grid_top + total * row_h + 5), (w - 30, grid_top + total * row_h + 5), (20, 20, 20), 2)
        mat = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), rotate_deg, 1.0)
        img = cv2.warpAffine(img, mat, (w, h), borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255))

    if blur_kernel > 0:
        img = cv2.GaussianBlur(img, (blur_kernel, blur_kernel), 0)

    return img


def test_local_sheet_reads_clean_double_marks_and_sends_zero_external_payload():
    answers = ["A", "B", "C", "D", "-", "!", "A", "C", "D", "B"]
    img = _draw_synthetic_sheet(answers, "ABCD")
    raw = encode_clean_png(img)

    res = read_local_answer_sheet(raw, total=10, choices="ABCD", mode="MULTIPLE_CHOICE", mime_type="image/png")
    assert res.structure_known is True
    assert res.marks == "".join(answers)
    assert res.double_marks == [6]
    assert res.uncertain == []
    assert res.safe_separation is True
    assert res.audit_crop_bytes is not None
    # Decision 27: 0 external payload when all items are legible
    assert res.external_payload.should_send is False
    assert res.external_payload.mode == "NONE"
    assert res.external_payload.image_bytes is None
    # Audit crop must strip header & footer (height strictly smaller than original sheet)
    audit_arr = cv2.imdecode(np.frombuffer(res.audit_crop_bytes, np.uint8), cv2.IMREAD_COLOR)
    assert audit_arr.shape[0] < img.shape[0] - 120


def test_tilted_photo_deskews_and_recovers_marks_locally():
    answers = ["A", "D", "B", "C", "-", "A", "B", "D", "C", "A"]
    img = _draw_synthetic_sheet(answers, "ABCD", rotate_deg=4.5)
    raw = encode_clean_png(img)

    res = read_local_answer_sheet(raw, total=10, choices="ABCD", mode="MULTIPLE_CHOICE", mime_type="image/png")
    assert abs(res.deskew_angle) > 1.0
    assert res.structure_known is True
    assert res.marks == "".join(answers)
    assert res.external_payload.should_send is False


def test_minimal_transmission_crops_only_uncertain_rows_without_pii():
    answers = ["A", "B", "C", "D", "A", "B", "C", "D", "A", "B"]
    img = _draw_synthetic_sheet(answers, "ABCD", weak_indices={2, 5, 8})
    raw = encode_clean_png(img)

    res = read_local_answer_sheet(raw, total=10, choices="ABCD", mode="MULTIPLE_CHOICE", mime_type="image/png")
    assert res.structure_known is True
    assert res.uncertain == [2, 5, 8]
    assert res.external_payload.should_send is True
    assert res.external_payload.mode == "UNCERTAIN_ROWS"
    assert res.external_payload.filename == NEUTRAL_CROP_FILENAME
    assert res.external_payload.included_questions == [2, 5, 8]
    assert res.external_payload.image_bytes is not None
    crop_arr = cv2.imdecode(np.frombuffer(res.external_payload.image_bytes, np.uint8), cv2.IMREAD_COLOR)
    # 3 cropped rows must be a fraction of the full sheet height
    assert crop_arr.shape[0] < img.shape[0] * 0.35


def test_blurred_sheet_marks_uncertain_instead_of_guessing():
    answers = ["A", "B", "C", "D", "A", "B", "C", "D", "A", "B"]
    img = _draw_synthetic_sheet(answers, "ABCD", blur_kernel=15)
    raw = encode_clean_png(img)

    res = read_local_answer_sheet(raw, total=10, choices="ABCD", mode="MULTIPLE_CHOICE", mime_type="image/png")
    assert res.blurred is True
    assert res.marks == "?" * 10
    assert len(res.uncertain) == 10


def test_unsafe_overlapping_signature_blocks_external_transmission_completely():
    img = _draw_synthetic_sheet(["A"] * 10, "ABCD", overlap_signature=True)
    bbox, safe, _ = detect_safe_grid_bbox(img)
    assert safe is False
    assert bbox is None

    payload = build_sanitized_external_payload(img, structure_known=False, uncertain_numbers=[1, 2])
    assert payload.should_send is False
    assert payload.safe_separation is False
    assert payload.mode == "BLOCKED_UNSAFE"
    assert payload.image_bytes is None


def test_ocr_fallback_never_forwards_original_filename_or_raw_sheet_bytes():
    img = _draw_synthetic_sheet(["A", "B", "C", "D", "A", "B", "C", "D", "A", "B"], "ABCD")
    raw = encode_clean_png(img)
    captured: list[dict] = []

    def fake_ocr(image_bytes: bytes, *, file_name: str, mime_type: str):
        captured.append({"bytes": image_bytes, "file_name": file_name, "mime_type": mime_type})
        return {
            "pages_processed": 1,
            "requests_used": 1,
            "parsed_text": "NOME: MARIA CPF 123.456.789-00\n01 A\n02 B\nASSINATURA: MARIA",
        }

    with patch.object(extractor_app, "ocr_image_with_ocr_space", side_effect=fake_ocr):
        out = extractor_app._run_sheet_ocr_fallback(
            raw,
            file_name="maria-silva-cpf-12345678900.png",
            mime_type="image/png",
            suffix=".png",
            allow_ocr=True,
        )

    assert len(captured) == 1
    assert captured[0]["file_name"] == NEUTRAL_CROP_FILENAME
    assert "maria" not in captured[0]["file_name"].lower()
    assert captured[0]["bytes"] != raw  # Must be a freshly cropped PNG, never the original sheet
    assert "CPF" not in (out["ocr_text"] or "")
    assert "MARIA" not in (out["ocr_text"] or "")
    assert "01 A" in (out["ocr_text"] or "")


def test_sanitize_ocr_text_removes_pii_and_keeps_only_answers():
    raw_text = (
        "NOME DO CANDIDATO: JOSE DA SILVA\n"
        "CPF: 111.222.333-44\n"
        "EMAIL: jose@example.com\n"
        "01 A\n"
        "02 B\n"
        "ASSINATURA DO CANDIDATO: ________\n"
    )
    cleaned = sanitize_ocr_text_for_answers(raw_text)
    assert "JOSE" not in cleaned
    assert "111.222.333-44" not in cleaned
    assert "jose@example.com" not in cleaned
    assert "01 A" in cleaned and "02 B" in cleaned


def test_real_inss_2016_answer_sheet_reads_locally_with_zero_external_calls():
    sheet_path = Path(__file__).resolve().parents[3] / "poc" / "fixtures" / "inss-2016" / "folha_respostas.jpg"
    if not sheet_path.exists():
        pytest.skip("Fixture INSS 2016 ausente.")
    res = read_local_answer_sheet(
        sheet_path.read_bytes(),
        total=120,
        choices="CE",
        mode="TRUE_FALSE",
        mime_type="image/jpeg",
    )
    assert res.structure_known is True
    assert len(res.marks) == 120
    assert res.diagnostics["answered_local"] + res.diagnostics["blank_local"] >= 110
