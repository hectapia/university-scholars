export const githubAuthorizationEndpoint = 'https://github.com/login/oauth/authorize';

export const isGithubOAuthConfigured = (): boolean =>
    Boolean(
        process.env.GITHUB_CLIENT_ID &&
        process.env.GITHUB_CLIENT_SECRET &&
        process.env.CALLBACK_URL
    );

export const getGithubAuthorizationUrl = (state: string): string => {
    const clientId = process.env.GITHUB_CLIENT_ID;
    const callbackUrl = process.env.CALLBACK_URL;
    if (!clientId || !callbackUrl) {
        throw new Error('GitHub OAuth must be configured before generating an authorization URL.');
    }

    const authorizationUrl = new URL(githubAuthorizationEndpoint);
    authorizationUrl.searchParams.set('client_id', clientId);
    authorizationUrl.searchParams.set('redirect_uri', callbackUrl);
    authorizationUrl.searchParams.set('response_type', 'code');
    authorizationUrl.searchParams.set('state', state);
    return authorizationUrl.toString();
};
