"""Testes pytest da PoC deterministica INSS 2016 (caderno + gabarito + OMR)."""

from __future__ import annotations

from pathlib import Path
import sys

import pytest

_POC_DIR = Path(__file__).resolve().parent.parent
if str(_POC_DIR) not in sys.path:
    sys.path.insert(0, str(_POC_DIR))

from pipeline import run_inss_2016_pipeline

EXPECTED_VOID = [28, 32, 39, 53, 79]
EXPECTED_ERRORS = [7, 10, 29, 52, 57, 68, 74, 75, 76, 85, 87, 91, 92, 99]
EXPECTED_BLANK = [
    16, 20, 23, 24, 25, 26, 27,
    35, 36, 37, 38, 47, 50, 56, 58,
    77, 82, 84, 88, 89,
    94, 95, 102, 103, 105, 106, 107, 108, 109, 110,
]


@pytest.fixture(scope="module")
def poc_result():
    fixtures_dir = _POC_DIR / "fixtures" / "inss-2016"
    if not fixtures_dir.exists():
        pytest.skip("Fixtures locais INSS 2016 nao presentes.")
    return run_inss_2016_pipeline(fixtures_dir=fixtures_dir, output_dir=_POC_DIR / "output")


def test_exam_extraction_120_items(poc_result):
    diag = poc_result["diagnostics"]["exam"]
    assert diag["extracted_count"] == 120
    assert diag["missing_numbers"] == []
    assert diag["duplicated_numbers"] == []
    assert diag["items_with_artifacts"] == 0

    questions = {q["n"]: q for q in poc_result["payload"]["questions"]}
    # Simbolos logicos e referencia de linha corrigidos
    assert "ℓ.27" in questions[1]["s"]
    assert "∧" in questions[46]["s"]
    assert "→" in questions[47]["s"]
    assert "¬" in questions[49]["s"]
    assert "⊂" in questions[50]["s"]
    assert "∩" in questions[50]["s"]
    assert "∪" in questions[50]["s"]


def test_answer_key_extraction_120_items(poc_result):
    diag = poc_result["diagnostics"]["key"]
    assert diag["has_vector_text"] is True
    assert diag["extracted_count"] == 120
    assert diag["cells_without_text"] == 0
    assert diag["missing_numbers"] == []
    assert diag["duplicated_numbers"] == []
    assert diag["void_numbers"] == EXPECTED_VOID


def test_omr_and_official_score_inss_2016(poc_result):
    score = poc_result["score"]
    assert score["void_numbers"] == EXPECTED_VOID
    assert score["error_numbers"] == EXPECTED_ERRORS
    assert score["blank_numbers"] == EXPECTED_BLANK
    assert score["correct_valid"] == 71
    assert score["void_awarded"] == 5
    assert score["errors"] == 14
    assert score["blank"] == 30
    assert score["unreadable"] == 0
    assert score["net_score"] == 62


def test_compact_v2_validation_arrays_present(poc_result):
    val = poc_result["payload"]["validation"]
    assert isinstance(val["expected_questions"], int)
    assert isinstance(val["extracted_questions"], int)
    for field_name in [
        "missing_numbers",
        "duplicated_numbers",
        "unresolved_answers",
        "unresolved_classifications",
        "review_required",
    ]:
        assert isinstance(val[field_name], list), f"{field_name} deve ser list"
