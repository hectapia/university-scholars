import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type OAuth2Strategy from 'passport-oauth2';

export const createOAuthState = (req: Request): string => {
    if (!req.session) {
        throw new Error('OAuth state requires an active session.');
    }
    const state = randomBytes(32).toString('hex');
    req.session.oauthState = state;
    return state;
};

export class OAuthStateStore implements OAuth2Strategy.StateStore {
    store(
        req: Request,
        callback: OAuth2Strategy.StateStoreStoreCallback
    ): void;
    store(
        req: Request,
        meta: OAuth2Strategy.Metadata,
        callback: OAuth2Strategy.StateStoreStoreCallback
    ): void;
    store(
        req: Request,
        metaOrCallback: OAuth2Strategy.Metadata | OAuth2Strategy.StateStoreStoreCallback,
        callback?: OAuth2Strategy.StateStoreStoreCallback
    ): void {
        const done = typeof metaOrCallback === 'function' ? metaOrCallback : callback;
        if (!done) {
            throw new Error('OAuth state callback is required.');
        }
        if (!req.session) {
            done(new Error('OAuth state requires an active session.'), null);
            return;
        }

        done(null, createOAuthState(req));
    }

    verify(
        req: Request,
        state: string,
        callback: OAuth2Strategy.StateStoreVerifyCallback
    ): void;
    verify(
        req: Request,
        state: string,
        meta: OAuth2Strategy.Metadata,
        callback: OAuth2Strategy.StateStoreVerifyCallback
    ): void;
    verify(
        req: Request,
        state: string,
        metaOrCallback: OAuth2Strategy.Metadata | OAuth2Strategy.StateStoreVerifyCallback,
        callback?: OAuth2Strategy.StateStoreVerifyCallback
    ): void {
        const done = typeof metaOrCallback === 'function' ? metaOrCallback : callback;
        if (!done) {
            throw new Error('OAuth state callback is required.');
        }
        if (!req.session) {
            done(new Error('OAuth state requires an active session.'), false, undefined);
            return;
        }

        const expected = req.session.oauthState;
        delete req.session.oauthState;
        const valid = Boolean(
            expected &&
            /^[a-f0-9]{64}$/.test(expected) &&
            /^[a-f0-9]{64}$/.test(state) &&
            timingSafeEqual(Buffer.from(expected), Buffer.from(state))
        );
        done(null, valid, undefined);
    }
}
