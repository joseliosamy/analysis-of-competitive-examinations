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


def test_metadata_extractor_cleans_trailing_caderno_de() -> None:
    cover = (
        "FUNDAÇÃO CESGRANRIO\n"
        "IBGE\n"
        "PROVA BRANCA - CADERNO DE QUESTÕES\n"
        "CARGO: RECENSEADOR\n"
        "2010\n"
    )
    meta = extract_exam_metadata(cover)
    assert meta["caderno"] == "Prova Branca"


def test_extract_omr_mc_triggers_ocr_space_fallback(monkeypatch) -> None:
    import cv2
    import numpy as np
    from fastapi.testclient import TestClient
    import app as worker_app

    called = {"ocr": False, "file_name": ""}

    def fake_ocr_image(image_bytes, file_name="sheet.jpg", mime_type="image/jpeg", **_kwargs):
        called["ocr"] = True
        called["file_name"] = file_name
        return {
            "ocr_applied": True,
            "ocr_provider": "ocr_space",
            "pages_processed": 1,
            "requests_used": 1,
            "parsed_text": "1 B\n2 D\n3 C",
            "duration_ms": 120,
        }

    # Imagem sintética válida com cabeçalho separado da grade (respeitando Decisão 27)
    img = np.full((360, 320, 3), 255, dtype=np.uint8)
    for row_idx in range(5):
        yc = 110 + row_idx * 35
        for col_idx in range(4):
            cv2.circle(img, (80 + col_idx * 50, yc), 10, (20, 20, 20), 2)
    _, buf = cv2.imencode(".png", img)

    monkeypatch.setattr(worker_app, "ocr_image_with_ocr_space", fake_ocr_image)
    client = TestClient(worker_app.app)
    resp = client.post(
        "/extract/omr?board_hint=CESGRANRIO&evaluation_mode=SINGLE_CHOICE&allow_ocr=true",
        files={"file": ("folha-identificada.png", buf.tobytes(), "image/png")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert called["ocr"] is True
    assert called["file_name"] == "grid-crop.png"
    assert body["ocr_applied"] is True
    assert body["ocr_provider"] == "ocr_space"
    assert body["ocr_requests_used"] == 1
    assert "1 B" in body["ocr_text"]


def test_metadata_extractor_detects_ibge_2010_weight_rules() -> None:
    cover = (
        "FUNDAÇÃO CESGRANRIO\n"
        "IBGE - RECENSEADOR 2010\n"
        "PROVA BRANCA\n"
        "Pontuação por faixa de questões:\n"
        "Língua Portuguesa - Questões 1 a 5 — 1,0 ponto\n"
        "Língua Portuguesa - Questões 6 a 10 — 2,0 pontos\n"
        "Língua Portuguesa - Questões 11 a 20 — 2,0 pontos\n"
        "Matemática - Questões 21 a 25 — 1,0 ponto\n"
        "Matemática - Questões 26 a 30 — 2,0 pontos\n"
        "Conhecimentos Técnicos - Questões 31 a 40 — 2,0 pontos\n"
        "Conhecimentos Técnicos - Questões 41 a 50 — 3,0 pontos\n"
    )
    meta = extract_exam_metadata(cover)
    rules = meta["weight_rules"]
    assert len(rules) == 7
    assert rules[0]["from"] == 1 and rules[0]["to"] == 5 and rules[0]["weight"] == 1.0
    assert rules[1]["from"] == 6 and rules[1]["to"] == 10 and rules[1]["weight"] == 2.0
    assert rules[2]["from"] == 11 and rules[2]["to"] == 20 and rules[2]["weight"] == 2.0
    assert rules[3]["from"] == 21 and rules[3]["to"] == 25 and rules[3]["weight"] == 1.0
    assert rules[4]["from"] == 26 and rules[4]["to"] == 30 and rules[4]["weight"] == 2.0
    assert rules[5]["from"] == 31 and rules[5]["to"] == 40 and rules[5]["weight"] == 2.0
    assert rules[6]["from"] == 41 and rules[6]["to"] == 50 and rules[6]["weight"] == 3.0


def test_metadata_extractor_detects_real_ibge_2010_horizontal_10_ranges_100pts() -> None:
    cover = (
        "IBGE - Gabarito 1 - Prova Branca\n"
        "RECENSEADOR - MAIO / 2010\n"
        "a) este caderno, com os enunciados das 50 questões objetivas, com a seguinte distribuição:\n"
        "LÍNGUA PORTUGUESA MATEMÁTICA CONHECIMENTOS GERAIS CONHECIMENTOS TÉCNICOS\n"
        "Questões Pontos Questões Pontos Questões Pontos Questões Pontos Questões Pontos\n"
        "1 a 5 1,0 11 a 15 1,5 21 a 25 1,0 31 a 35 1,0 41 a 45 3,0\n"
        "6 a 10 2,0 16 a 20 2,5 26 a 30 2,0 36 a 40 2,0 46 a 50 4,0\n"
    )
    meta = extract_exam_metadata(cover)
    rules = meta["weight_rules"]
    assert len(rules) == 10
    total_pts = sum((r["to"] - r["from"] + 1) * r["weight"] for r in rules)
    assert total_pts == 100.0
    assert rules[0] == {"from": 1, "to": 5, "weight": 1.0}
    assert rules[2] == {"from": 11, "to": 15, "weight": 1.5}
    assert rules[3] == {"from": 16, "to": 20, "weight": 2.5}
    assert rules[9] == {"from": 46, "to": 50, "weight": 4.0}


def test_metadata_extractor_detects_real_ibge_2010_vertical_ocr_10_ranges_100pts() -> None:
    cover = (
        "IBGE\nGabarito\nProva Branca\ncenso\n2010\nRECENSEADOR\n"
        "a) este caderno, com os enunciados das 50 questões objetivas, com a seguinte distribuição:\n"
        "LÍNGUA\nPORTUGUESA\nQuestões\nPontos\n1 a 5\n1,0\n6 a 10\n2,0\n"
        "MATEMÁTICA\nQuestões\nPontos\n11 a 15\n1,5\n16 a 20\n2,5\n"
        "CONHECIMENTOS GERAIS\nQuestões\nPontos\n21 a 25\n1,0\n26 a 30\n2,0\n"
        "CONHECIMENTOS TÉCNICOS\nQuestões\nPontos\n31 a 35\n1,0\n36 a 40\n2,0\n41 a 45\n3,0\n46 a 50\n4,0\n"
    )
    meta = extract_exam_metadata(cover)
    rules = meta["weight_rules"]
    assert len(rules) == 10
    total_pts = sum((r["to"] - r["from"] + 1) * r["weight"] for r in rules)
    assert total_pts == 100.0
    assert rules[0] == {"from": 1, "to": 5, "weight": 1.0}
    assert rules[9] == {"from": 46, "to": 50, "weight": 4.0}


def test_metadata_extractor_cleans_fgv_ibge_2021_header() -> None:
    cover = (
        "FUNDAÇÃO GETULIO VARGAS\n"
        "IBGE — Instituto Brasileiro de Geografia e Estatística\n"
        "RECENSEADOR (REC) TIPO BRANCA – Página 2\n"
        "Processo Seletivo Simplificado 2021\n"
    )
    meta = extract_exam_metadata(cover)
    assert meta["orgao"] == "IBGE"
    assert meta["banca_id"] == "FGV"
    assert meta["ano"] == 2021
    assert meta["cargo"] == "Recenseador"
    assert meta["caderno"] == "Tipo Branca"
    assert meta["titulo"] == "IBGE — Recenseador (2021)"

