"""
The Hoshi 2.0 4WD's floor pan: its height and its edge, shared by the scripts that work under the car (floor.py,
underbody.py). Only numbers and geometry: importing it changes nothing.

The edge is read off the model as car (x, z, y) on the left side: the nose's lower edge, the corner ahead of the
front wheel, the wheel housing's inner wall, the sill's lower edge, the rear housing's wall, the corner behind the
rear wheel and the rear bumper's lower edge. As in the car's high-resolution source the pan is flat to just behind
the rear axle and from there a ramp up to the bumper.
"""

import numpy as np

FLOOR = -0.265
RAMP, RISE = -1.3, 0.12 / 0.7  # where the ramp starts, and how much it rises per metre


def pan(z):
    """The pan's height at z (the ramp stops rising at the rear bumper's lower edge)."""
    return np.minimum(FLOOR + np.clip(RAMP - z, 0, None) * RISE, -0.1)


WELL_END = -1.84
FRONT = [  # the flat part's edge, from the middle of the nose back to where the ramp starts
    (0.0, 1.95, -0.25), (0.2505, 1.925, -0.25), (0.5025, 1.86, -0.25), (0.675, 1.74, -0.25), (0.738, 1.61, -0.25),
    (0.8, 1.5, FLOOR), (0.82, 1.45, FLOOR),
    (0.557, 1.45, FLOOR), (0.557, 0.687, FLOOR),
    (0.78, 0.68, FLOOR), (0.767, 0.5, FLOOR), (0.765, 0.3, FLOOR), (0.756, 0.0, FLOOR), (0.741, -0.4, FLOOR),
    (0.739, -0.8, FLOOR), (0.743, -1.0, FLOOR), (0.769, -1.09, FLOOR),
    (0.538, -1.105, FLOOR), (0.538, RAMP, FLOOR),
]
REAR = [  # the ramp's edge, on to the middle of the rear bumper
    (0.538, RAMP, FLOOR), (0.538, WELL_END, float(pan(WELL_END))),
    (0.8, -1.85, -0.18), (0.795, -1.92, -0.16),
    (0.756, -1.994, -0.134), (0.665, -2.152, -0.115), (0.435, -2.293, -0.1), (0.0, -2.337, -0.1),
]


def across(half):
    """A polygon across the car from its left half; a point in the middle is not doubled."""
    return half + [(-x, z, y) for x, z, y in half[::-1] if x]
