"""Synthetic failure controls for the experimental motion worker, no UI or model."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "dsh-pulse" / "visual"))
from motion import MotionTracker


class MotionChecks(unittest.TestCase):
    def setUp(self):
        self.icon = np.random.default_rng(219).integers(0, 255, (28, 28, 3), dtype=np.uint8)
        self.image = self.draw(28)
        self.worker = MotionTracker(self.image, (28, 34, 28, 28), 4.0)
        self.assertEqual(self.worker.observe(self.image, 4.0), ("match", (28, 34, 28, 28)))

    def draw(self, x):
        canvas = np.zeros((100, 210, 3), dtype=np.uint8)
        canvas[34:62, x:x+28] = self.icon
        return canvas

    def test_single_jump_requires_explicit_reselection(self):
        self.assertEqual(self.worker.observe(self.draw(39), 4.04)[0], "match")
        remote = self.draw(161)
        self.assertEqual(self.worker.observe(remote, 4.08), ("jump", None))
        self.assertEqual(self.worker.observe(self.image, 4.12), ("needs_selection", None))
        new = MotionTracker(remote, (161, 34, 28, 28), 4.16)
        self.assertEqual(new.observe(remote, 4.16)[0], "match")

    def test_same_icon_crossing_is_ambiguous_before_overlap(self):
        two = self.draw(32) + self.draw(100)
        self.assertEqual(self.worker.observe(two, 4.02), ("ambiguous", None))
        self.assertEqual(self.worker.observe(self.draw(42), 4.03), ("needs_selection", None))

    def test_stale_and_nonmonotonic_samples(self):
        for timestamp in (4.0, 3.99, 4.751, float("nan")):
            w = MotionTracker(self.image, (28, 34, 28, 28), 4.0)
            w.observe(self.image, 4.0)
            self.assertEqual(w.observe(self.image, timestamp), ("stale", None))

    def test_blank_or_changed_geometry_clears_marker(self):
        self.assertEqual(self.worker.observe(self.image[:-1], 4.05), ("geometry", None))
        w = MotionTracker(self.image, (28, 34, 28, 28), 4.0)
        self.assertEqual(w.observe(np.zeros_like(self.image), 4.1), ("blank", None))
        with self.assertRaises(ValueError):
            MotionTracker(self.image, (100, 4, 15, 15), 4.0)

    def test_prediction_never_replaces_lost_pixels(self):
        for i in (1, 2):
            self.assertEqual(self.worker.observe(self.draw(28+9*i), 4.0+.05*i)[0], "match")
        unrelated = np.random.default_rng(12).integers(0, 255, self.image.shape, dtype=np.uint8)
        self.assertEqual(self.worker.observe(unrelated, 4.15), ("lost", None))
        self.assertEqual(self.worker.observe(self.draw(64), 4.20), ("needs_selection", None))


if __name__ == "__main__":
    unittest.main()
