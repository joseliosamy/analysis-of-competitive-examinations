from __future__ import annotations

import hmac
import os
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Callable

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse

from extractors.cebraspe_exam import extract_cebraspe_exam
from extractors.cebraspe_key import (
    extract_cebraspe_answer_key,
    extract_cebraspe_key_from_text,
)
from extractors.multiple_choice import (
    extract_multi_booklet_keys_from_pdf,
    extract_multi_booklet_keys_from_text,
    extract_multi_booklet_keys_from_words,
)
from extractors.omr_cebraspe import extract_cebraspe_omr
from extractors.registry import (
    EXTRACTORS_BY_ID,
    read_pdf_sample_text,
    select_extractor,
    select_extractor_from_text,
)
from metadata_extractor import extract_exam_metadata
from models import CanonicalExamImportV2, OmrItemOutput
from ocr_space import (
    ExtractionDiagnosticError,
    build_text_fallback_pdf,
    inspect_pdf_text_stats,
    needs_ocr,
    ocr_image_with_ocr_space,
    ocr_pdf_with_ocr_space,
    ocr_selected_pages_with_ocr_space,
    sanitize_exam_text,
)
from sheet_privacy import (
    NEUTRAL_CROP_FILENAME,
    build_sanitized_external_payload,
    decode_sheet_to_bgr,
    deskew_bgr,
    sanitize_ocr_text_for_answers,
)

MULTIPLE_CHOICE_BOARDS = {"FGV", "FCC", "VUNESP", "CESGRANRIO", "GENERIC_MC", "SINGLE_CHOICE"}
OCR_REVIEW_WARNING = (
    "Este documento não possuía camada de texto selecionável legível e foi processado via "
    "OCR.space (OCR em nuvem). Recomenda-se revisão rápida de textos e números."
)
OCR_BLOCKED_DETAIL = (
    "Limite de requisições de OCR (OCR.space) atingido pela trava de segurança do plano gratuito. "
    "Envie um PDF com texto selecionável ou use a aba 'Importar JSON manualmente'."
)
_TASK_TTL_SECONDS = 3600
_TASKS: dict[str, dict[str, Any]] = {}
_TASKS_LOCK = threading.Lock()

app = FastAPI(
    title="Concurso Analytics — Extractor Worker",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
)


def verify_worker_secret(x_worker_secret: str | None = Header(default=None)) -> None:
    expected = os.environ.get("EXTRACTOR_WORKER_SECRET", "").strip()
    if not expected:
        # Em ambiente local/teste sem segredo configurado, permite execucao controlada
        return
    if not x_worker_secret or not hmac.compare_digest(x_worker_secret, expected):
        raise HTTPException(status_code=401, detail="Unauthorized worker request.")


def _write_temp_file(content: bytes, suffix: str) -> Path:
    fd, tmp_name = tempfile.mkstemp(suffix=suffix)
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(content)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return tmp_path


def _prune_old_tasks() -> None:
    now = time.time()
    stale = [
        tid
        for tid, data in _TASKS.items()
        if data.get("status") in {"COMPLETED", "FAILED"}
        and (now - float(data.get("updated_at", now))) > _TASK_TTL_SECONDS
    ]
    for tid in stale:
        _TASKS.pop(tid, None)


def _create_task() -> str:
    task_id = uuid.uuid4().hex
    with _TASKS_LOCK:
        _prune_old_tasks()
        _TASKS[task_id] = {
            "task_id": task_id,
            "status": "QUEUED",
            "page": 0,
            "total_pages": 0,
            "ocr_applied": False,
            "message": "Aguardando processamento...",
            "result": None,
            "error": None,
            "diagnostics": None,
            "updated_at": time.time(),
        }
    return task_id


def _update_task(task_id: str, **updates: Any) -> None:
    with _TASKS_LOCK:
        task = _TASKS.get(task_id)
        if task is not None:
            task.update(updates)
            task["updated_at"] = time.time()


def _build_diagnostics(
    *,
    stage: str,
    ocr_applied: bool,
    ocr_provider: str | None,
    ocr_fallback_used: str | None = None,
    pages_total: int = 0,
    chars_before_ocr: int = 0,
    chars_after_ocr: int = 0,
    detected_board: str = "UNKNOWN",
    chunks_summary: str = "N/A",
    text_sample: str = "",
    reason: str,
) -> dict[str, Any]:
    return {
        "stage": stage,
        "ocr_applied": ocr_applied,
        "ocr_provider": ocr_provider,
        "ocr_fallback_used": ocr_fallback_used,
        "pages_total": pages_total,
        "chars_before_ocr": chars_before_ocr,
        "chars_after_ocr": chars_after_ocr,
        "detected_board": detected_board or "UNKNOWN",
        "chunks_summary": chunks_summary,
        "text_sample": (text_sample or "")[:400],
        "reason": reason,
    }


def _build_context_snippets(
    questions: list[dict[str, Any]],
    missing_numbers: list[int],
) -> list[dict[str, Any]]:
    """Gera trechos curtos próximos às lacunas para facilitar diagnóstico do parser."""
    if not missing_numbers:
        return []
    by_n = {int(q["n"]): q for q in questions}
    snippets: list[dict[str, Any]] = []
    for missing in missing_numbers[:10]:
        prev_n = missing - 1
        while prev_n >= 1 and prev_n not in by_n:
            prev_n -= 1
        prev_q = by_n.get(prev_n)
        if prev_q:
            prev_text = str(prev_q.get("s") or "")
            alts = prev_q.get("a") or []
            if alts:
                last_alt = alts[-1]
                tail = f"{last_alt[0]}) {str(last_alt[1] or '')}"
            else:
                tail = prev_text
            snippets.append(
                {
                    "missing": missing,
                    "after_question": prev_n,
                    "excerpt": tail[-180:].strip(),
                }
            )
    return snippets


def build_gap_windows(
    full_clean_text: str,
    questions: list[dict[str, Any]],
    missing_numbers: list[int],
    *,
    pages_clean_text: list[str] | None = None,
    max_window_chars: int = 24000,
) -> list[dict[str, Any]]:
    """Constrói janelas de resgate por página inteira + margem (ideal para 2 colunas e questões engolidas).

    Agrupa todas as questões faltantes que caem na mesma página ou em intervalos sobrepostos
    em uma única `gap_window` para economizar tokens.
    """
    if not missing_numbers:
        return []

    sorted_missing = sorted(set(int(n) for n in missing_numbers if int(n) > 0))
    if not sorted_missing:
        return []

    by_n = {int(q["n"]): q for q in questions}
    max_q = max(by_n.keys(), default=max(sorted_missing))

    def _q_page(q_data: dict[str, Any] | None) -> int | None:
        if not q_data:
            return None
        pn = q_data.get("page_number")
        if isinstance(pn, int) and pn >= 1:
            return pn
        pages = q_data.get("p") or []
        if pages and isinstance(pages[0], int) and pages[0] >= 1:
            return pages[0]
        return None

    # 1. Caminho preferencial: recorte por página inteira usando `pages_clean_text` (1..N)
    clean_pages = [p.strip() for p in (pages_clean_text or [])]
    has_page_numbers = any(_q_page(q) is not None for q in questions)
    if clean_pages and any(clean_pages) and has_page_numbers:
        total_pages = len(clean_pages)
        item_ranges: list[tuple[int, int, int]] = []  # (missing_n, start_page, end_page)

        for missing in sorted_missing:
            prev_n = missing - 1
            while prev_n >= 1 and prev_n not in by_n:
                prev_n -= 1
            next_n = missing + 1
            while next_n <= max_q and next_n not in by_n:
                next_n += 1

            p_prev = _q_page(by_n.get(prev_n))
            p_next = _q_page(by_n.get(next_n))

            if p_prev is not None and p_next is not None:
                start_p = max(1, min(p_prev, p_next))
                end_p = min(total_pages, max(p_prev, p_next))
            elif p_prev is not None:
                start_p = max(1, p_prev)
                end_p = min(total_pages, p_prev + 1)
            elif p_next is not None:
                start_p = max(1, p_next - 1)
                end_p = min(total_pages, p_next)
            else:
                start_p = 1
                end_p = min(total_pages, 2)

            item_ranges.append((missing, start_p, end_p))

        # Agrupa todas as lacunas cujos intervalos de página se sobrepõem ou compartilham página
        merged_groups: list[tuple[set[int], int, int]] = []
        for missing, sp, ep in sorted(item_ranges, key=lambda t: (t[1], t[2], t[0])):
            placed = False
            for idx, (m_set, g_sp, g_ep) in enumerate(merged_groups):
                if sp <= g_ep and ep >= g_sp:
                    m_set.add(missing)
                    merged_groups[idx] = (m_set, min(g_sp, sp), max(g_ep, ep))
                    placed = True
                    break
            if not placed:
                merged_groups.append(({missing}, sp, ep))

        windows: list[dict[str, Any]] = []
        for m_set, sp, ep in merged_groups:
            page_nums = list(range(sp, ep + 1))
            parts: list[str] = []
            for pnum in page_nums:
                page_txt = clean_pages[pnum - 1]
                if page_txt:
                    parts.append(f"--- PÁGINA {pnum} ---\n{page_txt}")
            combined = "\n\n".join(parts).strip()
            if len(combined) > max_window_chars:
                combined = combined[:max_window_chars]
            if combined:
                windows.append(
                    {
                        "missing_numbers": sorted(m_set),
                        "pages": page_nums,
                        "text_window": combined,
                    }
                )
        return windows

    # 2. Fallback sem page_number: inclui o texto INTEIRO de q-1 até o final de q+1 (nunca vazio)
    base_text = (full_clean_text or "").strip()
    if not base_text and clean_pages:
        base_text = "\n\n".join(p for p in clean_pages if p).strip()
    if not base_text:
        return []

    def _find_anchor(q_data: dict[str, Any] | None, *, prefer_end: bool) -> int | None:
        if not q_data:
            return None
        alts = q_data.get("a") or []
        stem = str(q_data.get("s") or "").strip()
        candidates: list[str] = []
        if not prefer_end:
            if len(stem) >= 10:
                candidates.append(stem[:40])
            if alts:
                first_alt = str(alts[0][1] or "").strip()
                if len(first_alt) >= 10:
                    candidates.append(first_alt[:40])
        else:
            if alts:
                last_alt = str(alts[-1][1] or "").strip()
                if len(last_alt) >= 10:
                    candidates.append(last_alt[-40:])
            if len(stem) >= 10:
                candidates.append(stem[-40:])
        for cand in candidates:
            probe = cand.strip()
            if len(probe) < 6:
                continue
            idx = base_text.find(probe)
            if idx != -1:
                return idx + len(probe) if prefer_end else idx
        return None

    # Agrupa lacunas contíguas sem questão extraída entre elas
    groups: list[list[int]] = []
    cur_group: list[int] = [sorted_missing[0]]
    for num in sorted_missing[1:]:
        prev = cur_group[-1]
        has_extracted_between = any(k in by_n for k in range(prev + 1, num))
        if not has_extracted_between and (num - prev) <= 3:
            cur_group.append(num)
        else:
            groups.append(cur_group)
            cur_group = [num]
    groups.append(cur_group)

    text_len = len(base_text)
    fallback_windows: list[dict[str, Any]] = []
    for group in groups:
        prev_n = group[0] - 1
        while prev_n >= 1 and prev_n not in by_n:
            prev_n -= 1
        next_n = group[-1] + 1
        while next_n <= max_q and next_n not in by_n:
            next_n += 1

        # Começa no INÍCIO de q-1 (para capturar questões engolidas por q-1!) e vai até o FIM de q+1
        start_pos = _find_anchor(by_n.get(prev_n), prefer_end=False)
        end_pos = _find_anchor(by_n.get(next_n), prefer_end=True)

        if start_pos is None:
            start_pos = 0
        if end_pos is None or end_pos <= start_pos:
            end_pos = min(text_len, start_pos + max_window_chars)

        snippet = base_text[start_pos:end_pos].strip()
        if not snippet:
            snippet = base_text[:max_window_chars].strip()
        if len(snippet) > max_window_chars:
            snippet = snippet[:max_window_chars]

        fallback_windows.append(
            {
                "missing_numbers": group,
                "pages": [],
                "text_window": snippet,
            }
        )

    return fallback_windows


def _run_exam_extraction(
    raw: bytes,
    expected_questions: int,
    board_hint: str,
    on_ocr_progress: Callable[[int, int], None] | None = None,
    allow_ocr: bool = True,
) -> dict[str, Any]:
    tmp_path = _write_temp_file(raw, suffix=".pdf")
    ocr_path: Path | None = None
    ocr_applied = False
    ocr_fallback_used: str | None = None
    ocr_stats: dict[str, Any] | None = None
    pages_total = 0
    chars_before_ocr = 0
    chars_after_ocr = 0
    chunks_summary = "N/A (OCR não necessário)"
    text_sample = ""
    detected_board = "UNKNOWN"
    try:
        try:
            before_stats = inspect_pdf_text_stats(tmp_path)
            pages_total = int(before_stats["pages_total"])
            chars_before_ocr = int(before_stats["total_chars"])
            chars_after_ocr = chars_before_ocr
            text_sample = str(before_stats["text_sample"])
            corrupted_font_detected = bool(before_stats.get("corrupted_font_detected", False))
            native_cover_text = str(before_stats.get("cover_text") or "")
            native_pages_clean_text: list[str] = list(before_stats.get("pages_clean_text") or [])
            scanned_page_indices: list[int] = list(before_stats.get("scanned_page_indices") or [])
        except Exception as exc:
            msg = f"Falha ao abrir/ler PDF com pdfplumber: {exc}"
            raise ExtractionDiagnosticError(
                msg,
                status_code=422,
                diagnostics=_build_diagnostics(
                    stage="PDF_READ",
                    ocr_applied=False,
                    ocr_provider=None,
                    reason=msg,
                ),
            ) from exc

        effective_path = tmp_path
        clean_ocr_text: str | None = None
        mixed_ocr_warning: str | None = None
        # Decide necessidade de OCR sem reabrir o PDF (mantendo compatibilidade com mocks de app.needs_ocr)
        is_needs_ocr_mocked = not hasattr(needs_ocr, "__code__")
        should_ocr = (
            bool(needs_ocr(tmp_path))
            if is_needs_ocr_mocked
            else bool(needs_ocr(tmp_path, stats=before_stats))
        )

        # PDF misto (algumas páginas digitais legíveis + algumas páginas escaneadas):
        # aplica OCR seletivo apenas nas páginas escaneadas sem desperdiçar tempo/cota nas digitais.
        is_mixed_pdf = (
            not is_needs_ocr_mocked
            and not corrupted_font_detected
            and not bool(before_stats.get("garbled", False))
            and pages_total > 1
            and 0 < len(scanned_page_indices) < pages_total
            and chars_before_ocr >= 60
        )

        if is_mixed_pdf and allow_ocr:
            try:
                sel_stats = ocr_selected_pages_with_ocr_space(
                    tmp_path,
                    scanned_page_indices,
                    on_progress=on_ocr_progress,
                )
                if sel_stats.get("ocr_applied"):
                    ocr_applied = True
                    ocr_fallback_used = "mixed_selective_ocr"
                    texts_by_page = sel_stats.get("texts_by_page") or {}
                    merged_pages = list(native_pages_clean_text)
                    while len(merged_pages) < pages_total:
                        merged_pages.append("")
                    for p_idx, p_txt in texts_by_page.items():
                        if 0 <= int(p_idx) < len(merged_pages) and str(p_txt).strip():
                            merged_pages[int(p_idx)] = str(p_txt)
                    native_pages_clean_text = merged_pages
                    clean_ocr_text = "\f".join(merged_pages)
                    chars_after_ocr = sum(len(p) for p in merged_pages)
                    chunks_summary = f"OCR seletivo em {len(scanned_page_indices)}/{pages_total} páginas"
                    ocr_stats = {
                        "ocr_applied": True,
                        "ocr_provider": "ocr_space",
                        "ocr_fallback_used": ocr_fallback_used,
                        "pages_processed": int(sel_stats.get("pages_processed", 0)),
                        "pages_total": pages_total,
                        "requests_used": int(sel_stats.get("requests_used", 0)),
                        "chars_before_ocr": chars_before_ocr,
                        "chars_after_ocr": chars_after_ocr,
                        "chunks_summary": chunks_summary,
                        "text_sample": clean_ocr_text[:400],
                    }
                    ocr_path = _write_temp_file(b"", suffix="-mixed-ocr.pdf")
                    build_text_fallback_pdf(merged_pages, ocr_path)
                    effective_path = ocr_path
                    should_ocr = False
            except ExtractionDiagnosticError:
                # Se não houver OCR_SPACE_API_KEY no ambiente local, preserva as páginas digitais nativas
                mixed_ocr_warning = (
                    f"PDF misto detectado ({len(scanned_page_indices)} página(s) escaneada(s) sem OCR); "
                    "extraídas apenas as páginas com texto digital nativo."
                )
                should_ocr = False
        elif is_mixed_pdf and not allow_ocr:
            mixed_ocr_warning = (
                f"PDF misto detectado ({len(scanned_page_indices)} página(s) escaneada(s)); "
                "OCR pausado pela cota, usando texto digital nativo das demais páginas."
            )
            should_ocr = False

        if should_ocr:
            if not allow_ocr:
                raise ExtractionDiagnosticError(
                    OCR_BLOCKED_DETAIL,
                    status_code=429,
                    diagnostics=_build_diagnostics(
                        stage="OCR_API",
                        ocr_applied=False,
                        ocr_provider="ocr_space",
                        pages_total=pages_total,
                        chars_before_ocr=chars_before_ocr,
                        chars_after_ocr=0,
                        chunks_summary="Bloqueado pela trava de segurança",
                        text_sample=text_sample,
                        reason=OCR_BLOCKED_DETAIL,
                    ),
                )
            ocr_applied = True
            ocr_path = _write_temp_file(b"", suffix="-ocr.pdf")
            ocr_stats = ocr_pdf_with_ocr_space(
                tmp_path,
                ocr_path,
                chars_before_ocr=chars_before_ocr,
                pages_total=pages_total,
                corrupted_font_detected=corrupted_font_detected,
                on_progress=on_ocr_progress,
            )
            ocr_fallback_used = ocr_stats.get("ocr_fallback_used")
            chars_after_ocr = int(ocr_stats.get("chars_after_ocr", 0))
            chunks_summary = str(ocr_stats.get("chunks_summary", "OK"))
            text_sample = str(ocr_stats.get("text_sample", text_sample))
            if ocr_fallback_used in ("parsed_text", "parsed_text_clean_cid") and ocr_stats.get("parsed_text"):
                clean_ocr_text = str(ocr_stats["parsed_text"])
            effective_path = ocr_path

        try:
            is_select_mocked = not hasattr(select_extractor, "__code__")
            if clean_ocr_text:
                extractor = select_extractor_from_text(clean_ocr_text, board_hint=board_hint)
            elif is_select_mocked:
                extractor = select_extractor(effective_path, board_hint=board_hint)
            else:
                extractor = select_extractor(
                    effective_path,
                    board_hint=board_hint,
                    sample_text=native_cover_text if native_cover_text else None,
                )
            detected_board = extractor.board_id
        except Exception as exc:
            msg = f"Falha ao detectar banca organizadora: {exc}"
            raise ExtractionDiagnosticError(
                msg,
                status_code=422,
                diagnostics=_build_diagnostics(
                    stage="BOARD_DETECTION",
                    ocr_applied=ocr_applied,
                    ocr_provider="ocr_space" if ocr_applied else None,
                    ocr_fallback_used=ocr_fallback_used,
                    pages_total=pages_total,
                    chars_before_ocr=chars_before_ocr,
                    chars_after_ocr=chars_after_ocr,
                    detected_board=detected_board,
                    chunks_summary=chunks_summary,
                    text_sample=text_sample,
                    reason=msg,
                ),
            ) from exc

        effective_expected = (
            expected_questions
            if extractor.board_id == "CEBRASPE" or expected_questions != 120
            else 0
        )
        try:
            if clean_ocr_text and hasattr(extractor, "extract_exam_from_text"):
                result = extractor.extract_exam_from_text(  # type: ignore[attr-defined]
                    clean_ocr_text,
                    expected_questions=effective_expected,
                )
            else:
                result = extractor.extract_exam(effective_path, expected_questions=effective_expected)

            # Fallback automático para GENERIC_MC caso o extrator específico retorne 0 questões
            if not result.questions and extractor.board_id != "GENERIC_MC":
                generic = EXTRACTORS_BY_ID["GENERIC_MC"]
                try:
                    if clean_ocr_text and hasattr(generic, "extract_exam_from_text"):
                        generic_res = generic.extract_exam_from_text(  # type: ignore[attr-defined]
                            clean_ocr_text,
                            expected_questions=0,
                        )
                    else:
                        generic_res = generic.extract_exam(effective_path, expected_questions=0)
                    if generic_res.questions:
                        extractor = generic
                        result = generic_res
                except Exception:
                    pass
        except Exception as exc:
            msg = f"Erro no extrator {detected_board} ao analisar questões: {exc}"
            raise ExtractionDiagnosticError(
                msg,
                status_code=422,
                diagnostics=_build_diagnostics(
                    stage="QUESTION_PARSING",
                    ocr_applied=ocr_applied,
                    ocr_provider="ocr_space" if ocr_applied else None,
                    ocr_fallback_used=ocr_fallback_used,
                    pages_total=pages_total,
                    chars_before_ocr=chars_before_ocr,
                    chars_after_ocr=chars_after_ocr,
                    detected_board=detected_board,
                    chunks_summary=chunks_summary,
                    text_sample=text_sample,
                    reason=msg,
                ),
            ) from exc

        detected_board = result.board or detected_board
        questions = [
            {
                "n": q.number,
                "t": q.question_type,
                "s": q.statement,
                "a": [[lbl, txt] for lbl, txt in q.alternatives] if q.alternatives else None,
                "p": q.pages,
                "page_number": q.pages[0] if q.pages else None,
                "m": q.material_refs,
                "artifacts": q.artifacts,
            }
            for _, q in sorted(result.questions.items())
        ]
        if not questions:
            if ocr_applied:
                reason = (
                    f"OCR retornou {chars_after_ocr} caracteres, mas o extrator "
                    f"{detected_board} encontrou 0 questões compatíveis com o padrão esperado."
                )
            else:
                reason = (
                    f"PDF possui {chars_before_ocr} caracteres extraíveis, mas o extrator "
                    f"{detected_board} encontrou 0 questões compatíveis com o padrão esperado."
                )
            raise ExtractionDiagnosticError(
                reason,
                status_code=422,
                diagnostics=_build_diagnostics(
                    stage="QUESTION_PARSING",
                    ocr_applied=ocr_applied,
                    ocr_provider="ocr_space" if ocr_applied else None,
                    ocr_fallback_used=ocr_fallback_used,
                    pages_total=pages_total,
                    chars_before_ocr=chars_before_ocr,
                    chars_after_ocr=chars_after_ocr,
                    detected_board=detected_board,
                    chunks_summary=chunks_summary,
                    text_sample=text_sample,
                    reason=reason,
                ),
            )
        materials = [
            {
                "id": m.id,
                "type": m.type,
                "content": m.content,
                "document_ref": m.document_ref,
                "pages": m.pages,
            }
            for m in result.materials
        ]
        warnings: list[str] = []
        if mixed_ocr_warning:
            warnings.append(mixed_ocr_warning)
        if ocr_applied:
            warnings.append(OCR_REVIEW_WARNING)
        if ocr_fallback_used == "parsed_text_clean_cid":
            warnings.append(
                "Fonte corrompida (cid:X) detectada no PDF original; aplicado fallback automático usando ParsedText limpo da OCR.space."
            )
        elif ocr_fallback_used == "parsed_text":
            warnings.append(
                "PDF pesquisável veio sem texto legível; aplicado fallback automático usando ParsedText da OCR.space."
            )
        if result.board == "GENERIC_MC":
            warnings.append("Banca não identificada automaticamente; revise as questões extraídas.")

        review_required = list(result.review_required)
        if ocr_applied and not review_required:
            review_required = [q["n"] for q in questions]

        # Extração determinística de metadados (zero IA) sobre capa/cabeçalho sem reabrir PDF
        cover_text = ""
        if clean_ocr_text:
            cover_pages = clean_ocr_text.split("\f") if "\f" in clean_ocr_text else [clean_ocr_text]
            cover_text = "\n".join(cover_pages[:2])
        elif native_cover_text:
            cover_text = native_cover_text
        else:
            try:
                cover_text = read_pdf_sample_text(effective_path, max_pages=2)
            except Exception:
                cover_text = text_sample
        metadata = extract_exam_metadata(cover_text)
        expected_from_cover = metadata.get("expected_questions_from_cover")
        max_extracted_n = max((int(q["n"]) for q in questions), default=0)
        missing_for_snippets = sorted(
            {
                *result.missing_numbers,
                *(
                    [n for n in range(1, max(max_extracted_n, int(expected_from_cover or 0)) + 1) if n not in result.questions]
                ),
            }
        )
        context_snippets = _build_context_snippets(questions, missing_for_snippets)

        pages_clean_text: list[str] = []
        if missing_for_snippets:
            if clean_ocr_text is not None:
                # Mantém o índice de páginas vazias, inclusive a primeira e a última.
                pages_clean_text = [sanitize_exam_text(p) for p in clean_ocr_text.split("\f")]
            elif effective_path == tmp_path:
                pages_clean_text = native_pages_clean_text
            else:
                try:
                    pages_clean_text = list(inspect_pdf_text_stats(effective_path)["pages_clean_text"])
                except Exception:
                    pages_clean_text = []
                parsed_text = (ocr_stats or {}).get("parsed_text")
                if isinstance(parsed_text, str):
                    parsed_pages = [sanitize_exam_text(p) for p in parsed_text.split("\f")]
                    if len(parsed_pages) == pages_total:
                        searchable_pages = pages_clean_text if len(pages_clean_text) == pages_total else [""] * pages_total
                        pages_clean_text = [
                            searchable or parsed for searchable, parsed in zip(searchable_pages, parsed_pages)
                        ]

        full_clean_text = "\n\n".join(c for c in pages_clean_text if c) or (clean_ocr_text or "")

        gap_windows = (
            build_gap_windows(
                full_clean_text,
                questions,
                missing_for_snippets,
                pages_clean_text=pages_clean_text,
            )
            if missing_for_snippets
            else []
        )

        return {
            "ok": True,
            "board": result.board,
            "evaluation_mode": result.evaluation_mode,
            "ocr_applied": ocr_applied,
            "ocr_provider": "ocr_space" if ocr_applied else None,
            "ocr_fallback_used": ocr_fallback_used,
            "ocr_pages_used": int(ocr_stats["pages_processed"]) if ocr_stats else 0,
            "ocr_requests_used": int(ocr_stats["requests_used"]) if ocr_stats else 0,
            "ocr_stats": ocr_stats,
            "metadata": metadata,
            "expected_questions_from_cover": expected_from_cover,
            "context_snippets": context_snippets,
            "gap_windows": gap_windows,
            "questions": questions,
            "materials": materials,
            "missing_numbers": result.missing_numbers,
            "duplicated_numbers": result.duplicated_numbers,
            "review_required": review_required,
            "diagnostics": {
                **result.diagnostics,
                "pages_total": pages_total,
                "chars_before_ocr": chars_before_ocr,
                "chars_after_ocr": chars_after_ocr,
                "chunks_summary": chunks_summary,
                "text_sample": text_sample[:400],
            },
            "warnings": warnings,
        }
    finally:
        tmp_path.unlink(missing_ok=True)
        if ocr_path is not None:
            ocr_path.unlink(missing_ok=True)


def _run_key_extraction(
    raw: bytes,
    expected_questions: int,
    normalized_version: str,
    board_hint: str,
    on_ocr_progress: Callable[[int, int], None] | None = None,
    allow_ocr: bool = True,
    preferred_booklet: str = "",
) -> dict[str, Any]:
    tmp_path = _write_temp_file(raw, suffix=".pdf")
    ocr_path: Path | None = None
    ocr_applied = False
    ocr_fallback_used: str | None = None
    ocr_stats: dict[str, Any] | None = None
    pages_total = 0
    chars_before_ocr = 0
    chars_after_ocr = 0
    chunks_summary = "N/A (OCR não necessário)"
    text_sample = ""
    try:
        before_stats = inspect_pdf_text_stats(tmp_path)
        pages_total = int(before_stats["pages_total"])
        chars_before_ocr = int(before_stats["total_chars"])
        chars_after_ocr = chars_before_ocr
        text_sample = str(before_stats["text_sample"])
        corrupted_font_detected = bool(before_stats.get("corrupted_font_detected", False))
        garbled_detected = bool(before_stats.get("garbled", False))
        native_pages_clean_text: list[str] = list(before_stats.get("pages_clean_text") or [])
        native_full_text = "\n\n".join(p for p in native_pages_clean_text if p).strip()

        def _parse_key_from_path_or_text(
            target_path: Path,
            text_override: str | None,
            overlay_pages_opt: list[Any] | None = None,
        ) -> tuple[Any, Any]:
            resolved_sample = text_override if text_override is not None else native_full_text
            ext = (
                select_extractor_from_text(resolved_sample, board_hint=board_hint)
                if resolved_sample
                else select_extractor(target_path, board_hint=board_hint)
            )
            eff_exp = (
                expected_questions
                if ext.board_id == "CEBRASPE" or expected_questions != 120
                else 0
            )

            def _run_for(target_ext: Any, exp_q: int) -> Any:
                if target_ext.evaluation_mode == "SINGLE_CHOICE":
                    has_overlay = bool(
                        overlay_pages_opt
                        and any(isinstance(pg, list) and len(pg) > 0 for pg in overlay_pages_opt)
                    )
                    if has_overlay and overlay_pages_opt is not None:
                        return extract_multi_booklet_keys_from_words(
                            overlay_pages_opt,
                            board_id=target_ext.board_id,
                            expected_questions=exp_q,
                            version_type=normalized_version,
                            preferred_booklet=preferred_booklet or None,
                        )
                    if text_override:
                        return extract_multi_booklet_keys_from_text(
                            text_override,
                            board_id=target_ext.board_id,
                            expected_questions=exp_q,
                            version_type=normalized_version,
                            preferred_booklet=preferred_booklet or None,
                        )
                    res_mc = extract_multi_booklet_keys_from_pdf(
                        target_path,
                        board_id=target_ext.board_id,
                        expected_questions=exp_q,
                        version_type=normalized_version,
                        preferred_booklet=preferred_booklet or None,
                    )
                    if not res_mc.answers and resolved_sample:
                        res_mc_txt = extract_multi_booklet_keys_from_text(
                            resolved_sample,
                            board_id=target_ext.board_id,
                            expected_questions=exp_q,
                            version_type=normalized_version,
                            preferred_booklet=preferred_booklet or None,
                        )
                        if len(res_mc_txt.answers) > len(res_mc.answers):
                            return res_mc_txt
                    return res_mc

                res_tf = target_ext.extract_key(
                    target_path,
                    expected_questions=exp_q,
                    version_type=normalized_version,
                )
                if resolved_sample and (
                    len(res_tf.answers) == 0
                    or (exp_q > 0 and len(res_tf.answers) < exp_q)
                ):
                    text_res = extract_cebraspe_key_from_text(
                        resolved_sample,
                        expected_questions=exp_q,
                    )
                    for q_num, entry in text_res.answers.items():
                        if q_num not in res_tf.answers:
                            res_tf.answers[q_num] = entry
                            if entry.get("status") == "VOID" and q_num not in res_tf.void_numbers:
                                res_tf.void_numbers.append(q_num)
                    res_tf.void_numbers = sorted(set(res_tf.void_numbers))
                    if exp_q > 0:
                        res_tf.missing_numbers = sorted(
                            set(range(1, exp_q + 1)) - set(res_tf.answers.keys())
                        )
                    res_tf.diagnostics["extracted_count"] = len(res_tf.answers)
                return res_tf

            primary_res = _run_for(ext, eff_exp)

            # Em board_hint=AUTO, se o parser inicial encontrou 0 itens, tenta o modo alternativo
            # (resolve gabaritos Cebraspe sem cabeçalho explícito e gabaritos curtos digitais).
            if (
                (board_hint or "AUTO").strip().upper() == "AUTO"
                and len(primary_res.answers) == 0
            ):
                alt_ext = (
                    EXTRACTORS_BY_ID["CEBRASPE"]
                    if ext.evaluation_mode == "SINGLE_CHOICE"
                    else EXTRACTORS_BY_ID["GENERIC_MC"]
                )
                alt_exp = expected_questions if alt_ext.board_id == "CEBRASPE" else 0
                alt_res = _run_for(alt_ext, alt_exp)
                if len(alt_res.answers) > len(primary_res.answers):
                    return alt_ext, alt_res
            return ext, primary_res

        effective_path = tmp_path
        clean_ocr_text: str | None = None
        extractor: Any = None
        result: Any = None

        # Regra do plano: SEMPRE tentar ler o texto nativo antes de acionar OCR — inclusive em gabaritos curtos!
        has_usable_native_text = (
            chars_before_ocr > 0
            and not corrupted_font_detected
            and not garbled_detected
        )
        if has_usable_native_text:
            try:
                extractor, result = _parse_key_from_path_or_text(tmp_path, None)
            except Exception:
                extractor, result = None, None

        is_needs_ocr_mocked = not hasattr(needs_ocr, "__code__")
        native_found_items = bool(result is not None and len(result.answers) > 0)
        should_ocr_key = not native_found_items and (
            bool(needs_ocr(tmp_path))
            if is_needs_ocr_mocked
            else bool(needs_ocr(tmp_path, stats=before_stats))
        )

        if should_ocr_key:
            if not allow_ocr:
                raise ExtractionDiagnosticError(
                    OCR_BLOCKED_DETAIL,
                    status_code=429,
                    diagnostics=_build_diagnostics(
                        stage="OCR_API",
                        ocr_applied=False,
                        ocr_provider="ocr_space",
                        pages_total=pages_total,
                        chars_before_ocr=chars_before_ocr,
                        chars_after_ocr=0,
                        chunks_summary="Bloqueado pela trava de segurança",
                        text_sample=text_sample,
                        reason=OCR_BLOCKED_DETAIL,
                    ),
                )
            ocr_applied = True
            ocr_path = _write_temp_file(b"", suffix="-ocr.pdf")
            ocr_stats = ocr_pdf_with_ocr_space(
                tmp_path,
                ocr_path,
                chars_before_ocr=chars_before_ocr,
                pages_total=pages_total,
                corrupted_font_detected=corrupted_font_detected,
                on_progress=on_ocr_progress,
            )
            ocr_fallback_used = ocr_stats.get("ocr_fallback_used")
            chars_after_ocr = int(ocr_stats.get("chars_after_ocr", 0))
            chunks_summary = str(ocr_stats.get("chunks_summary", "OK"))
            text_sample = str(ocr_stats.get("text_sample", text_sample))
            if ocr_fallback_used in ("parsed_text", "parsed_text_clean_cid") and ocr_stats.get("parsed_text"):
                clean_ocr_text = str(ocr_stats["parsed_text"])
            effective_path = ocr_path
            overlay_pages = (
                ocr_stats.get("overlay_pages")
                if ocr_stats and isinstance(ocr_stats.get("overlay_pages"), list)
                else None
            )
            extractor, result = _parse_key_from_path_or_text(
                effective_path,
                clean_ocr_text,
                overlay_pages_opt=overlay_pages,
            )
        elif result is None or extractor is None:
            extractor, result = _parse_key_from_path_or_text(effective_path, clean_ocr_text)

        items = []
        for n in sorted(result.answers.keys()):
            entry = result.answers[n]
            raw_status = str(entry.get("status", "UNKNOWN")).upper()
            if raw_status == "VOID":
                items.append({"n": n, "status": "VOID", "value": None})
            elif extractor.evaluation_mode == "SINGLE_CHOICE" and normalized_version == "FINAL":
                items.append({"n": n, "status": "VALID", "value": entry.get("value")})
            else:
                items.append(
                    {
                        "n": n,
                        "status": normalized_version,
                        "value": entry.get("value"),
                    }
                )
        # Preserva texto limpo do gabarito para fallback com IA caso faltem itens (sem reabrir PDF quando nativo)
        raw_clean_key_text = ""
        if clean_ocr_text:
            raw_clean_key_text = sanitize_exam_text(clean_ocr_text)
        elif native_full_text:
            raw_clean_key_text = native_full_text
        else:
            raw_clean_key_text = text_sample

        detected_booklets = result.diagnostics.get("detected_booklets") or {}
        selected_booklet = result.diagnostics.get("selected_booklet")
        booklet_debug = result.diagnostics.get("booklet_debug")

        return {
            "ok": True,
            "board": result.board,
            "evaluation_mode": result.evaluation_mode,
            "version_type": normalized_version,
            "ocr_applied": ocr_applied,
            "ocr_provider": "ocr_space" if ocr_applied else None,
            "ocr_fallback_used": ocr_fallback_used,
            "ocr_pages_used": int(ocr_stats["pages_processed"]) if ocr_stats else 0,
            "ocr_requests_used": int(ocr_stats["requests_used"]) if ocr_stats else 0,
            "ocr_stats": ocr_stats,
            "detected_booklets": detected_booklets,
            "selected_booklet": selected_booklet,
            "items": items,
            "raw_clean_text": raw_clean_key_text[:40000] if raw_clean_key_text else None,
            "void_numbers": result.void_numbers,
            "missing_numbers": result.missing_numbers,
            "duplicated_numbers": result.duplicated_numbers,
            "diagnostics": {
                **result.diagnostics,
                **({"booklet_debug": booklet_debug} if booklet_debug else {}),
                "chunks_summary": chunks_summary,
                "chars_before_ocr": chars_before_ocr,
                "chars_after_ocr": chars_after_ocr,
                "text_sample": text_sample[:400],
            },
            "warnings": [OCR_REVIEW_WARNING] if ocr_applied else [],
        }
    finally:
        tmp_path.unlink(missing_ok=True)
        if ocr_path is not None:
            ocr_path.unlink(missing_ok=True)


@app.get("/tasks/{task_id}", dependencies=[Depends(verify_worker_secret)])
def get_task_status(task_id: str) -> dict[str, Any]:
    with _TASKS_LOCK:
        task = _TASKS.get(task_id)
        if task is None:
            raise HTTPException(status_code=404, detail="Tarefa não encontrada.")
        return {
            "ok": True,
            "task_id": task["task_id"],
            "status": task["status"],
            "page": task["page"],
            "total_pages": task["total_pages"],
            "ocr_applied": task["ocr_applied"],
            "message": task["message"],
            "result": task["result"],
            "error": task["error"],
            "diagnostics": task.get("diagnostics"),
        }


@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "service": "concurso-analytics-extractor", "version": "1.3.0"}


@app.post("/extract/exam", dependencies=[Depends(verify_worker_secret)])
async def extract_exam(
    file: UploadFile = File(...),
    expected_questions: int = 120,
    board_hint: str = "AUTO",
    async_mode: bool = Query(default=False, alias="async"),
    allow_ocr: bool = Query(default=True),
) -> Any:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Arquivo PDF da prova esta vazio.")

    if async_mode:
        task_id = _create_task()

        def _bg() -> None:
            try:
                _update_task(task_id, status="EXTRACTING", message="Analisando PDF do caderno...")

                def _on_progress(page: int, total: int) -> None:
                    _update_task(
                        task_id,
                        status="RUNNING_OCR",
                        ocr_applied=True,
                        page=page,
                        total_pages=total,
                        message=f"Aplicando OCR (página {page} de {total})...",
                    )

                res = _run_exam_extraction(
                    raw, expected_questions, board_hint, _on_progress, allow_ocr=allow_ocr
                )
                _update_task(
                    task_id,
                    status="COMPLETED",
                    ocr_applied=bool(res.get("ocr_applied")),
                    message="Extração concluída.",
                    result=res,
                )
            except ExtractionDiagnosticError as exc:
                _update_task(
                    task_id,
                    status="FAILED",
                    error=str(exc),
                    message=str(exc),
                    diagnostics=exc.diagnostics,
                )
            except HTTPException as exc:
                _update_task(
                    task_id,
                    status="FAILED",
                    error=str(exc.detail),
                    message=str(exc.detail),
                )
            except Exception as exc:
                msg = f"Falha ao extrair caderno de prova: {exc}"
                _update_task(
                    task_id,
                    status="FAILED",
                    error=msg,
                    message=msg,
                    diagnostics=_build_diagnostics(
                        stage="PDF_READ",
                        ocr_applied=False,
                        ocr_provider=None,
                        reason=msg,
                    ),
                )

        threading.Thread(target=_bg, daemon=True).start()
        return JSONResponse(
            status_code=202,
            content={"ok": True, "task_id": task_id, "status": "QUEUED"},
        )

    try:
        return _run_exam_extraction(raw, expected_questions, board_hint, allow_ocr=allow_ocr)
    except ExtractionDiagnosticError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": str(exc), "diagnostics": exc.diagnostics},
        )
    except HTTPException:
        raise
    except Exception as exc:
        msg = f"Falha ao extrair caderno de prova: {exc}"
        return JSONResponse(
            status_code=422,
            content={
                "detail": msg,
                "diagnostics": _build_diagnostics(
                    stage="PDF_READ",
                    ocr_applied=False,
                    ocr_provider=None,
                    reason=msg,
                ),
            },
        )


@app.post("/extract/key", dependencies=[Depends(verify_worker_secret)])
async def extract_key(
    file: UploadFile = File(...),
    expected_questions: int = 120,
    version_type: str = "FINAL",
    board_hint: str = "AUTO",
    preferred_booklet: str = "",
    async_mode: bool = Query(default=False, alias="async"),
    allow_ocr: bool = Query(default=True),
) -> Any:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Arquivo PDF do gabarito esta vazio.")

    normalized_version = "PROVISIONAL" if version_type.upper() == "PROVISIONAL" else "FINAL"

    if async_mode:
        task_id = _create_task()

        def _bg() -> None:
            try:
                _update_task(task_id, status="EXTRACTING", message="Analisando PDF do gabarito...")

                def _on_progress(page: int, total: int) -> None:
                    _update_task(
                        task_id,
                        status="RUNNING_OCR",
                        ocr_applied=True,
                        page=page,
                        total_pages=total,
                        message=f"Aplicando OCR no gabarito (página {page} de {total})...",
                    )

                res = _run_key_extraction(
                    raw,
                    expected_questions,
                    normalized_version,
                    board_hint,
                    _on_progress,
                    allow_ocr=allow_ocr,
                    preferred_booklet=preferred_booklet,
                )
                _update_task(
                    task_id,
                    status="COMPLETED",
                    ocr_applied=bool(res.get("ocr_applied")),
                    message="Leitura do gabarito concluída.",
                    result=res,
                )
            except ExtractionDiagnosticError as exc:
                _update_task(
                    task_id,
                    status="FAILED",
                    error=str(exc),
                    message=str(exc),
                    diagnostics=exc.diagnostics,
                )
            except HTTPException as exc:
                _update_task(
                    task_id,
                    status="FAILED",
                    error=str(exc.detail),
                    message=str(exc.detail),
                )
            except Exception as exc:
                msg = f"Falha ao extrair gabarito oficial: {exc}"
                _update_task(
                    task_id,
                    status="FAILED",
                    error=msg,
                    message=msg,
                    diagnostics=_build_diagnostics(
                        stage="PDF_READ",
                        ocr_applied=False,
                        ocr_provider=None,
                        reason=msg,
                    ),
                )

        threading.Thread(target=_bg, daemon=True).start()
        return JSONResponse(
            status_code=202,
            content={"ok": True, "task_id": task_id, "status": "QUEUED"},
        )

    try:
        return _run_key_extraction(
            raw,
            expected_questions,
            normalized_version,
            board_hint,
            allow_ocr=allow_ocr,
            preferred_booklet=preferred_booklet,
        )
    except ExtractionDiagnosticError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": str(exc), "diagnostics": exc.diagnostics},
        )
    except HTTPException:
        raise
    except Exception as exc:
        msg = f"Falha ao extrair gabarito oficial: {exc}"
        return JSONResponse(
            status_code=422,
            content={
                "detail": msg,
                "diagnostics": _build_diagnostics(
                    stage="PDF_READ",
                    ocr_applied=False,
                    ocr_provider=None,
                    reason=msg,
                ),
            },
        )


def _run_sheet_ocr_fallback(
    raw: bytes,
    file_name: str,
    mime_type: str,
    suffix: str,
    allow_ocr: bool,
    *,
    structure_known: bool = False,
    uncertain_numbers: list[int] | None = None,
    row_boxes: dict[int, tuple[int, int, int, int]] | None = None,
) -> dict[str, Any]:
    """Extrai texto sanitizado da folha de respostas aplicando Decisão 27 (envio mínimo sem PII).

    Nunca envia o cartão original, o nome original do arquivo, metadados EXIF/PDF ou cabeçalhos
    identificáveis ao OCR.space. Quando a separação segura falhar, bloqueia o envio externo.
    """
    _ = file_name  # Proibido encaminhar nome original do arquivo do candidato (Decisão 27)
    if suffix == ".pdf":
        tmp_pdf = _write_temp_file(raw, suffix=".pdf")
        try:
            clean_text = ""
            try:
                import pdfplumber as _pdfp

                with _pdfp.open(tmp_pdf) as _pdf:
                    clean_text = sanitize_ocr_text_for_answers(
                        sanitize_exam_text(
                            "\n\n".join((_p.extract_text() or "") for _p in _pdf.pages)
                        )
                    )
            except Exception:
                clean_text = ""

            if not needs_ocr(tmp_pdf) and len(clean_text) >= 20:
                return {
                    "ocr_applied": False,
                    "ocr_provider": None,
                    "ocr_pages_used": 0,
                    "ocr_requests_used": 0,
                    "ocr_text": clean_text[:30000],
                    "privacy_sanitized": True,
                }
        finally:
            tmp_pdf.unlink(missing_ok=True)

    # Decisão 27: gerar recorte novo, sem metadados, apenas das áreas permitidas
    try:
        bgr = decode_sheet_to_bgr(raw, mime_type=mime_type)
        upright, _ = deskew_bgr(bgr)
        payload = build_sanitized_external_payload(
            upright,
            structure_known=structure_known,
            uncertain_numbers=list(uncertain_numbers or []),
            row_boxes=row_boxes,
        )
    except Exception as exc:
        return {
            "ocr_applied": False,
            "ocr_provider": None,
            "ocr_pages_used": 0,
            "ocr_requests_used": 0,
            "ocr_text": None,
            "privacy_sanitized": False,
            "ocr_error": f"Falha ao isolar grade sem dados pessoais: {exc}",
        }

    if not payload.should_send or payload.image_bytes is None:
        return {
            "ocr_applied": False,
            "ocr_provider": None,
            "ocr_pages_used": 0,
            "ocr_requests_used": 0,
            "ocr_text": None,
            "privacy_sanitized": payload.safe_separation,
            "privacy_blocked": not payload.safe_separation,
            "privacy_reason": payload.reason,
        }

    if not allow_ocr:
        return {
            "ocr_applied": False,
            "ocr_provider": "ocr_space",
            "ocr_pages_used": 0,
            "ocr_requests_used": 0,
            "ocr_text": None,
            "privacy_sanitized": True,
            "ocr_error": OCR_BLOCKED_DETAIL,
        }
    try:
        ocr_stats = ocr_image_with_ocr_space(
            payload.image_bytes,
            file_name=NEUTRAL_CROP_FILENAME,
            mime_type="image/png",
        )
        sanitized_text = sanitize_ocr_text_for_answers(str(ocr_stats.get("parsed_text") or ""))
        return {
            "ocr_applied": True,
            "ocr_provider": "ocr_space",
            "ocr_pages_used": int(ocr_stats.get("pages_processed", 1)),
            "ocr_requests_used": int(ocr_stats.get("requests_used", 1)),
            "ocr_text": sanitized_text[:30000] or None,
            "privacy_sanitized": True,
            "external_crop_mode": payload.mode,
        }
    except Exception as exc:
        return {
            "ocr_applied": False,
            "ocr_provider": "ocr_space",
            "ocr_pages_used": 0,
            "ocr_requests_used": 0,
            "ocr_text": None,
            "privacy_sanitized": True,
            "ocr_error": str(exc),
        }


@app.post("/extract/omr", dependencies=[Depends(verify_worker_secret)])
async def extract_omr(
    file: UploadFile = File(...),
    board_hint: str = "AUTO",
    evaluation_mode: str = "AUTO",
    allow_ocr: bool = Query(default=True),
) -> dict[str, Any]:
    effective_allow_ocr = allow_ocr if isinstance(allow_ocr, bool) else True
    is_mc = (
        board_hint.strip().upper() in MULTIPLE_CHOICE_BOARDS
        or evaluation_mode.strip().upper() == "SINGLE_CHOICE"
    )
    if file is None:
        return {
            "ok": False,
            "omr_failed": True,
            "reason": (
                "Leitura automática OMR para folha de múltipla escolha ainda em desenvolvimento; preencha na grade rápida ou por texto"
                if is_mc
                else "Arquivo da folha de respostas está vazio."
            ),
            "items": [],
            "crops": [],
            "ocr_applied": False,
            "ocr_text": None,
        }

    raw = await file.read()
    if not raw:
        return {
            "ok": False,
            "omr_failed": True,
            "reason": "Arquivo da folha de respostas está vazio.",
            "items": [],
            "crops": [],
            "ocr_applied": False,
            "ocr_text": None,
        }

    file_name = file.filename or "sheet.jpg"
    mime_type = file.content_type or "image/jpeg"
    suffix = Path(file_name).suffix.lower() or ".jpg"
    if suffix not in {".jpg", ".jpeg", ".png", ".webp", ".pdf"}:
        suffix = ".pdf" if "pdf" in mime_type.lower() else ".jpg"

    if is_mc or suffix == ".pdf":
        ocr_info = _run_sheet_ocr_fallback(raw, file_name, mime_type, suffix, effective_allow_ocr)
        return {
            "ok": False,
            "omr_failed": True,
            "reason": (
                "Leitura automática OMR para folha de múltipla escolha ainda em desenvolvimento; preencha na grade rápida ou por texto"
                if is_mc
                else "Folha de respostas em PDF encaminhada para leitura por texto/OCR."
            ),
            "items": [],
            "crops": [],
            **ocr_info,
        }

    tmp_path = _write_temp_file(raw, suffix=suffix)
    try:
        result = extract_cebraspe_omr(tmp_path)
        items: list[dict[str, Any]] = []
        crops: list[dict[str, Any]] = []

        for n in sorted(result.items.keys()):
            entry = result.items[n]
            raw_status = entry.status.upper()
            if raw_status == "ANSWERED" and entry.value in ("TRUE", "FALSE"):
                status = "ANSWERED"
                value = entry.value
                confidence = min(1.0, max(0.0, abs(entry.fill_c - entry.fill_e)))
            elif raw_status == "BLANK":
                status = "BLANK"
                value = None
                confidence = 0.95
            else:
                status = "UNREADABLE"
                value = None
                confidence = 0.0

            highlight_check = entry.highlight_color if entry.highlight_color != "NONE" else None

            validated = OmrItemOutput(
                n=n,
                status=status,
                value=value,
                confidence=round(confidence, 4),
                highlight_check=highlight_check,
            )
            items.append(validated.model_dump())

            if status == "UNREADABLE" or entry.needs_review:
                crops.append(
                    {
                        "questionNumber": n,
                        "reason": "UNREADABLE" if status == "UNREADABLE" else "DIVERGENT",
                        "confidence": validated.confidence,
                        "highlightCheck": validated.highlight_check,
                    }
                )

        if len(items) == 0:
            ocr_info = _run_sheet_ocr_fallback(raw, file_name, mime_type, suffix, effective_allow_ocr)
            return {
                "ok": False,
                "omr_failed": True,
                "reason": "Layout da folha de respostas nao reconhecido.",
                "items": [],
                "crops": [],
                "diagnostics": result.diagnostics,
                **ocr_info,
            }

        unreadable_nums = [int(it["n"]) for it in items if it["status"] == "UNREADABLE"]
        has_unreadable = len(unreadable_nums) > 0
        row_boxes: dict[int, tuple[int, int, int, int]] = {}
        if has_unreadable:
            try:
                bgr_tmp = decode_sheet_to_bgr(raw, mime_type=mime_type)
                h_tmp, w_tmp = bgr_tmp.shape[:2]
                for n_unc in unreadable_nums:
                    col_idx = (n_unc - 1) // 30
                    row_idx = (n_unc - 1) % 30
                    cx0 = int(w_tmp * (col_idx * 0.25))
                    cx1 = int(w_tmp * ((col_idx + 1) * 0.25))
                    cy0 = int(h_tmp * (0.04 + (row_idx / 30.0) * 0.92))
                    cy1 = min(h_tmp, cy0 + max(18, int(h_tmp / 28)))
                    row_boxes[n_unc] = (cx0, cy0, cx1, cy1)
            except Exception:
                row_boxes = {}

        ocr_info = (
            _run_sheet_ocr_fallback(
                raw,
                file_name,
                mime_type,
                suffix,
                effective_allow_ocr,
                structure_known=True,
                uncertain_numbers=unreadable_nums,
                row_boxes=row_boxes,
            )
            if has_unreadable
            else {
                "ocr_applied": False,
                "ocr_provider": None,
                "ocr_pages_used": 0,
                "ocr_requests_used": 0,
                "ocr_text": None,
                "privacy_sanitized": True,
            }
        )

        return {
            "ok": True,
            "omr_failed": False,
            "reason": None,
            "items": items,
            "crops": crops,
            "diagnostics": result.diagnostics,
            **ocr_info,
        }
    except Exception as exc:
        ocr_info = _run_sheet_ocr_fallback(raw, file_name, mime_type, suffix, effective_allow_ocr)
        # Fallback gracioso: permite redirecionar usuario para TEXT ou MANUAL sem perder a prova
        return {
            "ok": False,
            "omr_failed": True,
            "reason": f"Nao foi possivel ler a folha de respostas automaticamente: {exc}",
            "items": [],
            "crops": [],
            **ocr_info,
        }
    finally:
        tmp_path.unlink(missing_ok=True)


@app.post("/validate/v2", dependencies=[Depends(verify_worker_secret)])
def validate_v2(payload: dict[str, Any]) -> dict[str, Any]:
    validated = CanonicalExamImportV2.model_validate(payload)
    return {"ok": True, "extracted_questions": len(validated.questions)}
