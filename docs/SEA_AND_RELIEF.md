# 海面与山脊：显示依据，不是新的观测

- 主地类仍为原来的 ESA WorldCover。波罗的海有些外海像素没有 WorldCover 分类。仅当原值为 0、且 Natural Earth 独立给出海域时，三维外观按水着色。没有证据的内陆缺口、岛屿和岸边保护带不补；跟飞查表仍返回「地表未知」。这不改变地图、真实坐标、高度、统计、检测或物种结论。
- 辅助数据：[Natural Earth 1:10m Ocean 5.1.1](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-ocean/)；[公有领域条款](https://www.naturalearthdata.com/about/terms-of-use/)。原始 [ZIP](https://naturalearth.s3.amazonaws.com/5.1.1/10m_physical/ne_10m_ocean.zip) 的 SHA-256 固定在生成器中。WGS84 显示区域为 15–33°E、51–60°N，1800×1500 栅格；边沿向内缩一个辅助格，仅在完整 3×3 邻域都属海域时使用。不能拿这个比例尺判断细小沙洲或某时刻的潮位。
- 可复现：用 GDAL、Pillow 运行 `python experience/web/build_sea.py ne_10m_ocean.zip experience/web/passage-sea.js`。独立形成的扫描线段只在低地三维入口加载；不增加一张全幅纹理或读取私人轨迹。辅助模块缺失时仍可进入原来的三维世界。
- 水的亮路由太阳、视角和水纹半向量共同产生。太阳下沉、镜头偏转，亮路消失或移位；不是画在资产上的贴图，也不是声称重现 2014 年的海况。参考 NASA [南波罗的海实拍](https://science.nasa.gov/earth/earth-observatory/coastlines-of-the-southern-baltic-sea-84047/)；太空拍摄尺度远大于游戏，只借反光移动与水陆反差，不将照片作为游戏资产。
- 塔特拉沿用原高程网格与三角形数；以邻点的地理距离估计斜率，并在三角形间平滑插值，避免屏幕差分产生矩形明暗块。不用随机噪声伪造峰高。远山的尖脊、深谷和五湖谷高山湖泊仍不能凭这次变化声称还原。实景参考：[波兰国家公园《Tatra National Park》第二页，Dariusz Gis 摄影](https://www.gov.pl/attachment/879a77ed-356c-41fc-978f-3dc45fe27933#page=2)；该照片没有打包进游戏。

