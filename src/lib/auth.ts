import { createAuthClient } from '@gencow/client';

const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:5456';

export const auth = createAuthClient(baseUrl);
export const { signIn, signOut } = auth;
