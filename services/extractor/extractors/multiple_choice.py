"""Extratores deterministicos de multipla escolha (FGV, FCC, VUNESP e generico) usando pdfplumber."""

from __future__ import annotations

from pathlib import Path
import re
from typing import Any

import pdfplumber

from extractors.base import BoardExtractor
from extractors.cebraspe_exam import (
    ExamExtractionResult,
    ExtractedMaterial,
    ExtractedQuestion,
)
from extractors.cebraspe_key import KeyExtractionResult
from ocr_space import sanitize_exam_text

# Padroes de inicio de questao:
# 1) "QUESTAO 1", "Questao 01:"
# 2) "1. Texto...", "01) Texto...", "1 - Texto...", "30 Com relação à expectativa..." (sem ponto!)
# 3) Numero isolado na linha: "1", "02", "65" (padrao oficial FGV/Cesgranrio)
QUESTION_START_RE = re.compile(
    r"^(?:QUEST[ÃA]O\s+0?(\d{1,3})\s*[:.\-)]?\s*|0?(\d{1,3})\s*(?:[.)\-:]\s+|\s+-\s+)|0?(\d{1,3})\s+)(.*)$",
    re.IGNORECASE,
)
BARE_QUESTION_NUM_RE = re.compile(r"^0?(\d{1,3})$")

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

            # Ignora cabecalho superior (y < 42pt) e rodape inferior (y > height - 42pt)
            body_words = [
                w
                for w in words
                if float(w["top"]) >= 38.0 and float(w["bottom"]) <= height - 38.0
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
                # Agrupa palavras em linhas horizontais (tolerancia 4pt)
                rows: dict[int, list[dict[str, Any]]] = {}
                for w in seg:
                    yb = round(float(w["top"]) / 4.0) * 4
                    rows.setdefault(yb, []).append(w)
                for yb in sorted(rows.keys()):
                    raw_line = " ".join(
                        w["text"] for w in sorted(rows[yb], key=lambda item: float(item["x0"]))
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
            line = raw_line.strip()
            if _is_noise_line(line):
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
                if 1 <= q_num <= 300 and is_expected_next and current_has_alts:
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

                if current_alt_letter is not None:
                    current_alt_parts.append(line)
                else:
                    current_stem_parts.append(line)
                current_q_pages.append(page_num)

    if in_material:
        flush_material()
    flush_question()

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
        "review_required_count": len(result.review_required),
    }
    return result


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
    ) -> KeyExtractionResult:
        texts: list[str] = []
        with pdfplumber.open(Path(pdf_path)) as pdf:
            for page in pdf.pages:
                texts.append(sanitize_exam_text(page.extract_text() or ""))
        return extract_mc_key_from_text(
            "\n".join(texts),
            board_id=self.board_id,
            expected_questions=expected_questions,
            version_type=version_type,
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
