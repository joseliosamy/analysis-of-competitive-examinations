"""Background objective question & shared support material extractor (Decisions 1, 3, 5, 16, 20, 21).

Runs strictly AFTER the objective score is already computed/displayed so stem or layout issues
never delay the candidate's score. Separates cover instructions and essay/discursive pages BEFORE
identifying objective items (Decision 20) and validates provisional crops via question_crop_guard
(Decision 21).
"""
from __future__ import annotations

import base64
import io
import json
import os
import re
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import closing
from pathlib import Path
from typing import Any

import pypdfium2 as pdfium

from parallel_key import _is_unusable_text
from question_crop_guard import (
    is_cover_instruction_text,
    is_discursive_or_essay_section,
    validate_provisional_question_crop,
)

# Matches an objective question heading at line start:
# - Inline: "1.", "01 -", "QUESTÃO 14:", "14)"
# - Standalone: "1", "QUESTÃO 14" (common in Cesgranrio / Cebraspe / FGV)
_Q_START_RE = re.compile(
    r"(?m)^\s*(?:QUEST[AÃ]O\s+)?0*(\d{1,3})\s*(?:[.):–—-](?=\s*\S)|$)",
    re.IGNORECASE,
)

# Some digital booklets place a rule of underscores after every question number.
# PDF text already has the correct reading order in this format.
_RULED_QUESTION_RE = re.compile(r"(?im)^QUEST[AÃ]O[ \t]+(\d{1,3})[ \t]*_{3,}[ \t]*$")

# Running header/footer noise that often follows a standalone page number
_RUNNING_NOISE_RE = re.compile(
    r"^(?:BANCO\s+DO\s+BRASIL|GABARITO\s+\d+|PROVA\s+[A-Z0-9]|AGENTE\s+|CONCURSO\s+P[UÚ]BLICO|"
    r"P[AÁ]GINA\s+\d+|CADERNO\s+|TRIBUNAL\s+DE\s+JUSTI[CÇ]A|MINIST[EÉ]RIO\s+|INSTITUTO\s+)",
    re.IGNORECASE,
)

# Matches alternative lines (A) ... / (A) ... / a) ... / A. ...
_OPT_LINE_RE = re.compile(r"(?m)^\s*(?:\(([A-Ea-e])\)|([A-Ea-e])\s*[).])\s+(.+)$")

# Matches shared support text links (e.g. "Texto para as questões 1 a 10", "questões de números 01 a 11")
_MATERIAL_RANGE_RE = re.compile(
    r"(?:TEXTO|TEXTOS|LEIA\s+O\s+TEXTO|CONSIDERE\s+O\s+TEXTO|QUESTIONS?)\b.{0,80}?"
    r"(?:QUEST[OÕ]ES|ITENS|NUMEROS|NÚMEROS|THROUGH)?\s*0*(\d{1,3})\s*(?:A|AT[EÉ]|THROUGH|-)\s*0*(\d{1,3})\b",
    re.IGNORECASE,
)

# Line-number prefixes inside reading passages (e.g. "5 de justiceiros...", "10 texto...")
_PASSAGE_LINE_NUM_RE = re.compile(r"^\s*(?:5|10|15|20|25|30|35|40)\s+[a-zà-ÿ]")


def _extract_pages_fast(raw: bytes, max_pages: int = 120) -> list[str]:
    pages: list[str] = []
    with pdfium.PdfDocument(raw) as doc:
        limit = min(len(doc), max_pages)
        for idx in range(limit):
            with closing(doc[idx]) as page:
                with closing(page.get_textpage()) as tp:
                    txt = (tp.get_text_bounded() or "").replace("\r\n", "\n").replace("\r", "\n")
                    pages.append(txt.strip())
    return pages


def _rebuild_column_lines(col_words: list[dict[str, Any]], *, bucket_div: float = 4.0, y_tol: float = 5.0) -> str:
    col_words.sort(key=lambda d: (round(float(d["top"]) / max(bucket_div, 1.0)), float(d["x0"])))
    lines: list[str] = []
    cur_y: float | None = None
    cur_tokens: list[str] = []
    for wd in col_words:
        ty = float(wd["top"])
        if cur_y is None or abs(ty - cur_y) <= y_tol:
            cur_tokens.append(str(wd["text"]))
            cur_y = ty if cur_y is None else cur_y
        else:
            lines.append(" ".join(cur_tokens))
            cur_tokens = [str(wd["text"])]
            cur_y = ty
    if cur_tokens:
        lines.append(" ".join(cur_tokens))
    return "\n".join(lines)


def _reorder_two_column_words(words: list[dict[str, Any]], page_width: float | None = None) -> str | None:
    if len(words) < 40:
        return None
    is_pdf_points = page_width is not None and page_width > 0
    max_x = max(float(w["x1"]) for w in words)
    min_x = min(float(w["x0"]) for w in words)
    w = float(page_width) if is_pdf_points else (max_x + min_x)
    mid = w * 0.5
    margin = 8.0 if is_pdf_points else max(8.0, w * 0.015)
    straddle_pad = 12.0 if is_pdf_points else margin * 1.4
    straddle_ratio = 0.08 if is_pdf_points else 0.10
    left = [wd for wd in words if float(wd["x1"]) <= mid + margin]
    right = [wd for wd in words if float(wd["x0"]) >= mid - margin and wd not in left]
    straddling = [
        wd for wd in words if float(wd["x0"]) < mid - straddle_pad and float(wd["x1"]) > mid + straddle_pad
    ]
    if len(left) >= 20 and len(right) >= 20 and len(straddling) <= max(6, int(len(words) * straddle_ratio)):
        if is_pdf_points:
            return _rebuild_column_lines(left, bucket_div=4.0, y_tol=5.0) + "\n" + _rebuild_column_lines(right, bucket_div=4.0, y_tol=5.0)
        heights = [max(1.0, float(wd.get("bottom", wd["top"])) - float(wd["top"])) for wd in words]
        med_h = sorted(heights)[len(heights) // 2] if heights else 10.0
        y_tol = max(5.0, min(18.0, med_h * 0.65))
        return _rebuild_column_lines(left, bucket_div=y_tol, y_tol=y_tol) + "\n" + _rebuild_column_lines(right, bucket_div=y_tol, y_tol=y_tol)
    return None


def _extract_two_column_page_text(raw: bytes, page_indices: list[int]) -> dict[int, str]:
    """Re-reads 2-column pages left-column-first using pdfplumber word geometry."""
    if not page_indices:
        return {}
    import pdfplumber

    out: dict[int, str] = {}
    with pdfplumber.open(io.BytesIO(raw)) as pdf:
        for idx in page_indices:
            if idx < 0 or idx >= len(pdf.pages):
                continue
            page = pdf.pages[idx]
            words = page.extract_words(keep_blank_chars=False, use_text_flow=False) or []
            reordered = _reorder_two_column_words(words, page_width=float(page.width or 595.0))
            if reordered:
                out[idx] = reordered
    return out


def _ocr_scanned_exam_pages(exam_bytes: bytes, page_count: int) -> list[str]:
    """Runs OCR.space on scanned/garbled exam PDFs and restores 2-column reading order."""
    ocr_key = os.environ.get("OCR_SPACE_API_KEY", "").strip()
    if not ocr_key:
        return []
    from ocr_space import ocr_pdf_with_ocr_space

    with tempfile.TemporaryDirectory() as tmpdir:
        in_pdf = Path(tmpdir) / "exam.pdf"
        out_pdf = Path(tmpdir) / "exam_ocr.pdf"
        in_pdf.write_bytes(exam_bytes)
        res = ocr_pdf_with_ocr_space(
            in_pdf,
            out_pdf,
            api_key=ocr_key,
            chars_before_ocr=0,
            pages_total=page_count,
            corrupted_font_detected=True,
        )
    parsed_pages = str(res.get("parsed_text") or "").split("\f")
    overlay_pages: list[list[dict[str, Any]]] = list(res.get("overlay_pages") or [])
    pages_out: list[str] = []
    for idx in range(max(page_count, len(parsed_pages))):
        raw_txt = parsed_pages[idx].strip() if idx < len(parsed_pages) else ""
        words = overlay_pages[idx] if idx < len(overlay_pages) else []
        reordered = _reorder_two_column_words(words) if words else None
        pages_out.append((reordered or raw_txt).strip())
    return pages_out[:page_count]


def _guess_candidate_pages_for_missing(
    missing_numbers: list[int],
    found_questions: list[dict[str, Any]],
    objective_page_numbers: list[int],
) -> dict[int, list[int]]:
    """Maps each missing question number to 1-2 likely 1-based page numbers using neighbors."""
    if not missing_numbers or not objective_page_numbers:
        return {}
    found_by_num = {int(q["questionNumber"]): int(q["pageNumber"]) for q in found_questions}
    sorted_found = sorted(found_by_num.items())
    first_obj = objective_page_numbers[0]
    last_obj = objective_page_numbers[-1]
    by_page: dict[int, list[int]] = {}

    for q_num in missing_numbers:
        prev_page = first_obj
        next_page = last_obj
        for fn, fp in sorted_found:
            if fn < q_num:
                prev_page = fp
            elif fn > q_num:
                next_page = fp
                break
        if prev_page > next_page:
            prev_page, next_page = next_page, prev_page
        # Keep candidate pages tight around neighbor anchors to avoid redundant Vision calls
        cand = [p for p in objective_page_numbers if prev_page <= p <= next_page]
        if not cand:
            cand = [prev_page]
        for p in cand[:3]:
            by_page.setdefault(p, []).append(q_num)
    return by_page


def _render_pdf_page_jpeg(raw: bytes, page_index: int, scale: float = 1.75) -> bytes:
    with pdfium.PdfDocument(raw) as doc:
        with closing(doc[page_index]) as page:
            pil = page.render(scale=scale).to_pil().convert("RGB")
            buf = io.BytesIO()
            pil.save(buf, format="JPEG", quality=85, optimize=True)
            return buf.getvalue()


def _rescue_missing_page_with_gemini(
    exam_bytes: bytes,
    page_num: int,
    target_numbers: list[int],
    choices: str,
    mode: str,
    *,
    page_jpeg: bytes | None = None,
) -> list[dict[str, Any]]:
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not gemini_key or not target_numbers:
        return []
    import httpx

    jpg = page_jpeg if page_jpeg is not None else _render_pdf_page_jpeg(exam_bytes, page_num - 1, scale=1.75)
    model = os.environ.get("GEMINI_CLASSIFIER_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
    nums_str = ", ".join(str(n) for n in sorted(target_numbers))
    opts_note = (
        "Retorne lista vazia em options (prova Certo/Errado)."
        if mode == "TRUE_FALSE"
        else f"Extraia todas as alternativas visiveis ({choices}) com key e text (transcreva fracoes como a/b)."
    )
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            f"Extraia APENAS as questoes de numero [{nums_str}] que aparecem nesta pagina de prova "
                            f"de concurso publico. Se alguma delas nao estiver nesta pagina, omita-a. "
                            f"{opts_note} Transcreva fielmente o enunciado em statement sem inventar conteudo."
                        )
                    },
                    {"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(jpg).decode()}},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0,
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "properties": {
                    "questions": {
                        "type": "ARRAY",
                        "items": {
                            "type": "OBJECT",
                            "properties": {
                                "questionNumber": {"type": "INTEGER"},
                                "statement": {"type": "STRING"},
                                "options": {
                                    "type": "ARRAY",
                                    "items": {
                                        "type": "OBJECT",
                                        "properties": {
                                            "key": {"type": "STRING"},
                                            "text": {"type": "STRING"},
                                        },
                                        "required": ["key", "text"],
                                    },
                                },
                            },
                            "required": ["questionNumber", "statement", "options"],
                        },
                    }
                },
                "required": ["questions"],
            },
        },
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}"
    resp = None
    raw_txt = ""
    for attempt in range(3):
        try:
            if attempt > 0:
                payload["generationConfig"]["temperature"] = 0.15
                payload["contents"][0]["parts"][0]["text"] = (
                    f"Analise esta pagina de prova de concurso e estruture APENAS as questoes [{nums_str}] "
                    f"em JSON. {opts_note} Para tabelas, inclua os dados necessarios no statement."
                )
            resp = httpx.post(url, json=payload, timeout=55.0)
            if resp.is_success:
                body = resp.json()
                raw_txt = "".join(
                    p.get("text", "")
                    for p in body.get("candidates", [{}])[0].get("content", {}).get("parts", [])
                    if not p.get("thought")
                ).strip()
                if raw_txt:
                    break
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
                continue
            return []
        except Exception:
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
                continue
            return []
    if not raw_txt:
        return []
    try:
        parsed = json.loads(raw_txt)
    except Exception:
        return []
    allowed_nums = set(target_numbers)
    allowed_keys = set(choices)
    rescued: list[dict[str, Any]] = []
    for item in parsed.get("questions", []):
        q_num = int(item.get("questionNumber") or 0)
        if q_num not in allowed_nums:
            continue
        stmt = re.sub(r"\s+", " ", str(item.get("statement") or "")).strip()
        if len(stmt) < 8:
            continue
        opts = []
        if mode != "TRUE_FALSE":
            seen: set[str] = set()
            for opt in item.get("options") or []:
                k = str(opt.get("key") or "").strip().upper()[:1]
                t = re.sub(r"\s+", " ", str(opt.get("text") or "")).strip()
                if k in allowed_keys and k not in seen and t:
                    seen.add(k)
                    opts.append({"key": k, "text": t})
        rescued.append(
            {
                "questionNumber": q_num,
                "pageNumber": page_num,
                "statement": stmt[:4000],
                "options": opts,
            }
        )
    return rescued


def _split_second_option_block(block: str, choices: str) -> tuple[str, str] | None:
    """When OCR drops a single question number between q and q+2, splits at the end of q's last option."""
    if choices == "CE":
        return None
    allowed = set(choices)
    last_letter = choices[-1]
    matches = [m for m in _OPT_LINE_RE.finditer(block) if ((m.group(1) or m.group(2) or "").upper() in allowed)]
    if len(matches) < len(choices) * 2:
        return None
    # Find the first full option sequence ending at last_letter followed later by a second "(A)"
    first_end_idx = None
    seen: set[str] = set()
    for i, m in enumerate(matches):
        letter = (m.group(1) or m.group(2) or "").upper()
        if letter == "A" and seen and last_letter in seen:
            first_end_idx = i
            break
        seen.add(letter)
    if first_end_idx is None:
        return None
    # Split right after the line of the last option before the second "(A)" block
    prev_opt = matches[first_end_idx - 1]
    after_prev_end = block.find("\n", prev_opt.end())
    if after_prev_end == -1:
        return None
    first_part = block[:after_prev_end].strip()
    second_part = block[after_prev_end:].strip()
    # Strip trailing running headers/discipline banners before the second stem if present
    second_lines = [
        ln for ln in second_part.splitlines()
        if not _RUNNING_NOISE_RE.match(ln.strip())
    ]
    second_part = "\n".join(second_lines).strip()
    if len(second_part) < 20:
        return None
    return first_part, second_part


def _parse_options_from_block(block: str, choices: str) -> tuple[str, list[dict[str, str]]]:
    if choices == "CE":
        return block.strip(), []
    allowed = set(choices)
    matches = list(_OPT_LINE_RE.finditer(block))
    filtered = [m for m in matches if ((m.group(1) or m.group(2) or "").upper() in allowed)]
    if len(filtered) < 2:
        return block.strip(), []

    # Find the last clean sequential A..D / A..E group inside the block
    first_a = next((i for i, m in enumerate(filtered) if (m.group(1) or m.group(2) or "").upper() == "A"), None)
    if first_a is None:
        return block.strip(), []

    chosen = filtered[first_a:]
    stem = block[: chosen[0].start()].strip()
    opts: list[dict[str, str]] = []
    seen_keys: set[str] = set()
    for i, m in enumerate(chosen):
        key = (m.group(1) or m.group(2) or "").upper()
        if key in seen_keys:
            break
        seen_keys.add(key)
        end = chosen[i + 1].start() if i + 1 < len(chosen) else len(block)
        raw_opt = block[m.start() : end].strip()
        # Strip leading option label
        text = re.sub(r"^\s*(?:\([A-Ea-e]\)|[A-Ea-e]\s*[).])\s*", "", raw_opt).strip()
        text = re.sub(r"\s+", " ", text)
        opts.append({"key": key, "text": text})
    return stem, opts


def extract_objective_questions_background(
    exam_bytes: bytes,
    *,
    expected_total: int,
    choices: str = "ABCDE",
    mode: str = "MULTIPLE_CHOICE",
    booklet_id: str = "local-booklet",
    allow_external_ocr: bool = True,
) -> dict[str, Any]:
    """Extracts objective stems, options, and shared materials in background without blocking score."""
    started = time.perf_counter()
    raw_pages = _extract_pages_fast(exam_bytes)
    usable_native_pages = sum(1 for txt in raw_pages if not _is_unusable_text(txt))
    used_external_ocr = False
    vision_rescued_numbers: list[int] = []

    if allow_external_ocr and raw_pages and usable_native_pages < max(1, len(raw_pages) // 2):
        ocr_pages = _ocr_scanned_exam_pages(exam_bytes, len(raw_pages))
        if ocr_pages:
            raw_pages = ocr_pages
            used_external_ocr = True

    skipped_cover_pages: list[int] = []
    skipped_discursive_pages: list[int] = []
    objective_page_indices: list[int] = []

    for idx, txt in enumerate(raw_pages):
        page_num = idx + 1
        if not txt.strip():
            continue
        # Page 1/2 cover instructions are separated before objective extraction (Decision 20)
        if page_num <= 2 and is_cover_instruction_text(txt):
            skipped_cover_pages.append(page_num)
            continue
        # Essay / discursive pages are excluded before identifying objective items (Decision 20)
        if is_discursive_or_essay_section(txt):
            skipped_discursive_pages.append(page_num)
            continue
        objective_page_indices.append(idx)

    native_headers = [
        int(match[1])
        for idx in objective_page_indices
        for match in _RULED_QUESTION_RE.finditer(raw_pages[idx])
    ]
    has_complete_ruled_headers = (
        not used_external_ocr and native_headers == list(range(1, expected_total + 1))
    )

    # Preserve native order when explicit headers already cover the entire booklet.
    two_col_map = (
        {}
        if used_external_ocr or has_complete_ruled_headers
        else _extract_two_column_page_text(exam_bytes, objective_page_indices)
    )

    materials: list[dict[str, Any]] = []
    combined_chunks: list[tuple[int, str]] = []
    for idx in objective_page_indices:
        page_num = idx + 1
        page_txt = two_col_map.get(idx, raw_pages[idx])
        for m in _MATERIAL_RANGE_RE.finditer(page_txt):
            start_q, end_q = int(m.group(1)), int(m.group(2))
            if 1 <= start_q <= end_q <= expected_total:
                excerpt = page_txt[m.start() : min(len(page_txt), m.start() + 900)].strip()
                materials.append(
                    {
                        "pageNumber": page_num,
                        "fromQuestion": start_q,
                        "toQuestion": end_q,
                        "excerpt": excerpt[:600],
                    }
                )
        combined_chunks.append((page_num, page_txt))

    # Build linear text with page markers so cross-page questions stay intact
    full_lines: list[tuple[int, str]] = []
    for page_num, ptxt in combined_chunks:
        for line in ptxt.splitlines():
            clean = line.strip()
            # Ignore standalone math-scratchpad headers ("RASCUNHO" / "R A S C U N H O") on objective pages
            if not clean or re.fullmatch(r"R\s*A\s*S\s*C\s*U\s*N\s*H\s*O", clean, re.IGNORECASE):
                continue
            full_lines.append((page_num, clean))

    # Locate monotonic objective question anchors 1..expected_total
    anchors: list[tuple[int, int, int]] = []  # (q_num, line_index, page_num)
    seen_q: set[int] = set()
    last_q = 0
    for line_idx, (page_num, line) in enumerate(full_lines):
        if has_complete_ruled_headers:
            match = _RULED_QUESTION_RE.fullmatch(line)
            if match:
                q_num = int(match[1])
                full_lines[line_idx] = (page_num, f"{q_num}.")
                anchors.append((q_num, line_idx, page_num))
            continue
        if _PASSAGE_LINE_NUM_RE.match(line):
            continue
        m = _Q_START_RE.match(line)
        if not m:
            continue
        q_num = int(m.group(1))
        if q_num < 1 or q_num > expected_total or q_num in seen_q:
            continue
        is_standalone = bool(re.fullmatch(r"(?:QUEST[AÃ]O\s+)?0*\d{1,3}", line, re.IGNORECASE))
        if is_standalone:
            next_line = full_lines[line_idx + 1][1] if line_idx + 1 < len(full_lines) else ""
            if not next_line or _RUNNING_NOISE_RE.match(next_line):
                continue
            # Reject stray standalone page numbers that don't lead into an option block (for MC)
            if mode != "TRUE_FALSE":
                lookahead = "\n".join(l for _, l in full_lines[line_idx + 1 : min(len(full_lines), line_idx + 45)])
                if not _OPT_LINE_RE.search(lookahead):
                    continue
        # Guard against random stray numbers jumping way ahead or backwards out of sequence
        if last_q == 0 and q_num > 5:
            continue
        if last_q > 0 and (q_num < last_q or q_num > last_q + 12):
            continue
        # Reject cover/essay false positives even if they appeared inside an objective page
        preview = "\n".join(l for _, l in full_lines[line_idx : min(len(full_lines), line_idx + 18)])
        if is_cover_instruction_text(preview) or is_discursive_or_essay_section(preview):
            continue
        seen_q.add(q_num)
        last_q = q_num
        anchors.append((q_num, line_idx, page_num))

    questions: list[dict[str, Any]] = []
    extracted_count = 0
    crop_validated_count = 0

    def _append_parsed_question(q_num: int, page_num: int, raw_block: str, synthesized_header: bool = False) -> None:
        nonlocal extracted_count, crop_validated_count
        stem, options = _parse_options_from_block(raw_block, choices)
        clean_stem = re.sub(
            rf"^(?:QUEST[AÃ]O\s+)?0*{q_num}\s*[.)–—-]?\s*", "", stem, flags=re.IGNORECASE
        ).strip()
        check_text = f"{q_num}. {raw_block}" if synthesized_header else raw_block
        crop_check = validate_provisional_question_crop(
            question_number=q_num,
            crop_text=check_text,
            booklet_id=booklet_id,
            expected_booklet_id=booklet_id,
            evaluation_mode="TRUE_FALSE" if mode == "TRUE_FALSE" else "MULTIPLE_CHOICE",
        )
        has_valid_mc = mode == "TRUE_FALSE" or len(options) >= min(4, len(choices))
        status = (
            "EXTRACTED"
            if (len(clean_stem) >= 12 and has_valid_mc)
            else ("PROVISIONAL_CROP_ONLY" if crop_check.safe_crop else "PENDING_RECOVERY")
        )
        if status == "EXTRACTED":
            extracted_count += 1
        if crop_check.safe_crop:
            crop_validated_count += 1
        questions.append(
            {
                "questionNumber": q_num,
                "pageNumber": page_num,
                "statement": clean_stem[:4000] if clean_stem else None,
                "options": options,
                "cropValid": crop_check.safe_crop,
                "cropReason": crop_check.reason,
                "status": status,
            }
        )

    for pos, (q_num, start_idx, page_num) in enumerate(anchors):
        end_idx = anchors[pos + 1][1] if pos + 1 < len(anchors) else len(full_lines)
        next_q_num = anchors[pos + 1][0] if pos + 1 < len(anchors) else expected_total + 1
        block_text = "\n".join(l for _, l in full_lines[start_idx:end_idx]).strip()

        # Deterministic single-gap splitter: if OCR dropped number q_num+1 inside this block, split at option boundary
        if next_q_num == q_num + 2 and mode != "TRUE_FALSE":
            split_pair = _split_second_option_block(block_text, choices)
            if split_pair is not None:
                first_block, second_block = split_pair
                _append_parsed_question(q_num, page_num, first_block)
                _append_parsed_question(q_num + 1, page_num, second_block, synthesized_header=True)
                continue

        _append_parsed_question(q_num, page_num, block_text)

    missing_numbers = sorted(set(range(1, expected_total + 1)) - {q["questionNumber"] for q in questions})

    # Targeted Gemini Vision rescue ONLY for missing/incomplete questions on scanned/garbled PDFs
    if allow_external_ocr and used_external_ocr and os.environ.get("GEMINI_API_KEY", "").strip():
        incomplete_nums = [
            q["questionNumber"]
            for q in questions
            if q["status"] != "EXTRACTED"
        ]
        to_rescue = sorted(set(missing_numbers) | set(incomplete_nums))
        if to_rescue and len(to_rescue) <= max(15, expected_total // 2):
            obj_page_nums = [idx + 1 for idx in objective_page_indices]
            by_page = _guess_candidate_pages_for_missing(to_rescue, questions, obj_page_nums)
            # Pre-render candidate pages on the main thread (PDFium is not thread-safe)
            rendered_jpegs: dict[int, bytes] = {}
            for page_num in by_page:
                try:
                    rendered_jpegs[page_num] = _render_pdf_page_jpeg(exam_bytes, page_num - 1, scale=1.75)
                except Exception:
                    continue
            rescued_map: dict[int, dict[str, Any]] = {}
            with ThreadPoolExecutor(max_workers=min(2, max(1, len(by_page)))) as pool:
                futures = {
                    pool.submit(
                        _rescue_missing_page_with_gemini,
                        exam_bytes,
                        page_num,
                        nums,
                        choices,
                        mode,
                        page_jpeg=rendered_jpegs.get(page_num),
                    ): page_num
                    for page_num, nums in by_page.items()
                }
                for fut in as_completed(futures):
                    try:
                        items = fut.result()
                    except Exception:
                        items = []
                    for it in items:
                        qn = it["questionNumber"]
                        prev = rescued_map.get(qn)
                        if prev is None or len(it["options"]) > len(prev["options"]) or (
                            len(it["options"]) == len(prev["options"]) and len(it["statement"]) > len(prev["statement"])
                        ):
                            rescued_map[qn] = it

            if rescued_map:
                by_num = {q["questionNumber"]: q for q in questions}
                for qn, it in rescued_map.items():
                    has_valid_mc = mode == "TRUE_FALSE" or len(it["options"]) >= min(4, len(choices))
                    block_preview = f"{qn}. {it['statement']}\n" + "\n".join(
                        f"({o['key']}) {o['text']}" for o in it["options"]
                    )
                    crop_check = validate_provisional_question_crop(
                        question_number=qn,
                        crop_text=block_preview,
                        booklet_id=booklet_id,
                        expected_booklet_id=booklet_id,
                        evaluation_mode="TRUE_FALSE" if mode == "TRUE_FALSE" else "MULTIPLE_CHOICE",
                    )
                    status = "EXTRACTED" if (len(it["statement"]) >= 12 and has_valid_mc) else (
                        "PROVISIONAL_CROP_ONLY" if crop_check.safe_crop else "PENDING_RECOVERY"
                    )
                    existing = by_num.get(qn)
                    if existing is None or (existing["status"] != "EXTRACTED" and status == "EXTRACTED"):
                        by_num[qn] = {
                            "questionNumber": qn,
                            "pageNumber": it["pageNumber"],
                            "statement": it["statement"],
                            "options": it["options"],
                            "cropValid": crop_check.safe_crop,
                            "cropReason": crop_check.reason,
                            "status": status,
                        }
                        vision_rescued_numbers.append(qn)
                questions = [by_num[k] for k in sorted(by_num)]
                extracted_count = sum(1 for q in questions if q["status"] == "EXTRACTED")
                crop_validated_count = sum(1 for q in questions if q["cropValid"])
                missing_numbers = sorted(set(range(1, expected_total + 1)) - {q["questionNumber"] for q in questions})

    return {
        "expectedTotal": expected_total,
        "extractedCount": extracted_count,
        "foundAnchorsCount": len(questions),
        "cropValidatedCount": crop_validated_count,
        "missingNumbers": missing_numbers,
        "skippedCoverPages": skipped_cover_pages,
        "skippedDiscursivePages": skipped_discursive_pages,
        "usedExternalOcr": used_external_ocr,
        "visionRescuedNumbers": sorted(set(vision_rescued_numbers)),
        "materials": materials[:40],
        "questions": questions,
        "extractMs": round((time.perf_counter() - started) * 1000, 2),
    }
