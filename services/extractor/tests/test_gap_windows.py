from __future__ import annotations

from app import build_gap_windows


def test_build_gap_windows_groups_contiguous_missing_between_18_and_21() -> None:
    full_text = (
        "18 Questão dezoito enunciado completo sobre administração pública.\n"
        "(A) Opção A18 (B) Opção B18 (C) Opção C18 (D) Opção D18 (E) Ultima opcao da questao 18.\n"
        "19 Questão dezenove perdida pelo parser por ruido OCR.\n"
        "(A) Resp 19A (B) Resp 19B (C) Resp 19C (D) Resp 19D (E) Resp 19E.\n"
        "20 Questão vinte tambem perdida pelo parser.\n"
        "(A) Resp 20A (B) Resp 20B (C) Resp 20C (D) Resp 20D (E) Resp 20E.\n"
        "21 Inicio da questao vinte e um ja capturada normalmente.\n"
        "(A) Opção A21 (B) Opção B21 (C) Opção C21 (D) Opção D21 (E) Opção E21.\n"
    )
    questions = [
        {
            "n": 18,
            "s": "Questão dezoito enunciado completo sobre administração pública.",
            "a": [["E", "Ultima opcao da questao 18."]],
        },
        {
            "n": 21,
            "s": "Inicio da questao vinte e um ja capturada normalmente.",
            "a": [["A", "Opção A21"]],
        },
    ]

    windows = build_gap_windows(full_text, questions, [19, 20])
    assert len(windows) == 1
    assert windows[0]["missing_numbers"] == [19, 20]
    assert "Questão dezenove" in windows[0]["text_window"]
    assert "Questão vinte" in windows[0]["text_window"]
    assert len(windows[0]["text_window"]) <= 3500


def test_build_gap_windows_empty_when_no_missing_questions() -> None:
    assert build_gap_windows("Qualquer texto", [{"n": 1, "s": "Q1", "a": []}], []) == []


def test_build_gap_windows_separates_non_contiguous_gaps() -> None:
    full_text = (
        "1 Questao um texto base.\n"
        "2 Questao dois perdida.\n"
        "3 Questao tres capturada com sucesso.\n"
        "4 Questao quatro capturada.\n"
        "5 Questao cinco perdida.\n"
        "6 Questao seis capturada com sucesso.\n"
    )
    questions = [
        {"n": 1, "s": "Questao um texto base.", "a": []},
        {"n": 3, "s": "Questao tres capturada com sucesso.", "a": []},
        {"n": 4, "s": "Questao quatro capturada.", "a": []},
        {"n": 6, "s": "Questao seis capturada com sucesso.", "a": []},
    ]
    windows = build_gap_windows(full_text, questions, [2, 5])
    assert len(windows) == 2
    assert windows[0]["missing_numbers"] == [2]
    assert windows[1]["missing_numbers"] == [5]
