# 潮汐重影 · Codex 研发规范

工作范围为本仓库的 experience/engine、experience/web、experience/tests 及 docs 进度记录。由仓库根启动时显式读此文件。服从当前用户授权、平台权限和仓库约定。仅主代理负责分工、共享接口、集成、进度和最终报告。子代理先读 SUBAGENTS.md 和分派的专题，禁止递归调度。

每轮先查看 git status -sb、远端版本和 PROGRESS.md，运行 python TIDAL_ENGINE_MASTER/check.py。保护已有科研管线、团队分支、未跟踪 V4 和未提交工作。M1 归档与引擎分离，不在 experience/index.html 覆盖已有档案。不要删除、重置或提交他人文件。原始数据、密钥、依赖缓存、大型构建产物不入库。

工作以实际可运行的增量为单位。逐项说明已测、未测与受阻，保留失败证据。每轮结束追加 PROGRESS.md，输出中文简报。概念图仅供构图与材质参考。不可用截图或影片冒充三维运行画面。
