"""Sampler for independent WGC trials; renderer parameters are not detector inputs."""
import random
from methods import METHODS
from scenarios import SCENES, plan as previous_plan
from score import require


def schedule(repeats):
    require(repeats in (1,30),"unexpected size")
    rng=random.Random(476319 if repeats==30 else 60931)
    previous={seed for _,seed,_ in previous_plan(30)}
    # Keep both batches disjoint from each other and the previous 2x stress test.
    start=3000000 if repeats==30 else 2000000
    seeds=iter(rng.sample(range(start,start+900000),len(SCENES)*repeats))
    groups=[]
    for scene in SCENES:
        for i in range(repeats):
            seed=next(seeds)*3+i%3
            require(seed not in previous,"seed reuse")
            methods=list(METHODS)
            rng.shuffle(methods)
            groups.append([(scene,seed,method) for method in methods])
    rng.shuffle(groups)
    return [r for group in groups for r in group]
