# V1 第六刀集成说明（单写者，待克隆确认后执行）

顺序不变：integrate/00-world c94cdec 为基 → 合 main 9c3fa39 →
cherry-pick desktop b80401e+91beca4（orbit/yaw）→ 落一至六刀 patch
（新增 tile-selfhost.js / earth-entry-dom.js，更新 recording-catalog.js）
→ index.html 单写者挂载 earth-entry-dom（一个 mount 点，脚本顺序
earth-entry → earth-entry-ui → earth-entry-dom）→ 源码重建 pkg（禁手改）
→ 推 integrate/00-world 回读 → 浏览器全链截图/录屏/左右声像/720p30/
yaw+orbit 锚点实测。回滚锚点：c94cdec / 9c3fa39 / 91beca4。

B2：landcover 自托管按 tile-selfhost.js steps 执行（下载
landcover-vector.versatiles 约 4.4GB 或路线 bbox 抽取 → sha256 校验 →
自建服务 → tiles.json+样本瓦片探针 → 双署名显示），flipReadiness 全过
才翻 verified，demo 主机永不翻。DEM 按 DEM_ATTRIBUTIONS 逐源署名，
路线区未知显示全集，license 仍 null 不猜 SPDX，未 verified 不发请求。

C2：DOM 只渲染 viewModel/scienceView、只发 earth-entry 事件；
resetOrbit 走 onResetOrbit 相机回调不改 stage；科研六/体验九隔离
由 viewModel 保证，DOM 层不得直读 catalog。

D2：XC 主页面被 Anubis 拦、API v2 停；候选 candidateState 全过
（主页面核许可精确 SPDX+署名+下载 sha256）才登记，7 槽现全 gap，
合成标非历史。

未实测不称 V1 完成/真机达标；720p30 口径；八场景仅样板；3104 首例。
