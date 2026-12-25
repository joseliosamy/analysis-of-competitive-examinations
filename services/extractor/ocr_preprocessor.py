"""Pré-processador automático de OCR local (baixa memória) para PDFs escaneados ou corrompidos.

Projetado para o plano gratuito do Render (512 MB RAM) usando apenas licenças permissivas:
- Tesseract OCR (Apache 2.0) via pytesseract (Apache 2.0)
- Poppler (GPL utility subprocess) via pdf2image (MIT)
- pypdf (BSD) e Pillow (HPND)

PDFs que já possuem camada de texto válida NÃO passam pelo OCR.
"""

from __future__ import annotations

import gc
import io
import time
from pathlib import Path
from typing import Any, Callable

import pdfplumber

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
    return letter_ratio < GARBAGE_LETTER_RATIO_THRESHOLD or symbol_ratio > GARBAGE_SYMBOL_RATIO_THRESHOLD


def needs_ocr(pdf_path: str | Path, sample_pages: int = 10) -> bool:
    """Retorna True se o PDF não possuir camada de texto utilizável (escaneado ou corrompido)."""
    path = Path(pdf_path)
    if not path.exists():
        raise FileNotFoundError(f"PDF não encontrado: {path}")

    total_chars = 0
    empty_pages = 0
    checked_pages = 0
    sample_texts: list[str] = []

    with pdfplumber.open(str(path)) as pdf:
        if not pdf.pages:
            return True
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
        return True

    avg_chars = total_chars / checked_pages
    empty_ratio = empty_pages / checked_pages
    if avg_chars < MIN_AVG_CHARS_PER_PAGE or empty_ratio > MAX_EMPTY_PAGE_RATIO:
        return True

    combined_sample = "\n".join(sample_texts[:5])
    if _is_garbled_text(combined_sample):
        return True

    return False


def _preprocess_page_image(img: Any) -> Any:
    """Pré-processamento leve com Pillow para melhorar contraste sem alto uso de RAM."""
    from PIL import ImageOps

    gray = img.convert("L") if getattr(img, "mode", None) != "L" else img
    return ImageOps.autocontrast(gray, cutoff=1)


def convert_to_searchable_pdf(
    input_pdf_path: str | Path,
    output_pdf_path: str | Path,
    *,
    dpi: int = 180,
    lang: str = "por",
    tesseract_config: str = "--oem 1 --psm 3",
    on_progress: Callable[[int, int], None] | None = None,
) -> dict[str, Any]:
    """Converte um PDF em PDF pesquisável processando estritamente 1 página por vez."""
    import pytesseract
    from pdf2image import convert_from_path, pdfinfo_from_path
    from pypdf import PdfReader, PdfWriter

    in_path = Path(input_pdf_path)
    out_path = Path(output_pdf_path)
    start_ms = time.monotonic()

    info = pdfinfo_from_path(str(in_path))
    total_pages = int(info.get("Pages", 0))
    if total_pages <= 0:
        raise ValueError("Não foi possível determinar o número de páginas do PDF para OCR.")

    writer = PdfWriter()
    pages_processed = 0

    for page_num in range(1, total_pages + 1):
        if on_progress is not None:
            on_progress(page_num, total_pages)

        images = convert_from_path(
            str(in_path),
            dpi=dpi,
            first_page=page_num,
            last_page=page_num,
            grayscale=True,
            thread_count=1,
        )
        try:
            if not images:
                continue
            raw_img = images[0]
            processed_img = _preprocess_page_image(raw_img)
            try:
                page_pdf_bytes = pytesseract.image_to_pdf_or_hocr(
                    processed_img,
                    lang=lang,
                    extension="pdf",
                    config=tesseract_config,
                )
            finally:
                if processed_img is not raw_img:
                    processed_img.close()
                raw_img.close()

            reader = PdfReader(io.BytesIO(page_pdf_bytes))
            for page in reader.pages:
                writer.add_page(page)
            pages_processed += 1
            del reader
            del page_pdf_bytes
        finally:
            images.clear()
            del images
            gc.collect()

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("wb") as fh:
        writer.write(fh)

    duration_ms = int((time.monotonic() - start_ms) * 1000)
    return {
        "pages_processed": pages_processed,
        "total_pages": total_pages,
        "ocr_applied": True,
        "duration_ms": duration_ms,
    }
