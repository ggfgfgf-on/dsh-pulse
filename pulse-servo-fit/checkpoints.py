from train import Paired, Path, json, torch, load, dump
validation=load("val").cpu()
history=[json.loads(x) for x in Path("fit/epochs.jsonl").read_text().splitlines()]
model=Paired(); all_rows=[]
with torch.no_grad():
    for row in history:
        epoch=row["epoch"]
        if epoch%5: continue
        stored=json.loads(Path(f"fit/epoch-{epoch:02d}.json").read_text())["models"]
        for i,m in enumerate(stored):
            for name,v in model.named_parameters():
                if name in m:v[i%len(v)].copy_(torch.tensor(m[name]))
        actual=model(validation)
        diff=float((actual-torch.tensor(row["valMse"])).abs().max())
        assert diff<1e-5, (epoch,diff)
        all_rows.append({"epoch":epoch,"constant":float(actual[:3].mean()),"liquid":float(actual[3:].mean()),"max_replay_error":diff})
dump("fit/verified-mse.json",all_rows)
print(json.dumps(all_rows))
