import { APP_VERSION } from '#lib/server/version.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ version: APP_VERSION });
