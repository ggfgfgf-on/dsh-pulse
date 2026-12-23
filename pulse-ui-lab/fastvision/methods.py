"""Test adapters. Import the locked capture/commit implementation, without patching it."""
import sys
from pathlib import Path

ROOT=Path(__file__).resolve().parent
ONLINE=ROOT.parent/"online"
sys.path.insert(0,str(ONLINE))
from adapter import MS
from competition import PoseMotion
from overload import Enlarged
from split_search import SplitSearch

METHODS={"full2x":Enlarged,"native":PoseMotion,"split":SplitSearch}
