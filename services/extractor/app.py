from __future__ import annotations

import hmac
import os
import tempfile
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile

from extractors.cebraspe_exam import extract_cebraspe_exam
from extractors.cebraspe_key import extract_cebraspe_answer_key
from extractors.omr_cebraspe import extract_cebraspe_omr
from extractors.registry import select_extractor
from models import CanonicalExamImportV2, OmrItemOutput

MULTIPLE_CHOICE_BOARDS = {"FGV", "FCC", "VUNESP", "GENERIC_MC", "SINGLE_CHOICE"}

app = FastAPI(
    title="Concurso Analytics — Extractor Worker",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
)


def verify_worker_secret(x_worker_secret: str | None = Header(default=None)) -> None:
    expected = os.environ.get("EXTRACTOR_WORKER_SECRET", "").strip()
    if not expected:
        # Em ambiente local/teste sem segredo configurado, permite execucao controlada
        return
    if not x_worker_secret or not hmac.compare_digest(x_worker_secret, expected):
        raise HTTPException(status_code=401, detail="Unauthorized worker request.")


def _write_temp_file(content: bytes, suffix: str) -> Path:
    fd, tmp_name = tempfile.mkstemp(suffix=suffix)
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(content)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return tmp_path


@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "service": "concurso-analytics-extractor", "version": "1.0.0"}


@app.post("/extract/exam", dependencies=[Depends(verify_worker_secret)])
async def extract_exam(
    file: UploadFile = File(...),
    expected_questions: int = 120,
    board_hint: str = "AUTO",
) -> dict[str, Any]:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Arquivo PDF da prova esta vazio.")

    tmp_path = _write_temp_file(raw, suffix=".pdf")
    try:
        extractor = select_extractor(tmp_path, board_hint=board_hint)
        effective_expected = (
            expected_questions
            if extractor.board_id == "CEBRASPE" or expected_questions != 120
            else 0
        )
        result = extractor.extract_exam(tmp_path, expected_questions=effective_expected)
        questions = [
            {
                "n": q.number,
                "t": q.question_type,
                "s": q.statement,
                "a": [[lbl, txt] for lbl, txt in q.alternatives] if q.alternatives else None,
                "p": q.pages,
                "m": q.material_refs,
                "artifacts": q.artifacts,
            }
            for _, q in sorted(result.questions.items())
        ]
        if not questions:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Não foi possível extrair texto legível deste PDF (o arquivo pode estar "
                    "digitalizado ou com fontes codificadas/protegidas). Envie um PDF com texto "
                    "selecionável ou use a aba 'Importar JSON manualmente'."
                ),
            )
        materials = [
            {
                "id": m.id,
                "type": m.type,
                "content": m.content,
                "document_ref": m.document_ref,
                "pages": m.pages,
            }
            for m in result.materials
        ]
        return {
            "ok": True,
            "board": result.board,
            "evaluation_mode": result.evaluation_mode,
            "questions": questions,
            "materials": materials,
            "missing_numbers": result.missing_numbers,
            "duplicated_numbers": result.duplicated_numbers,
            "review_required": result.review_required,
            "diagnostics": result.diagnostics,
            "warnings": (
                ["Banca não identificada automaticamente; revise as questões extraídas."]
                if result.board == "GENERIC_MC"
                else []
            ),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Falha ao extrair caderno de prova: {exc}") from exc
    finally:
        tmp_path.unlink(missing_ok=True)


@app.post("/extract/key", dependencies=[Depends(verify_worker_secret)])
async def extract_key(
    file: UploadFile = File(...),
    expected_questions: int = 120,
    version_type: str = "FINAL",
    board_hint: str = "AUTO",
) -> dict[str, Any]:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Arquivo PDF do gabarito esta vazio.")

    normalized_version = "PROVISIONAL" if version_type.upper() == "PROVISIONAL" else "FINAL"
    tmp_path = _write_temp_file(raw, suffix=".pdf")
    try:
        extractor = select_extractor(tmp_path, board_hint=board_hint)
        effective_expected = (
            expected_questions
            if extractor.board_id == "CEBRASPE" or expected_questions != 120
            else 0
        )
        result = extractor.extract_key(
            tmp_path,
            expected_questions=effective_expected,
            version_type=normalized_version,
        )
        items = []
        for n in sorted(result.answers.keys()):
            entry = result.answers[n]
            raw_status = str(entry.get("status", "UNKNOWN")).upper()
            if raw_status == "VOID":
                items.append({"n": n, "status": "VOID", "value": None})
            elif extractor.evaluation_mode == "SINGLE_CHOICE" and normalized_version == "FINAL":
                items.append({"n": n, "status": "VALID", "value": entry.get("value")})
            else:
                items.append(
                    {
                        "n": n,
                        "status": normalized_version,
                        "value": entry.get("value"),
                    }
                )
        return {
            "ok": True,
            "board": result.board,
            "evaluation_mode": result.evaluation_mode,
            "version_type": normalized_version,
            "items": items,
            "void_numbers": result.void_numbers,
            "missing_numbers": result.missing_numbers,
            "duplicated_numbers": result.duplicated_numbers,
            "diagnostics": result.diagnostics,
            "warnings": [],
        }
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Falha ao extrair gabarito oficial: {exc}") from exc
    finally:
        tmp_path.unlink(missing_ok=True)


@app.post("/extract/omr", dependencies=[Depends(verify_worker_secret)])
async def extract_omr(
    file: UploadFile = File(...),
    board_hint: str = "AUTO",
    evaluation_mode: str = "AUTO",
) -> dict[str, Any]:
    if (
        board_hint.strip().upper() in MULTIPLE_CHOICE_BOARDS
        or evaluation_mode.strip().upper() == "SINGLE_CHOICE"
    ):
        return {
            "ok": False,
            "omr_failed": True,
            "reason": "Leitura automática OMR para folha de múltipla escolha ainda em desenvolvimento; preencha na grade rápida ou por texto",
            "items": [],
            "crops": [],
        }

    raw = await file.read()
    if not raw:
        return {
            "ok": False,
            "omr_failed": True,
            "reason": "Imagem da folha de respostas esta vazia.",
            "items": [],
            "crops": [],
        }

    suffix = Path(file.filename or "sheet.jpg").suffix.lower() or ".jpg"
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        suffix = ".jpg"

    tmp_path = _write_temp_file(raw, suffix=suffix)
    try:
        result = extract_cebraspe_omr(tmp_path)
        items: list[dict[str, Any]] = []
        crops: list[dict[str, Any]] = []

        for n in sorted(result.items.keys()):
            entry = result.items[n]
            raw_status = entry.status.upper()
            if raw_status == "ANSWERED" and entry.value in ("TRUE", "FALSE"):
                status = "ANSWERED"
                value = entry.value
                confidence = min(1.0, max(0.0, abs(entry.fill_c - entry.fill_e)))
            elif raw_status == "BLANK":
                status = "BLANK"
                value = None
                confidence = 0.95
            else:
                status = "UNREADABLE"
                value = None
                confidence = 0.0

            highlight_check = entry.highlight_color if entry.highlight_color != "NONE" else None

            validated = OmrItemOutput(
                n=n,
                status=status,
                value=value,
                confidence=round(confidence, 4),
                highlight_check=highlight_check,
            )
            items.append(validated.model_dump())

            if status == "UNREADABLE" or entry.needs_review:
                crops.append(
                    {
                        "questionNumber": n,
                        "reason": "UNREADABLE" if status == "UNREADABLE" else "DIVERGENT",
                        "confidence": validated.confidence,
                        "highlightCheck": validated.highlight_check,
                    }
                )

        if len(items) == 0:
            return {
                "ok": False,
                "omr_failed": True,
                "reason": "Layout da folha de respostas nao reconhecido.",
                "items": [],
                "crops": [],
                "diagnostics": result.diagnostics,
            }

        return {
            "ok": True,
            "omr_failed": False,
            "reason": None,
            "items": items,
            "crops": crops,
            "diagnostics": result.diagnostics,
        }
    except Exception as exc:
        # Fallback gracioso: permite redirecionar usuario para TEXT ou MANUAL sem perder a prova
        return {
            "ok": False,
            "omr_failed": True,
            "reason": f"Nao foi possivel ler a folha de respostas automaticamente: {exc}",
            "items": [],
            "crops": [],
        }
    finally:
        tmp_path.unlink(missing_ok=True)


@app.post("/validate/v2", dependencies=[Depends(verify_worker_secret)])
def validate_v2(payload: dict[str, Any]) -> dict[str, Any]:
    validated = CanonicalExamImportV2.model_validate(payload)
    return {"ok": True, "extracted_questions": len(validated.questions)}
