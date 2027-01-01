from __future__ import annotations

from app import build_gap_windows


def test_build_gap_windows_full_page_groups_same_page_even_when_swallowed() -> None:
    pages_clean = [
        "CAPA DO CADERNO IBGE 2010",
        (
            "1 Questão um.\n"
            "2 Questão dois engoliu a três 3 Qual a densidade demográfica do Brasil? (A) 10 (B) 22\n"
            "4 Questão quatro.\n"
            "7 Questão sete.\n"
            "8 Questão oito embaralhada em duas colunas.\n"
            "9 Questão nove."
        ),
        "10 Questão dez na página três.\n11 Questão onze na página três.",
    ]
    questions = [
        {"n": 1, "s": "Questão um.", "page_number": 2, "p": [2], "a": []},
        {
            "n": 2,
            "s": "Questão dois engoliu a três 3 Qual a densidade demográfica do Brasil?",
            "page_number": 2,
            "p": [2],
            "a": [],
        },
        {"n": 4, "s": "Questão quatro.", "page_number": 2, "p": [2], "a": []},
        {"n": 7, "s": "Questão sete.", "page_number": 2, "p": [2], "a": []},
        {"n": 9, "s": "Questão nove.", "page_number": 2, "p": [2], "a": []},
        {"n": 11, "s": "Questão onze na página três.", "page_number": 3, "p": [3], "a": []},
    ]

    windows = build_gap_windows(
        "\n\n".join(pages_clean),
        questions,
        [3, 8, 10],
        pages_clean_text=pages_clean,
    )
    # Q3 e Q8 caem na p.2; Q10 está entre p.2 e p.3 → tudo sobreposto na p.2..p.3 vira 1 janela sem duplicar tokens
    assert len(windows) == 1
    assert windows[0]["missing_numbers"] == [3, 8, 10]
    assert windows[0]["pages"] == [2, 3]
    assert "3 Qual a densidade demográfica" in windows[0]["text_window"]
    assert "8 Questão oito embaralhada" in windows[0]["text_window"]
    assert "10 Questão dez na página três" in windows[0]["text_window"]
    assert windows[0]["text_window"].strip() != ""


def test_build_gap_windows_empty_when_no_missing_questions() -> None:
    assert build_gap_windows("Qualquer texto", [{"n": 1, "s": "Q1", "a": []}], []) == []


def test_ocr_gap_without_text_does_not_send_unrelated_pages() -> None:
    questions = [
        {"n": 13, "s": "Questão anterior", "p": [4]},
        {"n": 15, "s": "Questão posterior", "p": [4]},
    ]
    pages = ["Texto de outra página", "", "", ""]
    assert build_gap_windows(pages[0], questions, [14], pages_clean_text=pages) == []


def test_build_gap_windows_separates_distant_pages() -> None:
    pages_clean = [
        "1 Q1\n2 Q2 perdida\n3 Q3",
        "4 Q4 inteira\n5 Q5 inteira",
        "6 Q6\n7 Q7 perdida\n8 Q8",
    ]
    questions = [
        {"n": 1, "s": "Q1", "page_number": 1, "p": [1], "a": []},
        {"n": 3, "s": "Q3", "page_number": 1, "p": [1], "a": []},
        {"n": 4, "s": "Q4 inteira", "page_number": 2, "p": [2], "a": []},
        {"n": 5, "s": "Q5 inteira", "page_number": 2, "p": [2], "a": []},
        {"n": 6, "s": "Q6", "page_number": 3, "p": [3], "a": []},
        {"n": 8, "s": "Q8", "page_number": 3, "p": [3], "a": []},
    ]
    windows = build_gap_windows(
        "\n\n".join(pages_clean),
        questions,
        [2, 7],
        pages_clean_text=pages_clean,
    )
    assert len(windows) == 2
    assert windows[0]["missing_numbers"] == [2]
    assert windows[0]["pages"] == [1]
    assert windows[1]["missing_numbers"] == [7]
    assert windows[1]["pages"] == [3]


def test_build_gap_windows_fallback_without_page_number_never_empty() -> None:
    full_text = (
        "1 Questao um texto base.\n"
        "2 Questao dois engolida junto.\n"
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
    assert "Questao um texto base" in windows[0]["text_window"]
    assert "Questao dois engolida" in windows[0]["text_window"]
    assert windows[1]["missing_numbers"] == [5]
    assert "Questao cinco perdida" in windows[1]["text_window"]
