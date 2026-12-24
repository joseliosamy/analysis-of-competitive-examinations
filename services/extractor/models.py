from __future__ import annotations

from typing import Any, Literal, Union
from pydantic import BaseModel, ConfigDict, Field


class CanonicalScoring(BaseModel):
    correct: float = Field(default=1, ge=0)
    wrong: float = 0
    blank: float = 0
    void_policy: str = "EXCLUDE_FROM_TOTAL"
    allow_negative: bool = True


class CanonicalExam(BaseModel):
    title: str | None = None
    institution: str | None = None
    contest: str | None = None
    board: str | None = None
    year: int | None = Field(default=None, ge=1980, le=2100)
    exam_date: str | None = None
    positions: list[str] | None = None
    evaluation_mode: str | None = "TRUE_FALSE"
    scoring: CanonicalScoring | None = None


class CanonicalBooklet(BaseModel):
    id: str = Field(min_length=1)
    code: str | None = None
    version: Union[str, int, None] = None
    expected_questions: int | None = Field(default=None, gt=0)


class CanonicalDocument(BaseModel):
    id: str = Field(min_length=1)
    kind: str = "OTHER"
    file_name: str | None = None


class CanonicalMaterial(BaseModel):
    id: str = Field(min_length=1)
    type: str = "TEXT"
    content: str = Field(min_length=1)
    document_ref: str | None = None
    pages: Union[str, int, list[Union[str, int]], None] = None
    title: str | None = None


class CanonicalTaxonomy(BaseModel):
    id: str = Field(min_length=1)
    subject: str = Field(min_length=1)
    path: list[str] = Field(default_factory=list)
    confidence: Literal["HIGH", "MEDIUM", "LOW"] | None = None


class CanonicalAnswer(BaseModel):
    status: str = Field(min_length=1)
    value: Any = None
    notes: str | None = None


class CanonicalQuestion(BaseModel):
    n: int = Field(gt=0)
    booklet: str | None = None
    t: str = Field(min_length=1)
    s: str = Field(min_length=1)
    a: list[tuple[str, str | None]] | None = None
    m: list[str] = Field(default_factory=list)
    p: Union[str, int, list[Union[str, int]], None] = None
    c: list[str] = Field(default_factory=list)
    g: CanonicalAnswer = Field(default_factory=lambda: CanonicalAnswer(status="UNKNOWN", value=None))
    g_history: list[dict[str, Any]] | None = None
    u: CanonicalAnswer = Field(
        default_factory=lambda: CanonicalAnswer(status="NOT_PROVIDED", value=None)
    )
    w: float | None = Field(default=None, gt=0)
    r: Union[str, bool, None] = None


class CanonicalValidation(BaseModel):
    """Espelho exato do contrato canonico v2.0: todos os campos de lista sao estritamente arrays."""

    model_config = ConfigDict(extra="forbid")

    expected_questions: int | None = Field(default=None, ge=0)
    extracted_questions: int | None = Field(default=None, ge=0)
    missing_numbers: list[int] = Field(default_factory=list)
    duplicated_numbers: list[int] = Field(default_factory=list)
    unresolved_answers: list[Union[int, str]] = Field(default_factory=list)
    unresolved_classifications: list[Union[int, str]] = Field(default_factory=list)
    review_required: list[Union[int, str, dict[str, Any]]] = Field(default_factory=list)


class CanonicalExamImportV2(BaseModel):
    schema_version: Literal["2.0"] = "2.0"
    prompt_version: str | None = "2.0.1"
    exam: CanonicalExam
    booklets: list[CanonicalBooklet] = Field(default_factory=list)
    documents: list[CanonicalDocument] = Field(default_factory=list)
    materials: list[CanonicalMaterial] = Field(default_factory=list)
    taxonomies: list[CanonicalTaxonomy] = Field(default_factory=list)
    questions: list[CanonicalQuestion] = Field(min_length=1, max_length=300)
    validation: CanonicalValidation = Field(default_factory=CanonicalValidation)


class OmrItemOutput(BaseModel):
    n: int = Field(gt=0)
    status: Literal["ANSWERED", "BLANK", "UNREADABLE"]
    value: Literal["TRUE", "FALSE"] | None = None
    confidence: float = Field(ge=0.0, le=1.0)
    highlight_check: str | None = None
