"""Leitor OMR deterministico (OpenCV) para folha de respostas Cebraspe 4x30."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy as np


@dataclass
class OMRItemResult:
    number: int
    status: str  # ANSWERED | BLANK | UNREADABLE
    value: str | None  # TRUE | FALSE | None
    fill_c: float
    fill_e: float
    fill_mid: float
    highlight_color: str  # GREEN | RED | NONE
    needs_review: bool = False
    review_reason: str | None = None
    crop_path: str | None = None


@dataclass
class OMRExtractionResult:
    items: dict[int, OMRItemResult] = field(default_factory=dict)
    unreadable_numbers: list[int] = field(default_factory=list)
    black_bars_detected: list[dict[str, int]] = field(default_factory=list)
    diagnostics: dict[str, Any] = field(default_factory=dict)


def _find_vertical_clusters(mask_proj: np.ndarray, threshold: float, max_gap: int = 4) -> list[int]:
    xs = np.where(mask_proj > threshold)[0]
    if len(xs) == 0:
        return []
    groups: list[list[int]] = [[int(xs[0])]]
    for x in xs[1:]:
        if int(x) - groups[-1][-1] <= max_gap:
            groups[-1].append(int(x))
        else:
            groups.append([int(x)])
    return [round(sum(g) / len(g)) for g in groups]


def _detect_columns(gray: np.ndarray) -> list[dict[str, int]]:
    """
    Detecta automaticamente as 4 colunas (QUESTAO | C | E) da folha 4x30.
    Retorna lista de 4 dicts com x_left, x_q_end, x_c_center, x_e_center, x_right.
    """
    h, w = gray.shape
    cols: list[dict[str, int]] = []

    # Divide a folha em 4 faixas horizontais aproximadas e refina os limites de cada bloco
    approx_ranges = [
        (0, int(w * 0.25)),
        (int(w * 0.25), int(w * 0.50)),
        (int(w * 0.50), int(w * 0.75)),
        (int(w * 0.75), w),
    ]

    for c_idx, (ax0, ax1) in enumerate(approx_ranges):
        sub = gray[:, ax0:ax1]
        # Ignora faixas pretas na deteccao de bordas verticais
        vert_dark = (sub < 145).astype(np.uint8)
        proj = vert_dark.sum(axis=0)
        xs = _find_vertical_clusters(proj, threshold=h * 0.42, max_gap=4)
        abs_xs = [ax0 + x for x in xs]

        # Encontra a borda direita da coluna QUESTAO (perto do meio do bloco)
        # e a borda direita da coluna E (perto do final do bloco)
        bw = ax1 - ax0
        x_q_end = min(
            [x for x in abs_xs if ax0 + bw * 0.35 <= x <= ax0 + bw * 0.62],
            default=ax0 + int(bw * 0.48),
            key=lambda x: abs(x - (ax0 + bw * 0.47)),
        )
        x_right = max(
            [x for x in abs_xs if x >= ax0 + bw * 0.85],
            default=ax1 - 4,
        )
        x_left = min(
            [x for x in abs_xs if x <= ax0 + bw * 0.20],
            default=ax0 + 4,
        )

        # Largura util da area C + E dividida igualmente em 2 sub-colunas
        ce_width = max(40, x_right - x_q_end)
        x_mid = x_q_end + ce_width / 2.0
        cols.append(
            {
                "col_index": c_idx,
                "x_left": int(x_left),
                "x_q_end": int(x_q_end),
                "x_c_center": round(x_q_end + ce_width * 0.25),
                "x_mid": round(x_mid),
                "x_e_center": round(x_q_end + ce_width * 0.75),
                "x_right": int(x_right),
            }
        )

    return cols


def _detect_black_bar(gray: np.ndarray, col: dict[str, int]) -> tuple[int, int] | None:
    """Detecta a faixa preta horizontal de tarja em cada coluna, se presente."""
    sub = gray[:, col["x_left"] : col["x_right"]]
    row_very_dark = (sub < 35).mean(axis=1)
    ys = np.where(row_very_dark > 0.55)[0]
    if len(ys) < 6:
        return None
    return (int(ys[0]), int(ys[-1]))


def _detect_highlight_color(bgr_roi: np.ndarray) -> str:
    """
    Detecta cor de marca-texto (GREEN, RED, NONE) apenas como flag de conferencia cruzada.
    Nunca substitui a leitura real das bolhas.
    """
    if bgr_roi.size == 0:
        return "NONE"
    hsv = cv2.cvtColor(bgr_roi, cv2.COLOR_BGR2HSV)
    h_ch, s_ch, v_ch = cv2.split(hsv)

    # Marca-texto verde fluorescente: matiz ~35..85, saturacao media/alta, brilho alto
    green_mask = (h_ch >= 35) & (h_ch <= 88) & (s_ch >= 70) & (v_ch >= 110)
    # Marca-texto vermelho/laranja fluorescente: matiz ~0..18 ou ~162..179
    red_mask = ((h_ch <= 18) | (h_ch >= 162)) & (s_ch >= 80) & (v_ch >= 110)

    green_ratio = float(green_mask.mean())
    red_ratio = float(red_mask.mean())

    if green_ratio > 0.22 and green_ratio > red_ratio:
        return "GREEN"
    if red_ratio > 0.22 and red_ratio > green_ratio:
        return "RED"
    return "NONE"


def _measure_bubble_dark_ink(bgr_patch: np.ndarray) -> float:
    """
    Mede a fracao de tinta escura (caneta azul/preta) dentro da regiao da bolha.
    Usa o canal de luminancia L* (CIE Lab) + V (HSV) para neutralizar marca-texto
    verde/vermelho fluorescente (que possui alta luminancia mesmo sendo saturado).
    """
    if bgr_patch.size == 0:
        return 0.0
    lab = cv2.cvtColor(bgr_patch, cv2.COLOR_BGR2LAB)
    l_ch = lab[:, :, 0]
    hsv = cv2.cvtColor(bgr_patch, cv2.COLOR_BGR2HSV)
    v_ch = hsv[:, :, 2]

    # Tinta escura de caneta tem L* baixo (< 110) e V baixo (< 118) mesmo sobre marca-texto
    ink_mask = (l_ch < 110) & (v_ch < 118)
    return float(ink_mask.mean())


def _sample_circular_patch(bgr: np.ndarray, cx: int, cy: int, radius: int) -> np.ndarray:
    """Recorta o interior circular ao redor do centro (cx, cy), evitando bordas do circulo."""
    h, w = bgr.shape[:2]
    x0 = max(0, cx - radius)
    x1 = min(w, cx + radius + 1)
    y0 = max(0, cy - radius)
    y1 = min(h, cy + radius + 1)
    return bgr[y0:y1, x0:x1]


def _detect_row_centers_for_column(
    gray: np.ndarray,
    col: dict[str, int],
    black_bar: tuple[int, int] | None,
    y_start_override: int | None = None,
    y_end_override: int | None = None,
    rows_per_col: int = 30,
) -> list[int]:
    """
    Calcula os 30 centros verticais das linhas de cada coluna usando as bordas
    de cabecalho/rodape e compensando a presenca da faixa preta sem deslocar indices.
    """
    h = gray.shape[0]
    if y_start_override is not None:
        y_start = y_start_override
    else:
        header_sub = gray[20:65, col["x_left"] : col["x_right"]]
        header_lines = np.where((header_sub < 140).mean(axis=1) > 0.50)[0]
        y_start = int(header_lines[-1] + 21) if len(header_lines) else 38

    if y_end_override is not None:
        y_end = y_end_override
    else:
        bottom_sub = gray[h - 25 : h, col["x_left"] : col["x_right"]]
        bottom_lines = np.where((bottom_sub < 150).mean(axis=1) > 0.50)[0]
        y_end = int(h - 25 + bottom_lines[-1]) if len(bottom_lines) else h - 5

    # Na folha real:
    #   Col 1 (1..30):   tarja entre 25 e 26 (25 linhas acima, 5 abaixo)
    #   Col 2 (31..60):  tarja entre 57 e 58 (27 linhas acima, 3 abaixo)
    #   Col 3 (61..90):  tarja entre 87 e 88 (27 linhas acima, 3 abaixo)
    #   Col 4 (91..120): tarja entre 117 e 118 (27 linhas acima, 3 abaixo)
    if black_bar is not None:
        bar_y0, bar_y1 = black_bar
        avg_pitch = (y_end - y_start) / float(rows_per_col)
        est_rows_above = round((bar_y0 - y_start) / avg_pitch)
        est_rows_below = rows_per_col - est_rows_above
        if 1 <= est_rows_above < rows_per_col and est_rows_below >= 1:
            pitch_above = (bar_y0 - y_start) / float(est_rows_above)
            pitch_below = (y_end - bar_y1) / float(est_rows_below)
            centers: list[int] = []
            for i in range(est_rows_above):
                centers.append(round(y_start + (i + 0.5) * pitch_above))
            for i in range(est_rows_below):
                centers.append(round(bar_y1 + (i + 0.5) * pitch_below))
            if len(centers) == rows_per_col:
                return centers

    pitch = (y_end - y_start) / float(rows_per_col)
    return [round(y_start + (i + 0.5) * pitch) for i in range(rows_per_col)]


def extract_cebraspe_omr(
    image_path: str | Path,
    crops_dir: str | Path | None = None,
    official_answers: dict[int, dict[str, Any]] | None = None,
    fill_threshold: float = 0.28,
    ambiguous_band: tuple[float, float] = (0.19, 0.28),
) -> OMRExtractionResult:
    """
    Executa leitura OMR deterministica das 120 bolhas C/E da folha Cebraspe 4x30.
    """
    path = Path(image_path)
    bgr = cv2.imread(str(path))
    if bgr is None:
        raise ValueError(f"Nao foi possivel ler a imagem da folha de respostas: {path}")

    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    cols = _detect_columns(gray)
    result = OMRExtractionResult()

    out_crops = Path(crops_dir) if crops_dir else None
    if out_crops:
        out_crops.mkdir(parents=True, exist_ok=True)

    # Raio interno da bolha (evita borda circular preta impressa e numeros a esquerda)
    bubble_radius = max(5, round(bgr.shape[1] * 0.011))

    # Encontra o fim do cabecalho ("QUESTAO | C | E") filtrando marca-texto colorido
    # para nao confundir a linha 1 destacada em vermelho/verde com a borda do cabecalho.
    h_img = gray.shape[0]
    y_start_fallback = round(h_img * 0.046)  # ~38px em folha 822px
    for col in cols:
        c_idx = col["col_index"]
        black_bar = _detect_black_bar(gray, col)
        if black_bar is not None:
            result.black_bars_detected.append(
                {"column": c_idx + 1, "y0": black_bar[0], "y1": black_bar[1]}
            )

        # Borda inferior real da folha
        bottom_sub = gray[h_img - 25 : h_img, col["x_left"] : col["x_right"]]
        bottom_lines = np.where((bottom_sub < 150).mean(axis=1) > 0.50)[0]
        col_y_end = int(h_img - 25 + bottom_lines[-1]) if len(bottom_lines) else h_img - 5

        row_centers = _detect_row_centers_for_column(
            gray,
            col,
            black_bar,
            y_start_override=y_start_fallback,
            y_end_override=col_y_end,
            rows_per_col=30,
        )

        for r_idx, cy in enumerate(row_centers):
            q_num = c_idx * 30 + r_idx + 1

            # Recortes internos de C, E e regiao intermediaria (detecta rasura que atravessa C->E)
            patch_c = _sample_circular_patch(bgr, col["x_c_center"], cy, bubble_radius)
            patch_e = _sample_circular_patch(bgr, col["x_e_center"], cy, bubble_radius)
            patch_mid = _sample_circular_patch(bgr, col["x_mid"], cy, max(4, bubble_radius - 1))

            fill_c = _measure_bubble_dark_ink(patch_c)
            fill_e = _measure_bubble_dark_ink(patch_e)
            fill_mid = _measure_bubble_dark_ink(patch_mid)

            # Cor do marca-texto apenas na faixa das questoes (conferencia cruzada opcional)
            y0_roi = max(0, cy - 8)
            y1_roi = min(bgr.shape[0], cy + 8)
            roi_full = bgr[y0_roi:y1_roi, col["x_left"] : col["x_right"]]
            highlight = _detect_highlight_color(roi_full)

            # Classificacao deterministica pelas bolhas C e E
            c_filled = fill_c >= fill_threshold
            e_filled = fill_e >= fill_threshold
            c_ambig = ambiguous_band[0] <= fill_c < ambiguous_band[1]
            e_ambig = ambiguous_band[0] <= fill_e < ambiguous_band[1]
            # Rasura atravessando C->E OU ambas bolhas com tinta escura significativa -> BLANK
            both_marked = (fill_c >= 0.18 and fill_e >= 0.18) or (
                fill_mid >= 0.09 and (fill_c >= 0.18 or fill_e >= 0.18)
            )

            needs_review = False
            review_reason: str | None = None

            if both_marked or (c_filled and e_filled):
                # Ambas marcadas ou rasura continua atravessando C e E -> em branco
                status, value = "BLANK", None
            elif not c_filled and not e_filled:
                if c_ambig or e_ambig:
                    status, value = "UNREADABLE", None
                    needs_review = True
                    review_reason = (
                        f"Densidade ambigua nas bolhas (C={fill_c:.2f}, E={fill_e:.2f})."
                    )
                else:
                    status, value = "BLANK", None
            elif c_filled and not e_filled:
                if e_ambig:
                    status, value = "UNREADABLE", None
                    needs_review = True
                    review_reason = f"Bolha C preenchida, mas E ambigua (C={fill_c:.2f}, E={fill_e:.2f})."
                else:
                    status, value = "ANSWERED", "TRUE"
            else:
                if c_ambig:
                    status, value = "UNREADABLE", None
                    needs_review = True
                    review_reason = f"Bolha E preenchida, mas C ambigua (C={fill_c:.2f}, E={fill_e:.2f})."
                else:
                    status, value = "ANSWERED", "FALSE"

            # Conferencia cruzada opcional com o grifo colorido (nunca altera status/valor)
            if official_answers and q_num in official_answers and highlight != "NONE":
                gab = official_answers[q_num]
                is_void = gab["status"] == "VOID"
                gab_val = gab.get("value")
                if status == "ANSWERED" and not is_void:
                    matches = value == gab_val
                    if highlight == "GREEN" and not matches:
                        needs_review = True
                        review_reason = f"Divergencia visual: bolha={value} vs gabarito={gab_val} com grifo VERDE."
                    elif highlight == "RED" and matches:
                        needs_review = True
                        review_reason = f"Divergencia visual: bolha={value} vs gabarito={gab_val} com grifo VERMELHO."
                elif status == "BLANK" and highlight in {"GREEN", "RED"}:
                    needs_review = True
                    review_reason = f"Divergencia visual: lido BLANK mas linha possui grifo {highlight}."

            if status == "UNREADABLE":
                result.unreadable_numbers.append(q_num)

            crop_path_str: str | None = None
            if (needs_review or status == "UNREADABLE") and out_crops is not None:
                y0_c = max(0, cy - 15)
                y1_c = min(bgr.shape[0], cy + 15)
                x0_c = max(0, col["x_left"] - 6)
                x1_c = min(bgr.shape[1], col["x_right"] + 6)
                crop_file = out_crops / f"q{q_num:03d}.png"
                cv2.imwrite(str(crop_file), bgr[y0_c:y1_c, x0_c:x1_c])
                crop_path_str = str(crop_file)

            result.items[q_num] = OMRItemResult(
                number=q_num,
                status=status,
                value=value,
                fill_c=round(fill_c, 3),
                fill_e=round(fill_e, 3),
                fill_mid=round(fill_mid, 3),
                highlight_color=highlight,
                needs_review=needs_review,
                review_reason=review_reason,
                crop_path=crop_path_str,
            )

    result.diagnostics = {
        "image_width": int(bgr.shape[1]),
        "image_height": int(bgr.shape[0]),
        "columns_detected": len(cols),
        "black_bars_detected": result.black_bars_detected,
        "total_items": len(result.items),
        "answered_count": sum(1 for i in result.items.values() if i.status == "ANSWERED"),
        "blank_count": sum(1 for i in result.items.values() if i.status == "BLANK"),
        "unreadable_count": len(result.unreadable_numbers),
        "review_flagged": sorted(k for k, v in result.items.items() if v.needs_review),
    }
    return result
