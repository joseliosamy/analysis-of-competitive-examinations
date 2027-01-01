"""Local-first answer sheet reader and strict privacy crop sanitizer (Decisions 26 & 27).

Rules enforced here:
- Always read the answer sheet locally first (deskew, blur detection, OMR, double-mark detection).
- NEVER transmit the original image, original PDF, filename, EXIF/PDF metadata, hidden text,
  candidate name, CPF, registration code, barcode, or signature to external OCR/AI services.
- When structure is known and all items are legible: zero external payload is produced.
- When structure is known and k items are uncertain: crop ONLY those k marking rows into a fresh
  metadata-free PNG with a neutral filename ("crop-uncertain.png").
- When structure is unknown: isolate ONLY the marking grid after verifying safe separation from
  headers/signatures/barcodes. If safe separation fails, refuse external transmission completely.
"""
from __future__ import annotations

import io
import math
import re
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import pypdfium2 as pdfium

from extractors.omr_cebraspe import extract_cebraspe_omr


NEUTRAL_CROP_FILENAME = "grid-crop.png"
BLUR_LAPLACIAN_THRESHOLD = 45.0
MAX_DESKEW_DEGREES = 15.0

_PII_PATTERNS = [
    re.compile(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b"),  # CPF
    re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b"),  # Email
    re.compile(r"(?im)^.*(?:NOME|CANDIDATO|INSCRICAO|INSCRIÇÃO|CPF|RG|ASSINATURA|DOCUMENTO|IDENTIDADE).*$"),
]


@dataclass
class SanitizedExternalPayload:
    should_send: bool
    safe_separation: bool
    mode: str  # NONE | UNCERTAIN_ROWS | ISOLATED_GRID | BLOCKED_UNSAFE
    filename: str
    mime_type: str
    image_bytes: bytes | None
    included_questions: list[int] = field(default_factory=list)
    reason: str = ""


@dataclass
class LocalSheetReading:
    marks: str
    uncertain: list[int]
    double_marks: list[int]
    deskew_angle: float
    blur_score: float
    blurred: bool
    structure_known: bool
    safe_separation: bool
    audit_crop_bytes: bytes | None
    external_payload: SanitizedExternalPayload
    diagnostics: dict[str, Any] = field(default_factory=dict)


def decode_sheet_to_bgr(raw: bytes, mime_type: str = "") -> np.ndarray:
    """Decodes an uploaded image or first page of a PDF into a fresh BGR numpy array (no metadata)."""
    is_pdf = raw[:5] == b"%PDF-" or "pdf" in mime_type.lower()
    if is_pdf:
        with pdfium.PdfDocument(raw) as doc:
            if len(doc) == 0:
                raise ValueError("PDF do cartão de respostas vazio.")
            page = doc[0]
            try:
                bitmap = page.render(scale=2.0)
                pil_img = bitmap.to_pil().convert("RGB")
                rgb = np.array(pil_img)
                return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
            finally:
                page.close()
    arr = np.frombuffer(raw, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None or bgr.size == 0:
        raise ValueError("Não foi possível decodificar a imagem do cartão de respostas.")
    return bgr


def measure_blur_score(bgr: np.ndarray) -> float:
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(gray, cv2.CV_64F).var())


def deskew_bgr(bgr: np.ndarray) -> tuple[np.ndarray, float]:
    """Estimates small rotation angles from dominant horizontal grid lines and rotates upright."""
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 50, 150, apertureSize=3)
    h, w = gray.shape[:2]
    min_line = max(40, int(w * 0.18))
    lines = cv2.HoughLinesP(edges, 1, np.pi / 180.0, threshold=80, minLineLength=min_line, maxLineGap=15)
    if lines is None or len(lines) == 0:
        return bgr, 0.0

    angles: list[float] = []
    for x1, y1, x2, y2 in lines.reshape(-1, 4):
        dx, dy = int(x2) - int(x1), int(y2) - int(y1)
        if abs(dx) < 20:
            continue
        angle = math.degrees(math.atan2(dy, dx))
        if abs(angle) <= MAX_DESKEW_DEGREES:
            angles.append(angle)

    if not angles:
        return bgr, 0.0
    median_angle = float(np.median(angles))
    if abs(median_angle) < 0.35:
        return bgr, 0.0

    center = (w / 2.0, h / 2.0)
    matrix = cv2.getRotationMatrix2D(center, median_angle, 1.0)
    rotated = cv2.warpAffine(
        bgr,
        matrix,
        (w, h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(255, 255, 255),
    )
    return rotated, round(median_angle, 2)


def encode_clean_png(bgr: np.ndarray) -> bytes:
    """Encodes a fresh PNG with zero EXIF, XMP, IPTC, or source text layers."""
    ok, buf = cv2.imencode(".png", bgr, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    if not ok:
        raise ValueError("Falha ao gerar recorte sanitizado.")
    return bytes(buf.tobytes())


def sanitize_ocr_text_for_answers(text: str) -> str:
    """Strips candidate PII headers/CPFs/emails, keeping only question-answer lines."""
    if not text:
        return ""
    cleaned = text
    for pattern in _PII_PATTERNS:
        cleaned = pattern.sub("", cleaned)
    kept: list[str] = []
    for line in cleaned.splitlines():
        s = line.strip()
        if not s:
            continue
        if re.search(r"\b\d{1,3}\b", s) and re.search(r"\b[A-ECEX-]\b", s.upper()):
            kept.append(s)
    return "\n".join(kept)


def detect_safe_grid_bbox(bgr: np.ndarray) -> tuple[tuple[int, int, int, int] | None, bool, str]:
    """Detects the marking grid bounding box while excluding header/barcode/signature zones.

    Returns ((x0, y0, x1, y1) | None, safe_separation, reason).
    """
    h, w = bgr.shape[:2]
    if h < 80 or w < 80:
        return None, False, "Imagem muito pequena para isolar a grade com segurança."

    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    # Detect dark horizontal border rules or dense structured grid blocks.
    dark = (gray < 150).astype(np.uint8)
    row_density = dark.mean(axis=1)
    col_density = dark.mean(axis=0)

    # Check if top 12% has heavy header/barcode ink directly merged into the grid without whitespace gap.
    active_rows = np.where(row_density > 0.03)[0]
    active_cols = np.where(col_density > 0.03)[0]
    if len(active_rows) < 20 or len(active_cols) < 20:
        return None, False, "Grade de marcações não localizada com clareza."

    # Find horizontal separator whitespace gaps to strip top identification header and bottom signature.
    y_min = int(active_rows[0])
    y_max = int(active_rows[-1])
    x_min = max(0, int(active_cols[0]))
    x_max = min(w, int(active_cols[-1]) + 1)

    # Look for a clean whitespace band separating a header block (top 8%..40%) from the marking grid.
    low_density = row_density < 0.008
    header_cut = y_min
    best_gap_start = -1
    gap_run = 0
    for y in range(int(h * 0.08), int(h * 0.42)):
        if low_density[y]:
            gap_run += 1
            if gap_run >= max(6, int(h * 0.012)):
                best_gap_start = y
        else:
            if best_gap_start >= 0:
                header_cut = best_gap_start + 1
                break
            gap_run = 0

    # Look for a bottom signature/barcode separator in bottom 30%..95%.
    footer_cut = y_max + 1
    gap_run = 0
    for y in range(int(h * 0.92), int(h * 0.65), -1):
        if low_density[y]:
            gap_run += 1
            if gap_run >= max(6, int(h * 0.012)):
                footer_cut = y
                break
        else:
            gap_run = 0

    # Verify there is NOT continuous dense handwriting/signature crossing the top/bottom margins
    # when the sheet clearly has a header zone.
    grid_h = footer_cut - header_cut
    grid_w = x_max - x_min
    if grid_h < int(h * 0.25) or grid_w < int(w * 0.25):
        return None, False, "Separação segura entre cabeçalho/assinatura e grade falhou."

    # Check if dense ink (e.g. a handwritten signature scrawl) bridges the top header into the grid
    # without a clean whitespace separator.
    has_top_content = float(row_density[: max(1, int(h * 0.14))].max()) > 0.12
    has_clean_header_sep = header_cut > int(h * 0.10)
    heavy_overlay = float((row_density > 0.28).mean()) > 0.25
    if heavy_overlay:
        return None, False, "Anotações ou assinatura sobrepostas à grade impedem recorte seguro."
    if has_top_content and not has_clean_header_sep:
        # Allow ONLY if the image is already a clean cropped vertical-ruled grid (e.g. Cebraspe 4x30)
        top_cols = (dark[: int(h * 0.25), x_min:x_max].mean(axis=0) > 0.35).sum()
        mid_cols = (dark[int(h * 0.35) : int(h * 0.65), x_min:x_max].mean(axis=0) > 0.35).sum()
        if top_cols < 2 or abs(int(top_cols) - int(mid_cols)) > max(4, int(mid_cols)):
            return None, False, "Identificação/assinatura sobreposta à grade impede recorte seguro."

    return (x_min, header_cut, x_max, footer_cut), True, "Grade isolada sem cabeçalho ou assinatura."


def crop_uncertain_rows(
    bgr: np.ndarray,
    row_boxes: dict[int, tuple[int, int, int, int]],
    uncertain_numbers: list[int],
) -> bytes | None:
    """Builds a single metadata-free PNG containing ONLY the requested uncertain question rows."""
    crops: list[np.ndarray] = []
    h, w = bgr.shape[:2]
    max_w = 0
    for n in sorted(set(uncertain_numbers)):
        box = row_boxes.get(n)
        if not box:
            continue
        x0, y0, x1, y1 = box
        x0, y0 = max(0, x0), max(0, y0)
        x1, y1 = min(w, x1), min(h, y1)
        if x1 <= x0 + 4 or y1 <= y0 + 4:
            continue
        roi = bgr[y0:y1, x0:x1]
        crops.append(roi)
        max_w = max(max_w, roi.shape[1])

    if not crops:
        return None

    pad = 8
    total_h = sum(c.shape[0] + pad for c in crops) + pad
    canvas = np.full((total_h, max_w + 2 * pad, 3), 255, dtype=np.uint8)
    y_cursor = pad
    for roi in crops:
        rh, rw = roi.shape[:2]
        canvas[y_cursor : y_cursor + rh, pad : pad + rw] = roi
        y_cursor += rh + pad
    return encode_clean_png(canvas)


def build_sanitized_external_payload(
    bgr: np.ndarray,
    *,
    structure_known: bool,
    uncertain_numbers: list[int],
    row_boxes: dict[int, tuple[int, int, int, int]] | None = None,
) -> SanitizedExternalPayload:
    """Applies Decision 27 strictly before any external OCR.space or Gemini request."""
    if structure_known and not uncertain_numbers:
        return SanitizedExternalPayload(
            should_send=False,
            safe_separation=True,
            mode="NONE",
            filename=NEUTRAL_CROP_FILENAME,
            mime_type="image/png",
            image_bytes=None,
            included_questions=[],
            reason="Todas as marcações foram lidas localmente; envio externo desnecessário.",
        )

    if structure_known and uncertain_numbers:
        cropped = crop_uncertain_rows(bgr, row_boxes or {}, uncertain_numbers)
        if cropped is None:
            return SanitizedExternalPayload(
                should_send=False,
                safe_separation=False,
                mode="BLOCKED_UNSAFE",
                filename=NEUTRAL_CROP_FILENAME,
                mime_type="image/png",
                image_bytes=None,
                included_questions=[],
                reason="Não foi possível recortar com segurança apenas as linhas incertas.",
            )
        return SanitizedExternalPayload(
            should_send=True,
            safe_separation=True,
            mode="UNCERTAIN_ROWS",
            filename=NEUTRAL_CROP_FILENAME,
            mime_type="image/png",
            image_bytes=cropped,
            included_questions=sorted(set(uncertain_numbers)),
            reason=f"Recorte mínimo contendo apenas {len(set(uncertain_numbers))} marcação(ões) incerta(s).",
        )

    bbox, safe, reason = detect_safe_grid_bbox(bgr)
    if not safe or bbox is None:
        return SanitizedExternalPayload(
            should_send=False,
            safe_separation=False,
            mode="BLOCKED_UNSAFE",
            filename=NEUTRAL_CROP_FILENAME,
            mime_type="image/png",
            image_bytes=None,
            included_questions=[],
            reason=reason,
        )

    x0, y0, x1, y1 = bbox
    grid_crop = encode_clean_png(bgr[y0:y1, x0:x1])
    return SanitizedExternalPayload(
        should_send=True,
        safe_separation=True,
        mode="ISOLATED_GRID",
        filename=NEUTRAL_CROP_FILENAME,
        mime_type="image/png",
        image_bytes=grid_crop,
        included_questions=[],
        reason="Grade inteira isolada sem dados pessoais para reconhecimento de estrutura.",
    )


def _read_generic_bubble_grid(
    bgr: np.ndarray,
    total: int,
    choices: str,
    blurred: bool,
) -> tuple[list[str], list[int], list[int], dict[int, tuple[int, int, int, int]], bool]:
    """Local OpenCV bubble-grid reader for synthetic or standard single-column/multi-column sheets."""
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    bbox, safe, _ = detect_safe_grid_bbox(bgr)
    if not safe or bbox is None:
        return ["?"] * total, list(range(1, total + 1)), [], {}, False

    x0, y0, x1, y1 = bbox
    roi = gray[y0:y1, x0:x1]
    rh, rw = roi.shape[:2]
    num_choices = len(choices)
    if rh < total * 6 or rw < num_choices * 12:
        return ["?"] * total, list(range(1, total + 1)), [], {}, False

    # Detect circular/box bubble contours inside the isolated grid (filter out digit glyphs via circularity + size)
    _, thresh = cv2.threshold(roi, 180, 255, cv2.THRESH_BINARY_INV)
    contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    bubbles: list[tuple[int, int, int, int]] = []
    min_dim = max(10, int(min(rh, rw) * 0.025))
    max_dim = max(min_dim + 4, int(min(rh, rw) * 0.14))
    for cnt in contours:
        bx, by, bw, bh = cv2.boundingRect(cnt)
        if not (min_dim <= bw <= max_dim and min_dim <= bh <= max_dim):
            continue
        aspect = bw / float(max(1, bh))
        if not (0.72 <= aspect <= 1.38):
            continue
        perim = cv2.arcLength(cnt, True)
        area = cv2.contourArea(cnt)
        if perim <= 0 or area <= 0:
            continue
        circularity = 4.0 * math.pi * area / (perim * perim)
        if circularity >= 0.52:
            bubbles.append((bx, by, bw, bh))

    if len(bubbles) < total * num_choices * 0.8:
        return ["?"] * total, list(range(1, total + 1)), [], {}, False

    # Keep contours consistent with the median bubble size (drops small digit loops like "0")
    med_w = float(np.median([b[2] for b in bubbles]))
    med_h = float(np.median([b[3] for b in bubbles]))
    bubbles = [
        b for b in bubbles
        if 0.65 * med_w <= b[2] <= 1.35 * med_w and 0.65 * med_h <= b[3] <= 1.35 * med_h
    ]

    # Cluster bubbles into rows by y-center
    bubbles.sort(key=lambda b: b[1] + b[3] / 2.0)
    median_h = float(np.median([b[3] for b in bubbles])) if bubbles else 12.0
    rows: list[list[tuple[int, int, int, int]]] = []
    for b in bubbles:
        yc = b[1] + b[3] / 2.0
        if rows and abs(yc - (rows[-1][0][1] + rows[-1][0][3] / 2.0)) <= median_h * 0.65:
            rows[-1].append(b)
        else:
            rows.append([b])

    # If a row still includes a digit contour on the left, keep the rightmost `num_choices` aligned columns
    valid_rows = [sorted(r, key=lambda b: b[0])[-num_choices:] for r in rows if len(r) >= num_choices]
    if len(valid_rows) != total:
        return ["?"] * total, list(range(1, total + 1)), [], {}, False

    marks: list[str] = []
    uncertain: list[int] = []
    double_marks: list[int] = []
    row_boxes: dict[int, tuple[int, int, int, int]] = {}

    for idx, row in enumerate(valid_rows, start=1):
        rx0 = x0 + max(0, row[0][0] - 8)
        rx1 = x0 + min(rw, row[-1][0] + row[-1][2] + 8)
        ry0 = y0 + max(0, min(b[1] for b in row) - 4)
        ry1 = y0 + min(rh, max(b[1] + b[3] for b in row) + 4)
        row_boxes[idx] = (rx0, ry0, rx1, ry1)

        fills: list[float] = []
        for bx, by, bw, bh in row:
            pad_x = max(1, bw // 5)
            pad_y = max(1, bh // 5)
            inner = roi[by + pad_y : by + bh - pad_y, bx + pad_x : bx + bw - pad_x]
            fill = float((inner < 130).mean()) if inner.size > 0 else 0.0
            fills.append(fill)

        filled = [i for i, f in enumerate(fills) if f >= 0.42]
        ambiguous = [i for i, f in enumerate(fills) if 0.18 <= f < 0.42]

        if len(filled) >= 2 and not blurred:
            # Clearly visible double mark (not a reading error): flag as double mark (wrong/invalid)
            double_marks.append(idx)
            marks.append("!")
        elif len(filled) == 1 and not ambiguous and not blurred:
            marks.append(choices[filled[0]])
        elif not filled and not ambiguous and not blurred:
            marks.append("-")
        else:
            uncertain.append(idx)
            marks.append("?")

    return marks, uncertain, double_marks, row_boxes, True


def read_local_answer_sheet(
    raw: bytes,
    *,
    total: int,
    choices: str,
    mode: str,
    mime_type: str = "",
) -> LocalSheetReading:
    """Reads an uploaded answer sheet (photo or PDF) locally first with full privacy guards."""
    bgr = decode_sheet_to_bgr(raw, mime_type=mime_type)
    upright, angle = deskew_bgr(bgr)
    blur = measure_blur_score(upright)
    blurred = blur < BLUR_LAPLACIAN_THRESHOLD

    marks = ["?"] * total
    uncertain: list[int] = []
    double_marks: list[int] = []
    row_boxes: dict[int, tuple[int, int, int, int]] = {}
    structure_known = False

    # 1. Dedicated Cebraspe 4x30 C/E OMR path
    if mode == "TRUE_FALSE" and choices == "CE" and total == 120:
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
            tmp_path = Path(tmp.name)
            tmp.write(encode_clean_png(upright))
        try:
            omr = extract_cebraspe_omr(tmp_path)
            if len(omr.items) == 120:
                structure_known = True
                h, w = upright.shape[:2]
                for n in range(1, 121):
                    item = omr.items[n]
                    col_idx = (n - 1) // 30
                    row_idx = (n - 1) % 30
                    cx0 = int(w * (col_idx * 0.25))
                    cx1 = int(w * ((col_idx + 1) * 0.25))
                    cy0 = int(h * (0.04 + (row_idx / 30.0) * 0.92))
                    cy1 = min(h, cy0 + max(18, int(h / 28)))
                    row_boxes[n] = (cx0, cy0, cx1, cy1)

                    if item.status == "ANSWERED" and item.value in ("TRUE", "FALSE") and not blurred:
                        marks[n - 1] = "C" if item.value == "TRUE" else "E"
                    elif item.status == "BLANK" and not blurred:
                        marks[n - 1] = "-"
                    elif item.fill_c >= 0.45 and item.fill_e >= 0.45 and not blurred:
                        double_marks.append(n)
                        marks[n - 1] = "!"
                    else:
                        uncertain.append(n)
                        marks[n - 1] = "?"
        except Exception:
            structure_known = False
        finally:
            tmp_path.unlink(missing_ok=True)

    # 2. Generic local bubble grid reader (covers A-D, A-E, and non-120 C/E sheets)
    if not structure_known:
        g_marks, g_unc, g_dbl, g_boxes, g_known = _read_generic_bubble_grid(
            upright, total, choices, blurred
        )
        marks, uncertain, double_marks, row_boxes, structure_known = (
            g_marks,
            g_unc,
            g_dbl,
            g_boxes,
            g_known,
        )

    # Audit crop (Decision 26): ONLY the isolated marking grid, zero PII, zero metadata
    bbox, safe_sep, _ = detect_safe_grid_bbox(upright)
    audit_crop_bytes: bytes | None = None
    if safe_sep and bbox is not None:
        x0, y0, x1, y1 = bbox
        audit_crop_bytes = encode_clean_png(upright[y0:y1, x0:x1])

    # Minimal external payload (Decision 27)
    external = build_sanitized_external_payload(
        upright,
        structure_known=structure_known,
        uncertain_numbers=uncertain,
        row_boxes=row_boxes,
    )

    return LocalSheetReading(
        marks="".join(marks),
        uncertain=sorted(set(uncertain)),
        double_marks=sorted(set(double_marks)),
        deskew_angle=angle,
        blur_score=round(blur, 2),
        blurred=blurred,
        structure_known=structure_known,
        safe_separation=safe_sep,
        audit_crop_bytes=audit_crop_bytes,
        external_payload=external,
        diagnostics={
            "total": total,
            "choices": choices,
            "answered_local": sum(1 for m in marks if m in choices),
            "blank_local": marks.count("-"),
            "double_marks_count": len(double_marks),
            "uncertain_count": len(uncertain),
            "external_mode": external.mode,
            "external_should_send": external.should_send,
        },
    )
