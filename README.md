# wood-floor-quote-admin

木地板報價後台前端（GitHub Pages 版）。

## 後台網址

- 線上：`https://brian8070.github.io/wood-floor-quote-admin/`
- 本機 API：`http://127.0.0.1:4010`

## API 連線方式

系統會依序使用以下 API Base：

1. URL 參數 `?api=...`
2. 瀏覽器已儲存的 API（localStorage）
3. 本機開啟時用同源（`localhost` / `127.0.0.1`）
4. 非本機開啟時預設 `http://127.0.0.1:4010`

範例：

- `https://brian8070.github.io/wood-floor-quote-admin/?api=https://your-api-domain.com`

## 主要功能

- 管理員登入
- 編輯品牌產品資料
- 系列下拉篩選（Balterio / EGGER）
- 送出後同步更新 owner / designer catalog
- 密碼變更
