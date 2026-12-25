from __future__ import annotations

import shutil
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app import app
from ocr_preprocessor import _is_garbled_text, convert_to_searchable_pdf, needs_ocr


def _make_image_only_pdf(dest: Path) -> Path:
    """Cria um PDF puramente baseado em imagem (sem camada de texto)."""
    img = Image.new("RGB", (1240, 1754), "white")
    draw = ImageDraw.Draw(img)
    draw.text(
        (80, 120),
        "CESPE CEBRASPE\n\n"
        "Julgue os itens a seguir.\n\n"
        "1 A Republica Federativa do Brasil constitui-se em Estado Democratico de Direito.\n\n"
        "2 A administracao publica direta e indireta obedecera aos principios de legalidade.",
        fill="black",
    )
    img.save(dest, "PDF", resolution=150.0)
    img.close()
    return dest


def test_is_garbled_text_detects_corrupted_font_layer() -> None:
    normal = (
        "Julgue os próximos itens acerca dos princípios constitucionais da "
        "administração pública previstos no art. 37 da Constituição Federal de 1988."
    )
    garbled = (
        "!\"#$ % &'()*+ ,@ -./0 12345 #$%& '()* +,-./0 !\"#$ %&'()*+ "
        "@#$%^&* !\"#$ %&'()*+ <=>?@ [\\]^_`{|}~ !\"#$ %&'()*+"
    )
    assert _is_garbled_text(normal) is False
    assert _is_garbled_text(garbled) is True


def test_needs_ocr_true_for_image_only_pdf(tmp_path: Path) -> None:
    pdf_path = _make_image_only_pdf(tmp_path / "scanned.pdf")
    assert needs_ocr(pdf_path) is True


def test_needs_ocr_false_for_digital_text_pdf(tmp_path: Path) -> None:
    sample = tmp_path / "digital_sample.pdf"
    sample.write_bytes(b"%PDF-1.4")
    fake_page = MagicMock()
    fake_page.extract_text.return_value = (
        "Concurso Público Nacional — Caderno de Prova Objetiva. "
        "Questão 1: Acerca do direito constitucional brasileiro, julgue o item a seguir."
    )
    fake_pdf = MagicMock()
    fake_pdf.pages = [fake_page, fake_page]
    fake_pdf.__enter__ = MagicMock(return_value=fake_pdf)
    fake_pdf.__exit__ = MagicMock(return_value=False)

    with patch("ocr_preprocessor.pdfplumber.open", return_value=fake_pdf):
        assert needs_ocr(sample) is False


def test_needs_ocr_true_for_corrupted_text_layer(tmp_path: Path) -> None:
    sample = tmp_path / "ibge_garbled.pdf"
    sample.write_bytes(b"%PDF-1.4")
    fake_page = MagicMock()
    fake_page.extract_text.return_value = (
        "!\"#$ % &'()*+ @#$% ^&*() !\"#$ %&'()*+ <=>?@ [\\]^_`{|}~ "
        "!\"#$ % &'()*+ @#$% ^&*() !\"#$ %&'()*+ <=>?@"
    )
    fake_pdf = MagicMock()
    fake_pdf.pages = [fake_page]
    fake_pdf.__enter__ = MagicMock(return_value=fake_pdf)
    fake_pdf.__exit__ = MagicMock(return_value=False)

    with patch("ocr_preprocessor.pdfplumber.open", return_value=fake_pdf):
        assert needs_ocr(sample) is True


def test_convert_to_searchable_pdf_streaming_one_page_at_a_time(tmp_path: Path) -> None:
    in_pdf = _make_image_only_pdf(tmp_path / "in.pdf")
    out_pdf = tmp_path / "out.pdf"
    progress_calls: list[tuple[int, int]] = []
    convert_kwargs: list[dict[str, object]] = []

    def fake_pdfinfo(_path: str) -> dict[str, int]:
        return {"Pages": 2}

    def fake_convert_from_path(_path: str, **kwargs: object) -> list[Image.Image]:
        convert_kwargs.append(kwargs)
        return [Image.new("L", (400, 300), 255)]

    def fake_image_to_pdf(_img: Image.Image, **kwargs: object) -> bytes:
        assert kwargs["lang"] == "por"
        assert kwargs["extension"] == "pdf"
        assert kwargs["config"] == "--oem 1 --psm 3"
        # Gera PDF valido de 1 pagina usando Pillow
        import io

        buf = io.BytesIO()
        Image.new("RGB", (200, 200), "white").save(buf, format="PDF")
        return buf.getvalue()

    fake_pytesseract = types.ModuleType("pytesseract")
    fake_pytesseract.image_to_pdf_or_hocr = fake_image_to_pdf  # type: ignore[attr-defined]

    fake_pdf2image = types.ModuleType("pdf2image")
    fake_pdf2image.convert_from_path = fake_convert_from_path  # type: ignore[attr-defined]
    fake_pdf2image.pdfinfo_from_path = fake_pdfinfo  # type: ignore[attr-defined]

    class FakeReader:
        def __init__(self, _stream: object) -> None:
            self.pages = [object()]

    class FakeWriter:
        def __init__(self) -> None:
            self.pages: list[object] = []

        def add_page(self, page: object) -> None:
            self.pages.append(page)

        def write(self, fh: object) -> None:
            fh.write(b"%PDF-1.4\n%searchable\n")  # type: ignore[attr-defined]

    fake_pypdf = types.ModuleType("pypdf")
    fake_pypdf.PdfReader = FakeReader  # type: ignore[attr-defined]
    fake_pypdf.PdfWriter = FakeWriter  # type: ignore[attr-defined]

    with patch.dict(
        sys.modules,
        {
            "pytesseract": fake_pytesseract,
            "pdf2image": fake_pdf2image,
            "pypdf": fake_pypdf,
        },
    ):
        stats = convert_to_searchable_pdf(
            in_pdf,
            out_pdf,
            on_progress=lambda page, total: progress_calls.append((page, total)),
        )

    assert stats["ocr_applied"] is True
    assert stats["pages_processed"] == 2
    assert stats["total_pages"] == 2
    assert progress_calls == [(1, 2), (2, 2)]
    assert len(convert_kwargs) == 2
    assert convert_kwargs[0]["first_page"] == 1
    assert convert_kwargs[0]["last_page"] == 1
    assert convert_kwargs[0]["dpi"] == 180
    assert convert_kwargs[0]["grayscale"] is True
    assert convert_kwargs[0]["thread_count"] == 1
    assert convert_kwargs[1]["first_page"] == 2
    assert convert_kwargs[1]["last_page"] == 2
    assert out_pdf.exists()


@pytest.mark.skipif(
    shutil.which("tesseract") is None or shutil.which("pdfinfo") is None,
    reason="Tesseract OCR / Poppler não instalados neste ambiente local (validado no Docker).",
)
def test_real_tesseract_ocr_end_to_end(tmp_path: Path) -> None:
    in_pdf = _make_image_only_pdf(tmp_path / "real_scan.pdf")
    out_pdf = tmp_path / "real_searchable.pdf"
    assert needs_ocr(in_pdf) is True
    stats = convert_to_searchable_pdf(in_pdf, out_pdf)
    assert stats["ocr_applied"] is True
    assert out_pdf.exists()
    assert needs_ocr(out_pdf) is False


def test_async_task_endpoint_returns_202_and_completes() -> None:
    client = TestClient(app)

    fake_result = {
        "ok": True,
        "board": "CEBRASPE",
        "evaluation_mode": "TRUE_FALSE",
        "ocr_applied": True,
        "ocr_stats": {"pages_processed": 1, "total_pages": 1, "ocr_applied": True, "duration_ms": 12},
        "questions": [{"n": 1, "t": "TRUE_FALSE", "s": "Assertiva OCR", "a": None, "p": [1], "m": []}],
        "materials": [],
        "missing_numbers": [],
        "duplicated_numbers": [],
        "review_required": [1],
        "diagnostics": {},
        "warnings": ["OCR aplicado"],
    }

    def fake_run(_raw: bytes, _exp: int, _hint: str, on_progress: object = None) -> dict[str, object]:
        if callable(on_progress):
            on_progress(1, 1)
        return fake_result

    with patch("app._run_exam_extraction", side_effect=fake_run):
        res = client.post(
            "/extract/exam?async=true",
            files={"file": ("scan.pdf", b"%PDF-1.4 fake", "application/pdf")},
        )
        assert res.status_code == 202
        body = res.json()
        task_id = body["task_id"]

        # Poll ate completar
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
        assert task_body["result"]["questions"][0]["n"] == 1
