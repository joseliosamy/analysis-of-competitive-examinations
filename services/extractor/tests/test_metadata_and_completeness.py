from __future__ import annotations

from extractors.multiple_choice import (
    CesgranrioExtractor,
    extract_mc_key_from_text,
)
from metadata_extractor import extract_exam_metadata


def test_metadata_extractor_ibge_2010_cesgranrio() -> None:
    cover = (
        "FUNDAÇÃO CESGRANRIO\n"
        "INSTITUTO BRASILEIRO DE GEOGRAFIA E ESTATÍSTICA - IBGE\n"
        "PROCESSO SELETIVO SIMPLIFICADO - EDITAL 2010\n"
        "CARGO: RECENSEADOR\n"
        "PROVA BRANCA - GABARITO 1\n"
        "Este caderno contém 50 (cinquenta) questões objetivas de múltipla escolha.\n"
        "Aplicação: 30 de maio de 2010.\n"
    )
    meta = extract_exam_metadata(cover)
    assert meta["orgao"] == "IBGE"
    assert meta["banca_id"] == "CESGRANRIO"
    assert meta["banca"] == "Fundação Cesgranrio"
    assert meta["cargo"] == "Recenseador"
    assert meta["ano"] == 2010
    assert meta["caderno"] is not None
    assert "Prova Branca" in meta["caderno"]
    assert meta["expected_questions_from_cover"] == 50
    assert meta["titulo"] == "IBGE — Recenseador (2010)"


def test_metadata_extractor_inss_2016_cebraspe() -> None:
    cover = (
        "CESPE / CEBRASPE\n"
        "INSTITUTO NACIONAL DO SEGURO SOCIAL (INSS)\n"
        "CONCURSO PÚBLICO - 2016\n"
        "CARGO 2: TÉCNICO DO SEGURO SOCIAL\n"
        "CADERNO ALGA\n"
        "Cada um dos 120 itens das provas objetivas está vinculado ao comando.\n"
        "Esta prova contém 120 itens.\n"
    )
    meta = extract_exam_metadata(cover)
    assert meta["orgao"] == "INSS"
    assert meta["banca_id"] == "CEBRASPE"
    assert meta["ano"] == 2016
    assert meta["cargo"] == "Técnico do Seguro Social"
    assert meta["caderno"] == "Caderno Alga"
    assert meta["expected_questions_from_cover"] == 120
    assert meta["titulo"] == "INSS — Técnico do Seguro Social (2016)"


def test_cesgranrio_no_dot_question_start_and_tabular_50_key() -> None:
    extractor = CesgranrioExtractor()
    text = (
        "FUNDAÇÃO CESGRANRIO\n"
        "29 Qual o percentual correto da população urbana brasileira?\n"
        "(A) 45%\n"
        "(B) 55%\n"
        "(C) 65%\n"
        "(D) 84%\n"
        "(E) 95%\n"
        "30 Com relação à expectativa de vida ao nascer no Brasil, assinale a correta.\n"
        "(A) Diminuiu na última década.\n"
        "(B) Aumentou de forma contínua.\n"
        "(C) Permanecerá nula.\n"
        "(D) É inferior a 30 anos.\n"
        "(E) Independe de saneamento.\n"
    )
    res = extractor.extract_exam_from_text(text)
    assert 29 in res.questions
    assert 30 in res.questions
    assert "expectativa de vida" in res.questions[30].statement
    assert len(res.questions[29].alternatives or []) == 5
    assert len(res.questions[30].alternatives or []) == 5

    # Gabarito tabular de 50 itens (10 blocos de 5 colunas)
    letters = ["A", "B", "C", "D", "E"]
    key_lines: list[str] = []
    for base in range(1, 51, 5):
        nums = " ".join(str(n) for n in range(base, base + 5))
        vals = " ".join("X" if n == 47 else letters[(n - 1) % 5] for n in range(base, base + 5))
        key_lines.append(nums)
        key_lines.append(vals)
    key_res = extract_mc_key_from_text("\n".join(key_lines), board_id="CESGRANRIO", expected_questions=50)
    assert len(key_res.answers) == 50
    assert key_res.answers[1] == {"status": "VALID", "value": "A"}
    assert key_res.answers[30] == {"status": "VALID", "value": "E"}
    assert key_res.answers[47] == {"status": "VOID", "value": None}
    assert key_res.void_numbers == [47]
    assert key_res.missing_numbers == []
