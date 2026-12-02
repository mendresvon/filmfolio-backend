# FilmFolio Backend API

Language Select / 語言選擇：
* [English](#english)
* [繁體中文 (Taiwan)](#繁體中文-taiwan)

---

# English

FilmFolio Backend is a Node.js and Express API for movie search and watchlists. It stores data in **MongoDB Atlas**, caches search results in **Redis**, and runs in **Docker**.

The service is deployed on **Google Cloud Run** with **GitHub Actions** and **Google Cloud Build**.


---

## System Architecture

```mermaid
graph TD
    Client[Client Application] -->|HTTPS Requests| CloudRun[Google Cloud Run API Gateway]
    
    subgraph Express Application Layer
        CloudRun -->|1. Request Parsing| Parser[Express Middleware]
        Parser -->|2. Authentication| AuthMW[JWT Auth Middleware]
        AuthMW -->|3. Validation| ValMW[express-validator]
        ValMW -->|4. Route Matching| Router[Express Router]
    end
    
    subgraph Data & Caching Services
        Router -->|Auth / Watchlist CRUD| Mongo[(MongoDB Atlas)]
        Router -->|Movie Search API| MoviesController[Movies Controller]
        
        MoviesController -->|Read Cache| Redis[(Redis Cache)]
        Redis -->|Cache Hit| ReturnCache[Return Formatted Movies]
        Redis -.->|Cache Miss / Timeout Fallback| TMDB[TMDB API Gateway]
        TMDB -->|Fetch & Format| ReturnTMDB[Return Movies]
        ReturnTMDB -->|Cache Async EX: 1hr| Redis
    end

    classDef primary fill:#2563eb,stroke:#1d4ed8,color:#fff,stroke-width:2px;
    classDef secondary fill:#059669,stroke:#047857,color:#fff,stroke-width:2px;
    classDef database fill:#7c3aed,stroke:#6d28d9,color:#fff,stroke-width:2px;
    class Client,CloudRun primary;
    class Parser,AuthMW,ValMW,Router,MoviesController secondary;
    class Mongo,Redis,TMDB database;
```

---

## Technical Highlights

### Redis cache-aside implementation
The `/api/movies/search` endpoint uses a **cache-aside** architecture with Redis:
* **Fallback:** If Redis is unavailable, queries use the TMDB API directly.
* **Expiration:** Cached search queries use a one-hour TTL (`EX 3600`).

### Authorization and data integrity
* **State-Free JWT Authentication:** Route protection is handled by a custom HTTP header parser middleware verifying signatures with custom JSON Web Tokens (`Authorization: Bearer <token>`).
* **Atomic MongoDB Updates:** To prevent race conditions during concurrent requests (e.g., adding the same movie to a watchlist twice), the backend uses MongoDB atomic updates like `$push` coupled with unique matching predicates (`$ne`), and `$pull` for instant updates.
* **Input validation:** `express-validator` checks signup and login payloads before they reach the controllers.

### 🐳 Modern DevOps & Containerization
* **Container runtime:** The Dockerfile uses Node.js 24 LTS on Alpine Linux and runs the process as the `node` user.
* **Optimized Production Installation:** Runs `npm ci --omit=dev` to ensure only runtime dependencies are packaged, drastically reducing container size.
* **Continuous delivery on Google Cloud:** GitHub Actions runs tests and checks the container against MongoDB. On a push to `main`, it builds and deploys a new Cloud Run revision in `asia-east1` and checks its database health before sending production traffic to it.

---

## Tech Stack

| Technology | Purpose | Key Details |
| :--- | :--- | :--- |
| **Node.js / Express** | Application Runtime | Express v5, CommonJS |
| **MongoDB / Mongoose** | Persistent Storage | Document-based, Schema Validation, Atomic Updates |
| **Redis / ioredis** | High-Speed Cache | Key-Value Store, 1-Hour TTL Caching, Resilient Fallback |
| **JSON Web Tokens (JWT)** | Authorization | Stateless Session Signing |
| **BcryptJS** | Cryptographic Hashing | 10-Rounds Password Hashing |
| **Docker** | Containerization | Alpine Linux Base, Production Mode Setup |
| **GitHub Actions** | CI/CD | Google Cloud Platform Integration, Automated Builds |
| **Google Cloud Run** | Serverless Hosting | Region: `asia-east1`, Serverless Auto-scaling |

---

## API Reference

All protected endpoints require an `Authorization` header containing a valid JWT token:
```http
Authorization: Bearer <JWT_TOKEN>
```

### Authentication Routes

#### Register User
* **URL:** `/api/auth/register`
* **Method:** `POST`
* **Access:** Public
* **Validation:** Passwords must contain at least 6 characters and at most 72 UTF-8 bytes. The endpoint allows 10 registration attempts per IP every 15 minutes.
* **Request Body:**
  ```json
  {
    "email": "user@example.com",
    "password": "securepassword123"
  }
  ```
* **Success Response:** `201 Created`
  ```json
  {
    "msg": "User registered successfully",
    "userId": "603d659e5f5f3e2b20757a3e"
  }
  ```

#### Login User
* **URL:** `/api/auth/login`
* **Method:** `POST`
* **Access:** Public
* **Request Body:**
  ```json
  {
    "email": "user@example.com",
    "password": "securepassword123"
  }
  ```
* **Success Response:** `200 OK`
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
  ```

---

### Movie Routes

#### Search Movies
* **URL:** `/api/movies/search`
* **Method:** `GET`
* **Access:** Private
* **Query parameters:** `query` (required, 1 to 100 Unicode code points) and `page` (optional, integer from 1 to 500, default 1).
* **Success response:** `200 OK`. The body contains the page's movies, including entries without a poster. The `X-Total-Pages` response header contains the page count.
* **Errors:** `400` for an invalid query or page, `502` when TMDB is unavailable, and `504` when TMDB exceeds the request deadline.
  ```json
  [
    {
      "id": 550,
      "title": "Fight Club",
      "posterPath": "/pB8BM7rnGgK217N2vXZSgZsS8JS.jpg",
      "releaseDate": "1999-10-15"
    }
  ]
  ```

---

### Watchlist Routes

#### Create Watchlist
* **URL:** `/api/watchlists`
* **Method:** `POST`
* **Access:** Private
* **Request Body:**
  ```json
  {
    "name": "Sci-Fi Favorites",
    "description": "My top science fiction picks."
  }
  ```
* **Success Response:** `200 OK`

#### Get All Watchlists
* **URL:** `/api/watchlists`
* **Method:** `GET`
* **Access:** Private
* **Success Response:** `200 OK` (Sorted by creation date ascending)

#### Get Single Watchlist
* **URL:** `/api/watchlists/:id`
* **Method:** `GET`
* **Access:** Private
* **Success Response:** `200 OK`

#### Update Watchlist
* **URL:** `/api/watchlists/:id`
* **Method:** `PUT`
* **Access:** Private
* **Request Body:**
  ```json
  {
    "name": "Updated Watchlist Name",
    "description": "New description details."
  }
  ```
* **Success Response:** `200 OK`

#### Delete Watchlist
* **URL:** `/api/watchlists/:id`
* **Method:** `DELETE`
* **Access:** Private
* **Success Response:** `200 OK`
  ```json
  { "msg": "Watchlist removed" }
  ```

#### Add Movie to Watchlist
* **URL:** `/api/watchlists/:id/movies`
* **Method:** `POST`
* **Access:** Private (Atomic, Max 500 movies/list)
* **Validation:** `movieId` must be a positive safe integer, supplied as a JSON number or a digit-only string. `movieTitle` must contain text and may have up to 500 characters. `posterPath` may be `null` or a string of up to 500 characters.
* **Error Response:** `400 Bad Request` for invalid IDs or titles, before any watchlist database access. ID errors return `{ "msg": "movieId must be a positive safe integer" }`; title errors return `{ "msg": "movieTitle must be a nonempty string" }`.
* **Request Body:**
  ```json
  {
    "movieId": 550,
    "movieTitle": "Fight Club",
    "posterPath": "/pB8BM7rnGgK217N2vXZSgZsS8JS.jpg"
  }
  ```
* **Success Response:** `200 OK` (Returns the updated movies array)

#### Remove Movie from Watchlist
* **URL:** `/api/watchlists/:watchlistId/movies/:movieId`
* **Method:** `DELETE`
* **Access:** Private (Atomic)
* **Validation:** `movieId` must contain only decimal digits and represent a positive safe integer (1–9007199254740991). Values such as `123abc`, `-123`, `123.5`, and whitespace are rejected rather than partially parsed.
* **Error Response:** Invalid IDs return `400 Bad Request` with `{ "msg": "movieId must be a positive safe integer" }` before database access. An omitted/empty ID path does not match the route and returns `404 Not Found` without modifying a watchlist.
* **Success Response:** `200 OK`
  ```json
  { "msg": "Movie removed" }
  ```

---

## Local Setup & Development

To run the backend locally, follow these steps:

### Prerequisites
* **Node.js 24 LTS**. With nvm, run `nvm install` to select the version in `.nvmrc`.
* **MongoDB** (Local instance or MongoDB Atlas Connection string)
* **Redis** (Local instance running on port 6379, optional)

### Step 1: Clone & Install Dependencies
```bash
git clone https://github.com/mendresvon/filmfolio-backend.git
cd filmfolio-backend
npm ci
```

### Step 2: Configure Environment Variables
Create a `.env` file in the root of the `backend` directory:
```env
PORT=3001
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_signing_secret_key
TMDB_API_KEY=your_tmdb_developer_api_key
REDIS_URL=redis://localhost:6379
```

### Step 3: Run the Application
For local development with Node's watch mode:
```bash
npm run dev
```
For production run:
```bash
npm start
```

Run `npm test` to check the API and validation logic.

---

## Docker Execution

To containerize the application locally:

### 1. Build the Docker Image
```bash
docker build -t filmfolio-backend .
```

### 2. Run the Container
```bash
docker run -p 3001:8080 --env-file .env -e PORT=8080 filmfolio-backend
```

---

## Deployment & CI/CD Pipeline

The project uses GitHub Actions to automate GCP deployments. 

### Trigger Workflow
Pull requests and pushes to `main` run the test suite and container health check. A successful push builds the release, checks the new revision, and routes traffic to it.

### Secrets Configuration
To enable the pipeline in a personal fork, configure the following secrets in GitHub Repository Settings (`Settings > Secrets and variables > Actions`):

* `GCP_PROJECT_ID`: The Google Cloud project ID, stored as a repository variable or secret.
* `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT`: Repository variables for the Google Cloud federation provider and deploy service account.
* `GCP_SA_KEY`: The existing deploy key used during migration. After you verify a deployment with federation, revoke this key and remove the secret.
* `MONGO_URI`: Production MongoDB Connection string.
* `REDIS_URL`: Production Redis url (e.g. Memorystore or Upstash).
* `JWT_SECRET`: Crypto signature key for production tokens.
* `TMDB_API_KEY`: TMDB developer credentials.

---
---

# 繁體中文 (Taiwan)

FilmFolio 是一個基於 **Node.js** 和 **Express** 構建的安全、高效能且容器化的電影目錄與待看清單管理後端 API。它利用 **MongoDB Atlas** 進行文件導向的資料持久化儲存，使用 **Redis** 進行高效能的搜尋快取並具備高可用性容錯機制，並使用 **Docker** 進行標準化本地開發與雲端部署。

本應用程式透過 **GitHub Actions** 與 **Google Cloud Build** 驅動的自動化持續部署（CI/CD）管線，部署於 **Google Cloud Run**。

本專案庫針對可擴展性、強健性及程式碼品質進行了優化，非常適合作為研究所層級系統與軟體工程的指標性參考專案。

---

## 系統架構

```mermaid
graph TD
    Client[用戶端應用程式] -->|HTTPS 請求| CloudRun[Google Cloud Run API 閘道]
    
    subgraph Express 應用程式層
        CloudRun -->|1. 請求解析| Parser[Express 中間件]
        Parser -->|2. 身分驗證| AuthMW[JWT 身分驗證中間件]
        AuthMW -->|3. 資料驗證| ValMW[express-validator]
        ValMW -->|4. 路由匹配| Router[Express 路由器]
    end
    
    subgraph 資料與快取服務
        Router -->|Auth / 待看清單 CRUD| Mongo[(MongoDB Atlas)]
        Router -->|電影搜尋 API| MoviesController[電影控制器]
        
        MoviesController -->|讀取快取| Redis[(Redis 快取)]
        Redis -->|快取命中| ReturnCache[回傳格式化電影資料]
        Redis -.->|快取未命中 / 超時容錯降級| TMDB[TMDB API 閘道]
        TMDB -->|擷取與格式化| ReturnTMDB[回傳電影資料]
        ReturnTMDB -->|非同步寫入快取 EX: 1小時| Redis
    end

    classDef primary fill:#2563eb,stroke:#1d4ed8,color:#fff,stroke-width:2px;
    classDef secondary fill:#059669,stroke:#047857,color:#fff,stroke-width:2px;
    classDef database fill:#7c3aed,stroke:#6d28d9,color:#fff,stroke-width:2px;
    class Client,CloudRun primary;
    class Parser,AuthMW,ValMW,Router,MoviesController secondary;
    class Mongo,Redis,TMDB database;
```

---

## 技術亮點

### 🚀 強健的快取旁路實作 (Redis Cache-Aside)
為最小化延遲並避免超出第三方 API 呼叫限制，`/api/movies/search` 端點採用了 **快取旁路 (Cache-Aside)** 架構：
* **快取備援：** Redis 發生故障或逾時時，後端會直接向 TMDB API 查詢。
* **自動過期機制：** 快取搜尋結果設定了 1 小時的明確存活時間（TTL, `EX 3600`），在減輕 TMDB API 流量負擔的同時確保資料新鮮度。

### 🛡️ 安全的身分驗證與資料完整性
* **無狀態 JWT 身分驗證：** 路由保護由自訂的 HTTP 標頭解析中間件（Middleware）負責，用於驗證自訂 JSON Web Token（`Authorization: Bearer <token>`）的簽章。
* **不可分割的 MongoDB 原子更新：** 為了防止並行請求引起的競爭條件（Race Conditions，例如同時發送請求將同一部電影重複加入待看清單），後端使用 MongoDB 原子更新操作（如 `$push` 配合 `$ne` 條件判斷，以及 `$pull` 進行即時刪除）。
* **嚴格的輸入驗證與清理：** 使用 `express-validator` 對註冊、登入與待看清單等路由進行嚴格的資料格式（Schema）驗證，在請求進入控制器之前，即時攔截並阻止潛在的 SQL/NoSQL 注入攻擊與格式錯誤的輸入。

### 🐳 現代化 DevOps 與容器化
* **容器執行環境：** Dockerfile 使用 Alpine Linux 上的 Node.js 24 LTS，並以 `node` 使用者執行程式。
* **生產環境依賴優化：** 執行 `npm ci --omit=dev` 確保僅封裝執行時期（Runtime）所需的依賴套件，大幅降低容器大小。
* **Google Cloud Platform 自動化部署：** GitHub Actions 在程式碼推送至 `main` 分支時，會自動觸發 Google Cloud Build 進行映像檔建置，並將其部署至 **Google Cloud Run**（`asia-east1` 區域）實現無伺服器（Serverless）自動彈性擴展。

---

## 技術棧 (Tech Stack)

| 技術組件 | 用途 | 關鍵細節 |
| :--- | :--- | :--- |
| **Node.js / Express** | 應用程式執行環境 | Express v5, CommonJS |
| **MongoDB / Mongoose** | 持久化資料儲存 | 文件導向、Schema 驗證、原子性更新 |
| **Redis / ioredis** | 高速快取層 | 鍵值對儲存、1小時 TTL 快取、容錯降級機制 |
| **JSON Web Tokens (JWT)** | 使用者授權 | 無狀態階段簽章 |
| **BcryptJS** | 加密雜湊驗證 | 10 輪密碼雜湊加密 |
| **Docker** | 服務容器化 | Alpine Linux 基礎、生產環境模式設定 |
| **GitHub Actions** | CI/CD 自動化 | 與 Google Cloud Platform 整合，自動化建置 |
| **Google Cloud Run** | 無伺服器代管 | `asia-east1` 區域，無伺服器自動彈性擴展 |

---

## API 接口說明 (API Reference)

所有受保護的 API 端點皆必須在 HTTP Header 中帶入有效的 JWT 憑證：
```http
Authorization: Bearer <JWT_TOKEN>
```

### 使用者驗證路由 (Authentication)

#### 註冊使用者
* **URL:** `/api/auth/register`
* **Method:** `POST`
* **Access:** 公開 (Public)
* **驗證：** 密碼至少須有 6 個字元，UTF-8 編碼後最多 72 位元組。每個 IP 位址每 15 分鐘最多可嘗試註冊 10 次。
* **Request Body:**
  ```json
  {
    "email": "user@example.com",
    "password": "securepassword123"
  }
  ```
* **成功回應:** `201 Created`
  ```json
  {
    "msg": "User registered successfully",
    "userId": "603d659e5f5f3e2b20757a3e"
  }
  ```

#### 登入帳號
* **URL:** `/api/auth/login`
* **Method:** `POST`
* **Access:** 公開 (Public)
* **Request Body:**
  ```json
  {
    "email": "user@example.com",
    "password": "securepassword123"
  }
  ```
* **成功回應:** `200 OK`
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
  ```

---

### 電影路由 (Movie Routes)

#### 搜尋電影
* **URL:** `/api/movies/search`
* **Method:** `GET`
* **Access:** 受保護 (Private)
* **查詢參數：** `query` 為必填，長度為 1 至 100 個 Unicode 碼位。`page` 為選填，接受 1 至 500 的整數，預設為 1。
* **成功回應：** `200 OK`。回應包含該頁的電影，也會保留沒有海報的電影。`X-Total-Pages` 回應標頭提供總頁數。
* **錯誤回應：** 查詢或頁碼無效時回傳 `400`，TMDB 無法提供服務時回傳 `502`，逾時時回傳 `504`。
  ```json
  [
    {
      "id": 550,
      "title": "Fight Club",
      "posterPath": "/pB8BM7rnGgK217N2vXZSgZsS8JS.jpg",
      "releaseDate": "1999-10-15"
    }
  ]
  ```

---

### 待看清單路由 (Watchlist Routes)

#### 建立待看清單
* **URL:** `/api/watchlists`
* **Method:** `POST`
* **Access:** 受保護 (Private)
* **Request Body:**
  ```json
  {
    "name": "科幻最愛",
    "description": "我最推薦的科幻電影清單。"
  }
  ```
* **成功回應:** `200 OK`

#### 取得所有待看清單
* **URL:** `/api/watchlists`
* **Method:** `GET`
* **Access:** 受保護 (Private)
* **成功回應:** `200 OK` (依建立時間由舊到新排序)

#### 取得單一待看清單詳細資訊
* **URL:** `/api/watchlists/:id`
* **Method:** `GET`
* **Access:** 受保護 (Private)
* **成功回應:** `200 OK`

#### 更新待看清單
* **URL:** `/api/watchlists/:id`
* **Method:** `PUT`
* **Access:** 受保護 (Private)
* **Request Body:**
  ```json
  {
    "name": "更新後的清單名稱",
    "description": "新的描述細節。"
  }
  ```
* **成功回應:** `200 OK`

#### 刪除待看清單
* **URL:** `/api/watchlists/:id`
* **Method:** `DELETE`
* **Access:** 受保護 (Private)
* **成功回應:** `200 OK`
  ```json
  { "msg": "Watchlist removed" }
  ```

#### 將電影加入待看清單
* **URL:** `/api/watchlists/:id/movies`
* **Method:** `POST`
* **Access:** 受保護 (Private, 原子操作, 單一清單上限 500 部電影)
* **輸入驗證：** `movieId` 必須是正安全整數，可以是 JSON 數字或僅含十進位數字的字串。`movieTitle` 必須包含文字，最多 500 個字元。`posterPath` 可為 `null`，或最多 500 個字元的字串。
* **錯誤回應：** 無效 ID 或片名會在存取待看清單資料庫前回傳 `400 Bad Request`。ID 錯誤回傳 `{ "msg": "movieId must be a positive safe integer" }`；片名錯誤回傳 `{ "msg": "movieTitle must be a nonempty string" }`。
* **Request Body:**
  ```json
  {
    "movieId": 550,
    "movieTitle": "Fight Club",
    "posterPath": "/pB8BM7rnGgK217N2vXZSgZsS8JS.jpg"
  }
  ```
* **成功回應:** `200 OK` (回傳更新後的電影陣列)

#### 從待看清單移除電影
* **URL:** `/api/watchlists/:watchlistId/movies/:movieId`
* **Method:** `DELETE`
* **Access:** 受保護 (Private, 原子操作)
* **輸入驗證：** `movieId` 必須僅含十進位數字，且代表正安全整數（1–9007199254740991）。`123abc`、`-123`、`123.5` 或空白等輸入會遭到拒絕，不會進行部分解析。
* **錯誤回應：** 無效 ID 會在存取資料庫前回傳 `400 Bad Request`，內容為 `{ "msg": "movieId must be a positive safe integer" }`。省略 ID 或使用空 ID 路徑時，不會符合此路由，會回傳 `404 Not Found`，且不會修改待看清單。
* **成功回應:** `200 OK`
  ```json
  { "msg": "Movie removed" }
  ```

---

## 本地安裝與開發 (Local Setup)

要在本地運行此後端服務，請按照以下步驟操作：

### 先決條件
* **Node.js 24 LTS**。若使用 nvm，請執行 `nvm install` 以安裝 `.nvmrc` 指定的版本。
* **MongoDB** (本地 MongoDB 服務或 MongoDB Atlas 連線字串)
* **Redis** (運行於 Port 6379 的本地 Redis，選填)

### 步驟 1: 複製儲存庫並安裝相依套件
```bash
git clone https://github.com/mendresvon/filmfolio-backend.git
cd filmfolio-backend
npm ci
```

### 步驟 2: 設定環境變數
在 `backend` 目錄的根目錄建立一個 `.env` 檔案：
```env
PORT=3001
MONGO_URI=您的_mongodb_連線字串
JWT_SECRET=您的_jwt_簽署金鑰
TMDB_API_KEY=您的_tmdb_開發者api金鑰
REDIS_URL=redis://localhost:6379
```

### 步驟 3: 啟動應用程式
本地開發時，使用 Node 的監看模式：
```bash
npm run dev
```
以生產環境模式運行：
```bash
npm start
```

執行 `npm test` 可檢查 API 與驗證邏輯。

---

## Docker 執行

在本地將應用服務容器化：

### 1. 建置 Docker 映像檔
```bash
docker build -t filmfolio-backend .
```

### 2. 啟動 Container
```bash
docker run -p 3001:8080 --env-file .env -e PORT=8080 filmfolio-backend
```

---

## 部署與 CI/CD 管線

本專案使用 GitHub Actions 來自動化 GCP 部署。

### 觸發部署流程
提出 Pull Request 或推送至 `main` 時，GitHub Actions 會執行測試並檢查容器。推送至 `main` 且檢查通過後，工作流程會部署新版本，並在確認資料庫連線正常後將流量切換至該版本。

### Secrets 機密環境變數設定
若要在您個人的 Fork 中啟用此 Deployment Pipeline，請至 GitHub 儲存庫設定 (`Settings > Secrets and variables > Actions`) 設定以下 Secret 變數：

* `GCP_PROJECT_ID` 為 Google Cloud 專案 ID，可設為儲存庫變數或機密。
* 將 Workload Identity Federation 提供者與部署服務帳戶分別設為儲存庫變數 `GCP_WORKLOAD_IDENTITY_PROVIDER` 和 `GCP_DEPLOY_SERVICE_ACCOUNT`。
* `GCP_SA_KEY` 是移轉期間使用的既有部署金鑰。確認可以透過身分聯盟部署後，撤銷金鑰並移除該機密。
* `MONGO_URI`: 生產環境的 MongoDB Atlas 連線字串。
* `REDIS_URL`: 生產環境的 Redis 連線網址 (例如 GCP Memorystore 或 Upstash)。
* `JWT_SECRET`: 生產環境 JWT 簽章所用的加秘密鑰。
* `TMDB_API_KEY`: TMDB 開發者 API 金鑰。
