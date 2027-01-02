from pathlib import Path
import sys
import time

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from parallel_background import extract_objective_questions_background
from parallel_key import AmbiguousVersionError
from parallel_reader import LocalReader


def test_complete_ruled_question_headings_keep_native_order(monkeypatch):
    import parallel_background as pb

    def question(n):
        options = "\n".join(f"({key}) Alternativa {key} da questão {n}" for key in "ABCDE")
        return f"QUESTÃO {n} __________\nEnunciado completo da questão {n}.\n{options}"

    pages = [
        "CONCURSO PUBLICO\nINSTRUCOES\nESCREVA SEU NOME E NUMERO DE INSCRICAO",
        "1\n4\n7\nTexto de apoio.\n" + question(1) + "\n" + question(2),
        question(3),
    ]
    monkeypatch.setattr(pb, "_extract_pages_fast", lambda _: pages)

    def reject_geometry(*_):
        pytest.fail("Os cabeçalhos completos já estabelecem a ordem.")

    monkeypatch.setattr(pb, "_extract_two_column_page_text", reject_geometry)
    result = extract_objective_questions_background(
        b"fixture", expected_total=3, allow_external_ocr=False,
    )
    assert result["foundAnchorsCount"] == result["extractedCount"] == 3
    assert result["missingNumbers"] == []
    assert result["usedExternalOcr"] is False
    for n, extracted in enumerate(result["questions"], 1):
        assert extracted["statement"] == f"Enunciado completo da questão {n}."
        assert len(extracted["options"]) == 5
        assert extracted["cropValid"]


def test_bb_2023_mixed_booklet_excludes_cover_and_essay_and_extracts_all_70_objective_items():
    root = Path(__file__).resolve().parents[3]
    bb = root / "provas" / "05-cesgranrio" / "2023-banco-do-brasil-agente-comercial-prova-a-gab1-prova.pdf"
    if not bb.exists():
        pytest.skip("Caderno BB 2023 ausente.")

    res = extract_objective_questions_background(
        bb.read_bytes(),
        expected_total=70,
        choices="ABCDE",
        mode="MULTIPLE_CHOICE",
        booklet_id="2023-banco-do-brasil-agente-comercial-prova-a-gab1",
    )
    assert res["expectedTotal"] == 70
    assert res["foundAnchorsCount"] == 70
    assert res["extractedCount"] == 70
    assert res["missingNumbers"] == []
    # Decision 20: cover instructions (p.1) and Redação/Rascunho (p.2, p.3) excluded
    assert 1 in res["skippedCoverPages"]
    assert 2 in res["skippedDiscursivePages"]

    by_num = {q["questionNumber"]: q for q in res["questions"]}
    # Q1 must NOT be cover instructions; Q2 must NOT be the essay; Q2..Q6 must all have 5 options
    assert "Braille" in (by_num[1]["statement"] or "")
    assert "REDACAO" not in (by_num[2]["statement"] or "").upper()
    for n in range(1, 7):
        assert len(by_num[n]["options"]) == 5


def test_indistinguishable_versions_raise_ambiguous_version_error_and_resolve_with_choice():
    root = Path(__file__).resolve().parents[3]
    exam = root / "provas" / "04-vunesp" / "2013-tj-sp-escrevente-tecnico-judiciario-prova.pdf"
    key = root / "provas" / "04-vunesp" / "2013-tj-sp-escrevente-tecnico-judiciario-gabarito.pdf"
    if not exam.exists() or not key.exists():
        pytest.skip("Caderno TJSP 2013 ausente.")

    resaved_exam = exam.read_bytes() + b"\n%resaved-version-test\n"
    resaved_key = key.read_bytes() + b"\n%resaved-version-test\n"
    reader = LocalReader()

    with pytest.raises(AmbiguousVersionError) as exc:
        reader.parse(resaved_exam, resaved_key, time.perf_counter())
    assert exc.value.versions == ["1", "2", "3", "4"]

    # Supplying the explicit version resolves cleanly (Decision 23)
    resolved = reader.parse(resaved_exam, resaved_key, time.perf_counter(), version_override="1")
    assert resolved["version"] == "1"
    assert len(resolved["answers"]) == 80
    assert resolved["catalogVerified"] is False


def test_scanned_pdf_triggers_ocr_and_targeted_vision_gap_rescue(monkeypatch):
    import parallel_background as pb

    monkeypatch.setenv("OCR_SPACE_API_KEY", "test-ocr-key")
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")

    # Simulate a 3-page scanned PDF with zero native text
    monkeypatch.setattr(pb, "_extract_pages_fast", lambda raw, max_pages=120: ["", "", ""])
    monkeypatch.setattr(
        pb,
        "_ocr_scanned_exam_pages",
        lambda raw, page_count: [
            "CONCURSO PUBLICO\nINSTRUCOES\nESCREVA SEU NOME E NUMERO DE INSCRICAO",
            (
                "1. Enunciado da questao um completo e legivel.\n"
                "(A) Opcao A1\n(B) Opcao B1\n(C) Opcao C1\n(D) Opcao D1\n(E) Opcao E1\n"
                "3. Enunciado da questao tres completo e legivel.\n"
                "(A) Opcao A3\n(B) Opcao B3\n(C) Opcao C3\n(D) Opcao D3\n(E) Opcao E3\n"
            ),
            (
                "4. Enunciado da questao quatro completo e legivel.\n"
                "(A) Opcao A4\n(B) Opcao B4\n(C) Opcao C4\n(D) Opcao D4\n(E) Opcao E4\n"
            ),
        ],
    )

    rescued_calls: list[tuple[int, list[int]]] = []

    monkeypatch.setattr(pb, "_render_pdf_page_jpeg", lambda raw, page_index, scale=1.75: b"\xff\xd8\xff")

    def fake_rescue(exam_bytes, page_num, target_numbers, choices, mode, page_jpeg=None):
        rescued_calls.append((page_num, list(target_numbers)))
        if page_num == 2 and 2 in target_numbers:
            return [
                {
                    "questionNumber": 2,
                    "pageNumber": 2,
                    "statement": "Enunciado da questao dois recuperado via visao computacional.",
                    "options": [
                        {"key": "A", "text": "Opcao A2"},
                        {"key": "B", "text": "Opcao B2"},
                        {"key": "C", "text": "Opcao C2"},
                        {"key": "D", "text": "Opcao D2"},
                        {"key": "E", "text": "Opcao E2"},
                    ],
                }
            ]
        return []

    monkeypatch.setattr(pb, "_rescue_missing_page_with_gemini", fake_rescue)

    res = extract_objective_questions_background(
        b"%PDF-1.4 fake-scanned",
        expected_total=4,
        choices="ABCDE",
        mode="MULTIPLE_CHOICE",
        booklet_id="scanned-test",
    )
    assert res["usedExternalOcr"] is True
    assert res["skippedCoverPages"] == [1]
    assert res["foundAnchorsCount"] == 4
    assert res["extractedCount"] == 4
    assert res["missingNumbers"] == []
    assert res["visionRescuedNumbers"] == [2]
    assert any(page == 2 and 2 in nums for page, nums in rescued_calls)
