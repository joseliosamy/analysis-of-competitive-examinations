from __future__ import annotations

import sys
import time
from pathlib import Path
from unittest.mock import patch

import pytest
from pypdf import PdfWriter

EXTRACTOR_DIR = Path(__file__).resolve().parents[1]
if str(EXTRACTOR_DIR) not in sys.path:
    sys.path.insert(0, str(EXTRACTOR_DIR))

from app import _run_exam_extraction, _run_key_extraction  # noqa: E402
from metadata_extractor import extract_scoring_rule_from_cover  # noqa: E402
from ocr_space import build_text_fallback_pdf, inspect_pdf_text_stats  # noqa: E402

FIXTURES_DIR = Path(__file__).resolve().parents[3] / "poc" / "fixtures" / "inss-2016"
EXAM_PDF = FIXTURES_DIR / "pv_objetiva_tecn_seguro_social_cad_alga.pdf"
KEY_PDF = FIXTURES_DIR / "gab_definitivo_alga.pdf"


def test_searchable_full_ocr_supplies_gap_windows_from_processed_pages(tmp_path: Path) -> None:
    source = tmp_path / "scanned.pdf"
    writer = PdfWriter()
    for _ in range(3):
        writer.add_blank_page(width=595, height=842)
    writer.write(source)

    def question(n: int) -> str:
        return (
            f"{n:02}. Assinale a alternativa correta neste caderno de teste.\n"
            + "\n".join(f"({letter}) Alternativa de teste {letter}." for letter in "ABCDE")
        )

    pages = [question(1), "TRECHO UNICO DA PAGINA DIGITALIZADA", question(3)]

    def searchable_ocr(_source: Path, target: Path, **_kwargs: object) -> dict[str, int]:
        build_text_fallback_pdf(pages, target)
        return {"pages_processed": 3, "requests_used": 1, "chars_after_ocr": sum(map(len, pages))}

    with patch("app.ocr_pdf_with_ocr_space", side_effect=searchable_ocr):
        result = _run_exam_extraction(source.read_bytes(), expected_questions=3, board_hint="AUTO")

    assert result["ocr_fallback_used"] is None
    assert result["missing_numbers"] == [2]
    assert [q["page_number"] for q in result["questions"]] == [1, 3]
    [window] = result["gap_windows"]
    assert window["missing_numbers"] == [2]
    assert window["pages"] == [1, 2, 3]
    assert "--- PÁGINA 2 ---\nTRECHO UNICO DA PAGINA DIGITALIZADA" in window["text_window"]


def test_short_digital_key_uses_native_text_without_ocr(tmp_path: Path) -> None:
    short_key_pdf = tmp_path / "short_key.pdf"
    build_text_fallback_pdf(["1 C 2 E"], short_key_pdf)

    t0 = time.perf_counter()
    res = _run_key_extraction(
        short_key_pdf.read_bytes(),
        expected_questions=2,
        normalized_version="FINAL",
        board_hint="AUTO",
        allow_ocr=False,
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000

    assert res["ocr_applied"] is False
    assert res["ocr_requests_used"] == 0
    assert len(res["items"]) == 2
    assert res["items"][0] == {"n": 1, "status": "FINAL", "value": "TRUE"}
    assert res["items"][1] == {"n": 2, "status": "FINAL", "value": "FALSE"}
    assert elapsed_ms < 500


def test_mixed_pdf_runs_selective_ocr_only_on_scanned_pages(tmp_path: Path) -> None:
    # Cria pagina 1 digital com 2 questoes e pagina 2 em branco (simulando escaneada)
    digital_p1 = tmp_path / "p1.pdf"
    build_text_fallback_pdf(
        [
            "FGV - CONCURSO TESTE\n"
            "1. Assinale a alternativa correta sobre direito constitucional brasileiro.\n"
            "A) Primeira opcao valida.\nB) Segunda opcao valida.\nC) Terceira opcao.\nD) Quarta opcao.\n"
            "2. Assinale a alternativa incorreta sobre administracao publica.\n"
            "A) Legalidade.\nB) Impessoalidade.\nC) Moralidade.\nD) Publicidade.\n"
        ],
        digital_p1,
    )
    from pypdf import PdfReader

    writer = PdfWriter()
    writer.add_page(PdfReader(str(digital_p1)).pages[0])
    writer.add_blank_page(width=595, height=842)
    mixed_pdf = tmp_path / "mixed.pdf"
    with mixed_pdf.open("wb") as fh:
        writer.write(fh)

    stats = inspect_pdf_text_stats(mixed_pdf)
    assert stats["pages_total"] == 2
    assert stats["scanned_page_indices"] == [1]

    fake_selective = {
        "ocr_applied": True,
        "ocr_provider": "ocr_space",
        "pages_processed": 1,
        "requests_used": 1,
        "texts_by_page": {
            1: (
                "3. Questao recuperada da pagina escaneada sobre orcamento publico.\n"
                "A) PPA.\nB) LDO.\nC) LOA.\nD) LRF.\n"
            )
        },
    }

    with patch("app.ocr_selected_pages_with_ocr_space", return_value=fake_selective) as sel_mock:
        res = _run_exam_extraction(
            mixed_pdf.read_bytes(),
            expected_questions=3,
            board_hint="FGV",
            allow_ocr=True,
        )

    sel_mock.assert_called_once()
    assert res["ocr_applied"] is True
    assert res["ocr_pages_used"] == 1
    assert len(res["questions"]) >= 2


def test_extract_scoring_rule_from_cover_detects_custom_override() -> None:
    cover_no_penalty = (
        "CEBRASPE - CONCURSO ESPECIAL 2026\n"
        "Instruções: Esta prova contém 60 itens. Não haverá desconto por erro nas marcações. "
        "Questões anuladas terão pontuação atribuída a todos os candidatos."
    )
    rule1 = extract_scoring_rule_from_cover(cover_no_penalty)
    assert rule1 is not None
    assert rule1["wrong"] == 0.0
    assert rule1["allow_negative"] is False
    assert rule1["void_policy"] == "AWARD_ALL"
    assert rule1["evidence"]

    cover_custom_penalty = (
        "FGV - PROVA OBJETIVA\n"
        "Cada questão valerá 2 pontos. Penalização de -0,5 ponto por erro. "
        "Questões anuladas serão excluídas do total."
    )
    rule2 = extract_scoring_rule_from_cover(cover_custom_penalty)
    assert rule2 is not None
    assert rule2["correct"] == 2.0
    assert rule2["wrong"] == -0.5
    assert rule2["allow_negative"] is True
    assert rule2["void_policy"] == "EXCLUDE_FROM_TOTAL"


@pytest.mark.skipif(
    not (EXAM_PDF.exists() and KEY_PDF.exists()),
    reason="Fixtures reais INSS 2016 nao presentes localmente",
)
def test_inss_2016_auto_hint_fast_extraction_under_4s() -> None:
    t0 = time.perf_counter()
    ex = _run_exam_extraction(EXAM_PDF.read_bytes(), 120, "AUTO", allow_ocr=False)
    ky = _run_key_extraction(KEY_PDF.read_bytes(), 120, "FINAL", "AUTO", allow_ocr=False)
    elapsed_ms = (time.perf_counter() - t0) * 1000

    assert len(ex["questions"]) == 120
    assert len(ky["items"]) == 120
    assert ex["ocr_applied"] is False
    assert ky["ocr_applied"] is False
    assert elapsed_ms < 4500
