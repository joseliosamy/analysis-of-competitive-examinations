"""Extrator deterministico universal de gabarito Certo/Errado (Cebraspe e similares)."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
import re
from typing import Any

import pdfplumber

ITEM_HEADERS = {"item", "itens", "questao", "questão", "q.", "q", "nº", "n°", "no", "num", "numero", "número"}
GAB_HEADERS = {"gabarito", "gab", "gab.", "resposta", "respostas", "resp", "resp."}

_TF_TEXT_PAIR_RE = re.compile(
    r"(?<!\d)(\d{1,3})(?:\s*[:.\-)=–]\s*|\s+|\s*(?=\*))(ANULAD[AO]|ANUL\.?|NUL[AO]|X|\*|C|E)(?!\w)",
    re.IGNORECASE,
)


@dataclass
class KeyExtractionResult:
    answers: dict[int, dict[str, Any]] = field(default_factory=dict)
    void_numbers: list[int] = field(default_factory=list)
    missing_numbers: list[int] = field(default_factory=list)
    duplicated_numbers: list[int] = field(default_factory=list)
    diagnostics: dict[str, Any] = field(default_factory=dict)
    board: str = "CEBRASPE"
    evaluation_mode: str = "TRUE_FALSE"


def _normalize_tf_token(raw: str | None) -> str | None:
    if not raw:
        return None
    tok = raw.strip().upper().rstrip(".")
    if not tok:
        return None
    if tok == "C" or tok == "CERTO" or tok == "TRUE" or tok == "V":
        return "TRUE"
    if tok == "E" or tok == "ERRADO" or tok == "FALSE" or tok == "F":
        return "FALSE"
    if tok in {"X", "*", "ANUL", "ANULADA", "ANULADO", "NULA", "NULO", "VOID"} or tok.startswith("ANUL"):
        return "VOID"
    return None


def _store_tf_answer(result: KeyExtractionResult, q_num: int, norm: str, *, allow_overwrite: bool = False) -> bool:
    if q_num <= 0 or q_num > 300:
        return False
    if q_num in result.answers:
        if allow_overwrite:
            pass
        else:
            return False
    if norm == "VOID":
        result.answers[q_num] = {"status": "VOID", "value": None}
        if q_num not in result.void_numbers:
            result.void_numbers.append(q_num)
    else:
        result.answers[q_num] = {"status": "FINAL", "value": norm}
    return True


def _extract_tf_from_tables(
    tables: list[list[list[str | None]]],
    result: KeyExtractionResult,
) -> int:
    """Camada B: extrai pares (num, C/E/X/ANULADA) diretamente de grades estruturadas do pdfplumber."""
    added = 0
    for table in tables or []:
        if not table:
            continue
        cleaned_rows = [
            [(cell or "").strip() for cell in row]
            for row in table
            if row and any((c or "").strip() for c in row)
        ]
        # 1) Linhas horizontais pareadas: [1, 2, 3, ...] seguido de [C, E, X, ...]
        idx = 0
        while idx + 1 < len(cleaned_rows):
            row_a = cleaned_rows[idx]
            row_b = cleaned_rows[idx + 1]
            num_positions = [
                (col_i, int(val))
                for col_i, val in enumerate(row_a)
                if val.isdigit() and 1 <= int(val) <= 300
            ]
            if len(num_positions) >= 2:
                val_hits = 0
                pairs: list[tuple[int, str]] = []
                for col_i, q_num in num_positions:
                    if col_i < len(row_b):
                        norm = _normalize_tf_token(row_b[col_i])
                        if norm is not None:
                            val_hits += 1
                            pairs.append((q_num, norm))
                if val_hits >= max(2, int(len(num_positions) * 0.5)):
                    for q_num, norm in pairs:
                        if _store_tf_answer(result, q_num, norm):
                            added += 1
                    idx += 2
                    continue
            idx += 1

        # 2) Tabelas verticais: [num, val] ou [num, val, num, val, ...]
        for row in cleaned_rows:
            c = 0
            while c + 1 < len(row):
                a_tok = row[c]
                b_tok = row[c + 1]
                if a_tok.isdigit():
                    q_num = int(a_tok)
                    norm = _normalize_tf_token(b_tok)
                    if 1 <= q_num <= 300 and norm is not None:
                        if _store_tf_answer(result, q_num, norm):
                            added += 1
                        c += 2
                        continue
                c += 1
    return added


def extract_cebraspe_key_from_text(
    text: str,
    expected_questions: int = 120,
) -> KeyExtractionResult:
    """Camada C: fallback textual para gabaritos TRUE_FALSE (ex.: pos-OCR ou sem grade limpa)."""
    result = KeyExtractionResult()
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]

    # 1) Matrizes de 2 linhas ("1 2 3 4 5" / "C E X C E")
    i = 0
    while i + 1 < len(lines):
        tokens_a = lines[i].split()
        tokens_b = lines[i + 1].split()
        # Ignora rotulo opcional na primeira coluna ("Item" / "Gabarito")
        if tokens_a and tokens_a[0].strip().lower().rstrip(":") in ITEM_HEADERS:
            tokens_a = tokens_a[1:]
        if tokens_b and tokens_b[0].strip().lower().rstrip(":") in GAB_HEADERS:
            tokens_b = tokens_b[1:]

        if (
            len(tokens_a) >= 2
            and all(t.isdigit() and 1 <= int(t) <= 300 for t in tokens_a)
            and len(tokens_b) >= len(tokens_a)
            and all(_normalize_tf_token(t) is not None for t in tokens_b[: len(tokens_a)])
        ):
            for num_tok, val_tok in zip(tokens_a, tokens_b[: len(tokens_a)]):
                norm = _normalize_tf_token(val_tok)
                if norm is not None:
                    _store_tf_answer(result, int(num_tok), norm)
            i += 2
            continue
        i += 1

    # 2) Pares explicitos ("1 C", "01: E", "12 - X", "49 - ANULADA", "1-C")
    for m in _TF_TEXT_PAIR_RE.finditer(text or ""):
        q_num = int(m.group(1))
        if not (1 <= q_num <= 300):
            continue
        if expected_questions > 0 and q_num > expected_questions:
            continue
        norm = _normalize_tf_token(m.group(2))
        if norm is not None:
            _store_tf_answer(result, q_num, norm)

    expected_set = set(range(1, expected_questions + 1)) if expected_questions > 0 else set()
    extracted_set = set(result.answers.keys())
    result.missing_numbers = sorted(expected_set - extracted_set) if expected_set else []
    result.void_numbers = sorted(set(result.void_numbers))
    result.duplicated_numbers = sorted(set(result.duplicated_numbers))
    result.diagnostics = {
        "has_vector_text": False,
        "blocks_detected": 0,
        "tables_used": 0,
        "text_fallback_used": True,
        "extracted_count": len(result.answers),
        "expected_count": expected_questions,
        "cells_without_text": 0,
        "void_numbers": result.void_numbers,
        "missing_numbers": result.missing_numbers,
        "duplicated_numbers": result.duplicated_numbers,
    }
    return result


def extract_cebraspe_answer_key(
    pdf_path: str | Path,
    expected_questions: int = 120,
) -> KeyExtractionResult:
    """
    Extrai os pares Item/Gabarito em 3 camadas encadeadas (todas as paginas):
      - Camada A: coordenadas adaptativas (Item/Gabarito e sinonimos)
      - Camada B: tabelas estruturadas (`page.extract_tables()`)
      - Camada C: fallback textual (`extract_cebraspe_key_from_text`)

    Mapeamento:
      - C -> {"status": "FINAL", "value": "TRUE"}
      - E -> {"status": "FINAL", "value": "FALSE"}
      - X / * / ANUL* -> {"status": "VOID",  "value": None}
    """
    path = Path(pdf_path)
    result = KeyExtractionResult()
    cells_without_text = 0
    raw_blocks = 0
    tables_used = 0
    text_fallback_used = False
    has_vector_text = False
    all_pages_text: list[str] = []

    with pdfplumber.open(path) as pdf:
        if not pdf.pages:
            raise ValueError(f"PDF de gabarito sem paginas: {path}")

        # Camada A: coordenadas adaptativas em TODAS as paginas
        for page in pdf.pages:
            if len(page.chars) > 0:
                has_vector_text = True
            words = page.extract_words(keep_blank_chars=False, use_text_flow=False)

            rows_by_y: dict[int, list[dict[str, Any]]] = defaultdict(list)
            for w in words:
                y_bucket = round(w["top"] / 3.0) * 3
                rows_by_y[y_bucket].append(w)

            sorted_rows = [
                (y, sorted(ws, key=lambda item: item["x0"]))
                for y, ws in sorted(rows_by_y.items(), key=lambda kv: kv[0])
            ]

            i = 0
            while i < len(sorted_rows):
                _, item_words = sorted_rows[i]
                first_tok = item_words[0]["text"].strip().lower().rstrip(":") if item_words else ""
                item_digits_count = sum(1 for w in item_words if w["text"].isdigit())
                is_item_row = (first_tok in ITEM_HEADERS and item_digits_count >= 3) or (
                    item_digits_count >= 8 and item_digits_count >= len(item_words) - 1
                )
                if is_item_row:
                    gab_words: list[dict[str, Any]] | None = None
                    for j in range(i + 1, min(i + 4, len(sorted_rows))):
                        _, cand = sorted_rows[j]
                        if not cand:
                            continue
                        cand_first = cand[0]["text"].strip().lower().rstrip(":")
                        cand_vals_count = sum(
                            1 for w in cand if _normalize_tf_token(w["text"]) is not None
                        )
                        if cand_first in GAB_HEADERS or (
                            cand_vals_count >= max(3, int(item_digits_count * 0.5))
                        ):
                            gab_words = cand
                            i = j
                            break

                    if gab_words is not None:
                        raw_blocks += 1
                        num_slice = item_words[1:] if first_tok in ITEM_HEADERS else item_words
                        gab_first = gab_words[0]["text"].strip().lower().rstrip(":")
                        val_slice = gab_words[1:] if gab_first in GAB_HEADERS else gab_words

                        item_nums = [w for w in num_slice if w["text"].isdigit() and 1 <= int(w["text"]) <= 300]
                        gab_vals = [w for w in val_slice if _normalize_tf_token(w["text"]) is not None]

                        # Tolerancia adaptativa baseada na distancia media entre colunas (piso seguro 14pt)
                        item_centers = sorted((w["x0"] + w["x1"]) / 2.0 for w in item_nums)
                        if len(item_centers) >= 2:
                            gaps = [item_centers[k + 1] - item_centers[k] for k in range(len(item_centers) - 1)]
                            avg_gap = sum(gaps) / len(gaps)
                            tol = min(max(14.0, avg_gap * 0.45), 32.0)
                        else:
                            tol = 14.0

                        for item_w in item_nums:
                            q_num = int(item_w["text"])
                            item_cx = (item_w["x0"] + item_w["x1"]) / 2.0

                            best_w = None
                            best_dist = 999.0
                            for gw in gab_vals:
                                g_cx = (gw["x0"] + gw["x1"]) / 2.0
                                dist = abs(g_cx - item_cx)
                                if dist < best_dist:
                                    best_dist = dist
                                    best_w = gw

                            if best_w is None or best_dist > tol:
                                cells_without_text += 1
                                continue

                            norm = _normalize_tf_token(best_w["text"])
                            if norm is None:
                                cells_without_text += 1
                                continue

                            if q_num in result.answers:
                                result.duplicated_numbers.append(q_num)

                            if norm == "VOID":
                                result.answers[q_num] = {"status": "VOID", "value": None}
                                result.void_numbers.append(q_num)
                            else:
                                result.answers[q_num] = {"status": "FINAL", "value": norm}
                i += 1

        # Camada B: se ainda faltam itens, complementa com extract_tables() em todas as paginas
        if expected_questions > 0 and len(result.answers) < expected_questions:
            for page in pdf.pages:
                try:
                    tables = page.extract_tables() or []
                except Exception:
                    tables = []
                if tables:
                    added = _extract_tf_from_tables(tables, result)
                    if added > 0:
                        tables_used += 1

        # Camada C: se ainda faltam itens, complementa com fallback textual
        if expected_questions > 0 and len(result.answers) < expected_questions:
            for page in pdf.pages:
                try:
                    all_pages_text.append(page.extract_text() or "")
                except Exception:
                    pass
            joined = "\n".join(all_pages_text).strip()
            if joined:
                text_res = extract_cebraspe_key_from_text(joined, expected_questions=expected_questions)
                merged_any = False
                for q_num, entry in text_res.answers.items():
                    if q_num not in result.answers:
                        result.answers[q_num] = entry
                        if entry.get("status") == "VOID" and q_num not in result.void_numbers:
                            result.void_numbers.append(q_num)
                        merged_any = True
                if merged_any:
                    text_fallback_used = True

    expected_set = set(range(1, expected_questions + 1)) if expected_questions > 0 else set()
    extracted_set = set(result.answers.keys())
    result.missing_numbers = sorted(expected_set - extracted_set) if expected_set else []
    result.void_numbers = sorted(set(result.void_numbers))
    result.duplicated_numbers = sorted(set(result.duplicated_numbers))

    result.diagnostics = {
        "has_vector_text": has_vector_text,
        "blocks_detected": raw_blocks,
        "tables_used": tables_used,
        "text_fallback_used": text_fallback_used,
        "extracted_count": len(result.answers),
        "expected_count": expected_questions,
        "cells_without_text": cells_without_text,
        "void_numbers": result.void_numbers,
        "missing_numbers": result.missing_numbers,
        "duplicated_numbers": result.duplicated_numbers,
    }
    return result
