# Third-party notices

The MIT license in the project root covers original Shici code only. The upstream packages retain their own terms. This distribution includes the following components.

| Component | License and location |
| --- | --- |
| [ECDICT](https://github.com/skywind3000/ECDICT) | MIT, runtime/ECDICT-LICENSE.txt. Converted CSV to SQLite, added a small phrase list. See tools/dictionary.py. |
| [WebView2 SDK 1.0.2903.40](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40) | Microsoft BSD-style notice, runtime/WebView2-LICENSE.txt. The installed Edge runtime is a separate system prerequisite. |
| [PDF.js 5.6.205](https://github.com/mozilla/pdf.js) | Apache-2.0, web/lib/PDFJS-LICENSE.txt. Module names use .js. Preserve the separate LICENSE files under cmaps, iccs, standard_fonts and wasm, including decoder notices. |
| [ts-fsrs 5.2.3](https://github.com/open-spaced-repetition/ts-fsrs) | MIT, web/lib/FSRS-LICENSE.txt |
| [CPython 3.13.12 Windows embeddable](https://www.python.org/downloads/release/python-31312/) | PSF license and included third-party notices, runtime/py/LICENSE.txt. The search path adds the bundled packages directory. |
| [ReportLab](https://pypi.org/project/reportlab/5.2.0/) | BSD, including separate notices and source for bundled fonts under reportlab/fonts. Shici uses locally installed Windows fonts for reading PDFs. |
| [Pillow](https://pypi.org/project/pillow/13.0.0/) and [lxml](https://pypi.org/project/lxml/6.2.1/) | MIT-CMU and BSD-3-Clause with bundled component notices |
| [Requests](https://pypi.org/project/requests/2.34.2/), [urllib3](https://pypi.org/project/urllib3/2.8.1/), [idna](https://pypi.org/project/idna/3.22/), [charset-normalizer](https://pypi.org/project/charset-normalizer/3.5.3/) | Apache-2.0 with NOTICE, MIT, BSD-3-Clause and MIT respectively |
| [certifi](https://pypi.org/project/certifi/2026.11.20/#files) | MPL-2.0, unmodified certificate bundle. Source distribution available at the linked version. |

The pinned originals are in tools/vendor in the developer archive. In the Windows archive, Python package notices are in runtime/py/packages under each distribution's .dist-info/licenses directory. The app uses system fonts and Windows SQLite. These system components are not supplied separately. DeepSeek is an optional external service.

## 文章与来源

本项目与下列机构无隶属或背书关系。发行包不附媒体文章、图片或报刊 PDF。选文只在用户开启并选择来源后运行。文章、标识和第三方材料归相应权利人所有。可访问网页或已有订阅不代表享有批量获取、永久保存、再发布或提交给 AI 的权限。条款可能更新，请以实际授权为准。

| 来源 | 使用前核对 |
| --- | --- |
| [NASA 官方 RSS](https://www.nasa.gov/feed/) | 限学习用途，保留署名及原文链接，注意[媒体指南](https://www.nasa.gov/nasa-brand-center/images-and-media/)及第三方权利。 |
| [The Guardian](https://www.theguardian.com/help/terms-of-service) | 自动访问与涉及 AI 的用途有明确限制。未取得所需许可时不要启用。 |
| [TIME](https://content.time.com/help/hmember/agreement.html) | 需核对对应站点现行条款和授权范围，历史站点的协议不能代替当前授权。 |
| [The Economist](https://www.economist.com/syndication/permissions) | 请向媒体确认所需的内容复用及自动访问权限。 |
| [Scientific American](https://www.scientificamerican.com/page/terms-of-use/) | 请核对使用条款以及单篇文章的权利声明。 |

软件不处理登录或订阅凭据，不绕过付费墙。遇到拒访、订阅提示、受限标记或无法判定文章完整性时可能跳过。请勿把未经许可的文章加入本仓库、测试样本或发行包。
