"""Interface base para plugins extratores por banca (Strategy pattern)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path

from extractors.cebraspe_exam import ExamExtractionResult
from extractors.cebraspe_key import KeyExtractionResult


class BoardExtractor(ABC):
    board_id: str
    evaluation_mode: str  # "TRUE_FALSE" | "SINGLE_CHOICE"

    @abstractmethod
    def detect(self, pdf_text: str) -> float:
        """Retorna score de confianca entre 0.0 e 1.0 indicando se o PDF pertence a banca."""

    @abstractmethod
    def extract_exam(
        self,
        pdf_path: str | Path,
        expected_questions: int = 120,
    ) -> ExamExtractionResult:
        """Extrai questoes, alternativas (quando aplicavel) e materiais compartilhados."""

    @abstractmethod
    def extract_key(
        self,
        pdf_path: str | Path,
        expected_questions: int = 120,
        version_type: str = "FINAL",
    ) -> KeyExtractionResult:
        """Extrai o gabarito oficial."""
