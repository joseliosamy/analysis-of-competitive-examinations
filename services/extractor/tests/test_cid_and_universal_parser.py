from __future__ import annotations

import io
from pathlib import Path
from unittest.mock import MagicMock, patch

from pypdf import PdfWriter

from extractors.multiple_choice import (
    CesgranrioExtractor,
    GenericMultipleChoiceExtractor,
)
from extractors.registry import (
    extract_exam_with_fallback,
    select_extractor_from_text,
)
from ocr_space import (
    inspect_pdf_text_stats,
    needs_ocr,
    ocr_pdf_with_ocr_space,
    sanitize_exam_text,
)


def _make_blank_pdf(dest: Path, pages: int = 1) -> Path:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=595, height=842)
    with dest.open("wb") as fh:
        writer.write(fh)
    return dest


def test_sanitize_exam_text_strips_cid_and_pci_watermarks() -> None:
    raw = (
        "pcimarkpci MjAxMC0wNS0zMA==\n"
        "www.pciconcursos.com.br\n"
        "https://www.pciconcursos.com.br/provas/ibge\n"
        "(cid:0)(cid:1)(cid:12)  FUNDAÇÃO   CESGRANRIO  (cid:99)\n"
        "consti-\ntucional\n"
    )
    cleaned = sanitize_exam_text(raw)
    assert "(cid:" not in cleaned
    assert "pcimarkpci" not in cleaned
    assert "pciconcursos" not in cleaned
    assert "FUNDAÇÃO CESGRANRIO" in cleaned
    assert "constitucional" in cleaned


def test_ibge_2010_cid_corrupted_pdf_triggers_clean_parsed_text_and_cesgranrio(
    tmp_path: Path,
) -> None:
    sample_pdf = _make_blank_pdf(tmp_path / "ibge_2010_cid.pdf", pages=2)
    out_pdf = tmp_path / "ibge_2010_out.pdf"

    # Simula > 90.000 caracteres de lixo (cid:X) + marca d'agua pcimarkpci
    cid_garbage_page = (
        "pcimarkpci MjAxMC0wNS0zMA==\n"
        "www.pciconcursos.com.br\n"
        + "(cid:0)(cid:1)(cid:2)(cid:3)(cid:4)" * 1600
    )
    assert len(cid_garbage_page) * 2 > 90_000

    fake_page = MagicMock()
    fake_page.extract_text.return_value = cid_garbage_page
    fake_pdf = MagicMock()
    fake_pdf.pages = [fake_page, fake_page]
    fake_pdf.__enter__ = MagicMock(return_value=fake_pdf)
    fake_pdf.__exit__ = MagicMock(return_value=False)

    with patch("ocr_space.pdfplumber.open", return_value=fake_pdf):
        stats_before = inspect_pdf_text_stats(sample_pdf)
        assert stats_before["raw_chars"] > 90_000
        assert stats_before["cid_ratio"] > 0.15
        assert stats_before["corrupted_font_detected"] is True
        assert needs_ocr(sample_pdf) is True

    # Simula retorno da OCR.space com ParsedText limpo (padrao Cesgranrio / IBGE 2010)
    clean_ocr_parsed = (
        "FUNDAÇÃO CESGRANRIO\n"
        "IBGE — RECENSEADOR — PROVA BRANCA\n"
        "pcimarkpci MjAxMC0wNS0zMA==\n"
        "1\n"
        "Qual das alternativas apresenta um princípio fundamental da República?\n"
        "(A) Soberania popular e cidadania.\n"
        "(B) Monopólio estatal irrestrito.\n"
        "(C) Censura prévia administrativa.\n"
        "(D) Subordinação legislativa.\n"
        "(E) Exclusão tributária absoluta.\n"
        "2\n"
        "Assinale a opção correta sobre o Censo Demográfico realizado pelo IBGE.\n"
        "(A) É realizado mensalmente em apenas três capitais.\n"
        "(B) Coleta dados populacionais em todo o território nacional.\n"
        "(C) Não envolve visitas domiciliares.\n"
        "(D) Dispensa sigilo estatístico.\n"
        "(E) É restrito a áreas industriais.\n"
    )

    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "OCRExitCode": 1,
        "IsErroredOnProcessing": False,
        "SearchablePDFURL": "https://ocr.space/dl/ibge_still_cid.pdf",
        "ParsedResults": [{"ParsedText": clean_ocr_parsed}],
    }
    dl_resp = MagicMock()
    dl_resp.status_code = 200
    buf = io.BytesIO()
    PdfWriter().write(buf)
    dl_resp.content = buf.getvalue()

    with (
        patch("ocr_space.httpx.post", return_value=resp),
        patch("ocr_space.httpx.get", return_value=dl_resp),
    ):
        ocr_stats = ocr_pdf_with_ocr_space(
            sample_pdf,
            out_pdf,
            api_key="test-ocr-key",
            corrupted_font_detected=True,
        )

    assert ocr_stats["ocr_fallback_used"] == "parsed_text_clean_cid"
    assert ocr_stats["parsed_text"] is not None
    assert "(cid:" not in ocr_stats["parsed_text"]
    assert "pcimarkpci" not in ocr_stats["parsed_text"]

    # Valida deteccao da Cesgranrio e extracao completa das questoes e alternativas (A)-(E)
    extractor = select_extractor_from_text(ocr_stats["parsed_text"], board_hint="AUTO")
    assert isinstance(extractor, CesgranrioExtractor)
    assert extractor.board_id == "CESGRANRIO"

    result = extractor.extract_exam_from_text(ocr_stats["parsed_text"])
    assert len(result.questions) == 2
    assert result.questions[1].alternatives is not None
    assert len(result.questions[1].alternatives) == 5
    assert result.questions[1].alternatives[0][0] == "A"
    assert "Soberania popular" in result.questions[1].alternatives[0][1]
    assert result.questions[2].alternatives is not None
    assert len(result.questions[2].alternatives) == 5
    assert "território nacional" in result.questions[2].alternatives[1][1]


def test_generic_mc_extractor_three_brazilian_formats() -> None:
    generic = GenericMultipleChoiceExtractor()

    # Formato 1: QUESTÃO 1 + A) .. D) (4 alternativas)
    fmt1 = (
        "QUESTÃO 1\n"
        "A capital do Brasil é:\n"
        "A) Rio de Janeiro\n"
        "B) Brasília\n"
        "C) Salvador\n"
        "D) São Paulo\n"
        "QUESTÃO 2\n"
        "O maior rio brasileiro em extensão é:\n"
        "A) São Francisco\n"
        "B) Paraná\n"
        "C) Amazonas\n"
        "D) Tocantins\n"
    )
    res1 = generic.extract_exam_from_text(fmt1)
    assert len(res1.questions) == 2
    assert len(res1.questions[1].alternatives or []) == 4
    assert res1.questions[2].alternatives is not None
    assert res1.questions[2].alternatives[2] == ("C", "Amazonas")

    # Formato 2: 01. + (A) .. (E) (5 alternativas)
    fmt2 = (
        "01. Assinale a alternativa correta sobre atos administrativos.\n"
        "(A) Presunção de legitimidade.\n"
        "(B) Irrevogabilidade absoluta.\n"
        "(C) Sigilo permanente.\n"
        "(D) Incompetência presumida.\n"
        "(E) Nulidade automática.\n"
        "02. Sobre o poder de polícia administrativa, é correto afirmar:\n"
        "(A) É sempre vinculado.\n"
        "(B) Restringe direitos em prol do interesse público.\n"
        "(C) Só se aplica a servidores.\n"
        "(D) Independe de lei.\n"
        "(E) Equivale à polícia judiciária.\n"
    )
    res2 = generic.extract_exam_from_text(fmt2)
    assert len(res2.questions) == 2
    assert len(res2.questions[1].alternatives or []) == 5
    assert len(res2.questions[2].alternatives or []) == 5

    # Formato 3: 1 - + a) .. e) (minusculas)
    fmt3 = (
        "1 - Qual protocolo é utilizado na transferência segura de páginas web?\n"
        "a) FTP\n"
        "b) SMTP\n"
        "c) HTTPS\n"
        "d) POP3\n"
        "e) Telnet\n"
        "2 - Qual estrutura de dados opera no modelo LIFO?\n"
        "a) Fila\n"
        "b) Pilha\n"
        "c) Grafo\n"
        "d) Árvore\n"
        "e) Tabela Hash\n"
    )
    res3 = generic.extract_exam_from_text(fmt3)
    assert len(res3.questions) == 2
    assert res3.questions[1].alternatives is not None
    assert res3.questions[1].alternatives[2] == ("C", "HTTPS")
    assert res3.questions[2].alternatives is not None
    assert res3.questions[2].alternatives[1] == ("B", "Pilha")


def test_registry_falls_back_to_generic_mc_when_specific_extractor_returns_zero(
    tmp_path: Path,
) -> None:
    sample_pdf = _make_blank_pdf(tmp_path / "fallback.pdf", pages=1)
    # Texto menciona CEBRASPE no cabecalho mas tem questoes em formato multipla escolha
    clean_text = (
        "CEBRASPE — Simulado Especial\n"
        "QUESTÃO 1\n"
        "Marque a alternativa correta:\n"
        "(A) Primeira opção\n"
        "(B) Segunda opção\n"
        "(C) Terceira opção\n"
        "(D) Quarta opção\n"
    )
    extractor, result = extract_exam_with_fallback(
        sample_pdf,
        board_hint="AUTO",
        clean_text=clean_text,
    )
    assert extractor.board_id == "GENERIC_MC"
    assert len(result.questions) == 1
    assert result.questions[1].alternatives is not None
    assert len(result.questions[1].alternatives) == 4
