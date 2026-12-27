"""Score the exact ONNX file the browser loads (4-bit by default), with the browser's generation settings.

Usage (export venv): python predict_onnx.py --model out/export-135m --data data/test.jsonl --out out/pred-135m-q4.jsonl [--file model_q4.onnx] [--limit 200]
"""
import argparse, json, time

from optimum.onnxruntime import ORTModelForCausalLM
from transformers import AutoTokenizer


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--data', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--file', default='model_q4.onnx')
    ap.add_argument('--limit', type=int, default=200)
    ap.add_argument('--penalty', type=float, default=1.0)
    a = ap.parse_args()
    # The export venv's older transformers can't read the list-form extra_special_tokens transformers 5 writes.
    tok = AutoTokenizer.from_pretrained(a.model, extra_special_tokens={})
    model = ORTModelForCausalLM.from_pretrained(a.model, subfolder='onnx', file_name=a.file)
    rows = [json.loads(l) for l in open(a.data, encoding='utf-8')][:a.limit]
    start = time.time()
    with open(a.out, 'w', encoding='utf-8') as f:
        for i, row in enumerate(rows):
            prompt = tok.apply_chat_template([{'role': 'user', 'content': row['prompt']}], tokenize=False, add_generation_prompt=True)
            ids = tok(prompt, return_tensors='pt', add_special_tokens=False)
            # Same settings as public/task-writer-worker.js: greedy, 220 new tokens (no repetition penalty: answers copy the source).
            out = model.generate(**ids, max_new_tokens=220, do_sample=False, repetition_penalty=a.penalty, pad_token_id=tok.eos_token_id)
            text = tok.decode(out[0, ids['input_ids'].shape[1]:], skip_special_tokens=True)
            f.write(json.dumps({'source': row['source'], 'gold': row['answer'], 'pred': text}, ensure_ascii=False) + '\n')
            if (i + 1) % 25 == 0:
                print(f'{i + 1}/{len(rows)} {(time.time() - start) / (i + 1):.2f}s each', flush=True)


if __name__ == '__main__':
    main()
