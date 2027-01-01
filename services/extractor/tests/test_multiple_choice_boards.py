from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import pytest
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

EXTRACTOR_DIR = Path(__file__).resolve().parents[1]
if str(EXTRACTOR_DIR) not in sys.path:
    sys.path.insert(0, str(EXTRACTOR_DIR))

from app import _run_exam_extraction, extract_omr  # noqa: E402
from extractors.multiple_choice import (  # noqa: E402
    extract_mc_exam_from_pages,
    extract_mc_key_from_text,
)
from extractors.registry import select_extractor_from_text  # noqa: E402
from models import CanonicalExamImportV2  # noqa: E402


FGV_SAMPLE_PAGES = [
    (
        1,
        [
            "FUNDAÇÃO GETULIO VARGAS",
            "FGV Conhecimento",
            "TEXTO I",
            "A administração pública brasileira rege-se pelos princípios constitucionais expressos.",
            "QUESTÃO 1",
            "Com base no Texto I, assinale a alternativa correta:",
            "(A) Legalidade e impessoalidade.",
            "(B) Arbitrariedade administrativa.",
            "(C) Sigilo absoluto dos atos.",
            "(D) Pessoalidade na nomeação.",
            "(E) Descontrole orçamentário.",
            "QUESTÃO 2",
            "Em relação à moralidade administrativa, é correto afirmar:",
            "(A) É dispensável em licitações.",
            "(B) Confunde-se apenas com a lei escrita.",
            "(C) Exige conduta ética do agente público.",
            "(D) Aplica-se somente ao Poder Judiciário.",
            "(E) Não gera nulidade do ato.",
            "Página 1 de 2",
        ],
    )
]

FCC_SAMPLE_PAGES = [
    (
        1,
        [
            "FUNDAÇÃO CARLOS CHAGAS",
            "FCC",
            "1. Sobre concordância verbal na norma-padrão, assinale a correta:",
            "A) Fazem dez anos que ele saiu.",
            "B) Houveram muitos candidatos.",
            "C) Deve haver soluções rápidas.",
            "D) Existe várias razões.",
            "E) Aluga-se casas na praia.",
            "2. Assinale a opção que apresenta crase obrigatória:",
            "A) Chegou a casa cedo.",
            "B) Referiu-se à diretora do órgão.",
            "C) Falou a respeito do tema.",
            "D) Voltou a estudar ontem.",
            "E) Estava frente a frente.",
        ],
    )
]

VUNESP_SAMPLE_PAGES = [
    (
        1,
        [
            "FUNDAÇÃO VUNESP",
            "01. Considerando a Lei de Improbidade Administrativa, assinale a correta:",
            "(A) A prescrição ocorre em 2 anos.",
            "(B) Não admite indisponibilidade de bens.",
            "(C) Exige dolo específico nas hipóteses legais.",
            "(D) Aplica-se apenas a servidores efetivos.",
            "(E) Dispensa o contraditório.",
        ],
    )
]


@pytest.mark.parametrize("separator", [". ", ".", "split-line"])
def test_searchable_ocr_preserves_questions_at_top_of_both_columns(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, separator: str
) -> None:
    scanned = tmp_path / "scan.pdf"
    writer = PdfWriter()
    page = writer.add_blank_page(width=600, height=840)
    writer.write(scanned)

    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
    })
    lines = []
    for number, x in [(1, 12), (2, 310)]:
        if separator == "split-line":
            lines.append(f"BT /F1 9 Tf {x} 823 Td ({number:02}.) Tj ET")
            lines.append(f"BT /F1 9 Tf {x} 810 Td (Assinale a alternativa correta:) Tj ET")
        else:
            lines.append(
                f"BT /F1 9 Tf {x} 823 Td ({number:02}{separator}Assinale a alternativa correta:) Tj ET"
            )
        for index, option in enumerate("ABCDE"):
            y = 790 - index * 20
            lines.append(rf"BT /F1 9 Tf {x} {y} Td ({option}\) Alternativa de teste {option}.) Tj ET")
    contents = DecodedStreamObject()
    contents.set_data("\n".join(lines).encode())
    page[NameObject("/Contents")] = writer._add_object(contents)

    def mock_ocr(_source: Path, target: Path, **_kwargs: object) -> dict[str, int]:
        writer.write(target)
        return {"pages_processed": 1, "requests_used": 1, "chars_after_ocr": 320}

    monkeypatch.setattr("app.ocr_pdf_with_ocr_space", mock_ocr)
    result = _run_exam_extraction(scanned.read_bytes(), 2, "AUTO")
    assert result["ocr_applied"] is True
    assert [question["n"] for question in result["questions"]] == [1, 2]
    assert all(len(question["a"]) == 5 for question in result["questions"])


def test_board_detection_auto() -> None:
    assert select_extractor_from_text("FUNDAÇÃO GETULIO VARGAS - FGV").board_id == "FGV"
    assert select_extractor_from_text("FUNDAÇÃO CARLOS CHAGAS - FCC").board_id == "FCC"
    assert select_extractor_from_text("FUNDAÇÃO VUNESP").board_id == "VUNESP"
    assert select_extractor_from_text("CEBRASPE - CESPE - Julgue os itens").board_id == "CEBRASPE"
    unknown_text = "\n".join(["(A) Um", "(B) Dois", "(C) Tres", "(D) Quatro", "(E) Cinco"])
    assert select_extractor_from_text(unknown_text).board_id == "GENERIC_MC"


def test_fgv_exam_and_key_to_canonical_v2() -> None:
    exam = extract_mc_exam_from_pages(FGV_SAMPLE_PAGES, board_id="FGV", expected_questions=2)
    assert len(exam.questions) == 2
    assert len(exam.materials) == 1
    assert exam.questions[1].question_type == "SINGLE_CHOICE"
    assert exam.questions[1].material_refs == ["M001"]
    assert len(exam.questions[1].alternatives or []) == 5
    assert exam.missing_numbers == []

    key_text = "1 A\n2 ANULADA\n"
    key = extract_mc_key_from_text(key_text, board_id="FGV", expected_questions=2)
    assert key.answers[1] == {"status": "VALID", "value": "A"}
    assert key.answers[2] == {"status": "VOID", "value": None}
    assert key.void_numbers == [2]

    payload = {
        "schema_version": "2.0",
        "exam": {
            "title": "FGV Simulado",
            "board": "FGV",
            "evaluation_mode": "SINGLE_CHOICE",
            "scoring": {
                "correct": 1,
                "wrong": 0,
                "blank": 0,
                "void_policy": "EXCLUDE_FROM_TOTAL",
                "allow_negative": False,
            },
        },
        "materials": [
            {
                "id": m.id,
                "type": m.type,
                "content": m.content,
                "document_ref": m.document_ref,
                "pages": m.pages,
            }
            for m in exam.materials
        ],
        "questions": [
            {
                "n": q.number,
                "t": q.question_type,
                "s": q.statement,
                "a": [[lbl, txt] for lbl, txt in (q.alternatives or [])],
                "m": q.material_refs,
                "p": q.pages,
                "c": [],
                "g": key.answers[q.number],
                "u": {"status": "ANSWERED", "value": "A"},
            }
            for q in exam.questions.values()
        ],
        "validation": {
            "expected_questions": 2,
            "extracted_questions": 2,
            "missing_numbers": [],
            "duplicated_numbers": [],
            "unresolved_answers": [],
            "unresolved_classifications": [1, 2],
            "review_required": [],
        },
    }
    validated = CanonicalExamImportV2.model_validate(payload)
    assert len(validated.questions) == 2


def test_fcc_vunesp_and_tabular_key() -> None:
    fcc = extract_mc_exam_from_pages(FCC_SAMPLE_PAGES, board_id="FCC", expected_questions=2)
    assert len(fcc.questions) == 2
    assert [lbl for lbl, _ in (fcc.questions[1].alternatives or [])] == ["A", "B", "C", "D", "E"]

    vunesp = extract_mc_exam_from_pages(VUNESP_SAMPLE_PAGES, board_id="VUNESP", expected_questions=1)
    assert len(vunesp.questions) == 1
    assert len(vunesp.questions[1].alternatives or []) == 5

    tabular_key = "1 2 3 4\nC B X E"
    key = extract_mc_key_from_text(tabular_key, board_id="FCC", expected_questions=4)
    assert key.answers[1]["value"] == "C"
    assert key.answers[2]["value"] == "B"
    assert key.answers[3]["status"] == "VOID"
    assert key.answers[4]["value"] == "E"
    assert key.void_numbers == [3]


def test_generic_mc_flags_review_required() -> None:
    res = extract_mc_exam_from_pages(
        FCC_SAMPLE_PAGES, board_id="GENERIC_MC", expected_questions=2, flag_all_for_review=True
    )
    assert res.review_required == [1, 2]


def test_omr_returns_graceful_message_for_multiple_choice() -> None:
    res = asyncio.run(extract_omr(file=None, board_hint="FGV", evaluation_mode="SINGLE_CHOICE"))  # type: ignore[arg-type]
    assert res["ok"] is False
    assert res["omr_failed"] is True
    assert "múltipla escolha" in res["reason"]


def test_fgv_bare_numbers_nested_list_and_multi_table_key() -> None:
    # Simula exatamente o formato real FGV APO 2023 (numeros isolados na linha, capa, rascunho,
    # lista numerada 1..3 dentro de Q51, e gabarito com multiplos blocos TIPO 1..4).
    pages = [
        (1, ["SECRETARIA MUNICIPAL DE FAZENDA", "INFORMAÇÕES GERAIS", "Boa sorte!"]),
        (
            3,
            [
                "pcimarkpci MjgwNDoyOWI4",
                "Língua Portuguesa",
                "1",
                "Observe o fragmento textual a seguir.",
                "(A) exclusivamente narrativo;",
                "(B) mistura de descritivo e narrativo;",
                "(C) onisciente;",
                "(D) de dentro para fora;",
                "(E) pessoas distintas.",
                "2",
                "Relacione os instrumentos de controle:",
                "1. Reservas compulsórias",
                "2. Empréstimos de liquidez",
                "3. Operações de mercado aberto",
                "(A) 1, 2 e 3;",
                "(B) 1, 3 e 2;",
                "(C) 2, 3 e 1;",
                "(D) 2, 1 e 3;",
                "(E) 3, 2 e 1.",
                "www.pciconcursos.com.br",
            ],
        ),
    ]
    res = extract_mc_exam_from_pages(pages, board_id="FGV", expected_questions=2)
    assert len(res.questions) == 2
    assert res.missing_numbers == []
    assert "Reservas compulsórias" in res.questions[2].statement
    assert len(res.questions[2].alternatives or []) == 5

    multi_key = """
    Analista de Planejamento e Orçamento (APO) - TIPO 1 - MANHÃ
    1 2 3 4 5 6 7 8 9 10
    B C D D A E E A C D
    46 47 48 49 50
    A E * C D
    Analista de Planejamento e Orçamento (APO) - TIPO 2 - MANHÃ
    1 2 3 4 5 6 7 8 9 10
    E C D A C C D B E A
    """
    key = extract_mc_key_from_text(multi_key, board_id="FGV")
    assert key.answers[1]["value"] == "B"
    assert key.answers[2]["value"] == "C"
    assert key.answers[48] == {"status": "VOID", "value": None}
    assert key.void_numbers == [48]


def test_fgv_inline_and_standalone_alternatives_and_gap_detection() -> None:
    pages = [
        (
            1,
            [
                "FUNDAÇÃO GETULIO VARGAS",
                "1",
                "Assinale a sequência numérica correta:",
                "(A) 10   (B) 20   (C) 30   (D) 40   (E) 50",
                "2",
                "Sobre a coleta censitária, analise:",
                "(A) Correta apenas a I.",
                "(B) Correta apenas a II.",
                "(C) Correta apenas a III.",
                "(D)",
                "Corretas I e II.",
                "(E) Todas estão corretas.",
                "3",
                "Questão propositalmente sem a alternativa D:",
                "(A) Primeira.",
                "(B) Segunda.",
                "(C) Terceira.",
                "(E) Quinta.",
            ],
        )
    ]
    res = extract_mc_exam_from_pages(pages, board_id="FGV", expected_questions=0)
    assert [k for k, _ in (res.questions[1].alternatives or [])] == ["A", "B", "C", "D", "E"]
    assert res.questions[1].alternatives[3] == ("D", "40")

    assert [k for k, _ in (res.questions[2].alternatives or [])] == ["A", "B", "C", "D", "E"]
    assert res.questions[2].alternatives[3] == ("D", "Corretas I e II.")

    assert [k for k, _ in (res.questions[3].alternatives or [])] == ["A", "B", "C", "E"]
    assert "MISSING_ALTERNATIVES" in res.questions[3].artifacts
    assert 3 in res.review_required
    missing_info = res.diagnostics.get("missing_alternative_questions") or []
    assert any(item["n"] == 3 and item["missing"] == ["D"] for item in missing_info)


