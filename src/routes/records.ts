import { ObjectId, type Document } from 'mongodb';
import { Router, type RequestHandler } from 'express';
import Validator from 'validatorjs';
import asyncHandler, { type AsyncRouteHandler } from '../middleware/async-handler.js';
import { isAuthenticated } from '../middleware/authenticate.js';
import { getDatabase } from '../data/database.js';
import {
    academicResources,
    type AcademicResource,
    type AcademicRecord
} from '../config/academic-resources.js';

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

const validationRules = (resource: AcademicResource): Validator.Rules =>
    Object.fromEntries(
        academicResources[resource].fields.map(({ name, rule }) => [name, rule])
    );

export type RecordInputValidation =
    | { value: Record<string, unknown> }
    | { status: 400 | 422; body: Record<string, unknown> };

export const validateRecordInput = (
    resource: AcademicResource,
    input: unknown
): RecordInputValidation => {
    const definition = academicResources[resource];
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return {
            status: 400,
            body: { error: 'Request body must be a JSON object.' }
        };
    }

    const values = input as Record<string, unknown>;
    const allowedFields = new Set(definition.fields.map(({ name }) => name));
    const unexpectedFields = Object.keys(values).filter((key) => !allowedFields.has(key));
    if (unexpectedFields.length > 0) {
        return {
            status: 400,
            body: {
                error: 'Request body contains unsupported fields.',
                fields: unexpectedFields
            }
        };
    }

    const validation = new Validator(values, validationRules(resource));
    if (!validation.check()) {
        return {
            status: 422,
            body: {
                error: 'Validation failed.',
                fields: validation.errors.all()
            }
        };
    }

    const invalidId = definition.fields.find((field) => {
        const value = values[field.name];
        return field.objectId &&
            (typeof value !== 'string' || !ObjectId.isValid(value));
    });
    if (invalidId) {
        return {
            status: 422,
            body: {
                error: `Field "${invalidId.name}" must be a valid MongoDB ObjectId.`
            }
        };
    }

    const invalidDate = definition.fields.find(({ name, dateOnly }) => {
        if (!dateOnly || values[name] === undefined || values[name] === '') return false;
        const value = values[name];
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return true;
        const timestamp = Date.parse(`${value}T00:00:00.000Z`);
        return !Number.isFinite(timestamp) ||
            new Date(timestamp).toISOString().slice(0, 10) !== value;
    });
    if (invalidDate) {
        return {
            status: 422,
            body: {
                error: `Field "${invalidDate.name}" must be a valid date in YYYY-MM-DD format.`
            }
        };
    }

    const termStartsAfterEnd = resource === 'terms' &&
        typeof values.startDate === 'string' &&
        typeof values.endDate === 'string' &&
        values.startDate > values.endDate;
    if (termStartsAfterEnd) {
        return {
            status: 422,
            body: { error: 'Term startDate must not be after endDate.' }
        };
    }

    const normalized = { ...values };
    for (const field of definition.fields) {
        if (field.numeric) {
            normalized[field.name] = Number(normalized[field.name]);
        }
    }
    return { value: normalized };
};

const validateBody = (resource: AcademicResource): RequestHandler =>
    (req, res, next) => {
        const result = validateRecordInput(resource, req.body);
        if ('status' in result) {
            res.status(result.status).json(result.body);
            return;
        }
        req.body = result.value;
        next();
    };

export const validateRecordReferences = async (
    resource: AcademicResource,
    record: Record<string, unknown>
): Promise<string | undefined> => {
    const database = getDatabase();
    for (const field of academicResources[resource].fields) {
        if (!field.reference) continue;
        const value = record[field.name];
        if (value === undefined || value === '') continue;
        let filter: Document;
        if (field.reference.field) {
            filter = { [field.reference.field]: value };
        } else {
            if (typeof value !== 'string' || !ObjectId.isValid(value)) {
                return `Field "${field.name}" must be a valid MongoDB ObjectId.`;
            }
            filter = { _id: new ObjectId(value) };
        }
        const reference = await database
            .collection(field.reference.collection)
            .findOne(filter);
        if (!reference) {
            return `Field "${field.name}" references a record that does not exist.`;
        }
    }
    return undefined;
};

export const getRecordDeletionConflict = async (
    resource: AcademicResource,
    record: AcademicRecord,
    id: string
): Promise<string | undefined> => {
    const database = getDatabase();
    for (const [dependentResource, dependentDefinition] of Object.entries(academicResources)) {
        for (const field of dependentDefinition.fields) {
            if (field.reference?.collection !== academicResources[resource].collection) continue;
            const referenceValue = field.reference.field
                ? record[field.reference.field]
                : id;
            const dependent = await database
                .collection(dependentDefinition.collection)
                .findOne({ [field.name]: referenceValue });
            if (dependent) {
                return `Cannot delete this record while ${dependentResource} records reference it.`;
            }
        }
    }
    return undefined;
};

const validateReferences: (resource: AcademicResource) => AsyncRouteHandler =
    (resource) => async (req, res, next) => {
        const error = await validateRecordReferences(resource, req.body);
        if (error) {
            res.status(422).json({ error });
            return;
        }
        next();
    };

const badQuery = (res: Parameters<RequestHandler>[1], message: string): void => {
    res.status(400).json({ error: message });
};

const createRecordsRouter = (resource: AcademicResource): Router => {
    const router = Router();
    const definition = academicResources[resource];
    const allowedFilters = new Set(definition.fields.map(({ name }) => name));

    const getAll: AsyncRouteHandler = async (req, res) => {
        const filter: Record<string, string | number> = {};
        let page = 1;
        let limit = DEFAULT_PAGE_SIZE;
        let sortBy: string | undefined;
        let sortOrder: 1 | -1 = 1;

        for (const [key, rawValue] of Object.entries(req.query)) {
            if (typeof rawValue !== 'string') {
                badQuery(res, `Query parameter "${key}" must have one value.`);
                return;
            }
            const filterField = definition.fields.find((field) => field.name === key);
            if (filterField) {
                if (filterField.numeric) {
                    const value = Number(rawValue);
                    if (!/^[1-9]\d*$/.test(rawValue) || !Number.isSafeInteger(value)) {
                        badQuery(res, `Filter "${key}" must be a positive integer.`);
                        return;
                    }
                    filter[key] = value;
                } else {
                    filter[key] = rawValue;
                }
                continue;
            }
            if (key === 'page' || key === 'limit') {
                if (!/^[1-9]\d*$/.test(rawValue)) {
                    badQuery(res, `"${key}" must be a positive integer.`);
                    return;
                }
                const value = Number(rawValue);
                if (!Number.isSafeInteger(value)) {
                    badQuery(res, `"${key}" exceeds the supported integer range.`);
                    return;
                }
                if (key === 'page') page = value;
                else limit = value;
                continue;
            }
            if (key === 'sortBy') {
                if (!allowedFilters.has(rawValue)) {
                    badQuery(res, '"sortBy" must name a supported field.');
                    return;
                }
                sortBy = rawValue;
                continue;
            }
            if (key === 'sortOrder') {
                if (rawValue !== 'asc' && rawValue !== 'desc') {
                    badQuery(res, '"sortOrder" must be "asc" or "desc".');
                    return;
                }
                sortOrder = rawValue === 'asc' ? 1 : -1;
                continue;
            }
            badQuery(res, `Unsupported query parameter "${key}".`);
            return;
        }

        if (limit > MAX_PAGE_SIZE) {
            badQuery(res, `"limit" cannot exceed ${MAX_PAGE_SIZE}.`);
            return;
        }
        if (!Number.isSafeInteger((page - 1) * limit)) {
            badQuery(res, '"page" is too large.');
            return;
        }

        const sort = sortBy ? { [sortBy]: sortOrder } : {};
        const records = await getDatabase()
            .collection<AcademicRecord>(definition.collection)
            .find(filter)
            .sort(sort)
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray();
        res.status(200).json(records);
    };

    const getSingle: AsyncRouteHandler = async (req, res) => {
        const id = req.params.id;
        if (typeof id !== 'string' || !ObjectId.isValid(id)) {
            res.status(400).json({ error: 'A valid MongoDB ObjectId is required.' });
            return;
        }

        const record = await getDatabase()
            .collection<AcademicRecord>(definition.collection)
            .findOne({ _id: new ObjectId(id) });
        if (!record) {
            res.status(404).json({ error: `${definition.label.slice(0, -1)} not found.` });
            return;
        }
        res.status(200).json(record);
    };

    const createRecord: AsyncRouteHandler = async (req, res) => {
        const result = await getDatabase()
            .collection<AcademicRecord>(definition.collection)
            .insertOne(req.body);
        if (!result.acknowledged) {
            throw new Error(`Failed to create ${resource} record.`);
        }
        res.status(201).json({ _id: result.insertedId });
    };

    const updateRecord: AsyncRouteHandler = async (req, res) => {
        const id = req.params.id;
        if (typeof id !== 'string' || !ObjectId.isValid(id)) {
            res.status(400).json({ error: 'A valid MongoDB ObjectId is required.' });
            return;
        }

        const result = await getDatabase()
            .collection<AcademicRecord>(definition.collection)
            .replaceOne({ _id: new ObjectId(id) }, req.body);
        if (result.matchedCount === 0) {
            res.status(404).json({ error: `${definition.label.slice(0, -1)} not found.` });
            return;
        }
        res.status(204).end();
    };

    const deleteRecord: AsyncRouteHandler = async (req, res) => {
        const id = req.params.id;
        if (typeof id !== 'string' || !ObjectId.isValid(id)) {
            res.status(400).json({ error: 'A valid MongoDB ObjectId is required.' });
            return;
        }

        const database = getDatabase();
        const collection = database.collection<AcademicRecord>(definition.collection);
        const record = await collection.findOne({ _id: new ObjectId(id) });
        if (!record) {
            res.status(404).json({ error: `${definition.label.slice(0, -1)} not found.` });
            return;
        }

        const conflict = await getRecordDeletionConflict(resource, record, id);
        if (conflict) {
            res.status(409).json({ error: conflict });
            return;
        }

        const result = await collection.deleteOne({ _id: new ObjectId(id) });
        if (result.deletedCount === 0) {
            res.status(404).json({ error: `${definition.label.slice(0, -1)} not found.` });
            return;
        }
        res.status(204).end();
    };

    const checkReferences = asyncHandler(validateReferences(resource));
    const validate = validateBody(resource);
    router.get('/', asyncHandler(getAll));
    router.get('/:id', asyncHandler(getSingle));
    router.post('/', isAuthenticated, validate, checkReferences, asyncHandler(createRecord));
    router.put('/:id', isAuthenticated, validate, checkReferences, asyncHandler(updateRecord));
    router.delete('/:id', isAuthenticated, asyncHandler(deleteRecord));

    return router;
};

export const createAllRecordRoutes = (): Map<AcademicResource, Router> =>
    new Map(
        (Object.keys(academicResources) as AcademicResource[]).map((resource) => [
            resource,
            createRecordsRouter(resource)
        ])
    );
