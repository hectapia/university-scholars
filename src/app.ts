import cors from 'cors';
import express, {
    type ErrorRequestHandler,
    type Express
} from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import helmet from 'helmet';
import {
    Strategy as GitHubStrategy,
    type Profile
} from 'passport-github2';
import type OAuth2Strategy from 'passport-oauth2';
import passport from 'passport';
import {
    githubAuthorizationEndpoint,
    isGithubOAuthConfigured
} from './config/github-oauth.js';
import { getFrontendOrigin, getFrontendUrl } from './config/frontend.js';
import { getDatabase } from './data/database.js';
import asyncHandler, { type AsyncRouteHandler } from './middleware/async-handler.js';
import { OAuthStateStore } from './middleware/oauth-state-store.js';
import routes from './routes/index.js';

const verifyGithubUser: OAuth2Strategy.VerifyFunction<Profile> = (
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
    done: OAuth2Strategy.VerifyCallback
) => done(null, {
    githubId: profile.id,
    displayName: profile.displayName,
    username: profile.username,
    avatarUrl: profile.photos?.[0]?.value
});

const adminGithubIds = (): Set<string> =>
    new Set((process.env.ADMIN_GITHUB_IDS ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean));

const getAllowedFrontendOrigins = (): string[] => {
    const frontendOrigin = getFrontendOrigin();
    const origins = [frontendOrigin];
    if (process.env.NODE_ENV === 'production') {
        return origins;
    }

    const frontendUrl = new URL(frontendOrigin);
    const localHostname = frontendUrl.hostname === 'localhost'
        ? '127.0.0.1'
        : frontendUrl.hostname === '127.0.0.1'
            ? 'localhost'
            : undefined;
    if (localHostname) {
        frontendUrl.hostname = localHostname;
        origins.push(frontendUrl.origin);
    }
    return origins;
};

const configurePassport = (): void => {
    if (isGithubOAuthConfigured()) {
        passport.use('github', new GitHubStrategy({
            clientID: process.env.GITHUB_CLIENT_ID!,
            clientSecret: process.env.GITHUB_CLIENT_SECRET!,
            callbackURL: process.env.CALLBACK_URL!,
            authorizationURL: githubAuthorizationEndpoint,
            store: new OAuthStateStore()
        }, verifyGithubUser));
    }

    passport.serializeUser((user, done) => done(null, user));
    passport.deserializeUser<Express.User>((user, done) => done(null, user));
};

const handleGithubCallback: AsyncRouteHandler = async (req, res) => {
    const user = req.user;
    if (!user?.githubId) {
        res.sendStatus(401);
        return;
    }

    const isConfiguredAdmin = adminGithubIds().has(user.githubId);
    const profile = {
        githubId: user.githubId,
        displayName: user.displayName,
        username: user.username,
        avatarUrl: user.avatarUrl
    };
    const users = getDatabase().collection('users');
    await users.updateOne(
        { githubId: user.githubId },
        {
            $set: {
                ...profile,
                lastLoginAt: new Date(),
                ...(isConfiguredAdmin ? { role: 'admin' } : {})
            },
            $setOnInsert: {
                createdAt: new Date(),
                ...(!isConfiguredAdmin ? { role: 'editor' } : {})
            }
        },
        { upsert: true }
    );
    const managedUser = await users.findOne<{ role?: 'editor' | 'admin' }>({
        githubId: user.githubId
    });
    if (!managedUser) {
        throw new Error('OAuth user was not persisted.');
    }
    req.session.user = {
        githubId: user.githubId,
        displayName: user.displayName,
        role: managedUser.role ?? 'editor'
    };
    res.redirect(getFrontendUrl());
};

export const createApp = (
    sessionSecret = process.env.SESSION_SECRET
): Express => {
    if (!sessionSecret) {
        throw new Error('SESSION_SECRET must be set in the environment.');
    }

    configurePassport();
    const app = express();

    if (process.env.NODE_ENV === 'production') {
        app.set('trust proxy', 1);
    }
    app.use(helmet({ contentSecurityPolicy: false }));
    app.use(express.json());
    app.use(session({
        secret: sessionSecret,
        resave: false,
        saveUninitialized: false,
        ...(process.env.NODE_ENV === 'production' && process.env.MONGODB_URL
            ? {
                store: MongoStore.create({
                    mongoUrl: process.env.MONGODB_URL,
                    ...(process.env.MONGODB_DATABASE
                        ? { dbName: process.env.MONGODB_DATABASE }
                        : {})
                })
            }
            : {}),
        cookie: {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 7 * 24 * 60 * 60 * 1000
        }
    }));
    app.use(passport.initialize());
    app.use(passport.session());
    app.use(cors({
        origin: getAllowedFrontendOrigins(),
        credentials: true,
        methods: ['POST', 'GET', 'PUT', 'PATCH', 'OPTIONS', 'DELETE'],
        allowedHeaders: [
            'Origin',
            'X-Requested-With',
            'Content-Type',
            'Accept',
            'Z-key',
            'Authorization'
        ]
    }));
    app.use('/', routes);
    app.get('/', (req, res) => {
        const displayName = req.session.user?.displayName;
        res.send(displayName ? `Logged in as ${displayName}` : 'Logged Out');
    });

    app.get('/github/callback', (req, res, next) => {
        if (!isGithubOAuthConfigured()) {
            res.status(503).json({ error: 'GitHub OAuth is not configured.' });
            return;
        }
        passport.authenticate('github', {
            failureRedirect: '/api-docs',
            session: false
        })(req, res, next);
    }, asyncHandler(handleGithubCallback));

    const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
        if (res.headersSent) {
            next(error);
            return;
        }
        if (
            error &&
            typeof error === 'object' &&
            'status' in error &&
            typeof error.status === 'number' &&
            error.status >= 400 &&
            error.status < 500
        ) {
            res.status(error.status).json({
                error: error.status === 400
                    ? 'Invalid request body.'
                    : 'Request could not be processed.'
            });
            return;
        }
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    };
    app.use((_req, res) => res.status(404).json({ error: 'Route not found.' }));
    app.use(errorHandler);

    return app;
};
