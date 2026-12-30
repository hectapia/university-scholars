import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { academicResources, type AcademicResource } from '../config/academic-resources.js';

type SchemaField = (typeof academicResources)[AcademicResource]['fields'][number];

const recordSchema = (fields: readonly SchemaField[], includeId = false) => ({
    type: 'object',
    properties: {
        ...(includeId ? { _id: { type: 'string', readOnly: true } } : {}),
        ...Object.fromEntries(fields.map((field) => [
            field.name,
            {
                type: field.numeric ? 'integer' : 'string',
                ...(field.dateOnly ? { format: 'date' } : {}),
                ...(field.rule.includes('|email') ? { format: 'email' } : {}),
                ...(field.objectId ? { pattern: '^[0-9a-fA-F]{24}$' } : {}),
                ...(field.numeric ? { minimum: 1 } : {}),
                ...(field.rule.includes('|in:')
                    ? {
                        enum: field.rule
                            .split('|in:')[1]
                            ?.split(',')
                    }
                    : {}),
                description: field.label
            }
        ]))
    },
    required: [
        ...(includeId ? ['_id'] : []),
        ...fields
            .filter((field) => field.rule.startsWith('required|'))
            .map((field) => field.name)
    ],
    additionalProperties: false
});

const paths: Record<string, unknown> = {
    '/api-docs': {
        get: {
            tags: ['System'],
            summary: 'Open interactive API documentation',
            responses: {
                '301': { description: 'Redirects to the Swagger UI page.' }
            }
        }
    },
    '/api-docs/': {
        get: {
            tags: ['System'],
            summary: 'Open interactive API documentation',
            responses: {
                '200': { description: 'Swagger UI documentation page.' }
            }
        }
    },
    '/health': {
        get: {
            tags: ['System'],
            summary: 'Check API health',
            responses: {
                '200': {
                    description: 'API is healthy.',
                    schema: { $ref: '#/definitions/Health' }
                }
            }
        }
    },
    '/auth/status': {
        get: {
            tags: ['Authentication'],
            summary: 'Get the current session status',
            responses: {
                '200': {
                    description: 'Authentication status and OAuth availability.',
                    schema: { $ref: '#/definitions/SessionStatus' }
                }
            }
        }
    },
    '/login': {
        get: {
            tags: ['Authentication'],
            summary: 'Start GitHub OAuth sign-in',
            description: 'Browser requests redirect to GitHub. JSON requests return an authorizationUrl; open it in a browser to continue sign-in.',
            responses: {
                '200': {
                    description: 'Authorization URL to open in a browser.',
                    schema: {
                        type: 'object',
                        properties: {
                            authorizationUrl: { type: 'string', format: 'uri' }
                        },
                        required: ['authorizationUrl']
                    }
                },
                '302': { description: 'Redirects the browser to GitHub OAuth.' },
                '503': { description: 'GitHub OAuth is not configured.' }
            }
        }
    },
    '/github/callback': {
        get: {
            tags: ['Authentication'],
            summary: 'Complete GitHub OAuth sign-in',
            responses: {
                '302': { description: 'Redirects to the frontend after successful sign-in.' },
                '401': { description: 'OAuth identity was not accepted.' },
                '503': { description: 'GitHub OAuth is not configured.' }
            }
        }
    },
    '/logout': {
        get: {
            tags: ['Authentication'],
            summary: 'End the current session',
            responses: {
                '302': { description: 'Session cleared; redirects to the frontend.' }
            }
        }
    },
    '/users': {
        get: {
            tags: ['User management'],
            summary: 'List OAuth users (administrator only)',
            description: 'Requires an administrator session established through GitHub OAuth.',
            responses: {
                '200': {
                    description: 'OAuth users and assigned roles.',
                    schema: {
                        type: 'array',
                        items: { $ref: '#/definitions/OAuthUser' }
                    }
                },
                '401': { description: 'Authentication required.' },
                '403': { description: 'Administrator access required.' }
            }
        }
    },
    '/users/{id}': {
        get: {
            tags: ['User management'],
            summary: 'Get an OAuth user (administrator only)',
            description: 'Requires an administrator session established through GitHub OAuth.',
            parameters: [{
                name: 'id',
                in: 'path',
                required: true,
                type: 'string'
            }],
            responses: {
                '200': {
                    description: 'OAuth user.',
                    schema: { $ref: '#/definitions/OAuthUser' }
                },
                '400': { description: 'Invalid MongoDB ObjectId.' },
                '401': { description: 'Authentication required.' },
                '403': { description: 'Administrator access required.' },
                '404': { description: 'User not found.' }
            }
        },
        put: {
            tags: ['User management'],
            summary: 'Update an OAuth user role (administrator only)',
            description: 'Requires an administrator session established through GitHub OAuth.',
            consumes: ['application/json'],
            parameters: [{
                name: 'id',
                in: 'path',
                required: true,
                type: 'string'
            }, {
                name: 'body',
                in: 'body',
                required: true,
                schema: {
                    type: 'object',
                    properties: { role: { type: 'string', enum: ['editor', 'admin'] } },
                    required: ['role'],
                    additionalProperties: false
                }
            }],
            responses: {
                '204': { description: 'Role updated.' },
                '401': { description: 'Authentication required.' },
                '403': { description: 'Administrator access required.' },
                '404': { description: 'User not found.' },
                '422': { description: 'Invalid role.' }
            }
        }
    },
    '/graphql': {
        get: {
            tags: ['GraphQL'],
            summary: 'Execute a GraphQL query',
            description: 'GET accepts query operations only. Mutations require POST.',
            parameters: [{
                name: 'query',
                in: 'query',
                required: true,
                type: 'string'
            }, {
                name: 'variables',
                in: 'query',
                required: false,
                type: 'string',
                description: 'JSON-encoded GraphQL variables.'
            }, {
                name: 'operationName',
                in: 'query',
                required: false,
                type: 'string'
            }],
            responses: {
                '200': {
                    description: 'GraphQL result.',
                    schema: { $ref: '#/definitions/GraphQLResult' }
                },
                '400': { description: 'Malformed request.' },
                '405': { description: 'Mutations must be sent using POST.' }
            }
        },
        post: {
            tags: ['GraphQL'],
            summary: 'Execute a GraphQL query or mutation',
            description: 'Query fields: records(resource, filter, page, limit) and record(resource, id). Mutation fields: createRecord(resource, input), updateRecord(resource, id, input), and deleteRecord(resource, id). Mutations require a signed-in GitHub OAuth session.',
            consumes: ['application/json'],
            parameters: [{
                name: 'body',
                in: 'body',
                required: true,
                schema: {
                    type: 'object',
                    properties: {
                        query: { type: 'string' },
                        variables: { type: 'object' },
                        operationName: { type: 'string' }
                    },
                    required: ['query']
                }
            }],
            responses: {
                '200': {
                    description: 'GraphQL result.',
                    schema: { $ref: '#/definitions/GraphQLResult' }
                },
                '400': { description: 'Malformed request.' }
            }
        }
    }
};

for (const [resource, definition] of Object.entries(academicResources)) {
    const name = definition.label.slice(0, -1);
    const schema = recordSchema(definition.fields);
    const resourceKey = resource.replaceAll('-', '_');
    const outputSchema = { $ref: `#/definitions/${resourceKey}Record` };
    const itemPath = `/${resource}/{id}`;
    paths[`/${resource}/`] = {
        get: {
            tags: [definition.label],
            summary: `List ${definition.label.toLowerCase()}`,
            description: 'Filters use exact-match field values. Page size is capped at 100.',
            parameters: [
                ...definition.fields.map((field) => ({
                    name: field.name,
                    in: 'query',
                    required: false,
                    type: field.numeric ? 'integer' : 'string',
                    description: `Filter by ${field.label.toLowerCase()}.`
                })),
                {
                    name: 'page',
                    in: 'query',
                    required: false,
                    type: 'integer',
                    default: 1,
                    minimum: 1
                },
                {
                    name: 'limit',
                    in: 'query',
                    required: false,
                    type: 'integer',
                    default: 25,
                    minimum: 1,
                    maximum: 100
                },
                {
                    name: 'sortBy',
                    in: 'query',
                    required: false,
                    type: 'string',
                    enum: definition.fields.map((field) => field.name)
                },
                {
                    name: 'sortOrder',
                    in: 'query',
                    required: false,
                    type: 'string',
                    enum: ['asc', 'desc']
                }
            ],
            responses: {
                '200': {
                    description: 'Matching records.',
                    schema: { type: 'array', items: outputSchema }
                },
                '400': {
                    description: 'Invalid or unsupported query parameter.',
                    schema: { $ref: '#/definitions/Error' }
                }
            }
        },
        post: {
            tags: [definition.label],
            summary: `Create a ${name.toLowerCase()}`,
            description: 'Requires a signed-in GitHub OAuth session.',
            consumes: ['application/json'],
            parameters: [{
                name: 'body',
                in: 'body',
                required: true,
                schema
            }],
            responses: {
                '201': {
                    description: 'Record created.',
                    schema: { $ref: '#/definitions/CreatedRecord' }
                },
                '400': {
                    description: 'Malformed request body.',
                    schema: { $ref: '#/definitions/Error' }
                },
                '401': { description: 'Authentication required.' },
                '422': {
                    description: 'Invalid record or reference.',
                    schema: { $ref: '#/definitions/Error' }
                }
            }
        }
    };
    paths[itemPath] = {
        get: {
            tags: [definition.label],
            summary: `Get a ${name.toLowerCase()}`,
            parameters: [{
                name: 'id',
                in: 'path',
                required: true,
                type: 'string'
            }],
            responses: {
                '200': { description: 'Record.', schema: outputSchema },
                '400': { description: 'Invalid MongoDB ObjectId.' },
                '404': { description: 'Record not found.' }
            }
        },
        put: {
            tags: [definition.label],
            summary: `Replace a ${name.toLowerCase()}`,
            description: 'Requires a signed-in GitHub OAuth session.',
            consumes: ['application/json'],
            parameters: [{
                name: 'id',
                in: 'path',
                required: true,
                type: 'string'
            }, {
                name: 'body',
                in: 'body',
                required: true,
                schema
            }],
            responses: {
                '204': { description: 'Record replaced.' },
                '400': { description: 'Invalid ID or request body.' },
                '401': { description: 'Authentication required.' },
                '404': { description: 'Record not found.' },
                '422': { description: 'Invalid record or reference.' }
            }
        },
        delete: {
            tags: [definition.label],
            summary: `Delete a ${name.toLowerCase()}`,
            description: 'Requires a signed-in GitHub OAuth session.',
            parameters: [{
                name: 'id',
                in: 'path',
                required: true,
                type: 'string'
            }],
            responses: {
                '204': { description: 'Record deleted.' },
                '400': { description: 'Invalid MongoDB ObjectId.' },
                '401': { description: 'Authentication required.' },
                '409': { description: 'A dependent record prevents deletion.' },
                '404': { description: 'Record not found.' }
            }
        }
    };
}

const swaggerDocument = {
    swagger: '2.0',
    info: {
        title: 'University Scholars API',
        description: 'REST and GraphQL API for university academic records.',
        version: '1.0.0'
    },
    basePath: '/',
    schemes: ['https', 'http'],
    consumes: ['application/json'],
    produces: ['application/json'],
    tags: [
        { name: 'System' },
        { name: 'Authentication' },
        { name: 'User management' },
        { name: 'GraphQL' },
        ...Object.values(academicResources).map(({ label }) => ({ name: label }))
    ],
    paths,
    definitions: {
        ...Object.fromEntries(
            Object.entries(academicResources).flatMap(([resource, definition]) => {
                const resourceKey = resource.replaceAll('-', '_');
                return [
                    [`${resourceKey}Input`, recordSchema(definition.fields)],
                    [`${resourceKey}Record`, recordSchema(definition.fields, true)]
                ];
            })
        ),
        CreatedRecord: {
            type: 'object',
            properties: { _id: { type: 'string' } },
            required: ['_id']
        },
        OAuthUser: {
            type: 'object',
            properties: {
                _id: { type: 'string' },
                githubId: { type: 'string' },
                username: { type: 'string' },
                displayName: { type: 'string' },
                avatarUrl: { type: 'string' },
                role: { type: 'string', enum: ['editor', 'admin'] },
                createdAt: { type: 'string', format: 'date-time' },
                lastLoginAt: { type: 'string', format: 'date-time' }
            },
            required: ['_id', 'githubId', 'role']
        },
        SessionStatus: {
            type: 'object',
            properties: {
                authenticated: { type: 'boolean' },
                githubOAuthConfigured: { type: 'boolean' },
                user: {
                    type: 'object',
                    properties: {
                        displayName: { type: 'string' },
                        role: { type: 'string', enum: ['editor', 'admin'] }
                    }
                }
            },
            required: ['authenticated', 'githubOAuthConfigured']
        },
        Health: {
            type: 'object',
            properties: { status: { type: 'string', enum: ['ok'] } },
            required: ['status']
        },
        GraphQLResult: {
            type: 'object',
            properties: {
                data: { type: 'object', additionalProperties: true },
                errors: { type: 'array', items: { type: 'object' } }
            }
        },
        Error: {
            type: 'object',
            properties: {
                error: { type: 'string' },
                fields: { type: 'object' }
            }
        }
    }
};

const main = async (): Promise<void> => {
    await writeFile(
        resolve(process.cwd(), 'swagger.json'),
        `${JSON.stringify(swaggerDocument, null, 2)}\n`
    );
    console.log('Generated swagger.json from academic resource definitions.');
};

main().catch((error: unknown) => {
    console.error('Unable to generate swagger.json:', error);
    process.exitCode = 1;
});
