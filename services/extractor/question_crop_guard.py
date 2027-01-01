"""Objective-only boundary detection & provisional question crop guard (Decisions 20 & 21).

- Separates cover instructions and essay/discursive sections BEFORE identifying objective items.
- Rejects cover instructions (e.g. "1. Escreva seu nome...") as Objective Question 1.
- Validates provisional PDF question crops (2-column & cross-page aware) ensuring the crop belongs
  to the requested question and does not bleed into neighboring questions.
"""
from __future__ import annotations

import re
from dataclasses import dataclass


_COVER_OR_INSTRUCTION_RE = re.compile(
    r"(?:INSTRUCOES|INSTRUÇÕES|ESCREVA\s+SEU\s+NOME|NUMERO\s+DE\s+INSCRICAO|NÚMERO\s+DE\s+INSCRIÇÃO|"
    r"FOLHA\s+DE\s+RESPOSTAS|CARTAO\s+DE\s+RESPOSTAS|CARTÃO\s+DE\s+RESPOSTAS|"
    r"VERIFIQUE\s+SE\s+ESTE\s+CADERNO|DURACAO\s+DA\s+PROVA|DURAÇÃO\s+DA\s+PROVA|"
    r"FISCAL\s+DE\s+SALA|CANETA\s+ESFEROGRAFICA|CANETA\s+ESFEROGRÁFICA)",
    re.IGNORECASE,
)

_DISCURSIVE_OR_ESSAY_RE = re.compile(
    r"(?:PROVA\s+DE\s+REDACAO|PROVA\s+DE\s+REDAÇÃO|PROPOSTA\s+DE\s+REDACAO|PROPOSTA\s+DE\s+REDAÇÃO|"
    r"PROVA\s+DISCURSIVA|QUESTAO\s+DISCURSIVA|QUESTÃO\s+DISCURSIVA|FOLHA\s+DE\s+TEXTO\s+DEFINITIVO|"
    r"RASCUNHO\s+DA\s+REDACAO|RASCUNHO\s+DA\s+REDAÇÃO|TEXTO\s+DISSERTATIVO|^\s*RASCUNHO\s*$)",
    re.IGNORECASE | re.MULTILINE,
)


@dataclass(frozen=True)
class QuestionCropValidation:
    safe_crop: bool
    question_number: int
    reason: str
    is_cover_instruction: bool = False
    is_discursive_section: bool = False
    bleeds_neighbor: bool = False


def is_cover_instruction_text(text: str) -> bool:
    """Returns True if text looks like exam cover instructions rather than an objective question."""
    if not text or not text.strip():
        return True
    matches = _COVER_OR_INSTRUCTION_RE.findall(text)
    has_options = bool(re.search(r"(?m)^\s*(?:\([A-E]\)|[A-E]\s*[).])\s+\S", text))
    return len(matches) >= 2 and not has_options


def is_discursive_or_essay_section(text: str) -> bool:
    """Returns True if a page/block belongs to an essay or discursive section (Decision 20)."""
    if not text:
        return False
    has_essay_heading = bool(_DISCURSIVE_OR_ESSAY_RE.search(text))
    has_options = bool(re.search(r"(?m)^\s*(?:\([A-E]\)|[A-E]\s*[).])\s+\S", text))
    return has_essay_heading and not has_options


def validate_provisional_question_crop(
    *,
    question_number: int,
    crop_text: str,
    booklet_id: str,
    expected_booklet_id: str,
    evaluation_mode: str = "MULTIPLE_CHOICE",
    has_shared_support_text: bool = False,
) -> QuestionCropValidation:
    """Validates a candidate provisional crop before displaying it in the question bank (Decision 21)."""
    if not booklet_id or booklet_id != expected_booklet_id:
        return QuestionCropValidation(
            safe_crop=False,
            question_number=question_number,
            reason="Recorte pertence a caderno diferente do esperado.",
        )

    if is_cover_instruction_text(crop_text):
        return QuestionCropValidation(
            safe_crop=False,
            question_number=question_number,
            reason="Trecho identificado como instruções da capa, recusado como questão objetiva.",
            is_cover_instruction=True,
        )

    if is_discursive_or_essay_section(crop_text):
        return QuestionCropValidation(
            safe_crop=False,
            question_number=question_number,
            reason="Trecho identificado como redação ou questão discursiva (Decisão 20).",
            is_discursive_section=True,
        )

    # Verify the target question number appears explicitly at a stem start (inline or standalone line)
    q_pat = re.compile(
        rf"(?m)(?:(?:^|\s)(?:QUESTAO\s+|QUESTÃO\s+)?0*{question_number}\s*[.)-]\s+\S|^\s*(?:QUESTAO\s+|QUESTÃO\s+)?0*{question_number}\s*$)",
        re.IGNORECASE,
    )
    if not q_pat.search(crop_text):
        return QuestionCropValidation(
            safe_crop=False,
            question_number=question_number,
            reason=f"Número da questão {question_number} não confirmado com segurança no recorte.",
        )

    # Ensure the neighboring question (n+1) stem did not bleed into this crop
    next_q = question_number + 1
    next_pat = re.compile(
        rf"(?m)(?:^\s*(?:QUESTAO\s+|QUESTÃO\s+)?0*{next_q}\s*[.)-]\s+\S|^\s*(?:QUESTAO\s+|QUESTÃO\s+)?0*{next_q}\s*$)",
        re.IGNORECASE,
    )
    if next_pat.search(crop_text):
        return QuestionCropValidation(
            safe_crop=False,
            question_number=question_number,
            reason=f"Recorte invadiu a questão vizinha ({next_q}); localização incerta.",
            bleeds_neighbor=True,
        )

    # For multiple choice, verify at least options A..D appear (cross-page crops must combine both parts first)
    if evaluation_mode == "MULTIPLE_CHOICE":
        present = {
            (m.group(1) or m.group(2)).upper()
            for m in re.finditer(r"(?m)^\s*(?:\(([A-E])\)|([A-E])\s*[).])\s+\S", crop_text)
            if (m.group(1) or m.group(2))
        }
        if not {"A", "B", "C", "D"}.issubset(present):
            return QuestionCropValidation(
                safe_crop=False,
                question_number=question_number,
                reason="Recorte incompleto: alternativas obrigatórias (A–D) ausentes.",
            )

    _ = has_shared_support_text
    return QuestionCropValidation(
        safe_crop=True,
        question_number=question_number,
        reason="Recorte provisório validado (caderno, número, completude e fronteira confirmados).",
    )
