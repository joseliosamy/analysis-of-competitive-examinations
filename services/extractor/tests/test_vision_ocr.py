from __future__ import annotations

import os
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pdfplumber
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader
from reportlab.pdfgen import canvas as rl_canvas

from app import app
from vision_ocr import (
    _is_garbled_text,
    needs_ocr,
    ocr_pdf_with_google_vision,
    split_pdf_chunks,
)


def _make_blank_scanned_pdf(dest: Path, pages: int = 1) -> Path:
    """Cria um PDF sem camada de texto (simulando páginas escaneadas)."""
    c = rl_canvas.Canvas(str(dest), pagesize=(595.0, 842.0))
    for _ in range(pages):
        # Desenha apenas uma borda gráfica sem texto
        c.rect(40, 40, 515, 762)
        c.showPage()
    c.save()
    return dest


def _make_digital_text_pdf(dest: Path) -> Path:
    """Cria um PDF digital normal com texto selecionável."""
    c = rl_canvas.Canvas(str(dest), pagesize=(595.0, 842.0))
    c.setFont("Helvetica", 12)
    c.drawString(
        50,
        760,
        "Concurso Público Nacional — Caderno de Prova Objetiva de Conhecimentos Gerais.",
    )
    c.drawString(
        50,
        735,
        "Questão 1: Acerca do direito constitucional brasileiro, julgue o item a seguir.",
    )
    c.showPage()
    c.save()
    return dest


def _vision_word(text: str, nx0: float, ny0: float, nx1: float, ny1: float) -> dict[str, Any]:
    return {
        "boundingBox": {
            "normalizedVertices": [
                {"x": nx0, "y": ny0},
                {"x": nx1, "y": ny0},
                {"x": nx1, "y": ny1},
                {"x": nx0, "y": ny1},
            ]
        },
        "symbols": [{"text": ch} for ch in text],
    }


def test_needs_ocr_detects_scanned_digital_and_garbled(tmp_path: Path) -> None:
    scanned = _make_blank_scanned_pdf(tmp_path / "scanned.pdf", pages=2)
    digital = _make_digital_text_pdf(tmp_path / "digital.pdf")

    assert needs_ocr(scanned) is True
    assert needs_ocr(digital) is False

    garbled = (
        "!\"#$ % &'()*+ @#$% ^&*() !\"#$ %&'()*+ <=>?@ [\\]^_`{|}~ "
        "!\"#$ % &'()*+ @#$% ^&*() !\"#$ %&'()*+ <=>?@"
    )
    assert _is_garbled_text(garbled) is True


def test_split_pdf_chunks_12_pages_into_5_5_2(tmp_path: Path) -> None:
    pdf_12 = _make_blank_scanned_pdf(tmp_path / "twelve.pdf", pages=12)
    chunks = split_pdf_chunks(pdf_12, chunk_size=5)

    assert len(chunks) == 3
    assert [(start, end) for start, end, _ in chunks] == [(0, 5), (5, 10), (10, 12)]

    import io

    page_counts = [len(PdfReader(io.BytesIO(raw)).pages) for _, _, raw in chunks]
    assert page_counts == [5, 5, 2]


def test_ocr_pdf_with_google_vision_two_columns_readable_by_pdfplumber(tmp_path: Path) -> None:
    in_pdf = _make_blank_scanned_pdf(tmp_path / "two_col_scan.pdf", pages=1)
    out_pdf = tmp_path / "two_col_searchable.pdf"

    # Simula resposta files:annotate com 2 colunas (esquerda x=0.08..0.44, direita x=0.56..0.92)
    left_words = [
        _vision_word("QUESTAO", 0.08, 0.10, 0.18, 0.12),
        _vision_word("1", 0.20, 0.10, 0.22, 0.12),
        _vision_word("Direito", 0.08, 0.14, 0.17, 0.16),
        _vision_word("Constitucional", 0.19, 0.14, 0.36, 0.16),
        _vision_word("brasileiro", 0.08, 0.18, 0.20, 0.20),
    ]
    right_words = [
        _vision_word("QUESTAO", 0.56, 0.10, 0.66, 0.12),
        _vision_word("2", 0.68, 0.10, 0.70, 0.12),
        _vision_word("Direito", 0.56, 0.14, 0.65, 0.16),
        _vision_word("Administrativo", 0.67, 0.14, 0.85, 0.16),
        _vision_word("aplicado", 0.56, 0.18, 0.68, 0.20),
    ]

    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "responses": [
            {
                "responses": [
                    {
                        "fullTextAnnotation": {
                            "pages": [
                                {
                                    "blocks": [
                                        {"paragraphs": [{"words": left_words}]},
                                        {"paragraphs": [{"words": right_words}]},
                                    ]
                                }
                            ]
                        }
                    }
                ]
            }
        ]
    }

    with patch("vision_ocr.httpx.post", return_value=mock_response) as post_mock:
        stats = ocr_pdf_with_google_vision(in_pdf, out_pdf, api_key="test-vision-key")

    assert post_mock.call_count == 1
    assert stats["ocr_applied"] is True
    assert stats["ocr_provider"] == "google_vision"
    assert stats["pages_processed"] == 1
    assert out_pdf.exists()
    assert needs_ocr(out_pdf) is False

    # Valida com pdfplumber que as palavras estao nas coordenadas de 2 colunas
    with pdfplumber.open(str(out_pdf)) as pdf:
        assert len(pdf.pages) == 1
        words = pdf.pages[0].extract_words()
        by_text = {w["text"]: w for w in words}
        assert "Constitucional" in by_text
        assert "Administrativo" in by_text
        assert by_text["Constitucional"]["x0"] < 280.0
        assert by_text["Administrativo"]["x0"] > 320.0


def test_ocr_missing_api_key_raises_explicit_error(tmp_path: Path) -> None:
    in_pdf = _make_blank_scanned_pdf(tmp_path / "no_key.pdf", pages=1)
    out_pdf = tmp_path / "out.pdf"
    with patch.dict(os.environ, {"GOOGLE_CLOUD_VISION_API_KEY": ""}, clear=False):
        with pytest.raises(RuntimeError, match="GOOGLE_CLOUD_VISION_API_KEY"):
            ocr_pdf_with_google_vision(in_pdf, out_pdf)


def test_allow_ocr_false_returns_429_on_scanned_pdf(tmp_path: Path) -> None:
    client = TestClient(app)
    scanned = _make_blank_scanned_pdf(tmp_path / "blocked.pdf", pages=1)
    res = client.post(
        "/extract/exam?allow_ocr=false",
        files={"file": ("blocked.pdf", scanned.read_bytes(), "application/pdf")},
    )
    assert res.status_code == 429
    assert "trava de segurança" in res.json()["detail"]


def test_async_task_endpoint_returns_202_and_ocr_pages_used() -> None:
    client = TestClient(app)
    fake_result = {
        "ok": True,
        "board": "CEBRASPE",
        "evaluation_mode": "TRUE_FALSE",
        "ocr_applied": True,
        "ocr_provider": "google_vision",
        "ocr_pages_used": 6,
        "ocr_stats": {"pages_processed": 6, "ocr_applied": True, "ocr_provider": "google_vision", "duration_ms": 150},
        "questions": [{"n": 1, "t": "TRUE_FALSE", "s": "Assertiva OCR Vision", "a": None, "p": [1], "m": []}],
        "materials": [],
        "missing_numbers": [],
        "duplicated_numbers": [],
        "review_required": [1],
        "diagnostics": {},
        "warnings": ["OCR aplicado"],
    }

    def fake_run(
        _raw: bytes,
        _exp: int,
        _hint: str,
        on_progress: object = None,
        allow_ocr: bool = True,
    ) -> dict[str, object]:
        assert allow_ocr is True
        if callable(on_progress):
            on_progress(5, 6)
        return fake_result

    with patch("app._run_exam_extraction", side_effect=fake_run):
        res = client.post(
            "/extract/exam?async=true",
            files={"file": ("scan.pdf", b"%PDF-1.4 fake", "application/pdf")},
        )
        assert res.status_code == 202
        task_id = res.json()["task_id"]

        task_body = None
        for _ in range(20):
            poll = client.get(f"/tasks/{task_id}")
            assert poll.status_code == 200
            task_body = poll.json()
            if task_body["status"] in {"COMPLETED", "FAILED"}:
                break

        assert task_body is not None
        assert task_body["status"] == "COMPLETED"
        assert task_body["ocr_applied"] is True
        assert task_body["result"]["ocr_pages_used"] == 6
