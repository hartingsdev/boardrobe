/** Why a picture was refused. The browser checks some of it before sending, the server all of it. */
export const pictureProblems = {
	pictureEmpty: 'Choose a picture.',
	pictureFormat: 'This format doesn’t work. Use a JPEG, PNG or WebP.',
	pictureTooBig: 'The picture is too large. The limit is 10 MB.',
	pictureTooManyPixels: 'The picture has too many pixels. The limit is 50 megapixels.',
	pictureTooHeavy:
		'This picture needs too much memory to process. Save it smaller (25 megapixels at most) and choose it again.',
	picturesBusy: 'A lot of pictures are being processed right now. Try again in a minute.',
	pictureUnreadable: 'This picture can’t be read. Use a different one.',
	pictureMissing: 'This picture doesn’t exist.'
};

export const pictures = {
	/** The two the browser finds out itself; all others come from the server. */
	empty: pictureProblems.pictureEmpty,
	tooBig: pictureProblems.pictureTooBig,
	expired: 'Your sign-in had expired. Choose the picture again.',
	notSaved: 'The picture couldn’t be saved. Try again in a moment.',
	notSent: 'The picture couldn’t be sent. Check your connection and try again.',
	notRemoved: 'The picture couldn’t be removed. Try again in a moment.',
	notRemovedOffline: 'The picture couldn’t be removed. Check your connection and try again.',
	/**
	 * The form first sends the details and then the picture. If the picture fails, the person should know what has already
	 * been saved and what has not. `reason` is a whole sentence.
	 */
	savedWithout: (reason: string) => `The details are saved, the picture isn’t: ${reason}`,
	/** After an expired sign-in the inputs come back from the draft, a picture does not. */
	notKept: 'Your entries are still here. Save them again. The picture isn’t kept: choose it again.',
	field: 'Your own picture (optional)',
	fieldHint: 'JPEG, PNG or WebP up to 10 MB. On a phone you can also take a photo.',
	noPreview: 'This picture can’t be previewed here. The app checks it when you save.',
	previewAlt: 'Preview of the chosen file',
	savedUnavailable: 'The saved picture can’t be loaded right now. You can choose a new one or remove it.',
	savedAlt: 'Currently saved',
	onlyColours: 'With your own picture, the poster only sets the colours.',
	discard: 'Discard choice',
	willBeRemoved: 'The picture will be removed when you save.',
	keep: 'Keep picture',
	remove: 'Remove picture',
	sending: 'Sending picture …',
	removing: 'Removing picture …',
	alt: (title: string) => `Your picture of “${title}”`
};
