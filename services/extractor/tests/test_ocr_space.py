from __future__ import annotations

import io
import os
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject, NumberObject

from app import app
from ocr_space import (
    _is_garbled_text,
    needs_ocr,
    ocr_pdf_with_ocr_space,
    ocr_selected_pages_with_ocr_space,
    split_pdf_chunks,
)


def _make_blank_pdf(dest: Path, pages: int = 1) -> Path:
    """Cria um PDF válido sem camada de texto usando apenas pypdf (sem reportlab)."""
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=595, height=842)
    with dest.open("wb") as fh:
        writer.write(fh)
    return dest


def _make_pdf_bytes_with_pages(count: int, marker: str) -> bytes:
    """Gera um PDF de `count` páginas com metadado de título único para validar a ordem."""
    writer = PdfWriter()
    for i in range(count):
        writer.add_blank_page(width=595, height=842)
    writer.add_metadata({"/Title": marker})
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_needs_ocr_true_for_scanned_and_garbled_false_for_digital(tmp_path: Path) -> None:
    scanned = _make_blank_pdf(tmp_path / "scanned.pdf", pages=2)
    assert needs_ocr(scanned) is True

    # Simula PDF digital com texto normal selecionavel
    sample = tmp_path / "digital.pdf"
    sample.write_bytes(b"%PDF-1.4")
    fake_page = MagicMock()
    fake_page.extract_text.return_value = (
        "Concurso Público Nacional — Caderno de Prova Objetiva de Conhecimentos Gerais. "
        "Questão 1: Acerca do direito constitucional brasileiro, julgue o item a seguir."
    )
    fake_pdf = MagicMock()
    fake_pdf.pages = [fake_page, fake_page]
    fake_pdf.__enter__ = MagicMock(return_value=fake_pdf)
    fake_pdf.__exit__ = MagicMock(return_value=False)
    with patch("ocr_space.pdfplumber.open", return_value=fake_pdf):
        assert needs_ocr(sample) is False

    garbled = (
        "!\"#$ % &'()*+ @#$% ^&*() !\"#$ %&'()*+ <=>?@ [\\]^_`{|}~ "
        "!\"#$ % &'()*+ @#$% ^&*() !\"#$ %&'()*+ <=>?@"
    )
    assert _is_garbled_text(garbled) is True


def test_digital_pdf_does_not_call_ocr_space_api(tmp_path: Path) -> None:
    sample = _make_blank_pdf(tmp_path / "digital_api.pdf", pages=1)
    client = TestClient(app)

    fake_result = MagicMock()
    fake_result.board = "CEBRASPE"
    fake_result.evaluation_mode = "TRUE_FALSE"
    fake_q = MagicMock()
    fake_q.number = 1
    fake_q.question_type = "TRUE_FALSE"
    fake_q.statement = "Assertiva digital normal."
    fake_q.alternatives = None
    fake_q.pages = [1]
    fake_q.material_refs = []
    fake_q.artifacts = []
    fake_result.questions = {1: fake_q}
    fake_result.materials = []
    fake_result.missing_numbers = []
    fake_result.duplicated_numbers = []
    fake_result.review_required = []
    fake_result.diagnostics = {}

    fake_extractor = MagicMock()
    fake_extractor.board_id = "CEBRASPE"
    fake_extractor.extract_exam.return_value = fake_result

    with (
        patch("app.needs_ocr", return_value=False),
        patch("app.select_extractor", return_value=fake_extractor),
        patch("app.ocr_pdf_with_ocr_space") as ocr_mock,
    ):
        res = client.post(
            "/extract/exam",
            files={"file": ("digital.pdf", sample.read_bytes(), "application/pdf")},
        )
    assert res.status_code == 200
    body = res.json()
    assert body["ocr_applied"] is False
    assert body["ocr_requests_used"] == 0
    ocr_mock.assert_not_called()


def test_split_pdf_chunks_8_pages_into_3_3_2(tmp_path: Path) -> None:
    pdf_8 = _make_blank_pdf(tmp_path / "eight.pdf", pages=8)
    chunks = split_pdf_chunks(pdf_8, max_pages=3)

    assert [(start, end) for start, end, _ in chunks] == [(0, 3), (3, 6), (6, 8)]
    counts = [len(PdfReader(io.BytesIO(raw)).pages) for _, _, raw in chunks]
    assert counts == [3, 3, 2]


def test_split_pdf_chunks_reduces_span_when_exceeding_max_bytes(tmp_path: Path) -> None:
    pdf_4 = _make_blank_pdf(tmp_path / "four.pdf", pages=4)
    # Forca limite baixo para que 3 paginas excedam e o algoritmo reduza para 2 ou 1 pagina
    real_render = __import__("ocr_space")._render_pages_bytes

    def fake_render(reader: PdfReader, indices: list[int], *, compress: bool = False) -> bytes:
        if len(indices) >= 3:
            return b"X" * (960 * 1024)  # > 950 KB
        return real_render(reader, indices, compress=compress)

    with patch("ocr_space._render_pages_bytes", side_effect=fake_render):
        chunks = split_pdf_chunks(pdf_4, max_pages=3, max_bytes=950 * 1024)

    assert all((end - start) <= 2 for start, end, _ in chunks)
    assert chunks[0][0] == 0
    assert chunks[-1][1] == 4


def test_ocr_batches_remove_unused_images_from_shared_resources(tmp_path: Path) -> None:
    writer = PdfWriter()
    xobjects = DictionaryObject()
    for index in range(4):
        image = DecodedStreamObject()
        image.update({
            NameObject("/Type"): NameObject("/XObject"),
            NameObject("/Subtype"): NameObject("/Image"),
            NameObject("/Width"): NumberObject(600),
            NameObject("/Height"): NumberObject(600),
            NameObject("/ColorSpace"): NameObject("/DeviceGray"),
            NameObject("/BitsPerComponent"): NumberObject(8),
        })
        image.set_data(bytes([index * 40]) * 360_000)
        xobjects[NameObject(f"/Scan{index}")] = writer._add_object(image)
    resources = writer._add_object(DictionaryObject({NameObject("/XObject"): xobjects}))
    for index in range(4):
        page = writer.add_blank_page(width=600, height=600)
        contents = DecodedStreamObject()
        contents.set_data(f"q 600 0 0 600 0 0 cm /Scan{index} Do Q".encode())
        page[NameObject("/Resources")] = resources
        page[NameObject("/Contents")] = writer._add_object(contents)
    source = tmp_path / "shared-scans.pdf"
    writer.write(source)

    assert len(PdfReader(source).pages[0]["/Resources"]["/XObject"]) == 4
    chunks = split_pdf_chunks(source)
    assert [(start, end) for start, end, _ in chunks] == [(0, 2), (2, 4)]

    def assert_chunk(raw: bytes, expected: list[int]) -> None:
        assert len(raw) <= 950 * 1024
        pages = PdfReader(io.BytesIO(raw)).pages
        assert len(pages) == len(expected)
        for page, index in zip(pages, expected):
            objects = page["/Resources"]["/XObject"]
            assert list(objects) == [f"/Scan{index}"]
            assert objects[f"/Scan{index}"].get_data() == bytes([index * 40]) * 360_000

    for start, end, raw in chunks:
        assert_chunk(raw, list(range(start, end)))

    with patch("ocr_space._process_chunk_ocr_space", return_value=(None, ["página 1", "página 4"], [])) as send:
        result = ocr_selected_pages_with_ocr_space(source, [0, 3], api_key="test")
    send.assert_called_once()
    assert_chunk(send.call_args.args[0], [0, 3])
    assert result["texts_by_page"] == {0: "página 1", 3: "página 4"}


def test_ocr_pdf_with_ocr_space_8_pages_chunks_and_exact_order(tmp_path: Path) -> None:
    in_pdf = _make_blank_pdf(tmp_path / "scan8.pdf", pages=8)
    out_pdf = tmp_path / "searchable8.pdf"

    chunk_pdfs = {
        "https://ocr.space/dl/chunk_1.pdf": _make_pdf_bytes_with_pages(3, "C1"),
        "https://ocr.space/dl/chunk_2.pdf": _make_pdf_bytes_with_pages(3, "C2"),
        "https://ocr.space/dl/chunk_3.pdf": _make_pdf_bytes_with_pages(2, "C3"),
    }
    sent_files: list[str] = []

    def fake_post(url: str, headers: dict[str, str], files: dict[str, Any], data: dict[str, str], timeout: float) -> MagicMock:
        assert url == "https://api.ocr.space/parse/image"
        assert headers["apikey"] == "test-ocr-space-key"
        assert data["language"] == "por"
        assert data["OCREngine"] == "2"
        assert data["isCreateSearchablePdf"] == "true"
        assert data["isSearchablePdfHideTextLayer"] == "true"
        assert data["scale"] == "true"

        fname = files["file"][0]
        sent_files.append(fname)
        chunk_name = fname.replace(".pdf", "")
        resp = MagicMock()
        resp.status_code = 200
        resp.json.return_value = {
            "OCRExitCode": 1,
            "IsErroredOnProcessing": False,
            "SearchablePDFURL": f"https://ocr.space/dl/{chunk_name}.pdf",
        }
        return resp

    def fake_get(url: str, timeout: float, follow_redirects: bool = True) -> MagicMock:
        resp = MagicMock()
        resp.status_code = 200
        resp.content = chunk_pdfs[url]
        return resp

    # Usa paginacao deterministica no mock e confirma remontagem total (3 + 3 + 2 = 8)
    with (
        patch("ocr_space.httpx.post", side_effect=fake_post),
        patch("ocr_space.httpx.get", side_effect=fake_get),
    ):
        stats = ocr_pdf_with_ocr_space(in_pdf, out_pdf, api_key="test-ocr-space-key")

    assert stats["ocr_applied"] is True
    assert stats["ocr_provider"] == "ocr_space"
    assert stats["pages_processed"] == 8
    assert stats["requests_used"] == 3
    assert sorted(sent_files) == ["chunk_1.pdf", "chunk_2.pdf", "chunk_3.pdf"]
    assert out_pdf.exists()
    assert len(PdfReader(str(out_pdf)).pages) == 8


def test_ocr_space_error_on_is_errored_on_processing(tmp_path: Path) -> None:
    in_pdf = _make_blank_pdf(tmp_path / "err.pdf", pages=1)
    out_pdf = tmp_path / "err_out.pdf"

    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "OCRExitCode": 3,
        "IsErroredOnProcessing": True,
        "ErrorMessage": ["File failed validation", "Page limit exceeded"],
    }

    with patch("ocr_space.httpx.post", return_value=resp):
        with pytest.raises(RuntimeError, match="File failed validation"):
            ocr_pdf_with_ocr_space(in_pdf, out_pdf, api_key="test-ocr-space-key")


def test_ocr_space_fallback_to_parsed_text_when_searchable_pdf_empty(tmp_path: Path) -> None:
    in_pdf = _make_blank_pdf(tmp_path / "empty_searchable.pdf", pages=1)
    out_pdf = tmp_path / "fallback_out.pdf"
    empty_pdf_bytes = _make_pdf_bytes_with_pages(1, "EMPTY")
    parsed_text = (
        "QUESTAO 1\n"
        "A Constituicao Federal de 1988 assegura os direitos fundamentais a todos os brasileiros.\n"
        "A) Certo\nB) Errado\nC) Nula\nD) Indeterminada"
    )

    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "OCRExitCode": 1,
        "IsErroredOnProcessing": False,
        "SearchablePDFURL": "https://ocr.space/dl/empty.pdf",
        "ParsedResults": [{"ParsedText": parsed_text}],
    }
    dl_resp = MagicMock()
    dl_resp.status_code = 200
    dl_resp.content = empty_pdf_bytes

    with (
        patch("ocr_space.httpx.post", return_value=resp),
        patch("ocr_space.httpx.get", return_value=dl_resp),
    ):
        stats = ocr_pdf_with_ocr_space(in_pdf, out_pdf, api_key="test-ocr-space-key")

    assert stats["ocr_fallback_used"] == "parsed_text"
    assert stats["chars_after_ocr"] >= 50
    assert "Constituicao Federal" in stats["text_sample"]
    assert stats["chunks_summary"] == "1 enviados, 1 OK"


def test_extract_exam_zero_questions_returns_structured_diagnostics(tmp_path: Path) -> None:
    sample = _make_blank_pdf(tmp_path / "no_questions.pdf", pages=1)
    client = TestClient(app)

    fake_ocr_stats = {
        "ocr_applied": True,
        "ocr_provider": "ocr_space",
        "ocr_fallback_used": None,
        "pages_processed": 1,
        "pages_total": 1,
        "requests_used": 1,
        "chars_before_ocr": 0,
        "chars_after_ocr": 1842,
        "chunks_summary": "1 enviados, 1 OK",
        "text_sample": "Texto de exemplo lido pelo OCR sem padrao de questao reconhecido...",
        "duration_ms": 210,
    }

    fake_empty_result = MagicMock()
    fake_empty_result.board = "CEBRASPE"
    fake_empty_result.questions = {}

    fake_extractor = MagicMock()
    fake_extractor.board_id = "CEBRASPE"
    fake_extractor.extract_exam.return_value = fake_empty_result

    with (
        patch("app.needs_ocr", return_value=True),
        patch("app.ocr_pdf_with_ocr_space", return_value=fake_ocr_stats),
        patch("app.select_extractor", return_value=fake_extractor),
    ):
        res = client.post(
            "/extract/exam",
            files={"file": ("weird.pdf", sample.read_bytes(), "application/pdf")},
        )

    assert res.status_code == 422
    body = res.json()
    diag = body["diagnostics"]
    assert diag["stage"] == "QUESTION_PARSING"
    assert diag["ocr_applied"] is True
    assert diag["ocr_provider"] == "ocr_space"
    assert diag["detected_board"] == "CEBRASPE"
    assert diag["chars_after_ocr"] == 1842
    assert diag["chunks_summary"] == "1 enviados, 1 OK"
    assert "Texto de exemplo" in diag["text_sample"]
    assert "0 questões" in diag["reason"]


def test_split_pdf_chunk_exceeds_1mb_returns_explicit_size_error(tmp_path: Path) -> None:
    single = _make_blank_pdf(tmp_path / "huge_single.pdf", pages=1)
    with patch("ocr_space._render_pages_bytes", return_value=b"X" * (1100 * 1024)):
        with pytest.raises(ValueError, match=r"Chunk excedeu 1 MB \(tamanho: 1100 KB\)"):
            split_pdf_chunks(single, max_pages=3, max_bytes=950 * 1024)


def test_ocr_space_missing_api_key_raises_explicit_error(tmp_path: Path) -> None:
    in_pdf = _make_blank_pdf(tmp_path / "nokey.pdf", pages=1)
    out_pdf = tmp_path / "nokey_out.pdf"
    with patch.dict(os.environ, {"OCR_SPACE_API_KEY": ""}, clear=False):
        with pytest.raises(RuntimeError, match="OCR_SPACE_API_KEY"):
            ocr_pdf_with_ocr_space(in_pdf, out_pdf)


def test_allow_ocr_false_returns_429_on_scanned_pdf(tmp_path: Path) -> None:
    client = TestClient(app)
    scanned = _make_blank_pdf(tmp_path / "blocked.pdf", pages=1)
    res = client.post(
        "/extract/exam?allow_ocr=false",
        files={"file": ("blocked.pdf", scanned.read_bytes(), "application/pdf")},
    )
    assert res.status_code == 429
    assert "trava de segurança" in res.json()["detail"]


def test_async_task_endpoint_returns_202_and_ocr_requests_used() -> None:
    client = TestClient(app)
    fake_result = {
        "ok": True,
        "board": "CEBRASPE",
        "evaluation_mode": "TRUE_FALSE",
        "ocr_applied": True,
        "ocr_provider": "ocr_space",
        "ocr_pages_used": 8,
        "ocr_requests_used": 3,
        "ocr_stats": {
            "pages_processed": 8,
            "requests_used": 3,
            "ocr_applied": True,
            "ocr_provider": "ocr_space",
            "duration_ms": 180,
        },
        "questions": [{"n": 1, "t": "TRUE_FALSE", "s": "Assertiva OCR.space", "a": None, "p": [1], "m": []}],
        "materials": [],
        "missing_numbers": [],
        "duplicated_numbers": [],
        "review_required": [1],
        "diagnostics": {},
        "warnings": ["OCR.space aplicado"],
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
            on_progress(3, 8)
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
        assert task_body["result"]["ocr_provider"] == "ocr_space"
        assert task_body["result"]["ocr_requests_used"] == 3
