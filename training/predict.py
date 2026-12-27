"""Generate answers for the test set with a model (base or fine-tuned) and save them for scoring.

Usage: python predict.py --model out/smollm2-135m/merged --data data/test.jsonl --out out/pred-135m.jsonl [--limit 200]
"""
import argparse, json, os, time

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

# Instructions used for models that were not fine-tuned, so the comparison is fair to them.
FEW_SHOT = """You turn text read from a phone screenshot into tasks. Answer in this exact format and nothing else:
KIND: list | requests | save | none
TASK: <short imperative title> | <due phrase copied from the text, or ->
For a post or article with nothing to do, answer KIND: save and TITLE: Read <author>'s post: <first sentence>.
Ignore app labels, links, greetings, sign-offs and sentences that ask for nothing.

"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--data', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--limit', type=int, default=200)
    ap.add_argument('--instruct', action='store_true', help='prepend instructions (for models that were not fine-tuned)')
    a = ap.parse_args()
    torch.set_num_threads(os.cpu_count())
    tok = AutoTokenizer.from_pretrained(a.model)
    model = AutoModelForCausalLM.from_pretrained(a.model, dtype=torch.float32).eval()
    rows = [json.loads(l) for l in open(a.data, encoding='utf-8')][:a.limit]
    start = time.time()
    with open(a.out, 'w', encoding='utf-8') as f:
        for i, row in enumerate(rows):
            content = (FEW_SHOT if a.instruct else '') + row['prompt']
            prompt = tok.apply_chat_template([{'role': 'user', 'content': content}], tokenize=False, add_generation_prompt=True)
            ids = tok(prompt, return_tensors='pt', add_special_tokens=False)
            with torch.no_grad():
                out = model.generate(**ids, max_new_tokens=200, do_sample=False, pad_token_id=tok.eos_token_id)
            text = tok.decode(out[0, ids['input_ids'].shape[1]:], skip_special_tokens=True)
            f.write(json.dumps({'source': row['source'], 'gold': row['answer'], 'pred': text}, ensure_ascii=False) + '\n')
            if (i + 1) % 25 == 0:
                print(f'{i + 1}/{len(rows)} {(time.time() - start) / (i + 1):.2f}s each', flush=True)


if __name__ == '__main__':
    main()
