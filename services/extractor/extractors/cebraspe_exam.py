"""Extrator deterministico do caderno de prova Cebraspe (2 colunas, pdfplumber)."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
import re
from typing import Any

import pdfplumber

CID_PATTERN = re.compile(r"\(cid:(\d+)\)")

# Mapeamento exato dos simbolos da fonte EPMJGL+TT2CCo00 observados no PDF Cebraspe INSS 2016
SYMBOL_FONT_MAP = {
    "v": "∧",
    "Y": "→",
    "-": "¬",
    "d": "⊂",
    "1": "∩",
    "c": "∪",
    "R": "ℓ",
}

# Fontes que usam CIDs para digitos (numeros de item, linha e rodape)
DIGIT_CID_FONTS = {
    "EPMJGK+TT2CBo00",  # Numeros dos itens em negrito
    "EPMJHL+TT2CDo00",  # Numeros das linhas dos textos de apoio
    "EPMJFF+TT2C6o00",  # Numeros em cabecalhos/rodapes/referencias
}

ITEM_NUMBER_FONT = "EPMJGK+TT2CBo00"
SYMBOL_FONT_TOKEN = "EPMJGL+TT2CCo00"


@dataclass
class ExtractedQuestion:
    number: int
    statement: str
    pages: list[int]
    material_refs: list[str] = field(default_factory=list)
    artifacts: list[str] = field(default_factory=list)
    question_type: str = "TRUE_FALSE"
    alternatives: list[tuple[str, str]] | None = None


@dataclass
class ExtractedMaterial:
    id: str
    type: str  # TEXT | CASE | INSTRUCTION
    content: str
    document_ref: str
    pages: list[int]


@dataclass
class ExamExtractionResult:
    questions: dict[int, ExtractedQuestion] = field(default_factory=dict)
    materials: list[ExtractedMaterial] = field(default_factory=list)
    missing_numbers: list[int] = field(default_factory=list)
    duplicated_numbers: list[int] = field(default_factory=list)
    diagnostics: dict[str, Any] = field(default_factory=dict)
    board: str = "CEBRASPE"
    evaluation_mode: str = "TRUE_FALSE"
    review_required: list[int] = field(default_factory=list)


def _decode_cid_digit(cid_value: int) -> str | None:
    """Decodifica CIDs de digitos observados nas fontes Cebraspe: 2..10 -> '1'..'9', 11 -> '0'."""
    if 2 <= cid_value <= 10:
        return str(cid_value - 1)
    if cid_value == 11:
        return "0"
    return None


def _decode_char(ch: dict[str, Any], symbol_counts: dict[str, int], cid_counts: dict[str, int]) -> str:
    text = ch["text"]
    font = ch.get("fontname", "")

    if text.startswith("(cid:"):
        m = CID_PATTERN.fullmatch(text)
        if m:
            cid_val = int(m.group(1))
            decoded = _decode_cid_digit(cid_val)
            if decoded is not None:
                cid_counts[f"{text}->{decoded}"] += 1
                return decoded
        cid_counts[f"{text}->?"] += 1
        return text

    if font == SYMBOL_FONT_TOKEN and text in SYMBOL_FONT_MAP:
        mapped = SYMBOL_FONT_MAP[text]
        symbol_counts[f"{text}->{mapped}"] += 1
        return mapped

    return text


def _chars_to_lines(
    chars: list[dict[str, Any]],
    symbol_counts: dict[str, int],
    cid_counts: dict[str, int],
    line_y_tol: float = 3.0,
) -> list[dict[str, Any]]:
    """
    Agrupa caracteres em linhas visuais preservando espacos reais pela distancia
    horizontal (x0 - prev_x1) e detectando se a linha inicia com numero de item.
    """
    if not chars:
        return []

    sorted_chars = sorted(chars, key=lambda c: (round(c["top"] / line_y_tol) * line_y_tol, c["x0"]))
    buckets: list[list[dict[str, Any]]] = []
    current_bucket: list[dict[str, Any]] = []
    current_y: float | None = None

    for ch in sorted_chars:
        if current_y is None or abs(ch["top"] - current_y) <= line_y_tol:
            current_bucket.append(ch)
            if current_y is None:
                current_y = ch["top"]
        else:
            buckets.append(sorted(current_bucket, key=lambda c: c["x0"]))
            current_bucket = [ch]
            current_y = ch["top"]
    if current_bucket:
        buckets.append(sorted(current_bucket, key=lambda c: c["x0"]))

    lines: list[dict[str, Any]] = []
    for bucket in buckets:
        if not bucket:
            continue

        # Detecta numero de item no inicio da linha (fonte ITEM_NUMBER_FONT em x0 na margem da coluna)
        leading_digits: list[str] = []
        content_start = 0
        first_x0 = bucket[0]["x0"]

        # Somente aceita numero de item quando o primeiro caractere e da fonte de itens
        # (evita confundir numeros de linha do Texto I que usam EPMJHL+TT2CDo00)
        if bucket[0].get("fontname") == ITEM_NUMBER_FONT:
            idx = 0
            while idx < len(bucket) and bucket[idx].get("fontname") == ITEM_NUMBER_FONT:
                tok = _decode_char(bucket[idx], symbol_counts, cid_counts)
                if tok.isdigit():
                    leading_digits.append(tok)
                    idx += 1
                else:
                    break
            if leading_digits and idx < len(bucket):
                gap_after = bucket[idx]["x0"] - bucket[idx - 1]["x1"]
                if gap_after >= 3.0:
                    content_start = idx
                else:
                    leading_digits = []

        # Reconstroi o texto da linha com espacamento proporcional
        parts: list[str] = []
        prev_x1: float | None = None
        for ch in bucket[content_start:]:
            decoded = _decode_char(ch, symbol_counts, cid_counts)
            if decoded == " " and (not parts or parts[-1].endswith(" ")):
                prev_x1 = ch["x1"]
                continue
            if prev_x1 is not None:
                gap = ch["x0"] - prev_x1
                if gap >= 1.8 and (not parts or not parts[-1].endswith(" ")):
                    parts.append(" ")
            parts.append(decoded)
            prev_x1 = ch["x1"]

        line_text = re.sub(r"\s+", " ", "".join(parts)).strip()
        if not line_text and not leading_digits:
            continue

        lines.append(
            {
                "y": bucket[0]["top"],
                "x0": first_x0,
                "item_number": int("".join(leading_digits)) if leading_digits else None,
                "text": line_text,
            }
        )
    return lines


def _is_noise_line(text: str) -> bool:
    t = text.strip()
    if not t:
        return True
    lower = t.lower()
    if "www.pciconcursos.com.br" in lower:
        return True
    if "pcimarkpci" in lower:
        return True
    if lower in {"espaço livre", "espaco livre"}:
        return True
    if re.fullmatch(r"–?\s*\d+\s*/\s*\d+\s*–?", t):
        return True
    return False


def _clean_statement(text: str) -> str:
    # Remove multiplos espacos e hifenizacoes artificiais em quebra de linha
    cleaned = re.sub(r"\s+", " ", text).strip()
    cleaned = cleaned.replace(" ℓ.", " ℓ.").replace("ℓ. ", "ℓ.")
    return cleaned


def extract_cebraspe_exam(
    pdf_path: str | Path,
    expected_questions: int = 120,
) -> ExamExtractionResult:
    """
    Extrai os 120 itens e os materiais compartilhados do caderno Cebraspe (2 colunas).
    Ordem de leitura: por pagina (p.2..p.7), coluna esquerda -> coluna direita.
    """
    path = Path(pdf_path)
    result = ExamExtractionResult()
    symbol_counts: dict[str, int] = defaultdict(int)
    cid_counts: dict[str, int] = defaultdict(int)
    raw_items: list[dict[str, Any]] = []
    header_footer_removed = 0

    # Textos de apoio e comandos compartilhados extraidos das paginas
    instructions_lines: list[str] = []
    texto_i_lines: list[str] = []
    bibliotecas_lines: list[str] = []

    with pdfplumber.open(path) as pdf:
        total_pages = len(pdf.pages)

        for page_idx, page in enumerate(pdf.pages):
            page_num = page_idx + 1
            # Ignora capa (p.1) e contracapa (p.8)
            if page_num == 1 or page_num == total_pages:
                continue

            # Ignora marca d'agua / URLs vermelhas/cinzas e cabecalho/rodape
            mid_x = page.width / 2.0  # ~297.6pt
            top_limit = 68.0
            bot_limit = 788.0

            # Na pagina 2, o bloco acima de y=282 contem instrucoes gerais + banner CONHECIMENTOS BASICOS
            if page_num == 2:
                instr_chars = [
                    ch for ch in page.chars if 62.0 <= ch["top"] <= 252.0 and ch["x0"] >= 20.0
                ]
                for ln in _chars_to_lines(instr_chars, symbol_counts, cid_counts):
                    if _is_noise_line(ln["text"]):
                        header_footer_removed += 1
                    else:
                        instructions_lines.append(ln["text"])
                top_limit = 282.0

            # Na pagina 5, o banner CONHECIMENTOS ESPECIFICOS fica no topo antes das 2 colunas
            if page_num == 5:
                top_limit = 92.0

            for col_name, x_min, x_max in [
                ("left", 18.0, mid_x - 2.0),
                ("right", mid_x - 2.0, page.width - 18.0),
            ]:
                col_chars = [
                    ch
                    for ch in page.chars
                    if x_min <= ch["x0"] < x_max and top_limit <= ch["top"] <= bot_limit
                ]
                # Filtra caracteres rotacionados / marca d'agua
                col_chars = [ch for ch in col_chars if abs(ch.get("matrix", [1, 0, 0, 1])[1]) < 0.1]

                col_lines = _chars_to_lines(col_chars, symbol_counts, cid_counts)

                current_item: dict[str, Any] | None = None
                for ln in col_lines:
                    text = ln["text"]
                    item_num = ln["item_number"]

                    if _is_noise_line(text):
                        header_footer_removed += 1
                        continue

                    # Captura Texto I (p.2 esquerda) e Bibliotecas (p.3 esquerda)
                    if page_num == 2 and col_name == "left":
                        texto_i_lines.append(text)
                        continue
                    if page_num == 3 and col_name == "left" and item_num is None and current_item is None:
                        bibliotecas_lines.append(text)
                        continue

                    if item_num is not None and 1 <= item_num <= expected_questions:
                        if current_item is not None:
                            raw_items.append(current_item)
                        current_item = {
                            "number": item_num,
                            "page": page_num,
                            "lines": [text],
                        }
                    elif current_item is not None:
                        # Para de anexar ao item anterior quando comeca um novo bloco de comando
                        lower = text.lower()
                        if (
                            lower.startswith("julgue os ")
                            or lower.startswith("acerca ")
                            or lower.startswith("com base no ")
                            or lower.startswith("com relação ")
                            or lower.startswith("em relação ")
                            or lower.startswith("em cada um dos ")
                            or lower.startswith("considerando ")
                            or lower.startswith("tendo como referência ")
                            or lower.startswith("a respeito ")
                            or lower.startswith("com referência ")
                        ) and len(current_item["lines"]) >= 1:
                            # Fecha o item atual para nao poluir seu enunciado com o comando do proximo bloco
                            raw_items.append(current_item)
                            current_item = None
                        else:
                            current_item["lines"].append(text)
                    else:
                        # Captura comando / situacao hipotetica antes do proximo item
                        if page_num == 3 and col_name == "left":
                            bibliotecas_lines.append(text)

                if current_item is not None:
                    raw_items.append(current_item)

    # Materiais compartilhados principais
    if instructions_lines:
        result.materials.append(
            ExtractedMaterial(
                id="M001",
                type="INSTRUCTION",
                content=" ".join(instructions_lines),
                document_ref="D1",
                pages=[2],
            )
        )
    if texto_i_lines:
        result.materials.append(
            ExtractedMaterial(
                id="M002",
                type="TEXT",
                content="\n".join(texto_i_lines),
                document_ref="D1",
                pages=[2],
            )
        )
    if bibliotecas_lines:
        result.materials.append(
            ExtractedMaterial(
                id="M003",
                type="TEXT",
                content="\n".join(bibliotecas_lines),
                document_ref="D1",
                pages=[3],
            )
        )

    # Consolida itens e detecta faltantes/duplicados
    artifacts_total = 0
    for item in raw_items:
        q_num = item["number"]
        statement = _clean_statement(" ".join(item["lines"]))
        artifacts: list[str] = []
        if "(cid:" in statement:
            artifacts.append("unresolved_cid")
            artifacts_total += 1
        if "R." in statement and re.search(r"R\.\s*\d+", statement):
            artifacts.append("possible_ell_as_R")
            artifacts_total += 1

        material_refs: list[str] = []
        if 1 <= q_num <= 10 and texto_i_lines:
            material_refs.append("M002")
        elif 11 <= q_num <= 14 and bibliotecas_lines:
            material_refs.append("M003")

        if q_num in result.questions:
            result.duplicated_numbers.append(q_num)
        else:
            result.questions[q_num] = ExtractedQuestion(
                number=q_num,
                statement=statement,
                pages=[item["page"]],
                material_refs=material_refs,
                artifacts=artifacts,
            )

    expected_set = set(range(1, expected_questions + 1))
    extracted_set = set(result.questions.keys())
    result.missing_numbers = sorted(expected_set - extracted_set)
    result.duplicated_numbers = sorted(set(result.duplicated_numbers))

    result.diagnostics = {
        "total_pages": total_pages,
        "extracted_count": len(result.questions),
        "expected_count": expected_questions,
        "missing_numbers": result.missing_numbers,
        "duplicated_numbers": result.duplicated_numbers,
        "materials_count": len(result.materials),
        "header_footer_removed_lines": header_footer_removed,
        "symbol_mappings": dict(sorted(symbol_counts.items())),
        "cid_mappings": dict(sorted(cid_counts.items())),
        "items_with_artifacts": artifacts_total,
    }
    return result
