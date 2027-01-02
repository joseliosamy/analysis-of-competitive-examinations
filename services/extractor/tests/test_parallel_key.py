from pathlib import Path
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from parallel_key import (
    Candidate,
    ReviewRequired,
    detect_choices,
    is_provisional,
    parse_page,
    parse_rows,
    select_candidate,
)
from parallel_reader import identify, PAIRS


@pytest.mark.parametrize("reverse", [False, True])
def test_fcc_code_beats_order_and_size(reverse):
    options = [Candidate("PERITO", "A"*60, 1, code="A01"),
               Candidate("TECNICO", "B"*60, 1, code="B02")]
    assert select_candidate(options[::-1] if reverse else options, "CADERNO B02").answers == "B"*60
    with pytest.raises(ReviewRequired):
        select_candidate(options, "CADERNO")
    with pytest.raises(ReviewRequired):
        select_candidate(options, "CADERNO B03")


def test_columns_and_version():
    candidates = parse_page("TIPO 1 TIPO 2\n1 A 1 B\n2 E 2 *", 1)
    assert select_candidate(candidates, "", "2").answers == "BX"
    with pytest.raises(ReviewRequired):
        select_candidate(candidates, "", "3")
    with pytest.raises(ReviewRequired):
        parse_page("TIPO 1 TIPO 2\n1 A 2 B", 1)


def test_same_length_versions_fail_closed_without_discriminating_version():
    options = [
        Candidate("VERSAO 1", "A" * 80, 1, version="1"),
        Candidate("VERSAO 2", "B" * 80, 1, version="2"),
        Candidate("VERSAO 3", "C" * 80, 2, version="3"),
        Candidate("VERSAO 4", "D" * 80, 2, version="4"),
    ]
    assert select_candidate(options, "CADERNO 80 QUESTOES", "1").answers == "A" * 80
    assert select_candidate(options, "CADERNO 80 QUESTOES", "4").answers == "D" * 80
    with pytest.raises(ReviewRequired):
        select_candidate(options, "CADERNO 80 QUESTOES", "")
    with pytest.raises(ReviewRequired):
        select_candidate(options, "CADERNO 80 QUESTOES", "5")


def test_language_block_disambiguates_repeated_31_to_40_and_fails_closed():
    lines = []
    for n in range(1, 31):
        lines.append(f"{n} A")
    for n in range(31, 41):
        lines.append(f"{n} B")  # block 0 (e.g. Spanish)
    for n in range(31, 41):
        lines.append(f"{n} C")  # block 1 (e.g. English)
    for n in range(41, 71):
        lines.append(f"{n} D")
    text = "\n".join(lines)
    assert parse_rows(text, language_block=None) == ("", ())
    block0, _ = parse_rows(text, language_block=0)
    block1, _ = parse_rows(text, language_block=1)
    assert len(block0) == len(block1) == 70
    assert block0[30:40] == "B" * 10
    assert block1[30:40] == "C" * 10


def test_artesp_same_length_cargos_discriminate_by_code():
    options = [
        Candidate("3 - AGENTE DE FISCALIZACAO - EXTERNO - PROMOCAO", "B" * 20, 2, code="3"),
        Candidate("4 - AGENTE DE FISCALIZACAO - INTERNO - PROMOCAO", "C" * 20, 2, code="4"),
    ]
    assert select_candidate(options, "3 - AGENTE DE FISCALIZACAO - EXTERNO").code == "3"
    assert select_candidate(options, "4 - AGENTE DE FISCALIZACAO - INTERNO").code == "4"
    with pytest.raises(ReviewRequired):
        select_candidate(options, "AGENTE DE FISCALIZACAO DE TRANSPORTE")


@pytest.mark.parametrize("text", ["1 A\n3 B", "1 A\n1 B", "1 2 3\nAB", "1 A 1,0\n2 B"])
def test_missing_or_ambiguous_rows_fail_closed(text):
    assert parse_rows(text) == ("", ())


def test_key_status_handles_standard_nonstandard_and_multipage_titles():
    assert is_provisional("GABARITOS PRELIMINARES")
    assert is_provisional("GABARITO DA PROVA OBJETIVA (PRELIMINAR)")
    assert is_provisional("DIVULGACAO PRELIMINAR DO GABARITO")
    assert is_provisional("GABARITO - PROVISORIO")
    # Multi-page provisional key where page 2 has only the table and page 1 has the title
    assert is_provisional("01 A 02 B 03 C", fallback_text="EDITAL 10/2026\nGABARITO PRELIMINAR")
    # Definitive notices referencing earlier provisional key stay definitive
    assert not is_provisional("GABARITO DEFINITIVO\nAPOS DIVULGACAO DO GABARITO PRELIMINAR")
    assert not is_provisional(
        "ANEXO II - GABARITOS DEFINITIVOS",
        fallback_text="JUSTIFICATIVAS DE GABARITOS PRELIMINARES",
    )
    assert not is_provisional("GABARITO OFICIAL APOS ANALISE E DECISAO DOS RECURSOS")


def test_detect_choices_infers_abcd_abcde_and_ce():
    assert detect_choices(["CERTO OU ERRADO"], "TRUE_FALSE", "CECX") == "CE"
    assert detect_choices(["4 (QUATRO) ALTERNATIVAS DE RESPOSTA"], "MULTIPLE_CHOICE", "ABCD") == "ABCD"
    assert detect_choices(["5 (CINCO) ALTERNATIVAS DE RESPOSTA"], "MULTIPLE_CHOICE", "ABCD") == "ABCDE"
    assert detect_choices(["CAPA", "A) um\nB) dois\nC) tres\nD) quatro"], "MULTIPLE_CHOICE", "ABCD") == "ABCD"
    assert detect_choices(["CAPA", "A) um\nB) dois\nC) tres\nD) quatro\nE) cinco"], "MULTIPLE_CHOICE", "ABCD") == "ABCDE"
    with pytest.raises(ReviewRequired):
        detect_choices(["4 (QUATRO) ALTERNATIVAS"], "MULTIPLE_CHOICE", "ABCE")


def test_no_invented_choices_or_unverified_identity():
    assert parse_rows("1 2 3 4\nCECX")[0] == "CECX"
    assert parse_rows("1 C 1,5\n2 # 2,0") == ("CX", (1.5, 2.0))
    assert identify(b"unknown", b"unknown") == {}
    assert len(PAIRS) == len({item["id"] for item in PAIRS.values()}) == 32


def test_uncatalogued_inss_2016_fixture_and_resaved_safety():
    import time
    from parallel_reader import LocalReader

    root = Path(__file__).resolve().parents[3]
    inss_dir = root / "poc" / "fixtures" / "inss-2016"
    exam_pdf = next(inss_dir.glob("pv_*.pdf"), None)
    key_pdf = next(inss_dir.glob("gab_*.pdf"), None)
    if exam_pdf and key_pdf:
        reader = LocalReader()
        res = reader.parse(exam_pdf.read_bytes(), key_pdf.read_bytes(), time.perf_counter())
        assert res["catalogVerified"] is False
        assert res["id"].startswith("generic:")
        assert len(res["answers"]) == 120
        assert res["mode"] == "TRUE_FALSE"
        assert res["choices"] == "CE"
        assert res["provisional"] is False
        assert res["cached"] is False
        res2 = reader.parse(exam_pdf.read_bytes(), key_pdf.read_bytes(), time.perf_counter())
        assert res2["cached"] is True

    # Re-saved INSS 2012 (different SHA-256) still resolves B02 safely outside the catalog
    inss12_exam = root / "provas" / "03-fcc" / "2012-inss-tecnico-seguro-social-prova.pdf"
    inss12_key = root / "provas" / "03-fcc" / "2012-inss-tecnico-seguro-social-gabarito.pdf"
    if inss12_exam.exists() and inss12_key.exists():
        res = LocalReader().parse(
            inss12_exam.read_bytes() + b"\n%resaved\n",
            inss12_key.read_bytes() + b"\n%resaved\n",
            time.perf_counter(),
        )
        assert res["catalogVerified"] is False
        assert res["role"] == "B02"
        assert len(res["answers"]) == 60
        assert res["choices"] == "ABCDE"

    # Re-saved TJSP 2013 (4 versions in key, no version on cover) MUST fail closed outside catalog
    tjsp13_exam = root / "provas" / "04-vunesp" / "2013-tj-sp-escrevente-tecnico-judiciario-prova.pdf"
    tjsp13_key = root / "provas" / "04-vunesp" / "2013-tj-sp-escrevente-tecnico-judiciario-gabarito.pdf"
    if tjsp13_exam.exists() and tjsp13_key.exists():
        with pytest.raises(ReviewRequired):
            LocalReader().parse(
                tjsp13_exam.read_bytes() + b"\n%resaved\n",
                tjsp13_key.read_bytes() + b"\n%resaved\n",
                time.perf_counter(),
            )


def test_cover_metadata_and_weight_range_discipline_merging():
    from parallel_key import (
        _canonicalize_board,
        _extract_deterministic_cover_metadata,
        _merge_disciplines_from_weight_ranges,
        normalize,
    )

    cover = normalize(
        "IBGE - INSTITUTO BRASILEIRO DE GEOGRAFIA E ESTATISTICA\n"
        "GABARITO 1\nPROVA BRANCA\nMAIO / 2010\nRECENSEADOR\nFUNDACAO CESGRANRIO"
    )
    meta = _extract_deterministic_cover_metadata(cover, version="1")
    assert meta["institution"] == "IBGE"
    assert meta["role"] == "Recenseador"
    assert meta["board"] == "Cesgranrio"
    assert meta["examYear"] == 2010
    assert meta["originalExamDate"] == "Maio/2010"
    assert meta["bookletVersion"] == "Prova Branca · Gabarito 1"
    assert _canonicalize_board("FUNDAÇÃO CESGRANRIO") == "Cesgranrio"

    weights, disciplines = _merge_disciplines_from_weight_ranges(
        [
            {"from": 1, "to": 5, "weight": 1.0, "discipline": "LÍNGUA PORTUGUESA"},
            {"from": 6, "to": 10, "weight": 2.0, "discipline": "Língua Portuguesa"},
            {"from": 11, "to": 15, "weight": 1.5, "discipline": "MATEMÁTICA"},
            {"from": 16, "to": 20, "weight": 2.5, "discipline": "Matemática"},
        ],
        count=20,
    )
    assert len(weights) == 20
    assert sum(weights) == 35.0
    assert disciplines == [
        {"name": "Língua Portuguesa", "from": 1, "to": 10},
        {"name": "Matemática", "from": 11, "to": 20},
    ]
