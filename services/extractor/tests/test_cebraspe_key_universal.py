from __future__ import annotations

from unittest.mock import MagicMock, patch

from extractors.cebraspe_key import (
    extract_cebraspe_answer_key,
    extract_cebraspe_key_from_text,
)


def test_cebraspe_key_from_text_matrix_and_pairs() -> None:
    text = (
        "Item 1 2 3 4 5\n"
        "Gabarito C E X C E\n"
        "6 - C\n"
        "07: E\n"
        "8 - ANULADA\n"
        "9*\n"
        "10 C\n"
    )
    res = extract_cebraspe_key_from_text(text, expected_questions=10)
    assert res.answers[1] == {"status": "FINAL", "value": "TRUE"}
    assert res.answers[2] == {"status": "FINAL", "value": "FALSE"}
    assert res.answers[3] == {"status": "VOID", "value": None}
    assert res.answers[6] == {"status": "FINAL", "value": "TRUE"}
    assert res.answers[7] == {"status": "FINAL", "value": "FALSE"}
    assert res.answers[8] == {"status": "VOID", "value": None}
    assert res.answers[9] == {"status": "VOID", "value": None}
    assert res.answers[10] == {"status": "FINAL", "value": "TRUE"}
    assert res.void_numbers == [3, 8, 9]
    assert res.missing_numbers == []


def test_cebraspe_key_multipage_and_wide_gap_adaptive_tolerance(tmp_path) -> None:
    dummy = tmp_path / "dummy.pdf"
    dummy.write_bytes(b"%PDF-1.4")

    # Pagina 1: itens 1..5 com deslocamento horizontal de 20pt (> 14pt antigo!)
    # mas espacamento entre colunas = 60pt -> tolerancia adaptativa = 27pt
    def _word(txt: str, x0: float, top: float) -> dict:
        return {"text": txt, "x0": x0, "x1": x0 + 10.0, "top": top, "bottom": top + 8.0}

    p1_words = [
        _word("Questão", 10, 50),
        _word("1", 70, 50),
        _word("2", 130, 50),
        _word("3", 190, 50),
        _word("4", 250, 50),
        _word("5", 310, 50),
        _word("Gab.", 10, 70),
        _word("C", 90, 70),   # +20pt de deslocamento
        _word("E", 150, 70),
        _word("X", 210, 70),
        _word("C", 270, 70),
        _word("E", 330, 70),
    ]
    p2_words = [
        _word("Item", 10, 50),
        _word("6", 70, 50),
        _word("7", 130, 50),
        _word("8", 190, 50),
        _word("Gabarito", 10, 70),
        _word("E", 70, 70),
        _word("C", 130, 70),
        _word("ANUL", 190, 70),
    ]

    page1 = MagicMock(chars=[{"text": "a"}])
    page1.extract_words.return_value = p1_words
    page1.extract_tables.return_value = []
    page1.extract_text.return_value = ""

    page2 = MagicMock(chars=[{"text": "a"}])
    page2.extract_words.return_value = p2_words
    page2.extract_tables.return_value = []
    page2.extract_text.return_value = ""

    fake_pdf = MagicMock()
    fake_pdf.pages = [page1, page2]
    fake_pdf.__enter__.return_value = fake_pdf

    with patch("extractors.cebraspe_key.pdfplumber.open", return_value=fake_pdf):
        res = extract_cebraspe_answer_key(dummy, expected_questions=8)

    assert len(res.answers) == 8
    assert res.answers[1] == {"status": "FINAL", "value": "TRUE"}
    assert res.answers[2] == {"status": "FINAL", "value": "FALSE"}
    assert res.answers[3] == {"status": "VOID", "value": None}
    assert res.answers[6] == {"status": "FINAL", "value": "FALSE"}
    assert res.answers[8] == {"status": "VOID", "value": None}
    assert res.missing_numbers == []


def test_cebraspe_key_tables_fallback(tmp_path) -> None:
    dummy = tmp_path / "dummy-table.pdf"
    dummy.write_bytes(b"%PDF-1.4")

    page = MagicMock(chars=[{"text": "a"}])
    page.extract_words.return_value = []
    page.extract_tables.return_value = [
        [
            ["Item", "1", "2", "3", "4"],
            ["Gab", "C", "E", "X", "C"],
            ["5", "E", "6", "C", ""],
        ]
    ]
    page.extract_text.return_value = ""

    fake_pdf = MagicMock()
    fake_pdf.pages = [page]
    fake_pdf.__enter__.return_value = fake_pdf

    with patch("extractors.cebraspe_key.pdfplumber.open", return_value=fake_pdf):
        res = extract_cebraspe_answer_key(dummy, expected_questions=6)

    assert len(res.answers) == 6
    assert res.diagnostics["tables_used"] == 1
    assert res.answers[3] == {"status": "VOID", "value": None}
    assert res.answers[5] == {"status": "FINAL", "value": "FALSE"}
    assert res.answers[6] == {"status": "FINAL", "value": "TRUE"}
    assert res.missing_numbers == []
