# University Scholars

University Scholars is a university academic-management application built with Node.js, Express, TypeScript, React, and MongoDB. Its REST and GraphQL APIs support academic records, GitHub OAuth sign-in, and administrator-managed application roles.

| SDLC phase | Project deliverable |
| --- | --- |
| Requirements | [Requirements](docs/REQUIREMENTS.md) |
| Architecture | [Architecture and ADR](docs/ARCHITECTURE.md) |
| Standards | TypeScript strict mode, environment examples, ISC license |
| QA | API integration tests and frontend build |
| CI/CD | GitHub Actions and Render Blueprint |
| Release | [Changelog](CHANGELOG.md) |

## Academic data

MongoDB stores the following collections:

| Collection | Purpose |
| --- | --- |
| `students` | Student profiles and current major |
| `departments` | Academic departments |
| `courses` | Catalog courses associated with departments |
| `programs` | Academic programs associated with departments |
| `instructors` | Faculty profiles associated with departments |
| `terms` | Academic term dates |
| `course-sections` | Course offerings associated with courses, instructors, and terms |
| `enrollments` | Student enrollment in course sections |
| `users` | GitHub OAuth identities, application roles, and sign-in timestamps |

Relationships use MongoDB ObjectIds except department and student-program associations, which use `deptCode` and `programCode` to preserve the existing student model. The API validates referenced records when creating or replacing linked records.

## Requirements

- Node.js 20.19+ or 22.12+
- MongoDB
- A GitHub OAuth application for sign-in and write access

## Run locally

1. Install API dependencies: `npm ci`.
2. Copy `.env.example` to `.env`; set `MONGODB_URL` and a unique `SESSION_SECRET`.
3. Optionally set `ADMIN_GITHUB_IDS` to comma-separated GitHub numeric user IDs that should receive administrator access on sign-in.
4. Configure GitHub OAuth using `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `CALLBACK_URL`. Set the OAuth application callback to `http://localhost:3001/github/callback`.
5. Start the API with `npm start`.
6. In another terminal, run `npm --prefix frontend ci`, copy `frontend/.env.example` to `frontend/.env.local`, and run `npm run dev:frontend`.

The frontend is served at <http://localhost:5173/>; the API is served at <http://localhost:3001/>. API documentation is at <http://localhost:3001/api-docs>, and the GraphQL endpoint is <http://localhost:3001/graphql>.

## REST API

Each academic collection has:

- `GET /{collection}` and `GET /{collection}/{id}` (public reads)
- `POST /{collection}`, `PUT /{collection}/{id}`, and `DELETE /{collection}/{id}` (signed-in writes)

Collection GET routes accept exact-match field filters and `page`, `limit` (maximum 100), `sortBy`, and `sortOrder=asc|desc`. For example:

```text
GET /students?major=Mathematics&page=1&limit=25&sortBy=lname&sortOrder=asc
```

Invalid query parameters return `400`; invalid record bodies or references return `422`. Invalid IDs return `400`; valid but missing records return `404`. API errors use JSON responses.

## GraphQL

`GET` and `POST /graphql` support queries; mutations must use `POST` and require a signed-in session. GraphQL mutations use the same field, date, and reference validation as REST writes.

```graphql
{
  records(resource: STUDENTS, filter: { major: "Mathematics" }, page: 1, limit: 25)
}
```

```graphql
mutation {
  createRecord(resource: DEPARTMENTS, input: {
    department: "Mathematics"
    deptCode: "MA"
  })
}
```

The full schema and interactive REST reference are available through Swagger UI at `/api-docs`.

## Authentication and user management

GitHub OAuth establishes a session and persists a profile in the `users` collection. Newly registered users receive the `editor` role; numeric GitHub IDs in `ADMIN_GITHUB_IDS` receive the `admin` role. Administrators can inspect users with `GET /users` and update roles with `PUT /users/{id}`. The user-management routes require an administrator session.

Production sessions use MongoDB-backed storage, secure cookies, and proxy-aware HTTPS settings. Configure OAuth callback and frontend origins to match the deployed Render URLs. Without OAuth settings, record reads, GraphQL queries, API docs, and health checks remain available while writes are protected.

## Build, test, and docs

```powershell
npm test
npm run build:frontend
npm --prefix frontend run lint
npm run swagger:generate
```

API tests use an isolated fake database and do not need MongoDB credentials.

## Render deployment

The root `render.yaml` defines the API web service and the static React frontend. Connect the repository to Render, provide the secret MongoDB and OAuth environment variables, configure the GitHub OAuth callback URL, and deploy both services. Verify the deployed API health check and `/api-docs` route, then test OAuth and credentialed frontend requests.

## Project identity

The intended GitHub repository is [`hectapia/university-scholars`](https://github.com/hectapia/university-scholars). The repository rename must be completed in GitHub settings; update the local `origin` URL after GitHub confirms the new repository URL.
