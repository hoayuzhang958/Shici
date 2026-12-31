# Shici · 拾词

[中文](README.md) · [Download Windows x64](https://github.com/hoayuzhang958/Shici/releases/latest) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Shici is a Chinese-language desktop reader for learners of English. Double-click a word or select a phrase in a PDF, DOCX or text file. Save the sentence with **S**, review with FSRS, and jump back to your source. The dictionary and review queue work offline.

![Reader and dictionary](docs/demo.png)

## Getting started

1. Download the asset ending in **Windows-x64.zip**, extract everything to a writable directory and run **拾词.exe**. Windows 10/11 x64, .NET Framework 4.8 and [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download) are required. The executable is unsigned. Compare the archive hash with the published SHA256SUMS.txt.
2. Open the sample or drag in a document. Scanned PDFs require OCR first. Review reminders are optional and use Windows Task Scheduler.
3. To use AI, open the sliders in the dictionary panel, enter [your own DeepSeek key](https://platform.deepseek.com/api_keys), test and save. Testing lists models. A paid query sends a term and an editable sentence directly to DeepSeek after confirmation. Local budgets are estimates. See [pricing](https://api-docs.deepseek.com/quick_start/pricing/).
4. Daily reading is off by default. Choose permitted sources under 来源. Each selected article creates a PDF in the sibling 材料 folder. Availability depends on publishers and permissions. No publisher articles are included.

Study history, document copies and cached text stay in data/. Only the API key is encrypted using Windows DPAPI. Keep this folder private. Back up both folders with the app closed before upgrading. Turn off reminders before moving the app.

## Building

From a Windows PowerShell console in the project root, run `.\tools\build.ps1`. The offline dependency archives are pinned by SHA-256. `.\tools\test.ps1` runs isolated checks with synthetic fixtures and no paid requests. Use `python tools/package.py` in a clean Git checkout with Python 3.10+ and then `.\tools\smoke.ps1` to test the extracted release.

[MIT license](LICENSE) for original code. [Security and privacy](SECURITY.md).
