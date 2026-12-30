# Requirements

## Problem and users

University Scholars serves students and staff browsing student profiles, departments, programs, courses, instructors, terms, course sections, and enrollments. Authenticated editors maintain those academic records: departments organize programs, courses, and instructors; programs may be associated with students; courses, instructors, and terms define course sections; and enrollments connect students to sections with an enrollment status. Administrators manage GitHub-linked users and their editor or administrator roles, while MongoDB-backed sessions preserve authenticated access.

## Functional requirements

- **REQ-01 Academic records:** Provide MongoDB-backed records for students, departments, courses, programs, instructors, terms, course sections, and enrollments.
- **REQ-02 REST:** Every academic collection supports collection/item `GET` and authenticated `POST`, `PUT`, and `DELETE`.
- **REQ-03 Relationships:** Programs and instructors reference departments; courses use department codes; course sections reference courses, instructors, and terms; enrollments reference students and sections.
- **REQ-04 Querying:** Collection GET routes support documented exact-match filters, bounded pagination, sorting, and validation of unsupported parameters.
- **REQ-05 GraphQL:** Provide GraphQL queries and mutations for academic records. Mutations require authentication and reuse REST validation/reference rules.
- **REQ-06 Identity and access:** GitHub OAuth authenticates users. Store their provider identity and role in MongoDB. Authenticated editors may modify academic records; administrators can list users and manage roles.
- **REQ-07 Errors and validation:** Validate POST/PUT bodies and linked references, return consistent JSON errors, and handle asynchronous route/database errors centrally.
- **REQ-08 Documentation:** Swagger UI at `/api-docs` describes endpoints, query parameters, schemas, status codes, and authentication. Include usable GraphQL examples and local/deployment instructions.
- **REQ-09 Frontend:** Provide a React interface to browse and manage the academic record collections.
- **REQ-10 Deployment:** Publish the API and frontend on Render. The API health route is `/health`; API docs remain available at `/api-docs`.

## Non-functional requirements

- Use strict TypeScript and reproducible npm lockfiles.
- Keep OAuth secrets and database credentials in environment configuration, never in source control.
- Use HTTPS-only secure sessions and persistent session storage in production.
- Limit collection page size to 100 and reject unknown query parameters.
- CI must build and test the API and build/lint the frontend on pushes and pull requests.
- Automated tests cover every GET route and the input-validation/authentication behavior of writes.

## Acceptance criteria

1. API and frontend builds pass from lockfile installs.
2. Every documented academic REST collection supports its required methods; writes reject anonymous sessions and invalid records.
3. Query filters, sort fields, sort direction, page, and limit are validated and described in `/api-docs`.
4. GraphQL queries and mutations return/update MongoDB-backed academic data; mutations reject anonymous sessions and invalid records.
5. OAuth sign-in persists users and role management is administrator-only.
6. Unit/integration tests exercise each GET route and the essential validation/auth failure paths.
7. Render serves the frontend and API, and the public API `/api-docs` page can execute documented requests.
