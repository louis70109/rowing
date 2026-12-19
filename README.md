# 龍舟競速 Dragon Boat Rush

用手機陀螺儀划龍舟的 3D 競速遊戲。使用 three.js。
這是靜態網站，沒有建置步驟，也沒有伺服器。

## 玩法

1. 選賽道（100 或 200 公尺）、你的槳位（左或右）和槳長。
2. 按「開始比賽」。手機會詢問是否允許「動作與方向」感應器。請選擇允許。
3. 倒數後，**前後揮動手機**划槳。揮得越用力，那一槳越強。
4. 螢幕上方的時速表會顯示船速。下方會顯示你和隊友的出力，以及船頭偏向。
5. 左右兩側力道不平均，船就會偏。左槳較強，船偏右。右槳較強，船偏左。
6. 撞到別的船，會進入**水上格鬥**。
7. 衝線後會顯示名次與成績。成績榜只存在這支手機的瀏覽器裡。

建議橫向握持手機。

### 船員

一艘船有兩個槳位：左和右。你選一側。另一側由 NPC 隊友補上。
對手的三艘船也都由 NPC 駕駛。

### 槳長

槳長 80 到 140 公分。槳越長，每一槳的力量越大，但出槳越慢。
槳長也決定格鬥時的傷害與出手速度，規則相同。

### 水上格鬥

- 兩艘船各有兩人，每人 100 左右的血量。
- 揮動手機攻擊。畫面上的「攻擊」鈕與空白鍵也可以。
- 按住「防禦」鈕（鍵盤是 Shift 或 B）可減少 70% 傷害。防禦時不能攻擊。
- 一隊全部被擊倒就輸。30 秒到時，剩餘血量較多的一隊贏。
- 贏的船會加速 3 秒。輸的船落水，3 秒內不能划。

### 沒有手機感應器時

按「開始比賽」後，遊戲會等 1 秒，確認有收到真正的感應器資料。收不到時，畫面會自動出現「划」按鈕。常見原因：網址不是 https（手機瀏覽器會封鎖感應器）、iOS 沒有允許「動作與方向」、裝置沒有陀螺儀。

| 動作 | 按鍵 | 觸控 |
|---|---|---|
| 划槳／攻擊 | 空白鍵、Enter | 「划」、「攻擊」鈕 |
| 防禦 | Shift、B | 「防禦」鈕 |
| 暫停 | Esc | 右上角暫停鈕 |

## 目前的限制

- 目前只支援單機。你和 NPC 同船，對手也是 NPC。還沒有「兩支手機連線對戰」。
- 手感數值是用模擬估計的，還沒有大量真人實測。請見下方「調整手感」。
- 這個版本只在 Chromium 實測。iOS Safari 與實體手機的陀螺儀還沒有實機驗證。

## 在本機執行

需要任何一種靜態伺服器。例如：

```
python3 -m http.server 8000
```

然後開啟 `http://localhost:8000/`。手機的陀螺儀需要 HTTPS，所以要在手機上玩請用 GitHub Pages。

## 測試

需要 Node 20 以上。沒有任何依賴，不需要 `npm install`。

```
npm test
```

測試涵蓋規則與揮動偵測（`js/rules.js`、`js/input.js`）。畫面部分沒有自動測試。

## 檔案

| 檔案 | 內容 |
|---|---|
| `index.html`, `css/style.css` | 版面與樣式 |
| `js/main.js` | 遊戲流程、存檔、暫停 |
| `js/rules.js` | 規則：物理、槳長、NPC、碰撞、格鬥、成績（純函式） |
| `js/input.js` | 陀螺儀揮動偵測、鍵盤 |
| `js/race.js`, `js/fight.js` | 比賽與格鬥控制 |
| `js/scene.js`, `js/boat.js` | 3D 場景、船與槳手 |
| `js/ui.js`, `js/audio.js` | 畫面元件與音效 |
| `vendor/three/` | three.js（見下方） |

### 調整手感

所有數值都在 `js/rules.js` 的上方：

- `PHYS`：船速、阻力、轉向。
- `paddleStats`：槳長對力量與出槳速度的影響。
- `RIVAL_SKILLS`：三艘對手船的實力與攻擊性。
- `rubberPace`：領先或落後時，對手的速度修正。
- `FIGHT`：血量、時間限制、防禦減傷。

揮動靈敏度在 `js/input.js` 的 `StrokeDetector`（`on`、`full`）。

## 部署到 GitHub Pages

1. 到 repo 的 **Settings → Pages**。
2. **Source** 選 **GitHub Actions**。
3. 推送到預設分支時，`.github/workflows/pages.yml` 會先跑測試，再只發布 `index.html`、`css/`、`js/`、`vendor/`。也可以在 Actions 頁面手動執行。
4. 約一分鐘後，網址是 `https://<帳號>.github.io/<repo 名稱>/`。帳號若設了自訂網域，會轉到 `<自訂網域>/<repo 名稱>/`。
5. 手機感應器需要 https，請用 `https://` 開啟。帳號若設了自訂網域，`<帳號>.github.io/<repo 名稱>` 會轉到 `http://`。要讓它轉到 https，到設定該自訂網域的 repo（不是這個 repo）的 **Settings → Pages**，勾選 **Enforce HTTPS**。

專案所有路徑都是相對路徑，放在子路徑下也能運作。

## 第三方程式

three.js r187（MIT 授權），原封不動放在 `vendor/three/`，執行時不連到任何 CDN。

- 來源：npm 套件 `three@0.187.0`，檔案是 `build/three.module.js` 與 `build/three.core.js`。
- 套件完整性（sha512）：`Qiu7R+Cmh8CstZsY1uJOSWnVlfo7ZtNLV7mF8Jltk3LB3AtDu9cRZlcnRKkAk8Y4z6KKw35z7Y7Urd7jWY8etA==`
- 授權：`vendor/three/LICENSE`。
- 發布日期是 2026-10-30。用 OSV 查詢，這個版本沒有已知漏洞。

升級時：下載新版套件，核對 npm 的 `dist.integrity`，閱讀 changelog，再替換這兩個檔案並更新上面的版本與雜湊值。

網頁有 Content-Security-Policy：只允許本站的 script 與 style，不允許任何外部連線。
