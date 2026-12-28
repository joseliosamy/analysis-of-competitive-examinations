"""Extrator deterministico do caderno de prova Cebraspe (2 colunas, pdfplumber)."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
import re
from typing import Any

import pdfplumber

from extractors.material_linker import (
    command_references_previous_material,
    extract_material_codes,
    extract_referenced_material_codes,
    link_and_rescue_materials,
)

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
    # Remove multiplos espacos, hifenizacoes e espacos artificiais antes de pontuacao (italic kerning)
    cleaned = re.sub(r"\s+", " ", text).strip()
    cleaned = re.sub(r"\s+([,.;:!?])", r"\1", cleaned)
    cleaned = re.sub(r"\(\s+", "(", cleaned)
    cleaned = re.sub(r"\s+\)", ")", cleaned)
    cleaned = cleaned.replace(" ℓ.", " ℓ.").replace("ℓ. ", "ℓ.")
    return cleaned


_MODERN_COMMAND_RE = re.compile(
    r"(?i)(?:julgue\s+(?:os\s+)?(?:pr[óo]ximos\s+)?itens|julgue\s+o\s+(?:pr[óo]ximo\s+)?item|assinale\s+a\s+op[çc][ãa]o)"
)
_MODERN_COMMAND_START_RE = re.compile(
    r"(?i)^(?:no\s+que\s+(?:concerne|diz\s+respeito|se\s+refere)|a\s+respeito\s+d|acerca\s+d|com\s+rela[çc][ãa]o\s+a|em\s+rela[çc][ãa]o\s+a|considerando\s+(?:os?\s+|as?\s+)?(?:aspectos|ideias|texto|situa[çc][ãa]o|informa[çc][õo]es|estruturas|argumentos)|tendo\s+como\s+refer[êe]ncia|com\s+base\s+n|a\s+partir\s+d(?:as|os|o|a)\s+(?:informa[çc][õo]es|texto|ideias|dados)|julgue\s+(?:os\s+)?(?:pr[óo]ximos\s+)?itens)"
)
_MODERN_HEADER_NOISE_RE = re.compile(
    r"(?i)^(?:cebraspe\s*[–—\-]|cespe\s*[–—\-]|provas?\s+objetivas?\s*$|[-–—]+\s*conhecimentos\s+|espa[çc]o\s+livre\s*$|[-–—]?\s*\d+\s*/\s*\d+\s*[-–—]?$|www\.pciconcursos|pcimarkpci)"
)
_MODERN_INSTRUCTION_BULLET_RE = re.compile(
    r"(?i)(?:cada\s+um\s+dos\s+itens\s+das\s+provas\s+objetivas|nos\s+itens\s+que\s+avaliarem\s+conhecimentos\s+de\s+inform[áa]tica|eventuais\s+espa[çc]os\s+livres|marque,\s+na\s+folha\s+de\s+respostas|aus[êe]ncia\s+de\s+marca[çc][ãa]o\s+ou\s+a\s+marca[çc][ãa]o\s+de\s+ambos)"
)


def _extract_modern_column_events(
    page: Any,
    x_min: float,
    x_max: float,
    y_min: float,
    y_max: float,
    col_name: str,
    page_num: int,
) -> list[dict[str, Any]]:
    """Extrai linhas e barras horizontais divisoras (Cebraspe) de uma coluna em ordem visual."""
    words = [
        w
        for w in page.extract_words(
            extra_attrs=["fontname", "size"],
            x_tolerance=2.0,
            y_tolerance=3.0,
            keep_blank_chars=False,
        )
        if x_min <= w["x0"] < x_max and y_min <= w["top"] <= y_max
    ]
    if not words:
        return []

    # Ordena por top bruto e agrupa em clusters de linha por centro vertical (evita que
    # fontes distintas na mesma linha, ex.: Microsoft/Times, troquem de ordem por rounding)
    words.sort(key=lambda w: ((w["top"] + w["bottom"]) / 2.0, w["x0"]))
    clusters: list[list[dict[str, Any]]] = []
    for w in words:
        yc = (w["top"] + w["bottom"]) / 2.0
        if not clusters:
            clusters.append([w])
            continue
        prev_yc = sum((item["top"] + item["bottom"]) / 2.0 for item in clusters[-1]) / len(clusters[-1])
        if abs(yc - prev_yc) <= 4.5:
            clusters[-1].append(w)
        else:
            clusters.append([w])

    events: list[dict[str, Any]] = []
    for cl in clusters:
        cl.sort(key=lambda item: item["x0"])
        # Separa numero de item em negrito/margem do resto da linha se houver
        text = re.sub(r"\s+", " ", " ".join(item["text"] for item in cl)).strip()
        if not text:
            continue
        first_w = cl[0]
        events.append(
            {
                "kind": "line",
                "text": text,
                "x0": float(first_w["x0"]),
                "top": float(min(item["top"] for item in cl)),
                "bottom": float(max(item["bottom"] for item in cl)),
                "first_token": str(first_w["text"]).strip(),
                "first_font": str(first_w.get("fontname") or ""),
                "second_x0": float(cl[1]["x0"]) if len(cl) > 1 else None,
                "col_x0": x_min,
                "col": col_name,
                "page": page_num,
            }
        )

    # Barras horizontais grossas da Cebraspe (h entre 1.5 e 5.0, largura > 140pt dentro da coluna)
    col_width = x_max - x_min
    divider_tops: list[float] = []
    for r in page.rects or []:
        rw = float(r["x1"]) - float(r["x0"])
        rh = float(r["bottom"]) - float(r["top"])
        r_mid_x = (float(r["x0"]) + float(r["x1"])) / 2.0
        r_top = float(r["top"])
        if (
            1.5 <= rh <= 5.5
            and rw >= min(140.0, col_width * 0.5)
            and x_min - 5.0 <= r_mid_x <= x_max + 5.0
            and y_min - 4.0 <= r_top <= y_max
        ):
            # Deduplica barras empilhadas (thick+thin pair)
            if not any(abs(r_top - dt) <= 8.0 for dt in divider_tops):
                divider_tops.append(r_top)

    for dt in divider_tops:
        events.append(
            {
                "kind": "divider",
                "top": dt,
                "bottom": dt + 3.0,
                "col": col_name,
                "page": page_num,
            }
        )

    events.sort(key=lambda ev: (ev["top"], 0 if ev["kind"] == "divider" else 1))
    return events


def _format_material_paragraphs(lines: list[dict[str, Any]]) -> str:
    """Agrupa linhas de texto associado em paragrafos limpos preservando fonte/atribuicao."""
    if not lines:
        return ""
    # Base esquerda da coluna (ignorando linhas de atribuicao muito recuadas a direita)
    xs = sorted(ln["x0"] for ln in lines)
    base_x0 = xs[0]
    paragraphs: list[str] = []
    cur_parts: list[str] = []
    prev_ln: dict[str, Any] | None = None

    for ln in lines:
        txt = ln["text"].strip()
        if not txt:
            continue
        is_new_para = False
        if prev_ln is not None:
            same_col = prev_ln.get("col") == ln.get("col") and prev_ln.get("page") == ln.get("page")
            indent = ln["x0"] - base_x0
            gap = ln["top"] - prev_ln["bottom"]
            prev_ends = prev_ln["text"].rstrip().endswith((".", "!", "?", '"', "”", ")"))
            if not same_col and indent >= 10.0:
                is_new_para = True
            elif same_col and prev_ends and (indent >= 12.0 or gap >= 4.5):
                is_new_para = True
        if is_new_para and cur_parts:
            paragraphs.append(re.sub(r"\s+", " ", " ".join(cur_parts)).strip())
            cur_parts = [txt]
        else:
            # Desfaz hifenizacao de quebra de linha simples
            if cur_parts and cur_parts[-1].endswith("-") and not cur_parts[-1].endswith(" -"):
                if re.match(r"^[a-záéíóúâêôãõç]", txt):
                    cur_parts[-1] = cur_parts[-1][:-1] + txt
                    prev_ln = ln
                    continue
            cur_parts.append(txt)
        prev_ln = ln

    if cur_parts:
        paragraphs.append(re.sub(r"\s+", " ", " ".join(cur_parts)).strip())
    cleaned_paras = [_clean_statement(p) for p in paragraphs if p]
    return "\n\n".join(p for p in cleaned_paras if p)


def _extract_modern_cebraspe_exam(
    pdf_path: Path,
    *,
    expected_questions: int = 0,
) -> ExamExtractionResult:
    """Parser espacial universal para cadernos Cebraspe modernos (2018–2026) sem fontes CID legadas."""
    result = ExamExtractionResult()
    ordered_events: list[dict[str, Any]] = []
    header_footer_removed = 0
    has_divider_rects = False

    with pdfplumber.open(pdf_path) as pdf:
        total_pages = len(pdf.pages)
        for page_idx, page in enumerate(pdf.pages):
            page_num = page_idx + 1
            mid_x = page.width / 2.0
            full_text_upper = (page.extract_text() or "").upper()
            if (
                page_num == total_pages
                and total_pages >= 4
                and "ESPAÇO LIVRE" in full_text_upper
                and not re.search(r"(?m)^\s*\d{1,3}\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ]", page.extract_text() or "")
            ):
                continue

            # Encontra inicio exato da area de 2 colunas via linha vertical central (rect fino e alto)
            y_min = 42.5
            y_max = page.height - 36.0
            center_vlines = [
                r
                for r in (page.rects or [])
                if (float(r["x1"]) - float(r["x0"])) <= 3.0
                and (float(r["bottom"]) - float(r["top"])) >= 120.0
                and abs(((float(r["x0"]) + float(r["x1"])) / 2.0) - mid_x) <= 10.0
            ]
            if center_vlines:
                y_min = max(y_min, min(float(r["top"]) for r in center_vlines) - 2.0)
            elif page_num == 1:
                col_words_all = page.extract_words(x_tolerance=2.0, y_tolerance=3.0)
                for w in col_words_all:
                    if w["text"].upper() in {"OBJETIVAS", "BÁSICOS", "ESPECÍFICOS"} and w["top"] < 260.0:
                        y_min = max(y_min, float(w["bottom"]) + 6.0)

            col_ranges = [
                ("left", 16.0, mid_x - 1.5),
                ("right", mid_x - 1.5, page.width - 16.0),
            ]
            # Verifica se realmente ha 2 colunas
            probe_words = page.extract_words(x_tolerance=2.0, y_tolerance=3.0)
            left_cnt = sum(1 for w in probe_words if 16.0 <= w["x0"] < mid_x - 1.5 and y_min <= w["top"] <= y_max)
            right_cnt = sum(1 for w in probe_words if mid_x - 1.5 <= w["x0"] < page.width - 16.0 and y_min <= w["top"] <= y_max)
            if left_cnt < 10 and right_cnt < 10:
                continue
            if left_cnt < 5 or right_cnt < 5:
                col_ranges = [("full", 16.0, page.width - 16.0)]

            for col_name, x_min, x_max in col_ranges:
                evs = _extract_modern_column_events(page, x_min, x_max, y_min, y_max, col_name, page_num)
                for ev in evs:
                    if ev["kind"] == "divider":
                        has_divider_rects = True
                        ordered_events.append(ev)
                        continue
                    txt = ev["text"]
                    if _MODERN_HEADER_NOISE_RE.search(txt):
                        header_footer_removed += 1
                        continue
                    if _MODERN_INSTRUCTION_BULLET_RE.search(txt):
                        header_footer_removed += 1
                        continue
                    ordered_events.append(ev)

    materials: list[ExtractedMaterial] = []
    raw_items: list[dict[str, Any]] = []
    block_buf: list[dict[str, Any]] = []
    active_material_id: str | None = None
    last_material_id: str | None = None
    named_materials: dict[str, str] = {}
    last_item_num = 0
    pending_number: int | None = None
    pending_page = 1
    current_item: dict[str, Any] | None = None

    def _finalize_block_as_material(buf: list[dict[str, Any]]) -> None:
        nonlocal active_material_id, last_material_id
        body_lines = [ln for ln in buf if ln.get("text", "").strip()]
        if not body_lines:
            return
        # Separa corpo de apoio do comando final (ex.: "Considerando os aspectos..., julgue os itens a seguir.")
        cmd_start_idx = len(body_lines)
        for idx in range(len(body_lines) - 1, -1, -1):
            window = " ".join(x["text"] for x in body_lines[idx:])
            if _MODERN_COMMAND_START_RE.search(body_lines[idx]["text"]) and _MODERN_COMMAND_RE.search(window):
                cmd_start_idx = idx
                break
        support_lines = body_lines[:cmd_start_idx]
        # Se houver uma linha de atribuicao bibliografica no final de support_lines, mantem no texto associado
        support_text = _format_material_paragraphs(support_lines)
        if len(support_text) >= 180:
            mat_id = f"M{len(materials) + 1:03d}"
            pages = sorted({int(ln.get("page") or 1) for ln in support_lines})
            materials.append(
                ExtractedMaterial(
                    id=mat_id,
                    type="TEXT",
                    content=support_text,
                    document_ref="D1",
                    pages=pages,
                )
            )
            active_material_id = mat_id
            last_material_id = mat_id
            for code in extract_material_codes(support_text):
                named_materials[code] = mat_id
        else:
            # Antes de limpar o vinculo, verifica se o comando cita codigo conhecido (ex.: "texto CG1A1")
            # ou faz referencia anaforica ao texto/caso anterior ("texto precedente", "situacao hipotetica acima").
            full_block_text = " ".join(ln["text"] for ln in body_lines)
            matched_mat_id: str | None = None
            for code in extract_referenced_material_codes(full_block_text):
                if code in named_materials:
                    matched_mat_id = named_materials[code]
                    break
            if matched_mat_id is not None:
                active_material_id = matched_mat_id
            elif last_material_id is not None and command_references_previous_material(full_block_text):
                active_material_id = last_material_id
            else:
                # Bloco de comando tematico autonomo sem texto de apoio -> limpa o vinculo anterior
                active_material_id = None

    def _flush_open_item() -> None:
        nonlocal current_item
        if current_item is not None:
            raw_items.append(current_item)
            current_item = None

    def _is_expected_item_num(cand_n: int) -> bool:
        if expected_questions > 0 and cand_n > expected_questions:
            return False
        if last_item_num == 0:
            return cand_n == 1
        return last_item_num < cand_n <= last_item_num + 5

    # Calcula o x0 base das colunas para distinguir linhas de numero de item (margem) vs texto corrido
    col_margin_x: dict[str, float] = {}
    for ev in ordered_events:
        if ev["kind"] == "line":
            key = ev["col"]
            if key not in col_margin_x or ev["x0"] < col_margin_x[key]:
                col_margin_x[key] = ev["x0"]

    i = 0
    while i < len(ordered_events):
        ev = ordered_events[i]
        i += 1

        if ev["kind"] == "divider":
            # Barra horizontal da Cebraspe inicia um novo texto associado ou comando de bloco!
            _flush_open_item()
            if block_buf:
                _finalize_block_as_material(block_buf)
                block_buf = []
            continue

        txt = ev["text"].strip()
        if not txt:
            continue

        margin_x = col_margin_x.get(ev["col"], ev["col_x0"])
        near_margin = ev["x0"] <= margin_x + 8.0
        font_is_bold_num = "CONDENSED" in ev["first_font"].upper() or "BOLD" in ev["first_font"].upper()

        # Numero isolado na linha
        if re.fullmatch(r"\d{1,3}", txt):
            cand_n = int(txt)
            if _is_expected_item_num(cand_n) and (near_margin or font_is_bold_num):
                pending_number = cand_n
                pending_page = int(ev.get("page") or 1)
                continue

        if pending_number is not None:
            num = pending_number
            pending_number = None
            _flush_open_item()
            if block_buf:
                _finalize_block_as_material(block_buf)
                block_buf = []
            current_item = {
                "number": num,
                "page": pending_page,
                "material_refs": [active_material_id] if active_material_id else [],
                "lines": [{**ev, "text": txt}],
            }
            last_item_num = num
            continue

        # Numero + texto na mesma linha (ex.: "5 No trecho...")
        m_item = re.match(r"^(\d{1,3})\s+(.+)$", txt)
        if m_item:
            cand_n = int(m_item.group(1))
            body = m_item.group(2).strip()
            looks_like_stem = bool(re.match(r'^[A-ZÁÉÍÓÚÂÊÔÃÕÇ"“‘(]', body)) and len(body) >= 4
            if _is_expected_item_num(cand_n) and looks_like_stem and (near_margin or font_is_bold_num):
                _flush_open_item()
                if block_buf:
                    _finalize_block_as_material(block_buf)
                    block_buf = []
                current_item = {
                    "number": cand_n,
                    "page": int(ev.get("page") or 1),
                    "material_refs": [active_material_id] if active_material_id else [],
                    "lines": [{**ev, "text": body}],
                }
                last_item_num = cand_n
                continue

        # Fallback apenas quando o PDF moderno nao tiver barras horizontais (rects):
        # detecta inicio de comando sem recuo de item
        if (
            not has_divider_rects
            and current_item is not None
            and near_margin
            and _MODERN_COMMAND_START_RE.search(txt)
        ):
            lookahead = " ".join(
                [txt, *(x.get("text", "") for x in ordered_events[i : i + 4] if x["kind"] == "line")]
            )
            if _MODERN_COMMAND_RE.search(lookahead):
                _flush_open_item()
                block_buf = [ev]
                continue

        if current_item is not None:
            current_item["lines"].append(ev)
        else:
            block_buf.append(ev)

    _flush_open_item()

    result.materials = materials
    for item in raw_items:
        q_num = int(item["number"])
        statement = _clean_statement(" ".join(x["text"] for x in item["lines"]))
        if q_num in result.questions:
            result.duplicated_numbers.append(q_num)
        else:
            result.questions[q_num] = ExtractedQuestion(
                number=q_num,
                statement=statement,
                pages=[int(item["page"])],
                material_refs=list(item.get("material_refs") or []),
                artifacts=["unresolved_cid"] if "(cid:" in statement else [],
            )

    linker_stats = link_and_rescue_materials(result)

    eff_expected = (
        expected_questions
        if expected_questions > 0
        else (max(result.questions.keys()) if result.questions else 0)
    )
    expected_set = set(range(1, eff_expected + 1)) if eff_expected > 0 else set()
    result.missing_numbers = sorted(expected_set - set(result.questions.keys()))
    result.duplicated_numbers = sorted(set(result.duplicated_numbers))
    result.diagnostics = {
        "parser_mode": "modern_cebraspe_spatial",
        "total_pages": total_pages,
        "has_divider_rects": has_divider_rects,
        "extracted_count": len(result.questions),
        "expected_count": eff_expected,
        "missing_numbers": result.missing_numbers,
        "duplicated_numbers": result.duplicated_numbers,
        "materials_count": len(result.materials),
        "material_linker": linker_stats,
        "header_footer_removed_lines": header_footer_removed,
    }
    return result


def extract_cebraspe_exam(
    pdf_path: str | Path,
    expected_questions: int = 120,
) -> ExamExtractionResult:
    """
    Extrai os itens e materiais compartilhados do caderno Cebraspe (2 colunas).
    Mantem o parser legado de fontes CID para INSS 2016 e usa o parser espacial universal
    para cadernos Cebraspe modernos (2018–2026).
    """
    path = Path(pdf_path)
    has_legacy_font = False
    with pdfplumber.open(path) as probe_pdf:
        for page in probe_pdf.pages[1 : min(4, len(probe_pdf.pages))]:
            if any(ch.get("fontname") == ITEM_NUMBER_FONT for ch in page.chars):
                has_legacy_font = True
                break
    if not has_legacy_font:
        return _extract_modern_cebraspe_exam(path, expected_questions=expected_questions)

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
