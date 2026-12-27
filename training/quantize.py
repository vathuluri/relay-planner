"""Weight-only quantized variants of an exported model (activations stay float).

Usage (export venv): python quantize.py out/export-135m [variant ...]
Variants (written to onnx/model_<variant>.onnx):
  q4mix  4-bit round-to-nearest weights, 8-bit output layer (lm_head)
  q4hqq  4-bit HQQ layers, 4-bit vocabulary table, 8-bit output layer
  q8mix  8-bit layers and output layer, 4-bit vocabulary table
ONNX Runtime only supports 4 bits for the vocabulary table (Gather), which is why it is 4-bit in every variant.
"""
import sys
from pathlib import Path

import onnx
from onnxruntime.quantization.matmul_nbits_quantizer import HQQWeightOnlyQuantConfig, MatMulNBitsQuantizer


def quantize(model, bits, ops, include=None, exclude=None, hqq=False):
    axes = tuple((op, 0 if op == 'MatMul' else 1) for op in ops)
    algo = HQQWeightOnlyQuantConfig(block_size=32, bits=bits, op_types_to_quantize=ops, quant_axes=axes) if hqq else None
    q = MatMulNBitsQuantizer(model, bits=bits, block_size=32, is_symmetric=False, op_types_to_quantize=ops, quant_axes=axes,
                             nodes_to_include=include, nodes_to_exclude=exclude, algo_config=algo)
    q.process()
    return q.model.model


def main():
    out = Path(sys.argv[1]) / 'onnx'
    variants = sys.argv[2:] or ['q4mix']
    load = lambda: onnx.load(str(out / 'model.onnx'))
    head = [n.name for n in load().graph.node if n.op_type == 'MatMul' and 'lm_head' in n.name]
    assert head, 'no lm_head MatMul found'
    for v in variants:
        if v == 'q4mix':
            m = quantize(quantize(load(), 4, ('MatMul', 'Gather'), exclude=head), 8, ('MatMul',), include=head)
        elif v == 'q4hqq':
            m = quantize(load(), 4, ('Gather',))
            m = quantize(m, 4, ('MatMul',), exclude=head, hqq=True)
            m = quantize(m, 8, ('MatMul',), include=head)
        elif v == 'q8mix':
            m = quantize(quantize(load(), 4, ('Gather',)), 8, ('MatMul',))
        else:
            raise SystemExit(f'unknown variant {v}')
        onnx.save(m, str(out / f'model_{v}.onnx'))
    for f in sorted(out.iterdir()):
        print(f.name, round(f.stat().st_size / 1e6, 1), 'MB')


if __name__ == '__main__':
    main()
