# Calcora · fx-50FH II for iOS

離線 iOS 科學計算器（機型 `fx-50FH II`），透過原生 `WKWebView` + 自訂 `WKURLSchemeHandler` 封裝完整開源計算引擎，並由 GitHub Actions macOS CI 自動編譯為未簽署 `.ipa` 安裝檔。

## 功能特點
- **完整離線運作**：透過 `calcora://localhost/` 自訂協定載入本機 ES 模組，無需網路即可使用並持久化 `localStorage` 存檔。
- **完整 fx-50FH II 核心功能**：支援 COMP、CMPLX、BASE、SD、REG、PRGM 六大模式，23 組內建公式 (`FMLA`)、40 個科學常數 (`CONST`)、分數運算、統計回歸與原生 BASIC 程式執行。
- **獨立繪製高解析硬體質感介面**：無版權圖片與商標疑慮，提供「經典岩灰 / 深邃石墨 / 簡潔銀白」三款主題、完整 SHIFT/ALPHA/CMPLX/BASE/SD 按鍵標記、中央 `REPLAY` 方向鍵。
- **iOS 原生震動回饋**：按鍵透過 `WKScriptMessageHandler` 觸發 `UIImpactFeedbackGenerator` 觸覺回饋，另附可選按鍵音效與 LCD 對比度調整。
- **Program Studio & 變數檢視**：支援 P1–P4 程式編輯、符號面板一鍵插入、內建範例程式載入、JSON 備份還原、以及可選解除 680 B 容量限制。
- **多語言介面**：繁體中文 / 简体中文 / English。

## 下載與安裝 IPA
本倉庫每次推送至 `main` 都會自動透過 GitHub Actions (`macos-15`) 編譯產生未簽署的 `Calcora-fx50FH-II.ipa`：
1. 前往 **Releases** 或 **Actions → Build iOS IPA → Artifacts** 下載 `Calcora-fx50FH-II.ipa`。
2. 使用以下任一工具側載安裝到 iPhone / iPad：
   - **AltStore** / **SideStore**（免費 Apple ID 可每 7 天自動續簽）
   - **Sideloadly**（Windows / macOS 電腦側載）
   - **TrollStore**（支援裝置免簽永久安裝）
   - **Feather** / **ESign**（搭配個人簽名證書）

## 專案結構
- `Calcora/Sources/`：Swift / UIKit `WKWebView` 原生殼層、`BundleSchemeHandler`（離線資源協定）、震動回饋與狀態列主題橋接
- `Calcora/Web/`：計算器前端介面（`index.html`, `styles.css`, `app.js`）與 MIT 授權之核心引擎（`js/*.js`）
- `Calcora/Resources/`：`Info.plist` 與 `Assets.xcassets`（AppIcon、LaunchBackground）
- `project.yml`：XcodeGen 專案設定檔
- `.github/workflows/build-ipa.yml`：GitHub Actions macOS 自動打包 `.ipa` 工作流程

## 授權與聲明
- 核心計算引擎 (`Calcora/Web/js/*.js`) 源自 [CalcX Public Beta](https://hanprprpcal.pages.dev/) / `throwingogo-hub/fx-50fh-ii`，依 **MIT License**（詳見 [LICENSE](./LICENSE) 與 [NOTICE.txt](./NOTICE.txt)）授權。
- 本專案未包含任何受版權保護之機身照片、商標或第三方付費／追蹤程式碼；介面與圖示均為獨立繪製。
- 獨立開發的非官方模擬器，未獲任何製造商或考試機構認證；重要結果請以實機核對。