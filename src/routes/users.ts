import { ObjectId, type Document } from 'mongodb';
import { Router } from 'express';
import asyncHandler, { type AsyncRouteHandler } from '../middleware/async-handler.js';
import { isAuthenticated, isAdministrator } from '../middleware/authenticate.js';
import { getDatabase } from '../data/database.js';

interface ManagedUser extends Document {
    githubId: string;
    username?: string;
    displayName?: string;
    avatarUrl?: string;
    role: 'editor' | 'admin';
    createdAt: Date;
    lastLoginAt: Date;
}

const router = Router();

const getUsers: AsyncRouteHandler = async (_req, res) => {
    const users = await getDatabase()
        .collection<ManagedUser>('users')
        .find({}, {
            projection: {
                githubId: 1,
                username: 1,
                displayName: 1,
                avatarUrl: 1,
                role: 1,
                createdAt: 1,
                lastLoginAt: 1
            }
        })
        .toArray();
    res.status(200).json(users);
};

const getUser: AsyncRouteHandler = async (req, res) => {
    const id = req.params.id;
    if (typeof id !== 'string' || !ObjectId.isValid(id)) {
        res.status(400).json({ error: 'A valid MongoDB ObjectId is required.' });
        return;
    }
    const user = await getDatabase()
        .collection<ManagedUser>('users')
        .findOne(
            { _id: new ObjectId(id) },
            {
                projection: {
                    githubId: 1,
                    username: 1,
                    displayName: 1,
                    avatarUrl: 1,
                    role: 1,
                    createdAt: 1,
                    lastLoginAt: 1
                }
            }
        );
    if (!user) {
        res.status(404).json({ error: 'User not found.' });
        return;
    }
    res.status(200).json(user);
};

const updateUser: AsyncRouteHandler = async (req, res) => {
    const id = req.params.id;
    if (typeof id !== 'string' || !ObjectId.isValid(id)) {
        res.status(400).json({ error: 'A valid MongoDB ObjectId is required.' });
        return;
    }
    if (!req.body || !['editor', 'admin'].includes(req.body.role) ||
        Object.keys(req.body).some((key) => key !== 'role')) {
        res.status(422).json({ error: 'Role must be either "editor" or "admin".' });
        return;
    }
    const result = await getDatabase()
        .collection<ManagedUser>('users')
        .updateOne({ _id: new ObjectId(id) }, { $set: { role: req.body.role } });
    if (result.matchedCount === 0) {
        res.status(404).json({ error: 'User not found.' });
        return;
    }
    res.status(204).end();
};

router.get('/users', isAuthenticated, isAdministrator, asyncHandler(getUsers));
router.get('/users/:id', isAuthenticated, isAdministrator, asyncHandler(getUser));
router.put('/users/:id', isAuthenticated, isAdministrator, asyncHandler(updateUser));

export default router;
