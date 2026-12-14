# ConnectHub Backend API

![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat&logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-5.x-000000?style=flat&logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%209-47A248?style=flat&logo=mongodb&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-Cache%20%26%20Sessions-DC382D?style=flat&logo=redis&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-Real--Time-010101?style=flat&logo=socketdotio&logoColor=white)

A RESTful, GraphQL, and real-time social media backend built with **Node.js**, **Express 5**, **TypeScript**, **MongoDB (Mongoose)**, **Redis**, **Socket.IO**, and **AWS S3**.

---

## Tech Stack

- **Runtime & Framework:** Node.js (v20+), Express 5, TypeScript (`strict: true`)
- **Database & Cache:** MongoDB (Mongoose 9), Redis (`@redis/client`)
- **Real-Time:** Socket.IO (direct messages & group chat rooms backed by Redis socket tracking)
- **API Styles:** REST (`/api/v1/*`) & GraphQL (`graphql-http` at `/api/v1/graphql`)
- **Security & Validation:** JWT (`accessToken` + `refreshToken` + Redis `jti` revocation), `bcrypt`, AES-256-CBC field encryption, Zod 4 validation, Helmet, CORS allowlist, `express-rate-limit`
- **Media & Background Jobs:** Multer, AWS S3 (presigned URLs & direct uploads), `node-cron` (hourly expired stories cleanup), Nodemailer (OTP emails), Firebase Admin FCM (optional push notifications)

---

## Implemented Features

- **Authentication & Security:** Sign-up with email OTP verification (`crypto.randomInt`, brute-force lockout), Sign-in with JWT access/refresh tokens, Refresh token endpoint, Logout with Redis `jti` revocation (access + optional refresh), Google OAuth sign-in (optional), centralized error handling with clean HTTP status codes, no stack trace or password hash leaks.
- **Users & Media (S3):** Authenticated user profile (with friends and groups), S3 direct/multipart/presigned uploads, ownership-checked file listing, streaming, and deletion.
- **Posts:** Create (text and/or media), paginated feed with post visibility (`public`, `friends`, `onlyMe`, tags) and regex-safe search, get single post with comments and reaction summary, update (owner-only), delete (owner/admin with cascade cleanup of comments & reactions).
- **Comments & Replies:** Add comments on posts and nested replies on comments, paginated comment retrieval, owner-only update, owner/post-owner/admin delete with cascade cleanup.
- **Reactions:** Toggle/update reactions (`like`, `love`, `care`, `laugh`, `sad`, `angry`) on posts and comments with unique index deduplication, real-time reaction counts and breakdown by type (`totalCount`, `countsByType`).
- **Friendships:** Send friend requests, accept/reject requests, list received/sent pending requests, cancel sent requests, remove friends.
- **Real-Time Chat:** 1-on-1 chat history, group chat creation and history, Socket.IO authenticated real-time messaging (`sendMessage`, `join_room`, `sendGroupMessage`).
- **Stories:** Create 24-hour expiring stories, fetch active friends' stories and own stories, track story views, delete stories, automatic hourly cleanup via `node-cron`.
- **GraphQL:** User queries (`getProfile`, admin-only `getUsersAllUsers`) and mutations (`createUser`, `updateUser`, `deleteUser`).

---

## Architecture & Design Highlights

- **Schema Separation (Preventing Document Bloat):** Instead of embedding unbounded arrays of friends or reactions directly inside `User` or `Post` documents, ConnectHub isolates them into dedicated collections (`Friendship`, `FriendRequest`, and `React`) backed by compound unique indexes (`{ userA, userB }`, `{ from, to }`, `{ createdBy, refId, onModel }`). This prevents hitting MongoDB's 16 MB document limit, avoids race-condition duplicates, and keeps feed/profile queries fast.
- **Multi-Tab Socket.IO Tracking via Redis:** Active WebSocket connections are stored per user in Redis Sets (`user:socketIo:<userId>`), allowing a single user connected across multiple browser tabs or devices to receive `successMessage` and `newMessage` events simultaneously, with automatic socket removal on `disconnect`.
- **Stateless JWT + Redis Token Revocation:** Access and refresh tokens carry unique UUID `jti` claims. On logout, revoked `jti` keys are stored in Redis with a TTL matching the token's remaining lifetime, immediately blocking reuse (`401`) without keeping a permanent blacklist.

---

## Project Structure

```text
src/
├── app.ts                      # Express middlewares, security, route mounting, error handler
├── index.ts                    # Config validation, DB/Redis startup, HTTP + Socket.IO server
├── config/config.service.ts    # Environment loader, validation, secret redaction
├── database/
│   ├── db.connection.ts        # MongoDB connection
│   ├── models/                 # Mongoose schemas & indexes (User, Post, Comment, React, Friendship, FriendRequest, Chat, Story)
│   └── repositories/           # BaseRepository (CRUD + capped pagination) & module repositories
├── modules/                    # Feature modules: auth, users, posts, comments, reactions, friends, chat, stories, socket, graphql
└── shared/                     # Middlewares (auth, authorization, validation, multer), services (Redis, S3, FCM, JWT), utils, enums
```

---

## Local Setup & Running

### 1. Prerequisites
- **Node.js** v20+ (v24 recommended; `start:dev` uses built-in `node --watch`)
- **MongoDB** (MongoDB Atlas or local instance)
- **Redis** (Upstash, Redis Cloud, Docker, or local Redis)
- *(Optional)* **Gmail App Password** for OTP emails (required for `signUp` / `resend_email`)
- *(Optional)* **AWS S3 Bucket & IAM keys** (required only for media upload/download endpoints)
- *(Optional)* **Firebase Service Account JSON** (push notifications stay disabled outside production if omitted)

### 2. Install Dependencies
```bash
npm install
```
*(On Windows PowerShell if script execution is restricted, use `npm.cmd install`.)*

### 3. Configure Environment Variables
Copy `.env.example` to `.env.development` and replace the placeholder values:

```bash
cp .env.example .env.development
```

The server loads `.env.<NODE_ENV>` (`NODE_ENV` defaults to `development`). Required variables are validated on startup — missing or placeholder values fail fast with a clear message listing variable names only:

| Variable | Required | Description |
|---|---|---|
| `PORT` | No (default `4000`) | HTTP server port |
| `ONLINE_DB_URL` | **Yes** | MongoDB connection URI (`mongodb://` or `mongodb+srv://`) |
| `REDIS_URL` | **Yes** | Redis connection URI (`redis://` or `rediss://`) |
| `ENCRYPTION_KEY` | **Yes** | Exactly 32 ASCII bytes for AES-256-CBC encryption |
| `IV_LENGTH` | **Yes** | Must be `16` |
| `ACCESS_SECRET_KEY_USER` / `REFRESH_SECRET_KEY_USER` | **Yes** | JWT secrets for standard users |
| `ACCESS_SECRET_KEY_ADMIN` / `REFRESH_SECRET_KEY_ADMIN` | **Yes** | JWT secrets for admin users |
| `PREFIX_USER` / `PREFIX_ADMIN` | **Yes** | Authorization header prefixes (e.g., `Bearer` / `Admin`) |
| `WHITE_LIST` | No | Comma-separated allowed CORS browser origins |
| `APPE_MAIL` / `SENDING_EMAIL_PASSWORD` | Optional | Gmail address + App Password (returns `503` on OTP endpoints if unset) |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_REGION` / `AWS_S3_BUCKET_NAME` | Optional | AWS S3 config (returns `503` on file endpoints if unset) |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Optional | Path to Firebase Admin SDK JSON file |
| `GOOGLE_CLIENT_ID` | Optional | Google OAuth client ID for `/auth/signInWithGoogle` |

### 4. Typecheck, Build & Run
```bash
# TypeScript type checking
npm run typecheck

# Compile TypeScript to dist/
npm run build

# Development mode (live reload + background type checking)
npm run start:dev

# Run compiled build (defaults to NODE_ENV=development)
npm start

# Production mode (reads process environment or .env.production)
npm run start:prod
```

Verify the server is running:
```bash
curl http://localhost:4000/health
# {"status":"ok","service":"ConnectHub"}
```

---

## Authentication

Protected endpoints require the `Authorization` header using the configured prefix (`PREFIX_USER=Bearer` or `PREFIX_ADMIN=Admin`):

```http
Authorization: Bearer <accessToken>
```

When an `accessToken` expires (2h), call `POST /api/v1/auth/refresh` with `{ "refreshToken": "<refreshToken>" }`. Calling `POST /api/v1/auth/logout` revokes the current token's `jti` (and optionally the `refreshToken`) in Redis.

---

## API Endpoints Reference

Base URL: `http://localhost:4000`

### Health
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | No | Health check (`status: "ok"`) |

### Auth (`/api/v1/auth`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/auth/signUp` | No | Register user & send email OTP (`201`) |
| `POST` | `/api/v1/auth/confirm_email` | No | Verify 6-digit OTP (locked after 5 wrong tries) |
| `POST` | `/api/v1/auth/resend_email` | No | Resend confirmation OTP |
| `POST` | `/api/v1/auth/signIn` | No | Authenticate & receive `accessToken` + `refreshToken` |
| `POST` | `/api/v1/auth/refresh` | No | Issue a new `accessToken` from a valid `refreshToken` |
| `POST` | `/api/v1/auth/logout` | Yes | Revoke current `accessToken` (and optional `refreshToken`) in Redis |
| `POST` | `/api/v1/auth/signInWithGoogle` | No | Sign in / sign up with Google ID token (requires `GOOGLE_CLIENT_ID`) |

### Users & S3 Media (`/api/v1/users`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/users/getProfile` | Yes | Get authenticated user's profile, friends, and groups |
| `POST` | `/api/v1/users/upload/attachment` | Yes | Upload a single image to S3 (`multipart/form-data`, field `attachment`) |
| `POST` | `/api/v1/users/upload/large/attachment` | Yes | Multipart upload for large image to S3 |
| `POST` | `/api/v1/users/upload/attachments` | Yes | Upload multiple images to S3 (field `attachments`) |
| `POST` | `/api/v1/users/upload/signedUrl` | Yes | Generate presigned S3 upload URL |
| `GET` | `/api/v1/users/profile/picture_url/*path` | Yes | Get presigned S3 download URL (owner/admin only) |
| `GET` | `/api/v1/users/profile/picture/*path` | Yes | Stream file from S3 (owner/admin only) |
| `GET` | `/api/v1/users/files-for-user` | Yes | List S3 files belonging to the current user |
| `GET` | `/api/v1/users/users-files?folderName=...` | Yes | List S3 files in a folder (owner/admin only) |
| `DELETE` | `/api/v1/users/delete-file/*path` | Yes | Delete a single S3 file (owner/admin only) |
| `DELETE` | `/api/v1/users/delete-files` | Yes | Delete multiple S3 files (owner/admin only) |
| `DELETE` | `/api/v1/users/delete-folder?folderName=...` | Yes | Delete an S3 folder (owner/admin only) |

### Posts (`/api/v1/posts`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/posts/createPost` | Yes | Create post (text and/or `attachments`, `availability`, `allowComments`, `tags`) |
| `GET` | `/api/v1/posts/getPosts` | Yes | Paginated feed (`?page=1&limit=10&search=...`, max `limit=50`) |
| `GET` | `/api/v1/posts/:postId` | Yes | Get single post with comments, replies, and `reactionsSummary` |
| `PUT` | `/api/v1/posts/updatePost/:postId` | Yes | Update own post (content, tags, attachments, settings) |
| `DELETE` | `/api/v1/posts/:postId` | Yes | Delete post (owner/admin) with cascade cleanup |

### Comments (`/api/v1/posts/:postId/comments`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/posts/:postId/comments` | Yes | Add comment on a post (`onModel: "Post"`) |
| `POST` | `/api/v1/posts/:postId/comments/:commentId/reply` | Yes | Reply to an existing comment (`onModel: "Comment"`) |
| `GET` | `/api/v1/posts/:postId/comments` | Yes | Paginated list of comments & replies for a post |
| `PUT` | `/api/v1/posts/:postId/comments/:commentId` | Yes | Edit own comment |
| `DELETE` | `/api/v1/posts/:postId/comments/:commentId` | Yes | Delete comment (comment owner, post owner, or admin) |

### Reactions (`/api/v1/reactions`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/reactions/createReact` | Yes | Create, change, or toggle-remove a reaction on a Post or Comment (returns `totalCount` & `countsByType`) |
| `GET` | `/api/v1/reactions/:onModel/:refId` | Yes | Get reaction counts (`totalCount`, `countsByType`) and list (`onModel` = `Post` or `Comment`) |

### Friendships (`/api/v1/friends`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/friends/sendFriendRequest/:to` | Yes | Send friend request to user `:to` |
| `POST` | `/api/v1/friends/processFriendRequest/:requestId` | Yes | Accept or reject a received request (`{ "status": "accepted" \| "rejected" }`) |
| `GET` | `/api/v1/friends/getReceivedRequests` | Yes | List pending received friend requests |
| `GET` | `/api/v1/friends/getSentRequests` | Yes | List pending sent friend requests |
| `DELETE` | `/api/v1/friends/cancelRequest/:id` | Yes | Cancel a sent friend request |
| `DELETE` | `/api/v1/friends/removeFriend/:id` | Yes | Remove an existing friend |

### Chat & Real-Time Socket.IO (`/api/v1/chat`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/auth/:userId/chat` | Yes | Get paginated 1-on-1 chat history with `:userId` (`?page=1&limit=5`) |
| `POST` | `/api/v1/chat/group` | Yes | Create a group chat with friends (`groupName`, `participants`, optional `attachment`) |
| `GET` | `/api/v1/chat/group/:groupId` | Yes | Get paginated group chat messages |

**Socket.IO Connection:** Connect to `http://localhost:4000` passing `{ auth: { authorization: "Bearer <accessToken>" } }`.
- Client events: `sendMessage` (`{ sendTo, content }`), `join_room` (`{ roomId }`), `sendGroupMessage` (`{ groupId, content }`)
- Server events: `successMessage`, `newMessage`

### Stories (`/api/v1/stories`)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/stories` | Yes | Create a 24h expiring story (text and/or media) |
| `GET` | `/api/v1/stories` | Yes | Get active stories from friends and self |
| `GET` | `/api/v1/stories/my` | Yes | Get authenticated user's active stories |
| `POST` | `/api/v1/stories/:storyId/view` | Yes | Mark a story as viewed |
| `DELETE` | `/api/v1/stories/:storyId` | Yes | Delete own story |

### GraphQL (`/api/v1/graphql`)
| Type | Operation | Auth | Description |
|---|---|---|---|
| `Query` | `getProfile` | Yes | Fetch authenticated user's profile |
| `Query` | `getUsersAllUsers` | Admin | Fetch all users (admin role required) |
| `Mutation` | `createUser` | No | Sign up a new user |
| `Mutation` | `updateUser` | Yes | Update authenticated user's profile |
| `Mutation` | `deleteUser` | Yes | Delete authenticated user's account |

---

## Postman Collection

The API collection is stored inside **[postman/collections/ConnectHub Social Media API/](./postman/collections/ConnectHub%20Social%20Media%20API/)** (YAML workspace format with 10 folders covering Health, Auth, Users, Posts, Comments, Reactions, Friends, Chat, Stories, and GraphQL):

1. Open the repository in **VS Code with the Postman extension** (or import the `postman/collections/ConnectHub Social Media API/` folder in Postman).
2. Verify the collection variable `baseUrl` is set to `http://localhost:4000`.
3. Run **Auth → Sign In** — its test script automatically saves `accessToken` and `refreshToken` to the collection variables so all protected requests work immediately.
