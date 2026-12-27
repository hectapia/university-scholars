# Architecture

## System overview

```mermaid
flowchart LR
    Browser[React frontend on Render] -->|credentialed HTTPS JSON| API[Express TypeScript API]
    API -->|MongoDB driver| DB[(MongoDB)]
    Browser -->|GitHub OAuth redirect| GitHub[GitHub OAuth]
    GitHub -->|callback| API
    API -->|session + user/role| DB
    API -->|REST CRUD| DB
    API -->|GraphQL queries and mutations| DB
    API -->|Swagger UI| Browser
```

The React frontend uses the API for academic records and session status. Express provides REST routes, GraphQL queries/mutations, OAuth session routes, user administration, health checks, and Swagger UI. MongoDB stores academic collections, OAuth users, and production session data.

## Data model

```mermaid
erDiagram
    DEPARTMENTS ||--o{ PROGRAMS : offers
    PROGRAMS ||--o{ STUDENTS : studies
    DEPARTMENTS ||--o{ INSTRUCTORS : employs
    DEPARTMENTS ||--o{ COURSES : owns
    COURSES ||--o{ COURSE_SECTIONS : scheduled_as
    INSTRUCTORS ||--o{ COURSE_SECTIONS : teaches
    TERMS ||--o{ COURSE_SECTIONS : contains
    STUDENTS ||--o{ ENROLLMENTS : has
    COURSE_SECTIONS ||--o{ ENROLLMENTS : includes
    USERS {
        ObjectId _id
        string githubId
        string role
        date createdAt
        date lastLoginAt
    }
```

Academic relationships use ObjectId strings in section/enrollment documents and are checked against the target collection on writes. Course/program/instructor department associations use `deptCode` to retain compatibility with existing records. MongoDB does not enforce foreign keys, so the application checks references before insert/replace.

## API and access boundaries

- Public reads: academic REST GET routes, GraphQL queries, health, docs, and auth status.
- Editor writes: academic REST POST, PUT, DELETE and GraphQL mutations.
- Administrator-only routes: `GET /users`, `GET /users/{id}`, and `PUT /users/{id}`.
- GitHub OAuth is the identity provider. `ADMIN_GITHUB_IDS` bootstraps administrator roles; other newly seen identities receive `editor`.
- REST and GraphQL mutations share the same academic field/date/reference validation. GraphQL mutations are accepted only over POST.
- All routes share Express JSON parsing, Helmet security headers, CORS policy, session middleware, async error forwarding, and a centralized error response.

## API management

The Express application is the API entry point and applies common CORS, security headers, session authentication, request validation, and error handling. REST paths are resource collections and GraphQL is mounted at `/graphql`; `/api-docs` is the interactive reference. Collection reads support exact-match filters, allowlisted sorting, and bounded pagination.

## Deployment

Render Blueprint config defines a Node web service and a static frontend. The API uses MongoDB for domain records and persistent sessions, secure cookies behind Render's proxy, and configured OAuth callback/frontend origins. Deployment secrets are set in Render, not committed to the repository. `/health` is the service health check.

## ADR-001: Shared REST and GraphQL write rules

**Decision:** Support CRUD through REST and GraphQL while sharing validation and relationship checks.

**Context:** The project requires both REST and GraphQL, and write routes must have data validation. Separate implementations risk diverging authorization and validation.

**Consequences:** GraphQL mutations reuse the same academic input validation and reference checks as REST, require a signed-in session, and cannot be executed over GET. New write rules must be added to the shared resource schema.
