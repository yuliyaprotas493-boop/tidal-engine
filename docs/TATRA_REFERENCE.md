# 塔特拉高程的方向、单位与独立检查

公开教学山地，不是 3104 号的历史路径、真实鸟高或 2014 年的地面观测。高度不是离地高度；手飞安全净空是相对该近似地形的模拟量。

- 范围：WGS84，经度 18.8°E 至 21.2°E，纬度 48.4°N 至 50.2°N，1536×1536。第一维是从北到南的图像行，第二维是从西到东的列。灰度 1 级为 11 米，山尖会因输入块的分辨率和重采样而低于实地峰顶。不要把模型读数作为实测峰高。
- 来源：已有的 [Mapzen Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/)，Terrarium zoom 10；欧洲地形使用欧盟资助的 Copernicus 数据与 EU-DEM 图层。全球 GMTED2010/SRTM 来源 USGS。参见 [数据生产者逐来源的署名、权利与条款](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。没有以私人数据补地形。
- 原因：对 `(rows, cols)` 使用默认 `meshgrid(..., indexing="xy")`，两个维度相等使形状断言发现不了转置。改为 `indexing="ij"`，同一地形文件继续供 GPU、地面分类和避地读取。
- 两个湖心是很好的独立校验：[塔特拉国家公园测绘说明](https://tpn.gov.pl/szlaki-turystyczne/palenica-bialczanska-morskie-oko-i-spacer-wokol-morskiego-oka) 给 Morskie Oko 湖面 1395 米；[PTTK 旅游协会资料](https://malopolska.szlaki.pttk.pl/1719-pttk-malopolska-wielki-staw-polski) 给 Wielki Staw Polski 1665 米。图中两点应分别约 1397、1661 米。[波兰官方地理教材](https://zpe.gov.pl/a/tatry---krajobraz-gor-wysokich/DGG1Rd7UT) 标注 Rysy 波兰峰 2499 米；网格中只要求相邻粗像素表现为高山，不用手工把像素拔高。
- 复现：`python experience/web/build_tatra.py <瓦片缓存目录> <新输出.png>`。检查成品：`python experience/web/check_tatra.py [输出.png]`。经纬、允许误差和值量纲在脚本中写明；正方图像的转置应当立即失败。

