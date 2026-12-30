import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test, type TestContext } from 'node:test';
import { ObjectId, type Db, type Document } from 'mongodb';
import * as database from '../src/data/database.js';
import { createApp } from '../src/app.js';
import { academicResources, type AcademicResource } from '../src/config/academic-resources.js';
import {
    getRecordDeletionConflict,
    validateRecordInput,
    validateRecordReferences
} from '../src/routes/records.js';

const makeDatabase = () => {
    const studentId = new ObjectId();
    const records: Record<string, Document[]> = {
        students: [{
            _id: studentId,
            fname: 'Ada',
            lname: 'Lovelace',
            email: 'ada@example.com',
            major: 'Mathematics',
            gender: 'F',
            city: 'London',
            state: 'UK',
            birthdate: '1815-12-10'
        }, {
            _id: new ObjectId(),
            fname: 'Charles',
            lname: 'Babbage',
            email: 'charles@example.com',
            major: 'Mathematics',
            gender: 'M',
            city: 'London',
            state: 'UK'
        }],
        departments: [{ department: 'Mathematics', deptCode: 'MA' }],
        courses: [{ deptCode: 'MA', courseNum: '101', courseName: 'Algebra' }],
        enrollments: [{
            studentId: studentId.toHexString(),
            sectionId: new ObjectId().toHexString(),
            status: 'enrolled',
            enrolledAt: '2026-01-15'
        }],
        'course-sections': [{
            _id: new ObjectId(),
            courseId: new ObjectId().toHexString(),
            instructorId: new ObjectId().toHexString(),
            termId: new ObjectId().toHexString(),
            sectionNumber: '01',
            capacity: 25
        }]
    };
    let collectionLookups = 0;
    const fakeDatabase = {
        collection(name: string) {
            collectionLookups += 1;
            const documents = records[name] ?? [];
            return {
                find: (filter: Record<string, unknown> = {}) => {
                    let result = documents.filter((document) =>
                        Object.entries(filter).every(([key, value]) => {
                            const actual = document[key];
                            if (actual instanceof ObjectId && value instanceof ObjectId) {
                                return actual.equals(value);
                            }
                            return actual === value;
                        })
                    );
                    interface Cursor {
                        sort(spec: Record<string, number>): Cursor;
                        skip(amount: number): Cursor;
                        limit(size: number): Cursor;
                        toArray(): Promise<Document[]>;
                    }
                    const cursor: Cursor = {
                        sort(spec) {
                            const [field, direction] = Object.entries(spec)[0] ?? [];
                            if (field && direction) {
                                result = [...result].sort((left, right) => {
                                    const a = left[field];
                                    const b = right[field];
                                    const comparison = typeof a === 'number' && typeof b === 'number'
                                        ? a - b
                                        : String(a ?? '').localeCompare(String(b ?? ''));
                                    return comparison * direction;
                                });
                            }
                            return cursor;
                        },
                        skip(amount) {
                            result = result.slice(amount);
                            return cursor;
                        },
                        limit(size) {
                            result = result.slice(0, size);
                            return cursor;
                        },
                        toArray: async () => result
                    };
                    return cursor;
                },
                findOne: async (filter: Record<string, unknown>) =>
                    documents.find((document) =>
                        Object.entries(filter).every(([key, value]) => {
                            const actual = document[key];
                            if (actual instanceof ObjectId && value instanceof ObjectId) {
                                return actual.equals(value);
                            }
                            return actual === value;
                        })
                    ) ?? null
            };
        }
    };

    return {
        database: fakeDatabase as unknown as Db,
        studentId,
        getCollectionLookups: () => collectionLookups
    };
};

const withApi = async (
    context: TestContext,
    fakeDatabase: Db,
    run: (baseUrl: string) => Promise<void>
): Promise<void> => {
    context.mock.method(database, 'getDatabase', () => fakeDatabase);

    const server = createApp('integration-test-secret').listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') {
        throw new Error('Test server did not bind to a TCP port.');
    }

    try {
        await run(`http://127.0.0.1:${address.port}`);
    } finally {
        await new Promise<void>((resolve, reject) => {
            server.close((error) => {
                if (error) {
                    reject(error);
                    return;
                }
                resolve();
            });
        });
    }
};

test('GET collection routes return records from MongoDB', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        for (const resource of Object.keys(academicResources) as AcademicResource[]) {
            const response = await fetch(`${baseUrl}/${resource}`);
            assert.equal(response.status, 200);
            assert.ok(Array.isArray(await response.json()));
        }
    });
});

test('GET collection routes support safe filtering, sorting, and pagination', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(
            `${baseUrl}/students?major=Mathematics&page=2&limit=1&sortBy=lname&sortOrder=asc`
        );
        const records = await response.json() as { fname: string }[];

        assert.equal(response.status, 200);
        assert.equal(records.length, 1);
        assert.equal(records[0]?.fname, 'Ada');
    });
});

test('GET collection routes reject unsupported or invalid query parameters', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        for (const query of [
            '?admin=true',
            '?limit=0',
            '?limit=101',
            '?sortOrder=sideways',
            '?capacity=0',
            '?page=999999999999999999999'
        ]) {
            const response = await fetch(`${baseUrl}/students${query}`);
            assert.equal(response.status, 400, query);
        }
    });
});

test('numeric query filters match numeric MongoDB fields', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/course-sections?capacity=25`);
        const records = await response.json() as Document[];

        assert.equal(response.status, 200);
        assert.equal(records.length, 1);
    });
});

test('GET item route returns the matching record', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/students/${fake.studentId}`);
        const student = await response.json() as { fname: string };

        assert.equal(response.status, 200);
        assert.equal(student.fname, 'Ada');
    });
});

test('every academic collection has a working GET item route', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        for (const resource of Object.keys(academicResources) as AcademicResource[]) {
            const response = await fetch(`${baseUrl}/${resource}/${new ObjectId()}`);
            assert.equal(response.status, 404, resource);
        }
    });
});

test('invalid IDs return 400 before accessing MongoDB', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/students/not-an-object-id`);

        assert.equal(response.status, 400);
        assert.equal(fake.getCollectionLookups(), 0);
    });
});

test('valid but unknown IDs return 404', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/students/${new ObjectId()}`);

        assert.equal(response.status, 404);
    });
});

test('write routes reject requests without an authenticated session', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/students`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        });
        assert.equal(response.status, 401);
        assert.equal(fake.getCollectionLookups(), 0);
    });
});

test('malformed JSON bodies return a client error', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/students`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{'
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { error: 'Invalid request body.' });
    });
});

test('POST and PUT resource schemas reject missing, malformed, and unsupported fields', () => {
    for (const resource of Object.keys(academicResources) as AcademicResource[]) {
        const result = validateRecordInput(resource, {});
        assert.ok('status' in result, resource);
        assert.equal(result.status, 422, resource);
    }

    const invalidId = validateRecordInput('course-sections', {
        courseId: 'not-an-object-id',
        instructorId: new ObjectId().toHexString(),
        termId: new ObjectId().toHexString(),
        sectionNumber: '01',
        capacity: '25'
    });
    assert.ok('status' in invalidId);
    assert.equal(invalidId.status, 422);

    const invalidDate = validateRecordInput('terms', {
        termName: 'Fall 2026',
        startDate: '2026-08-01',
        endDate: '2026-02-30'
    });
    assert.ok('status' in invalidDate);
    assert.equal(invalidDate.status, 422);

    const invalidTermRange = validateRecordInput('terms', {
        termName: 'Fall 2026',
        startDate: '2026-09-01',
        endDate: '2026-08-31'
    });
    assert.ok('status' in invalidTermRange);
    assert.equal(invalidTermRange.status, 422);

    const invalidEnrollmentStatus = validateRecordInput('enrollments', {
        studentId: new ObjectId().toHexString(),
        sectionId: new ObjectId().toHexString(),
        status: 'active',
        enrolledAt: '2026-08-01'
    });
    assert.ok('status' in invalidEnrollmentStatus);
    assert.equal(invalidEnrollmentStatus.status, 422);

    const unexpectedField = validateRecordInput('departments', {
        department: 'Mathematics',
        deptCode: 'MA',
        admin: true
    });
    assert.ok('status' in unexpectedField);
    assert.equal(unexpectedField.status, 400);

    const validSection = validateRecordInput('course-sections', {
        courseId: new ObjectId().toHexString(),
        instructorId: new ObjectId().toHexString(),
        termId: new ObjectId().toHexString(),
        sectionNumber: '01',
        capacity: '25'
    });
    assert.ok('value' in validSection);
    assert.equal(validSection.value.capacity, 25);
});

test('academic references must exist and referenced records cannot be deleted', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async () => {
        assert.equal(
            await validateRecordReferences('courses', { deptCode: 'MA' }),
            undefined
        );
        assert.match(
            await validateRecordReferences('courses', { deptCode: 'NOPE' }) ?? '',
            /does not exist/
        );
        assert.match(
            await getRecordDeletionConflict(
                'students',
                { _id: fake.studentId },
                fake.studentId.toHexString()
            ) ?? '',
            /enrollments records reference it/
        );
    });
});

test('auth status reports an unauthenticated session', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/auth/status`);
        const status = await response.json() as { authenticated: boolean; user: unknown };

        assert.equal(response.status, 200);
        assert.equal(status.authenticated, false);
        assert.equal(status.user, null);
    });
});

test('GET support routes are available and protected user routes reject anonymous access', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        for (const [path, expectedStatus] of [
            ['/', 200],
            ['/health', 200],
            ['/not-a-route', 404],
            ['/api-docs', 301],
            ['/api-docs/', 200],
            ['/github/callback', 503],
            ['/login', 503],
            ['/users', 401],
            [`/users/${new ObjectId()}`, 401],
            ['/logout', 302]
        ] as const) {
            const response = await fetch(`${baseUrl}${path}`, { redirect: 'manual' });
            assert.equal(response.status, expectedStatus, path);
        }
    });
});

test('JSON login requests return an authorization URL while browser login redirects', async (context) => {
    const originalEnvironment = {
        clientId: process.env.GITHUB_CLIENT_ID,
        clientSecret: process.env.GITHUB_CLIENT_SECRET,
        callbackUrl: process.env.CALLBACK_URL
    };
    process.env.GITHUB_CLIENT_ID = 'test-client-id';
    process.env.GITHUB_CLIENT_SECRET = 'test-client-secret';
    process.env.CALLBACK_URL = 'http://localhost:3001/github/callback';

    try {
        await withApi(context, makeDatabase().database, async (baseUrl) => {
            const jsonResponse = await fetch(`${baseUrl}/login`, {
                headers: { Accept: 'application/json' },
                redirect: 'manual'
            });
            const payload = await jsonResponse.json() as { authorizationUrl: string };
            const authorizationUrl = new URL(payload.authorizationUrl);

            assert.equal(jsonResponse.status, 200);
            assert.equal(authorizationUrl.origin, 'https://github.com');
            assert.equal(authorizationUrl.pathname, '/login/oauth/authorize');
            assert.equal(authorizationUrl.searchParams.get('client_id'), 'test-client-id');
            assert.equal(
                authorizationUrl.searchParams.get('redirect_uri'),
                'http://localhost:3001/github/callback'
            );
            assert.match(authorizationUrl.searchParams.get('state') ?? '', /^[a-f0-9]{64}$/);
            assert.ok(jsonResponse.headers.get('set-cookie'));

            const browserResponse = await fetch(`${baseUrl}/login`, {
                headers: { Accept: 'text/html' },
                redirect: 'manual'
            });
            assert.equal(browserResponse.status, 302);
            assert.match(
                browserResponse.headers.get('location') ?? '',
                /^https:\/\/github\.com\/login\/oauth\/authorize\?/
            );
        });
    } finally {
        if (originalEnvironment.clientId === undefined) {
            delete process.env.GITHUB_CLIENT_ID;
        } else {
            process.env.GITHUB_CLIENT_ID = originalEnvironment.clientId;
        }
        if (originalEnvironment.clientSecret === undefined) {
            delete process.env.GITHUB_CLIENT_SECRET;
        } else {
            process.env.GITHUB_CLIENT_SECRET = originalEnvironment.clientSecret;
        }
        if (originalEnvironment.callbackUrl === undefined) {
            delete process.env.CALLBACK_URL;
        } else {
            process.env.CALLBACK_URL = originalEnvironment.callbackUrl;
        }
    }
});

test('Swagger UI uses the request protocol for API requests', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/api-docs/`);
        const html = await response.text();
        const initializerResponse = await fetch(`${baseUrl}/api-docs/swagger-ui-init.js`);
        const initializer = await initializerResponse.text();
        const specificationResponse = await fetch(`${baseUrl}/api-docs/openapi.json`);
        const specification = await specificationResponse.json() as {
            schemes: string[];
            paths: Record<string, {
                get?: {
                    description?: string;
                    responses?: Record<string, unknown>;
                };
            }>;
        };

        assert.equal(response.status, 200);
        assert.match(html, /swagger-ui-init\.js/);
        assert.equal(initializerResponse.status, 200);
        assert.match(initializer, /\/api-docs\/openapi\.json/);
        assert.equal(specificationResponse.status, 200);
        assert.deepEqual(specification.schemes, ['http']);
        assert.match(
            specification.paths['/login']?.get?.description ?? '',
            /JSON requests return an authorizationUrl/
        );
        assert.ok(specification.paths['/login']?.get?.responses?.['200']);
    });
});

test('API responses include security headers', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/health`);

        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    });
});

test('GraphQL GET queries expose academic collections', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const query = encodeURIComponent('{ records(resource: STUDENTS) }');
        const response = await fetch(`${baseUrl}/graphql?query=${query}`);
        const result = await response.json() as { data: { records: { fname: string }[] } };

        assert.equal(response.status, 200);
        assert.equal(result.data.records[0]?.fname, 'Ada');
    });
});

test('GraphQL filters accept JSON values with the expected field types', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const query = encodeURIComponent(
            '{ records(resource: COURSE_SECTIONS, filter: { capacity: 25 }) }'
        );
        const response = await fetch(`${baseUrl}/graphql?query=${query}`);
        const result = await response.json() as { data: { records: Document[] } };

        assert.equal(response.status, 200);
        assert.equal(result.data.records.length, 1);
    });
});

test('GraphQL mutations require authentication and are not accepted over GET', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        const mutation = 'mutation { deleteRecord(resource: STUDENTS, id: "000000000000000000000001") }';
        const getResponse = await fetch(
            `${baseUrl}/graphql?query=${encodeURIComponent(mutation)}`
        );
        assert.equal(getResponse.status, 405);

        const postResponse = await fetch(`${baseUrl}/graphql`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: mutation })
        });
        const result = await postResponse.json() as {
            errors: { extensions: { code: string } }[];
        };

        assert.equal(postResponse.status, 200);
        assert.equal(result.errors[0]?.extensions.code, 'UNAUTHENTICATED');
        assert.equal(fake.getCollectionLookups(), 0);
    });
});

test('CORS allows credentialed requests from the frontend origin', async (context) => {
    const fake = makeDatabase();
    await withApi(context, fake.database, async (baseUrl) => {
        for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
            const response = await fetch(`${baseUrl}/students`, {
                method: 'OPTIONS',
                headers: {
                    Origin: origin,
                    'Access-Control-Request-Method': 'POST',
                    'Access-Control-Request-Headers': 'content-type'
                }
            });

            assert.equal(response.status, 204);
            assert.equal(response.headers.get('access-control-allow-origin'), origin);
            assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
        }
    });
});
