import type { RequestHandler } from 'express';
import { getDatabase } from '../data/database.js';

export const isAuthenticated: RequestHandler = (req, res, next) => {
    if (req.session.user === undefined) {
        res.status(401).json('You do not have access.');
        return;
    }
    next();
};

export const isAdministrator: RequestHandler = (req, res, next) => {
    const githubId = req.session.user?.githubId;
    if (!githubId) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
    }
    void getDatabase()
        .collection<{ role?: string }>('users')
        .findOne({ githubId }, { projection: { role: 1 } })
        .then((user) => {
            if (user?.role !== 'admin') {
                res.status(403).json({ error: 'Administrator access is required.' });
                return;
            }
            next();
        })
        .catch(next);
};
