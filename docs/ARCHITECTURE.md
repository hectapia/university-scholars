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

The React frontend uses the API for academic records and session status. Express provides REST routes, GraphQL queries/mutations, OAuth session routes, user administration, health checks, and Swagger UI. On startup, the API creates any missing academic collections, the OAuth `users` collection, and the persistent `sessions` collection; it also ensures a unique index for user GitHub IDs. MongoDB stores academic records, user roles, and session data.

## Data model

```mermaid
erDiagram
    DEPARTMENTS ||--o{ PROGRAMS : offers
    PROGRAMS o|--o{ STUDENTS : studies
    DEPARTMENTS ||--o{ INSTRUCTORS : employs
    DEPARTMENTS ||--o{ COURSES : owns
    COURSES ||--o{ COURSE_SECTIONS : scheduled_as
    INSTRUCTORS ||--o{ COURSE_SECTIONS : teaches
    TERMS ||--o{ COURSE_SECTIONS : contains
    STUDENTS ||--o{ ENROLLMENTS : has
    COURSE_SECTIONS ||--o{ ENROLLMENTS : includes
    STUDENTS {
        ObjectId _id
        string fname
        string lname
        string email
        string major
        string programCode "optional"
        string gender
        string city
        string state
        string birthdate "optional YYYY-MM-DD"
    }
    DEPARTMENTS {
        ObjectId _id
        string department
        string deptCode
    }
    COURSES {
        ObjectId _id
        string deptCode
        string courseNum
        string courseName
    }
    PROGRAMS {
        ObjectId _id
        string programName
        string programCode
        string deptCode
    }
    INSTRUCTORS {
        ObjectId _id
        string fname
        string lname
        string email
        string deptCode
    }
    TERMS {
        ObjectId _id
        string termName
        string startDate "YYYY-MM-DD"
        string endDate "YYYY-MM-DD"
    }
    COURSE_SECTIONS {
        ObjectId _id
        ObjectId courseId
        ObjectId instructorId
        ObjectId termId
        string sectionNumber
        number capacity
    }
    ENROLLMENTS {
        ObjectId _id
        ObjectId studentId
        ObjectId sectionId
        string status
        string enrolledAt "YYYY-MM-DD"
    }
    USERS {
        ObjectId _id
        string githubId
        string displayName
        string username
        string avatarUrl
        string role
        date createdAt
        date lastLoginAt
    }
    SESSIONS {
        string _id
        date expires
        string session
    }
```

The ERD lists all eight academic collections, plus `users` and the `sessions` collection used by `connect-mongo`. Each academic record has a MongoDB-generated `_id`; date-only academic values are stored as `YYYY-MM-DD` strings. Academic relationships use ObjectId strings in section/enrollment documents and are checked against the target collection on writes. Course/program/instructor department associations use `deptCode` to retain compatibility with existing records, and `programCode` is optional on students. MongoDB does not enforce academic foreign keys, so the application checks references before insert/replace. Session documents store the session payload as a serialized string.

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
