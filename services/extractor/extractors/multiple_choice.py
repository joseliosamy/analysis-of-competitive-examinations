"""Extratores deterministicos de multipla escolha (FGV, FCC, VUNESP e generico) usando pdfplumber."""

from __future__ import annotations

import logging
from pathlib import Path
import re
import unicodedata
from typing import Any

logger = logging.getLogger(__name__)

import pdfplumber

from extractors.base import BoardExtractor
from extractors.cebraspe_exam import (
    ExamExtractionResult,
    ExtractedMaterial,
    ExtractedQuestion,
)
from extractors.cebraspe_key import KeyExtractionResult
from extractors.material_linker import link_and_rescue_materials
from ocr_space import sanitize_exam_text

# Padroes de inicio de questao:
# 1) "QUESTAO 1", "Questao 01:"
# 2) "1. Texto...", "01) Texto...", "1 - Texto...", "30 Com relação à expectativa..." (sem ponto!)
# 3) Numero isolado na linha: "1", "02", "65" (padrao oficial FGV/Cesgranrio)
QUESTION_START_RE = re.compile(
    r"^(?:QUEST[ÃA]O\s+0?(\d{1,3})\s*[:.\-)]?\s*|"
    r"0?(\d{1,3})\s*(?:[.)\-:]\s+|\.(?=(?-i:[A-ZÁÉÍÓÚÂÊÔÃÕÇ]))|\s+-\s+)|"
    r"0?(\d{1,3})\s+)(.*)$",
    re.IGNORECASE,
)
BARE_QUESTION_NUM_RE = re.compile(r"^0?(\d{1,3})(?:\.)?$")

# Reconhece inicio sem ponto quando seguido de letra maiuscula (ex.: "30 Com relação...")
NO_DOT_CAPITAL_START_RE = re.compile(r"^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]")

# Evita falsos positivos de datas/intervalos (ex.: "15 de maio de 2010", "1 a 5")
DATE_OR_RANGE_RE = re.compile(
    r"^(?:de\s+)?(?:janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|a\s+\d+|mil|milh[õo]es|%|horas?\b|minutos?\b|anos?\b|dias?\b)",
    re.IGNORECASE,
)

# Padroes de alternativa: (A) texto | [A] texto | A) texto | A. texto | a) texto | A - texto | A: texto
# Tolera ruidos sutis de OCR no marcador (ex.: espaco dentro de "( A )" ou colchete "[A]")
ALT_START_RE = re.compile(
    r"^(?:[\(\[]\s*([A-Ea-e])\s*[\)\]]|([A-Ea-e])(?:\s*[).:]|\s*-\s+))\s*(.+)$",
)
# Marcador de alternativa isolado na linha (ex.: "(D)" ou "D)" com o texto na linha seguinte)
ALT_MARKER_ONLY_RE = re.compile(
    r"^(?:[\(\[]\s*([A-Ea-e])\s*[\)\]]|([A-Ea-e])\s*[).:])\s*$",
)
# Marcadores maiusculos inline (ex.: "(A) 10   (B) 20   (C) 30   (D) 40   (E) 50" ou "(C) texto. (D) texto.")
_INLINE_ALT_MARKER_RE = re.compile(
    r"(?:(?<=^)|(?<=\s))(?:\(\s*([A-E])\s*\)|\[\s*([A-E])\s*\]|([A-E])\))\s+",
)
_CANONICAL_MC_LETTERS = ("A", "B", "C", "D", "E")


def _split_inline_alternatives(line: str, in_active_question: bool = False) -> list[str]:
    """Divide uma linha contendo multiplos marcadores maiusculos (A)-(E) / A)-E) inline."""
    matches = list(_INLINE_ALT_MARKER_RE.finditer(line))
    if len(matches) < 2:
        if in_active_question and len(matches) == 1 and matches[0].start() > 0:
            # Permite capturar ex.: "texto final da C. (D) texto da D" quando o marcador
            # esta apos pontuacao ou multiplos espacos dentro de uma questao ativa.
            prefix = line[: matches[0].start()]
            if re.search(r"[.;:?!]\s+$|\s{2,}$", prefix):
                return [prefix.strip(), line[matches[0].start() :].strip()]
        return [line]

    # Confirma ordem crescente das letras para evitar falsos positivos em prosa
    letters = [(m.group(1) or m.group(2) or m.group(3)) for m in matches]
    is_strictly_increasing = all(
        _CANONICAL_MC_LETTERS.index(letters[i]) < _CANONICAL_MC_LETTERS.index(letters[i + 1])
        for i in range(len(letters) - 1)
    )
    if not is_strictly_increasing:
        return [line]

    parts: list[str] = []
    if matches[0].start() > 0:
        head = line[: matches[0].start()].strip()
        if head:
            parts.append(head)
    for idx, m in enumerate(matches):
        start = m.start()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(line)
        seg = line[start:end].strip()
        if seg:
            parts.append(seg)
    return parts if parts else [line]


def _find_missing_alternative_letters(
    alternatives: list[tuple[str, str]] | None,
    expected_count: int = 4,
) -> list[str]:
    """Detecta lacunas nao-contiguas (ex.: A,B,C,E -> ['D']) ou menos alternativas que o padrao da prova."""
    if not alternatives:
        return list(_CANONICAL_MC_LETTERS[:expected_count])
    present = {lbl.strip().upper() for lbl, _ in alternatives if lbl and lbl.strip()}
    # Determina o limite superior: se 'E' esta presente ou expected_count == 5, espera A..E
    target_len = 5 if ("E" in present or expected_count >= 5) else 4
    expected = _CANONICAL_MC_LETTERS[:target_len]
    missing = [ch for ch in expected if ch not in present]
    return missing

# Padroes de texto de apoio compartilhado
MATERIAL_HEADER_RE = re.compile(
    r"^(?:TEXTO\s+(?:BASE|[IVX]+|\d+)|ATEN[ÇC][ÃA]O:\s*Para\s+responder|Leia\s+o\s+texto\s+a\s+seguir|INSTRU[ÇC][ÕO]ES\b)",
    re.IGNORECASE,
)

# Cabecalhos, rodapes e marcas d'agua comuns para descartar
NOISE_LINE_RES = [
    re.compile(r"^P[áa]gina\s+\d+(?:\s+de\s+\d+)?$", re.IGNORECASE),
    re.compile(r"^FUNDA[ÇC][ÃA]O\s+GET[ÚU]LIO\s+VARGAS\b", re.IGNORECASE),
    re.compile(r"^FUNDA[ÇC][ÃA]O\s+CARLOS\s+CHAGAS\b", re.IGNORECASE),
    re.compile(r"^FUNDA[ÇC][ÃA]O\s+VUNESP\b", re.IGNORECASE),
    re.compile(r"^FUNDA[ÇC][ÃA]O\s+CESGRANRIO\b", re.IGNORECASE),
    re.compile(r"^CESGRANRIO\s*(?:\-|\|)?\s*$", re.IGNORECASE),
    re.compile(r"^FGV\s*(?:Conhecimento|\-|\|)?\s*$", re.IGNORECASE),
    re.compile(r"^FCC\s*(?:\-|\|)?\s*$", re.IGNORECASE),
    re.compile(r"^VUNESP\s*(?:\-|\|)?\s*$", re.IGNORECASE),
    re.compile(r"^pcimarkpci\b", re.IGNORECASE),
    re.compile(r"^(?:https?://)?www\.pciconcursos\.com\.br\b", re.IGNORECASE),
    re.compile(r"^RASCUNHO$", re.IGNORECASE),
    re.compile(r"^Realiza[çc][ãa]o$", re.IGNORECASE),
    re.compile(r"^.*\bFGV\s+Conhecimento\s*$", re.IGNORECASE),
    re.compile(r"^.*\bTipo\s+\d+\s*[–\-]\s*[A-Za-zÀ-ÿ]+\s*(?:[–\-]\s*P[áa]gina\s+\d+)?\s*$", re.IGNORECASE),
    re.compile(r"^\d{1,2}\s*/\s*\d{1,2}$"),
]

# Cabecalhos de bloco no gabarito (ex.: "Analista ... - TIPO 1 - MANHÃ")
KEY_SECTION_HEADER_RE = re.compile(
    r"TIPO\s*(\d+)\s*(?:[–\-]\s*(MANH[ÃA]|TARDE|NOITE))?",
    re.IGNORECASE,
)

# Pares de gabarito inline na mesma linha: "1 A", "01: B", "12 - ANULADA", "15 X", "20*"
KEY_PAIR_RE = re.compile(
    r"\b(\d{1,3})\s*(?:[:.\-)=][ \t]*|[ \t]+)(ANULAD[AO]|NULA|X|\*|[A-E])\b",
    re.IGNORECASE,
)


def _is_noise_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return True
    return any(rx.match(stripped) for rx in NOISE_LINE_RES)


def _extract_pages_lines(pdf_path: str | Path) -> list[tuple[int, list[str]]]:
    """Extrai linhas respeitando 1 ou 2 colunas via pdfplumber (MIT)."""
    pages_out: list[tuple[int, list[str]]] = []
    with pdfplumber.open(Path(pdf_path)) as pdf:
        for idx, page in enumerate(pdf.pages, start=1):
            width = float(page.width or 0)
            height = float(page.height or 0)
            if width <= 0 or height <= 0:
                continue

            words = page.extract_words(keep_blank_chars=False, use_text_flow=False)
            if not words:
                text = sanitize_exam_text(page.extract_text() or "")
                lines = [ln.strip() for ln in text.splitlines() if not _is_noise_line(ln)]
                pages_out.append((idx, lines))
                continue

            # Alguns cadernos começam as questões junto à borda superior.
            # Os cabeçalhos conhecidos são filtrados depois de reconstruir as linhas.
            body_words = [
                w for w in words if float(w["bottom"]) <= height - 38.0
            ]
            if not body_words:
                body_words = words

            # Detecta layout em 2 colunas analisando espacamento proximo ao centro
            mid_x = width / 2.0
            crossing_words = [
                w
                for w in body_words
                if float(w["x0"]) < mid_x - 10 and float(w["x1"]) > mid_x + 10
            ]
            left_words = [w for w in body_words if float(w["x1"]) <= mid_x + 6]
            right_words = [w for w in body_words if float(w["x0"]) >= mid_x - 6]

            is_two_col = (
                len(left_words) >= 15
                and len(right_words) >= 15
                and len(crossing_words) <= max(4, int(len(body_words) * 0.05))
            )

            ordered_segments: list[list[dict[str, Any]]]
            if is_two_col:
                # Mantem apenas palavras do lado esquerdo e depois do direito
                ordered_segments = [left_words, right_words]
            else:
                ordered_segments = [body_words]

            page_lines: list[str] = []
            for seg in ordered_segments:
                # Uma diferença pequena de altura não deve separar o número do enunciado
                # só porque as palavras caíram em lados opostos da fronteira de um múltiplo de 4.
                rows: list[list[dict[str, Any]]] = []
                for word in sorted(seg, key=lambda item: float(item["top"])):
                    if rows and float(word["top"]) - float(rows[-1][0]["top"]) <= 3:
                        rows[-1].append(word)
                    else:
                        rows.append([word])
                for row in rows:
                    raw_line = " ".join(
                        w["text"] for w in sorted(row, key=lambda item: float(item["x0"]))
                    ).strip()
                    line = sanitize_exam_text(raw_line)
                    if line and not _is_noise_line(line):
                        page_lines.append(line)

            pages_out.append((idx, page_lines))
    return pages_out


def extract_mc_exam_from_pages(
    pages_lines: list[tuple[int, list[str]]],
    board_id: str,
    expected_questions: int = 0,
    flag_all_for_review: bool = False,
) -> ExamExtractionResult:
    """Parser deterministico de questoes de multipla escolha (A-E) e materiais compartilhados."""
    result = ExamExtractionResult(board=board_id, evaluation_mode="SINGLE_CHOICE")
    seen_numbers: set[int] = set()
    duplicated: list[int] = []
    review_required: set[int] = set()

    # Ignora capa inicial (paginas sem nenhuma alternativa "(A)"/"A)" antes da primeira questao real)
    # e paginas finais de rascunho/logo.
    first_content_idx = 0
    for idx, (_, lines) in enumerate(pages_lines):
        alt_hits = sum(1 for ln in lines if ALT_START_RE.match(ln.strip()))
        if alt_hits >= 3:
            first_content_idx = idx
            break
    content_pages = pages_lines[first_content_idx:] if pages_lines else []

    current_q_num: int | None = None
    current_q_pages: list[int] = []
    current_stem_parts: list[str] = []
    current_alts: list[tuple[str, str]] = []
    current_alt_letter: str | None = None
    current_alt_parts: list[str] = []
    current_material_refs: list[str] = []

    active_material_id: str | None = None
    in_material = False
    material_parts: list[str] = []
    material_pages: list[int] = []
    material_type = "TEXT"

    def flush_material() -> None:
        nonlocal active_material_id, in_material, material_parts, material_pages
        content = " ".join(material_parts).strip()
        if content:
            mat_id = f"M{len(result.materials) + 1:03d}"
            result.materials.append(
                ExtractedMaterial(
                    id=mat_id,
                    type=material_type,
                    content=content,
                    document_ref="D1",
                    pages=sorted(set(material_pages)),
                )
            )
            active_material_id = mat_id
        in_material = False
        material_parts = []
        material_pages = []

    def flush_alt() -> None:
        nonlocal current_alt_letter, current_alt_parts
        if current_alt_letter is not None:
            text = " ".join(current_alt_parts).strip()
            current_alts.append((current_alt_letter, text))
            current_alt_letter = None
            current_alt_parts = []

    def flush_question() -> None:
        nonlocal current_q_num, current_q_pages, current_stem_parts, current_alts, current_material_refs
        if current_q_num is None:
            return
        flush_alt()
        stem = " ".join(current_stem_parts).strip() or f"Questão {current_q_num}"
        if current_q_num in seen_numbers:
            if current_q_num not in duplicated:
                duplicated.append(current_q_num)
        seen_numbers.add(current_q_num)

        alts = current_alts if current_alts else None
        artifacts: list[str] = []
        if not alts or len(alts) < 4:
            artifacts.append("MISSING_ALTERNATIVES")
            review_required.add(current_q_num)
        if flag_all_for_review:
            review_required.add(current_q_num)

        result.questions[current_q_num] = ExtractedQuestion(
            number=current_q_num,
            statement=stem,
            pages=sorted(set(current_q_pages)),
            material_refs=list(current_material_refs),
            artifacts=artifacts,
            question_type="SINGLE_CHOICE",
            alternatives=alts,
        )
        current_q_num = None
        current_q_pages = []
        current_stem_parts = []
        current_alts = []
        current_material_refs = []

    # Rastreia o ultimo numero de questao valido confirmado para evitar confundir listas "1. ... 2. ... 3. ..."
    # dentro do enunciado (ex.: Q51 da FGV APO) com inicio de nova questao!
    last_confirmed_q = 0

    for page_num, lines in content_pages:
        for line_idx, raw_line in enumerate(lines):
            stripped_raw = raw_line.strip()
            if _is_noise_line(stripped_raw):
                continue

            sub_lines = _split_inline_alternatives(
                stripped_raw,
                in_active_question=(current_q_num is not None and not in_material),
            )
            for line in sub_lines:
                line = line.strip()
                if not line or _is_noise_line(line):
                    continue

                # Detecta inicio de texto compartilhado / instrucoes
                if MATERIAL_HEADER_RE.match(line):
                    # Somente abre material se nao estiver no meio de uma questao sem alternativas
                    if current_q_num is None or len(current_alts) >= 3 or current_alt_letter is not None:
                        flush_question()
                        if in_material:
                            flush_material()
                        in_material = True
                        material_type = (
                            "INSTRUCTION" if line.upper().startswith("INSTRU") else "TEXT"
                        )
                        material_parts = [line]
                        material_pages = [page_num]
                        continue

                # Caso A: Numero isolado na linha (ex.: "1", "2", ..., "65") — padrao oficial FGV
                bm = BARE_QUESTION_NUM_RE.match(line)
                if bm:
                    q_num = int(bm.group(1))
                    # Aceita se for o primeiro item (1) ou sequencial (last_confirmed_q + 1 .. +3)
                    is_expected_next = (
                        (last_confirmed_q == 0 and q_num == 1)
                        or (last_confirmed_q > 0 and last_confirmed_q < q_num <= last_confirmed_q + 3)
                    )
                    # Nunca corta uma questao no meio antes de ler pelo menos a alternativa A/B (a menos que seja Q+1 exato apos D/E)
                    current_has_alts = current_q_num is None or len(current_alts) >= 3 or current_alt_letter in ("D", "E")
                    next_line = next(
                        (probe.strip() for probe in lines[line_idx + 1 :] if probe.strip()), ""
                    )
                    if (
                        1 <= q_num <= 300
                        and is_expected_next
                        and current_has_alts
                        and (not line.endswith(".") or bool(NO_DOT_CAPITAL_START_RE.match(next_line)))
                    ):
                        if in_material:
                            flush_material()
                        flush_question()
                        current_q_num = q_num
                        last_confirmed_q = q_num
                        current_q_pages = [page_num]
                        current_stem_parts = []
                        current_material_refs = (
                            [active_material_id] if active_material_id and material_type == "TEXT" else []
                        )
                        continue

                # Caso B: "QUESTAO N", "N. texto", "N) texto", "N - texto" ou "30 Com relação..." (sem ponto)
                qm = QUESTION_START_RE.match(line)
                if qm:
                    num_str = qm.group(1) or qm.group(2) or qm.group(3)
                    rest = (qm.group(4) or "").strip()
                    q_num = int(num_str)
                    has_explicit_prefix = bool(qm.group(1))
                    is_bare_inline = bool(qm.group(3))
                    starts_capital = bool(NO_DOT_CAPITAL_START_RE.match(rest))
                    is_date_or_range = bool(DATE_OR_RANGE_RE.match(rest))
                    has_nearby_alts = (
                        last_confirmed_q == 0
                        and sum(
                            1
                            for probe in lines[line_idx + 1 : line_idx + 12]
                            if ALT_START_RE.match(probe.strip())
                        )
                        >= 2
                    )
                    is_expected_next = (
                        has_explicit_prefix
                        or (last_confirmed_q == 0 and (1 <= q_num <= 5 or has_nearby_alts))
                        or (last_confirmed_q > 0 and last_confirmed_q < q_num <= last_confirmed_q + 5)
                    )
                    current_ready = (
                        current_q_num is None
                        or has_explicit_prefix
                        or len(current_alts) >= 3
                        or current_alt_letter in ("D", "E")
                        or (is_bare_inline and starts_capital and last_confirmed_q > 0 and q_num == last_confirmed_q + 1)
                    )
                    min_rest_len = 8 if is_bare_inline else 4
                    if (
                        1 <= q_num <= 300
                        and not is_date_or_range
                        and (not is_bare_inline or starts_capital)
                        and (has_explicit_prefix or len(rest) >= min_rest_len)
                        and is_expected_next
                        and current_ready
                    ):
                        if in_material:
                            flush_material()
                        flush_question()
                        current_q_num = q_num
                        last_confirmed_q = q_num
                        current_q_pages = [page_num]
                        current_stem_parts = [rest] if rest else []
                        current_material_refs = (
                            [active_material_id] if active_material_id and material_type == "TEXT" else []
                        )
                        continue

                if in_material:
                    material_parts.append(line)
                    material_pages.append(page_num)
                    continue

                if current_q_num is not None:
                    am = ALT_START_RE.match(line)
                    if am:
                        letter = (am.group(1) or am.group(2)).upper()
                        alt_text = am.group(3).strip()
                        existing_letters = {lbl for lbl, _ in current_alts}
                        if letter not in existing_letters and letter != current_alt_letter:
                            flush_alt()
                            current_alt_letter = letter
                            current_alt_parts = [alt_text]
                            current_q_pages.append(page_num)
                            continue

                    amo = ALT_MARKER_ONLY_RE.match(line)
                    if amo:
                        letter = (amo.group(1) or amo.group(2)).upper()
                        existing_letters = {lbl for lbl, _ in current_alts}
                        if letter not in existing_letters and letter != current_alt_letter:
                            flush_alt()
                            current_alt_letter = letter
                            current_alt_parts = []
                            current_q_pages.append(page_num)
                            continue

                    if current_alt_letter is not None:
                        current_alt_parts.append(line)
                    else:
                        current_stem_parts.append(line)
                    current_q_pages.append(page_num)

    if in_material:
        flush_material()
    flush_question()

    # Detecta padrao modal da prova (4 vs 5 alternativas) e sinaliza lacunas como [A, B, C, E]
    five_alt_count = sum(
        1
        for q in result.questions.values()
        if q.alternatives and any(lbl.strip().upper() == "E" for lbl, _ in q.alternatives)
    )
    expected_alt_count = 5 if five_alt_count >= max(1, len(result.questions) // 3) else 4
    missing_alt_details: list[dict[str, Any]] = []

    for q_num, q in sorted(result.questions.items()):
        if q.alternatives:
            q.alternatives.sort(
                key=lambda pair: (
                    _CANONICAL_MC_LETTERS.index(pair[0].strip().upper())
                    if pair[0].strip().upper() in _CANONICAL_MC_LETTERS
                    else 99
                )
            )
        missing_letters = _find_missing_alternative_letters(
            q.alternatives, expected_count=expected_alt_count
        )
        present_letters = [lbl.strip().upper() for lbl, _ in (q.alternatives or [])]
        has_gap = len(missing_letters) > 0 and (
            len(present_letters) < expected_alt_count
            or ("E" in present_letters and len(present_letters) < 5)
        )
        if has_gap:
            if "MISSING_ALTERNATIVES" not in q.artifacts:
                q.artifacts.append("MISSING_ALTERNATIVES")
            review_required.add(q_num)
            missing_alt_details.append(
                {
                    "n": q_num,
                    "present": present_letters,
                    "missing": missing_letters,
                }
            )

    linker_stats = link_and_rescue_materials(result)

    target_expected = expected_questions if expected_questions > 0 else len(result.questions)
    if target_expected > 0:
        for n in range(1, target_expected + 1):
            if n not in result.questions:
                result.missing_numbers.append(n)

    result.duplicated_numbers = sorted(duplicated)
    result.review_required = sorted(review_required)
    result.diagnostics = {
        "board": board_id,
        "evaluation_mode": "SINGLE_CHOICE",
        "extracted_count": len(result.questions),
        "materials_count": len(result.materials),
        "material_linker": linker_stats,
        "review_required_count": len(result.review_required),
        "expected_alternatives_count": expected_alt_count,
        "missing_alternative_questions": missing_alt_details,
    }
    return result


MULTILINE_KEY_PAIR_RE = re.compile(
    r"(?<!\d)(\d{1,3})\s*[-–:\.)]\s*\n?\s*([A-E]|Anul\w*|Nul[ao]|X|\*)(?!\w)",
    re.IGNORECASE,
)
INVERTED_KEY_PAIR_RE = re.compile(
    r"(?<![A-Za-zÀ-ÿ])([A-E])\s*\n\s*(\d{1,3})\s*[-–:\.)]",
)
BOOKLET_HEADER_RE = re.compile(
    r"(?i)\b(GABARITO\s*\d+(?:\s*[-–:]\s*[A-ZÀ-Ú]+)?|PROVA\s+(?:BRANCA|AMARELA|VERDE|AZUL|ROSA|CINZA|LARANJA|ALGA)|CADERNO\s+(?:BRANCO|AMARELO|VERDE|AZUL|ROSA|CINZA|LARANJA|ALGA|[A-Z0-9]{1,8})|TIPO\s+\d+)\b"
)
_BOOKLET_COLOR_WORDS = ("branc", "amarel", "verd", "azul", "ros", "cinz", "laranj", "alg")


def _normalize_ascii(raw: str) -> str:
    nfkd = unicodedata.normalize("NFKD", raw or "")
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower().strip()


def _normalize_key_answer_token(raw: str) -> str | None:
    tok = (raw or "").strip().upper()
    if tok.startswith("ANUL") or tok in ("NULA", "NULO", "X", "*"):
        return "ANULADA"
    if tok in {"A", "B", "C", "D", "E"}:
        return tok
    return None


def _clean_detected_booklet_name(raw: str) -> str:
    cleaned = re.sub(r"\s+", " ", (raw or "").strip(" -–:.,;|"))
    cleaned = re.sub(r"\s*[-–]\s*", " - ", cleaned)
    return cleaned.upper()


def match_preferred_booklet(
    booklet_names: list[str],
    preferred_booklet: str | None,
) -> str | None:
    """Seleciona o caderno mais compativel com `preferred_booklet` (cor + numero)."""
    if not booklet_names:
        return None
    if not preferred_booklet or not preferred_booklet.strip():
        return booklet_names[0]

    pref_norm = _normalize_ascii(preferred_booklet)
    pref_colors = {c for c in _BOOKLET_COLOR_WORDS if c in pref_norm}
    pref_nums = set(re.findall(r"(?:gabarito|tipo|caderno)\s*(\d+)", pref_norm))

    best_name = booklet_names[0]
    best_score = -1
    for name in booklet_names:
        name_norm = _normalize_ascii(name)
        score = 0
        if pref_colors and any(c in name_norm for c in pref_colors):
            score += 4
        name_nums = set(re.findall(r"(?:gabarito|tipo|caderno)\s*(\d+)", name_norm))
        if pref_nums and (pref_nums & name_nums):
            score += 3
        if not name_nums and pref_nums:
            loose = set(re.findall(r"\b(\d+)\b", name_norm))
            if pref_nums & loose:
                score += 1
        if pref_norm in name_norm or name_norm in pref_norm:
            score += 2
        if score > best_score:
            best_score = score
            best_name = name
    return best_name


def _parse_single_booklet_items(text: str) -> dict[int, str]:
    """Extrai pares {n: 'A'..'E'|'ANULADA'} de um bloco/coluna de um unico caderno."""
    items: dict[int, str] = {}

    # 1) Matriz tabular de 2 linhas ("1 2 3 4 5" / "A C D B E")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    i = 0
    while i + 1 < len(lines):
        tokens_num = lines[i].split()
        tokens_val = lines[i + 1].split()
        if (
            len(tokens_num) >= 2
            and all(t.isdigit() for t in tokens_num)
            and len(tokens_val) >= len(tokens_num)
            and all(_normalize_key_answer_token(t) is not None for t in tokens_val[: len(tokens_num)])
        ):
            for num_tok, val_tok in zip(tokens_num, tokens_val):
                n = int(num_tok)
                norm = _normalize_key_answer_token(val_tok)
                if 1 <= n <= 300 and norm and n not in items:
                    items[n] = norm
            i += 2
            continue
        i += 1

    # 2) Pares com ou sem quebra de linha ("36-\nB", "37-\nAnul", "1 - B", "01: C", "20 X")
    for m in MULTILINE_KEY_PAIR_RE.finditer(text):
        n = int(m.group(1))
        if not (1 <= n <= 300) or n in items:
            continue
        norm = _normalize_key_answer_token(m.group(2))
        if norm:
            items[n] = norm

    # 3) Pares inline sem delimitador ("1 A 2 B")
    for m in KEY_PAIR_RE.finditer(text):
        n = int(m.group(1))
        if not (1 <= n <= 300) or n in items:
            continue
        norm = _normalize_key_answer_token(m.group(2))
        if norm:
            items[n] = norm

    # 4) Caso invertido raro de OCR dentro da coluna ("B\n25-")
    for m in INVERTED_KEY_PAIR_RE.finditer(text):
        n = int(m.group(2))
        if not (1 <= n <= 300) or n in items:
            continue
        norm = _normalize_key_answer_token(m.group(1))
        if norm:
            items[n] = norm

    # 5) Linhas isoladas sem hifen dentro de coluna ja segmentada (ex.: OCR suprimiu "-" na borda: "7 D", "37 Anul")
    bare_line_re = re.compile(r"^\s*0?(\d{1,3})\s+([A-E]|Anul\w*|Nul[ao]|X|\*)\s*$", re.IGNORECASE)
    for ln in lines:
        bm = bare_line_re.match(ln)
        if not bm:
            continue
        n = int(bm.group(1))
        if not (1 <= n <= 300) or n in items:
            continue
        norm = _normalize_key_answer_token(bm.group(2))
        if norm:
            items[n] = norm

    return items


def _detect_column_headers_from_words(
    words: list[dict[str, Any]],
) -> list[tuple[float, float, float, str]]:
    """Detecta cabecalhos de caderno em posicoes horizontais distintas a partir de palavras com coordenadas."""
    if not words:
        return []

    heights = [
        max(1.0, float(w.get("bottom", float(w["top"]) + 8.0)) - float(w["top"]))
        for w in words
    ]
    median_h = sorted(heights)[len(heights) // 2] if heights else 8.0
    row_tol = max(4.0, min(16.0, median_h * 0.9))
    seg_gap = max(22.0, median_h * 2.8)
    min_distinct_gap = max(45.0, median_h * 5.0)

    rows: list[list[dict[str, Any]]] = []
    for w in sorted(words, key=lambda item: (float(item["top"]), float(item["x0"]))):
        top = float(w["top"])
        placed = False
        for row in rows:
            if abs(float(row[0]["top"]) - top) <= row_tol:
                row.append(w)
                placed = True
                break
        if not placed:
            rows.append([w])

    headers: list[tuple[float, float, float, str]] = []
    for row in rows:
        row_sorted = sorted(row, key=lambda item: float(item["x0"]))
        segments: list[list[dict[str, Any]]] = []
        for w in row_sorted:
            if not segments:
                segments.append([w])
                continue
            prev_x1 = float(segments[-1][-1]["x1"])
            if float(w["x0"]) - prev_x1 <= seg_gap:
                segments[-1].append(w)
            else:
                segments.append([w])

        row_headers: list[tuple[float, float, float, str]] = []
        for seg in segments:
            seg_text = " ".join(str(w["text"]) for w in seg)
            hm = BOOKLET_HEADER_RE.search(seg_text)
            if hm:
                name = _clean_detected_booklet_name(hm.group(1))
                x0 = float(seg[0]["x0"])
                x1 = float(seg[-1]["x1"])
                top = min(float(w["top"]) for w in seg)
                row_headers.append((x0, x1, top, name))

        if len(row_headers) >= 2:
            distinct: list[tuple[float, float, float, str]] = []
            for h in sorted(row_headers, key=lambda item: item[0]):
                if not distinct or (h[0] - distinct[-1][0]) >= min_distinct_gap:
                    distinct.append(h)
            if len(distinct) >= 2:
                headers = distinct
                break

    return headers


def _reconstruct_column_text_from_words(col_words: list[dict[str, Any]]) -> str:
    """Reconstroi linhas dentro de uma coluna respeitando sub-colunas internas e quebras N-\\nLETRA."""
    if not col_words:
        return ""

    heights = [
        max(1.0, float(w.get("bottom", float(w["top"]) + 8.0)) - float(w["top"]))
        for w in col_words
    ]
    median_h = sorted(heights)[len(heights) // 2] if heights else 8.0
    row_tol = max(3.5, min(12.0, median_h * 0.55))

    rows: list[list[dict[str, Any]]] = []
    for w in sorted(col_words, key=lambda item: (float(item["top"]), float(item["x0"]))):
        top = float(w["top"])
        placed = False
        for row in rows:
            if abs(float(row[0]["top"]) - top) <= row_tol:
                row.append(w)
                placed = True
                break
        if not placed:
            rows.append([w])

    lines: list[str] = []
    for row in rows:
        ordered = sorted(row, key=lambda item: float(item["x0"]))
        line_text = sanitize_exam_text(" ".join(str(w["text"]) for w in ordered))
        if line_text:
            lines.append(line_text)
    return "\n".join(lines)


def _extract_booklets_from_text(text: str) -> dict[str, dict[int, str]]:
    """Fallback textual: divide em secoes por cabecalho de caderno/gabarito."""
    matches = list(BOOKLET_HEADER_RE.finditer(text))
    if len(matches) < 2:
        single = _parse_single_booklet_items(text)
        return {"DEFAULT": single} if single else {}

    booklets: dict[str, dict[int, str]] = {}
    for idx, m in enumerate(matches):
        name = _clean_detected_booklet_name(m.group(1))
        start = m.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        chunk = text[start:end]
        parsed = _parse_single_booklet_items(chunk)
        if parsed:
            existing = booklets.get(name, {})
            for n, ans in parsed.items():
                existing.setdefault(n, ans)
            booklets[name] = existing
    return booklets


def _build_booklet_debug(
    booklets_map: dict[str, dict[int, str]],
    headers_debug: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    previews: dict[str, Any] = {}
    for name, bmap in booklets_map.items():
        ordered = [{"n": n, "answer": ans} for n, ans in sorted(bmap.items())]
        previews[name] = {
            "count": len(ordered),
            "first_5": ordered[:5],
            "last_5": ordered[-5:] if len(ordered) > 5 else ordered,
        }
    return {
        "headers": headers_debug or [],
        "previews": previews,
    }


def _build_key_result_from_booklets(
    booklets_map: dict[str, dict[int, str]],
    *,
    board_id: str,
    expected_questions: int,
    version_type: str,
    preferred_booklet: str | None,
    headers_debug: list[dict[str, Any]] | None = None,
) -> KeyExtractionResult:
    result = KeyExtractionResult(board=board_id, evaluation_mode="SINGLE_CHOICE")
    norm_status = (
        "VALID" if version_type.upper() not in ("PROVISIONAL", "PRELIMINARY") else "PROVISIONAL"
    )
    names = list(booklets_map.keys())
    selected = match_preferred_booklet(names, preferred_booklet)

    detected_payload: dict[str, list[dict[str, Any]]] = {
        name: [{"n": n, "answer": ans} for n, ans in sorted(bmap.items())]
        for name, bmap in booklets_map.items()
    }

    chosen_items = booklets_map.get(selected, {}) if selected else {}
    for n, ans in sorted(chosen_items.items()):
        if ans == "ANULADA":
            result.answers[n] = {"status": "VOID", "value": None}
            result.void_numbers.append(n)
        else:
            result.answers[n] = {"status": norm_status, "value": ans}

    result.void_numbers = sorted(result.void_numbers)
    target = (
        expected_questions
        if expected_questions > 0
        else (max(result.answers.keys()) if result.answers else 0)
    )
    if target > 0:
        result.missing_numbers = [n for n in range(1, target + 1) if n not in result.answers]

    booklet_debug = _build_booklet_debug(booklets_map, headers_debug=headers_debug)
    logger.info(
        "[ConcursoAnalytics][extract_key] board=%s preferred=%r selected=%r booklet_debug=%s",
        board_id,
        preferred_booklet,
        selected,
        booklet_debug,
    )

    result.diagnostics = {
        "board": board_id,
        "evaluation_mode": "SINGLE_CHOICE",
        "extracted_count": len(result.answers),
        "void_count": len(result.void_numbers),
        "detected_booklets": detected_payload,
        "selected_booklet": selected,
        "booklet_debug": booklet_debug,
    }
    return result


def extract_multi_booklet_keys_from_words(
    pages_words: list[list[dict[str, Any]]],
    board_id: str,
    expected_questions: int = 0,
    version_type: str = "FINAL",
    preferred_booklet: str | None = None,
) -> KeyExtractionResult:
    """Segmenta gabaritos multi-caderno estritamente pelo centro horizontal (x0..x1) de cada cabecalho."""
    booklets_map: dict[str, dict[int, str]] = {}
    headers_debug: list[dict[str, Any]] = []
    fallback_texts: list[str] = []

    for page_idx, raw_words in enumerate(pages_words, start=1):
        clean_words: list[dict[str, Any]] = []
        for w in raw_words:
            txt = sanitize_exam_text(str(w.get("text") or ""))
            if not txt:
                continue
            clean_words.append(
                {
                    "text": txt,
                    "x0": float(w["x0"]),
                    "x1": float(w["x1"]),
                    "top": float(w["top"]),
                    "bottom": float(w.get("bottom", float(w["top"]) + 8.0)),
                }
            )

        headers = _detect_column_headers_from_words(clean_words)
        if len(headers) >= 2:
            max_x = max((w["x1"] for w in clean_words), default=600.0)
            y_start = min(h[2] for h in headers) - 2.0
            bands: list[tuple[float, float, str]] = []
            for idx, (x0, x1, _top, name) in enumerate(headers):
                band_start = 0.0 if idx == 0 else (headers[idx - 1][1] + x0) / 2.0
                band_end = (max_x + 50.0) if idx + 1 == len(headers) else (x1 + headers[idx + 1][0]) / 2.0
                bands.append((band_start, band_end, name))
                headers_debug.append(
                    {
                        "page": page_idx,
                        "name": name,
                        "x0": round(x0, 1),
                        "x1": round(x1, 1),
                        "band_start": round(band_start, 1),
                        "band_end": round(band_end, 1),
                    }
                )

            for band_start, band_end, name in bands:
                col_words = [
                    w
                    for w in clean_words
                    if float(w["top"]) >= y_start
                    and band_start <= ((float(w["x0"]) + float(w["x1"])) / 2.0) < band_end
                ]
                band_text = _reconstruct_column_text_from_words(col_words)
                parsed = _parse_single_booklet_items(band_text)
                if parsed:
                    existing = booklets_map.get(name, {})
                    for n, ans in parsed.items():
                        existing.setdefault(n, ans)
                    booklets_map[name] = existing
        else:
            fallback_texts.append(_reconstruct_column_text_from_words(clean_words))

    if booklets_map:
        return _build_key_result_from_booklets(
            booklets_map,
            board_id=board_id,
            expected_questions=expected_questions,
            version_type=version_type,
            preferred_booklet=preferred_booklet,
            headers_debug=headers_debug,
        )

    return extract_multi_booklet_keys_from_text(
        "\n".join(fallback_texts),
        board_id=board_id,
        expected_questions=expected_questions,
        version_type=version_type,
        preferred_booklet=preferred_booklet,
    )


def extract_multi_booklet_keys_from_text(
    text: str,
    board_id: str,
    expected_questions: int = 0,
    version_type: str = "FINAL",
    preferred_booklet: str | None = None,
) -> KeyExtractionResult:
    booklets_map = _extract_booklets_from_text(text)
    if len(booklets_map) <= 1 and "DEFAULT" in booklets_map:
        return extract_mc_key_from_text(
            text,
            board_id=board_id,
            expected_questions=expected_questions,
            version_type=version_type,
        )
    if not booklets_map:
        return extract_mc_key_from_text(
            text,
            board_id=board_id,
            expected_questions=expected_questions,
            version_type=version_type,
        )
    return _build_key_result_from_booklets(
        booklets_map,
        board_id=board_id,
        expected_questions=expected_questions,
        version_type=version_type,
        preferred_booklet=preferred_booklet,
    )


def _extract_mc_keys_from_tables(
    tables: list[list[list[str | None]]],
) -> dict[int, str]:
    """Extrai pares (n, 'A'..'E'|'ANULADA') de tabelas estruturadas quando nao ha multi-caderno."""
    items: dict[int, str] = {}
    for table in tables or []:
        if not table:
            continue
        cleaned_rows = [
            [(cell or "").strip() for cell in row]
            for row in table
            if row and any((c or "").strip() for c in row)
        ]
        # 1) Linhas horizontais pareadas: [1, 2, 3] / [A, B, ANULADA]
        idx = 0
        while idx + 1 < len(cleaned_rows):
            row_a = cleaned_rows[idx]
            row_b = cleaned_rows[idx + 1]
            num_positions = [
                (col_i, int(val))
                for col_i, val in enumerate(row_a)
                if val.isdigit() and 1 <= int(val) <= 300
            ]
            if len(num_positions) >= 2:
                pairs: list[tuple[int, str]] = []
                for col_i, q_num in num_positions:
                    if col_i < len(row_b):
                        norm = _normalize_key_answer_token(row_b[col_i])
                        if norm is not None:
                            pairs.append((q_num, norm))
                if len(pairs) >= max(2, int(len(num_positions) * 0.5)):
                    for q_num, norm in pairs:
                        items.setdefault(q_num, norm)
                    idx += 2
                    continue
            idx += 1

        # 2) Linhas verticais: [num, val, ...]
        for row in cleaned_rows:
            c = 0
            while c + 1 < len(row):
                if row[c].isdigit():
                    q_num = int(row[c])
                    norm = _normalize_key_answer_token(row[c + 1])
                    if 1 <= q_num <= 300 and norm is not None:
                        items.setdefault(q_num, norm)
                        c += 2
                        continue
                c += 1
    return items


def extract_multi_booklet_keys_from_pdf(
    pdf_path: str | Path,
    board_id: str,
    expected_questions: int = 0,
    version_type: str = "FINAL",
    preferred_booklet: str | None = None,
) -> KeyExtractionResult:
    """Extrai palavras via pdfplumber (filtrando cid:X) e segmenta gabaritos multi-caderno por faixa horizontal."""
    pages_words: list[list[dict[str, Any]]] = []
    with pdfplumber.open(Path(pdf_path)) as pdf:
        for page in pdf.pages:
            raw_words = page.extract_words(use_text_flow=False, keep_blank_chars=False) or []
            pages_words.append(
                [
                    {
                        "text": str(w["text"]),
                        "x0": float(w["x0"]),
                        "x1": float(w["x1"]),
                        "top": float(w["top"]),
                        "bottom": float(w.get("bottom", float(w["top"]) + 8.0)),
                    }
                    for w in raw_words
                ]
            )

    res = extract_multi_booklet_keys_from_words(
        pages_words,
        board_id=board_id,
        expected_questions=expected_questions,
        version_type=version_type,
        preferred_booklet=preferred_booklet,
    )

    # Complemento seguro via extract_tables() SOMENTE quando nao houver multiplos cadernos detectados
    # (preservando intacta a segmentacao horizontal validada do IBGE 2010 multi-caderno!)
    detected_booklets = res.diagnostics.get("detected_booklets") or {}
    if len(detected_booklets) < 2 and (len(res.answers) == 0 or res.missing_numbers):
        norm_status = (
            "VALID" if version_type.upper() not in ("PROVISIONAL", "PRELIMINARY") else "PROVISIONAL"
        )
        added = 0
        with pdfplumber.open(Path(pdf_path)) as pdf:
            for page in pdf.pages:
                try:
                    tables = page.extract_tables() or []
                except Exception:
                    tables = []
                if not tables:
                    continue
                table_items = _extract_mc_keys_from_tables(tables)
                for n, ans in table_items.items():
                    if n not in res.answers:
                        if ans == "ANULADA":
                            res.answers[n] = {"status": "VOID", "value": None}
                            if n not in res.void_numbers:
                                res.void_numbers.append(n)
                        else:
                            res.answers[n] = {"status": norm_status, "value": ans}
                        added += 1
        if added > 0:
            res.void_numbers = sorted(res.void_numbers)
            target = (
                expected_questions
                if expected_questions > 0
                else (max(res.answers.keys()) if res.answers else 0)
            )
            res.missing_numbers = (
                [n for n in range(1, target + 1) if n not in res.answers] if target > 0 else []
            )
            res.diagnostics["tables_added"] = added
            res.diagnostics["extracted_count"] = len(res.answers)

    return res


def _isolate_first_key_block(text: str, preferred_type: str = "1") -> str:
    """Quando o PDF tem varios cadernos (TIPO 1..4, MANHA/TARDE), seleciona o primeiro bloco TIPO 1."""
    lines = text.splitlines()
    blocks: list[tuple[str, str, list[str]]] = []
    cur_type = ""
    cur_shift = ""
    cur_lines: list[str] = []

    for ln in lines:
        m = KEY_SECTION_HEADER_RE.search(ln)
        if m:
            if cur_lines and cur_type:
                blocks.append((cur_type, cur_shift, cur_lines))
            cur_type = m.group(1)
            cur_shift = (m.group(2) or "").upper()
            cur_lines = []
        else:
            cur_lines.append(ln)
    if cur_lines and cur_type:
        blocks.append((cur_type, cur_shift, cur_lines))

    if not blocks:
        return text

    # Prioriza TIPO <preferred_type> + MANHA; senao primeiro TIPO <preferred_type>; senao primeiro bloco
    for t, s, bl in blocks:
        if t == preferred_type and "MANH" in s:
            return "\n".join(bl)
    for t, _, bl in blocks:
        if t == preferred_type:
            return "\n".join(bl)
    return "\n".join(blocks[0][2])


def extract_mc_key_from_text(
    text: str,
    board_id: str,
    expected_questions: int = 0,
    version_type: str = "FINAL",
    preferred_type: str = "1",
) -> KeyExtractionResult:
    """Extrai gabarito de multipla escolha (A-E / ANULADA / X / *) em formato tabular ou inline."""
    result = KeyExtractionResult(board=board_id, evaluation_mode="SINGLE_CHOICE")
    norm_status = (
        "VALID" if version_type.upper() not in ("PROVISIONAL", "PRELIMINARY") else "PROVISIONAL"
    )
    duplicated: list[int] = []

    scoped_text = _isolate_first_key_block(text, preferred_type=preferred_type)

    # 1) Tenta formato tabular (2 linhas: "1 2 3 4 5" / "A C D B E", com X/*/ANULADA)
    lines = [ln.strip() for ln in scoped_text.splitlines() if ln.strip()]
    i = 0
    while i + 1 < len(lines):
        tokens_num = lines[i].split()
        tokens_val = lines[i + 1].split()
        if (
            len(tokens_num) >= 2
            and all(t.isdigit() for t in tokens_num)
            and len(tokens_val) >= len(tokens_num)
            and all(
                t.upper() in {"A", "B", "C", "D", "E", "X", "*"}
                or t.upper().startswith("ANULAD")
                for t in tokens_val[: len(tokens_num)]
            )
        ):
            for num_tok, val_tok in zip(tokens_num, tokens_val):
                n = int(num_tok)
                v = val_tok.upper()
                if n in result.answers and n not in duplicated:
                    duplicated.append(n)
                if v.startswith("ANULAD") or v in ("X", "*"):
                    result.answers[n] = {"status": "VOID", "value": None}
                    if n not in result.void_numbers:
                        result.void_numbers.append(n)
                else:
                    result.answers[n] = {"status": norm_status, "value": v}
            i += 2
            continue
        i += 1

    # 2) Tambem captura pares inline / multiplas colunas verticais ("1 A 2 B", "01: C", "15 ANULADA", "20 X")
    #    complementando caso haja linhas que nao casaram com a matriz de 2 linhas.
    for m in KEY_PAIR_RE.finditer(scoped_text):
        n = int(m.group(1))
        if n <= 0 or n > 300 or n in result.answers:
            continue
        raw_val = m.group(2).upper()
        if raw_val.startswith("ANULAD") or raw_val in ("NULA", "X", "*"):
            result.answers[n] = {"status": "VOID", "value": None}
            if n not in result.void_numbers:
                result.void_numbers.append(n)
        else:
            result.answers[n] = {"status": norm_status, "value": raw_val}

    result.void_numbers = sorted(result.void_numbers)
    result.duplicated_numbers = sorted(duplicated)
    target = (
        expected_questions
        if expected_questions > 0
        else (max(result.answers.keys()) if result.answers else 0)
    )
    if target > 0:
        result.missing_numbers = [n for n in range(1, target + 1) if n not in result.answers]
    result.diagnostics = {
        "board": board_id,
        "evaluation_mode": "SINGLE_CHOICE",
        "extracted_count": len(result.answers),
        "void_count": len(result.void_numbers),
    }
    return result


class _BaseMultipleChoiceExtractor(BoardExtractor):
    evaluation_mode = "SINGLE_CHOICE"
    _flag_all_for_review: bool = False

    def extract_exam(
        self,
        pdf_path: str | Path,
        expected_questions: int = 0,
    ) -> ExamExtractionResult:
        pages_lines = _extract_pages_lines(pdf_path)
        return extract_mc_exam_from_pages(
            pages_lines,
            board_id=self.board_id,
            expected_questions=expected_questions,
            flag_all_for_review=self._flag_all_for_review,
        )

    def extract_exam_from_text(
        self,
        clean_text: str,
        expected_questions: int = 0,
    ) -> ExamExtractionResult:
        """Extrai questões diretamente de texto puro sanitizado (ex.: fallback ParsedText)."""
        raw_pages = clean_text.split("\f") if "\f" in clean_text else [clean_text]
        pages_lines: list[tuple[int, list[str]]] = []
        for idx, page_txt in enumerate(raw_pages, start=1):
            sanitized = sanitize_exam_text(page_txt)
            lines = [ln.strip() for ln in sanitized.splitlines() if ln.strip() and not _is_noise_line(ln)]
            if lines:
                pages_lines.append((idx, lines))
        return extract_mc_exam_from_pages(
            pages_lines,
            board_id=self.board_id,
            expected_questions=expected_questions,
            flag_all_for_review=self._flag_all_for_review,
        )

    def extract_key(
        self,
        pdf_path: str | Path,
        expected_questions: int = 0,
        version_type: str = "FINAL",
        preferred_booklet: str | None = None,
    ) -> KeyExtractionResult:
        return extract_multi_booklet_keys_from_pdf(
            pdf_path,
            board_id=self.board_id,
            expected_questions=expected_questions,
            version_type=version_type,
            preferred_booklet=preferred_booklet,
        )


class FGVExtractor(_BaseMultipleChoiceExtractor):
    board_id = "FGV"

    def detect(self, pdf_text: str) -> float:
        upper = pdf_text.upper()
        score = 0.0
        if (
            "FUNDAÇÃO GETULIO VARGAS" in upper
            or "FUNDAÇÃO GETÚLIO VARGAS" in upper
            or "FUNDACAO GETULIO VARGAS" in upper
        ):
            score += 0.65
        if re.search(r"\bFGV\b", upper):
            score += 0.35
        if "FGV CONHECIMENTO" in upper:
            score += 0.2
        return min(1.0, score)


class FCCExtractor(_BaseMultipleChoiceExtractor):
    board_id = "FCC"

    def detect(self, pdf_text: str) -> float:
        upper = pdf_text.upper()
        score = 0.0
        if "FUNDAÇÃO CARLOS CHAGAS" in upper or "FUNDACAO CARLOS CHAGAS" in upper:
            score += 0.65
        if re.search(r"\bFCC\b", upper):
            score += 0.35
        return min(1.0, score)


class VUNESPExtractor(_BaseMultipleChoiceExtractor):
    board_id = "VUNESP"

    def detect(self, pdf_text: str) -> float:
        upper = pdf_text.upper()
        score = 0.0
        if (
            "FUNDAÇÃO VUNESP" in upper
            or "FUNDACAO VUNESP" in upper
            or "FUNDAÇÃO PARA O VESTIBULAR" in upper
        ):
            score += 0.65
        if re.search(r"\bVUNESP\b", upper):
            score += 0.35
        return min(1.0, score)


class CesgranrioExtractor(_BaseMultipleChoiceExtractor):
    board_id = "CESGRANRIO"

    def detect(self, pdf_text: str) -> float:
        upper = pdf_text.upper()
        score = 0.0
        if "FUNDAÇÃO CESGRANRIO" in upper or "FUNDACAO CESGRANRIO" in upper:
            score += 0.70
        elif re.search(r"\bCESGRANRIO\b", upper):
            score += 0.65
        if len(re.findall(r"(?m)^\s*\([A-E]\)\s+", pdf_text)) >= 4:
            score += 0.20
        return min(1.0, score)


class GenericMultipleChoiceExtractor(_BaseMultipleChoiceExtractor):
    board_id = "GENERIC_MC"
    _flag_all_for_review = True

    def detect(self, pdf_text: str) -> float:
        matches = len(
            re.findall(
                r"(?m)^\s*(?:\([A-Ea-e]\)|[A-Ea-e](?:\s*[).:]|\s*-\s+))\s+",
                pdf_text,
            )
        )
        if matches >= 8:
            return 0.45
        if matches >= 4:
            return 0.25
        return 0.0
