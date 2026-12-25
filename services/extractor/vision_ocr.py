"""OCR em nuvem via Google Cloud Vision API (files:annotate) com camada de texto pesquisável.

- PDFs que já possuem camada de texto válida NÃO chamam a API.
- Divide o PDF em chunks de até 5 páginas (limite síncrono do files:annotate) via pypdf.
- Envia chunks em paralelo com ThreadPoolExecutor(max_workers=4).
- Reconstrói camada de texto invisível (setTextRenderMode(3)) com ReportLab nas coordenadas exatas
  e mescla sobre a página original via pypdf (merge_page) para leitura fiel pelo pdfplumber.
"""

from __future__ import annotations

import base64
import io
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Callable

import httpx
import pdfplumber
from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen import canvas as rl_canvas

VISION_FILES_ANNOTATE_URL = "https://vision.googleapis.com/v1/files:annotate"
MAX_PAGES_PER_CHUNK = 5
MIN_AVG_CHARS_PER_PAGE = 40.0
MIN_PAGE_TEXT_CHARS = 15
MAX_EMPTY_PAGE_RATIO = 0.5
GARBAGE_LETTER_RATIO_THRESHOLD = 0.40
GARBAGE_SYMBOL_RATIO_THRESHOLD = 0.25

_NORMAL_PUNCT = set(".,;:()-/\"'?![]{}\u2013\u2014\u201c\u201d\u2018\u2019\u00ba\u00aa\u00b0%+")


def _is_garbled_text(text: str) -> bool:
    """Detecta camada de texto corrompida/ofuscada (ex.: fonte sem mapa ToUnicode)."""
    non_ws = [ch for ch in text if not ch.isspace()]
    if len(non_ws) < 40:
        return False

    letters = sum(1 for ch in non_ws if ch.isalpha())
    symbols = sum(
        1 for ch in non_ws if not ch.isalnum() and ch not in _NORMAL_PUNCT
    )
    letter_ratio = letters / len(non_ws)
    symbol_ratio = symbols / len(non_ws)
    return (
        letter_ratio < GARBAGE_LETTER_RATIO_THRESHOLD
        or symbol_ratio > GARBAGE_SYMBOL_RATIO_THRESHOLD
    )


def _inspect_pdf_text_layer(pdf_path: str | Path, sample_pages: int = 10) -> tuple[bool, bool]:
    """Retorna (needs_ocr, has_garbled_text_layer)."""
    path = Path(pdf_path)
    if not path.exists():
        raise FileNotFoundError(f"PDF não encontrado: {path}")

    total_chars = 0
    empty_pages = 0
    checked_pages = 0
    sample_texts: list[str] = []

    with pdfplumber.open(str(path)) as pdf:
        if not pdf.pages:
            return True, False
        limit = min(len(pdf.pages), sample_pages) if sample_pages > 0 else len(pdf.pages)
        for page in pdf.pages[:limit]:
            checked_pages += 1
            text = (page.extract_text() or "").strip()
            char_count = len(text)
            total_chars += char_count
            if char_count < MIN_PAGE_TEXT_CHARS:
                empty_pages += 1
            if text:
                sample_texts.append(text)

    if checked_pages == 0:
        return True, False

    combined_sample = "\n".join(sample_texts[:5])
    garbled = _is_garbled_text(combined_sample)
    if garbled:
        return True, True

    avg_chars = total_chars / checked_pages
    empty_ratio = empty_pages / checked_pages
    if avg_chars < MIN_AVG_CHARS_PER_PAGE or empty_ratio > MAX_EMPTY_PAGE_RATIO:
        return True, False

    return False, False


def needs_ocr(pdf_path: str | Path, sample_pages: int = 10) -> bool:
    """Retorna True se o PDF não possuir camada de texto utilizável (escaneado ou corrompido)."""
    requires_ocr, _ = _inspect_pdf_text_layer(pdf_path, sample_pages=sample_pages)
    return requires_ocr


def split_pdf_chunks(
    input_pdf_path: str | Path,
    chunk_size: int = MAX_PAGES_PER_CHUNK,
) -> list[tuple[int, int, bytes]]:
    """Divide o PDF em chunks de até `chunk_size` páginas (0-indexed: start, end_exclusive, bytes)."""
    reader = PdfReader(str(input_pdf_path))
    total_pages = len(reader.pages)
    if total_pages == 0:
        return []

    chunks: list[tuple[int, int, bytes]] = []
    for start in range(0, total_pages, chunk_size):
        end = min(start + chunk_size, total_pages)
        writer = PdfWriter()
        for idx in range(start, end):
            writer.add_page(reader.pages[idx])
        buf = io.BytesIO()
        writer.write(buf)
        chunks.append((start, end, buf.getvalue()))
    return chunks


def _sanitize_for_winansi(text: str) -> str:
    """Normaliza caracteres raros para evitar falha de encoding na fonte Helvetica do ReportLab."""
    replacements = {
        "\u2013": "-",
        "\u2014": "-",
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2026": "...",
        "\u00a0": " ",
    }
    for src, dst in replacements.items():
        if src in text:
            text = text.replace(src, dst)
    try:
        text.encode("cp1252")
        return text
    except UnicodeEncodeError:
        return text.encode("cp1252", errors="replace").decode("cp1252")


def _extract_words_from_page_annotation(
    page_annotation: dict[str, Any],
) -> list[tuple[str, float, float, float, float]]:
    """Extrai lista de (texto, nx0, ny0, nx1, ny1) com coordenadas normalizadas [0..1]."""
    full = page_annotation.get("fullTextAnnotation")
    if not isinstance(full, dict):
        return []

    words_out: list[tuple[str, float, float, float, float]] = []
    for page in full.get("pages") or []:
        for block in page.get("blocks") or []:
            for paragraph in block.get("paragraphs") or []:
                for word in paragraph.get("words") or []:
                    symbols = word.get("symbols") or []
                    text = "".join(str(sym.get("text", "")) for sym in symbols).strip()
                    if not text:
                        continue
                    bbox = word.get("boundingBox") or {}
                    verts = bbox.get("normalizedVertices") or []
                    if not verts:
                        continue
                    xs = [float(v.get("x", 0.0)) for v in verts if isinstance(v, dict)]
                    ys = [float(v.get("y", 0.0)) for v in verts if isinstance(v, dict)]
                    if not xs or not ys:
                        continue
                    nx0 = max(0.0, min(1.0, min(xs)))
                    nx1 = max(0.0, min(1.0, max(xs)))
                    ny0 = max(0.0, min(1.0, min(ys)))
                    ny1 = max(0.0, min(1.0, max(ys)))
                    words_out.append((text, nx0, ny0, nx1, ny1))
    return words_out


def _build_invisible_text_overlay(
    page_width: float,
    page_height: float,
    page_annotation: dict[str, Any],
) -> bytes:
    """Cria uma página PDF transparente com texto invisível posicionado exatamente sobre a página."""
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(page_width, page_height))
    font_name = "Helvetica"

    words = _extract_words_from_page_annotation(page_annotation)
    for raw_text, nx0, ny0, nx1, ny1 in words:
        word_text = _sanitize_for_winansi(raw_text)
        if not word_text:
            continue

        x0 = nx0 * page_width
        x1 = nx1 * page_width
        y_bottom = (1.0 - ny1) * page_height
        y_top = (1.0 - ny0) * page_height

        box_height = max(4.0, y_top - y_bottom)
        box_width = max(1.0, x1 - x0)
        font_size = max(4.0, min(box_height * 0.85, 36.0))

        measured = c.stringWidth(word_text, font_name, font_size)
        horiz_scale = 100.0
        if measured > 0.1:
            horiz_scale = max(25.0, min(300.0, (box_width / measured) * 100.0))

        text_obj = c.beginText()
        text_obj.setTextRenderMode(3)  # Invisível (apenas camada pesquisável)
        text_obj.setFont(font_name, font_size)
        text_obj.setHorizScale(horiz_scale)
        text_obj.setTextOrigin(x0, y_bottom)
        text_obj.textOut(word_text)
        c.drawText(text_obj)

    c.showPage()
    c.save()
    return buf.getvalue()


def _annotate_chunk_google_vision(
    chunk_pdf_bytes: bytes,
    api_key: str,
    *,
    timeout: float = 90.0,
) -> list[dict[str, Any]]:
    """Envia um chunk de até 5 páginas para Google Cloud Vision files:annotate."""
    payload = {
        "requests": [
            {
                "inputConfig": {
                    "content": base64.b64encode(chunk_pdf_bytes).decode("ascii"),
                    "mimeType": "application/pdf",
                },
                "features": [{"type": "DOCUMENT_TEXT_DETECTION"}],
            }
        ]
    }
    url = f"{VISION_FILES_ANNOTATE_URL}?key={api_key}"
    response = httpx.post(url, json=payload, timeout=timeout)
    if response.status_code >= 400:
        detail = response.text[:300]
        raise RuntimeError(
            f"Google Cloud Vision API erro {response.status_code}: {detail}"
        )

    body = response.json()
    top_responses = body.get("responses") or []
    if not top_responses:
        return []
    first = top_responses[0]
    if isinstance(first, dict) and first.get("error"):
        err = first["error"]
        raise RuntimeError(
            f"Google Cloud Vision API retornou erro: {err.get('message', err)}"
        )
    page_responses = first.get("responses") or []
    return [r for r in page_responses if isinstance(r, dict)]


def ocr_pdf_with_google_vision(
    input_pdf_path: str | Path,
    output_pdf_path: str | Path,
    *,
    api_key: str | None = None,
    max_workers: int = 4,
    on_progress: Callable[[int, int], None] | None = None,
) -> dict[str, Any]:
    """Executa OCR via Google Cloud Vision e gera PDF pesquisável com coordenadas exatas."""
    resolved_key = (api_key or os.environ.get("GOOGLE_CLOUD_VISION_API_KEY", "")).strip()
    if not resolved_key:
        raise RuntimeError(
            "OCR em nuvem (Google Cloud Vision) não está configurado no servidor "
            "(defina GOOGLE_CLOUD_VISION_API_KEY)."
        )

    in_path = Path(input_pdf_path)
    out_path = Path(output_pdf_path)
    start_ts = time.monotonic()

    _, has_garbled_layer = _inspect_pdf_text_layer(in_path)
    reader = PdfReader(str(in_path))
    total_pages = len(reader.pages)
    if total_pages <= 0:
        raise ValueError("Não foi possível determinar o número de páginas do PDF para OCR.")

    chunks = split_pdf_chunks(in_path, chunk_size=MAX_PAGES_PER_CHUNK)
    annotations_by_page: dict[int, dict[str, Any]] = {}
    pages_done = 0

    with ThreadPoolExecutor(max_workers=max(1, min(max_workers, len(chunks)))) as executor:
        future_to_range = {
            executor.submit(_annotate_chunk_google_vision, chunk_bytes, resolved_key): (start, end)
            for start, end, chunk_bytes in chunks
        }
        for future in as_completed(future_to_range):
            start, end = future_to_range[future]
            page_responses = future.result()
            for offset, page_ann in enumerate(page_responses):
                page_idx = start + offset
                if page_idx < end:
                    annotations_by_page[page_idx] = page_ann
            pages_done += end - start
            if on_progress is not None:
                on_progress(min(pages_done, total_pages), total_pages)

    writer = PdfWriter()
    for page_idx in range(total_pages):
        orig_page = reader.pages[page_idx]
        width = float(orig_page.mediabox.width)
        height = float(orig_page.mediabox.height)
        page_ann = annotations_by_page.get(page_idx, {})
        overlay_bytes = _build_invisible_text_overlay(width, height, page_ann)
        overlay_page = PdfReader(io.BytesIO(overlay_bytes)).pages[0]

        if has_garbled_layer:
            # Em PDFs com fonte corrompida/ofuscada, evita misturar o texto lixo antigo
            # com a camada limpa do Vision durante a leitura pelo pdfplumber.
            writer.add_page(overlay_page)
        else:
            added_page = writer.add_page(orig_page)
            added_page.merge_page(overlay_page)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("wb") as fh:
        writer.write(fh)

    duration_ms = int((time.monotonic() - start_ts) * 1000)
    return {
        "ocr_applied": True,
        "ocr_provider": "google_vision",
        "pages_processed": total_pages,
        "duration_ms": duration_ms,
    }
