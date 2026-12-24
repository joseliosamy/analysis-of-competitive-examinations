"""Registry central de extratores por banca."""

from __future__ import annotations

from pathlib import Path
import re

import pdfplumber

from extractors.base import BoardExtractor
from extractors.cebraspe_exam import ExamExtractionResult, extract_cebraspe_exam
from extractors.cebraspe_key import KeyExtractionResult, extract_cebraspe_answer_key
from extractors.multiple_choice import (
    FCCExtractor,
    FGVExtractor,
    GenericMultipleChoiceExtractor,
    VUNESPExtractor,
)


class CebraspeExtractor(BoardExtractor):
    board_id = "CEBRASPE"
    evaluation_mode = "TRUE_FALSE"

    def detect(self, pdf_text: str) -> float:
        upper = pdf_text.upper()
        score = 0.0
        if "CEBRASPE" in upper or "CESPE" in upper:
            score += 0.65
        if "JULGUE O" in upper or "JULGUE OS ITENS" in upper:
            score += 0.25
        if "CERTO" in upper and "ERRADO" in upper:
            score += 0.2
        if re.search(r"GABARITO\s+DEFINITIVO", upper) and re.search(r"\bITEM\b", upper):
            score += 0.35
        return min(1.0, score)

    def extract_exam(
        self,
        pdf_path: str | Path,
        expected_questions: int = 120,
    ) -> ExamExtractionResult:
        res = extract_cebraspe_exam(pdf_path, expected_questions=expected_questions)
        res.board = "CEBRASPE"
        res.evaluation_mode = "TRUE_FALSE"
        return res

    def extract_key(
        self,
        pdf_path: str | Path,
        expected_questions: int = 120,
        version_type: str = "FINAL",
    ) -> KeyExtractionResult:
        res = extract_cebraspe_answer_key(pdf_path, expected_questions=expected_questions)
        res.board = "CEBRASPE"
        res.evaluation_mode = "TRUE_FALSE"
        return res


REGISTERED_EXTRACTORS: list[BoardExtractor] = [
    CebraspeExtractor(),
    FGVExtractor(),
    FCCExtractor(),
    VUNESPExtractor(),
    GenericMultipleChoiceExtractor(),
]

EXTRACTORS_BY_ID: dict[str, BoardExtractor] = {e.board_id: e for e in REGISTERED_EXTRACTORS}


def read_pdf_sample_text(pdf_path: str | Path, max_pages: int = 2) -> str:
    chunks: list[str] = []
    with pdfplumber.open(Path(pdf_path)) as pdf:
        for page in pdf.pages[:max_pages]:
            chunks.append(page.extract_text() or "")
    return "\n".join(chunks)


def select_extractor_from_text(pdf_text: str, board_hint: str = "AUTO") -> BoardExtractor:
    hint = (board_hint or "AUTO").strip().upper()
    if hint != "AUTO" and hint in EXTRACTORS_BY_ID:
        return EXTRACTORS_BY_ID[hint]

    best_extractor: BoardExtractor = REGISTERED_EXTRACTORS[0]
    best_score = -1.0
    for ext in REGISTERED_EXTRACTORS:
        score = ext.detect(pdf_text)
        if score > best_score:
            best_score = score
            best_extractor = ext

    if best_score <= 0.0:
        return EXTRACTORS_BY_ID["GENERIC_MC"]
    return best_extractor


def select_extractor(pdf_path: str | Path, board_hint: str = "AUTO") -> BoardExtractor:
    hint = (board_hint or "AUTO").strip().upper()
    if hint != "AUTO" and hint in EXTRACTORS_BY_ID:
        return EXTRACTORS_BY_ID[hint]
    sample_text = read_pdf_sample_text(pdf_path)
    return select_extractor_from_text(sample_text, board_hint="AUTO")
