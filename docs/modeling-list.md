# 建模清单 · DeepSeek 粗模 / GPT 精雕 · Blender 批量（2026-12-21）

Blender 批量建模分工：粗模大量铺满真实世界且不重复，细模超级精细精雕/审查。
基准参照图：参照图 `01-Finland.png`（阴天灰蓝、黄绿斑驳草甸、前景水沟、泥辙、约40只白颊黑雁、红谷仓、白桦、密林地平线、棚内望远镜）。真实图只参考构图/形态，不盗图、不贴版权照片作贴图。

## 通用导出规范（每项都按这个交）
- 格式：`.glb`（Blender glTF Binary，+Y up，Apply Modifiers，Include UV/Normal/Vertex Color，动画项带 Action）
- 单位：米；原点在地面中心（鸟在身体中心，树在树干底部）
- 贴图：1024² 以内 PNG 打包进 glb；粗模可纯顶点色，细模 PBR（BaseColor/Roughness/Normal）
- 面数：粗模 LOD0 见各行，另出 LOD1（约1/4面）；单资产 glb 粗模 ≤2MB、细模 ≤5MB
- 命名：`粗模_<编号>_<英文名>_LOD0.glb` / `细模_<编号>_<英文名>.glb`，放 `experience/assets/models/`
- 验收：Blender 截图正/侧/俯三视图 + 与参考图并排对照，不过关返工

## 清单（40项，覆盖地形/植被/建筑/动物/天空/水体/道路/细节）

| 编号 | 名称 | 参考图链接 | DeepSeek 粗模做什么 | GPT 精雕什么 | 尺寸 / 面数 |
|---|---|---|---|---|---|
| M01 | 白颊黑雁（站立/觅食/警戒3姿态） | https://www.intechopen.com/chapters/75739 ；https://www.bigstockphoto.com/image-282781342/stock-foto-a-big-flock-of-barnacle-gooses-branta-leucopsis-are-sitting-on-a-field-birds-are-preparing-to-migr | 身体椭球、黑颈白颊、灰背、橙腿，3姿态各1个，批量变体羽色深浅 | 羽毛分层、眼喙、翅膀折叠纹理、脚蹼 | 长0.65m 翼展1.4m / 粗≤3k 细≤15k |
| M02 | 白额雁（扇翅/滑翔/转弯动画） | https://www.dickforsman.com/2017/11/07/geese/ | 灰褐身、白额、橙嘴、黑腹斑，骨骼+3段动画粗版 | 羽毛、动画曲线、翅膀形变 | 长0.75m 翼展1.6m / 粗≤4k 细≤20k |
| M03 | 雁群起飞/降落群组（40只编队） | http://www.bigstockphoto.com/image-324563443/stock-photo-a-big-flock-of-barnacle-gooses-is-flying-above-the-field-birds-are-preparing-to-migrate-south-sept | 40只实例化位置/朝向/相位错开，不重复排布 | 群体行为、间距真实感 | 群宽60m / 实例化 |
| M04 | 红谷仓 | https://seethis.place/en/finland/routes/koli-and-north-karelia-finland-s-most-painted-view/ | 红木板墙、灰瓦楞顶、白门窗、山墙，批量3种破损度 | 木纹、锈迹、门铰链、屋檐阴影 | 12×7×7m / 粗≤5k 细≤30k |
| M05 | 观测棚+望远镜三脚架（前景框） | https://www.visitkarelia.fi/en/hiking-routes/accessible-path-from-pappilanluhta-to-the-birdwatching-tower | 暗木棚框、观察窗、望远镜筒+三脚架 | 镜筒反光、木结、螺丝、磨损 | 棚4×3×2.6m / 粗≤4k 细≤25k |
| M06 | 观鸟塔（木质瞭望塔） | https://www.birdyas.com/place/patvinsuo-national-park/ | 四柱、楼梯、平台、栏杆、尖顶 | 木材拼接、扶手、指示牌 | 高9m / 粗≤6k 细≤30k |
| M07 | 白桦树（5种形态） | https://seethis.place/en/finland/routes/koli-and-north-karelia-finland-s-most-painted-view/ | 白干黑纹、稀疏黄绿叶团，5变体批量 | 树皮剥落、枝条分叉、叶簇层次 | 高12-18m / 粗≤2k/棵 |
| M08 | 欧洲赤松（5种） | https://lokali.travel/explore/en/north-karelia/patvinsuo-national-park.html | 橙红上干、伞形针叶团 | 树皮鳞片、针叶簇 | 高15-22m / 粗≤2k |
| M09 | 挪威云杉（5种） | https://seethis.place/en/finland/routes/koli-and-north-karelia-finland-s-most-painted-view/ | 锥形深绿、垂枝 | 枝层、球果 | 高18-25m / 粗≤2.5k |
| M10 | 灰桤木/柳树灌丛（沟边） | https://iso-orvokkiniitty.fi/dpaerkki/2020/07/31/iso-orvokkiniitty-the-site/ | 多干灌丛、灰绿叶 | 细枝、叶形 | 高3-6m / 粗≤1.5k |
| M11 | 密林地平线林带（远景） | https://www.visitkarelia.fi/en/north-karelia-life-in-a-unesco-biosphere-reserve | 240棵混合林带条带、雾中剪影 | 林缘参差、枯立木 | 长400m / 实例化 |
| M12 | 草甸草簇（黄绿枯草6种） | 参照图01-Finland.png | 交叉面草簇、黄绿斑驳、枯草色批量 | 草叶弯曲、风摆权重 | 簇0.4m / 粗≤200/簇 |
| M13 | 芦苇/香蒲（水边） | https://photodune.net/item/one-white-rowboat-moored-near-reed-grass-on-lake-during-a-cloudy-day/53787748 | 高杆芦苇、香蒲棒、批量密度变体 | 穗毛、叶脉 | 高1.8-2.5m / 粗≤300 |
| M14 | 泥炭藓沼泽面（红绿金斑驳） | https://lokali.travel/explore/en/north-karelia/patvinsuo-national-park.html | 丘包+水洼地形片、红绿金色斑 | 苔藓绒感、湿光泽 | 片20×20m / 粗≤8k |
| M15 | 棉花草 tuft（白穗） | https://www.instagram.com/p/DY2Kd1liq1w/ | 细杆白棉穗批量 | 绒毛透光 | 高0.5m / 粗≤150 |
| M16 | 地形起伏片（草甸微地形） | 参照图01-Finland.png | 0.3-1.2m起伏、黄绿湿岸分层色 | 侵蚀纹、草根土 | 100×100m / 粗≤20k |
| M17 | 前景水沟（浅沟+湿泥岸） | https://iso-orvokkiniitty.fi/dpaerkki/2020/07/31/iso-orvokkiniitty-the-site/ | 沟槽几何、水面片、湿泥岸、倒影色 | 水边泡沫、泥裂、草倒伏 | 长80m宽1.2m / 粗≤4k |
| M18 | 泥辙双车辙路 | 参照图01-Finland.png | 双辙凹陷、积水辙、中间草脊 | 轮胎纹、泥浆飞溅 | 长100m / 粗≤6k |
| M19 | 砂砾土路+路边沟 | https://seethis.place/en/finland/routes/koli-and-north-karelia-finland-s-most-painted-view/ | 灰砂砾面、路肩、排水沟 | 石子、车辙压实 | 长100m宽4m / 粗≤6k |
| M20 | 木板步道 pitkospuut（沼泽） | https://lokali.travel/explore/en/north-karelia/patvinsuo-national-park.html | 劈木板双排、横木、蜿蜒段批量 | 木纹湿滑、钉子、腐朽 | 段10m宽0.8m / 粗≤2k |
| M21 | 湖泊水面+芦苇岸 | https://www.instagram.com/p/DaI7kSiIc1O/ | 大水面片、岸线、芦苇带 | 波纹法线、倒影、睡莲 | 200×200m / 粗≤4k |
| M22 | 沼泽水洼群 | https://www.instagram.com/p/DK7Zv-Ut7_p/ | 不规则水洼片群、暗水面 | 边缘苔藓、水下泥色 | 洼2-8m / 粗≤3k |
| M23 | 木栈桥/码头 | https://www.instagram.com/p/DZZMRkmNL4r/ | 木桩、板面、栏杆 | 湿木、绳索、铁件 | 长12m / 粗≤3k |
| M24 | 白色划艇+船桨 | https://photodune.net/item/one-white-rowboat-moored-near-reed-grass-on-lake-during-a-cloudy-day/53787748 | 艇身、座板、双桨、系绳 | 木纹、漆面磨损、水线 | 长4.2m / 粗≤4k 细≤20k |
| M25 | 红色湖边小屋 sauna | https://terpano.com/p/lakeside | 红木屋、白窗框、烟囱、门廊 | 木板、屋顶苔藓、窗反光 | 6×4×4m / 粗≤6k 细≤30k |
| M26 | 篱笆/牧场围栏 | 参照图01-Finland.png | 木桩+横杆/铁丝，破损变体批量 | 木结、铁锈、倾斜 | 段20m / 粗≤1k |
| M27 | 干草堆/草捆（圆捆白膜） | https://www.dickforsman.com/2017/11/07/geese/ | 圆柱草捆、白/绿膜、散布 | 草丝、膜褶皱 | 直径1.5m / 粗≤800 |
| M28 | 拖拉机（红色旧款） | https://www.threads.com/@reofland/post/DZwl_rqjJ_X | 车身、轮胎、驾驶室粗形 | 锈迹、轮胎纹、灯具 | 长4m / 粗≤8k 细≤40k |
| M29 | 石头/冰川漂砾群 | https://www.visitkarelia.fi/en/north-karelia-life-in-a-unesco-biosphere-reserve | 不规则石块10变体、苔藓顶 | 岩面裂纹、苔藓分布 | 0.5-3m / 粗≤1k/个 |
| M30 | 枯立木/倒木 | https://lokali.travel/explore/en/north-karelia/patvinsuo-national-park.html | 灰白枯干、断枝、倒木批量 | 木腐纹、菌菇 | 高6-12m / 粗≤1.5k |
| M31 | 阴天云层穹顶 | 参照图01-Finland.png | 灰蓝云层片、层次云团 | 云边缘透光、雾霾带 | 半径500m / 粗≤2k |
| M32 | 黄昏/夜飞星空穹顶 | https://finland.jdvision.org/scenes/patvinsuo-national-park/ | 深蓝星空、银河带、地平线余晖 | 星点密度、薄云 | 半径500m / 粗≤2k |
| M33 | 雾带/晨雾片（低空） | https://www.instagram.com/p/DY2Kd1liq1w/ | 半透明雾片层、贴地 | 雾浓度渐变 | 100×20m / 粗≤500 |
| M34 | 野花斑块（羽扇豆/雏菊/毛茛） | https://www.facebook.com/groups/271625487184735/permalink/1599142914432979/ | 紫/白/黄花簇批量不重复 | 花瓣、叶形 | 簇0.6m / 粗≤400 |
| M35 | 蕨类/林下灌木 | https://seethis.place/en/finland/routes/koli-and-north-karelia-finland-s-most-painted-view/ | 蕨叶放射、蓝莓灌木 | 叶脉、浆果 | 高0.6m / 粗≤600 |
| M36 | 信息牌/路标/里程桩 | https://www.visitkarelia.fi/en/north-karelia-life-in-a-unesco-biosphere-reserve | 木牌、双柱、箭头牌 | 文字贴图、磨损 | 高1.8m / 粗≤800 |
| M37 | 电线杆+电线（远景） | 参照图01-Finland.png | 木杆、横担、电线弧线批量 | 绝缘子、鸟停线 | 高9m / 粗≤1k |
| M38 | 其他鸟：大天鹅/鹤/鹬 | https://www.pixtastock.com/tags/goose%20autumn?search_type=1&sort=4 | 白天鹅、灰鹤、鹬粗形各1 | 羽毛、喙腿 | 0.4-1.5m / 粗≤3k |
| M39 | 哺乳动物远景：驼鹿/狐/狍 | https://www.snowchange.org/2018/01/second-icca-site-linnunsuo-established-in-finland/ | 剪影级粗形、林缘站立 | 毛发、角、姿态 | 1-2.1m / 粗≤5k |
| M40 | 地面细节散布包（落叶/枝/粪/羽毛/水坑） | 参照图01-Finland.png | 散布小件批量、随机不重复 | 细节真实感、湿光泽 | 件0.1-0.5m / 粗≤200/件 |

## 批量派法（给 DeepSeek 集群粘贴）
```
按编号批量 Blender 建模：只做粗模列，精雕列不要做。每项先打开参考图链接对照形态颜色，Blender Python 脚本生成几何+顶点色/基础材质，导出 glb 到 experience/assets/models/，命名按清单规范，附正/侧/俯截图与面数回报。世界不能重复：同类变体形态/颜色/尺寸必须不同。做完一批回报编号清单，不要改引擎代码。
```

## 来源说明
参考链接为 2026-12-21 搜索真实芬兰北卡累利阿湿地/雁群/红谷仓/沼泽步道/湖岸页面，只作形态构图参考；版权归原作者，不下载贴图商用。场景数据真/示意明标不变。
