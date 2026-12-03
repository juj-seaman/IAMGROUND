import { createGencowClient } from '@gencow/client';
import { api } from '../gencow/api';
import { auth } from './auth';

const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:5456';

export const apiClient = createGencowClient({ api, baseUrl, auth });
