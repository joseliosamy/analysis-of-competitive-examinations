"""Motor deterministico universal de vinculo e auditoria de textos associados (0 IA)."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

# Codigos de texto estilo Cebraspe ("Texto CG1A1", "Texto CB1A1", "Texto 1A1-I", "Texto I", "Texto 2")
_MATERIAL_CODE_RE = re.compile(
    r"(?i)\btexto\s+([A-Z0-9]{1,8}(?:-[A-Z0-9]{1,4})?)\b"
)
_ROMAN_OR_LETTER_CODES: frozenset[str] = frozenset(
    {"I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "A", "B", "C", "D"}
)
_IGNORED_FOLLOWING_WORDS: frozenset[str] = frozenset(
    {
        "A",
        "AS",
        "O",
        "OS",
        "DE",
        "DO",
        "DA",
        "DOS",
        "DAS",
        "E",
        "EM",
        "NO",
        "NA",
        "NAO",
        "QUE",
        "POR",
        "PARA",
        "COM",
        "SEM",
        "UMA",
        "UM",
        "SE",
        "SUA",
        "SEU",
    }
)

# Faixas numericas explicitas em cabecalhos de multipla escolha (FGV/FCC/VUNESP/Cesgranrio/IBFC/AOCP/Quadrix)
_RANGE_RES: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?i)quest(?:[õo]es|ao)\s+(?:de\s+n[úu]meros?\s+)?0?(\d{1,3})\s*(?:a|at[ée]|[-–])\s*0?(\d{1,3})\b"
    ),
    re.compile(
        r"(?i)itens\s+(?:de\s+)?0?(\d{1,3})\s*(?:a|at[ée]|[-–])\s*0?(\d{1,3})\b"
    ),
)

# Comandos curtos que preservam/apontam para o material imediatamente anterior
_PREV_MATERIAL_CMD_RES: tuple[re.Pattern[str], ...] = (
    re.compile(r"\btexto\s+(?:precedente|acima|anterior|apresentado|base)\b"),
    re.compile(r"\b(?:desse|deste|do|no|ao|pelo)\s+texto\b"),
    re.compile(r"\b(?:dessa|desta|da|na)\s+situa[cç]ao\s+hipotetica\b"),
    re.compile(r"\bsitua[cç]ao\s+hipotetica\s+(?:acima|apresentada|precedente)\b"),
    re.compile(r"\b(?:desse|deste|nesse)\s+(?:contexto|quadro|grafico|caso|trecho)\b"),
    re.compile(r"\b(?:dessa|desta|nessa)\s+(?:tabela|figura|charge|tirinha|contextualizacao|imagem)\b"),
)

# Allowlist negativa juridica para evitar falsos positivos em questoes de Direito/Legislacao
_LEGAL_ALLOWLIST_RE = re.compile(
    r"(?i)\b(?:"
    r"texto\s+constitucional|"
    r"texto\s+da\s+constitui[çc][ãa]o|"
    r"texto\s+(?:da\s+lei|legal|normativo)|"
    r"par[áa]grafo\s+[úu]nico|"
    r"§\s*\d+[º°]?"
    r")\b"
)

# Padroes fortes de referencia anaforica em enunciados de questoes sem material vinculado
_ORPHAN_STEM_RES: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:no|do|ao|pelo)\s+texto\b"),
    re.compile(r"\btexto\s+(?:precedente|acima|anterior)\b"),
    re.compile(
        r"\b(?:primeiro|segundo|terceiro|quarto|quinto|sexto|setimo|oitavo|nono|decimo|ultimo|penultimo)\s+paragrafo\b"
    ),
    re.compile(r"\b(?:na\s+linha|linhas?\s+\d+)\b"),
    re.compile(r"\btexto\s+(?:[a-z]{2}\d[a-z]\d|\d+|[ivx]{1,3})\b"),
)

_QUOTE_RES: tuple[re.Pattern[str], ...] = (
    re.compile(r'"([^"]{12,200})"'),
    re.compile(r"\u201c([^\u201d]{12,200})\u201d"),
    re.compile(r"\u2018([^\u2019]{12,200})\u2019"),
)


def normalize_for_match(text: str) -> str:
    """Remove acentos, converte para minusculas e colapsa espacos."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFD", text)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", stripped.lower()).strip()


def _normalize_material_code(raw_token: str) -> str | None:
    token = raw_token.strip().upper()
    if not token or token in _IGNORED_FOLLOWING_WORDS:
        return None
    if token.isdigit():
        return f"TEXTO {int(token)}"
    has_digit = any(ch.isdigit() for ch in token)
    if has_digit:
        return token
    if token in _ROMAN_OR_LETTER_CODES:
        return f"TEXTO {token}"
    return None


def extract_material_codes(text: str) -> list[str]:
    """Extrai codigos/rotulos identificadores nos primeiros ~260 caracteres de um material."""
    snippet = (text or "")[:260]
    found: list[str] = []
    for match in _MATERIAL_CODE_RE.finditer(snippet):
        norm = _normalize_material_code(match.group(1))
        if norm and norm not in found:
            found.append(norm)
    return found


def extract_referenced_material_codes(text: str) -> list[str]:
    """Extrai codigos de texto citados em um comando ou enunciado de questao."""
    found: list[str] = []
    for match in _MATERIAL_CODE_RE.finditer(text or ""):
        norm = _normalize_material_code(match.group(1))
        if norm and norm not in found:
            found.append(norm)
    return found


def extract_question_range_from_header(text: str) -> tuple[int, int] | None:
    """Detecta faixas numericas explicitas nos primeiros ~300 chars de um material."""
    snippet = (text or "")[:300]
    for rx in _RANGE_RES:
        match = rx.search(snippet)
        if not match:
            continue
        start = int(match.group(1))
        end = int(match.group(2))
        if 1 <= start <= end <= 300:
            return (start, end)
    return None


def command_references_previous_material(command_text: str) -> bool:
    """Retorna True se o comando curto faz referencia anaforica a texto/caso anterior."""
    norm = normalize_for_match(command_text)
    if not norm:
        return False
    return any(rx.search(norm) for rx in _PREV_MATERIAL_CMD_RES)


def detect_orphan_text_references(result: Any) -> tuple[list[int], list[str]]:
    """Audita referencias textuais orfas e materiais longos sem nenhuma questao vinculada."""
    questions = getattr(result, "questions", {}) or {}
    materials = getattr(result, "materials", []) or []

    used_material_ids: set[str] = set()
    orphan_questions: list[int] = []

    for q_num in sorted(questions.keys()):
        q = questions[q_num]
        refs = list(getattr(q, "material_refs", None) or [])
        if refs:
            used_material_ids.update(refs)
            continue

        stmt = str(getattr(q, "statement", "") or "")
        sanitized = _LEGAL_ALLOWLIST_RE.sub(" ", stmt)
        norm = normalize_for_match(sanitized)
        if not norm:
            continue
        if any(rx.search(norm) for rx in _ORPHAN_STEM_RES):
            orphan_questions.append(int(q_num))

    unused_long_materials: list[str] = []
    for mat in materials:
        mat_id = str(getattr(mat, "id", "") or "")
        mat_type = str(getattr(mat, "type", "") or "").upper()
        content = str(getattr(mat, "content", "") or "")
        if mat_id and mat_type == "TEXT" and len(content) >= 400 and mat_id not in used_material_ids:
            unused_long_materials.append(mat_id)

    return orphan_questions, unused_long_materials


def link_and_rescue_materials(result: Any) -> dict[str, int]:
    """Aplica 3 passos deterministicos (faixa, codigo e citacao literal) para vincular materiais."""
    questions = getattr(result, "questions", {}) or {}
    materials = getattr(result, "materials", []) or []

    stats = {
        "linked_by_range": 0,
        "linked_by_code": 0,
        "linked_by_quote": 0,
    }
    if not questions or not materials:
        return stats

    code_to_mat_id: dict[str, str] = {}
    range_by_mat_id: dict[str, tuple[int, int]] = {}
    norm_content_by_mat_id: dict[str, str] = {}

    for mat in materials:
        mat_id = str(getattr(mat, "id", "") or "")
        content = str(getattr(mat, "content", "") or "")
        if not mat_id or not content:
            continue
        for code in extract_material_codes(content):
            code_to_mat_id.setdefault(code, mat_id)
        q_range = extract_question_range_from_header(content)
        if q_range is not None:
            range_by_mat_id[mat_id] = q_range
        norm_content_by_mat_id[mat_id] = normalize_for_match(content)

    # Passo 1: Faixas numericas explicitas (e poda carry-over apos o fim da faixa)
    if range_by_mat_id:
        for q_num, q in questions.items():
            refs = list(getattr(q, "material_refs", None) or [])
            updated = False
            for mat_id, (start_n, end_n) in range_by_mat_id.items():
                if start_n <= q_num <= end_n:
                    if mat_id not in refs:
                        refs.append(mat_id)
                        stats["linked_by_range"] += 1
                        updated = True
                elif q_num > end_n and mat_id in refs:
                    # Remove apenas carry-over que ultrapassou a faixa explicita do material
                    refs = [r for r in refs if r != mat_id]
                    updated = True
            if updated:
                q.material_refs = refs

    # Passo 2: Codigo explicito no enunciado (ex.: "No texto CG1A1...")
    if code_to_mat_id:
        for q in questions.values():
            if getattr(q, "material_refs", None):
                continue
            ref_codes = extract_referenced_material_codes(str(getattr(q, "statement", "") or ""))
            for code in ref_codes:
                mat_id = code_to_mat_id.get(code)
                if mat_id:
                    q.material_refs = [mat_id]
                    stats["linked_by_code"] += 1
                    break

    # Passo 3: Resgate deterministico por citacao literal unica (>= 15 chars normalizados)
    for q in questions.values():
        if getattr(q, "material_refs", None):
            continue
        stmt = str(getattr(q, "statement", "") or "")
        candidates: list[str] = []
        for rx in _QUOTE_RES:
            for match in rx.finditer(stmt):
                norm_quote = normalize_for_match(match.group(1))
                if len(norm_quote) >= 15:
                    candidates.append(norm_quote)
        if not candidates:
            continue

        matched_mats: set[str] = set()
        for mat_id, norm_content in norm_content_by_mat_id.items():
            if any(quote in norm_content for quote in candidates):
                matched_mats.add(mat_id)
        if len(matched_mats) == 1:
            q.material_refs = [next(iter(matched_mats))]
            stats["linked_by_quote"] += 1

    return stats
