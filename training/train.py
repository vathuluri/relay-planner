"""Fine-tune a small instruction model to turn screenshot text into Relay tasks (CPU friendly).

Uses LoRA adapters on SmolLM2 (Apache-2.0), trains only on the answer tokens, then merges the adapters
so the result can be exported to ONNX for the browser.

Usage: python train.py --model HuggingFaceTB/SmolLM2-135M-Instruct --data data --out out/smollm2-135m
"""
import argparse, json, math, os, random, time
from pathlib import Path

import torch
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer, get_cosine_schedule_with_warmup


def load(path, limit=None):
    rows = [json.loads(l) for l in open(path, encoding='utf-8')]
    return rows[:limit] if limit else rows


def encode(tok, row, max_len):
    prompt = tok.apply_chat_template([{'role': 'user', 'content': row['prompt']}], tokenize=False, add_generation_prompt=True)
    p = tok(prompt, add_special_tokens=False)['input_ids']
    a = tok(row['answer'] + tok.eos_token, add_special_tokens=False)['input_ids']
    ids = (p + a)[:max_len]
    labels = ([-100] * len(p) + a)[:max_len]
    return ids, labels


def batches(items, size, pad_id, shuffle, rng):
    order = list(range(len(items)))
    if shuffle:
        rng.shuffle(order)
    for i in range(0, len(order), size):
        chunk = [items[j] for j in order[i:i + size]]
        width = max(len(x[0]) for x in chunk)
        ids = torch.full((len(chunk), width), pad_id)
        labels = torch.full((len(chunk), width), -100)
        mask = torch.zeros((len(chunk), width), dtype=torch.long)
        for k, (x, y) in enumerate(chunk):
            ids[k, :len(x)] = torch.tensor(x)
            labels[k, :len(y)] = torch.tensor(y)
            mask[k, :len(x)] = 1
        yield ids, labels, mask


@torch.no_grad()
def val_loss(model, items, pad_id):
    model.eval()
    total, n = 0.0, 0
    for ids, labels, mask in batches(items, 8, pad_id, False, None):
        total += model(input_ids=ids, attention_mask=mask, labels=labels).loss.item()
        n += 1
    model.train()
    return total / max(n, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default='HuggingFaceTB/SmolLM2-135M-Instruct')
    ap.add_argument('--data', default='data')
    ap.add_argument('--out', required=True)
    ap.add_argument('--epochs', type=float, default=1.0)
    ap.add_argument('--batch', type=int, default=8)
    ap.add_argument('--lr', type=float, default=4e-4)
    ap.add_argument('--rank', type=int, default=32)
    ap.add_argument('--max-len', type=int, default=640)
    ap.add_argument('--limit', type=int)
    ap.add_argument('--threads', type=int, default=os.cpu_count())
    a = ap.parse_args()
    torch.set_num_threads(a.threads)
    torch.manual_seed(7)
    rng = random.Random(7)

    tok = AutoTokenizer.from_pretrained(a.model)
    pad_id = tok.pad_token_id if tok.pad_token_id is not None else tok.eos_token_id
    model = AutoModelForCausalLM.from_pretrained(a.model, dtype=torch.float32)
    model = get_peft_model(model, LoraConfig(r=a.rank, lora_alpha=a.rank * 2, lora_dropout=0.05, task_type='CAUSAL_LM',
                                             target_modules=['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj']))
    model.print_trainable_parameters()

    train = [encode(tok, r, a.max_len) for r in load(Path(a.data) / 'train.jsonl', a.limit)]
    val = [encode(tok, r, a.max_len) for r in load(Path(a.data) / 'val.jsonl', 200)]
    print(f'train {len(train)} examples, longest {max(len(x[0]) for x in train)} tokens')

    steps = math.ceil(len(train) / a.batch * a.epochs)
    opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=a.lr, weight_decay=0.0)
    sched = get_cosine_schedule_with_warmup(opt, max(1, steps // 20), steps)
    model.train()
    step, start = 0, time.time()
    print('val loss before', round(val_loss(model, val, pad_id), 4), flush=True)
    while step < steps:
        for ids, labels, mask in batches(train, a.batch, pad_id, True, rng):
            loss = model(input_ids=ids, attention_mask=mask, labels=labels).loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step(); sched.step(); opt.zero_grad()
            step += 1
            if step % 25 == 0 or step == steps:
                rate = (time.time() - start) / step
                print(f'step {step}/{steps} loss {loss.item():.4f} ~{rate * (steps - step) / 60:.0f} min left', flush=True)
            if step % 200 == 0:
                print('val loss', round(val_loss(model, val, pad_id), 4), flush=True)
            if step >= steps:
                break
    print('val loss after', round(val_loss(model, val, pad_id), 4), flush=True)

    out = Path(a.out)
    merged = model.merge_and_unload()
    merged.save_pretrained(out / 'merged', safe_serialization=True)
    tok.save_pretrained(out / 'merged')
    print('saved', out / 'merged')


if __name__ == '__main__':
    main()
