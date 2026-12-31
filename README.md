# 拾词 Shici

[下载 Windows x64 便携版](https://github.com/hoayuzhang958/Shici/releases/latest) · [English](README_EN.md) · [使用说明](使用说明.txt) · [版本记录](CHANGELOG.md)

从自己正在读的英文文章里积累词汇。双击查词，拖选短语，按 **S** 把释义和原句一起存进复习卡。读到熟悉的单词却看不懂那句话时，可以选择用自己的 DeepSeek 账号精查。

![拾词阅读界面，左侧书架，中间英文原文，右侧本地词典](docs/demo.png)

## 从第一篇文章开始

1. 在 [Releases](https://github.com/hoayuzhang958/Shici/releases/latest) 的 Assets 中下载文件名以 `Windows-x64.zip` 结尾的压缩包。完整解压到可写目录，双击 `Shici/拾词.exe`。Source 包供开发者编译。
2. 先读内置短文 *A Walk Before Work*，拖选 *in the long run*。也可以拖入 DOCX、文字版 PDF、TXT，或粘贴一段英文。扫描版 PDF 需要先做 OCR。
3. 收藏后进入「复习」，先回忆再显示答案。按 1 到 4 评分，FSRS 安排下次复习。每日提醒可选，会创建当前 Windows 用户的计划任务。
4. 在「生词本」编辑释义、回到原文或导出 CSV。程序会记住上次的阅读位置。

支持 Windows 10/11 x64，需要 [.NET Framework 4.8](https://dotnet.microsoft.com/download/dotnet-framework/net48) 和 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download)。运行包自带词典及外刊所需的 Python。程序未签名，可用 `Get-FileHash .\Shici-v1.0.0-Windows-x64.zip` 对照发行页的 SHA256SUMS.txt。

## 哪些功能需要联网

| 功能 | 触发方式 | 发送的数据 |
| --- | --- | --- |
| 阅读、基础查词、收藏、复习、查看缓存 | 本地运行 | 无需账号和网络 |
| 每日外刊 | 点击「来源」主动启用，取消全部来源可关闭 | 向所选站点请求订阅源或文章，不发送文档和词卡 |
| 测试连接 | 在精查设置点击测试 | 用密钥请求 DeepSeek 模型列表，不发起生成，不验证余额 |
| DeepSeek 精查 | 未命中缓存且在原生确认窗口同意 | 词条、可编辑的单句和查询指令，使用个人账号计费 |

### 可选的 AI 精查

在右侧查词栏点滑杆，前往 [DeepSeek 开放平台](https://platform.deepseek.com/api_keys) 创建自己的 API Key，粘贴、测试连接并保存。请求直接发往 api.deepseek.com，模型为 `deepseek-flash`。项目不提供共享密钥或中转服务。

单词有文中义、其他常见义、分级近义词和搭配。短语有语境解释和近义表达。点蓝色英文可以继续查，按 Alt + ← 返回。难度分级和解释可能有误。下图使用合成的测试释义。

![在原句中了解 charge 的含义](docs/aiword.png)

「用量」可查看估算和设置每日、每月上限。预算只约束本程序后续的精查，不能保证绝对封顶。实际费用以 [官方价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 和账单为准。[设置截图](docs/preferences.png) · [用量示例](docs/billweek.png)

### 可选的每日外刊

打开「来源」选择允许使用的内容。可先试 NASA 的官方 RSS。其余四个来源需要自行确认拥有对应的自动访问、保存权限。各站点对 AI 使用另有要求，详见[来源说明](THIRD_PARTY_NOTICES.md#文章与来源)。仓库和发行包均不附媒体正文。

按北京时间每天打开时选文。优先选择 7 天内有因果、证据或对比线索的英文文章。启发式评分不能保证质量和完整性。点击「换一篇」选新文章，每篇入选文章自动在程序文件夹旁的 `材料` 目录生成一份 PDF。网络中断、站点限制或无合格文章时可能无法更新。完全退出时不会运行选文任务。

## 数据和升级

在关机或移动前先关闭程序。升级前关闭复习提醒，备份旧版 `data/` 和同级 `材料/`，完整解压新版本到新目录，在首次启动前复制原来的 data，再按需重新开启提醒。密钥由 Windows 当前账户加密，换用户或电脑请重新配置。书库、例句、缓存、外刊及其备份含个人资料，**不要把自己的安装目录上传或分享**。详见[安全说明](SECURITY.md)。

## 本地开发

在 Windows x64 桌面环境中打开 PowerShell，进入项目根目录。编译器来自 .NET Framework。首次编译在本机核验并解压随附的官方 Python 和依赖包，无需另装 Node 或 Python。

```powershell
.\tools\build.ps1
.\拾词.exe
```

关闭公开版后运行以下检查。测试生成自己的文档和模拟释义，不使用个人资料或付费服务。制作发行包另需安装 Git 和 Python 3.10+，在干净 Git 提交上运行。

```powershell
.\tools\test.ps1
python tools/package.py
.\tools\smoke.ps1
```

- `src/` 管理 Windows 窗口、本地数据、精查确认、预算与外刊进程。`web/` 提供阅读界面和复习交互。
- `press/` 负责筛选和生成 PDF。`tools/vendor.sha256` 固定依赖。更换依赖时更新哈希，把旧的 `runtime/py` 移出后重新编译。
- `tools/package.py` 从 Git HEAD 构建源码包、Windows 便携版和校验文件，输出到 `dist/`。推送与 VERSION 一致的版本标签时，GitHub Actions 在测试成功后为新标签创建 Release。
- 发布前更新 VERSION、程序集版本和变更记录。请勿把个人文件或凭据加入 Git。

原创代码使用 [MIT](LICENSE)。第三方包、词典和媒体内容分别适用[各自的许可](THIRD_PARTY_NOTICES.md)。
