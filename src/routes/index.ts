import { Router } from 'express';
import passport from 'passport';
import { getFrontendUrl } from '../config/frontend.js';
import {
    getGithubAuthorizationUrl,
    isGithubOAuthConfigured
} from '../config/github-oauth.js';
import { createOAuthState } from '../middleware/oauth-state-store.js';
import { createAllRecordRoutes } from './records.js';
import graphql from './graphql.js';
import swagger from './swagger.js';
import users from './users.js';

const router = Router();

router.use('/', swagger);
router.use('/', users);
for (const [resource, routes] of createAllRecordRoutes()) {
    router.use(`/${resource}`, routes);
}
router.use('/', graphql);
router.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }));

router.get('/auth/status', (req, res) => {
    res.status(200).json({
        authenticated: Boolean(req.session.user),
        user: req.session.user
            ? {
                displayName: req.session.user.displayName,
                role: req.session.user.role
            }
            : null,
        githubOAuthConfigured: isGithubOAuthConfigured()
    });
});

router.get('/login', (req, res, next) => {
    if (!isGithubOAuthConfigured()) {
        res.status(503).json({ error: 'GitHub OAuth is not configured.' });
        return;
    }
    if (req.accepts(['html', 'json']) === 'json') {
        const state = createOAuthState(req);
        res.status(200).json({
            authorizationUrl: getGithubAuthorizationUrl(state)
        });
        return;
    }
    passport.authenticate('github')(req, res, next);
});

router.get('/logout', (req, res, next) => {
    req.session.destroy((error) => {
        if (error) {
            next(error);
            return;
        }
        res.clearCookie('connect.sid');
        res.redirect(getFrontendUrl());
    });
});

export default router;
