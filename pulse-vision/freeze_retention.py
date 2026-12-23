from frames import *
assert not Path("retention-lock.json").exists()
files=["Unseen.cs","second_capture.py","retention-plan.json","retention.py","locked.json"]
dump("retention-lock.json",{p:sha(p) for p in files})
