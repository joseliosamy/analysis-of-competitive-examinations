"""Registry central de extratores por banca."""

from __future__ import annotations

from pathlib import Path
import re

import pdfplumber

from extractors.base import BoardExtractor
from extractors.cebraspe_exam import ExamExtractionResult, extract_cebraspe_exam
from extractors.cebraspe_key import KeyExtractionResult, extract_cebraspe_answer_key
from extractors.multiple_choice import (
    CesgranrioExtractor,
    FCCExtractor,
    FGVExtractor,
    GenericMultipleChoiceExtractor,
    VUNESPExtractor,
)
from ocr_space import sanitize_exam_text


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
        if re.search(r"GABARITO(?:S)?(?:\s+OFICIA(?:L|IS))?\s+(?:DEFINITIVO|PRELIMINAR)", upper) and re.search(r"\bITEM\b", upper):
            score += 0.45
        # Gabaritos curtos/tabulares exclusivamente C/E/X sem alternativas A/B/D
        ce_pairs = re.findall(r"\b\d{1,3}\s*[:\-–.)]?\s*([CEX])\b", upper)
        abd_pairs = re.findall(r"\b\d{1,3}\s*[:\-–.)]?\s*([ABD])\b", upper)
        if len(ce_pairs) >= 2 and len(abd_pairs) == 0:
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
    CesgranrioExtractor(),
    GenericMultipleChoiceExtractor(),
]

EXTRACTORS_BY_ID: dict[str, BoardExtractor] = {e.board_id: e for e in REGISTERED_EXTRACTORS}


def read_pdf_sample_text(pdf_path: str | Path, max_pages: int = 2) -> str:
    chunks: list[str] = []
    with pdfplumber.open(Path(pdf_path)) as pdf:
        for page in pdf.pages[:max_pages]:
            chunks.append(sanitize_exam_text(page.extract_text() or ""))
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


def select_extractor(
    pdf_path: str | Path,
    board_hint: str = "AUTO",
    sample_text: str | None = None,
) -> BoardExtractor:
    hint = (board_hint or "AUTO").strip().upper()
    if hint != "AUTO" and hint in EXTRACTORS_BY_ID:
        return EXTRACTORS_BY_ID[hint]
    resolved_sample = sample_text if sample_text is not None else read_pdf_sample_text(pdf_path)
    return select_extractor_from_text(resolved_sample, board_hint="AUTO")


def extract_exam_with_fallback(
    pdf_path: str | Path,
    *,
    board_hint: str = "AUTO",
    expected_questions: int = 120,
    clean_text: str | None = None,
) -> tuple[BoardExtractor, ExamExtractionResult]:
    """Seleciona extrator da banca e faz fallback automático para GENERIC_MC se retornar 0 questões."""
    extractor = (
        select_extractor_from_text(clean_text, board_hint=board_hint)
        if clean_text
        else select_extractor(pdf_path, board_hint=board_hint)
    )
    effective_expected = (
        expected_questions
        if extractor.board_id == "CEBRASPE" or expected_questions != 120
        else 0
    )

    if clean_text and hasattr(extractor, "extract_exam_from_text"):
        result = extractor.extract_exam_from_text(clean_text, expected_questions=effective_expected)  # type: ignore[attr-defined]
    else:
        result = extractor.extract_exam(pdf_path, expected_questions=effective_expected)

    if not result.questions and extractor.board_id != "GENERIC_MC":
        generic = EXTRACTORS_BY_ID["GENERIC_MC"]
        if clean_text and hasattr(generic, "extract_exam_from_text"):
            generic_res = generic.extract_exam_from_text(clean_text, expected_questions=0)  # type: ignore[attr-defined]
        else:
            generic_res = generic.extract_exam(pdf_path, expected_questions=0)
        if generic_res.questions:
            return generic, generic_res

    return extractor, result
