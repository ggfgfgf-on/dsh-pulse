"""Paired zoom regression on previously unseen seeds. No changes to the original run."""
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import observe
import freshness
from distinct import DistinctMotion


original = observe.observe


def paired(proc, policy, selection, freq, injection):
    if policy == "refresh":
        return original(proc,policy,selection,freq,injection)
    if policy != "distinct":
        raise ValueError(policy)
    # This single-process test adapter swaps only the estimator, not the publication rules.
    with patch.object(freshness,"MotionTracker",DistinctMotion):
        return original(proc,"refresh",selection,freq,injection)


if __name__=="__main__":
    with patch.object(observe,"observe",paired):
        observe.run(sys.argv[1],Path(sys.argv[2]).resolve())
