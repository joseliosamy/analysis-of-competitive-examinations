from __future__ import annotations

from pathlib import Path

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from extractors.multiple_choice import (
    extract_multi_booklet_keys_from_pdf,
    extract_multi_booklet_keys_from_text,
)


def _escape(raw: str) -> bytes:
    return (
        raw.encode("cp1252", errors="replace")
        .replace(b"\\", b"\\\\")
        .replace(b"(", b"\\(")
        .replace(b")", b"\\)")
    )


def _build_4col_ibge_key_pdf(dest: Path) -> None:
    """Gera PDF real de 1 pagina com 4 colunas lado a lado reproduzindo gabaritos_ibge.pdf."""
    writer = PdfWriter()
    page = writer.add_blank_page(width=595, height=842)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        }
    )
    font_ref = writer._add_object(font)
    page[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font_ref})}
    )

    letters_branca = ["B", "D", "C", "C", "C"]
    letters_amarela = ["D", "A", "B", "E", "C"]
    letters_verde = ["A", "C", "D", "B", "E"]
    letters_azul = ["C", "E", "A", "D", "B"]

    def make_items(base: list[str], overrides: dict[int, str]) -> list[str]:
        out: list[str] = []
        for n in range(1, 51):
            val = overrides.get(n, base[(n - 1) % len(base)])
            out.append(val)
        return out

    columns = [
        ("GABARITO 1 - BRANCA", 30, make_items(letters_branca, {1: "B", 28: "A", 36: "B", 37: "Anul", 40: "D", 50: "C"})),
        ("GABARITO 2 - AMARELA", 170, make_items(letters_amarela, {1: "D", 37: "Anul", 50: "A"})),
        ("GABARITO 3 - VERDE", 310, make_items(letters_verde, {1: "A", 37: "Anul", 50: "E"})),
        ("GABARITO 4 - AZUL", 450, make_items(letters_azul, {1: "C", 37: "Anul", 50: "D"})),
    ]

    cmds: list[bytes] = [b"BT", b"/F1 8 Tf"]
    for header, x, answers in columns:
        y = 800
        cmds.append(f"1 0 0 1 {x} {y} Tm (".encode("ascii") + _escape(header) + b") Tj")
        y -= 18
        for n, ans in enumerate(answers, start=1):
            if n in (36, 37, 38, 39, 40, 50):
                # Reproduz quebra de linha real "36-\nB", "37-\nAnul", "50-\nC"
                cmds.append(f"1 0 0 1 {x} {y} Tm (".encode("ascii") + _escape(f"{n}-") + b") Tj")
                y -= 8
                cmds.append(f"1 0 0 1 {x} {y} Tm (".encode("ascii") + _escape(ans) + b") Tj")
                y -= 10
            else:
                cmds.append(f"1 0 0 1 {x} {y} Tm (".encode("ascii") + _escape(f"{n} - {ans}") + b") Tj")
                y -= 12
    cmds.append(b"ET")

    stream = DecodedStreamObject()
    stream.set_data(b"\n".join(cmds))
    page[NameObject("/Contents")] = writer._add_object(stream)
    with dest.open("wb") as fh:
        writer.write(fh)


def test_ibge_4_columns_pdf_segments_and_matches_preferred_booklet(tmp_path: Path) -> None:
    pdf_path = tmp_path / "gabaritos_ibge_4col.pdf"
    _build_4col_ibge_key_pdf(pdf_path)

    res_branca = extract_multi_booklet_keys_from_pdf(
        pdf_path,
        board_id="CESGRANRIO",
        expected_questions=50,
        version_type="FINAL",
        preferred_booklet="Prova Branca - Gabarito 1",
    )
    detected = res_branca.diagnostics["detected_booklets"]
    assert set(detected.keys()) == {
        "GABARITO 1 - BRANCA",
        "GABARITO 2 - AMARELA",
        "GABARITO 3 - VERDE",
        "GABARITO 4 - AZUL",
    }
    for name, rows in detected.items():
        assert len(rows) == 50, f"Caderno {name} esperava 50 itens, obteve {len(rows)}"

    assert res_branca.diagnostics["selected_booklet"] == "GABARITO 1 - BRANCA"
    assert res_branca.answers[1] == {"status": "VALID", "value": "B"}
    assert res_branca.answers[28] == {"status": "VALID", "value": "A"}
    assert res_branca.answers[36] == {"status": "VALID", "value": "B"}
    assert res_branca.answers[37] == {"status": "VOID", "value": None}
    assert res_branca.answers[40] == {"status": "VALID", "value": "D"}
    assert res_branca.answers[50] == {"status": "VALID", "value": "C"}
    assert res_branca.missing_numbers == []

    res_azul = extract_multi_booklet_keys_from_pdf(
        pdf_path,
        board_id="CESGRANRIO",
        expected_questions=50,
        version_type="FINAL",
        preferred_booklet="Prova Azul",
    )
    assert res_azul.diagnostics["selected_booklet"] == "GABARITO 4 - AZUL"
    assert res_azul.answers[1] == {"status": "VALID", "value": "C"}
    assert res_azul.answers[37] == {"status": "VOID", "value": None}
    assert res_azul.answers[50] == {"status": "VALID", "value": "D"}


def test_multi_booklet_text_fallback_handles_multiline_pairs() -> None:
    text = (
        "GABARITO 1 - BRANCA\n"
        "1-B\n2-D\n36-\nB\n37-\nAnul\n40-\nD\n50-\nC\n"
        "GABARITO 4 - AZUL\n"
        "1-C\n2-E\n36-\nA\n37-\nAnul.\n40-\nB\n50-\nD\n"
    )
    res = extract_multi_booklet_keys_from_text(
        text,
        board_id="CESGRANRIO",
        expected_questions=0,
        version_type="FINAL",
        preferred_booklet="Prova Azul",
    )
    assert res.diagnostics["selected_booklet"] == "GABARITO 4 - AZUL"
    assert res.answers[1] == {"status": "VALID", "value": "C"}
    assert res.answers[37] == {"status": "VOID", "value": None}
    assert res.answers[50] == {"status": "VALID", "value": "D"}
