import { MongoClient, MongoServerError, type Db } from 'mongodb';
import { academicResources } from '../config/academic-resources.js';

let client: MongoClient | undefined;
let database: Db | undefined;

const ensureCollectionExists = async (db: Db, name: string): Promise<void> => {
    try {
        await db.createCollection(name);
    } catch (error) {
        if (error instanceof MongoServerError && error.code === 48) {
            return;
        }
        throw error;
    }
};

export const connectToDatabase = async (
    url = process.env.MONGODB_URL,
    databaseName = process.env.MONGODB_DATABASE
): Promise<Db> => {
    if (database) {
        return database;
    }
    if (!url) {
        throw new Error('MONGODB_URL must be set in the environment.');
    }

    client = new MongoClient(url);
    await client.connect();
    const connectedDatabase = databaseName ? client.db(databaseName) : client.db();
    const requiredCollections = new Set([
        ...Object.values(academicResources).map(({ collection }) => collection),
        'users',
        'sessions'
    ]);
    for (const name of requiredCollections) {
        await ensureCollectionExists(connectedDatabase, name);
    }
    await connectedDatabase.collection('users').createIndex(
        { githubId: 1 },
        { unique: true }
    );
    database = connectedDatabase;
    return database;
};

export const getDatabase = (): Db => {
    if (!database) {
        throw new Error('Database not initialized');
    }
    return database;
};

export const closeDatabase = async (): Promise<void> => {
    await client?.close();
    client = undefined;
    database = undefined;
};
