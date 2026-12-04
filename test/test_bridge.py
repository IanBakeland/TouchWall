"""python3 test/test_bridge.py — the fake lidar: ray casting and the scripted visitors."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'bridge'))
from server import _cast, fake_scene, FAKE_CORNERS, HAND

# straight down (s=0, c=1) onto a hand 1 m below: the ray stops at its front edge
assert abs(_cast(0, 1, 3000, [(0, 1000, 50)]) - 950) < 1e-9
assert _cast(0, 1, 3000, [(500, 1000, 50)]) == 3000, 'a ray that misses the hand reaches the floor'
assert _cast(0, 1, 3000, [(0, -1000, 50)]) == 3000, 'nothing behind the lidar'
assert fake_scene(1) == [], 'the loop starts with an empty wall to learn'
assert fake_scene(16.5) == [(*FAKE_CORNERS[0], HAND)] and fake_scene(17.6) == []
assert len(fake_scene(25.05)) == 3 and len(fake_scene(25.25)) == 2, 'the third hand drops out now and then'
assert fake_scene(36)[0][2] > 200, 'the leaning person is one wide blob'
print('bridge: ok')
