"""Testes unitarios do motor universal de vinculo e auditoria de materiais (material_linker)."""

from __future__ import annotations

from extractors.cebraspe_exam import (
    ExamExtractionResult,
    ExtractedMaterial,
    ExtractedQuestion,
)
from extractors.material_linker import (
    command_references_previous_material,
    detect_orphan_text_references,
    extract_material_codes,
    extract_question_range_from_header,
    extract_referenced_material_codes,
    link_and_rescue_materials,
)


def test_extract_material_codes_and_references() -> None:
    assert extract_material_codes("Texto CG1A1 O transporte responde por 53,3% das emissoes...") == [
        "CG1A1"
    ]
    assert extract_material_codes("TEXTO 1A2-II Em relacao ao cenario economico...") == ["1A2-II"]
    assert extract_material_codes("Texto I\nA literatura brasileira moderna...") == ["TEXTO I"]
    assert extract_material_codes("Texto 2 - Cidade e sustentabilidade") == ["TEXTO 2"]

    assert extract_referenced_material_codes(
        "Em relacao ao texto CG1A1 e as ideias nele veiculadas, julgue os itens."
    ) == ["CG1A1"]
    assert extract_referenced_material_codes("Considerando o Texto II, assinale a opcao.") == [
        "TEXTO II"
    ]
    # Nao deve capturar preposicoes/artigos como codigo
    assert extract_referenced_material_codes("No texto apresentado, infere-se que...") == []


def test_extract_question_range_from_header() -> None:
    assert (
        extract_question_range_from_header(
            "Para responder as questoes de numeros 01 a 10, considere o texto a seguir."
        )
        == (1, 10)
    )
    assert (
        extract_question_range_from_header("Leia o texto I para responder às questões 1 a 8.")
        == (1, 8)
    )
    assert extract_question_range_from_header("Julgue os itens de 11 a 15.") == (11, 15)
    assert extract_question_range_from_header("Texto sem indicacao numerica.") is None


def test_command_references_previous_material() -> None:
    assert command_references_previous_material(
        "Em relação ao texto CG1A1 e às ideias nele veiculadas, julgue os itens a seguir."
    )
    assert command_references_previous_material(
        "Considerando a situação hipotética acima apresentada, julgue os próximos itens."
    )
    assert command_references_previous_material(
        "Acerca do texto precedente e de seus sentidos, julgue o item."
    )
    # Tema autonomo sem referencia textual deve retornar False
    assert not command_references_previous_material(
        "A respeito de redes de computadores e protocolos TCP/IP, julgue os itens."
    )
    assert not command_references_previous_material(
        "Acerca da ética no setor público, julgue os itens subsecutivos."
    )


def test_link_and_rescue_by_range_code_and_quote() -> None:
    result = ExamExtractionResult(
        materials=[
            ExtractedMaterial(
                id="M001",
                type="TEXT",
                content=(
                    "Texto CG1A1 O transporte responde por 53,3% das emissoes. "
                    "Nesse contexto, cabe ao governo estruturar mecanismos de financiamento sustentavel."
                ),
                document_ref="D1",
                pages=[1],
            ),
            ExtractedMaterial(
                id="M002",
                type="TEXT",
                content="Leia o texto abaixo para responder às questões 11 a 12. Exemplo de texto curto.",
                document_ref="D1",
                pages=[2],
            ),
        ],
        questions={
            # Resgate por codigo explicito
            1: ExtractedQuestion(
                number=1,
                statement="Segundo o texto CG1A1, ha impacto ambiental relevante.",
                pages=[1],
                material_refs=[],
            ),
            # Resgate por citacao literal unica (>= 15 chars normalizados)
            2: ExtractedQuestion(
                number=2,
                statement='O trecho "cabe ao governo estruturar mecanismos de financiamento" expressa obrigacao.',
                pages=[1],
                material_refs=[],
            ),
            # Resgate por faixa numerica explicita
            11: ExtractedQuestion(
                number=11,
                statement="Com base na leitura realizada, assinale a correta.",
                pages=[2],
                material_refs=[],
            ),
            # Carry-over que ultrapassou a faixa explicita de M002 (11..12) deve ser podado
            13: ExtractedQuestion(
                number=13,
                statement="Questao autonoma de Informatica sobre planilhas.",
                pages=[2],
                material_refs=["M002"],
            ),
        },
    )

    stats = link_and_rescue_materials(result)
    assert stats == {"linked_by_range": 1, "linked_by_code": 1, "linked_by_quote": 1}
    assert result.questions[1].material_refs == ["M001"]
    assert result.questions[2].material_refs == ["M001"]
    assert result.questions[11].material_refs == ["M002"]
    assert result.questions[13].material_refs == []


def test_detect_orphan_references_and_legal_allowlist() -> None:
    long_text = "Texto de referencia bastante longo. " * 20  # > 400 chars
    result = ExamExtractionResult(
        materials=[
            ExtractedMaterial(
                id="M001",
                type="TEXT",
                content=long_text,
                document_ref="D1",
                pages=[1],
            )
        ],
        questions={
            1: ExtractedQuestion(
                number=1,
                statement='O vocábulo "Segundo", no início do sétimo parágrafo, indica conformidade.',
                pages=[1],
                material_refs=[],
            ),
            2: ExtractedQuestion(
                number=2,
                statement="Entende-se da leitura do texto que o setor cresceu.",
                pages=[1],
                material_refs=[],
            ),
            # Allowlist juridica: nao devem gerar falso positivo!
            3: ExtractedQuestion(
                number=3,
                statement="Conforme o texto constitucional e o parágrafo único do art. 5º, é assegurado o direito.",
                pages=[2],
                material_refs=[],
            ),
            4: ExtractedQuestion(
                number=4,
                statement="Segundo o texto da lei e o § 1º, a penalidade aplica-se ao agente.",
                pages=[2],
                material_refs=[],
            ),
        },
    )

    orphans, unused_mats = detect_orphan_text_references(result)
    assert orphans == [1, 2]
    assert unused_mats == ["M001"]
