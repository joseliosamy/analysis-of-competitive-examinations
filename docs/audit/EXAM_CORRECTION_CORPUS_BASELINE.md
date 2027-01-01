# Leitura inicial das 30 provas locais

## O que o teste mede

Uma execução local do leitor Python para cada par de PDFs, antes da reescrita prevista no [plano do motor](../architecture/EXAM_CORRECTION_CORPUS_PLAN.md). O teste escolheu o leitor pelo caderno e o reutilizou no gabarito, sem informar cargo, caderno ou quantidade esperada no gabarito. Processou os arquivos em sequência, sem OCR externo, IA, navegador ou gravação de notas. A aplicação completa usa caminhos adicionais. Não se pode usar a soma dos tempos abaixo como tempo até a nota.

## Resultados

- Em 19 dos 30 pares os números de questão encontrados no caderno e no gabarito divergiram. Em 2 dos 30 o leitor não obteve nenhuma resposta do gabarito.
- Em 6 dos 30 pares pelo menos um dos PDFs levou mais de 8 segundos para ser lido isoladamente. Os tempos dependem do computador e da carga durante esta execução.
- O leitor genérico foi selecionado para 26 dos 30 cadernos. Essa escolha isoladamente não determina se a leitura está correta.
- A coincidência numérica não garante correspondência de enunciados, alternativas ou gabaritos. Nenhuma prova é declarada aprovada por este levantamento.

Na tabela, **Itens** conta os números extraídos do caderno. **Sem opções** conta itens sem nenhuma alternativa registrada em cadernos interpretados como múltipla escolha. O traço indica que o leitor tratou o caderno como certo ou errado. **Chave** conta entradas extraídas do gabarito, inclusive anulações. **Dif.** conta números presentes em apenas um dos arquivos. Os tempos são em segundos.

| Pasta | Prova | Leitor | Itens | Sem opções | Chave | Dif. | Caderno (s) | Gabarito (s) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| cebraspe | 2025-bcb-procap | GENERIC_MC | 40 | 40 | 0 | 40 | 4,32 | 0,16 |
| cebraspe | 2025-inss-curso-formacao-3-turma | CEBRASPE | 119 | — | 120 | 1 | 3,41 | 0,07 |
| fgv | 2024-tce-pa-auditor-controle-externo-adm-tipo-1 | FGV | 100 | 0 | 100 | 0 | 8,22 | 8,11 |
| fgv | 2025-mpu-analista-arquivologia-tipo-1 | GENERIC_MC | 80 | 0 | 80 | 0 | 5,46 | 17,57 |
| fcc | 2010-mpe-rn-agente-administrativo | GENERIC_MC | 50 | 0 | 50 | 0 | 3,34 | 0,04 |
| fcc | 2012-inss-tecnico-seguro-social | GENERIC_MC | 60 | 0 | 80 | 20 | 3,27 | 0,24 |
| vunesp | 2013-tj-sp-escrevente-tecnico-judiciario | GENERIC_MC | 80 | 0 | 80 | 0 | 3,84 | 0,96 |
| vunesp | 2014-tj-sp-escrevente-tecnico-judiciario | GENERIC_MC | 99 | 0 | 100 | 1 | 5,72 | 1,42 |
| cesgranrio | 2023-banco-do-brasil-agente-comercial-prova-a-gab1 | CESGRANRIO | 70 | 5 | 70 | 0 | 4,61 | 1,31 |
| cesgranrio | 2023-banco-do-brasil-agente-tecnologia-ti-gab1 | CESGRANRIO | 67 | 4 | 70 | 3 | 5,09 | 1,28 |
| ibfc | 2014-pc-se-agente-policia-judiciaria | GENERIC_MC | 67 | 0 | 69 | 4 | 2,99 | 1,67 |
| ibfc | 2014-pc-se-escrivao-substituto | GENERIC_MC | 69 | 0 | 70 | 1 | 2,96 | 0,79 |
| iades | 2025-esp-df-prova-objetiva-tipo-a | GENERIC_MC | 39 | 0 | 40 | 1 | 3,89 | 0,76 |
| iades | 2025-mte-curso-formacao-aft | GENERIC_MC | 58 | 0 | 60 | 2 | 13,28 | 0,15 |
| consulplan | 2009-sejuc-rn-agente-penitenciario | GENERIC_MC | 60 | 0 | 56 | 4 | 12,62 | 0,58 |
| consulplan | 2013-pm-to-soldado-policia-militar | GENERIC_MC | 60 | 0 | 26 | 34 | 10,81 | 1,07 |
| fundatec | 2026-al-rs-administracao | GENERIC_MC | 30 | 0 | 30 | 0 | 2,55 | 1,48 |
| fundatec | 2026-artesp-agente-fiscalizacao-transporte | GENERIC_MC | 20 | 0 | 21 | 1 | 1,83 | 4,18 |
| fepese | 2010-al-sc-analista-de-sistemas | GENERIC_MC | 50 | 0 | 50 | 0 | 3,34 | 0,50 |
| fepese | 2010-al-sc-tecnico-legislativo | GENERIC_MC | 50 | 0 | 50 | 0 | 2,76 | 0,49 |
| esaf | 2014-ministerio-fazenda-assistente-tecnico-adm | GENERIC_MC | 70 | 0 | 70 | 0 | 6,55 | 0,70 |
| esaf | 2014-receita-federal-auditor-fiscal-prova-01 | GENERIC_MC | 70 | 0 | 38 | 32 | 7,00 | 0,34 |
| funrio | 2017-pm-go-aspirante-policia-militar | GENERIC_MC | 50 | 0 | 30 | 20 | 4,54 | 1,61 |
| funrio | 2017-pm-go-soldado-policia-militar | GENERIC_MC | 50 | 0 | 50 | 0 | 3,71 | 0,50 |
| cetro | 2010-anvisa-tecnico-administrativo | GENERIC_MC | 80 | 0 | 80 | 0 | 8,12 | 0,16 |
| cetro | 2013-anvisa-tecnico-administrativo-area-1 | GENERIC_MC | 80 | 0 | 0 | 80 | 4,65 | 0,33 |
| copeve-ufal | 2026-ifal-exame-selecao-tecnico-integrado-tipo-1 | GENERIC_MC | 25 | 0 | 40 | 15 | 4,23 | 0,74 |
| copeve-ufal | 2026-ufal-letras-libras-lingua-portuguesa | GENERIC_MC | 14 | 0 | 20 | 6 | 4,13 | 0,28 |
| iaupe | 2026-prefeitura-limoeiro-guarda-municipal-cad01 | GENERIC_MC | 40 | 0 | 50 | 10 | 2,85 | 0,17 |
| iaupe | 2026-ses-pe-residencia-medica-grupo-01 | GENERIC_MC | 75 | 0 | 100 | 25 | 5,94 | 0,28 |

## Caso confirmado de troca de cargo

No INSS de 2012 o caderno indica Técnico do Seguro Social, B02, tipo 001. A página do gabarito traz primeiro as 80 respostas de Perito (A01), depois as 60 de Técnico (B02). Uma segunda verificação separou os dois blocos diretamente pelos títulos, sem usar o leitor de gabaritos para montar a referência.

A função do serviço de extração devolveu as 80 respostas de A01 nas três tentativas abaixo, inclusive ao receber B02. Somente 11 coincidiam com B02. Descartar as últimas 20 respostas ainda deixaria 49 divergências. O teste cobre a extração e não consultou notas existentes.

## Como repetir

Executar os trechos abaixo com o Python do ambiente do extrator a partir da raiz do projeto original. A execução registrada usou `poc/.venv/Scripts/python.exe` e os caminhos relativos de `provas/`. O primeiro trecho percorre os cadernos e o segundo isola a troca de cargo.

```python
import sys, logging, time
from pathlib import Path
sys.path.insert(0, "services/extractor")
logging.disable(logging.WARNING)
from extractors.registry import extract_exam_with_fallback
for f in sorted(Path("provas").glob("*/*-prova.pdf")):
    key = f.with_name(f.name.removesuffix("-prova.pdf") + "-gabarito.pdf")
    t = time.perf_counter()
    try:
        ext, exam = extract_exam_with_fallback(f)
        t1 = time.perf_counter()
        empty = "-" if ext.evaluation_mode == "TRUE_FALSE" else sum(not q.alternatives for q in exam.questions.values())
        result = ext.extract_key(key, expected_questions=0)
        t2 = time.perf_counter()
        print(f.parent.name, f.stem.removesuffix("-prova"), ext.board_id, len(exam.questions), empty, len(result.answers), len(set(exam.questions)^set(result.answers)), round(t1-t,2), round(t2-t1,2), flush=True)
    except Exception as exc:
        print(f.name, type(exc).__name__, str(exc)[:160], flush=True)
```

```python
import pathlib,logging,sys,re,pdfplumber
logging.disable(logging.WARNING)
sys.path.insert(0,'services/extractor')
from app import _run_key_extraction
f=next(pathlib.Path('provas').glob('03-fcc/2012*gabarito.pdf'))
with pdfplumber.open(f) as doc:
    refs=[{int(n):v for n,v in re.findall(r'(\d{3})\s*-\s*([A-E])',a)} for a in doc.pages[0].extract_text().split('Tipo gabarito 1')[1:]]
assert [len(r) for r in refs]==[80,60]
for count,selection in [(120,''),(60,''),(60,'B02')]:
    k=_run_key_extraction(f.read_bytes(),count,'FINAL','AUTO',allow_ocr=False,preferred_booklet=selection)
    actual={i["n"]:i["value"] for i in k["items"]}
    print(count,selection,k['board'],len(actual),[sum(actual.get(i)==v for i,v in r.items()) for r in refs])
```
