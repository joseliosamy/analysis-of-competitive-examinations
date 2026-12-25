"""OCR em nuvem via OCR.space API (plano gratuito sem cartão) com geração de PDF pesquisável.

- PDFs que já possuem camada de texto válida NÃO chamam a API.
- Divide o PDF em chunks de até 3 páginas (limite do plano grátis da OCR.space).
- Se algum chunk ultrapassar ~950 KB (limite de 1 MB), reduz automaticamente para 2 ou 1 página.
- Envia chunks em paralelo controlado (ThreadPoolExecutor(max_workers=3)) para
  POST https://api.ocr.space/parse/image com OCREngine=2 e language=por.
- Baixa cada PDF pesquisável retornado em SearchablePDFURL e une na ordem exata via pypdf.
"""

from __future__ import annotations

import io
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Callable

import httpx
import pdfplumber
from pypdf import PdfReader, PdfWriter

OCR_SPACE_API_URL = "https://api.ocr.space/parse/image"
MAX_PAGES_PER_CHUNK = 3
MAX_CHUNK_BYTES = 950 * 1024  # ~950 KB (margem segura abaixo de 1 MB do free tier)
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

    combined_sample = "\n".join(sample_texts[:5])
    if _is_garbled_text(combined_sample):
        return True

    avg_chars = total_chars / checked_pages
    empty_ratio = empty_pages / checked_pages
    if avg_chars < MIN_AVG_CHARS_PER_PAGE or empty_ratio > MAX_EMPTY_PAGE_RATIO:
        return True

    return False


def _render_pages_bytes(reader: PdfReader, start: int, end: int) -> bytes:
    writer = PdfWriter()
    for idx in range(start, end):
        writer.add_page(reader.pages[idx])
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def split_pdf_chunks(
    input_pdf_path: str | Path,
    max_pages: int = MAX_PAGES_PER_CHUNK,
    max_bytes: int = MAX_CHUNK_BYTES,
) -> list[tuple[int, int, bytes]]:
    """Divide o PDF em chunks de até `max_pages` páginas e até `max_bytes` (~950 KB).

    Retorna lista de `(start, end_exclusive, chunk_pdf_bytes)`.
    """
    reader = PdfReader(str(input_pdf_path))
    total_pages = len(reader.pages)
    if total_pages == 0:
        return []

    chunks: list[tuple[int, int, bytes]] = []
    cursor = 0
    while cursor < total_pages:
        span = min(max_pages, total_pages - cursor)
        chunk_bytes = _render_pages_bytes(reader, cursor, cursor + span)

        # Reduz automaticamente de 3 -> 2 -> 1 página se ultrapassar o limite do plano grátis
        while len(chunk_bytes) > max_bytes and span > 1:
            span -= 1
            chunk_bytes = _render_pages_bytes(reader, cursor, cursor + span)

        if len(chunk_bytes) > max_bytes and span == 1:
            raise ValueError(
                f"A página {cursor + 1} excede o limite de 1 MB por arquivo do plano gratuito "
                f"da OCR.space ({len(chunk_bytes) // 1024} KB)."
            )

        chunks.append((cursor, cursor + span, chunk_bytes))
        cursor += span

    return chunks


def _format_error_message(body: dict[str, Any]) -> str:
    raw_err = body.get("ErrorMessage")
    if isinstance(raw_err, list):
        msg = " ".join(str(item).strip() for item in raw_err if str(item).strip())
    elif isinstance(raw_err, str):
        msg = raw_err.strip()
    else:
        msg = ""

    details = str(body.get("ErrorDetails") or "").strip()
    exit_code = body.get("OCRExitCode")
    parts = [p for p in [msg, details] if p]
    if parts:
        return f"OCR.space erro (OCRExitCode={exit_code}): {' — '.join(parts)}"
    return f"OCR.space falhou ao processar o arquivo (OCRExitCode={exit_code})."


def _process_chunk_ocr_space(
    chunk_pdf_bytes: bytes,
    chunk_label: str,
    api_key: str,
    *,
    timeout: float = 90.0,
) -> bytes:
    """Envia um chunk PDF para OCR.space e baixa o PDF pesquisável gerado."""
    response = httpx.post(
        OCR_SPACE_API_URL,
        headers={"apikey": api_key},
        files={"file": (f"{chunk_label}.pdf", chunk_pdf_bytes, "application/pdf")},
        data={
            "language": "por",
            "OCREngine": "2",
            "isCreateSearchablePdf": "true",
            "isSearchablePdfHideTextLayer": "true",
            "scale": "true",
        },
        timeout=timeout,
    )
    if response.status_code >= 400:
        detail = response.text[:300]
        raise RuntimeError(f"OCR.space API erro HTTP {response.status_code}: {detail}")

    body = response.json()
    if not isinstance(body, dict):
        raise RuntimeError("OCR.space API retornou resposta JSON inesperada.")

    exit_code = body.get("OCRExitCode")
    is_errored = bool(body.get("IsErroredOnProcessing"))
    if is_errored or exit_code not in (1, 2):
        raise RuntimeError(_format_error_message(body))

    pdf_url = str(body.get("SearchablePDFURL") or "").strip()
    if not pdf_url:
        raise RuntimeError(
            "OCR.space API não retornou SearchablePDFURL para gerar o PDF pesquisável."
        )

    download = httpx.get(pdf_url, timeout=timeout, follow_redirects=True)
    if download.status_code >= 400 or not download.content:
        raise RuntimeError(
            f"Falha ao baixar PDF pesquisável da OCR.space (HTTP {download.status_code})."
        )
    return download.content


def ocr_pdf_with_ocr_space(
    input_pdf_path: str | Path,
    output_pdf_path: str | Path,
    *,
    api_key: str | None = None,
    max_workers: int = 3,
    on_progress: Callable[[int, int], None] | None = None,
) -> dict[str, Any]:
    """Executa OCR via OCR.space API e remonta um único PDF pesquisável em ordem."""
    resolved_key = (api_key if api_key is not None else os.environ.get("OCR_SPACE_API_KEY", "")).strip()
    if not resolved_key:
        raise RuntimeError(
            "OCR em nuvem (OCR.space) não está configurado no servidor "
            "(defina a variável de ambiente OCR_SPACE_API_KEY)."
        )

    in_path = Path(input_pdf_path)
    out_path = Path(output_pdf_path)
    start_ts = time.monotonic()

    chunks = split_pdf_chunks(in_path, max_pages=MAX_PAGES_PER_CHUNK, max_bytes=MAX_CHUNK_BYTES)
    if not chunks:
        raise ValueError("Não foi possível determinar o número de páginas do PDF para OCR.")

    total_pages = chunks[-1][1]
    downloaded_by_order: dict[int, bytes] = {}
    pages_done = 0

    with ThreadPoolExecutor(max_workers=max(1, min(max_workers, len(chunks)))) as executor:
        future_to_meta = {
            executor.submit(
                _process_chunk_ocr_space,
                chunk_bytes,
                f"chunk_{idx + 1}",
                resolved_key,
            ): (idx, start, end)
            for idx, (start, end, chunk_bytes) in enumerate(chunks)
        }
        for future in as_completed(future_to_meta):
            idx, start, end = future_to_meta[future]
            searchable_bytes = future.result()
            downloaded_by_order[idx] = searchable_bytes
            pages_done += end - start
            if on_progress is not None:
                on_progress(min(pages_done, total_pages), total_pages)

    writer = PdfWriter()
    for idx in range(len(chunks)):
        chunk_reader = PdfReader(io.BytesIO(downloaded_by_order[idx]))
        for page in chunk_reader.pages:
            writer.add_page(page)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("wb") as fh:
        writer.write(fh)

    duration_ms = int((time.monotonic() - start_ts) * 1000)
    return {
        "ocr_applied": True,
        "ocr_provider": "ocr_space",
        "pages_processed": total_pages,
        "requests_used": len(chunks),
        "duration_ms": duration_ms,
    }
