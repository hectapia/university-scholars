import 'express-session';

declare module 'express-session' {
    interface SessionData {
        oauthState?: string;
        user?: {
            githubId: string;
            displayName?: string;
            role: 'editor' | 'admin';
        };
    }
}

declare global {
    namespace Express {
        interface User {
            githubId: string;
            displayName?: string;
            username?: string;
            avatarUrl?: string;
            role?: 'editor' | 'admin';
        }
    }
}
