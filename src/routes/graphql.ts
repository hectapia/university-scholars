import {
    GraphQLBoolean,
    GraphQLEnumType,
    GraphQLError,
    GraphQLInt,
    GraphQLID,
    GraphQLList,
    GraphQLNonNull,
    GraphQLObjectType,
    GraphQLScalarType,
    GraphQLSchema,
    graphql,
    getOperationAST,
    parse,
    valueFromASTUntyped
} from 'graphql';
import { ObjectId } from 'mongodb';
import { Router, type Request } from 'express';
import { getDatabase } from '../data/database.js';
import {
    academicResources,
    type AcademicRecord,
    type AcademicResource
} from '../config/academic-resources.js';
import {
    getRecordDeletionConflict,
    validateRecordInput,
    validateRecordReferences
} from './records.js';

interface GraphQLContext {
    authenticated: boolean;
}

const requireAuthentication = (context: GraphQLContext): void => {
    if (!context.authenticated) {
        throw new GraphQLError('Authentication required.', {
            extensions: { code: 'UNAUTHENTICATED' }
        });
    }
};

const validatedInput = (
    resource: AcademicResource,
    input: unknown
): Record<string, unknown> => {
    const validation = validateRecordInput(resource, input);
    if ('status' in validation) {
        throw new GraphQLError(String(validation.body.error), {
            extensions: {
                code: 'BAD_USER_INPUT',
                status: validation.status,
                fields: validation.body.fields
            }
        });
    }
    return validation.value;
};

const jsonScalar = new GraphQLScalarType({
    name: 'JSON',
    description: 'A JSON value.',
    serialize: (value: unknown) => value,
    parseValue: (value: unknown) => value,
    parseLiteral: (node) => valueFromASTUntyped(node)
});

const academicResourceType = new GraphQLEnumType({
    name: 'AcademicResource',
    values: Object.fromEntries(
        Object.keys(academicResources).map((resource) => [
            resource.toUpperCase().replaceAll('-', '_'),
            { value: resource }
        ])
    )
});

const validFilter = (
    resource: AcademicResource,
    value: unknown
): Record<string, string | number> => {
    if (value === undefined || value === null) return {};
    if (typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('The filter argument must be a JSON object.');
    }

    const entries = Object.entries(value);
    const filter: Record<string, string | number> = {};
    for (const [key, filterValue] of entries) {
        const field = academicResources[resource].fields.find((item) => item.name === key);
        if (
            !field ||
            (field.numeric
                ? typeof filterValue !== 'number' || !Number.isSafeInteger(filterValue)
                : typeof filterValue !== 'string')
        ) {
            throw new Error(`Invalid filter field or value: "${key}".`);
        }
        filter[key] = filterValue;
    }
    return filter;
};

const schema = new GraphQLSchema({
    query: new GraphQLObjectType({
        name: 'Query',
        fields: {
            records: {
                type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(jsonScalar))),
                args: {
                    resource: { type: new GraphQLNonNull(academicResourceType) },
                    filter: { type: jsonScalar },
                    page: { type: GraphQLInt, defaultValue: 1 },
                    limit: { type: GraphQLInt, defaultValue: 25 }
                },
                resolve: async (
                    _source,
                    args: {
                        resource: AcademicResource;
                        filter?: unknown;
                        page: number;
                        limit: number;
                    }
                ) => {
                    if (
                        !Number.isSafeInteger(args.page) ||
                        !Number.isSafeInteger(args.limit) ||
                        args.page < 1 ||
                        args.limit < 1 ||
                        args.limit > 100
                    ) {
                        throw new Error('Page must be positive and limit must be between 1 and 100.');
                    }
                    const filters = validFilter(args.resource, args.filter);
                    const definition = academicResources[args.resource];
                    return getDatabase()
                        .collection<AcademicRecord>(definition.collection)
                        .find(filters)
                        .skip((args.page - 1) * args.limit)
                        .limit(args.limit)
                        .toArray();
                }
            },
            record: {
                type: jsonScalar,
                args: {
                    resource: { type: new GraphQLNonNull(academicResourceType) },
                    id: { type: new GraphQLNonNull(GraphQLID) }
                },
                resolve: async (
                    _source,
                    args: { resource: AcademicResource; id: string }
                ) => {
                    if (!ObjectId.isValid(args.id)) {
                        throw new Error('A valid MongoDB ObjectId is required.');
                    }
                    const definition = academicResources[args.resource];
                    return getDatabase()
                        .collection<AcademicRecord>(definition.collection)
                        .findOne({ _id: new ObjectId(args.id) });
                }
            }
        }
    }),
    mutation: new GraphQLObjectType({
        name: 'Mutation',
        fields: {
            createRecord: {
                type: new GraphQLNonNull(jsonScalar),
                args: {
                    resource: { type: new GraphQLNonNull(academicResourceType) },
                    input: { type: new GraphQLNonNull(jsonScalar) }
                },
                resolve: async (
                    _source,
                    args: { resource: AcademicResource; input: unknown },
                    context: GraphQLContext
                ) => {
                    requireAuthentication(context);
                    const input = validatedInput(args.resource, args.input);
                    const referenceError = await validateRecordReferences(args.resource, input);
                    if (referenceError) {
                        throw new GraphQLError(referenceError, {
                            extensions: { code: 'BAD_USER_INPUT' }
                        });
                    }
                    const result = await getDatabase()
                        .collection<AcademicRecord>(
                            academicResources[args.resource].collection
                        )
                        .insertOne(input);
                    if (!result.acknowledged) {
                        throw new Error(`Failed to create ${args.resource} record.`);
                    }
                    return { ...input, _id: result.insertedId };
                }
            },
            updateRecord: {
                type: jsonScalar,
                args: {
                    resource: { type: new GraphQLNonNull(academicResourceType) },
                    id: { type: new GraphQLNonNull(GraphQLID) },
                    input: { type: new GraphQLNonNull(jsonScalar) }
                },
                resolve: async (
                    _source,
                    args: { resource: AcademicResource; id: string; input: unknown },
                    context: GraphQLContext
                ) => {
                    requireAuthentication(context);
                    if (!ObjectId.isValid(args.id)) {
                        throw new GraphQLError('A valid MongoDB ObjectId is required.', {
                            extensions: { code: 'BAD_USER_INPUT' }
                        });
                    }
                    const input = validatedInput(args.resource, args.input);
                    const referenceError = await validateRecordReferences(args.resource, input);
                    if (referenceError) {
                        throw new GraphQLError(referenceError, {
                            extensions: { code: 'BAD_USER_INPUT' }
                        });
                    }
                    const result = await getDatabase()
                        .collection<AcademicRecord>(
                            academicResources[args.resource].collection
                        )
                        .replaceOne({ _id: new ObjectId(args.id) }, input);
                    if (result.matchedCount === 0) {
                        throw new GraphQLError('Record not found.', {
                            extensions: { code: 'NOT_FOUND' }
                        });
                    }
                    return { ...input, _id: new ObjectId(args.id) };
                }
            },
            deleteRecord: {
                type: new GraphQLNonNull(GraphQLBoolean),
                args: {
                    resource: { type: new GraphQLNonNull(academicResourceType) },
                    id: { type: new GraphQLNonNull(GraphQLID) }
                },
                resolve: async (
                    _source,
                    args: { resource: AcademicResource; id: string },
                    context: GraphQLContext
                ) => {
                    requireAuthentication(context);
                    if (!ObjectId.isValid(args.id)) {
                        throw new GraphQLError('A valid MongoDB ObjectId is required.', {
                            extensions: { code: 'BAD_USER_INPUT' }
                        });
                    }
                    const collection = getDatabase().collection<AcademicRecord>(
                        academicResources[args.resource].collection
                    );
                    const record = await collection.findOne({
                        _id: new ObjectId(args.id)
                    });
                    if (!record) {
                        throw new GraphQLError('Record not found.', {
                            extensions: { code: 'NOT_FOUND' }
                        });
                    }
                    const conflict = await getRecordDeletionConflict(
                        args.resource,
                        record,
                        args.id
                    );
                    if (conflict) {
                        throw new GraphQLError(conflict, {
                            extensions: { code: 'CONFLICT' }
                        });
                    }
                    const result = await collection.deleteOne({
                        _id: new ObjectId(args.id)
                    });
                    if (result.deletedCount !== 1) {
                        throw new Error(`Failed to delete ${args.resource} record.`);
                    }
                    return true;
                }
            }
        }
    })
});

const parseVariables = (request: Request): Record<string, unknown> | undefined => {
    const rawVariables = request.method === 'GET'
        ? request.query.variables
        : request.body?.variables;
    if (rawVariables === undefined) return undefined;
    if (rawVariables !== null && typeof rawVariables === 'object' && !Array.isArray(rawVariables)) {
        return rawVariables as Record<string, unknown>;
    }
    if (typeof rawVariables !== 'string') {
        throw new Error('GraphQL variables must be a JSON object.');
    }
    const variables: unknown = JSON.parse(rawVariables);
    if (!variables || typeof variables !== 'object' || Array.isArray(variables)) {
        throw new Error('GraphQL variables must be a JSON object.');
    }
    return variables as Record<string, unknown>;
};

const router = Router();
router.get('/graphql', async (req, res) => {
    const source = req.query.query;
    if (typeof source !== 'string') {
        res.status(400).json({ error: 'A GraphQL query is required.' });
        return;
    }
    try {
        const operationName = typeof req.query.operationName === 'string'
            ? req.query.operationName
            : undefined;
        const operation = getOperationAST(parse(source), operationName);
        if (operation?.operation === 'mutation') {
            res.set('Allow', 'POST');
            res.status(405).json({ error: 'GraphQL mutations require POST.' });
            return;
        }
        const result = await graphql({
            schema,
            source,
            variableValues: parseVariables(req),
            operationName,
            contextValue: { authenticated: Boolean(req.session.user) }
        });
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({
            error: error instanceof Error ? error.message : 'Invalid GraphQL request.'
        });
    }
});

router.post('/graphql', async (req, res) => {
    const body = req.body;
    if (!body || typeof body.query !== 'string') {
        res.status(400).json({ error: 'A GraphQL query is required.' });
        return;
    }
    try {
        const result = await graphql({
            schema,
            source: body.query,
            variableValues: parseVariables(req),
            operationName: typeof body.operationName === 'string'
                ? body.operationName
                : undefined,
            contextValue: { authenticated: Boolean(req.session.user) }
        });
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({
            error: error instanceof Error ? error.message : 'Invalid GraphQL request.'
        });
    }
});

export default router;
