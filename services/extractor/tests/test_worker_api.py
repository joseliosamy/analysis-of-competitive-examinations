from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi import HTTPException

EXTRACTOR_DIR = Path(__file__).resolve().parents[1]
if str(EXTRACTOR_DIR) not in sys.path:
    sys.path.insert(0, str(EXTRACTOR_DIR))

from app import health, validate_v2, verify_worker_secret  # noqa: E402
from extractors.cebraspe_exam import extract_cebraspe_exam  # noqa: E402
from extractors.cebraspe_key import extract_cebraspe_answer_key  # noqa: E402
from extractors.omr_cebraspe import extract_cebraspe_omr  # noqa: E402
from models import CanonicalExamImportV2  # noqa: E402

FIXTURES_DIR = Path(__file__).resolve().parents[3] / "poc" / "fixtures" / "inss-2016"
EXAM_PDF = FIXTURES_DIR / "pv_objetiva_tecn_seguro_social_cad_alga.pdf"
KEY_PDF = FIXTURES_DIR / "gab_definitivo_alga.pdf"
SHEET_JPG = FIXTURES_DIR / "folha_respostas.jpg"


def test_health_endpoint() -> None:
    res = health()
    assert res["ok"] is True


def test_worker_secret_protection(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EXTRACTOR_WORKER_SECRET", "super-secret-worker-token-123456")
    with pytest.raises(HTTPException) as exc1:
        verify_worker_secret(None)
    assert exc1.value.status_code == 401

    with pytest.raises(HTTPException) as exc2:
        verify_worker_secret("wrong")
    assert exc2.value.status_code == 401

    verify_worker_secret("super-secret-worker-token-123456")


def test_canonical_pydantic_rejects_boolean_review_required() -> None:
    invalid = {
        "schema_version": "2.0",
        "exam": {"title": "Teste"},
        "questions": [
            {
                "n": 1,
                "t": "TRUE_FALSE",
                "s": "Enunciado valido",
                "g": {"status": "FINAL", "value": "TRUE"},
                "u": {"status": "ANSWERED", "value": "TRUE"},
            }
        ],
        "validation": {
            "expected_questions": 1,
            "extracted_questions": 1,
            "missing_numbers": [],
            "duplicated_numbers": [],
            "unresolved_answers": [],
            "unresolved_classifications": [],
            "review_required": False,  # INVALIDO: deve ser array
        },
    }
    with pytest.raises(Exception):
        CanonicalExamImportV2.model_validate(invalid)


def test_omr_raises_cleanly_on_invalid_image(tmp_path: Path) -> None:
    bad_file = tmp_path / "corrupted.jpg"
    bad_file.write_bytes(b"not-an-image")
    with pytest.raises(Exception):
        extract_cebraspe_omr(bad_file)


@pytest.mark.skipif(
    not (EXAM_PDF.exists() and KEY_PDF.exists() and SHEET_JPG.exists()),
    reason="Fixtures reais INSS 2016 nao presentes localmente",
)
def test_inss_2016_full_worker_pipeline() -> None:
    exam_res = extract_cebraspe_exam(EXAM_PDF, expected_questions=120)
    assert len(exam_res.questions) == 120
    assert exam_res.missing_numbers == []

    key_res = extract_cebraspe_answer_key(KEY_PDF, expected_questions=120)
    assert len(key_res.answers) == 120
    assert key_res.void_numbers == [28, 32, 39, 53, 79]

    omr_res = extract_cebraspe_omr(SHEET_JPG)
    assert len(omr_res.items) == 120

    correct = 0
    void_awarded = 0
    errors = 0
    blanks = 0
    questions_payload = []

    for n in range(1, 121):
        q = exam_res.questions[n]
        g = key_res.answers[n]
        u = omr_res.items[n]
        if u.status == "BLANK":
            blanks += 1
        elif g["status"] == "VOID":
            void_awarded += 1
        elif u.value == g["value"]:
            correct += 1
        else:
            errors += 1

        questions_payload.append(
            {
                "n": q.number,
                "t": "TRUE_FALSE",
                "s": q.statement,
                "m": q.material_refs,
                "p": q.pages,
                "c": [],
                "g": {
                    "status": "VOID" if g["status"] == "VOID" else "FINAL",
                    "value": None if g["status"] == "VOID" else g["value"],
                },
                "u": {"status": u.status, "value": u.value},
            }
        )

    assert correct == 71
    assert void_awarded == 5
    assert errors == 14
    assert blanks == 30
    assert (correct + void_awarded - errors) == 62

    payload = {
        "schema_version": "2.0",
        "prompt_version": "2.0.1",
        "exam": {
            "title": "INSS 2016",
            "board": "CESPE / CEBRASPE",
            "year": 2016,
            "evaluation_mode": "TRUE_FALSE",
            "scoring": {
                "correct": 1,
                "wrong": -1,
                "blank": 0,
                "void_policy": "AWARD_TO_ALL",
                "allow_negative": True,
            },
        },
        "materials": [
            {
                "id": m.id,
                "type": m.type,
                "content": m.content,
                "document_ref": m.document_ref,
                "pages": m.pages,
            }
            for m in exam_res.materials
        ],
        "questions": questions_payload,
        "validation": {
            "expected_questions": 120,
            "extracted_questions": 120,
            "missing_numbers": [],
            "duplicated_numbers": [],
            "unresolved_answers": [],
            "unresolved_classifications": list(range(1, 121)),
            "review_required": [],
        },
    }
    val_res = validate_v2(payload)
    assert val_res["extracted_questions"] == 120
