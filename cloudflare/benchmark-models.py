"""Local CPU adapter for the actual quantized model weights, not a hosted API.
Run --download to prepare publicly available pinned checkpoints. No credentials.
pip install onnxruntime==1.23.2 tokenizers==0.22.1 numpy==2.6.0
"""
import argparse
import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

MODELS = {
    "bge-m3": ("4de13258303883538bd53b696b452bf8099f0858", 569694530),
    "bge-reranker-base": ("280bcc27a84e0b898c251e06fddb25171bd9b101", 279301077),
    "bge-small-en-v1.5": ("ea104dacec62c0de699686887e3f920caeb4f3e3", 34014426),
}
HASHES = {
    "bge-m3": {"model_quantized.onnx": "0826f8c1ab9edf1801db86c61919d4d108e8bfc0b809ec823ad366882ff0b77d", "tokenizer.json": "6710678b12670bc442b99edc952c4d996ae309a7020c1fa0096dd245c2faf790"},
    "bge-reranker-base": {"model_quantized.onnx": "dd98f3e67837d23210a6b7550c08cced4f61845b940ac45be3565840a10f3244", "tokenizer.json": "48564c5c7d3fa64d85d95e65414a542385f88b0f128fd8d4163fd7a57f2be05c"},
    "bge-small-en-v1.5": {"model_quantized.onnx": "6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4", "tokenizer.json": "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66"},
}
# Default cache outside the git checkout, so model weights cannot accidentally
# be included in public website assets or source-control commits.
MODEL_DIR = Path(os.environ.get("RAG_MODEL_DIR", str(Path.home() / ".cache" / "agentic-rag-benchmark-models")))

def verify_hash(name, path, filename=None):
    expected = HASHES[name][filename or path.name]
    with path.open("rb") as f:
        actual = hashlib.file_digest(f, "sha256").hexdigest()
    if actual != expected:
        raise RuntimeError(f"SHA256 mismatch: {name}/{path.name}")

THREADS = max(1, min(8, int(os.environ.get("RAG_MODEL_THREADS", "4"))))

def download():
    """Pin model repository revisions; local files stay untracked."""
    for name, (rev, size) in MODELS.items():
        directory = MODEL_DIR / name
        directory.mkdir(parents=True, exist_ok=True)
        for remote in ("tokenizer.json", "onnx/model_quantized.onnx"):
            dest = directory / remote.split("/")[-1]
            expected = size if remote.endswith(".onnx") else None
            if dest.is_file() and (expected is None or dest.stat().st_size == expected):
                verify_hash(name, dest)
                continue
            temp = dest.with_suffix(dest.suffix + ".part")
            url = f"https://huggingface.co/Xenova/{name}/resolve/{rev}/{remote}"
            print(f"Downloading pinned {name}/{remote}", file=sys.stderr)
            urllib.request.urlretrieve(url, temp)
            if expected and temp.stat().st_size != expected:
                raise RuntimeError(f"File size mismatch for {name}")
            verify_hash(name, temp, dest.name)
            temp.replace(dest)

def serve():
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer
    sessions, tokenizers, cache = {}, {}, {}

    def get(name):
        if name not in sessions:
            if name not in MODELS:
                raise ValueError("Unrecognized model")
            root = MODEL_DIR / name
            verify_hash(name, root / "tokenizer.json")
            verify_hash(name, root / "model_quantized.onnx")
            tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
            tokenizer.enable_padding()
            tokenizer.enable_truncation(max_length=256)
            opts = ort.SessionOptions()
            opts.intra_op_num_threads, opts.inter_op_num_threads = THREADS, 1
            opts.log_severity_level = 3
            sessions[name] = ort.InferenceSession(str(root / "model_quantized.onnx"), opts, providers=["CPUExecutionProvider"])
            tokenizers[name] = tokenizer
        return sessions[name], tokenizers[name]

    # Warm startup once; per-query timings exclude model artifact initialization.
    for name in MODELS:
        get(name)
    print(json.dumps({"ready": True, "threads": THREADS, "onnxruntime": ort.__version__, "artifact_sha256": HASHES}), flush=True)

    def run(name, texts):
        session, tokenizer = get(name)
        enc = tokenizer.encode_batch(texts)
        all_inputs = {
            "input_ids": np.asarray([e.ids for e in enc], dtype=np.int64),
            "attention_mask": np.asarray([e.attention_mask for e in enc], dtype=np.int64),
            "token_type_ids": np.asarray([e.type_ids for e in enc], dtype=np.int64),
        }
        outputs = session.run(None, {i.name: all_inputs[i.name] for i in session.get_inputs()})
        return outputs, sum(sum(e.attention_mask) for e in enc)

    for line in sys.stdin:
        try:
            request = json.loads(line)
            name = request["model"].split("/")[-1]
            args = request["args"]
            if name == "bge-reranker-base":
                texts = [(args["query"], row["text"]) for row in args["contexts"]]
                outputs, token_count = run(name, texts)
                logits = outputs[0].reshape(-1)
                result = {"response": [{"id": i, "score": float(v)} for i, v in enumerate(logits)], "local_token_count": token_count}
            else:
                # Same BGE checkpoints, INT8 quantization and CLS pooling, no
                # query instruction prefix (mirrors the raw worker API call).
                # Cache vectors for repeated fixture passages; first use is
                # measured. This is not the hosted service's timing profile.
                texts = args["text"]
                unique = list(dict.fromkeys(t for t in texts if (name, t) not in cache))
                if unique:
                    outputs, _ = run(name, unique)
                    vectors = outputs[0][:, 0, :]
                    vectors = vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-12)
                    for text, vector in zip(unique, vectors):
                        cache[(name, text)] = vector.tolist()
                _, tokenizer = get(name)
                token_count = sum(sum(e.attention_mask) for e in tokenizer.encode_batch(texts))
                result = {"data": [cache[(name, t)] for t in texts], "local_token_count": token_count, "new_embeddings": len(unique)}
            print(json.dumps(result, separators=(",", ":")), flush=True)
        except Exception as exc:
            print(json.dumps({"error": str(exc)}), flush=True)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--download", action="store_true")
    if parser.parse_args().download:
        download()
    else:
        serve()
