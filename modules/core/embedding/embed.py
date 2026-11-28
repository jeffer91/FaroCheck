"""Offline embedding adapter. Model directory must be provisioned and integrity-verified by operator."""
import json
import os
import sys
os.environ['HF_HUB_OFFLINE']='1'
os.environ['TRANSFORMERS_OFFLINE']='1'

def main():
    try:
        from pathlib import Path
        import torch
        from transformers import AutoTokenizer, AutoModel
        path=Path(os.environ['FAROCHECK_EMBEDDING_MODEL_DIR']).resolve(strict=True)
        if not path.is_dir():
            raise ValueError('model directory required')
        tokenizer=AutoTokenizer.from_pretrained(str(path),local_files_only=True,trust_remote_code=False)
        model=AutoModel.from_pretrained(str(path),local_files_only=True,trust_remote_code=False,use_safetensors=True)
        model.eval()
        # JSON lines allow a persistent worker; no remote model downloading.
        for line in sys.stdin:
            try:
                if len(line)>20000:
                    raise ValueError('input limit')
                req=json.loads(line)
                kind=req['kind']
                text=req['text']
                if kind not in ('query','passage') or not isinstance(text,str) or not text.strip() or len(text)>4000:
                    raise ValueError('invalid request')
                tokens=tokenizer(kind+': '+text,return_tensors='pt',truncation=False)
                if tokens['input_ids'].shape[1]>512:
                    raise ValueError('token limit; no silent truncation')
                with torch.inference_mode():
                    h=model(**tokens).last_hidden_state
                    mask=tokens['attention_mask'].unsqueeze(-1)
                    pooled=(h*mask).sum(1)/mask.sum(1).clamp(min=1)
                    embedding=torch.nn.functional.normalize(pooled,p=2,dim=1)[0].tolist()
                if len(embedding)!=384:
                    raise ValueError('wrong model dimension')
                print(json.dumps({'embedding':embedding},allow_nan=False),flush=True)
            except Exception:
                print('{"error":"embedding_failed"}',flush=True)
    except Exception:
        print('{"error":"model_unavailable"}',flush=True)
        return 1
    return 0
if __name__=='__main__':
    sys.exit(main())
