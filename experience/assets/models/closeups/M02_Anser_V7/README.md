# 白额雁 · V7 眼窝与脸颊近景候选

**看的不是概念图。** `evidence/Anser-Head-V6-V7.jpg` 的每一格均来自对应 GLB；固定镜位、同灯、无景深。灰模统一用同一材质，便于看清眼窝结构，不靠画出来的边缘假装有几何。

- 眼睛：眼窝凹进头壳，眼睑边沿与脸部实际网格靠合；眼孔两端收窄，去掉 V6 一整圈垫片式隆起。深褐虹膜用原程序画纹，不用外部图片或手绘死高光；角膜仍用单张介电壳表达，不依赖透明叠层。照片对照用 [Jean-Pierre Trouillas 成鸟近摄](https://www.oiseaux.net/photos/jean-pierre.trouillas/greater.white-fronted.goose.2.html) 与 [Cornell/Macaulay](https://www.allaboutbirds.org/guide/Greater_White-fronted_Goose/photo-gallery/480877)，没有复制或嵌入照片。
- 脸颊：羽毛方向向后、向下，与头部曲面绑定。第一版的凸片在漫射灯下形成一排小钩，弃用；候选压到约 0.09mm 的自由端边缘，辅以连续、有走向的 feather pigment/normal，不靠高反差线。头顶/白额大区、喙、翼和三条原飞行动作没有改造。
- 实际文件：`models/Anser_albifrons_Cinematic.glb` 3,258,672 B / 66,228 三角面；可编辑源档 `authoring/Anser-Cinematic.blend`。V6 为 2,730,592 B / 52,196 面，V7 是超近景选件，不能作为移动端群体默认模型。
- 检查：`evidence/QA.json` 来自直接读两版 GLB，而不是源代码自报。62 骨命名/绑定矩阵和 558 条时间/变换通道逐值吻合；公开附带的复核脚本比较了喙、覆羽、羽轴及翼面对应材质的三角面坐标和骨骼权重。渲染用同一经过验证的 V7 GLB；包含可选 glTF IOR 与 SPECULAR 材质扩展，无必需专有格式。
- 未达标处：大软光下仍能看到淡上睑和偏规整的眼角反光；侧脸纤维并非实拍级。未做目标浏览器/M23/手机帧率，也未改研究数据、轨迹、白颊黑雁；未接入默认场景。3104 仍是物种形态与演示姿势，不声称是真实个体脸部。

## 复现
在目录根运行。需要 Blender 4.3.2；重做程序图需要 Python 3 / NumPy / Pillow。
1. `python authoring/paint_v7.py`（输入 V6 自有头部 UV 贴图随源码；不重写喙贴图）。
2. `blender -b --python-exit-code 7 -P authoring/make.py`。
3. `python evidence/check.py /path/to/V6.glb models/Anser_albifrons_Cinematic.glb`。
4. `blender -b --python-exit-code 7 -P evidence/render_head.py -- "$PWD/models/Anser_albifrons_Cinematic.glb" "$PWD/evidence/final"`。

## 近摄对照

![左 V6，右 V7，同机位同光照](evidence/Anser-V7-Eye-Comparison.jpg)

[另一角度与灰模](evidence/Anser-Head-V6-V7.jpg)
