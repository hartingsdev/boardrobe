import type { HandleClientError } from '@sveltejs/kit/hooks';
import { noteFailure } from '#lib/games/offline.js';

export const handleError: HandleClientError = ({ error }) => {
	noteFailure(error);
	console.error(error);
};
