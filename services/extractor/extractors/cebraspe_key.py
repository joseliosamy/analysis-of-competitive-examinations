"""Extrator deterministico de gabarito oficial definitivo Cebraspe (pdfplumber)."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pdfplumber


@dataclass
class KeyExtractionResult:
    answers: dict[int, dict[str, Any]] = field(default_factory=dict)
    void_numbers: list[int] = field(default_factory=list)
    missing_numbers: list[int] = field(default_factory=list)
    duplicated_numbers: list[int] = field(default_factory=list)
    diagnostics: dict[str, Any] = field(default_factory=dict)
    board: str = "CEBRASPE"
    evaluation_mode: str = "TRUE_FALSE"


def extract_cebraspe_answer_key(
    pdf_path: str | Path,
    expected_questions: int = 120,
) -> KeyExtractionResult:
    """
    Extrai os pares Item/Gabarito (6 blocos x 20 itens) via coordenadas verticais e
    horizontais do pdfplumber.

    Mapeamento:
      - C -> {"status": "FINAL", "value": "TRUE"}
      - E -> {"status": "FINAL", "value": "FALSE"}
      - X -> {"status": "VOID",  "value": None}
    """
    path = Path(pdf_path)
    result = KeyExtractionResult()
    cells_without_text = 0
    raw_blocks = 0
    has_vector_text = False

    with pdfplumber.open(path) as pdf:
        if not pdf.pages:
            raise ValueError(f"PDF de gabarito sem paginas: {path}")

        page = pdf.pages[0]
        has_vector_text = len(page.chars) > 0
        words = page.extract_words(keep_blank_chars=False, use_text_flow=False)

        # Agrupa palavras em linhas horizontais com tolerancia de 3pt
        rows_by_y: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for w in words:
            y_bucket = round(w["top"] / 3.0) * 3
            rows_by_y[y_bucket].append(w)

        sorted_rows = [
            (y, sorted(ws, key=lambda item: item["x0"]))
            for y, ws in sorted(rows_by_y.items(), key=lambda kv: kv[0])
        ]

        # Localiza linhas "Item" e pareia com a proxima linha "Gabarito"
        i = 0
        while i < len(sorted_rows):
            _, item_words = sorted_rows[i]
            first_tok = item_words[0]["text"].strip().lower() if item_words else ""
            if first_tok == "item" and len(item_words) >= 5:
                # Procura a linha "Gabarito" imediatamente seguinte (ate 3 linhas abaixo)
                gab_words: list[dict[str, Any]] | None = None
                for j in range(i + 1, min(i + 4, len(sorted_rows))):
                    _, cand = sorted_rows[j]
                    if cand and cand[0]["text"].strip().lower() == "gabarito":
                        gab_words = cand
                        i = j
                        break

                if gab_words is not None:
                    raw_blocks += 1
                    item_nums = [w for w in item_words[1:] if w["text"].isdigit()]
                    gab_vals = [w for w in gab_words[1:] if w["text"].upper() in {"C", "E", "X"}]

                    for item_w in item_nums:
                        q_num = int(item_w["text"])
                        item_cx = (item_w["x0"] + item_w["x1"]) / 2.0

                        # Associa pelo centro horizontal mais proximo (tolerancia 12pt)
                        best_w = None
                        best_dist = 999.0
                        for gw in gab_vals:
                            g_cx = (gw["x0"] + gw["x1"]) / 2.0
                            dist = abs(g_cx - item_cx)
                            if dist < best_dist:
                                best_dist = dist
                                best_w = gw

                        if best_w is None or best_dist > 14.0:
                            cells_without_text += 1
                            continue

                        tok = best_w["text"].upper()
                        if q_num in result.answers:
                            result.duplicated_numbers.append(q_num)

                        if tok == "C":
                            result.answers[q_num] = {"status": "FINAL", "value": "TRUE"}
                        elif tok == "E":
                            result.answers[q_num] = {"status": "FINAL", "value": "FALSE"}
                        elif tok == "X":
                            result.answers[q_num] = {"status": "VOID", "value": None}
                            result.void_numbers.append(q_num)
            i += 1

    expected_set = set(range(1, expected_questions + 1))
    extracted_set = set(result.answers.keys())
    result.missing_numbers = sorted(expected_set - extracted_set)
    result.void_numbers = sorted(set(result.void_numbers))
    result.duplicated_numbers = sorted(set(result.duplicated_numbers))

    result.diagnostics = {
        "has_vector_text": has_vector_text,
        "blocks_detected": raw_blocks,
        "extracted_count": len(result.answers),
        "expected_count": expected_questions,
        "cells_without_text": cells_without_text,
        "void_numbers": result.void_numbers,
        "missing_numbers": result.missing_numbers,
        "duplicated_numbers": result.duplicated_numbers,
    }
    return result
