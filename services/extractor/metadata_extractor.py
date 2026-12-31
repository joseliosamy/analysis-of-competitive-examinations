"""Extrator determinístico de metadados da capa/cabeçalho de provas de concursos públicos.

Zero IA: utiliza apenas expressões regulares e dicionários de bancas/órgãos sobre o texto limpo
das primeiras 2 páginas do caderno de prova.
"""

from __future__ import annotations

import re
from typing import Any

BOARD_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    ("CEBRASPE", "CESPE / CEBRASPE", re.compile(r"\b(?:CEBRASPE|CESPE(?:/UNB)?)\b", re.IGNORECASE)),
    ("CESGRANRIO", "Fundação Cesgranrio", re.compile(r"\b(?:FUNDA[ÇC][ÃA]O\s+)?CESGRANRIO\b", re.IGNORECASE)),
    ("FGV", "FGV", re.compile(r"\b(?:FUNDA[ÇC][ÃA]O\s+GET[ÚU]LIO\s+VARGAS|FGV(?:\s+CONHECIMENTO)?)\b", re.IGNORECASE)),
    ("FCC", "FCC", re.compile(r"\b(?:FUNDA[ÇC][ÃA]O\s+CARLOS\s+CHAGAS|FCC)\b", re.IGNORECASE)),
    ("VUNESP", "VUNESP", re.compile(r"\b(?:FUNDA[ÇC][ÃA]O\s+)?VUNESP\b", re.IGNORECASE)),
    ("IBFC", "IBFC", re.compile(r"\bIBFC\b", re.IGNORECASE)),
    ("AOCP", "Instituto AOCP", re.compile(r"\b(?:INSTITUTO\s+)?AOCP\b", re.IGNORECASE)),
    ("IDECAN", "IDECAN", re.compile(r"\bIDECAN\b", re.IGNORECASE)),
    ("QUADRIX", "Quadrix", re.compile(r"\b(?:INSTITUTO\s+)?QUADRIX\b", re.IGNORECASE)),
    ("CONSULPLAN", "Consulplan", re.compile(r"\b(?:INSTITUTO\s+)?CONSULPLAN\b", re.IGNORECASE)),
    ("FUNDATEC", "Fundatec", re.compile(r"\bFUNDATEC\b", re.IGNORECASE)),
    ("IADES", "IADES", re.compile(r"\bIADES\b", re.IGNORECASE)),
    ("CESPE", "CESPE / CEBRASPE", re.compile(r"\bCESPE\b", re.IGNORECASE)),
]

INSTITUTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("IBGE", re.compile(r"\bIBGE\b|INSTITUTO\s+BRASILEIRO\s+DE\s+GEOGRAFIA\s+E\s+ESTAT[ÍI]STICA", re.IGNORECASE)),
    ("INSS", re.compile(r"\bINSS\b|INSTITUTO\s+NACIONAL\s+DO\s+SEGURO\s+SOCIAL", re.IGNORECASE)),
    ("Polícia Federal", re.compile(r"\bPOL[ÍI]CIA\s+FEDERAL\b|\bDEPARTAMENTO\s+DE\s+POL[ÍI]CIA\s+FEDERAL\b", re.IGNORECASE)),
    ("PRF", re.compile(r"\bPRF\b|POL[ÍI]CIA\s+RODOVI[ÁA]RIA\s+FEDERAL", re.IGNORECASE)),
    ("Receita Federal", re.compile(r"\bRECEITA\s+FEDERAL\b|\bRFB\b", re.IGNORECASE)),
    ("Banco do Brasil", re.compile(r"\bBANCO\s+DO\s+BRASIL\b", re.IGNORECASE)),
    ("Caixa Econômica Federal", re.compile(r"\bCAIXA\s+ECON[ÔO]MICA\s+FEDERAL\b", re.IGNORECASE)),
    ("Petrobras", re.compile(r"\bPETROBRAS\b", re.IGNORECASE)),
    ("Correios", re.compile(r"\bCORREIOS\b|\bECT\b", re.IGNORECASE)),
    ("TCU", re.compile(r"\bTCU\b|TRIBUNAL\s+DE\s+CONTAS\s+DA\s+UNI[ÃA]O", re.IGNORECASE)),
    ("CGU", re.compile(r"\bCGU\b|CONTROLADORIA[-\s]GERAL\s+DA\s+UNI[ÃA]O", re.IGNORECASE)),
    ("STJ", re.compile(r"\bSTJ\b|SUPERIOR\s+TRIBUNAL\s+DE\s+JUSTI[ÇC]A", re.IGNORECASE)),
    ("STF", re.compile(r"\bSTF\b|SUPREMO\s+TRIBUNAL\s+FEDERAL", re.IGNORECASE)),
]

CEBRASPE_HEADER_RE = re.compile(
    r"(?i)\bCEBRASPE\s*[-–—]\s*([A-ZÀ-Ÿ0-9/.\- ]{2,45}?)\s*[-–—]\s*Edital\s*:\s*(20\d{2})\b"
)

GENERIC_INSTITUTION_RE = re.compile(
    r"(?im)^((?:MINIST[ÉE]RIO|TRIBUNAL|PREFEITURA|SECRETARIA|C[ÂA]MARA|ASSEMBLEIA|GOVERNO|UNIVERSIDADE|INSTITUTO)\s+(?:DA|DE|DO|DAS|DOS|MUNICIPAL|ESTADUAL|FEDERAL)\s+[^\n]{3,70})$"
)

EXPLICIT_POSITION_RES = [
    re.compile(r"(?i)\b(?:PARA\s+O\s+CARGO\s+DE|CARGO\s*(?:\d+\s*)?[:\-–]|CARGO\s+DE)\s*([^\n|•]{3,80})"),
    re.compile(r"(?i)\bPROVA\s+OBJETIVA\s*[-–:]\s*([^\n|•]{3,80})"),
    re.compile(r"(?i)\b(?:EMPREGO|FUN[ÇC][ÃA]O)\s*[:\-–]\s*([^\n|•]{3,80})"),
]

COMMON_POSITION_RE = re.compile(
    r"(?im)^\s*((?:RECENSEADOR|T[ÉE]CNICO|ANALISTA|AUDITOR|AGENTE|ESCRIV[ÃA]O|DELEGADO|INSPETOR|ESCRITUR[ÁA]RIO|ASSISTENTE|PERITO|PROCURADOR|DEFENSOR|PROMOTOR|JUIZ|PROFESSOR|ENFERMEIRO|M[ÉE]DICO|ENGENHEIRO|CONTADOR|ADMINISTRADOR|ECONOMISTA)(?:\s+[^\n|•]{0,60})?)\s*$"
)

BOOKLET_PATTERNS = [
    re.compile(r"\b(PROVA\s+(?:BRANCA|AMARELA|AZUL|ROSA|VERDE|CINZA|LARANJA|ALGA))\b", re.IGNORECASE),
    re.compile(r"\b(TIPO\s+(?:BRANCA|AMARELA|AZUL|ROSA|VERDE|CINZA|LARANJA|ALGA|\d+))\b", re.IGNORECASE),
    re.compile(r"\b(CADERNO\s+(?:BRANCO|AMARELO|AZUL|ROSA|VERDE|CINZA|LARANJA|ALGA|[A-Z0-9]{1,8}))\b", re.IGNORECASE),
    re.compile(r"\b(GABARITO\s+\d+)\b", re.IGNORECASE),
]

_BOOKLET_STOPWORDS = {
    "de", "da", "do", "das", "dos", "e", "em", "na", "no", "nas", "nos",
    "para", "por", "a", "o", "as", "os", "com", "sem", "um", "uma",
    "prova", "questao", "questão", "questoes", "questões", "objetiva",
    "objetivo", "tipo", "gabarito", "unico", "único",
}


def _clean_booklet_part(raw: str) -> str | None:
    cleaned = re.sub(r"\s+", " ", raw.strip(" -–:.,;|"))
    tokens = cleaned.split(" ")
    # Remove preposições/palavras soltas no fim (ex.: "Caderno de" -> "Caderno")
    while len(tokens) > 1 and tokens[-1].lower() in _BOOKLET_STOPWORDS:
        tokens.pop()
    # Se sobrou apenas "Caderno" / "Prova" sem identificador real, descarta
    if len(tokens) == 1 and tokens[0].lower() in {"caderno", "prova", "tipo", "gabarito"}:
        return None
    if len(tokens) >= 2 and tokens[0].lower() == "caderno":
        tail = tokens[1].lower()
        if tail in _BOOKLET_STOPWORDS:
            return None
    return _title_case_pt(" ".join(tokens))

EXPECTED_QUESTIONS_RES = [
    re.compile(
        r"(?i)\b(?:cont[ée]m|composta\s+(?:de|por)|constam|s[ãa]o|total\s+de|apresenta)\s+(\d{1,3})\s*(?:\([a-zà-ÿ\s\-]+\)\s*)?(?:quest[õo]es|itens)\b"
    ),
    re.compile(
        r"(?i)\b(\d{1,3})\s*(?:\([a-zà-ÿ\s\-]+\)\s*)?(?:quest[õo]es|itens)\s+(?:objetiv[ao]s|de\s+m[úu]ltipla\s+escolha|numerad[ao]s)\b"
    ),
    re.compile(
        r"(?i)\bquest[õo]es\s+de\s+0?1\s+(?:a|at[ée]|à)\s+(\d{1,3})\b"
    ),
    re.compile(
        r"(?i)\bitens\s+de\s+0?1\s+(?:a|at[ée]|à)\s+(\d{1,3})\b"
    ),
]

YEAR_PRIORITY_RE = re.compile(
    r"(?i)(?:edital|concurso|aplica[çc][ãa]o|processo\s+seletivo|\d{1,2}\s+de\s+[a-zç]+\s+de|\d{1,2}/\d{1,2}/|\b(?:IBGE|INSS|FGV|FCC|CESPE|CEBRASPE|CESGRANRIO|VUNESP)\b)[^\n]{0,35}\b(199\d|20[0-2]\d)\b"
)
ANY_YEAR_RE = re.compile(r"\b(199\d|20[0-2]\d)\b")


def _title_case_pt(raw: str) -> str:
    """Formata string em Title Case preservando preposições e siglas curtas."""
    lower_words = {"de", "da", "do", "das", "dos", "e", "em", "na", "no", "para", "por", "a", "o"}
    acronyms = {"IBGE", "INSS", "FGV", "FCC", "RFB", "TCU", "CGU", "STJ", "STF", "PRF", "TI", "SUS", "RGPS", "APO"}
    cleaned = re.sub(r"\s+", " ", raw.strip(" -–:.,;|"))
    if not cleaned:
        return ""
    tokens = cleaned.split(" ")
    out: list[str] = []
    for idx, tok in enumerate(tokens):
        upper = tok.upper()
        if upper in acronyms:
            out.append(upper)
        elif idx > 0 and tok.lower() in lower_words:
            out.append(tok.lower())
        else:
            out.append(tok[:1].upper() + tok[1:].lower())
    return " ".join(out)


def _clean_position_candidate(raw: str) -> str | None:
    cleaned = re.sub(r"\s+", " ", raw.strip(" -–:.,;|()"))
    # Corta ruídos comuns ao final da linha de cargo (ex.: FGV "RECENSEADOR (REC) TIPO BRANCA – Página 2")
    cleaned = re.split(
        r"(?i)\s*(?:[-–—]\s*PROVA\s+|[-–—|•]?\s*P[ÁA]GINA\s+\d+|GABARITO\s+\d|TIPO\s+(?:\d+|BRANCA|AMARELA|AZUL|ROSA|VERDE|CINZA|LARANJA|ALGA|[ÚU]NICO)\b|EDITAL\s+N|CADERNO\s+|LEIA\s+ATENTAMENTE)",
        cleaned,
    )[0].strip(" -–—:.,;|")
    # Remove sigla curta entre parênteses no final (ex.: "Recenseador (rec)" -> "Recenseador")
    cleaned = re.sub(r"\s*\([a-zA-ZÀ-ÿ0-9]{2,6}\)\s*$", "", cleaned).strip(" -–—:.,;|")
    if len(cleaned) < 3 or len(cleaned) > 80:
        return None
    if re.search(r"(?i)^(?:objetiva|instru[çc][õo]es|aten[çc][ãa]o|quest[õo]es)$", cleaned):
        return None
    return _title_case_pt(cleaned)


WEIGHT_RULE_LINE_RE = re.compile(
    r"(?i)(?:quest[õo]es\s+|itens\s+)?(?:de\s+)?0?(\d{1,3})\s*(?:a|at[ée]|[-–])\s*0?(\d{1,3})\b[^\n]{0,45}?(?:[-–:|—]|\bvalendo\b|\bpeso\b|\bpts?\b|\bpontos?\b)\s*(\d+(?:[.,]\d+)?)\s*(?:ponto?s?|pts?)?",
)
# Tabela horizontal com multiplas faixas na mesma linha (ex.: capa real do IBGE 2010:
# "1 a 5 1,0 11 a 15 1,5 21 a 25 1,0 31 a 35 1,0 41 a 45 3,0")
HORIZONTAL_WEIGHT_PAIR_RE = re.compile(
    r"(?i)(?<!\d)0?(\d{1,3})\s*(?:a|at[ée]|[-–])\s*0?(\d{1,3})\s+(\d+[.,]\d+)\b"
)


def extract_weight_rules(cover_text: str) -> list[dict[str, Any]]:
    """Detecta faixas de peso por questao na capa/instrucoes (linhas isoladas ou tabela horizontal)."""
    rules: list[dict[str, Any]] = []
    seen_ranges: set[tuple[int, int]] = set()
    has_weight_table_context = bool(
        re.search(r"(?i)\b(?:pontos?|pontua[çc][ãa]o|peso|distribui[çc][ãa]o)\b", cover_text or "")
    )

    for raw_line in (cover_text or "").splitlines():
        line = raw_line.strip()
        if not line:
            continue

        # 1) Primeiro tenta multiplos pares horizontais na mesma linha ("1 a 5 1,0 11 a 15 1,5 ...")
        horiz_matches = list(HORIZONTAL_WEIGHT_PAIR_RE.finditer(line))
        if len(horiz_matches) >= 2 or (len(horiz_matches) == 1 and has_weight_table_context):
            for m in horiz_matches:
                start_n = int(m.group(1))
                end_n = int(m.group(2))
                weight_val = float(m.group(3).replace(",", "."))
                if (
                    start_n <= 0
                    or end_n < start_n
                    or end_n > 300
                    or weight_val <= 0
                    or weight_val > 100
                    or (start_n, end_n) in seen_ranges
                ):
                    continue
                seen_ranges.add((start_n, end_n))
                rules.append({"from": start_n, "to": end_n, "weight": weight_val})
            continue

        # 2) Fallback: formato descritivo com delimitador/palavra ("Questoes 1 a 5 — 1,0 ponto")
        for m in WEIGHT_RULE_LINE_RE.finditer(line):
            start_n = int(m.group(1))
            end_n = int(m.group(2))
            weight_val = float(m.group(3).replace(",", "."))
            if (
                start_n <= 0
                or end_n < start_n
                or end_n > 300
                or weight_val <= 0
                or weight_val > 100
                or (start_n, end_n) in seen_ranges
            ):
                continue
            seen_ranges.add((start_n, end_n))
            prefix = line[: m.start()].strip(" -–:.,;|()")
            label = _title_case_pt(prefix[:50]) if len(prefix) >= 3 else None
            entry: dict[str, Any] = {
                "from": start_n,
                "to": end_n,
                "weight": weight_val,
            }
            if label:
                entry["label"] = label
            rules.append(entry)

    # 3) Fallback multiline para tabelas verticais pós-OCR ("1 a 5\n1,0\n6 a 10\n2,0")
    if has_weight_table_context and len(rules) < 2:
        for m in HORIZONTAL_WEIGHT_PAIR_RE.finditer(cover_text or ""):
            start_n = int(m.group(1))
            end_n = int(m.group(2))
            weight_val = float(m.group(3).replace(",", "."))
            if (
                start_n <= 0
                or end_n < start_n
                or end_n > 300
                or weight_val <= 0
                or weight_val > 100
                or (start_n, end_n) in seen_ranges
            ):
                continue
            seen_ranges.add((start_n, end_n))
            rules.append({"from": start_n, "to": end_n, "weight": weight_val})

    rules.sort(key=lambda r: (r["from"], r["to"]))
    # Remove eventuais sobreposicoes mantendo a primeira faixa valida
    non_overlapping: list[dict[str, Any]] = []
    last_end = 0
    for r in rules:
        if r["from"] > last_end:
            non_overlapping.append(r)
            last_end = r["to"]
    return non_overlapping


def extract_scoring_rule_from_cover(cover_text: str) -> dict[str, Any] | None:
    """Detecta regra explícita de pontuação escrita na capa/instruções da prova."""
    text = (cover_text or "").strip()
    if not text:
        return None

    points_correct: float | None = None
    points_wrong: float | None = None
    points_blank: float | None = None
    void_policy: str | None = None
    allow_negative: bool | None = None
    evidences: list[str] = []

    # 1. Penalidade explícita por erro (ex.: "cada resposta em desacordo descontará 1 ponto", "uma errada anula uma certa", "-0,5 ponto")
    m_penalty_val = re.search(
        r"(?i)(?:descontar[áa]|perder[áa]|subtrair[áa]|ser[áa]\s+descontad[oa]|vale\s*-)\s*(?:de\s+)?(\d+(?:[.,]\d+)?)\s*(?:ponto?s?|pts?)?(?:[^\n.]{0,50}(?:erro|errad[ao]|desacordo|incorret[ao]))?",
        text,
    )
    m_cebraspe_penalty = re.search(
        r"(?i)(?:cada\s+(?:item|quest[ãa]o)\s+(?:cuja\s+resposta\s+esteja\s+)?em\s+desacordo\s+com\s+o\s+gabarito[^\n.]{0,80}|uma\s+(?:quest[ãa]o|resposta)\s+errada\s+anula\s+uma\s+certa|penaliza[çc][ãa]o\s+de\s+-?(\d+(?:[.,]\d+)?))",
        text,
    )
    m_no_penalty = re.search(
        r"(?i)(?:n[ãa]o\s+haver[áa]\s+desconto|sem\s+desconto\s+por\s+(?:erro|resposta\s+incorreta)|respostas?\s+(?:incorretas?|erradas?)\s+n[ãa]o\s+(?:descontam|anulam|penalizam))",
        text,
    )

    if m_no_penalty:
        points_wrong = 0.0
        allow_negative = False
        evidences.append(m_no_penalty.group(0).strip())
    elif m_cebraspe_penalty:
        raw_pen = m_cebraspe_penalty.group(1) if m_cebraspe_penalty.lastindex else None
        pen_num = float(raw_pen.replace(",", ".")) if raw_pen else 1.0
        points_wrong = -abs(pen_num)
        allow_negative = True
        evidences.append(m_cebraspe_penalty.group(0).strip()[:160])
    elif m_penalty_val and re.search(r"(?i)(?:erro|errad[ao]|desacordo|incorret[ao])", text[max(0, m_penalty_val.start() - 80) : min(len(text), m_penalty_val.end() + 80)]):
        pen_num = float(m_penalty_val.group(1).replace(",", "."))
        if 0 < pen_num <= 10:
            points_wrong = -abs(pen_num)
            allow_negative = True
            evidences.append(m_penalty_val.group(0).strip()[:160])

    # 2. Valor explícito por questão correta
    m_correct_val = re.search(
        r"(?i)(?:cada\s+(?:quest[ãa]o|item)\s+(?:corret[ao]\s+)?valer?[áa]?\s+|valor\s+de\s+cada\s+(?:quest[ãa]o|item)\s*[:\-–]?\s*)(\d+(?:[.,]\d+)?)\s*(?:ponto?s?|pts?)",
        text,
    )
    if m_correct_val:
        val = float(m_correct_val.group(1).replace(",", "."))
        if 0 < val <= 100:
            points_correct = val
            evidences.append(m_correct_val.group(0).strip()[:160])

    # 3. Política de questões anuladas
    m_void_award = re.search(
        r"(?i)(?:quest[õo]es?\s+anulad[ao]s?[^\n.]{0,80}(?:atribu[íi]d[ao]s?\s+a\s+todos|pontua[çc][ãa]o\s+atribu[íi]da\s+a\s+todos|considerad[ao]s?\s+corret[ao]s?\s+para\s+todos))",
        text,
    )
    m_void_exclude = re.search(
        r"(?i)(?:quest[õo]es?\s+anulad[ao]s?[^\n.]{0,80}(?:exclu[íi]d[ao]s?\s+do\s+total|desconsiderad[ao]s?\s+no\s+c[áa]lculo|n[ãa]o\s+ser[ãa]o\s+computad[ao]s?))",
        text,
    )
    if m_void_award:
        void_policy = "AWARD_ALL"
        evidences.append(m_void_award.group(0).strip()[:160])
    elif m_void_exclude:
        void_policy = "EXCLUDE_FROM_TOTAL"
        evidences.append(m_void_exclude.group(0).strip()[:160])

    if not evidences:
        return None

    return {
        "correct": points_correct if points_correct is not None else 1.0,
        "wrong": points_wrong if points_wrong is not None else 0.0,
        "blank": points_blank if points_blank is not None else 0.0,
        "void_policy": void_policy or "AWARD_ALL",
        "allow_negative": allow_negative if allow_negative is not None else (points_wrong is not None and points_wrong < 0),
        "evidence": " | ".join(evidences),
    }


def extract_exam_metadata(cover_text: str) -> dict[str, Any]:
    """Extrai metadados estruturados da capa/cabeçalho (primeiras 2 páginas)."""
    text = (cover_text or "").strip()
    if not text:
        return {
            "banca": None,
            "banca_id": None,
            "orgao": None,
            "cargo": None,
            "ano": None,
            "caderno": None,
            "titulo": None,
            "expected_questions_from_cover": None,
            "weight_rules": [],
            "scoring_rule": None,
        }

    # 1. Banca
    banca_id: str | None = None
    banca_label: str | None = None
    for bid, label, rx in BOARD_PATTERNS:
        if rx.search(text):
            banca_id = bid if bid != "CESPE" else "CEBRASPE"
            banca_label = label
            break

    # 2. Órgão
    orgao: str | None = None
    chm = CEBRASPE_HEADER_RE.search(text)
    if chm:
        cand_org = re.sub(r"\s+", " ", chm.group(1)).strip(" -–—:,.;")
        if 2 <= len(cand_org) <= 45:
            orgao = cand_org
    if not orgao:
        for label, rx in INSTITUTION_PATTERNS:
            if rx.search(text):
                orgao = label
                break
    if not orgao:
        gm = GENERIC_INSTITUTION_RE.search(text)
        if gm:
            orgao = _title_case_pt(gm.group(1)[:80])

    # 3. Ano (prioriza ocorrências junto a edital/data/concurso)
    ano: int | None = None
    ym = YEAR_PRIORITY_RE.search(text)
    if ym:
        ano = int(ym.group(1))
    else:
        years = [int(y) for y in ANY_YEAR_RE.findall(text)]
        # Evita pegar "1988" (Constituição Federal) como ano da prova se houver ano mais recente
        filtered = [y for y in years if y >= 2000]
        if filtered:
            ano = max(filtered)
        elif years:
            ano = years[0]

    # 4. Cargo
    cargo: str | None = None
    for rx in EXPLICIT_POSITION_RES:
        m = rx.search(text)
        if m:
            candidate = _clean_position_candidate(m.group(1))
            if candidate:
                cargo = candidate
                break
    if not cargo:
        cm = COMMON_POSITION_RE.search(text)
        if cm:
            cargo = _clean_position_candidate(cm.group(1))

    # 5. Caderno / Tipo / Cor
    caderno_parts: list[str] = []
    seen_caderno: set[str] = set()
    for rx in BOOKLET_PATTERNS:
        m = rx.search(text)
        if m:
            val = _clean_booklet_part(m.group(1))
            if not val:
                continue
            key = val.lower()
            if key not in seen_caderno:
                seen_caderno.add(key)
                caderno_parts.append(val)
    caderno = " - ".join(caderno_parts[:2]) if caderno_parts else None

    # 6. Total de questões declarado na capa
    expected_questions_from_cover: int | None = None
    for rx in EXPECTED_QUESTIONS_RES:
        m = rx.search(text)
        if m:
            num = int(m.group(1))
            if 5 <= num <= 300:
                expected_questions_from_cover = num
                break

    # 7. Título automático (Órgão — Cargo (Ano))
    titulo: str | None = None
    if orgao and cargo and ano:
        titulo = f"{orgao} — {cargo} ({ano})"
    elif orgao and cargo:
        titulo = f"{orgao} — {cargo}"
    elif orgao and ano:
        titulo = f"{orgao} ({ano})"
    elif cargo and ano:
        titulo = f"{cargo} ({ano})"

    return {
        "banca": banca_label,
        "banca_id": banca_id,
        "orgao": orgao,
        "cargo": cargo,
        "ano": ano,
        "caderno": caderno,
        "titulo": titulo,
        "expected_questions_from_cover": expected_questions_from_cover,
        "weight_rules": extract_weight_rules(text),
        "scoring_rule": extract_scoring_rule_from_cover(text),
    }
