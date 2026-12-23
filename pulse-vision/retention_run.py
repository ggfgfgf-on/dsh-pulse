"""Reproduce the recorded supplement with its predeclared 4000 paired resamples."""
from frames import *
import retention
def main():
    seal=read("retention-lock.json")
    assert all(sha(f)==value for f,value in seal.items()) and P["bootstrap"]==4000
    # The frozen script looks up bootstrap in the supplemental plan instead of the primary plan.
    def supplemented_read(name):
        obj=read(name)
        if name=="retention-plan.json":obj.setdefault("bootstrap",P["bootstrap"])
        return obj
    retention.read=supplemented_read
    retention.main()
if __name__=="__main__":main()
