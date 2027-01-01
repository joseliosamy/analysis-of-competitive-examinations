from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from question_crop_guard import (
    is_cover_instruction_text,
    is_discursive_or_essay_section,
    validate_provisional_question_crop,
)


def test_rejects_cover_instructions_and_essay_as_objective_question_1():
    cover_q1 = (
        "INSTRUCOES\n"
        "1. Escreva seu nome e numero de inscricao na capa deste caderno.\n"
        "2. Verifique se este caderno contem 70 questoes e confira sua folha de respostas.\n"
    )
    assert is_cover_instruction_text(cover_q1) is True
    v1 = validate_provisional_question_crop(
        question_number=1,
        crop_text=cover_q1,
        booklet_id="bb-2023-a",
        expected_booklet_id="bb-2023-a",
    )
    assert v1.safe_crop is False
    assert v1.is_cover_instruction is True

    essay = (
        "PROVA DE REDACAO\n"
        "Com base nos textos motivadores, redija um texto dissertativo-argumentativo.\n"
    )
    assert is_discursive_or_essay_section(essay) is True
    v2 = validate_provisional_question_crop(
        question_number=2,
        crop_text=essay,
        booklet_id="bb-2023-a",
        expected_booklet_id="bb-2023-a",
    )
    assert v2.safe_crop is False
    assert v2.is_discursive_section is True


def test_accepts_complete_crop_and_rejects_neighbor_bleed_or_wrong_booklet():
    good_q14 = (
        "14. Segundo a Constituicao Federal, assinale a alternativa correta:\n"
        "A) Primeira opcao valida\n"
        "B) Segunda opcao valida\n"
        "C) Terceira opcao valida\n"
        "D) Quarta opcao valida\n"
    )
    ok = validate_provisional_question_crop(
        question_number=14,
        crop_text=good_q14,
        booklet_id="cad-01",
        expected_booklet_id="cad-01",
    )
    assert ok.safe_crop is True

    # Neighbor bleed (includes Q15)
    bleed = good_q14 + "\n15. Outra questao vizinha que vazou no recorte.\nA) x\n"
    bad_bleed = validate_provisional_question_crop(
        question_number=14,
        crop_text=bleed,
        booklet_id="cad-01",
        expected_booklet_id="cad-01",
    )
    assert bad_bleed.safe_crop is False
    assert bad_bleed.bleeds_neighbor is True

    # Wrong booklet
    bad_booklet = validate_provisional_question_crop(
        question_number=14,
        crop_text=good_q14,
        booklet_id="cad-02",
        expected_booklet_id="cad-01",
    )
    assert bad_booklet.safe_crop is False

    # Incomplete crop (alternatives cut off on next page before stitching)
    incomplete = "14. Enunciado na coluna 2 sem alternativas ainda.\nA) somente uma"
    bad_incomplete = validate_provisional_question_crop(
        question_number=14,
        crop_text=incomplete,
        booklet_id="cad-01",
        expected_booklet_id="cad-01",
    )
    assert bad_incomplete.safe_crop is False
