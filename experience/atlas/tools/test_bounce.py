"""验证平地、遮挡、无反射材料和颜色传递。"""
import numpy as np
from bounce import bake

h = np.zeros((16, 16), dtype="f")
rho = np.zeros((16, 16, 3), dtype="f")
rho[..., 0] = .5
light, occ = bake(h, rho, 1)
assert not light.any() and not occ.any()
h[:, 7] = 2
light, occ = bake(h, rho, 1)
assert occ[7, 6] > 0 and light[7, 6, 0] > 0
assert not light[..., 1:].any()
assert not bake(h, rho * 0, 1)[0].any()
print("PASS")
