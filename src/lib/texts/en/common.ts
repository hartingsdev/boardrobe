/** What the building blocks in src/lib/ui/ say themselves; the shape is `UiTexts` there. */
export const ui = {
	skipToContent: 'Skip to content',
	sections: 'Sections',
	back: 'Back',
	backTo: (page: string) => `Back: ${page}`,
	cancel: 'Cancel',
	close: 'Close',
	dismissMessage: 'Dismiss message',
	copied: 'Copied.',
	copyFailed: 'Copying didn’t work. Select the text and copy it yourself.',
	create: (entry: string) => `Create “${entry}”`,
	added: (entries: string[]) => `${entries.join(', ')} added.`,
	alreadyChosen: 'Already chosen.',
	removed: (entry: string) => `${entry} removed.`,
	/** `note` is the word in the chip, for example “guest”. */
	remove: ({ entry, note }: { entry: string; note?: string }) => `Remove ${entry}${note ? `, ${note}` : ''}`,
	suggestions: (field: string) => `Suggestions: ${field}`
};

export const common = {
	/** Title of the browser tab. */
	pageTitle: ({ page, app }: { page: string; app: string }) => `${page} – ${app}`,
	/** The page under /more: everything that is neither a game nor a play. */
	area: 'My stuff',
	nav: { games: 'Games', diary: 'Diary', stats: 'Stats' },

	optional: '(optional)',
	yes: 'Yes',
	no: 'No',
	notSure: 'Not sure',
	save: 'Save',
	saved: 'Saved.',
	edit: 'Edit',
	cancel: 'Cancel',
	delete: 'Delete',
	confirmDelete: 'Yes, delete',
	deleteNamed: (name: string) => `Delete: ${name}`,
	deleteForGood: (name: string) => `Delete “${name}” for good?`,
	deleted: (name: string) => `“${name}” has been deleted.`,
	name: 'Name',
	location: 'Location',
	chooseLocation: 'Choose a location',

	discardTitle: 'Discard your entries?',
	keepEditing: 'Keep editing',
	discard: 'Discard',

	/** A draft came back into the form. */
	entriesKept: 'Your entries are still here. Save them again.',
	failed: 'That didn’t work.',
	failedTryAgain: 'That didn’t work. Try again.',
	failedLater: 'That didn’t work. Try again in a moment.',
	offline: 'No connection. Try again later.',
	failedKept: 'That didn’t work. Your entries are still here. Try again in a moment.',
	/** `reason` is a sentence, or empty if it is not known. */
	unsavedAfterLeaving: (reason: string) => `What you entered wasn’t saved.${reason && ` ${reason}`}`,
	openFormAgain: 'Open the form again',
	signedOutElsewhere: 'You are no longer signed in. Sign in in a new tab and save here again.',

	notFoundTitle: 'This page doesn’t exist',
	errorTitle: 'That didn’t work',
	/** These three also replace the English words of src/error.html (src/lib/server/language.ts). */
	errorNumber: (status: string) => `Error ${status}`,
	tryAgain: 'Try again',
	notFoundText: 'Perhaps it was deleted, or there is a typo in the address.',
	unexpectedText: 'Try again in a few minutes.',
	toGames: 'Go to your games'
};
