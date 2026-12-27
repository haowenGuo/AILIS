"""Offline, same-model CPU sweep. Run with the bundled Windows Python -I -B."""
import base64
import json
import os
from pathlib import Path
import sys
import time

root = Path(__file__).resolve().parents[1]
runtime = Path(sys.executable).resolve().parents[1]
sys.path[:0] = [str(runtime / "site-packages"), str(root / "electron")]
cache = str(runtime / "asr-cache")
os.environ.update(HF_HOME=cache, HF_HUB_CACHE=cache, TRANSFORMERS_OFFLINE="1",
                  HF_HUB_OFFLINE="1", AILIS_ASR_LOCAL_ONLY="1", AILIS_ASR_ENGINE="whisper",
                  AILIS_ASR_CACHE_DIR=cache, AILIS_ASR_MODEL_ID="openai/whisper-small",
                  AILIS_ASR_LANGUAGE="zh", AILIS_ASR_BATCH_SIZE="1", AILIS_ASR_TASK="transcribe")
import desktop_asr_worker as worker
import torch

assert torch.version.cuda is None
default = torch.get_num_threads()
print("DEFAULT", default, flush=True)
files = [root / "tests/fixtures/asr-install" / (name + ".wav")
         for name in ["chinese-basic", "chinese-instruction"]]
samples = [base64.b64encode(file.read_bytes()).decode() for file in files]
worker.ensure_pipeline()
worker.transcribe(samples[0], "fast")
order = [int(s) for s in sys.argv[1:]] or list(dict.fromkeys([default, 4, 2, 1, 6]))
for threads in order + order[::-1]:
    torch.set_num_threads(threads)
    for i, sample in enumerate(samples):
        start = time.perf_counter()
        cpu = time.process_time()
        answer = worker.transcribe(sample, "fast")
        assert answer["model_id"] == "openai/whisper-small" and answer["text"]
        print("SAMPLE", json.dumps([threads, i, round(1000*(time.perf_counter()-start)),
                                    round(1000*(time.process_time()-cpu)), answer["text"]]), flush=True)
