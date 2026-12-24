"""Pipeline deterministico da PoC INSS 2016 (caderno + gabarito + OMR -> JSON v2.0)."""

from __future__ import annotations

import json
from pathlib import Path
import sys
import time
import tracemalloc
from typing import Any

# Permite executar como script direto (`python poc/pipeline.py`) ou modulo
_POC_DIR = Path(__file__).resolve().parent
if str(_POC_DIR) not in sys.path:
    sys.path.insert(0, str(_POC_DIR))

from extractors.cebraspe_exam import extract_cebraspe_exam
from extractors.cebraspe_key import extract_cebraspe_answer_key
from extractors.omr_cebraspe import extract_cebraspe_omr


def run_inss_2016_pipeline(
    fixtures_dir: str | Path = _POC_DIR / "fixtures" / "inss-2016",
    output_dir: str | Path = _POC_DIR / "output",
) -> dict[str, Any]:
    fixtures = Path(fixtures_dir)
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    crops_dir = out / "crops"

    exam_pdf = fixtures / "pv_objetiva_tecn_seguro_social_cad_alga.pdf"
    key_pdf = fixtures / "gab_definitivo_alga.pdf"
    sheet_img = fixtures / "folha_respostas.jpg"

    metrics: dict[str, dict[str, float]] = {}

    # 1. Caderno de prova
    tracemalloc.start()
    t0 = time.perf_counter()
    exam_res = extract_cebraspe_exam(exam_pdf, expected_questions=120)
    exam_ms = (time.perf_counter() - t0) * 1000.0
    _, exam_peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    metrics["cebraspe_exam"] = {
        "duration_ms": round(exam_ms, 1),
        "peak_memory_mb": round(exam_peak / (1024 * 1024), 2),
    }

    # 2. Gabarito oficial definitivo
    tracemalloc.start()
    t0 = time.perf_counter()
    key_res = extract_cebraspe_answer_key(key_pdf, expected_questions=120)
    key_ms = (time.perf_counter() - t0) * 1000.0
    _, key_peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    metrics["cebraspe_key"] = {
        "duration_ms": round(key_ms, 1),
        "peak_memory_mb": round(key_peak / (1024 * 1024), 2),
    }

    # 3. Folha de respostas (OpenCV OMR)
    tracemalloc.start()
    t0 = time.perf_counter()
    omr_res = extract_cebraspe_omr(
        sheet_img,
        crops_dir=crops_dir,
        official_answers=key_res.answers,
    )
    omr_ms = (time.perf_counter() - t0) * 1000.0
    _, omr_peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    metrics["omr_cebraspe"] = {
        "duration_ms": round(omr_ms, 1),
        "peak_memory_mb": round(omr_peak / (1024 * 1024), 2),
    }

    # 4. Montagem do contrato JSON compacto v2.0 (sem classificacao IA nesta PoC)
    questions_payload: list[dict[str, Any]] = []
    review_required: list[int] = []
    unresolved_answers: list[int] = []

    correct_items: list[int] = []
    error_items: list[int] = []
    blank_items: list[int] = []
    void_items: list[int] = []

    for n in range(1, 121):
        eq = exam_res.questions.get(n)
        gab = key_res.answers.get(n, {"status": "UNKNOWN", "value": None})
        omr = omr_res.items.get(n)

        if omr is None or omr.status == "UNREADABLE":
            u_obj = {"status": "UNREADABLE", "value": None}
            unresolved_answers.append(n)
            review_required.append(n)
        elif omr.status == "BLANK":
            u_obj = {"status": "BLANK", "value": None}
        else:
            u_obj = {"status": "ANSWERED", "value": omr.value}

        if omr and omr.needs_review and n not in review_required:
            review_required.append(n)

        # Calculo local apenas para conferencia da PoC (+1 acerto, -1 erro, 0 branco, AWARD_TO_ALL)
        if gab["status"] == "VOID":
            void_items.append(n)
        elif omr is None or omr.status == "UNREADABLE":
            pass
        elif omr.status == "BLANK":
            blank_items.append(n)
        elif omr.value == gab.get("value"):
            correct_items.append(n)
        else:
            error_items.append(n)

        questions_payload.append(
            {
                "n": n,
                "booklet": "B1",
                "t": "TRUE_FALSE",
                "s": eq.statement if eq else "",
                "m": eq.material_refs if eq else [],
                "p": eq.pages if eq else [],
                "c": [],
                "g": gab,
                "u": u_obj,
                "r": omr.review_reason if (omr and omr.review_reason) else None,
            }
        )

    payload: dict[str, Any] = {
        "schema_version": "2.0",
        "prompt_version": "poc-deterministic-1.0.0",
        "exam": {
            "title": "Concurso Público - Técnico do Seguro Social",
            "institution": "Instituto Nacional do Seguro Social (INSS)",
            "contest": "INSS 2016",
            "board": "CESPE / CEBRASPE",
            "year": 2016,
            "exam_date": "2016-05-15",
            "positions": ["Cargo 2: Técnico do Seguro Social"],
            "evaluation_mode": "TRUE_FALSE",
            "scoring": {
                "correct": 1,
                "wrong": -1,
                "blank": 0,
                "void_policy": "AWARD_TO_ALL",
                "allow_negative": True,
            },
        },
        "booklets": [
            {
                "id": "B1",
                "code": "ALGA",
                "version": "234INSS_002_01",
                "expected_questions": 120,
            }
        ],
        "documents": [
            {
                "id": "D1",
                "kind": "EXAM",
                "file_name": exam_pdf.name,
            },
            {
                "id": "D2",
                "kind": "OFFICIAL_ANSWER_KEY",
                "file_name": key_pdf.name,
            },
            {
                "id": "D3",
                "kind": "CANDIDATE_ANSWERS",
                "file_name": sheet_img.name,
            },
        ],
        "materials": [
            {
                "id": m.id,
                "type": m.type,
                "content": m.content,
                "document_ref": m.document_ref,
                "pages": m.pages,
            }
            for m in exam_res.materials
        ],
        "taxonomies": [],
        "questions": questions_payload,
        "validation": {
            "expected_questions": 120,
            "extracted_questions": len(exam_res.questions),
            "missing_numbers": exam_res.missing_numbers,
            "duplicated_numbers": exam_res.duplicated_numbers,
            "unresolved_answers": sorted(unresolved_answers),
            "unresolved_classifications": list(range(1, 121)),
            "review_required": sorted(review_required),
        },
    }

    draft_path = out / "inss_2016_poc_draft.json"
    draft_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    # Anuladas contam ponto para todos (AWARD_TO_ALL)
    net_score = len(correct_items) + len(void_items) - len(error_items)

    return {
        "payload": payload,
        "draft_path": str(draft_path),
        "score": {
            "correct_valid": len(correct_items),
            "void_awarded": len(void_items),
            "errors": len(error_items),
            "blank": len(blank_items),
            "unreadable": len(unresolved_answers),
            "net_score": net_score,
            "void_numbers": void_items,
            "error_numbers": error_items,
            "blank_numbers": blank_items,
        },
        "diagnostics": {
            "exam": exam_res.diagnostics,
            "key": key_res.diagnostics,
            "omr": omr_res.diagnostics,
        },
        "metrics": metrics,
    }


if __name__ == "__main__":
    summary = run_inss_2016_pipeline()
    print(
        json.dumps(
            {
                "draft_path": summary["draft_path"],
                "score": summary["score"],
                "metrics": summary["metrics"],
                "exam_diagnostics": summary["diagnostics"]["exam"],
                "key_diagnostics": summary["diagnostics"]["key"],
                "omr_diagnostics": summary["diagnostics"]["omr"],
            },
            ensure_ascii=False,
            indent=2,
        )
    )
