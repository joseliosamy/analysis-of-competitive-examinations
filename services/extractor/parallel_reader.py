"""Separate local PDF process. Never accepts, stores or transmits candidate answers."""
from __future__ import annotations

import hashlib
import base64
import json
import sys
import time
from pathlib import Path

from parallel_key import AmbiguousVersionError, ReviewRequired, read_pair

HERE = Path(__file__).resolve().parent
PAIRS = {entry["exam"]: entry for entry in json.loads((HERE / "verified_pairs.json").read_text("utf-8"))}
KNOWN_KEYS = {entry["key"] for entry in PAIRS.values()}


def identify(exam: bytes, key: bytes) -> dict:
    exam_id = hashlib.sha256(exam).hexdigest()
    key_id = hashlib.sha256(key).hexdigest()
    entry = PAIRS.get(exam_id)
    if entry and entry["key"] == key_id:
        return entry
    if entry or key_id in KNOWN_KEYS:
        raise ReviewRequired("Este par de arquivos não corresponde ao catálogo verificado.")
    return {}


def generic_pair_id(exam: bytes, key: bytes) -> str:
    exam_short = hashlib.sha256(exam).hexdigest()[:12]
    key_short = hashlib.sha256(key).hexdigest()[:12]
    return f"generic:{exam_short}:{key_short}"


class LocalReader:
    """A short-lived cache per process. Cache exact public pairs only."""
    def __init__(self, max_entries: int = 64):
        self.cache: dict[str, dict] = {}
        self.max_entries = max_entries

    def _store(self, key: str, data: dict) -> None:
        if len(self.cache) >= self.max_entries and key not in self.cache:
            oldest = next(iter(self.cache))
            self.cache.pop(oldest, None)
        self.cache[key] = data

    def parse(
        self,
        exam: bytes,
        key: bytes,
        started: float,
        *,
        allow_generic: bool = True,
        version_override: str = "",
    ) -> dict:
        profile = identify(exam, key)
        catalog_verified = bool(profile)
        if not catalog_verified and not allow_generic:
            raise ReviewRequired("Par de documentos ainda não verificado.")
        effective_version = profile.get("version", "") or version_override.strip()
        identifier = (
            profile.get("id")
            if catalog_verified
            else (
                f"{generic_pair_id(exam, key)}:v{effective_version}"
                if effective_version
                else generic_pair_id(exam, key)
            )
        )
        cached = identifier in self.cache
        if cached:
            data = self.cache[identifier]
        else:
            data = read_pair(
                exam,
                key,
                version=effective_version,
                language_block=profile.get("language_block"),
            )
            if profile.get("role") and profile["role"] != data["role"]:
                raise ReviewRequired("Seção do gabarito incompatível com o cargo.")
            # Exact pairs can use the weights independently checked on the original cover.
            if verified_weights := profile.get("coverWeights"):
                weights = []
                for end, weight in verified_weights:
                    weights.extend([weight] * (end - len(weights)))
                if len(weights) != len(data["answers"]):
                    raise ReviewRequired("Pesos verificados incompatíveis com o gabarito.")
                data["weights"] = weights
                data["metadata"]["weightsFromCover"] = True
            if not catalog_verified and len(data["answers"]) < 5:
                raise ReviewRequired("Gabarito fora do catálogo com poucas questões para confirmação segura.")
            detected_choices = data.get("choices") or ("CE" if data["mode"] == "TRUE_FALSE" else "ABCDE")
            data["choices"] = profile.get("choices", detected_choices)
            if (data["choices"] == "CE") != (data["mode"] == "TRUE_FALSE"):
                raise ReviewRequired("Modo de resposta divergente.")
            if set(data["answers"]) - set(data["choices"] + "X"):
                raise ReviewRequired("Alternativa fora do cartão.")
            if identifier:
                self._store(identifier, data)
        return {**data, "id": identifier, "catalogVerified": catalog_verified, "cached": cached,
                "readMs": round((time.perf_counter() - started)*1000, 2)}

    def read(self, exam_path: Path, key_path: Path) -> dict:
        started = time.perf_counter()
        for path in (exam_path, key_path):
            if path.stat().st_size > 32 * 1024 * 1024:
                raise ReviewRequired("Arquivo acima de 32 MB.")
        return self.parse(exam_path.read_bytes(), key_path.read_bytes(), started)


def main() -> None:
    # The web adapter supplies bytes only. Never accept paths in this mode.
    reader = LocalReader()
    if sys.argv[1:] == ["--background"]:
        from parallel_background import extract_objective_questions_background

        payload = json.load(sys.stdin)
        try:
            exam_bytes = base64.b64decode(payload["exam"], validate=True)
            res = extract_objective_questions_background(
                exam_bytes,
                expected_total=int(payload["total"]),
                choices=str(payload["choices"]),
                mode=str(payload["mode"]),
                booklet_id=str(payload.get("bookletId") or "local-booklet"),
            )
            print(json.dumps(res))
        except Exception as error:
            print(json.dumps({"error": "Falha na extração em segundo plano (" + type(error).__name__ + ")."}))
        return
    if sys.argv[1:] == ["--sheet"]:
        from sheet_privacy import read_local_answer_sheet

        started = time.perf_counter()
        payload = json.load(sys.stdin)
        try:
            sheet_bytes = base64.b64decode(payload["sheet"], validate=True)
            total = int(payload["total"])
            choices = str(payload["choices"])
            mode = str(payload["mode"])
            mime_type = str(payload.get("mimeType") or "")
            res = read_local_answer_sheet(
                sheet_bytes,
                total=total,
                choices=choices,
                mode=mode,
                mime_type=mime_type,
            )
            print(
                json.dumps(
                    {
                        "marks": res.marks,
                        "uncertain": res.uncertain,
                        "doubleMarks": res.double_marks,
                        "deskewAngle": res.deskew_angle,
                        "blurScore": res.blur_score,
                        "blurred": res.blurred,
                        "structureKnown": res.structure_known,
                        "safeSeparation": res.safe_separation,
                        "auditCropReady": res.audit_crop_bytes is not None,
                        "externalMode": res.external_payload.mode,
                        "externalCallsUsed": 0,
                        "readMs": round((time.perf_counter() - started) * 1000, 2),
                    }
                )
            )
        except Exception as error:
            print(json.dumps({"error": "Falha ao ler cartão localmente (" + type(error).__name__ + ")."}))
        return
    if sys.argv[1:] == ["--bytes"]:
        started = time.perf_counter()
        payload = json.load(sys.stdin)
        try:
            exam, key = (base64.b64decode(payload[k], validate=True) for k in ("exam", "key"))
            allow_generic = bool(payload.get("allowGeneric", True))
            version_override = str(payload.get("version") or "")
            print(
                json.dumps(
                    reader.parse(
                        exam,
                        key,
                        started,
                        allow_generic=allow_generic,
                        version_override=version_override,
                    )
                )
            )
        except AmbiguousVersionError as error:
            print(json.dumps({"error": str(error), "versionsRequired": error.versions}))
        except ReviewRequired as error:
            print(json.dumps({"error": str(error)}))
        return
    for request in json.load(sys.stdin):
        try:
            result = reader.read(Path(request["exam"]), Path(request["key"]))
        except ReviewRequired as error:
            result = {"error": str(error)}
        except Exception as error:
            result = {"error": "Falha na leitura local (" + type(error).__name__ + ")."}
        print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
