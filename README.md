# Audio Translator Pro

將錄音整理成逐字稿或會議紀錄，並可翻譯成指定語言。使用者在首頁填入自己的 Google Gemini API Key；網站可部署為 Vite 靜態網站。

## 使用方式

1. 在首頁貼上 Gemini API Key。按「儲存 Key」後，同一網站、同一瀏覽器重新開啟時會自動帶入。未儲存的 Key 也可供本次使用。
2. 選擇「逐字稿」或「會議紀錄」。
3. 選擇錄音語言與輸出語言。預設自動辨識錄音、輸出繁體中文；「保留原文」可停用翻譯。
4. 上傳 M4A、MP3、WAV、AAC、FLAC、OGG、Opus、AIFF 等支援的音訊，按下產生按鈕。
5. 完成後可複製文字或下載 UTF-8 TXT。需要更新 Key 時重新輸入並儲存；「清除 Key」會移除此網站儲存的 Key。

### 輸出內容

| 類型 | 內容 |
| --- | --- |
| 逐字稿 | 依時間順序保留發言、重複與口語修正，提供時間標記及可區分的發言者標籤；無法辨認的內容明確標註。選擇不同輸出語言時，逐段完整翻譯。 |
| 會議紀錄 | 會議資訊、議題與討論重點、已確認決議、提案與待議事項、待辦事項、待釐清事項。錄音未提供的負責人、期限或基本資訊標記待確認，不將建議視為已採納決議。 |

結果是依錄音產生的草稿，重要姓名、日期、金額、發言者與決議應對照原音確認。達到模型輸出長度上限或連線中斷時，畫面會標示「未完成，僅部分結果」；已收到的文字仍可下載，檔名也會標註部分結果。長錄音可按議題分段處理。

## API Key 與音訊處理

- 按下儲存後，Key 會以可讀取的形式存在目前網站的 `localStorage`。此保存方式只適用於自己信任的瀏覽器環境；共用電腦使用後應清除。不同網站網址或瀏覽器不會共用這份設定。
- Key 與音訊由使用者的瀏覽器直接送往 Google Gemini，使用該 Key 的額度。程式碼沒有預設共用 Key，也不把部署環境的 Key 注入前端。
- 音訊透過 Gemini Files API 以原始檔案上傳，不經 Vercel Function，也不將整份檔案轉成 Base64。完成或失敗後會嘗試刪除本次上傳的遠端檔案；關閉頁面、斷線或刪除失敗時，仍受 Google Files API 的保留規則管理。
- 程式不保存逐字稿、會議紀錄或音訊歷史。需要保留結果時請下載 TXT。
- 目前模型為 `gemini-3.8-flash`。使用者的 API 權限、額度、音訊長度與模型輸出上限仍適用。音訊檔的本機容量檢查為 2 GB；容量可接受不代表每份長錄音都能一次完整輸出。

## 本機開發

建議使用 Node.js 22 或更新版本。專案保留 Bun lockfile，可執行：

```sh
bun install --frozen-lockfile
npm run dev
```

未安裝 Bun 時也可執行 `npm install`。開發網站預設為 `http://localhost:3000`，可用 `PORT` 調整。

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

`npm test` 使用模擬網路回應與合成測試資料，不需要真實 Key，也不會上傳錄音或消耗 Gemini 額度。它驗證大檔二進位上傳、兩種輸出提示、原文模式、上傳等待、完整及中斷的串流、錯誤訊息與遠端檔案清理。

`server.ts` 只提供開發／自架前端服務；已移除依賴環境 Key 的音訊代理。舊 `/api/transcribe` 路由回覆 410，提示舊版頁面重新整理。若以此 Express 伺服器提供正式建置，先建置並以 `NODE_ENV=production` 啟動 `npm start`。

## Vercel

`vercel.json` 指定 Vite、`npm run build` 與輸出目錄 `dist`。此版本的 Gemini Key 從首頁輸入，部署不需要 `GEMINI_API_KEY` 或 `VITE_GEMINI_API_KEY`。

推送功能分支可由既有 Git 整合建立預覽；合併至 Vercel 設定的正式分支後，依專案原有設定部署。若專案曾覆寫 Build Command 或 Output Directory，請與上述值保持一致。正式網址與預覽網址的瀏覽器儲存空間各自獨立。

## 參考文件

- [Google JS SDK Files API（支援瀏覽器 File／Blob）](https://googleapis.github.io/js-genai/release_docs/classes/files.Files.html)
- [Gemini Files API](https://aistudio.google.com/docs/files)
- [Gemini 音訊理解](https://aistudio.google.com/docs/audio)
- [Gemini 3.8 Flash](https://aistudio.google.com/docs/models/gemini-3.8-flash)
- [Vercel Functions 限制](https://vercel.com/docs/functions/limitations)
