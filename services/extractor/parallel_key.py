"""Local, read-only objective key reader. No service calls or production writes."""
from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import io
import json
import os
import re
import unicodedata
from dataclasses import dataclass

import pypdfium2 as pdfium
from pypdf import PdfReader


class ReviewRequired(ValueError):
    """The available evidence is insufficient to grade this attempt."""


class AmbiguousVersionError(ReviewRequired):
    """Multiple versions share the same booklet layout and require minimal user selection (Decision 23)."""

    def __init__(self, message: str, versions: list[str]):
        super().__init__(message)
        self.versions = versions


def normalize(s: str) -> str:
    plain = unicodedata.normalize("NFKD", s.upper())
    return re.sub(r"[ \t]+", " ", "".join(c for c in plain if not unicodedata.combining(c))
                  .translate(str.maketrans("–—−“”’‘", "---    "))).replace("\r", "")


def read_pages(raw: bytes, limit: int = 300) -> list[str]:
    pages = []
    with pdfium.PdfDocument(raw) as doc:
        if len(doc) > 300:
            raise ReviewRequired("Documento com mais de 300 páginas.")
        for index in range(min(len(doc), limit)):
            with closing(doc[index]) as page:
                with closing(page.get_textpage()) as text:
                    pages.append(normalize(text.get_text_bounded()))
    return pages


def read_legacy_font(raw: bytes) -> str:
    # A damaged ToUnicode map can map most glyphs to a single letter. Re-read
    # simple TrueType fonts in memory only. Never rewrite the source document.
    doc = PdfReader(io.BytesIO(raw))
    if len(doc.pages) != 1:
        raise ReviewRequired("Mapa de caracteres ilegível.")
    page = doc.pages[0]
    for font in page["/Resources"]["/Font"].values():
        obj = font.get_object()
        if obj.get("/Subtype") == "/TrueType" and not obj.get("/Encoding"):
            obj.pop("/ToUnicode", None)
    return normalize(page.extract_text())


@dataclass(frozen=True)
class Candidate:
    label: str
    answers: str
    page: int
    weights: tuple[float, ...] = ()
    version: str = ""
    code: str = ""


def choice(raw: str) -> str:
    return raw if raw in ("A", "B", "C", "D", "E") else "X"


TOKEN = r"(?:ANULADA|NULA|[A-EX*#])"
PAIR = re.compile(rf"(?<!\S)(\d{{1,3}})(?: *- *| +)({TOKEN})(?!\S)")
ROW = re.compile(rf"(?:{TOKEN} *)+")
WEIGHT = re.compile(rf"(\d{{1,3}}) +({TOKEN}) +(\d+,\d+)")
HEADING = re.compile(
    r"(?m)^(?:CARGO OU OPCAO:? +[A-Z0-9]+ - .+|[A-Z]{2}\d{2} [A-Z].+|"
    r"\d{1,3} - [^\W\d_]{3,}.*|VERSAO \d+ *$|PROVA (?:TIPO )?[A-Z0-9](?: |$).*|"
    r"PROVA DE GABARITO TIPO \d+ *$|GABARITO \d+ *$)"
)


def _ordered(rows: list[tuple[int, str]], language_block: int | None = None) -> str:
    if not rows:
        return ""
    values: dict[int, list[str]] = {}
    for n, value in rows:
        values.setdefault(n, []).append(choice(value))
    if set(values) != set(range(1, len(values) + 1)) or len(values) > 300:
        return ""
    repeated = [n for n, group in values.items() if len(group) > 1]
    if repeated:
        if (language_block not in (0, 1) or repeated != list(range(31, 41))
                or any(len(values[n]) != 2 for n in repeated)):
            return ""
    return "".join(values[n][language_block if n in repeated else 0]
                   for n in range(1, len(values) + 1))


def parse_rows(text: str, language_block: int | None = None) -> tuple[str, tuple[float, ...]]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    pairs: list[tuple[int, str]] = []
    weights: dict[int, float] = {}
    for i, line in enumerate(lines):
        following = lines[i + 1] if i + 1 < len(lines) else ""
        # Consecutive rows of numbers and letters, including tightly spaced C/E.
        if re.fullmatch(r"\d{1,3}(?: \d{1,3})+", line) and ROW.fullmatch(following):
            nums = [int(n) for n in line.split()]
            if not any(nums):
                continue
            answers = re.findall(TOKEN, following)
            if len(nums) != len(answers):
                return "", ()
            pairs.extend(zip(nums, answers))
        elif re.fullmatch(r"\d{1,3}", line) and re.fullmatch(TOKEN, following):
            pairs.append((int(line), following))
        elif match := WEIGHT.fullmatch(line):
            n = int(match[1])
            weights[n] = float(match[3].replace(",", "."))
            pairs.append((n, match[2]))
        else:
            # Avoid interpreting section ranges such as "1 a 16" as "1 A".
            if re.match(r"^\d+ A \d+ - ", line):
                last = re.search(rf" (\d+) ({TOKEN})$", line)
                if last:
                    pairs.append((int(last[1]), last[2]))
            elif PAIR.match(line):
                pairs.extend((int(n), ans) for n, ans in PAIR.findall(line))
    answers = _ordered(pairs, language_block)
    if weights and (len(weights) != len(answers) or min(weights.values()) <= 0):
        return "", ()
    return answers, tuple(weights[n] for n in sorted(weights))


def _parallel_columns(text: str, page: int) -> list[Candidate]:
    # Repeated question numbers, one column per booklet.
    header = next((s for s in text.splitlines() if s.count("TIPO ") > 1), "")
    versions = re.findall(r"TIPO (\w+)", header)
    if not versions:
        return []
    columns: list[list[tuple[int, str]]] = [[] for _ in versions]
    for line in text.splitlines():
        matches = PAIR.findall(line)
        if not matches:
            continue
        if len(matches) != len(versions) or len({n for n, _ in matches}) != 1:
            raise ReviewRequired("Colunas de gabaritos desalinhadas.")
        for col, (n, answer) in zip(columns, matches):
            col.append((int(n), answer))
    return [Candidate("TIPO " + v, _ordered(col), page, version=v)
            for v, col in zip(versions, columns)]


def parse_page(text: str, page: int, language_block: int | None = None) -> list[Candidate]:
    columns = _parallel_columns(text, page)
    if columns:
        return columns
    # FCC PDFs can list the two job titles before either table in text order.
    # The caller restores physical line order for that layout.
    if re.search(r"(?m)^GABARITO *\n(?:[A-E] *\n){5,}", text):
        # Vertical number and answer columns can be separated by page furniture.
        groups = re.findall(r"(?m)^((?:\d{1,3} *\n){5,})", text)
        letters = re.findall(r"(?m)^GABARITO *\n((?:[A-E] *\n){5,})", text)
        if len(groups) != 1 or len(letters) != 1:
            raise ReviewRequired("Colunas de respostas ambíguas.")
        nums, vals = groups[0].split(), letters[0].split()
        if len(nums) != len(vals):
            raise ReviewRequired("Colunas incompletas.")
        label = text.split(groups[0])[0].strip().splitlines()[-3]
        return [Candidate(label.strip(), _ordered([(int(n), v) for n, v in zip(nums, vals)]), page)]

    heads = list(HEADING.finditer(text))
    sections = [(m.start(), heads[i + 1].start() if i + 1 < len(heads) else len(text))
                for i, m in enumerate(heads)] or [(0, len(text))]
    results = []
    for start, end in sections:
        part = text[start:end]
        answers, weights = parse_rows(part, language_block)
        if not answers:
            continue
        label = part.splitlines()[0].strip()
        if not heads:
            first_row = re.search(r"(?m)^1(?: 2|\n[A-E*]\n)", part)
            if first_row:
                label = part[:first_row.start()].strip().split("\n")[-1]
        match = re.search(r"\b(?:TIPO|GABARITO|VERSAO|PROVA) +([A-Z]|\d+)\b", label)
        if not match:
            match = re.search(r" - (\d+)$", label)
        version = match[1] if match else ""
        code = re.search(r"^(?:CARGO OU OPCAO:? )?([A-Z]{1,2}\d{2}|\d{1,3})\b", label)
        results.append(Candidate(label, answers, page, weights, version, code[1] if code else ""))
    return results


def document_version(cover: str) -> str:
    cover = "\n".join(line for line in cover.splitlines() if line.count("PROVA ") <= 1)
    for pattern in (r"\bGABARITO +(\d+)\b", r"\b(?:TIPO|VERSAO) +(\d+|[A-Z])(?:\b|_)",
                    r"(?m)^(\d+) *\nPROVA TIPO\b", r"(?m)\bPROVA\s+([A-E]) *$"):
        if m := re.search(pattern, cover):
            return m[1].lstrip("0") or "0"
    return ""


def select_candidate(options: list[Candidate], cover: str, version: str = "") -> Candidate:
    if not options:
        raise ReviewRequired("Gabarito ausente ou incompleto.")
    if version:
        options = [o for o in options if not o.version or o.version == version]
    if not options:
        raise ReviewRequired("Versão incompatível.")
    # Explicit identifiers take precedence over overlapping titles.
    codes = set(re.findall(r"\b[A-Z]{1,2}\d{2}\b", cover))
    coded = [o for o in options if re.fullmatch(r"[A-Z]{1,2}\d{2}", o.code)]
    if coded and codes:
        options = [o for o in coded if o.code in codes]
    numeric = re.search(r"(?m)^(\d{3}) - [A-Z]", cover)
    if numeric and any(len(o.code) == 3 and o.code.isdigit() for o in options):
        options = [o for o in options if o.code == numeric[1]]
    group = re.search(r"(?m)^(\d+) A (\d+) - VAGAS", cover)
    if group:
        options = [o for o in options if o.code.isdigit() and int(group[1]) <= int(o.code) <= int(group[2])]
    if len(options) > 1:
        flat = re.sub(r"\W+", " ", cover)
        matches = []
        for o in options:
            role = re.sub(r" - (?:TIPO )?\d+$", "", o.label)
            role = re.sub(r"^\d+ - ", "", role).split(" - PROMOCAO")[0]
            needle = re.sub(r"\W+", " ", role).strip()
            if len(needle) >= 6 and needle in flat:
                matches.append(o)
        if matches:
            options = matches
    if not options:
        raise ReviewRequired("Cargo ou versão sem identificação segura.")
    if len({(o.answers, o.weights) for o in options}) != 1:
        distinct_versions = sorted({o.version for o in options if o.version})
        same_length = len({len(o.answers) for o in options}) == 1
        if len(distinct_versions) >= 2 and len(distinct_versions) == len(options) and same_length:
            raise AmbiguousVersionError(
                "Mais de uma versão compatível encontrada no gabarito. Escolha a versão do seu caderno.",
                distinct_versions,
            )
        raise ReviewRequired("Cargo ou versão sem identificação segura.")
    return options[0]


_FINAL_STATUS = re.compile(
    r"(?:GABARITOS?\s+(?:OFICIA(?:L|IS)\s+)?(?:(?:DA|DAS)\s+PROVAS?\s+OBJETIVAS?\s+)?[-:(]*\s*"
    r"(?:FINAL|FINAIS|DEFINITIVO|DEFINITIVOS|POS[- ]?RECURSOS?)\b|"
    r"GABARITOS?\s+(?:OFICIA(?:L|IS)\s+)?APOS\s+(?:ANALISE\s+E\s+DECISAO\s+DOS\s+|JULGAMENTO\s+DOS\s+)?RECURSOS?\b|"
    r"ANEXO\s+[IVX0-9]+\s*-\s*GABARITOS?\s+(?:FINAL|FINAIS|DEFINITIVO|DEFINITIVOS)\b)"
)
_PROVISIONAL_STATUS = re.compile(
    r"(?:GABARITOS?\s+(?:OFICIA(?:L|IS)\s+)?(?:(?:DA|DAS)\s+PROVAS?\s+OBJETIVAS?\s+)?[-:(]*\s*"
    r"(?:PRELIMINAR|PRELIMINARES|PROVISORIO|PROVISORIOS)\b|"
    r"DIVULGACAO\s+(?:PRELIMINAR|PROVISORIA)\s+(?:DO|DE|DOS)\s+GABARITOS?\b|"
    r"^\s*(?:GABARITOS?\s*[-:]\s*)?(?:PRELIMINAR|PROVISORIO)(?:ES|S)?\s*$)",
    re.MULTILINE,
)


def _page_provisional_state(text: str) -> bool | None:
    final_match = _FINAL_STATUS.search(text)
    prov_match = _PROVISIONAL_STATUS.search(text)
    if not final_match and not prov_match:
        return None
    if final_match and prov_match:
        # A final notice can mention the earlier provisional key in its explanation.
        return prov_match.start() < final_match.start()
    return bool(prov_match)


def is_provisional(text: str, fallback_text: str = "") -> bool:
    state = _page_provisional_state(text)
    if state is not None:
        return state
    if fallback_text and fallback_text != text:
        fallback_state = _page_provisional_state(fallback_text)
        if fallback_state is not None:
            return fallback_state
    return False


def detect_choices(exam_pages: list[str], mode: str, answers: str) -> str:
    if mode == "TRUE_FALSE":
        return "CE"
    cover = "\n".join(exam_pages)
    if re.search(r"\b4\s*(?:\(\s*QUATRO\s*\))?\s+ALTERNATIVAS\b|\bALTERNATIVAS\s+DE\s+A\s+A\s+D\b|\bDE\s+A\s+A\s+D\b", cover):
        if "E" in answers:
            raise ReviewRequired("Gabarito possui alternativa E incompatível com prova de 4 alternativas.")
        return "ABCD"
    if re.search(r"\b5\s*(?:\(\s*CINCO\s*\))?\s+ALTERNATIVAS\b|\bALTERNATIVAS\s+DE\s+A\s+A\s+E\b|\bDE\s+A\s+A\s+E\b", cover):
        return "ABCDE"
    if "E" in answers:
        return "ABCDE"
    # Inspect actual option markers on sample pages when cover doesn't state count explicitly.
    body = "\n".join(exam_pages[1:] if len(exam_pages) > 1 else exam_pages)
    has_e = bool(re.search(r"(?m)^\s*(?:\(E\)|E\s*[).:-])\s+\S", body))
    has_abcd = all(
        re.search(rf"(?m)^\s*(?:\({ch}\)|{ch}\s*[).:-])\s+\S", body)
        for ch in ("A", "B", "C", "D")
    )
    if has_e:
        return "ABCDE"
    if has_abcd:
        return "ABCD"
    return "ABCDE"


_WATERMARK_NOISE_RE = re.compile(
    r"(?:PCIMARKPCI\s+\S+|WWW\.PCICONCURSOS\.COM\.BR)",
    re.IGNORECASE,
)


def _strip_watermarks(text: str) -> str:
    return _WATERMARK_NOISE_RE.sub("", text).strip()


def _is_unusable_text(text: str) -> bool:
    cleaned = _strip_watermarks(text)
    non_ws = [ch for ch in cleaned if not ch.isspace()]
    if len(non_ws) < 35:
        return True
    letters = sum(1 for ch in non_ws if ch.isalpha())
    if letters < 20 or (letters / len(non_ws)) < 0.35:
        return True
    if cleaned.count("□") > 12 or len(re.findall(r"/\d+", cleaned)) > 15:
        return True
    return False


def _render_pdf_page_png(raw: bytes, page_index: int = 0, scale: float = 2.2) -> bytes:
    with pdfium.PdfDocument(raw) as doc:
        if page_index < 0 or page_index >= len(doc):
            raise ReviewRequired("Página fora dos limites do PDF.")
        with closing(doc[page_index]) as page:
            pil = page.render(scale=scale).to_pil().convert("RGB")
            buf = io.BytesIO()
            pil.save(buf, format="PNG", optimize=True)
            return buf.getvalue()


def _ocr_single_page_text(png_bytes: bytes) -> str:
    ocr_key = os.environ.get("OCR_SPACE_API_KEY", "").strip()
    if ocr_key:
        from ocr_space import ocr_image_with_ocr_space

        res = ocr_image_with_ocr_space(
            png_bytes,
            file_name="page-ocr.png",
            mime_type="image/png",
            api_key=ocr_key,
        )
        txt = normalize(str(res.get("parsed_text") or ""))
        if not _is_unusable_text(txt):
            return txt

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key:
        import httpx

        model = os.environ.get("GEMINI_CLASSIFIER_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
        resp = httpx.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}",
            json={
                "contents": [
                    {
                        "role": "user",
                        "parts": [
                            {"text": "Transcreva fielmente todo o texto visivel nesta pagina de prova de concurso, sem comentarios."},
                            {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(png_bytes).decode()}},
                        ],
                    }
                ],
                "generationConfig": {"temperature": 0},
            },
            timeout=30.0,
        )
        if resp.is_success:
            body = resp.json()
            raw_txt = "".join(
                p.get("text", "")
                for p in body.get("candidates", [{}])[0].get("content", {}).get("parts", [])
                if not p.get("thought")
            )
            txt = normalize(raw_txt)
            if not _is_unusable_text(txt):
                return txt

    raise ReviewRequired(
        "PDF escaneado ou com fonte corrompida exige OCR/IA conectado (configure GEMINI_API_KEY e OCR_SPACE_API_KEY)."
    )


def _crop_key_column_if_multicolumn(png_bytes: bytes, version_hint: str) -> bytes:
    """When a visual key has 4 side-by-side color columns (e.g. IBGE Gabarito 1..4), crops the target column."""
    if version_hint not in ("1", "2", "3", "4"):
        return png_bytes
    try:
        import cv2
        import numpy as np

        arr = np.frombuffer(png_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if bgr is None:
            return png_bytes
        h, w = bgr.shape[:2]
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        mid = gray[int(h * 0.15) : int(h * 0.85), :]
        col_ink = (mid < 235).mean(axis=0)
        # Check for 3 clean white vertical gutters near 25%, 50%, 75% of page width
        gutters = []
        for frac in (0.25, 0.50, 0.75):
            lo, hi = int(w * (frac - 0.04)), int(w * (frac + 0.04))
            sub = col_ink[lo:hi]
            if sub.size and float(sub.min()) < 0.01:
                gutters.append(lo + int(np.argmin(sub)))
        if len(gutters) == 3:
            bounds = [0, gutters[0], gutters[1], gutters[2], w]
            idx = int(version_hint) - 1
            x0, x1 = bounds[idx], bounds[idx + 1]
            ok, buf = cv2.imencode(".png", bgr[:, x0:x1])
            if ok:
                return bytes(buf.tobytes())
    except Exception:
        return png_bytes
    return png_bytes


def _read_visual_key_with_gemini(key_bytes: bytes, version_hint: str) -> Candidate:
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not gemini_key:
        raise ReviewRequired(
            "Gabarito com fonte corrompida ou escaneado exige GEMINI_API_KEY ativa no modo conectado."
        )
    import httpx

    png = _render_pdf_page_png(key_bytes, 0, scale=2.5)
    cropped = _crop_key_column_if_multicolumn(png, version_hint)
    model = os.environ.get("GEMINI_CLASSIFIER_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
    hint_note = f" Foque exclusivamente na coluna da versao/gabarito {version_hint}." if version_hint else ""
    resp = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}",
        json={
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {
                            "text": (
                                "Leia este gabarito oficial de concurso publico."
                                + hint_note
                                + " Para cada questao de 1 ate o total, devolva a letra exata (A, B, C, D, E) "
                                "ou X se estiver marcada como Anul/Anulada/Nula. Nao pule nem invente questoes."
                            )
                        },
                        {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(cropped).decode()}},
                    ],
                }
            ],
            "generationConfig": {
                "temperature": 0,
                "responseMimeType": "application/json",
                "responseSchema": {
                    "type": "OBJECT",
                    "properties": {
                        "title": {"type": "STRING"},
                        "items": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "n": {"type": "INTEGER"},
                                    "a": {"type": "STRING"},
                                },
                                "required": ["n", "a"],
                            },
                        },
                    },
                    "required": ["title", "items"],
                },
            },
        },
        timeout=45.0,
    )
    if not resp.is_success:
        raise ReviewRequired(f"Falha ao ler gabarito visual via Gemini (HTTP {resp.status_code}).")
    body = resp.json()
    raw_txt = "".join(
        p.get("text", "")
        for p in body.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        if not p.get("thought")
    )
    parsed = json.loads(raw_txt)
    pairs = [(int(it["n"]), normalize(str(it["a"])).strip()) for it in parsed.get("items", [])]
    answers = _ordered(pairs)
    if len(answers) < 5:
        raise ReviewRequired("Leitura visual do gabarito retornou sequência incompleta.")
    title = normalize(str(parsed.get("title") or ""))
    return Candidate(title or f"GABARITO {version_hint}".strip(), answers, 1, version=version_hint)


def read_pair(exam: bytes, key: bytes, *, version: str = "", language_block: int | None = None) -> dict:
    exam_pages = read_pages(exam, 6)
    cover = "\n".join(exam_pages[:4])
    pages = read_pages(key)
    if not pages:
        raise ReviewRequired("Caderno ou gabarito sem páginas.")
    if len(pages) == 1 and re.search(r"A{24,}", pages[0]) and not PAIR.search(pages[0]):
        pages = [read_legacy_font(key)]
    if any(t.count("CARGO OU OPCAO") > 1 for t in pages):
        import pdfplumber
        with pdfplumber.open(io.BytesIO(key)) as doc:
            pages = [normalize(p.extract_text()) for p in doc.pages]

    exam_unusable = _is_unusable_text(cover)
    key_unusable = all(_is_unusable_text(p) for p in pages)
    visual_key_candidate: Candidate | None = None

    if exam_unusable and key_unusable:
        # Run scanned/garbled cover OCR and key vision concurrently to stay under the 8s SLA.
        speculative_version = version or "1"
        with ThreadPoolExecutor(max_workers=2) as pool:
            f_cover = pool.submit(_ocr_single_page_text, _render_pdf_page_png(exam, 0, scale=2.0))
            f_key = pool.submit(_read_visual_key_with_gemini, key, speculative_version)
            ocr_cover = f_cover.result()
            visual_key_candidate = f_key.result()
        exam_pages = [ocr_cover]
        cover = ocr_cover
        detected_after_ocr = document_version(ocr_cover)
        if not version and detected_after_ocr and detected_after_ocr != speculative_version:
            visual_key_candidate = _read_visual_key_with_gemini(key, detected_after_ocr)
    elif exam_unusable:
        ocr_cover = _ocr_single_page_text(_render_pdf_page_png(exam, 0, scale=2.0))
        exam_pages = [ocr_cover]
        cover = ocr_cover
    elif key_unusable:
        detected_pre = document_version(next((t for t in exam_pages[:4] if t.strip()), ""))
        visual_key_candidate = _read_visual_key_with_gemini(key, version or detected_pre)

    if not cover.strip():
        raise ReviewRequired("Caderno ou gabarito sem texto.")

    detected = document_version(next(t for t in exam_pages[:4] if t.strip()))
    if detected and version and version != detected:
        raise ReviewRequired("Versão informada diverge do caderno.")

    if visual_key_candidate is not None:
        selected = visual_key_candidate
        provisional_flag = is_provisional(selected.label)
    else:
        # Some annexes repeat the heading and continue a table on the next page.
        for i in range(1, len(pages)):
            header = re.search(r"(?m)^ANEXO [IVX]+ - GABARITOS DEFINITIVOS.*$", pages[i])
            if header and header[0] in pages[i-1]:
                tail = re.match(r"\s*((?:\d+ - [A-EX*#]\s*)+)", pages[i][header.end():])
                if tail and int(tail[1].split()[0]) > 1:
                    pages[i-1] += "\n" + tail[1]
        options = [o for i, t in enumerate(pages, 1) for o in parse_page(t, i, language_block) if o.answers]
        selected = select_candidate(options, cover, version or detected)
        provisional_flag = is_provisional(pages[selected.page - 1], pages[0])

    count = len(selected.answers)
    match = re.search(r"\b(\d{1,3})(?: \([A-Z ]+\))?\s+QUESTOES (?:OBJETIVAS|DE MULTIPLA ESCOLHA)", cover)
    if match and int(match[1]) != count:
        raise ReviewRequired("Quantidade de respostas incompatível com a capa.")
    tf = bool(re.search(r"\bCERTO\b.{0,100}\bERRADO\b", cover, re.S))
    if tf and set(selected.answers) - set("CEX"):
        raise ReviewRequired("Alternativas incompatíveis com certo ou errado.")
    mode = "TRUE_FALSE" if tf else "MULTIPLE_CHOICE"
    choices = detect_choices(exam_pages, mode, selected.answers)
    weights = list(selected.weights)
    ranges = re.findall(r"(\d+) A (\d+) (\d+(?:,\d+)?) PONTO(?:S)? CADA", cover)
    if ranges:
        values = {}
        for a, b, points in ranges:
            for n in range(int(a), int(b)+1):
                if n in values:
                    raise ReviewRequired("Faixas de pesos repetidas.")
                values[n] = float(points.replace(",", "."))
        if set(values) != set(range(1, count+1)):
            raise ReviewRequired("Faixas de pesos incompletas.")
        weights = [values[i] for i in range(1, count+1)]
    return {"answers": selected.answers, "weights": weights, "page": selected.page, "role": selected.code,
            "mode": mode, "choices": choices,
            "provisional": provisional_flag,
            "version": selected.version or detected or version}
