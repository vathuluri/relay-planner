"""Exports a fine-tuned model to ONNX for Transformers.js and makes 4-bit and 8-bit versions.

Usage (in the export environment): python export.py out/smollm2-135m/merged out/export-135m
Writes config/tokenizer files plus onnx/model.onnx, onnx/model_q4.onnx and onnx/model_quantized.onnx (q8).
"""
import json, shutil, sys
from pathlib import Path

import onnx
from onnxruntime.quantization import QuantType, quantize_dynamic
from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer
from optimum.exporters.onnx import main_export


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    raw = out / 'raw'
    # transformers 5 writes rope_theta inside rope_parameters; the export venv's transformers 4 doesn't read that and
    # silently falls back to rope_theta 10000 (SmolLM2 uses 100000), which garbles positions in the exported graph.
    stage = out / 'src-compat'
    shutil.copytree(src, stage, dirs_exist_ok=True)
    config = json.loads((stage / 'config.json').read_text(encoding='utf-8'))
    rope = config.get('rope_parameters') or {}
    if 'rope_theta' in rope:
        assert rope.get('rope_type', 'default') == 'default', f'unsupported rope {rope}'
        config['rope_theta'] = rope['rope_theta']
        config['rope_scaling'] = None
        (stage / 'config.json').write_text(json.dumps(config, indent=2), encoding='utf-8')
    from transformers import AutoConfig
    assert AutoConfig.from_pretrained(str(stage)).rope_theta == (rope.get('rope_theta') or config.get('rope_theta')), 'rope_theta not read back'
    src = stage
    main_export(str(src), output=str(raw), task='text-generation-with-past', opset=18, device='cpu', do_validation=False)
    (out / 'onnx').mkdir(parents=True, exist_ok=True)
    for name in ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json']:
        for folder in (raw, src):
            if (folder / name).exists():
                shutil.copy(folder / name, out / name)
                break
    # Transformers.js reads the chat template from tokenizer_config.json.
    template = src / 'chat_template.jinja'
    if template.exists():
        config = json.loads((out / 'tokenizer_config.json').read_text(encoding='utf-8'))
        config['chat_template'] = template.read_text(encoding='utf-8')
        (out / 'tokenizer_config.json').write_text(json.dumps(config, ensure_ascii=False, indent=1), encoding='utf-8')
    model = onnx.load(str(raw / 'model.onnx'))
    onnx.save(model, str(out / 'onnx' / 'model.onnx'))
    # 4-bit weights, including the vocabulary table (Gather), which is most of a small model's size.
    q4 = MatMulNBitsQuantizer(model, block_size=32, is_symmetric=True, op_types_to_quantize=('MatMul', 'Gather'), quant_axes=(('MatMul', 0), ('Gather', 1)))
    q4.process()
    onnx.save(q4.model.model, str(out / 'onnx' / 'model_q4.onnx'))
    quantize_dynamic(str(out / 'onnx' / 'model.onnx'), str(out / 'onnx' / 'model_quantized.onnx'), weight_type=QuantType.QInt8)
    for f in sorted((out / 'onnx').iterdir()):
        print(f.name, round(f.stat().st_size / 1e6, 1), 'MB')


if __name__ == '__main__':
    main()
